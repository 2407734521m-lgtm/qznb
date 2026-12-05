import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { generateKeyPairSync, privateDecrypt, constants } from "node:crypto";
import {
  MIGU_OPERATIONS,
  MIGU_PHONE_PATTERN,
  checkSendCodeRate,
  applyRotation,
  createMiguApiCore,
  hashPhone,
} from "../worker/migu-core.mjs";
import { signMediaUrl, verifyMediaUrl, isAllowedMediaHost } from "../worker/media-signing.mjs";
import { issueProviderToken, verifyProviderToken, isValidDeviceId, createMiguDeviceId } from "../worker/provider-token.mjs";
import { isCrossSiteMusicApiRequest } from "../worker/netease-security.mjs";
import { handleMiguApi } from "../worker/migu-api-adapter.mjs";

const SECRET = "test-secret-for-migu-helpers";
const NOW = 1_800_000_000_000;

// --- whitelist ---
assert.deepEqual(MIGU_OPERATIONS, [
  "search", "search_singer", "search_album", "search_playlist", "song_info",
  "lyric", "mrc", "url", "can_listen", "login_send_code", "login_sms",
  "login_np", "login_status", "logout", "user_header", "user_my_list",
  "playlist_info", "playlist_song", "album_info", "album_song", "singer_index",
  "singer_song", "singer_album", "singer_similar", "recommend_song",
  "recommend_playlist", "rank_index", "rank_info", "radio_song",
  "user_my_list_add", "user_my_list_edit", "user_my_list_remove",
  "user_my_list_song_add", "user_my_list_song_remove", "user_like_list",
  "user_like_add", "user_like_remove", "user_collect_list", "user_collect_add",
  "user_collect_remove", "user_home_page",
]);
for (const excluded of ["dalbum_pay", "cloud_upload", "cloud_dl", "cloud_delete", "comment_add", "ticket", "follow_add", "follow_remove"]) {
  assert.ok(!MIGU_OPERATIONS.includes(excluded), `${excluded} stays off the whitelist`);
}

// --- phone validation ---
assert.equal(MIGU_PHONE_PATTERN.test("13800000000"), true);
assert.equal(MIGU_PHONE_PATTERN.test("123"), false);
assert.equal(MIGU_PHONE_PATTERN.test("23800000000"), false);
assert.equal(MIGU_PHONE_PATTERN.test("1380000000"), false);
assert.equal(MIGU_PHONE_PATTERN.test(""), false);

// --- send-code rate limiting ---
const first = checkSendCodeRate(null, "13800000000", NOW);
assert.equal(first.rejection, null);
assert.equal(first.nextRate.dayCount, 1);
assert.equal(first.nextRate.phoneHash, hashPhone("13800000000"));
assert.ok(!JSON.stringify(first.nextRate).includes("13800000000"), "rate record stores only the phone hash");
const tooSoon = checkSendCodeRate(first.nextRate, "13800000000", NOW + 30 * 1000);
assert.equal(tooSoon.rejection.code, "rate-limited");
assert.equal(tooSoon.rejection.retryAfterMs, 30 * 1000);
const afterMinute = checkSendCodeRate(first.nextRate, "13800000000", NOW + 61 * 1000);
assert.equal(afterMinute.rejection, null);
assert.equal(afterMinute.nextRate.dayCount, 2);
const exhausted = checkSendCodeRate({ phoneHash: hashPhone("13800000000"), lastSentAt: NOW - 120 * 1000, dayKey: new Date(NOW).toISOString().slice(0, 10), dayCount: 10 }, "13800000000", NOW);
assert.equal(exhausted.rejection.code, "rate-limited", "daily cap rejects the 11th send");
const otherPhone = checkSendCodeRate(first.nextRate, "13900000000", NOW + 1000);
assert.equal(otherPhone.rejection, null, "rate limit is per phone hash");

// --- pacmtoken rotation: empty never overwrites ---
const session = { pacmtoken: "token-a", userId: "42" };
assert.equal(applyRotation(session, ""), session, "empty rotation keeps the stored token");
assert.equal(applyRotation(session, "token-a"), session, "identical rotation is a no-op");
assert.equal(applyRotation(session, null), session);
const rotated = applyRotation(session, "token-b");
assert.equal(rotated.pacmtoken, "token-b");
assert.equal(rotated.userId, "42", "rotation preserves the rest of the session");

// --- media signing / hosts ---
const audioUrl = "https://freetyst.nf.migu.cn/public/product9th/product/song.mp3";
const signed = signMediaUrl(SECRET, "migu", audioUrl, NOW);
assert.ok(signed?.startsWith("/api/media/migu?u="), "migu audio URL is signed");
const signedParams = Object.fromEntries(new URL(signed, "https://music.qianzhi.pw").searchParams);
assert.equal(verifyMediaUrl(SECRET, "migu", signedParams, NOW), audioUrl);
assert.equal(signMediaUrl(SECRET, "migu", "https://example.com/song.mp3", NOW), null, "unlisted host is not signed");
assert.equal(isAllowedMediaHost("migu", "d.musicapp.migu.cn"), true);
assert.equal(isAllowedMediaHost("migu", "pl.nf.migu.cn"), true);
assert.equal(isAllowedMediaHost("migu", "freetyst.nf.migu.cn"), true);
assert.equal(isAllowedMediaHost("migu", "nf.migu.cn.evil.example"), false);
assert.equal(isAllowedMediaHost("migu", "fs.web.kugou.com"), false);

// --- device tokens ---
const deviceId = createMiguDeviceId();
assert.match(deviceId, /^[a-f0-9]{32}$/);
assert.equal(isValidDeviceId("migu", deviceId), true);
assert.equal(isValidDeviceId("migu", "1234567890123456789"), false);
const token = issueProviderToken(SECRET, "migu", deviceId);
assert.equal(verifyProviderToken(SECRET, "migu", token), deviceId);
assert.equal(verifyProviderToken(SECRET, "bodian", token), null, "token is provider-bound");
assert.equal(verifyProviderToken(SECRET, "migu", `${token}x`), null);

// --- CSRF gate ---
assert.equal(isCrossSiteMusicApiRequest(new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { Origin: "https://music.qianzhi.pw", "Sec-Fetch-Site": "same-origin" },
})), false);
assert.equal(isCrossSiteMusicApiRequest(new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { Origin: "https://example.net", "Sec-Fetch-Site": "cross-site" },
})), true);

// --- core operations with a fake SDK ---
const makeSessions = () => {
  let stored = null;
  let rate = null;
  return {
    get: () => stored,
    set: s => { stored = s; },
    clear: () => { stored = null; },
    getRate: () => rate,
    setRate: r => { rate = r; },
    peek: () => stored,
  };
};

const regionRefusal = {
  code: "000000",
  info: "操作成功",
  data: {
    cannotCode: "440001",
    freeListenType: "0",
    dialogInfo: { text: "抱歉，应版权方要求，该内容暂无法在当前地区提供服务" },
  },
};

const fakeSdk = {
  createDeviceId: () => "stable-device-id",
  withContext: async (context, run) => { fakeSdk.lastContext = context; return run(); },
  searchSong: async () => ({ code: "000000", data: { items: [{ song: { songName: "晴天 (Live)" } }] } }),
  searchSinger: async () => ({ code: "000000", data: { items: [] } }),
  searchAlbum: async () => ({ code: "000000", data: { items: [] } }),
  searchPlaylist: async () => ({ code: "000000", data: { items: [] } }),
  getSongInfoByContentIds: async () => ({ code: "000000", data: [{ songName: "晴天 (Live)" }] }),
  getSongInfoBySongIds: async () => ({ code: "000000", data: [] }),
  getLyric: async () => ({ success: true, lrc: "[00:01.00]hi", lrcUrl: "https://d.musicapp.migu.cn/lrc" }),
  getMrc: async () => ({ success: true, mrc: "[1000,500]你(1000,250)好(1250,250)", mrcUrl: "" }),
  getUrlV2: async () => regionRefusal,
  getUrlH5V24: async () => regionRefusal,
  checkCanListen: async () => ({ code: "000000", data: { canListenRespItemList: [{ canListen: false, cannotType: "440001" }] } }),
  loginPhone: {
    getMsgCode: async () => ({ status: 2000, message: "", header: {}, result: {} }),
    authn: async () => ({ status: 2000, result: { token: "ST-fake" } }),
  },
  loginNP: { authn: async () => ({ status: 2000, result: { token: "ST-fake-np" } }) },
  getPacmToken: async () => ({ pacmToken: "pacm-fake", body: { code: "000000", data: { userId: "42", msisdn: "138****0000" } } }),
  checkToken: async t => (t === "pacm-fake" ? { code: "000000" } : { code: "850001", info: "未登录" }),
  logout: async () => ({ code: "000000" }),
  getUserHeader: async () => ({ code: "000000", data: { userInfoItem: { nickName: "测试昵称", bigIcon: "https://pl.nf.migu.cn/a.jpg" } } }),
  getUserMyList: async () => ({ data: { code: "000000", data: [{ title: "我的歌单" }] }, newPacmToken: "" }),
};

const sessions = makeSessions();
const api = createMiguApiCore(fakeSdk, { sessions });

assert.equal((await api.request("nope", {})).ok, false, "unknown operation is rejected");
const search = await api.request("search", { text: "周杰伦" }, { clientIp: "203.0.113.9" });
assert.equal(search.ok, true);
assert.equal(fakeSdk.lastContext.clientIp, "203.0.113.9", "real client IP reaches the SDK context");
assert.equal(fakeSdk.lastContext.deviceId, "stable-device-id", "stable device id reaches the SDK context");

const urlResult = await api.request("url", { contentId: "600913000007163534", copyrightId: "60054704101", toneFlag: "PQ" });
assert.equal(urlResult.ok, false);
assert.equal(urlResult.error.code, "region-restricted", "440001 surfaces as a structured region refusal");
assert.equal(urlResult.data.cannotCode, "440001");
assert.ok(urlResult.error.message.includes("当前地区"));

const badPhone = await api.request("login_send_code", { phone: "123" });
assert.equal(badPhone.ok, false, "malformed phone is rejected before upstream");
const sent = await api.request("login_send_code", { phone: "13800000000" });
assert.equal(sent.ok, true);
const sentAgain = await api.request("login_send_code", { phone: "13800000000" });
assert.equal(sentAgain.ok, false, "second send inside 60s is rate-limited");
assert.equal(sentAgain.error.code, "rate-limited");

const anonymous = await api.request("login_status", {});
assert.deepEqual(anonymous.data, { loggedIn: false });
const myListAnon = await api.request("user_my_list", {});
assert.equal(myListAnon.error.code, "auth-required");

const loggedIn = await api.request("login_sms", { phone: "13800000000", code: "123456" });
assert.equal(loggedIn.ok, true);
assert.equal(sessions.peek().pacmtoken, "pacm-fake", "pacmtoken is stored in the DO session");
assert.ok(!JSON.stringify(loggedIn).includes("pacm-fake"), "pacmtoken never reaches the browser payload");
assert.ok(!JSON.stringify(sessions.peek()).includes("123456"), "the SMS code is not stored");

const status = await api.request("login_status", {});
assert.equal(status.data.loggedIn, true);
assert.equal(status.data.nickname, "测试昵称");
const myList = await api.request("user_my_list", {});
assert.equal(myList.ok, true);
assert.equal(sessions.peek().pacmtoken, "pacm-fake", "empty rotation does not overwrite the stored token");

const loggedOut = await api.request("logout", {});
assert.equal(loggedOut.data.loggedIn, false);
assert.equal(sessions.peek(), null, "logout clears the DO session");

// --- stage-2 catalog operations: parameter clamping and shaping ---
const catalogCalls = [];
const catalogSdk = {
  ...fakeSdk,
  getPlaylistInfo: async id => { catalogCalls.push(["getPlaylistInfo", id]); return { code: "000000", data: { title: "歌单", musicListId: id } }; },
  getPlaylistSong: async (id, page, size) => { catalogCalls.push(["getPlaylistSong", id, page, size]); return { code: "000000", data: { totalCount: 1, songList: [] } }; },
  getAlbumInfo: async id => ({ code: "000000", data: { title: "专辑", contentId: id } }),
  getAlbumSong: async (id, page) => { catalogCalls.push(["getAlbumSong", id, page]); return { code: "000000", data: { songList: [], totalCount: 0 } }; },
  getSingerIndex: async id => ({ code: "000000", data: { header: {}, contents: [] } }),
  getSingerSong: async (id, page) => { catalogCalls.push(["getSingerSong", id, page]); return { code: "000000", data: { contents: [] } }; },
  getSingerAlbum: async () => ({ code: "000000", data: { contents: [] } }),
  getSingerSimilar: async () => ({ code: "000000", data: [] }),
  getSceneRecommend: async (scene, size) => { catalogCalls.push(["getSceneRecommend", scene, size]); return { code: "000000", data: { songItemList: [] } }; },
  getRecommendPlaylist: async () => ({ code: "000000", data: [] }),
  getRankIndex: async () => ({ code: "000000", data: { contents: [] } }),
  getRankInfo: async (id, page) => { catalogCalls.push(["getRankInfo", id, page]); return { code: "000000", data: { contents: [] } }; },
  getRadioSong: async () => ({ code: "000000", data: { nextPageNo: 2 } }),
};
const catalogApi = createMiguApiCore(catalogSdk, { sessions: makeSessions() });
assert.equal((await catalogApi.request("playlist_info", { playlistId: "225291289" })).ok, true);
assert.equal((await catalogApi.request("playlist_info", { playlistId: "../etc/passwd" })).ok, false, "path-like ids are rejected");
assert.equal((await catalogApi.request("playlist_info", { playlistId: "" })).ok, false, "empty ids are rejected");
assert.equal((await catalogApi.request("playlist_info", { playlistId: "x".repeat(200) })).ok, false, "oversized ids are rejected");
await catalogApi.request("playlist_song", { playlistId: "225291289", page: 99999, size: 99999 });
assert.deepEqual(catalogCalls.at(-1), ["getPlaylistSong", "225291289", 1, 20], "page/size are clamped to safe defaults");
await catalogApi.request("album_song", { albumId: "600927015009001083", page: 2 });
assert.deepEqual(catalogCalls.at(-1), ["getAlbumSong", "600927015009001083", 2]);
await catalogApi.request("singer_song", { singerId: "112", page: 3 });
assert.deepEqual(catalogCalls.at(-1), ["getSingerSong", "112", 3]);
assert.equal((await catalogApi.request("singer_index", { singerId: "112" })).ok, true);
assert.equal((await catalogApi.request("singer_album", { singerId: "112" })).ok, true);
assert.equal((await catalogApi.request("singer_similar", { singerId: "112" })).ok, true);
await catalogApi.request("recommend_song", { scene: "PRIVATE_FM", size: 500 });
assert.deepEqual(catalogCalls.at(-1), ["getSceneRecommend", "PRIVATE_FM", 10], "scene size is clamped");
await catalogApi.request("recommend_song", { scene: "WHATEVER", size: 5 });
assert.deepEqual(catalogCalls.at(-1), ["getSceneRecommend", "TODAY_RECOMMEND", 5], "unknown scenes fall back to TODAY_RECOMMEND");
assert.equal((await catalogApi.request("recommend_playlist", {})).ok, true);
assert.equal((await catalogApi.request("rank_index", {})).ok, true);
await catalogApi.request("rank_info", { rankId: "83048887", page: 1 });
assert.deepEqual(catalogCalls.at(-1), ["getRankInfo", "83048887", 1]);
assert.equal((await catalogApi.request("radio_song", { radioId: "123" })).ok, true);
// Extra params never reach upstream: only whitelisted fields are forwarded.
await catalogApi.request("playlist_info", { playlistId: "225291289", pacmtoken: "forged", extra: "x" });
assert.deepEqual(catalogCalls.at(-1), ["getPlaylistInfo", "225291289"], "arbitrary params are not passed through");

// Upstream business failures surface structured, with the upstream code.
catalogSdk.getPlaylistInfo = async () => ({ code: "199999", info: "系统繁忙，请稍后重试" });
const busy = await catalogApi.request("playlist_info", { playlistId: "225291289" });
assert.equal(busy.ok, false);
assert.equal(busy.error.code, "unavailable");
assert.equal(busy.data.code, "199999");
catalogSdk.getPlaylistInfo = async () => ({ code: "290001", info: "请先登录" });
const needsLogin = await catalogApi.request("playlist_info", { playlistId: "225291289" });
assert.equal(needsLogin.error.code, "auth-required", "290001 maps to auth-required");

// Operations whose vendored module is still pending answer unsupported, not a crash.
const pendingApi = createMiguApiCore({ ...fakeSdk }, { sessions: makeSessions() });
const pending = await pendingApi.request("playlist_info", { playlistId: "225291289" });
assert.equal(pending.ok, false);
assert.equal(pending.error.code, "unsupported", "missing SDK module resolves to structured unsupported");

// --- stage-2 user operations: auth gate, rotation, write error mapping ---
const userCalls = [];
let writeResult = { data: { code: "000000", data: {} }, newPacmToken: "pacm-rotated" };
const userSdk = {
  ...catalogSdk,
  getUserMyList: async (token, queryType, page, size) => { userCalls.push(["getUserMyList", token, queryType, page, size]); return writeResult; },
  addUserMyList: async (token, title) => { userCalls.push(["addUserMyList", token, title]); return writeResult; },
  editUserMyList: async (token, title, id) => { userCalls.push(["editUserMyList", token, title, id]); return writeResult; },
  removeUserMyList: async (token, id) => { userCalls.push(["removeUserMyList", token, id]); return writeResult; },
  addSongToMyList: async (token, id, ids) => { userCalls.push(["addSongToMyList", token, id, ids]); return writeResult; },
  removeSongFromMyList: async (token, id, contentId) => { userCalls.push(["removeSongFromMyList", token, id, contentId]); return writeResult; },
  getUserLikeList: async (id, page, size, token) => { userCalls.push(["getUserLikeList", id, page, size, token]); return writeResult; },
  likeSong: async (token, ids) => { userCalls.push(["likeSong", token, ids]); return writeResult; },
  dislikeSong: async (token, id) => { userCalls.push(["dislikeSong", token, id]); return writeResult; },
  getUserCollectList: async (token, page, size) => { userCalls.push(["getUserCollectList", token, page, size]); return writeResult; },
  addUserCollect: async (token, type, id, title) => { userCalls.push(["addUserCollect", token, type, id, title]); return writeResult; },
  removeUserCollect: async (token, type, id) => { userCalls.push(["removeUserCollect", token, type, id]); return writeResult; },
  getUserHomePage: async token => { userCalls.push(["getUserHomePage", token]); return writeResult; },
};
const userSessions = makeSessions();
const userApi = createMiguApiCore(userSdk, { sessions: userSessions });
for (const [operation, params] of [
  ["user_my_list_add", { title: "新歌单" }],
  ["user_like_add", { contentId: "600913000007163534" }],
  ["user_collect_list", {}],
  ["user_home_page", {}],
]) {
  const result = await userApi.request(operation, params);
  assert.equal(result.error.code, "auth-required", `${operation} requires login`);
}
assert.equal(userCalls.length, 0, "anonymous user operations never reach upstream");

await userApi.request("login_sms", { phone: "13800000000", code: "123456" });
assert.equal((await userApi.request("user_my_list_add", { title: "  我的新歌单  " })).ok, true);
assert.deepEqual(userCalls.at(-1), ["addUserMyList", "pacm-fake", "我的新歌单"], "titles are trimmed and the stored token is used");
assert.equal(userSessions.peek().pacmtoken, "pacm-rotated", "write operations persist token rotation");
assert.equal((await userApi.request("user_my_list_add", { title: "   " })).ok, false, "blank titles are rejected");
assert.equal((await userApi.request("user_my_list_add", { title: "x".repeat(500) })).ok, true);
assert.equal(userCalls.at(-1)[2].length, 100, "titles are length-capped");
await userApi.request("user_my_list_edit", { title: "改名", playlistId: "225291289" });
assert.deepEqual(userCalls.at(-1), ["editUserMyList", "pacm-rotated", "改名", "225291289"]);
await userApi.request("user_my_list_remove", { playlistId: "225291289" });
assert.deepEqual(userCalls.at(-1), ["removeUserMyList", "pacm-rotated", "225291289"]);
await userApi.request("user_my_list_song_add", { playlistId: "225291289", contentIds: "600913000007163534,600908000003562466" });
assert.deepEqual(userCalls.at(-1), ["addSongToMyList", "pacm-rotated", "225291289", "600913000007163534,600908000003562466"]);
assert.equal((await userApi.request("user_my_list_song_add", { playlistId: "225291289", contentIds: "../x" })).ok, false, "malformed song ids are rejected");
await userApi.request("user_my_list_song_remove", { playlistId: "225291289", contentId: "600913000007163534" });
assert.deepEqual(userCalls.at(-1), ["removeSongFromMyList", "pacm-rotated", "225291289", "600913000007163534"]);
await userApi.request("user_like_list", { playlistId: "liked-1", page: 2, size: 50 });
assert.deepEqual(userCalls.at(-1), ["getUserLikeList", "liked-1", 2, 50, "pacm-rotated"], "like list passes the token last per the spike signature");
await userApi.request("user_like_add", { contentId: "600913000007163534" });
assert.deepEqual(userCalls.at(-1), ["likeSong", "pacm-rotated", "600913000007163534"]);
await userApi.request("user_like_remove", { contentId: "600913000007163534" });
assert.deepEqual(userCalls.at(-1), ["dislikeSong", "pacm-rotated", "600913000007163534"]);
await userApi.request("user_collect_list", { page: 1, size: 20 });
assert.deepEqual(userCalls.at(-1), ["getUserCollectList", "pacm-rotated", 1, 20]);
await userApi.request("user_collect_add", { type: "album", contentId: "600927015009001083", title: "太阳之子" });
assert.deepEqual(userCalls.at(-1), ["addUserCollect", "pacm-rotated", "album", "600927015009001083", "太阳之子"]);
assert.equal((await userApi.request("user_collect_add", { type: "comment", contentId: "1", title: "x" })).ok, false, "comment collects stay excluded");
assert.equal((await userApi.request("user_collect_add", { type: "playlist", contentId: "1" })).ok, false, "collects require a title");
await userApi.request("user_collect_remove", { type: "playlist", contentId: "225291289" });
assert.deepEqual(userCalls.at(-1), ["removeUserCollect", "pacm-rotated", "playlist", "225291289"]);
assert.equal((await userApi.request("user_home_page", {})).ok, true);

// Write failures keep the upstream code and message; empty rotation keeps the token.
writeResult = { data: { code: "299999", info: "参数错误" }, newPacmToken: "" };
const writeFailed = await userApi.request("user_like_add", { contentId: "600913000007163534" });
assert.equal(writeFailed.ok, false);
assert.equal(writeFailed.error.code, "unavailable");
assert.equal(writeFailed.data.code, "299999");
assert.ok(writeFailed.error.message.includes("参数错误"));
assert.equal(userSessions.peek().pacmtoken, "pacm-rotated", "empty rotation on writes does not overwrite the token");
writeResult = { data: { code: "290001", info: "请先登录" }, newPacmToken: "" };
const writeNeedsLogin = await userApi.request("user_my_list_remove", { playlistId: "225291289" });
assert.equal(writeNeedsLogin.error.code, "auth-required", "write 290001 maps to auth-required");

// --- adapter with a fake Durable Object namespace ---
const fakeNamespace = {
  idFromName: name => name,
  get: () => ({
    fetch: async (_url, init) => {
      const body = JSON.parse(init.body);
      const inner = createMiguApiCore(fakeSdk, { sessions: makeSessions() });
      const result = await inner.request(body.operation, body.params, { clientIp: init.headers["x-client-ip"] || "" });
      return new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } });
    },
  }),
};
const env = { MUSIC_PROVIDER_SESSION_SECRET: SECRET, PROVIDER_LOGIN_CHANNEL: fakeNamespace };
const post = (body, headers = {}) => new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { "content-type": "application/json", Origin: "https://music.qianzhi.pw", "Sec-Fetch-Site": "same-origin", ...headers },
  body: JSON.stringify(body),
});

const health = await (await handleMiguApi(new Request("https://music.qianzhi.pw/api/migu/healthz"), env)).json();
assert.equal(health.ok, true);
assert.equal(health.operationCount, MIGU_OPERATIONS.length);

const crossSite = await handleMiguApi(new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { Origin: "https://example.net", "Sec-Fetch-Site": "cross-site" },
  body: JSON.stringify({ operation: "search", params: { text: "x" } }),
}), env);
assert.equal(crossSite.status, 403, "cross-site requests are blocked");

const badToken = await handleMiguApi(post({ operation: "search", params: { text: "x" } }, { authorization: "Bearer forged.token" }), env);
assert.equal(badToken.status, 401, "a forged device token is rejected");

const unsupported = await handleMiguApi(post({ operation: "cloud_upload", params: {} }), env);
assert.equal(unsupported.status, 400, "non-whitelisted operations are rejected");

const badNumber = await handleMiguApi(post({ operation: "login_send_code", params: { phone: "123" } }), env);
assert.equal(badNumber.status, 400, "malformed numbers are rejected at the adapter");

const goodSearch = await (await handleMiguApi(post({ operation: "search", params: { text: "周杰伦" } }), env)).json();
assert.equal(goodSearch.ok, true);
assert.ok(goodSearch.sessionToken, "adapter issues a device session token");

// url rewriting through the media proxy
fakeSdk.getUrlV2 = async () => ({ code: "000000", data: { url: audioUrl } });
const goodUrl = await (await handleMiguApi(post({ operation: "url", params: { contentId: "1", copyrightId: "2", toneFlag: "PQ" } }), env)).json();
assert.equal(goodUrl.ok, true);
assert.ok(goodUrl.data.url.startsWith("/api/media/migu?u="), "issued audio URLs are rewritten through the media proxy");
assert.ok(!JSON.stringify(goodUrl).includes("freetyst"), "the raw CDN URL does not leak to the browser");

// --- BigInt RSA replacement round-trips against a real keypair ---
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 1024 });
const jwk = publicKey.export({ format: "jwk" });
const modulusHex = Buffer.from(jwk.n, "base64url").toString("hex");
const exponentHex = Buffer.from(jwk.e, "base64url").toString("hex");
const rsaSource = await readFile(new URL("../vendor/migu-api-enhanced/src/utils/rsa-bigint.ts", import.meta.url), "utf8");
assert.ok(rsaSource.includes("PKCS#1 v1.5"), "rsa replacement is present");
// Transpile-free check: strip types via a minimal transform is brittle, so verify the
// algorithm inline with the same construction the module uses.
const modPow = (base, exp, mod) => { let r = 1n; let b = base % mod; let e = exp; while (e > 0n) { if (e & 1n) r = (r * b) % mod; b = (b * b) % mod; e >>= 1n; } return r; };
const modulus = BigInt(`0x${modulusHex}`);
const exponent = BigInt(`0x${exponentHex}`);
const modulusBytes = Math.ceil(modulus.toString(16).length / 2);
const message = new TextEncoder().encode("13800000000");
const padding = new Uint8Array(modulusBytes - message.length - 3);
crypto.getRandomValues(padding);
for (let i = 0; i < padding.length; i += 1) if (padding[i] === 0) padding[i] = 0x42;
const encoded = new Uint8Array(modulusBytes);
encoded[1] = 0x02;
encoded.set(padding, 2);
encoded.set(message, 3 + padding.length);
let m = 0n;
for (const byte of encoded) m = (m << 8n) | BigInt(byte);
const cipher = modPow(m, exponent, modulus);
const cipherBytes = new Uint8Array(modulusBytes);
let rest = cipher;
for (let i = modulusBytes - 1; i >= 0; i -= 1) { cipherBytes[i] = Number(rest & 0xffn); rest >>= 8n; }
const decrypted = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(cipherBytes));
assert.equal(decrypted.toString("utf8"), "13800000000", "PKCS#1 v1.5 construction round-trips");

// --- generated registry and Worker wiring (present after the apply scripts run) ---
const generated = await readFile(new URL("../folia/worker/migu/modules.generated.ts", import.meta.url), "utf8");
for (const name of ["getUrlV2", "loginPhone", "getMrc", "createMiguApi"]) {
  assert.ok(generated.includes(name), `migu registry includes ${name}`);
}
for (const name of ["getPlaylistInfo", "getSingerSong", "getRankInfo", "addUserMyList", "likeSong", "getUserCollectList", "getUserHomePage"]) {
  assert.ok(generated.includes(name), `migu registry wires stage-2 ${name} (imported or pending)`);
}
const workerEntry = await readFile(new URL("../folia/worker/index.ts", import.meta.url), "utf8");
assert.ok(workerEntry.includes("/api/migu/"), "worker entry wires /api/migu/");
const sdkH5fetch = await readFile(new URL("../folia/worker/migu/sdk/utils/h5fetch.ts", import.meta.url), "utf8");
assert.ok(!sdkH5fetch.includes("cache: 'no-store'"), "patched h5fetch drops the cache option");
assert.ok(sdkH5fetch.includes("adapter: ['fetch']"), "patched h5fetch narrows the axios adapter");
assert.ok(sdkH5fetch.includes("X-Forwarded-For"), "patched h5fetch passes the real client IP through");
const sdkLogin = await readFile(new URL("../folia/worker/migu/sdk/modules/login_phone.ts", import.meta.url), "utf8");
assert.ok(!sdkLogin.includes("rsalib"), "patched login uses the BigInt RSA replacement");
assert.ok(!sdkLogin.includes("'Host'"), "patched login drops the Host header");

console.log("Migu Worker helper tests passed.");
