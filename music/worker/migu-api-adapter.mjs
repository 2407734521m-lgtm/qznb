// Migu web adapter: verifies the browser's device token, forwards whitelisted
// operations to the per-device ProviderLoginChannel Durable Object, passes the
// real connecting IP through for upstream region checks, and rewrites issued
// audio URLs through the same-origin media proxy. Mirrors provider-api-adapter.mjs.
import { isCrossSiteMusicApiRequest } from "./netease-security.mjs";
import { signMediaUrl } from "./media-signing.mjs";
import { issueProviderToken, verifyProviderToken, createMiguDeviceId } from "./provider-token.mjs";
import { MIGU_OPERATIONS, MIGU_PHONE_PATTERN } from "./migu-core.mjs";

const MAX_BODY_BYTES = 128 * 1024;

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
});

const failure = (status, code, message) => json(status, { ok: false, error: { code, message } });

export async function handleMiguApi(request, env) {
  const url = new URL(request.url);
  const route = url.pathname === "/api/migu" || url.pathname === "/api/migu/" ? "/healthz" : url.pathname.slice("/api/migu".length);
  const secret = env?.MUSIC_PROVIDER_SESSION_SECRET;
  const namespace = env?.PROVIDER_LOGIN_CHANNEL;

  if (route === "/healthz") {
    return json(200, {
      ok: true,
      provider: "migu",
      adapter: "durable-object",
      configured: Boolean(secret && namespace),
      operationCount: MIGU_OPERATIONS.length,
    });
  }
  if (route !== "/request") return failure(404, "unsupported", "Provider API route is not enabled");
  if (request.method !== "POST") return failure(405, "unsupported", "Method not allowed");
  if (isCrossSiteMusicApiRequest(request)) {
    return json(403, { ok: false, error: { code: "unsupported", message: "Cross-site request blocked" } }, { vary: "Origin" });
  }
  if (!secret || !namespace) return failure(503, "unavailable", "Provider login is not configured");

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

  const authorization = request.headers.get("authorization") || "";
  const presentedToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  let deviceId = presentedToken ? verifyProviderToken(secret, "migu", presentedToken) : null;
  if (presentedToken && !deviceId) return failure(401, "auth-required", "Device session token is invalid");
  if (!deviceId) deviceId = createMiguDeviceId();
  const sessionToken = issueProviderToken(secret, "migu", deviceId);

  // The real connecting IP only (Cloudflare sets cf-connecting-ip); never forged.
  const clientIp = request.headers.get("cf-connecting-ip") || "";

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
    console.error("[migu-api] login channel request failed:", { operation, error });
    return json(200, {
      ok: false,
      error: { code: "network", message: "Provider login channel request failed" },
      sessionToken,
    });
  }
  if (!result || typeof result.ok !== "boolean") {
    return json(200, {
      ok: false,
      error: { code: "invalid-response", message: "Provider login channel returned an unreadable answer" },
      sessionToken,
    });
  }
  if (result.ok && operation === "url" && typeof result.data?.url === "string") {
    const proxied = signMediaUrl(secret, "migu", result.data.url);
    if (proxied) {
      const data = { ...result.data, url: proxied };
      if (data.data && typeof data.data === "object" && typeof data.data.url === "string") {
        data.data = { ...data.data, url: proxied };
      }
      result = { ...result, data };
    }
  }
  return json(200, { ...result, sessionToken });
}
