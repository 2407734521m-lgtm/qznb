// Signed same-origin media URLs for provider audio whose CDNs send no CORS headers.
// The Folia audio element uses crossOrigin="anonymous", so a direct CDN URL without
// Access-Control-Allow-Origin cannot play at all; adapters rewrite issued audio URLs
// to /api/media/<provider>?u=..&exp=..&sig=.. and the proxy streams them same-origin.
import { createHmac } from "node:crypto";

export const MEDIA_URL_TTL_SECONDS = 2 * 60 * 60;

// Host suffixes an issued audio URL may point at, per provider. Signing is the primary
// gate (only URLs our adapters issued verify); the allowlist is defense in depth so a
// leaked signature cannot be replayed against an unrelated host.
export const MEDIA_HOST_SUFFIXES = {
  // KuGou serves audio from its own CDN subdomains (fs.web.kugou.com, webfs.kugou.com, ...).
  kugou: ["kugou.com", "kgcdn.com"],
  // Bodian audio and previews come from Kuwo CDN hosts (ga-sycdn.kuwo.cn, bd-er.kuwo.cn, ...).
  bodian: ["kuwo.cn"],
  // Migu media hosts observed in the spike: covers/lyrics on d.musicapp.migu.cn,
  // avatars on pl.nf.migu.cn, audio on freetyst.nf.migu.cn (code evidence; no real
  // audio URL could be captured yet because upstream region-rejects sandbox egress).
  // TODO(real-device): capture the actual audio CDN hosts on a real device and
  // adjust this list; until then the adapter fails closed on unlisted hosts.
  migu: ["d.musicapp.migu.cn", "pl.nf.migu.cn", "freetyst.nf.migu.cn"],
  // The Qishui package's own media host list (src/client.cjs HOSTS).
  qishui: [
    "365yg.com", "douyinvod.com", "douyinscdn.com", "bytefcdn.com", "bytecdn.cn",
    "byteicdn.com", "ibytedtos.com", "pstatp.com", "snssdk.com", "bytedance.com",
    "bytetos.com", "volcvideo.com", "volccdn.com", "volces.com", "volcengineapi.com",
    "douyin.com", "qishui.com", "zijieapi.com", "zjcdn.com",
  ],
};

export function isAllowedMediaHost(provider, hostname) {
  const suffixes = MEDIA_HOST_SUFFIXES[provider];
  if (!suffixes || typeof hostname !== "string") return false;
  const host = hostname.toLowerCase();
  return suffixes.some(suffix => host === suffix || host.endsWith(`.${suffix}`));
}

const toBase64Url = text => Buffer.from(text, "utf8").toString("base64url");
const fromBase64Url = value => Buffer.from(String(value || ""), "base64url").toString("utf8");

const signatureFor = (secret, provider, url, exp) =>
  createHmac("sha256", String(secret)).update(`${provider}\n${url}\n${exp}`).digest("hex");

const constantTimeEqual = (a, b) => {
  const left = String(a || "");
  const right = String(b || "");
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
};

/** Returns the same-origin proxy path for an issued audio URL, or null when it must not be proxied. */
export function signMediaUrl(secret, provider, rawUrl, nowMs = Date.now()) {
  if (!secret || typeof rawUrl !== "string") return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  if (!isAllowedMediaHost(provider, url.hostname)) return null;
  const exp = Math.floor(nowMs / 1000) + MEDIA_URL_TTL_SECONDS;
  const sig = signatureFor(secret, provider, url.toString(), exp);
  return `/api/media/${provider}?u=${toBase64Url(url.toString())}&exp=${exp}&sig=${sig}`;
}

/** Verifies a proxy request's signature, expiry and host. Returns the upstream URL or null. */
export function verifyMediaUrl(secret, provider, params, nowMs = Date.now()) {
  if (!secret) return null;
  const exp = Number(params?.exp);
  if (!Number.isSafeInteger(exp) || exp <= Math.floor(nowMs / 1000)) return null;
  let url;
  try {
    url = new URL(fromBase64Url(params?.u));
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  if (!isAllowedMediaHost(provider, url.hostname)) return null;
  const expected = signatureFor(secret, provider, url.toString(), exp);
  return constantTimeEqual(expected, params?.sig) ? url.toString() : null;
}
