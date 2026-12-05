// Shared web adapter for the Qishui/Bodian login channels: verifies the browser's
// device token, forwards operations to the per-device Durable Object, and rewrites
// issued audio URLs through the same-origin media proxy.
import { isCrossSiteMusicApiRequest } from "./netease-security.mjs";
import { signMediaUrl } from "./media-signing.mjs";
import { issueProviderToken, verifyProviderToken, createBodianDeviceId } from "./provider-token.mjs";
import { createQishuiDeviceId, QISHUI_OPERATIONS, BODIAN_OPERATIONS } from "../folia/worker/provider-modules.generated.ts";

const OPERATIONS = { qishui: QISHUI_OPERATIONS, bodian: BODIAN_OPERATIONS };
const MAX_BODY_BYTES = 128 * 1024;

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
});

const failure = (status, code, message) => json(status, { ok: false, error: { code, message } });

export function createProviderApiHandler(provider) {
  const prefix = `/api/${provider}`;
  return async function handleProviderApi(request, env) {
    const url = new URL(request.url);
    const route = url.pathname === prefix || url.pathname === `${prefix}/` ? "/healthz" : url.pathname.slice(prefix.length);
    const secret = env?.MUSIC_PROVIDER_SESSION_SECRET;
    const namespace = env?.PROVIDER_LOGIN_CHANNEL;

    if (route === "/healthz") {
      return json(200, {
        ok: true,
        provider,
        adapter: "durable-object",
        configured: Boolean(secret && namespace),
        operationCount: OPERATIONS[provider].length,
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
    if (!OPERATIONS[provider].includes(operation)) {
      return failure(400, "unsupported", "Unsupported operation");
    }
    const params = body?.params && typeof body.params === "object" && !Array.isArray(body.params) ? body.params : {};

    const authorization = request.headers.get("authorization") || "";
    const presentedToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    let deviceId = presentedToken ? verifyProviderToken(secret, provider, presentedToken) : null;
    if (presentedToken && !deviceId) return failure(401, "auth-required", "Device session token is invalid");
    if (!deviceId) {
      deviceId = provider === "qishui" ? createQishuiDeviceId() : createBodianDeviceId();
    }
    const sessionToken = issueProviderToken(secret, provider, deviceId);

    const stub = namespace.get(namespace.idFromName(`${provider}:${deviceId}`));
    let result;
    try {
      const response = await stub.fetch("https://provider-login-channel/request", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-provider": provider,
          "x-device-id": deviceId,
        },
        body: JSON.stringify({ operation, params }),
      });
      result = await response.json();
    } catch (error) {
      console.error("[provider-api] login channel request failed:", { provider, operation, error });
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
    if (result.ok && operation === "audio" && typeof result.data?.url === "string") {
      const proxied = signMediaUrl(secret, provider, result.data.url);
      if (proxied) result = { ...result, data: { ...result.data, url: proxied } };
    }
    return json(200, { ...result, sessionToken });
  };
}
