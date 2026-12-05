// Kugou web API adapter: runs the allowlisted KuGouMusicApi modules inside the Worker,
// mirroring the upstream server.js contract Folia's web transport expects (GET routes,
// cookie parameter merging, device cookies, module { status, body, cookie } answers).
import kugouRequestPkg from "../folia/node_modules/kugoumusicapi/util/request.js";
import { KUGOU_MODULES } from "../folia/worker/kugou-modules.generated.ts";
import { isCrossSiteMusicApiRequest } from "./netease-security.mjs";
import {
  KUGOU_PREFIX as PREFIX,
  DEVICE_KEYS,
  DEVICE_COOKIE_MAX_AGE,
  parseCookieString,
  parseCookieParam,
  md5Hex,
  createDeviceIdentity,
  deviceCookieHeader,
  cleanModuleCookies,
  rewriteMediaValue,
  rewriteMediaUrls,
} from "./kugou-helpers.mjs";

const createRequest = kugouRequestPkg?.createRequest || kugouRequestPkg?.default?.createRequest;
const allowed = new Map(KUGOU_MODULES.map(item => [item.route, item]));
// Routes whose answers carry playable audio URLs the browser must fetch through the media proxy.
const MEDIA_ROUTES = new Set(["/song/url", "/krm/audio", "/user/cloud/url"]);
// Caller-supplied values that would turn this adapter into a proxy or spoof the client IP.
const STRIPPED_PARAMS = ["ip", "realIP", "proxy", "headers", "domain", "ua", "timeout", "crypto"];

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
});

const buildQuery = async (request, url) => {
  const params = {};
  for (const [key, value] of url.searchParams.entries()) params[key] = value;
  if (request.method === "POST") {
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => null);
      if (body && typeof body === "object") Object.assign(params, body);
    } else if (contentType.includes("application/x-www-form-urlencoded")) {
      const body = await request.formData().catch(() => null);
      if (body) for (const [key, value] of body.entries()) params[key] = String(value);
    }
  }
  const { cookie: cookieParam, ...rest } = params;
  for (const key of STRIPPED_PARAMS) delete rest[key];

  const browserCookies = parseCookieString(request.headers.get("cookie") || "");
  const cookie = { ...browserCookies, ...parseCookieParam(cookieParam) };
  // Authorization may carry "token=..;userid=.." like the upstream server accepts.
  const authorization = request.headers.get("authorization");
  if (authorization) Object.assign(cookie, parseCookieString(authorization));

  const issuedDeviceCookies = [];
  const missingDeviceKeys = DEVICE_KEYS.filter(key => !cookie[key]);
  if (missingDeviceKeys.length) {
    const identity = createDeviceIdentity();
    // A browser that kept its GUID but lost the rest keeps its MID derivation stable.
    if (cookie.KUGOU_API_GUID && !cookie.KUGOU_API_MID) {
      identity.KUGOU_API_MID = BigInt(`0x${md5Hex(cookie.KUGOU_API_GUID)}`).toString(10);
    }
    for (const key of missingDeviceKeys) {
      cookie[key] = identity[key];
      issuedDeviceCookies.push(deviceCookieHeader(key, identity[key], DEVICE_COOKIE_MAX_AGE));
    }
  }
  return { query: { ...rest, cookie }, issuedDeviceCookies };
};

const handleLegacyPlayInfo = async (url, secret) => {
  const hash = url.searchParams.get("hash") || "";
  if (!/^[A-Fa-f0-9]{16,64}$/.test(hash)) return json(400, { code: 400, msg: "Invalid hash" });
  const target = new URL("https://m.kugou.com/app/i/getSongInfo.php");
  target.searchParams.set("cmd", "playInfo");
  target.searchParams.set("hash", hash);
  let response;
  try {
    response = await fetch(target, {
      headers: {
        "user-agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36",
      },
    });
  } catch {
    return json(502, { code: 502, msg: "KuGou legacy playInfo request failed" });
  }
  const text = await response.text().catch(() => "");
  if (!response.ok) {
    return new Response(text || JSON.stringify({ code: response.status, msg: "KuGou legacy playInfo failed" }), {
      status: response.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json(502, { code: 502, msg: "KuGou legacy playInfo returned an unreadable body" });
  }
  if (secret) {
    for (const field of ["url", "backup_url"]) {
      if (field in body) body[field] = rewriteMediaValue(secret, body[field]);
    }
    if (body?.data && typeof body.data === "object") {
      for (const field of ["url", "backup_url"]) {
        if (field in body.data) body.data[field] = rewriteMediaValue(secret, body.data[field]);
      }
    }
  }
  return json(200, body);
};

export async function handleKugouApi(request, env) {
  const url = new URL(request.url);
  const route = url.pathname === PREFIX || url.pathname === `${PREFIX}/`
    ? "/healthz"
    : url.pathname.slice(PREFIX.length);

  if (route === "/healthz") {
    return json(200, {
      ok: true,
      provider: "kugou",
      adapter: "workers-fetch",
      routeCount: KUGOU_MODULES.length,
      upstream: "MakcRe/KuGouMusicApi@1.6.0",
    });
  }
  if (isCrossSiteMusicApiRequest(request)) {
    return json(403, { code: 403, msg: "Cross-site request blocked" }, { vary: "Origin" });
  }
  if (route === "/legacy-play-info") {
    if (request.method !== "GET") return json(405, { code: 405, msg: "Method not allowed" });
    return handleLegacyPlayInfo(url, env?.MUSIC_PROVIDER_SESSION_SECRET);
  }
  // The package has no logout module; Folia clears its local session either way.
  if (route === "/logout") {
    return json(200, { status: 1, error_code: 0, data: {} });
  }

  const definition = allowed.get(route);
  if (!definition) return json(404, { code: 404, msg: "KuGou API route is not enabled" });
  if (request.method !== "GET" && request.method !== "POST") {
    return json(405, { code: 405, msg: "Method not allowed" });
  }

  const { query, issuedDeviceCookies } = await buildQuery(request, url);
  const clientIp = request.headers.get("cf-connecting-ip") || "";
  const requestFactory = config => {
    if (clientIp) config.ip = clientIp;
    return createRequest(config);
  };

  const sendResult = result => {
    const body = result?.body ?? {};
    if (MEDIA_ROUTES.has(route)) rewriteMediaUrls(env?.MUSIC_PROVIDER_SESSION_SECRET, body);
    const headers = new Headers({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    for (const header of [...issuedDeviceCookies, ...cleanModuleCookies(result?.cookie)]) {
      headers.append("set-cookie", header);
    }
    const status = Number(result?.status);
    return new Response(JSON.stringify(body), {
      status: status >= 200 && status < 600 ? status : 200,
      headers,
    });
  };

  try {
    return sendResult(await definition.handler(query, requestFactory));
  } catch (error) {
    if (error && typeof error === "object" && "body" in error) return sendResult(error);
    console.error("[kugou-worker] upstream request failed", {
      route,
      message: String(error?.message || error).slice(0, 240),
    });
    return json(502, { code: 502, msg: "KuGou upstream request failed" });
  }
}
