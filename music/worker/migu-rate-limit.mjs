// Global Migu rate limiting, decoupled from device tokens: SMS send-code limits
// are keyed by the phone number's HMAC (never the number itself) plus the
// connecting IP's HMAC, and login attempts by account/IP HMACs. All state lives
// in one singleton Durable Object (idFromName("migu-rate-limit")) so minting a
// fresh device token cannot reset a limit. Reservations are recorded inside
// the DO before the upstream send, which serializes the check-and-send window.
// The pure decision functions are exported for the Node test suite.
import { createHmac } from "node:crypto";

export const MIGU_SEND_CODE_INTERVAL_MS = 60 * 1000;
export const MIGU_SEND_CODE_DAILY_LIMIT = 10;
// Per-IP send limits sit above the per-phone ones: they stop phone rotation
// from one address without locking out a shared school NAT for long.
export const MIGU_SEND_CODE_IP_INTERVAL_MS = 15 * 1000;
export const MIGU_SEND_CODE_IP_DAILY_LIMIT = 30;
export const MIGU_LOGIN_WINDOW_MS = 10 * 60 * 1000;
export const MIGU_LOGIN_ATTEMPT_LIMIT = 10;
export const MIGU_LOGIN_IP_ATTEMPT_LIMIT = 30;

const RATE_STORAGE_KEY = "migu-rate-limit-v1";
const DAY_MS = 24 * 60 * 60 * 1000;

/** HMAC-SHA256 keyed by the provider session secret; raw identifiers never persist. */
export const hmacHash = (secret, label, value) =>
  createHmac("sha256", String(secret)).update(`migu-rate:${label}:${value}`).digest("hex");

/** Calendar day in Asia/Shanghai (fixed UTC+8, no DST) for the daily caps. */
export const shanghaiDayKey = nowMs => new Date(nowMs + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

export const emptyRateState = () => ({ v: 1, send: {}, sendIp: {}, login: {}, loginIp: {} });

const isRecord = value => value && typeof value === "object" && !Array.isArray(value);

export function normalizeRateState(raw) {
  const state = emptyRateState();
  if (!isRecord(raw)) return state;
  for (const bucket of ["send", "sendIp"]) {
    if (!isRecord(raw[bucket])) continue;
    for (const [key, record] of Object.entries(raw[bucket])) {
      if (!isRecord(record)) continue;
      const lastSentAt = Number(record.lastSentAt);
      const dayCount = Number(record.dayCount);
      if (!Number.isFinite(lastSentAt) || !Number.isFinite(dayCount)) continue;
      state[bucket][key] = { lastSentAt, dayKey: String(record.dayKey || ""), dayCount };
    }
  }
  for (const bucket of ["login", "loginIp"]) {
    if (!isRecord(raw[bucket])) continue;
    for (const [key, stamps] of Object.entries(raw[bucket])) {
      if (!Array.isArray(stamps)) continue;
      const clean = stamps.map(Number).filter(stamp => Number.isFinite(stamp));
      if (clean.length) state[bucket][key] = clean;
    }
  }
  return state;
}

const pruneSendBucket = (bucket, today, nowMs) => {
  for (const [key, record] of Object.entries(bucket)) {
    if (record.dayKey !== today && nowMs - record.lastSentAt > DAY_MS) delete bucket[key];
  }
};

const checkSendBucket = (record, nowMs, today, intervalMs, dailyLimit, intervalMessage, dailyMessage) => {
  if (!record) return null;
  if (nowMs - record.lastSentAt < intervalMs) {
    return {
      code: "rate-limited",
      message: intervalMessage,
      retryAfterMs: intervalMs - (nowMs - record.lastSentAt),
    };
  }
  if (record.dayKey === today && record.dayCount >= dailyLimit) {
    return { code: "rate-limited", message: dailyMessage, retryAfterMs: null };
  }
  return null;
};

const recordSend = (bucket, key, nowMs, today) => {
  const previous = bucket[key];
  bucket[key] = {
    lastSentAt: nowMs,
    dayKey: today,
    dayCount: previous && previous.dayKey === today ? previous.dayCount + 1 : 1,
  };
};

/**
 * Reserves one SMS send for a phone/IP pair. On success the reservation is
 * already recorded in `state` (the caller persists it before sending), so a
 * concurrent request for the same phone sees the interval immediately.
 */
export function reserveSendCode(state, { phoneHash, ipHash }, nowMs = Date.now()) {
  const today = shanghaiDayKey(nowMs);
  pruneSendBucket(state.send, today, nowMs);
  pruneSendBucket(state.sendIp, today, nowMs);
  const phoneRejection = checkSendBucket(
    state.send[phoneHash], nowMs, today,
    MIGU_SEND_CODE_INTERVAL_MS, MIGU_SEND_CODE_DAILY_LIMIT,
    "验证码发送太频繁，请稍后再试", "今日验证码发送次数已达上限",
  );
  if (phoneRejection) return { rejection: phoneRejection, reservedAt: null };
  const ipRejection = ipHash ? checkSendBucket(
    state.sendIp[ipHash], nowMs, today,
    MIGU_SEND_CODE_IP_INTERVAL_MS, MIGU_SEND_CODE_IP_DAILY_LIMIT,
    "验证码发送太频繁，请稍后再试", "今日验证码发送次数已达上限",
  ) : null;
  if (ipRejection) return { rejection: ipRejection, reservedAt: null };
  recordSend(state.send, phoneHash, nowMs, today);
  if (ipHash) recordSend(state.sendIp, ipHash, nowMs, today);
  return { rejection: null, reservedAt: nowMs };
}

/**
 * Refunds the daily count of a reservation whose upstream send failed. The
 * lastSentAt stamp stays, so a failing upstream cannot be hammered either.
 */
export function releaseSendCode(state, { phoneHash, ipHash, reservedAt }, nowMs = Date.now()) {
  const today = shanghaiDayKey(nowMs);
  let released = false;
  for (const [bucket, key] of [[state.send, phoneHash], [state.sendIp, ipHash]]) {
    if (!key) continue;
    const record = bucket[key];
    if (record && record.lastSentAt === reservedAt && record.dayKey === today && record.dayCount > 0) {
      record.dayCount -= 1;
      released = true;
    }
  }
  return released;
}

const pruneWindow = (stamps, nowMs) => stamps.filter(stamp => nowMs - stamp < MIGU_LOGIN_WINDOW_MS);

const checkWindow = (stamps, limit, nowMs) => {
  if (stamps.length < limit) return null;
  return {
    code: "rate-limited",
    message: "登录尝试太频繁，请稍后再试",
    retryAfterMs: Math.max(1, stamps[0] + MIGU_LOGIN_WINDOW_MS - nowMs),
  };
};

/**
 * Records one login attempt (SMS or password) for an account/IP pair, or
 * rejects it when either sliding window is full. Attempts are recorded before
 * the upstream check so parallel guessing cannot slip through.
 */
export function recordLoginAttempt(state, { accountHash, ipHash }, nowMs = Date.now()) {
  const accountStamps = pruneWindow(state.login[accountHash] || [], nowMs);
  const accountRejection = checkWindow(accountStamps, MIGU_LOGIN_ATTEMPT_LIMIT, nowMs);
  if (accountRejection) {
    state.login[accountHash] = accountStamps;
    return { rejection: accountRejection };
  }
  const ipStamps = ipHash ? pruneWindow(state.loginIp[ipHash] || [], nowMs) : [];
  const ipRejection = ipHash ? checkWindow(ipStamps, MIGU_LOGIN_IP_ATTEMPT_LIMIT, nowMs) : null;
  if (ipRejection) {
    state.login[accountHash] = accountStamps;
    state.loginIp[ipHash] = ipStamps;
    return { rejection: ipRejection };
  }
  accountStamps.push(nowMs);
  state.login[accountHash] = accountStamps;
  if (ipHash) {
    ipStamps.push(nowMs);
    state.loginIp[ipHash] = ipStamps;
  }
  return { rejection: null };
}

/** A successful login clears the account's attempt window (the IP window stays). */
export function clearLoginAttempts(state, { accountHash }) {
  delete state.login[accountHash];
}

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

const isHash = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

/** Singleton Durable Object serializing every Migu rate-limit decision. */
export class MiguRateLimit {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.state = emptyRateState();
    this.queue = Promise.resolve();
    this.loaded = ctx.blockConcurrencyWhile(async () => {
      this.state = normalizeRateState(await ctx.storage.get(RATE_STORAGE_KEY));
    });
  }

  async fetch(request) {
    await this.loaded;
    const task = this.queue.then(() => this.handle(request));
    this.queue = task.catch(() => undefined);
    return task;
  }

  async handle(request) {
    if (request.method !== "POST") {
      return json(405, { ok: false, error: { code: "unsupported", message: "Method not allowed" } });
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return json(400, { ok: false, error: { code: "invalid-response", message: "Invalid request body" } });
    }
    const nowMs = Date.now();
    const persist = async () => { await this.ctx.storage.put(RATE_STORAGE_KEY, this.state); };
    switch (body?.action) {
      case "reserve-send-code": {
        if (!isHash(body.phoneHash) || (body.ipHash !== "" && !isHash(body.ipHash))) {
          return json(400, { ok: false, error: { code: "invalid-response", message: "Invalid rate-limit key" } });
        }
        const result = reserveSendCode(this.state, { phoneHash: body.phoneHash, ipHash: body.ipHash || "" }, nowMs);
        await persist();
        return json(200, { ok: true, rejection: result.rejection, reservedAt: result.reservedAt });
      }
      case "release-send-code": {
        if (!isHash(body.phoneHash) || !Number.isFinite(Number(body.reservedAt))) {
          return json(400, { ok: false, error: { code: "invalid-response", message: "Invalid rate-limit key" } });
        }
        const released = releaseSendCode(this.state, {
          phoneHash: body.phoneHash,
          ipHash: isHash(body.ipHash) ? body.ipHash : "",
          reservedAt: Number(body.reservedAt),
        }, nowMs);
        await persist();
        return json(200, { ok: true, released });
      }
      case "record-login-attempt": {
        if (!isHash(body.accountHash) || (body.ipHash !== "" && !isHash(body.ipHash))) {
          return json(400, { ok: false, error: { code: "invalid-response", message: "Invalid rate-limit key" } });
        }
        const result = recordLoginAttempt(this.state, { accountHash: body.accountHash, ipHash: body.ipHash || "" }, nowMs);
        await persist();
        return json(200, { ok: true, rejection: result.rejection });
      }
      case "clear-login-attempts": {
        if (!isHash(body.accountHash)) {
          return json(400, { ok: false, error: { code: "invalid-response", message: "Invalid rate-limit key" } });
        }
        clearLoginAttempts(this.state, { accountHash: body.accountHash });
        await persist();
        return json(200, { ok: true });
      }
      default:
        return json(400, { ok: false, error: { code: "unsupported", message: "Unknown rate-limit action" } });
    }
  }
}
