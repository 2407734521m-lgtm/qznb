// Device session tokens for the Qishui/Bodian web adapters, plus the AES-GCM helpers
// the login Durable Object uses to seal stored provider sessions.
// A token names one browser device session ({ p, d, v }); it carries no account
// credential itself — the session lives in the Durable Object behind it.
import { createHmac } from "node:crypto";

const TOKEN_VERSION = 1;

const toBase64Url = text => Buffer.from(text, "utf8").toString("base64url");
const fromBase64Url = value => Buffer.from(String(value || ""), "base64url").toString("utf8");

const hmacHex = (secret, payload) =>
  createHmac("sha256", String(secret)).update(payload).digest("hex");

const constantTimeEqual = (a, b) => {
  const left = String(a || "");
  const right = String(b || "");
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
};

export function isValidDeviceId(provider, deviceId) {
  if (typeof deviceId !== "string") return false;
  // Qishui device ids are 19 digits (the package's createQishuiDeviceId); Bodian and Migu use 32 hex chars.
  if (provider === "qishui") return /^\d{19}$/.test(deviceId);
  if (provider === "bodian" || provider === "migu") return /^[a-f0-9]{32}$/.test(deviceId);
  return false;
}

export function issueProviderToken(secret, provider, deviceId) {
  const payload = toBase64Url(JSON.stringify({ p: provider, d: deviceId, v: TOKEN_VERSION }));
  return `${payload}.${hmacHex(secret, payload)}`;
}

// Migu device tokens expire after 30 days (S11). Expiry only ends the token,
// not the Durable Object session behind it: the adapter re-issues a fresh
// token for the same deviceId, so a returning browser keeps its Migu login.
// Qishui/Bodian tokens carry no exp and keep their existing behavior.
export const MIGU_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function issueMiguToken(secret, deviceId, expMs) {
  const payload = toBase64Url(JSON.stringify({ p: "migu", d: deviceId, v: TOKEN_VERSION, exp: expMs }));
  return `${payload}.${hmacHex(secret, payload)}`;
}

/**
 * Verifies a token's signature and shape. Returns { deviceId, expired, exp }
 * for an authentic token (expired ones included, so callers can re-issue for
 * the same device), or null when the token does not verify at all.
 */
export function inspectProviderToken(secret, provider, token, nowMs = Date.now()) {
  if (!secret || typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!constantTimeEqual(hmacHex(secret, payload), signature)) return null;
  let parsed;
  try {
    parsed = JSON.parse(fromBase64Url(payload));
  } catch {
    return null;
  }
  if (parsed?.p !== provider || parsed?.v !== TOKEN_VERSION) return null;
  if (!isValidDeviceId(provider, parsed?.d)) return null;
  const exp = Number.isSafeInteger(parsed?.exp) ? parsed.exp : null;
  return { deviceId: parsed.d, expired: exp !== null && nowMs >= exp, exp };
}

/** Returns the deviceId a token proves ownership of, or null when it does not verify. */
export function verifyProviderToken(secret, provider, token, nowMs = Date.now()) {
  const inspected = inspectProviderToken(secret, provider, token, nowMs);
  return inspected && !inspected.expired ? inspected.deviceId : null;
}

export function createBodianDeviceId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function createMiguDeviceId() {
  return createBodianDeviceId();
}

// --- Session sealing for Durable Object storage ---

const sealingKey = async secret => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(secret)));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
};

const bytesToBase64 = bytes => Buffer.from(bytes).toString("base64");
const base64ToBytes = value => new Uint8Array(Buffer.from(String(value || ""), "base64"));

export async function sealSession(secret, value) {
  const key = await sealingKey(secret);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return JSON.stringify({ iv: bytesToBase64(iv), data: bytesToBase64(new Uint8Array(cipher)) });
}

export async function unsealSession(secret, sealed) {
  try {
    const parsed = JSON.parse(String(sealed || ""));
    const key = await sealingKey(secret);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(parsed.iv) },
      key,
      base64ToBytes(parsed.data),
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}
