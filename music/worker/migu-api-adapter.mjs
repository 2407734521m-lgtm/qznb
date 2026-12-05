// Migu web adapter: verifies the browser's device token, enforces the global
// send-code / login-attempt rate limits (singleton MiguRateLimit DO, keyed by
// phone/IP HMACs so fresh device tokens cannot reset them), forwards
// whitelisted operations to the per-device ProviderLoginChannel Durable
// Object, passes the real connecting IP through for upstream region checks,
// and rewrites issued audio URLs through the same-origin media proxy — or
// refuses them when signing fails, never leaking a raw CDN URL. Mirrors
// provider-api-adapter.mjs.
import { isCrossSiteMusicApiRequest, isMissingSameSiteEvidence, describeErrorForLog } from "./netease-security.mjs";
import { signMediaUrl } from "./media-signing.mjs";
import {
  inspectProviderToken,
  issueMiguToken,
  createMiguDeviceId,
  MIGU_TOKEN_TTL_MS,
} from "./provider-token.mjs";
import { hmacHash } from "./migu-rate-limit.mjs";
import { MIGU_OPERATIONS, MIGU_PHONE_PATTERN } from "./migu-core.mjs";

const MAX_BODY_BYTES = 128 * 1024;

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
});

const failure = (status, code, message) => json(status, { ok: false, error: { code, message } });

const callRateLimit = async (namespace, payload) => {
  const stub = namespace.get(namespace.idFromName("migu-rate-limit"));
  const response = await stub.fetch("https://migu-rate-limit/", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return response.json();
};

export async function handleMiguApi(request, env) {
  const url = new URL(request.url);
  const route = url.pathname === "/api/migu" || url.pathname === "/api/migu/" ? "/healthz" : url.pathname.slice("/api/migu".length);
  const secret = env?.MUSIC_PROVIDER_SESSION_SECRET;
  const namespace = env?.PROVIDER_LOGIN_CHANNEL;
  const rateNamespace = env?.MIGU_RATE_LIMIT;

  if (route === "/healthz") {
    return json(200, {
      ok: true,
      provider: "migu",
      adapter: "durable-object",
      configured: Boolean(secret && namespace && rateNamespace),
      rateLimitConfigured: Boolean(rateNamespace),
      operationCount: MIGU_OPERATIONS.length,
    });
  }
  if (route !== "/request") return failure(404, "unsupported", "Provider API route is not enabled");
  if (request.method !== "POST") return failure(405, "unsupported", "Method not allowed");
  // CSRF fail-closed (S1): cross-site evidence blocks as before, and a POST
  // with neither Origin nor Sec-Fetch-Site has no same-site evidence at all.
  // Browser fetches from our pages always send at least one of the two.
  if (isCrossSiteMusicApiRequest(request) || isMissingSameSiteEvidence(request)) {
    return json(403, { ok: false, error: { code: "unsupported", message: "Cross-site request blocked" } }, { vary: "Origin" });
  }
  if (!secret || !namespace || !rateNamespace) return failure(503, "unavailable", "Provider login is not configured");

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) return failure(413, "invalid-response", "Request body too large");
  let body;
  try {
    body = await request.json();
  } catch {
    return failure(400, "invalid-response", "Invalid request body");
  }
  const operation = body?.operation;
  if (!MIGU_OPERATIONS.includes(operation)) {
    return failure(400, "unsupported", "Unsupported operation");
  }
  const params = body?.params && typeof body.params === "object" && !Array.isArray(body.params) ? body.params : {};

  // Validate the phone number before it reaches the Durable Object or upstream.
  if ((operation === "login_send_code" || operation === "login_sms") && !MIGU_PHONE_PATTERN.test(String(params.phone || ""))) {
    return failure(400, "invalid-response", "手机号格式不正确");
  }

  const nowMs = Date.now();
  const authorization = request.headers.get("authorization") || "";
  const presentedToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const inspected = presentedToken ? inspectProviderToken(secret, "migu", presentedToken, nowMs) : null;
  if (presentedToken && !inspected) return failure(401, "auth-required", "Device session token is invalid");
  // An authentic but expired token re-issues for the same deviceId (S11): the
  // DO session behind it survives, so the browser keeps its Migu login. The
  // original expiry is preserved while the token is still valid.
  const deviceId = inspected ? inspected.deviceId : createMiguDeviceId();
  const tokenExp = inspected && !inspected.expired && inspected.exp ? inspected.exp : nowMs + MIGU_TOKEN_TTL_MS;
  const sessionToken = issueMiguToken(secret, deviceId, tokenExp);

  // The real connecting IP only (Cloudflare sets cf-connecting-ip); never forged.
  const clientIp = request.headers.get("cf-connecting-ip") || "";
  const ipHash = clientIp ? hmacHash(secret, "ip", clientIp) : "";

  // Global rate limits (B1/B6), enforced before the session DO is touched so
  // they hold with no token, a fresh token, or a rotated one alike. A
  // rate-limit outage fails closed for the guarded operations: no SMS and no
  // login attempt goes out uncounted.
  let sendReservation = null;
  let loginAccountHash = "";
  if (operation === "login_send_code") {
    const phoneHash = hmacHash(secret, "phone", String(params.phone));
    let verdict;
    try {
      verdict = await callRateLimit(rateNamespace, { action: "reserve-send-code", phoneHash, ipHash });
    } catch (error) {
      console.error("[migu-api] rate limit reservation failed:", { operation, error: describeErrorForLog(error) });
      return json(200, { ok: false, error: { code: "unavailable", message: "验证码发送失败，请稍后再试" }, sessionToken });
    }
    if (!verdict?.ok) {
      return json(200, { ok: false, error: { code: "unavailable", message: "验证码发送失败，请稍后再试" }, sessionToken });
    }
    if (verdict.rejection) {
      return json(200, {
        ok: false,
        error: { code: verdict.rejection.code, message: verdict.rejection.message },
        data: { retryAfterMs: verdict.rejection.retryAfterMs },
        sessionToken,
      });
    }
    sendReservation = { phoneHash, ipHash, reservedAt: verdict.reservedAt };
  }
  if (operation === "login_sms" || operation === "login_np") {
    const account = operation === "login_sms" ? String(params.phone) : String(params.username || "").trim();
    loginAccountHash = hmacHash(secret, "login-account", account);
    let verdict;
    try {
      verdict = await callRateLimit(rateNamespace, { action: "record-login-attempt", accountHash: loginAccountHash, ipHash });
    } catch (error) {
      console.error("[migu-api] login attempt recording failed:", { operation, error: describeErrorForLog(error) });
      return json(200, { ok: false, error: { code: "unavailable", message: "咪咕暂时不可用，请稍后重试" }, sessionToken });
    }
    if (!verdict?.ok) {
      return json(200, { ok: false, error: { code: "unavailable", message: "咪咕暂时不可用，请稍后重试" }, sessionToken });
    }
    if (verdict.rejection) {
      return json(200, {
        ok: false,
        error: { code: verdict.rejection.code, message: verdict.rejection.message },
        data: { retryAfterMs: verdict.rejection.retryAfterMs },
        sessionToken,
      });
    }
  }

  const releaseReservation = async () => {
    if (!sendReservation) return;
    try {
      await callRateLimit(rateNamespace, { action: "release-send-code", ...sendReservation });
    } catch {
      // Best effort: an unreleased reservation only keeps the daily count.
    }
  };

  const stub = namespace.get(namespace.idFromName(`migu:${deviceId}`));
  let result;
  try {
    const response = await stub.fetch("https://provider-login-channel/request", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-provider": "migu",
        "x-device-id": deviceId,
        ...(clientIp ? { "x-client-ip": clientIp } : {}),
      },
      body: JSON.stringify({ operation, params }),
    });
    result = await response.json();
  } catch (error) {
    console.error("[migu-api] login channel request failed:", { operation, error: describeErrorForLog(error) });
    await releaseReservation();
    return json(200, {
      ok: false,
      error: { code: "network", message: "Provider login channel request failed" },
      sessionToken,
    });
  }
  if (!result || typeof result.ok !== "boolean") {
    await releaseReservation();
    return json(200, {
      ok: false,
      error: { code: "invalid-response", message: "Provider login channel returned an unreadable answer" },
      sessionToken,
    });
  }
  if (sendReservation && !result.ok) await releaseReservation();
  if (loginAccountHash && result.ok) {
    try {
      await callRateLimit(rateNamespace, { action: "clear-login-attempts", accountHash: loginAccountHash });
    } catch {
      // Best effort: the window expires on its own within ten minutes.
    }
  }
  if (result.ok && operation === "url") {
    // Fail-closed media signing (B5): an unsigned upstream URL never reaches
    // the browser. Protocol-relative URLs are completed to https first.
    const rawUrl = typeof result.data?.url === "string" ? result.data.url : "";
    const normalizedUrl = rawUrl.startsWith("//") ? `https:${rawUrl}` : rawUrl;
    const proxied = normalizedUrl ? signMediaUrl(secret, "migu", normalizedUrl) : null;
    if (!proxied) {
      result = { ok: false, error: { code: "unavailable", message: "咪咕播放地址暂时不可用" } };
    } else {
      const data = { ...result.data, url: proxied };
      if (data.data && typeof data.data === "object" && typeof data.data.url === "string") {
        data.data = { ...data.data, url: proxied };
      }
      result = { ...result, data };
    }
  }
  return json(200, { ...result, sessionToken });
}
