// Pure helpers for the Kugou Worker adapter (kept import-free of generated modules
// so music/scripts/test-provider-logins.mjs can exercise them directly).
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { signMediaUrl } from "./media-signing.mjs";

export const KUGOU_PREFIX = "/api/kugou";
export const DEVICE_COOKIE_MAX_AGE = 180 * 24 * 60 * 60;
export const DFID_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
export const DEVICE_KEYS = ["KUGOU_API_GUID", "KUGOU_API_MID", "KUGOU_API_DEV", "KUGOU_API_MAC", "KUGOU_API_WEBGL"];
export const MEDIA_FIELDS = ["url", "play_url", "playUrl", "audio_url", "backup_url"];

export const parseCookieString = (value = "") => {
  const result = {};
  for (const pair of String(value).split(";")) {
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const key = pair.slice(0, index).trim();
    const raw = pair.slice(index + 1).trim();
    if (!key) continue;
    try {
      result[decodeURIComponent(key)] = decodeURIComponent(raw);
    } catch {
      result[key] = raw;
    }
  }
  return result;
};

// Folia's transport sends the cookie parameter as a "k=v;k2=v2" string; JSON objects are accepted too.
export const parseCookieParam = value => {
  if (!value) return {};
  if (typeof value === "object") return value;
  const text = String(value).trim();
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return parseCookieString(text);
};

export const md5Hex = text => createHash("md5").update(text).digest("hex");
const randomHex = bytes => randomBytes(bytes).toString("hex").toUpperCase();

// The Electron bridge's device identity shape, which KuGou's risk service accepts more
// reliably than the upstream server defaults (a fixed 02:00 MAC reads as fake).
export const createDeviceIdentity = () => {
  const guid = randomUUID().replace(/-/g, "").toUpperCase();
  return {
    KUGOU_API_GUID: guid,
    KUGOU_API_MID: BigInt(`0x${md5Hex(guid)}`).toString(10),
    KUGOU_API_DEV: randomHex(5),
    KUGOU_API_MAC: Array.from(randomBytes(6), byte => byte.toString(16).padStart(2, "0")).join(":").toUpperCase(),
    KUGOU_API_WEBGL: BigInt(`0x${randomHex(8)}`).toString(10),
  };
};

export const deviceCookieHeader = (name, value, maxAge) =>
  `${name}=${value}; Path=${KUGOU_PREFIX}; Max-Age=${maxAge}; SameSite=Lax; Secure`;

// Module cookies arrive as bare "name=value" strings. The register_dev module pushes
// "dfid=undefined" when KuGou returns no dfid; never send that to the browser.
export const cleanModuleCookies = cookies => {
  const entries = Array.isArray(cookies) ? cookies : typeof cookies === "string" ? [cookies] : [];
  const headers = [];
  for (const entry of entries) {
    if (typeof entry !== "string") continue;
    const pair = entry.split(";")[0].trim();
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!name || !value || value === "undefined" || value === "null") continue;
    headers.push(deviceCookieHeader(name, value, name === "dfid" ? DFID_COOKIE_MAX_AGE : DEVICE_COOKIE_MAX_AGE));
  }
  return headers;
};

export const rewriteMediaValue = (secret, value) => {
  if (typeof value === "string") return signMediaUrl(secret, "kugou", value) || value;
  if (Array.isArray(value)) return value.map(item => rewriteMediaValue(secret, item));
  return value;
};

// Rewrites playable URL fields in place; the response shape stays exactly what the module returned.
export const rewriteMediaUrls = (secret, node, depth = 0) => {
  if (!secret || !node || typeof node !== "object" || depth > 4) return;
  if (Array.isArray(node)) {
    node.forEach(item => rewriteMediaUrls(secret, item, depth + 1));
    return;
  }
  for (const field of MEDIA_FIELDS) {
    if (field in node) node[field] = rewriteMediaValue(secret, node[field]);
  }
  for (const value of Object.values(node)) rewriteMediaUrls(secret, value, depth + 1);
};
