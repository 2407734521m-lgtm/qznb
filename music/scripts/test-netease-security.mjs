import assert from "node:assert/strict";
import { isCrossSiteMusicApiRequest, isMissingSameSiteEvidence, describeErrorForLog, normalizeMusicApiCookie, shouldSuppressNeteaseQrCookieHeader } from "../worker/netease-security.mjs";

assert.equal(
  normalizeMusicApiCookie("MUSIC_U=abc; Path=/; SameSite=None; Secure; HttpOnly"),
  "MUSIC_U=abc; Path=/; HttpOnly; SameSite=Lax; Secure",
);
assert.equal(
  normalizeMusicApiCookie("NMTID=abc; Path=/;"),
  "NMTID=abc; Path=/; SameSite=Lax; Secure",
);

const sameOrigin = new Request("https://music.qianzhi.pw/api/netease/song/detail", {
  headers: { Origin: "https://music.qianzhi.pw", "Sec-Fetch-Site": "same-origin" },
});
assert.equal(isCrossSiteMusicApiRequest(sameOrigin), false);

const foreignOrigin = new Request("https://music.qianzhi.pw/api/netease/song/detail", {
  headers: { Origin: "https://example.net", "Sec-Fetch-Site": "cross-site" },
});
assert.equal(isCrossSiteMusicApiRequest(foreignOrigin), true);

// Same-site sibling subdomains are still cross-origin and must not share this API's cookies.
const siblingOrigin = new Request("https://music.qianzhi.pw/api/netease/song/detail", {
  headers: { Origin: "https://qianzhi.pw", "Sec-Fetch-Site": "same-site" },
});
assert.equal(isCrossSiteMusicApiRequest(siblingOrigin), true);

const crossSiteMetadataOnly = new Request("https://music.qianzhi.pw/api/netease/song/detail", {
  headers: { "Sec-Fetch-Site": "cross-site" },
});
assert.equal(isCrossSiteMusicApiRequest(crossSiteMetadataOnly), true);

// Non-browser API clients without Origin / Fetch Metadata remain usable.
const serverToServer = new Request("https://music.qianzhi.pw/api/netease/healthz");
assert.equal(isCrossSiteMusicApiRequest(serverToServer), false);

// The Migu-only fail-closed companion flags exactly that headerless case,
// without changing isCrossSiteMusicApiRequest for the other platforms.
assert.equal(isMissingSameSiteEvidence(serverToServer), true);
assert.equal(isMissingSameSiteEvidence(sameOrigin), false);
assert.equal(isMissingSameSiteEvidence(crossSiteMetadataOnly), false);

// Log summaries keep name/message/status only: no config, headers or URLs.
const axiosLike = Object.assign(new Error("POST https://example.com/x?token=secret failed"), {
  name: "AxiosError",
  config: { headers: { pacmtoken: "pacm-secret" } },
  response: { status: 502 },
});
assert.deepEqual(describeErrorForLog(axiosLike), { name: "AxiosError", message: "POST [url] failed", status: 502 });
assert.deepEqual(describeErrorForLog(new Error("boom")), { name: "Error", message: "boom" });
assert.deepEqual(describeErrorForLog(null), { name: "Error", message: "" });

console.log("NetEase Worker security helper tests passed.");

assert.equal(shouldSuppressNeteaseQrCookieHeader("/login/qr/check", { noCookie: "true" }), true);
assert.equal(shouldSuppressNeteaseQrCookieHeader("/login/qr/check", { noCookie: true }), true);
assert.equal(shouldSuppressNeteaseQrCookieHeader("/login/qr/check", { noCookie: "false" }), false);
assert.equal(shouldSuppressNeteaseQrCookieHeader("/song/detail", { noCookie: "true" }), false);
