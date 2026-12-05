// Same-origin streaming proxy for signed provider audio URLs (see media-signing.mjs).
// Range requests pass through so seeking works; only URLs our adapters signed verify.
// Redirects are followed manually, one hop at a time, and every hop must stay
// on the provider's media host allowlist — a signed URL must not become an
// open redirector to an arbitrary host.
import { verifyMediaUrl, isAllowedMediaHost } from "./media-signing.mjs";

const MAX_REDIRECT_HOPS = 5;

const PASSTHROUGH_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "etag",
  "last-modified",
];

const jsonError = (status, msg) => new Response(
  JSON.stringify({ code: status, msg }),
  { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } },
);

export async function handleMediaProxy(request, env, provider) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonError(405, "Method not allowed");
  }
  const secret = env?.MUSIC_PROVIDER_SESSION_SECRET;
  if (!secret) return jsonError(503, "Media proxy is not configured");
  const url = new URL(request.url);
  const upstream = verifyMediaUrl(secret, provider, {
    u: url.searchParams.get("u"),
    exp: url.searchParams.get("exp"),
    sig: url.searchParams.get("sig"),
  });
  if (!upstream) return jsonError(403, "Media URL is not valid");

  const headers = {};
  const range = request.headers.get("range");
  if (range) headers.range = range;
  const ifRange = request.headers.get("if-range");
  if (ifRange) headers["if-range"] = ifRange;

  let response;
  let current = upstream;
  try {
    for (let hop = 0; ; hop += 1) {
      response = await fetch(current, { method: request.method, headers, redirect: "manual" });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get("location");
      if (!location || hop >= MAX_REDIRECT_HOPS) return jsonError(502, "Media upstream request failed");
      let next;
      try {
        next = new URL(location, current);
      } catch {
        return jsonError(502, "Media upstream request failed");
      }
      if (!["http:", "https:"].includes(next.protocol) || next.username || next.password
        || !isAllowedMediaHost(provider, next.hostname)) {
        return jsonError(502, "Media redirect left the provider allowlist");
      }
      current = next.toString();
      await response.body?.cancel().catch(() => undefined);
    }
  } catch {
    return jsonError(502, "Media upstream request failed");
  }
  const outHeaders = new Headers();
  for (const name of PASSTHROUGH_HEADERS) {
    const value = response.headers.get(name);
    if (value) outHeaders.set(name, value);
  }
  // The audio element is same-origin here; the header also lets the analyser read samples.
  outHeaders.set("access-control-allow-origin", "*");
  outHeaders.set("cache-control", "private, max-age=3600");
  return new Response(response.body, { status: response.status, headers: outHeaders });
}
