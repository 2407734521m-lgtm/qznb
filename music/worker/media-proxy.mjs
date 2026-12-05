// Same-origin streaming proxy for signed provider audio URLs (see media-signing.mjs).
// Range requests pass through so seeking works; only URLs our adapters signed verify.
import { verifyMediaUrl } from "./media-signing.mjs";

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
  try {
    response = await fetch(upstream, { method: request.method, headers, redirect: "follow" });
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
