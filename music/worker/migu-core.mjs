// Migu operation core for the Folia Worker: whitelist dispatch, DO session handling
// (pacmtoken rotation, SMS rate limiting) and upstream result shaping. The SDK
// functions are injected by the generated registry (folia/worker/migu-modules.generated.ts)
// so this file stays plain JS and unit-testable with fakes. The browser only ever
// holds an HMAC device token; the pacmtoken never leaves the Durable Object.
import { createHash } from "node:crypto";

export const MIGU_OPERATIONS = [
  "search",
  "search_singer",
  "search_album",
  "search_playlist",
  "song_info",
  "lyric",
  "mrc",
  "url",
  "can_listen",
  "login_send_code",
  "login_sms",
  "login_np",
  "login_status",
  "logout",
  "user_header",
  "user_my_list",
];

export const MIGU_TONE_FLAGS = ["LQ", "PQ", "HQ", "SQ", "ZQ24", "ZQ32", "Z3D"];
export const MIGU_PHONE_PATTERN = /^1[3-9]\d{9}$/;
export const MIGU_SEND_CODE_INTERVAL_MS = 60 * 1000;
export const MIGU_SEND_CODE_DAILY_LIMIT = 10;

const ok = data => ({ ok: true, data });
const fail = (code, message, data) => ({
  ok: false,
  error: { code, message },
  ...(data !== undefined ? { data } : {}),
});

const text = (value, max = 512) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const pageOf = value => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 1000 ? page : 1;
};
const sizeOf = (value, fallback = 20) => {
  const size = Number(value);
  return Number.isSafeInteger(size) && size >= 1 && size <= 100 ? size : fallback;
};

export const hashPhone = phone => createHash("sha256").update(String(phone)).digest("hex");

/**
 * Pure rate-limit decision for login_send_code. `rate` is the DO-stored record
 * ({ phoneHash, lastSentAt, dayKey, dayCount } | null); returns the rejection
 * ({ code, message, retryAfterMs }) or null when sending is allowed, plus the
 * record to persist after a successful send.
 */
export function checkSendCodeRate(rate, phone, nowMs = Date.now()) {
  const phoneHash = hashPhone(phone);
  const dayKey = new Date(nowMs).toISOString().slice(0, 10);
  const samePhone = rate && rate.phoneHash === phoneHash;
  const dayCount = samePhone && rate.dayKey === dayKey ? rate.dayCount : 0;
  if (samePhone && nowMs - rate.lastSentAt < MIGU_SEND_CODE_INTERVAL_MS) {
    return {
      rejection: {
        code: "rate-limited",
        message: "验证码发送太频繁，请稍后再试",
        retryAfterMs: MIGU_SEND_CODE_INTERVAL_MS - (nowMs - rate.lastSentAt),
      },
      nextRate: rate,
    };
  }
  if (dayCount >= MIGU_SEND_CODE_DAILY_LIMIT) {
    return {
      rejection: { code: "rate-limited", message: "今日验证码发送次数已达上限", retryAfterMs: null },
      nextRate: rate,
    };
  }
  return { rejection: null, nextRate: { phoneHash, lastSentAt: nowMs, dayKey, dayCount: dayCount + 1 } };
}

/**
 * Rotation rule: a ckfetch response carries newPacmToken ('' when upstream did
 * not rotate). Only a non-empty value different from the current one may replace
 * the stored token; an empty string must never overwrite it.
 */
export function applyRotation(session, newPacmToken) {
  if (!session || typeof newPacmToken !== "string" || !newPacmToken) return session;
  if (newPacmToken === session.pacmtoken) return session;
  return { ...session, pacmtoken: newPacmToken, updatedAt: Date.now() };
}

const upstreamOk = result => result && typeof result === "object" && String(result.code) === "000000";

const unwrapCatalog = result => {
  if (!result || typeof result !== "object") return fail("invalid-response", "咪咕返回了无法识别的响应");
  if (!upstreamOk(result)) {
    return fail("unavailable", text(result.info, 200) || "咪咕暂时不可用", { code: String(result.code ?? "") });
  }
  return ok(result.data ?? result);
};

const cannotInfo = result => {
  const data = result?.data;
  if (!data || typeof data !== "object" || !data.cannotCode) return null;
  return {
    cannotCode: String(data.cannotCode),
    message: text(data.dialogInfo?.text, 200) || "该内容暂时无法播放",
    freeListenType: data.freeListenType ?? null,
  };
};

const urlRefusal = info => fail(
  info.cannotCode === "440001" ? "region-restricted" : "unavailable",
  info.message,
  { cannotCode: info.cannotCode, freeListenType: info.freeListenType },
);

/**
 * Creates the per-device Migu API. `sessions` is the Durable Object repository:
 * { get(), set(session), clear(), getRate(), setRate(rate) }.
 * `sdk` carries the vendored upstream functions (see the generated registry).
 * Each request runs inside sdk.withContext({ clientIp, deviceId }) when present so
 * the patched h5fetch can pass the real client IP through and reuse a stable
 * upstream device id; the IP is only ever the real connecting IP, never forged.
 */
export function createMiguApiCore(sdk, { sessions } = {}) {
  const session = () => sessions?.get() || null;

  const ensureDeviceId = () => {
    const current = session();
    if (current?.miguDeviceId) return current.miguDeviceId;
    const deviceId = sdk.createDeviceId();
    sessions?.set({ ...(current || {}), miguDeviceId: deviceId, updatedAt: Date.now() });
    return deviceId;
  };

  const storeLogin = async token => {
    const { pacmToken, body } = await sdk.getPacmToken(token);
    if (!upstreamOk(body) || !pacmToken) {
      return fail("auth-required", text(body?.info, 200) || "咪咕登录校验失败，请重试");
    }
    const data = body.data || {};
    sessions?.set({
      pacmtoken: pacmToken,
      userId: text(String(data.userId ?? ""), 64),
      msisdnMasked: text(String(data.msisdn ?? ""), 32),
      miguDeviceId: ensureDeviceId(),
      updatedAt: Date.now(),
    });
    return ok({ loggedIn: true, userId: text(String(data.userId ?? ""), 64), msisdnMasked: text(String(data.msisdn ?? ""), 32) });
  };

  const loginFromAuthn = async authnResult => {
    if (!authnResult || typeof authnResult !== "object" || authnResult.error) {
      return fail("auth-required", text(authnResult?.error, 200) || "咪咕登录失败，请重试");
    }
    if (Number(authnResult.status) !== 2000 || !authnResult.result?.token) {
      const risk = authnResult.result?.risk_msg || authnResult.message;
      return fail("auth-required", text(risk, 200) || "咪咕登录失败，请检查后重试", { status: authnResult.status ?? null });
    }
    return storeLogin(authnResult.result.token);
  };

  const operations = {
    async search(params) {
      const keyword = text(params.text, 200);
      if (!keyword) return fail("invalid-response", "缺少搜索关键词");
      return unwrapCatalog(await sdk.searchSong(keyword, pageOf(params.page)));
    },
    async search_singer(params) {
      const keyword = text(params.text, 200);
      if (!keyword) return fail("invalid-response", "缺少搜索关键词");
      return unwrapCatalog(await sdk.searchSinger(keyword, pageOf(params.page)));
    },
    async search_album(params) {
      const keyword = text(params.text, 200);
      if (!keyword) return fail("invalid-response", "缺少搜索关键词");
      return unwrapCatalog(await sdk.searchAlbum(keyword, pageOf(params.page)));
    },
    async search_playlist(params) {
      const keyword = text(params.text, 200);
      if (!keyword) return fail("invalid-response", "缺少搜索关键词");
      return unwrapCatalog(await sdk.searchPlaylist(keyword, pageOf(params.page)));
    },
    async song_info(params) {
      const contentIds = text(params.contentIds, 2000);
      const songIds = text(params.songIds, 2000);
      if (contentIds) return unwrapCatalog(await sdk.getSongInfoByContentIds(contentIds));
      if (songIds) return unwrapCatalog(await sdk.getSongInfoBySongIds(songIds));
      return fail("invalid-response", "缺少歌曲标识");
    },
    async lyric(params) {
      const contentId = text(params.contentId, 64);
      if (!contentId) return fail("invalid-response", "缺少歌曲标识");
      const type = params.type === "lrc,trc" ? "lrc,trc" : "lrc";
      const result = await sdk.getLyric(contentId, type);
      if (!result?.success) return fail("unavailable", text(result?.error, 200) || "歌词暂时不可用");
      return ok({ lrc: result.lrc || "", lrcUrl: result.lrcUrl || "", trc: result.trc || "", trcUrl: result.trcUrl || "" });
    },
    async mrc(params) {
      const contentId = text(params.contentId, 64);
      if (!contentId) return fail("invalid-response", "缺少歌曲标识");
      const type = params.type === "standard" ? "standard" : "mg";
      const result = await sdk.getMrc(contentId, type);
      if (!result?.success) return fail("unavailable", text(result?.error, 200) || "逐字歌词暂时不可用");
      return ok({ mrc: result.mrc || "", mrcUrl: result.mrcUrl || "", type });
    },
    async can_listen(params) {
      const contentIds = text(params.contentIds, 2000) || text(params.contentId, 64);
      if (!contentIds) return fail("invalid-response", "缺少歌曲标识");
      return unwrapCatalog(await sdk.checkCanListen(contentIds));
    },
    async url(params) {
      const contentId = text(params.contentId, 64);
      const copyrightId = text(params.copyrightId, 64);
      if (!contentId || !copyrightId) return fail("invalid-response", "缺少歌曲标识");
      const toneFlag = MIGU_TONE_FLAGS.includes(params.toneFlag) ? params.toneFlag : "PQ";
      const pacmtoken = session()?.pacmtoken || "";
      let refusal = null;
      try {
        const v2 = await sdk.getUrlV2(contentId, copyrightId, toneFlag, pacmtoken);
        if (v2?.data?.url) return ok({ url: String(v2.data.url), toneFlag, source: "v2", data: v2.data });
        refusal = cannotInfo(v2);
        if (!refusal && v2 && !upstreamOk(v2)) refusal = null; // technical failure: fall through to h5
      } catch {
        refusal = null;
      }
      try {
        const h5 = await sdk.getUrlH5V24({ contentId, copyrightId, toneFlag });
        if (h5?.data?.url) return ok({ url: String(h5.data.url), toneFlag, source: "h5", data: h5.data });
        refusal = cannotInfo(h5) || refusal;
      } catch {
        // Keep the v2 refusal when the fallback also fails.
      }
      if (refusal) return urlRefusal(refusal);
      return fail("unavailable", "咪咕播放地址暂时不可用");
    },
    async login_send_code(params) {
      const phone = text(params.phone, 20);
      if (!MIGU_PHONE_PATTERN.test(phone)) return fail("invalid-response", "手机号格式不正确");
      const { rejection, nextRate } = checkSendCodeRate(sessions?.getRate() || null, phone);
      if (rejection) return fail(rejection.code, rejection.message, { retryAfterMs: rejection.retryAfterMs });
      const result = await sdk.loginPhone.getMsgCode(phone);
      if (!result || typeof result !== "object" || result.error) {
        return fail("unavailable", text(result?.error, 200) || "验证码发送失败，请稍后再试");
      }
      if (Number(result.status) !== 2000) {
        return fail("unavailable", text(result.message, 200) || "验证码发送失败，请稍后再试", { status: result.status ?? null });
      }
      sessions?.setRate(nextRate);
      return ok({ sent: true });
    },
    async login_sms(params) {
      const phone = text(params.phone, 20);
      const code = text(params.code, 12);
      if (!MIGU_PHONE_PATTERN.test(phone)) return fail("invalid-response", "手机号格式不正确");
      if (!/^\d{4,8}$/.test(code)) return fail("invalid-response", "验证码格式不正确");
      return loginFromAuthn(await sdk.loginPhone.authn(phone, code));
    },
    async login_np(params) {
      const username = text(params.username, 128);
      const password = typeof params.password === "string" ? params.password : "";
      if (!username || !password) return fail("invalid-response", "缺少账号或密码");
      // The password is used for this one upstream call only: never stored, never logged.
      return loginFromAuthn(await sdk.loginNP.authn(username, password));
    },
    async login_status() {
      const current = session();
      if (!current?.pacmtoken) return ok({ loggedIn: false });
      const checked = await sdk.checkToken(current.pacmtoken);
      if (!upstreamOk(checked)) {
        sessions?.clear();
        return ok({ loggedIn: false });
      }
      let header = null;
      if (current.userId) {
        try {
          const result = await sdk.getUserHeader(current.userId);
          if (upstreamOk(result)) header = result.data?.userInfoItem || result.data || null;
        } catch {
          header = null;
        }
      }
      return ok({
        loggedIn: true,
        userId: current.userId || "",
        msisdnMasked: current.msisdnMasked || "",
        nickname: text(header?.nickName, 64),
        avatar: text(header?.bigIcon || header?.middleIcon || header?.smallIcon, 512),
      });
    },
    async logout() {
      const current = session();
      if (current?.pacmtoken) {
        try {
          await sdk.logout(current.pacmtoken);
        } catch {
          // Local logout proceeds even when upstream is unreachable.
        }
      }
      sessions?.clear();
      return ok({ loggedIn: false });
    },
    async user_header(params) {
      const userId = text(params.userId, 64) || session()?.userId || "";
      if (!userId) return fail("invalid-response", "缺少用户标识");
      return unwrapCatalog(await sdk.getUserHeader(userId));
    },
    async user_my_list(params) {
      const current = session();
      if (!current?.pacmtoken) return fail("auth-required", "请先登录咪咕");
      const result = await sdk.getUserMyList(current.pacmtoken, 0, pageOf(params.page), sizeOf(params.size));
      const rotated = applyRotation(current, result?.newPacmToken);
      if (rotated !== current) sessions?.set(rotated);
      return unwrapCatalog(result?.data);
    },
  };

  return {
    async request(operation, params = {}, context = {}) {
      const handler = operations[operation];
      if (!handler) return fail("unsupported", "Unsupported operation");
      const run = () => handler(params && typeof params === "object" ? params : {});
      if (typeof sdk.withContext === "function") {
        return sdk.withContext({ clientIp: context.clientIp || "", deviceId: ensureDeviceId() }, run);
      }
      return run();
    },
  };
}
