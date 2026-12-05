import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import {
  signMediaUrl,
  verifyMediaUrl,
  isAllowedMediaHost,
  MEDIA_URL_TTL_SECONDS,
} from "../worker/media-signing.mjs";
import {
  issueProviderToken,
  verifyProviderToken,
  isValidDeviceId,
  createBodianDeviceId,
  sealSession,
  unsealSession,
} from "../worker/provider-token.mjs";
import {
  parseCookieString,
  parseCookieParam,
  cleanModuleCookies,
  createDeviceIdentity,
  deviceCookieHeader,
  rewriteMediaUrls,
} from "../worker/kugou-helpers.mjs";
import { isCrossSiteMusicApiRequest } from "../worker/netease-security.mjs";

const SECRET = "test-secret-for-provider-login-helpers";
const NOW = 1_800_000_000_000;

// --- media signing ---
const kugouUrl = "https://fs.web.kugou.com/20260101/abc/song.mp3";
const signed = signMediaUrl(SECRET, "kugou", kugouUrl, NOW);
assert.ok(signed?.startsWith("/api/media/kugou?u="), "kugou media URL is signed");
const signedParams = Object.fromEntries(new URL(signed, "https://music.qianzhi.pw").searchParams);
assert.equal(verifyMediaUrl(SECRET, "kugou", signedParams, NOW), kugouUrl);
assert.equal(
  verifyMediaUrl(SECRET, "kugou", signedParams, NOW + (MEDIA_URL_TTL_SECONDS + 1) * 1000),
  null,
  "expired media URL is rejected",
);
assert.equal(verifyMediaUrl(SECRET, "kugou", { ...signedParams, sig: "0".repeat(64) }, NOW), null, "tampered signature is rejected");
assert.equal(verifyMediaUrl(SECRET, "bodian", signedParams, NOW), null, "signature is provider-bound");
assert.equal(signMediaUrl(SECRET, "kugou", "https://example.com/song.mp3", NOW), null, "unlisted host is not signed");
assert.equal(signMediaUrl(SECRET, "kugou", "ftp://fs.web.kugou.com/song.mp3", NOW), null, "non-http scheme is not signed");
assert.equal(signMediaUrl("", "kugou", kugouUrl, NOW), null, "missing secret signs nothing");
assert.equal(isAllowedMediaHost("bodian", "ga-sycdn.kuwo.cn"), true);
assert.equal(isAllowedMediaHost("bodian", "kuwo.cn.evil.example"), false);
assert.equal(isAllowedMediaHost("qishui", "v3-dy-o.zjcdn.com"), true);
assert.equal(isAllowedMediaHost("qishui", "fs.web.kugou.com"), false);

// --- provider device tokens ---
const bodianDevice = createBodianDeviceId();
assert.match(bodianDevice, /^[a-f0-9]{32}$/);
assert.equal(isValidDeviceId("bodian", bodianDevice), true);
assert.equal(isValidDeviceId("qishui", "1234567890123456789"), true);
assert.equal(isValidDeviceId("qishui", bodianDevice), false);
const token = issueProviderToken(SECRET, "bodian", bodianDevice);
assert.equal(verifyProviderToken(SECRET, "bodian", token), bodianDevice);
assert.equal(verifyProviderToken(SECRET, "qishui", token), null, "token is provider-bound");
assert.equal(verifyProviderToken("other-secret", "bodian", token), null);
assert.equal(verifyProviderToken(SECRET, "bodian", `${token}x`), null);
assert.equal(verifyProviderToken(SECRET, "bodian", "not-a-token"), null);

// --- session sealing ---
const sealed = await sealSession(SECRET, { session: { uid: "42", token: "t" }, revision: 3 });
assert.deepEqual(await unsealSession(SECRET, sealed), { session: { uid: "42", token: "t" }, revision: 3 });
assert.equal(await unsealSession("other-secret", sealed), null);
assert.equal(await unsealSession(SECRET, "garbage"), null);

// --- kugou helpers ---
assert.deepEqual(parseCookieString("token=abc; userid=123; bad"), { token: "abc", userid: "123" });
assert.deepEqual(parseCookieParam("token=abc;dfid=xyz"), { token: "abc", dfid: "xyz" });
assert.deepEqual(parseCookieParam('{"token":"abc"}'), { token: "abc" });
assert.deepEqual(parseCookieParam(""), {});
const identity = createDeviceIdentity();
assert.match(identity.KUGOU_API_GUID, /^[0-9A-F]{32}$/);
assert.match(identity.KUGOU_API_MID, /^\d+$/);
assert.match(identity.KUGOU_API_DEV, /^[0-9A-F]{10}$/);
assert.match(identity.KUGOU_API_MAC, /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/);
assert.match(identity.KUGOU_API_WEBGL, /^\d+$/);
assert.equal(
  deviceCookieHeader("dfid", "abc", 60),
  "dfid=abc; Path=/api/kugou; Max-Age=60; SameSite=Lax; Secure",
);
assert.deepEqual(
  cleanModuleCookies(["dfid=undefined", "token=abc", "userid=", "dfid=real-dfid", "junk", 42]),
  [
    "token=abc; Path=/api/kugou; Max-Age=15552000; SameSite=Lax; Secure",
    "dfid=real-dfid; Path=/api/kugou; Max-Age=2592000; SameSite=Lax; Secure",
  ],
  "dfid=undefined and empty cookies never reach the browser",
);
const mediaBody = {
  data: {
    url: "https://webfs.kugou.com/a.mp3",
    backup_url: ["https://fs.web.kugou.com/b.mp3", "https://example.com/c.mp3"],
    play_url: "https://example.com/keep.mp3",
  },
};
rewriteMediaUrls(SECRET, mediaBody);
assert.ok(mediaBody.data.url.startsWith("/api/media/kugou?u="), "song_url url is proxied");
assert.ok(mediaBody.data.backup_url[0].startsWith("/api/media/kugou?u="), "backup_url entries are proxied");
assert.equal(mediaBody.data.backup_url[1], "https://example.com/c.mp3", "unlisted hosts stay untouched");
assert.equal(mediaBody.data.play_url, "https://example.com/keep.mp3");

// --- cross-site gate shared by the adapters ---
assert.equal(isCrossSiteMusicApiRequest(new Request("https://music.qianzhi.pw/api/qishui/request", {
  method: "POST",
  headers: { Origin: "https://music.qianzhi.pw", "Sec-Fetch-Site": "same-origin" },
})), false);
assert.equal(isCrossSiteMusicApiRequest(new Request("https://music.qianzhi.pw/api/qishui/request", {
  method: "POST",
  headers: { Origin: "https://example.net", "Sec-Fetch-Site": "cross-site" },
})), true);

// --- patched Bodian HTTP client: GET signs and sends without a body ---
const require = createRequire(import.meta.url);
const bodianHttp = require("../folia/node_modules/bodian-music-api/src/http.cjs");
assert.equal(typeof bodianHttp.signQuery, "function");
let captured = null;
const client = bodianHttp.createBodianClient({
  deviceId: bodianDevice,
  now: () => 1_800_000_000_000,
  request: async (url, options) => {
    captured = { url: url.toString(), options };
    return { code: 200, data: {} };
  },
});
await client.call("/api/play/music/v2/checkRight", {
  params: { musicId: "228908", freeSign: "" },
  body: { musicId: 228908, freeSign: "" },
  signed: true,
});
assert.equal(captured.options.body, "", "GET playback call sends no body");
const capturedUrl = new URL(captured.url);
const capturedSign = capturedUrl.searchParams.get("sign");
capturedUrl.searchParams.delete("sign");
const unsignedParams = Object.fromEntries(capturedUrl.searchParams);
assert.equal(
  capturedSign,
  bodianHttp.signQuery("/api/play/music/v2/checkRight", unsignedParams, ""),
  "GET signature is computed without a body",
);
await client.call("/api/ucenter/users/login", {
  method: "POST",
  body: { authType: 10, qrCode: "abc" },
  signed: true,
  anonymous: true,
});
assert.equal(captured.options.body, JSON.stringify({ authType: 10, qrCode: "abc" }), "POST keeps its JSON body");

// requestJson runs on fetch in the Workers build.
const originalFetch = globalThis.fetch;
let fetchInit = null;
globalThis.fetch = async (_url, init) => {
  fetchInit = init;
  return new Response(JSON.stringify({ code: 200, data: { ok: true } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
};
try {
  const parsed = await bodianHttp.requestJson(new URL("https://bd-api.kuwo.cn/api/test"), { method: "GET", body: "{}" });
  assert.deepEqual(parsed, { code: 200, data: { ok: true } });
  assert.equal(fetchInit.body, undefined, "fetch GET carries no body");
} finally {
  globalThis.fetch = originalFetch;
}

// --- generated registries and Worker wiring (present after the apply scripts run) ---
const kugouGenerated = await readFile(new URL("../folia/worker/kugou-modules.generated.ts", import.meta.url), "utf8");
for (const name of ["register_dev", "login_qr_key", "login_qr_create", "login_qr_check", "song_url", "search", "user_playlist"]) {
  assert.ok(kugouGenerated.includes(`"${name}"`), `kugou registry includes ${name}`);
}
const providerGenerated = await readFile(new URL("../folia/worker/provider-modules.generated.ts", import.meta.url), "utf8");
assert.ok(providerGenerated.includes("createQishuiApi") && providerGenerated.includes("createBodianApi"));
const workerEntry = await readFile(new URL("../folia/worker/index.ts", import.meta.url), "utf8");
for (const marker of ["/api/kugou/", "/api/qishui/", "/api/bodian/", "/api/media/", "ProviderLoginChannel"]) {
  assert.ok(workerEntry.includes(marker), `worker entry wires ${marker}`);
}
for (const configName of ["wrangler.jsonc", "wrangler.preview.jsonc"]) {
  const config = await readFile(new URL(`../${configName}`, import.meta.url), "utf8");
  assert.ok(config.includes('"QQ_QR_CHANNEL"') && config.includes('"PROVIDER_LOGIN_CHANNEL"'), `${configName} binds both login DOs`);
  assert.ok(config.includes('"MIGU_RATE_LIMIT"') && config.includes('"MiguRateLimit"'), `${configName} binds the Migu rate-limit DO`);
}

// Workers fetch compatibility fixes the adapters depend on: the runtime rejects
// redirect: 'error' and the axios Fetch adapter's cache: 'default' Request mode.
const qishuiClient = await readFile(new URL("../folia/node_modules/qishui-music-api/src/client.cjs", import.meta.url), "utf8");
assert.ok(!qishuiClient.includes("redirect: 'error'"), "qishui client must not use redirect: 'error' in Workers");
assert.ok(qishuiClient.includes("redirect: 'manual'"), "qishui client uses manual redirects in Workers");
const axiosFetch = await readFile(new URL("../folia/node_modules/axios/lib/adapters/fetch.js", import.meta.url), "utf8");
assert.ok(!axiosFetch.includes("cache: 'default'"), "axios fetch adapter must not stamp cache: 'default' in Workers");
const axiosEsm = await readFile(new URL("../folia/node_modules/axios/dist/esm/axios.js", import.meta.url), "utf8");
assert.ok(!/cache:\s*(["'])default\1/.test(axiosEsm), "axios ESM build must not stamp cache: 'default' in Workers");

// --- media proxy redirect hops stay on the provider allowlist ---
const { handleMediaProxy } = await import("../worker/media-proxy.mjs");
const proxyEnv = { MUSIC_PROVIDER_SESSION_SECRET: SECRET };
const proxyRequest = signedPath => new Request(`https://music.qianzhi.pw${signedPath}`, { headers: { range: "bytes=0-3" } });
const redirectFetch = hops => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), redirect: init?.redirect, range: init?.headers?.range });
    const hop = hops.shift();
    if (hop?.location) return new Response(null, { status: 302, headers: { location: hop.location } });
    return new Response("audio-bytes", { status: 206, headers: { "content-type": "audio/mpeg", "content-range": "bytes 0-3/11" } });
  };
  return { seen, restore: () => { globalThis.fetch = originalFetch; } };
};
{
  const { seen, restore } = redirectFetch([{ location: "https://webfs.kugou.com/final.mp3" }]);
  try {
    const response = await handleMediaProxy(proxyRequest(signMediaUrl(SECRET, "kugou", kugouUrl, NOW)), proxyEnv, "kugou");
    assert.equal(response.status, 206, "an allowlisted redirect hop is followed");
    assert.equal(seen.length, 2);
    assert.equal(seen[1].url, "https://webfs.kugou.com/final.mp3");
    assert.equal(seen[1].range, "bytes=0-3", "Range survives redirect hops");
    assert.ok(seen.every(call => call.redirect === "manual"), "redirects are followed manually, hop by hop");
  } finally {
    restore();
  }
}
{
  const { restore } = redirectFetch([{ location: "https://evil.example/steal.mp3" }]);
  try {
    const response = await handleMediaProxy(proxyRequest(signMediaUrl(SECRET, "kugou", kugouUrl, NOW)), proxyEnv, "kugou");
    assert.equal(response.status, 502, "a redirect off the allowlist is refused");
  } finally {
    restore();
  }
}
{
  const { seen, restore } = redirectFetch([{ location: "/relative/final.mp3" }]);
  try {
    const response = await handleMediaProxy(proxyRequest(signMediaUrl(SECRET, "kugou", kugouUrl, NOW)), proxyEnv, "kugou");
    assert.equal(response.status, 206, "relative redirects resolve against the current hop");
    assert.equal(seen[1].url, "https://fs.web.kugou.com/relative/final.mp3");
  } finally {
    restore();
  }
}
{
  const loop = Array.from({ length: 8 }, () => ({ location: "https://webfs.kugou.com/loop.mp3" }));
  const { restore } = redirectFetch(loop);
  try {
    const response = await handleMediaProxy(proxyRequest(signMediaUrl(SECRET, "kugou", kugouUrl, NOW)), proxyEnv, "kugou");
    assert.equal(response.status, 502, "redirect loops are cut off");
  } finally {
    restore();
  }
}
{
  // A migu-signed URL cannot redirect onto a kugou host (allowlists are per provider).
  const miguSigned = signMediaUrl(SECRET, "migu", "https://freetyst.nf.migu.cn/song.mp3", NOW);
  const { restore } = redirectFetch([{ location: "https://fs.web.kugou.com/song.mp3" }]);
  try {
    const response = await handleMediaProxy(proxyRequest(miguSigned), proxyEnv, "migu");
    assert.equal(response.status, 502, "cross-provider redirect hops are refused");
  } finally {
    restore();
  }
}

console.log("Provider login Worker helper tests passed.");
