import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  MIGU_OPERATIONS,
  MIGU_PHONE_PATTERN,
  applyRotation,
  createMiguApiCore,
  maskMsisdn,
} from "../worker/migu-core.mjs";
import {
  MiguRateLimit,
  hmacHash,
  shanghaiDayKey,
  reserveSendCode,
  releaseSendCode,
  recordLoginAttempt,
  clearLoginAttempts,
  emptyRateState,
  normalizeRateState,
  MIGU_LOGIN_ATTEMPT_LIMIT,
} from "../worker/migu-rate-limit.mjs";
import { signMediaUrl, verifyMediaUrl, isAllowedMediaHost } from "../worker/media-signing.mjs";
import {
  issueProviderToken,
  issueMiguToken,
  inspectProviderToken,
  verifyProviderToken,
  isValidDeviceId,
  createMiguDeviceId,
  MIGU_TOKEN_TTL_MS,
} from "../worker/provider-token.mjs";
import { isCrossSiteMusicApiRequest, isMissingSameSiteEvidence, describeErrorForLog } from "../worker/netease-security.mjs";
import { handleMiguApi } from "../worker/migu-api-adapter.mjs";
import { ProviderLoginChannelBase } from "../worker/provider-login-channel-class.mjs";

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

// --- msisdn defensive masking (S4) ---
assert.equal(maskMsisdn("13800000000"), "138****0000", "a whole number is masked before storage");
assert.equal(maskMsisdn("138****0000"), "138****0000", "an already-masked number stays masked");
assert.equal(maskMsisdn(13800000000), "138****0000");
assert.equal(maskMsisdn("123"), "", "short values are dropped, not leaked");
assert.equal(maskMsisdn(""), "");
assert.equal(maskMsisdn(undefined), "");

// --- rate limiting: global per-phone/per-IP, HMAC-keyed (B1/B6) ---
const phoneHashA = hmacHash(SECRET, "phone", "13800000000");
const phoneHashB = hmacHash(SECRET, "phone", "13900000000");
const ipHashA = hmacHash(SECRET, "ip", "203.0.113.9");
assert.match(phoneHashA, /^[a-f0-9]{64}$/);
assert.notEqual(phoneHashA, hmacHash("other-secret", "phone", "13800000000"), "phone hashes are keyed by the session secret");
assert.equal(shanghaiDayKey(Date.parse("2026-12-05T16:30:00Z")), "2026-12-06", "daily caps roll at Shanghai midnight, not UTC");
assert.equal(shanghaiDayKey(Date.parse("2026-12-05T15:59:59Z")), "2026-12-05");

const rateState = emptyRateState();
const firstReserve = reserveSendCode(rateState, { phoneHash: phoneHashA, ipHash: ipHashA }, NOW);
assert.equal(firstReserve.rejection, null);
assert.equal(firstReserve.reservedAt, NOW);
assert.ok(!JSON.stringify(rateState).includes("13800000000"), "rate state stores only HMACs");
const tooSoon = reserveSendCode(rateState, { phoneHash: phoneHashA, ipHash: ipHashA }, NOW + 30 * 1000);
assert.equal(tooSoon.rejection.code, "rate-limited");
assert.equal(tooSoon.rejection.retryAfterMs, 30 * 1000, "the 60s phone interval is enforced from the reservation");
// Alternating phones cannot reset the first phone's record (the old single-record bug).
const otherPhone = reserveSendCode(rateState, { phoneHash: phoneHashB, ipHash: hmacHash(SECRET, "ip", "203.0.113.10") }, NOW + 1000);
assert.equal(otherPhone.rejection, null, "a different phone from a different IP may send");
const backToA = reserveSendCode(rateState, { phoneHash: phoneHashA, ipHash: hmacHash(SECRET, "ip", "198.51.100.7") }, NOW + 2000);
assert.equal(backToA.rejection.code, "rate-limited", "cross-phone alternation does not bypass the per-phone interval");
// Same IP rotating phones hits the IP interval.
const ipRotate = reserveSendCode(rateState, { phoneHash: hmacHash(SECRET, "phone", "13700000000"), ipHash: ipHashA }, NOW + 5000);
assert.equal(ipRotate.rejection.code, "rate-limited", "per-IP interval stops phone rotation from one address");
const afterMinute = reserveSendCode(rateState, { phoneHash: phoneHashA, ipHash: ipHashA }, NOW + 61 * 1000);
assert.equal(afterMinute.rejection, null);
assert.equal(rateState.send[phoneHashA].dayCount, 2);
// Daily cap: 10 sends in one Shanghai day, the 11th is refused.
const capState = emptyRateState();
for (let i = 0; i < 10; i += 1) {
  assert.equal(reserveSendCode(capState, { phoneHash: phoneHashA, ipHash: "" }, NOW + i * 61 * 1000).rejection, null);
}
assert.equal(reserveSendCode(capState, { phoneHash: phoneHashA, ipHash: "" }, NOW + 11 * 61 * 1000).rejection.code, "rate-limited", "daily cap rejects the 11th send");
// Release refunds the daily count but keeps the interval stamp.
const releaseState = emptyRateState();
const reservation = reserveSendCode(releaseState, { phoneHash: phoneHashA, ipHash: ipHashA }, NOW);
assert.equal(releaseSendCode(releaseState, { phoneHash: phoneHashA, ipHash: ipHashA, reservedAt: reservation.reservedAt }, NOW + 1000), true);
assert.equal(releaseState.send[phoneHashA].dayCount, 0, "a failed upstream send refunds the daily count");
assert.equal(reserveSendCode(releaseState, { phoneHash: phoneHashA, ipHash: ipHashA }, NOW + 2000).rejection.code, "rate-limited", "the interval still applies after a release");

// Login attempts: 10 per account per 10 minutes, cleared on success (B6).
const loginState = emptyRateState();
const accountHash = hmacHash(SECRET, "login-account", "13800000000");
for (let i = 0; i < MIGU_LOGIN_ATTEMPT_LIMIT; i += 1) {
  assert.equal(recordLoginAttempt(loginState, { accountHash, ipHash: ipHashA }, NOW + i * 1000).rejection, null);
}
const loginBlocked = recordLoginAttempt(loginState, { accountHash, ipHash: ipHashA }, NOW + 20 * 1000);
assert.equal(loginBlocked.rejection.code, "rate-limited", "the 11th login attempt inside 10 minutes is refused");
assert.ok(loginBlocked.rejection.retryAfterMs > 0, "login rejections carry retryAfterMs for the form cooldown");
clearLoginAttempts(loginState, { accountHash });
assert.equal(recordLoginAttempt(loginState, { accountHash, ipHash: ipHashA }, NOW + 21 * 1000).rejection, null, "a successful login clears the account window");
const windowState = emptyRateState();
for (let i = 0; i < MIGU_LOGIN_ATTEMPT_LIMIT; i += 1) recordLoginAttempt(windowState, { accountHash, ipHash: "" }, NOW + i * 1000);
assert.equal(recordLoginAttempt(windowState, { accountHash, ipHash: "" }, NOW + 10 * 60 * 1000 + 1000).rejection, null, "attempts age out of the sliding window");

// Rate state survives a DO restart through storage normalization.
const restoredState = normalizeRateState(JSON.parse(JSON.stringify(rateState)));
assert.equal(restoredState.send[phoneHashA].dayCount, 2, "rate records restore from storage");
assert.deepEqual(normalizeRateState("garbage"), emptyRateState(), "malformed stored state resets safely");

// The singleton DO serializes concurrent reservations and persists them.
const makeRateCtx = storageMap => ({
  storage: {
    get: async key => storageMap.get(key),
    put: async (key, value) => { storageMap.set(key, value); },
  },
  blockConcurrencyWhile: async fn => fn(),
  waitUntil: () => undefined,
});
const rateStorage = new Map();
const rateDo = new MiguRateLimit(makeRateCtx(rateStorage), {});
const ratePost = payload => rateDo.fetch(new Request("https://migu-rate-limit/", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
})).then(response => response.json());
const [concurrent1, concurrent2] = await Promise.all([
  ratePost({ action: "reserve-send-code", phoneHash: phoneHashA, ipHash: ipHashA }),
  ratePost({ action: "reserve-send-code", phoneHash: phoneHashA, ipHash: ipHashA }),
]);
assert.equal([concurrent1, concurrent2].filter(result => result.rejection === null).length, 1, "concurrent reservations serialize: exactly one wins");
assert.equal([concurrent1, concurrent2].filter(result => result.rejection?.code === "rate-limited").length, 1);
const rateDoRestarted = new MiguRateLimit(makeRateCtx(rateStorage), {});
const afterRestart = await rateDoRestarted.fetch(new Request("https://migu-rate-limit/", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ action: "reserve-send-code", phoneHash: phoneHashA, ipHash: ipHashA }),
})).then(response => response.json());
assert.equal(afterRestart.rejection.code, "rate-limited", "limits persist across DO eviction");
assert.equal((await ratePost({ action: "reserve-send-code", phoneHash: "13800000000", ipHash: "" })).ok, false, "raw phone numbers are refused as rate keys");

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

// --- device tokens: 30-day migu expiry, same-device reissue (S11) ---
const deviceId = createMiguDeviceId();
assert.match(deviceId, /^[a-f0-9]{32}$/);
assert.equal(isValidDeviceId("migu", deviceId), true);
assert.equal(isValidDeviceId("migu", "1234567890123456789"), false);
const miguToken = issueMiguToken(SECRET, deviceId, NOW + MIGU_TOKEN_TTL_MS);
assert.equal(verifyProviderToken(SECRET, "migu", miguToken, NOW), deviceId);
assert.equal(verifyProviderToken(SECRET, "migu", miguToken, NOW + MIGU_TOKEN_TTL_MS + 1), null, "an expired migu token no longer verifies");
const expiredInspection = inspectProviderToken(SECRET, "migu", miguToken, NOW + MIGU_TOKEN_TTL_MS + 1);
assert.equal(expiredInspection.deviceId, deviceId, "an expired-but-authentic token still names its device for reissue");
assert.equal(expiredInspection.expired, true);
assert.equal(inspectProviderToken(SECRET, "migu", `${miguToken}x`, NOW), null, "a forged token inspects to null");
assert.equal(inspectProviderToken(SECRET, "bodian", miguToken, NOW), null, "tokens stay provider-bound");
const bodianToken = issueProviderToken(SECRET, "bodian", deviceId);
assert.equal(verifyProviderToken(SECRET, "bodian", bodianToken, NOW + 10 * MIGU_TOKEN_TTL_MS), deviceId, "bodian tokens carry no expiry and are unaffected");

// --- CSRF gate: cross-site and missing-evidence both block (S1) ---
assert.equal(isCrossSiteMusicApiRequest(new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { Origin: "https://music.qianzhi.pw", "Sec-Fetch-Site": "same-origin" },
})), false);
assert.equal(isCrossSiteMusicApiRequest(new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { Origin: "https://example.net", "Sec-Fetch-Site": "cross-site" },
})), true);
assert.equal(isMissingSameSiteEvidence(new Request("https://music.qianzhi.pw/api/migu/request", { method: "POST" })), true, "a POST with neither Origin nor Sec-Fetch-Site has no same-site evidence");
assert.equal(isMissingSameSiteEvidence(new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { "Sec-Fetch-Site": "same-origin" },
})), false);

// --- log sanitization (S13) ---
const axiosLikeError = Object.assign(new Error("Request failed https://passport.migu.cn/authn?token=ST-secret"), {
  name: "AxiosError",
  config: { headers: { pacmtoken: "pacm-secret" }, data: "password-ciphertext" },
  response: { status: 403, headers: { "set-cookie": "x" } },
});
const described = describeErrorForLog(axiosLikeError);
assert.deepEqual(described, { name: "AxiosError", message: "Request failed [url]", status: 403 });
assert.ok(!JSON.stringify(described).includes("pacm-secret"), "pacmtoken never reaches log summaries");
assert.ok(!JSON.stringify(described).includes("ST-secret"), "ST tokens never reach log summaries");

// --- core operations with a fake SDK ---
const makeSessions = () => {
  let stored = null;
  let setCalls = 0;
  return {
    get: () => stored,
    set: s => { stored = s; setCalls += 1; },
    clear: () => { stored = null; },
    peek: () => stored,
    setCalls: () => setCalls,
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
const entitlementRefusal = {
  code: "000000",
  info: "操作成功",
  data: {
    cannotCode: "440002",
    freeListenType: "1",
    dialogInfo: { text: "该音质需要开通会员" },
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
  getPacmToken: async () => ({ pacmToken: "pacm-fake", body: { code: "000000", data: { userId: "42", msisdn: "13800000000" } } }),
  checkToken: async t => (t === "pacm-fake" ? { code: "000000" } : { code: "850001", info: "未登录" }),
  logout: async () => ({ code: "000000" }),
  getUserHeader: async () => ({ code: "000000", data: { userInfoItem: { nickName: "测试昵称", bigIcon: "https://pl.nf.migu.cn/a.jpg" } } }),
  getUserMyList: async () => ({ data: { code: "000000", data: [{ title: "我的歌单" }] }, newPacmToken: "" }),
};

const sessions = makeSessions();
const api = createMiguApiCore(fakeSdk, { sessions });

assert.equal((await api.request("nope", {})).ok, false, "unknown operation is rejected");
for (const protoOp of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
  assert.equal((await api.request(protoOp, {})).error.code, "unsupported", `prototype key ${protoOp} is not an operation`);
}
const search = await api.request("search", { text: "周杰伦" }, { clientIp: "203.0.113.9" });
assert.equal(search.ok, true);
assert.equal(fakeSdk.lastContext.clientIp, "203.0.113.9", "real client IP reaches the SDK context");
assert.equal(fakeSdk.lastContext.deviceId, "stable-device-id", "stable device id reaches the SDK context");
assert.equal(sessions.peek(), null, "anonymous read-only operations persist no DO identity snapshot (S9)");
assert.equal(sessions.setCalls(), 0, "anonymous traffic never writes the session store");

const urlResult = await api.request("url", { contentId: "600913000007163534", copyrightId: "60054704101", toneFlag: "PQ" });
assert.equal(urlResult.ok, false);
assert.equal(urlResult.error.code, "region-restricted", "440001 surfaces as a structured region refusal");
assert.equal(urlResult.data.cannotCode, "440001");
assert.ok(urlResult.error.message.includes("当前地区"));

// Region priority (S12): 440001 wins whichever channel reports it.
const prioritySdk = { ...fakeSdk, getUrlV2: async () => regionRefusal, getUrlH5V24: async () => entitlementRefusal };
const priorityApi = createMiguApiCore(prioritySdk, { sessions: makeSessions() });
assert.equal((await priorityApi.request("url", { contentId: "1", copyrightId: "2", toneFlag: "PQ" })).error.code, "region-restricted", "v2 region refusal is not overridden by an h5 entitlement refusal");
prioritySdk.getUrlV2 = async () => entitlementRefusal;
prioritySdk.getUrlH5V24 = async () => regionRefusal;
assert.equal((await priorityApi.request("url", { contentId: "1", copyrightId: "2", toneFlag: "PQ" })).error.code, "region-restricted", "h5 region refusal outranks a v2 entitlement refusal");

// Downgrade retry (S2): entitlement refusals step down the ladder; region and
// technical failures do not.
const toneCalls = [];
const downgradeSdk = {
  ...fakeSdk,
  getUrlV2: async (contentId, copyrightId, tone) => {
    toneCalls.push(tone);
    if (tone === "ZQ24" || tone === "SQ") return entitlementRefusal;
    return { code: "000000", data: { url: audioUrl, toneFlag: tone } };
  },
  getUrlH5V24: async () => entitlementRefusal,
};
const downgradeApi = createMiguApiCore(downgradeSdk, { sessions: makeSessions() });
const downgraded = await downgradeApi.request("url", { contentId: "1", copyrightId: "2", toneFlag: "ZQ24" });
assert.equal(downgraded.ok, true);
assert.equal(downgraded.data.toneFlag, "HQ", "the served tone is the downgraded rung, not the requested one");
assert.equal(downgraded.data.requestedToneFlag, "ZQ24");
assert.deepEqual(toneCalls, ["ZQ24", "SQ", "HQ"], "downgrade walks the ladder in order");
toneCalls.length = 0;
downgradeSdk.getUrlV2 = async (contentId, copyrightId, tone) => { toneCalls.push(tone); return regionRefusal; };
const regionNoRetry = await downgradeApi.request("url", { contentId: "1", copyrightId: "2", toneFlag: "ZQ24" });
assert.equal(regionNoRetry.error.code, "region-restricted");
assert.deepEqual(toneCalls, ["ZQ24"], "region refusals never downgrade");
toneCalls.length = 0;
downgradeSdk.getUrlV2 = async (contentId, copyrightId, tone) => { toneCalls.push(tone); throw new Error("socket hang up"); };
downgradeSdk.getUrlH5V24 = async () => { throw new Error("socket hang up"); };
const technical = await downgradeApi.request("url", { contentId: "1", copyrightId: "2", toneFlag: "SQ" });
assert.equal(technical.error.code, "unavailable");
assert.deepEqual(toneCalls, ["SQ"], "technical failures do not burn downgrade retries");
downgradeSdk.getUrlV2 = async () => ({ code: "000000", data: { url: audioUrl, toneFlag: "PQ" } });
const echoedTone = await downgradeApi.request("url", { contentId: "1", copyrightId: "2", toneFlag: "HQ" });
assert.equal(echoedTone.data.toneFlag, "PQ", "an upstream-echoed toneFlag wins over the requested rung");

const badPhone = await api.request("login_send_code", { phone: "123" });
assert.equal(badPhone.ok, false, "malformed phone is rejected before upstream");
const sent = await api.request("login_send_code", { phone: "13800000000" });
assert.equal(sent.ok, true, "core sends once the adapter holds a reservation (rate limiting lives in the adapter)");

const anonymous = await api.request("login_status", {});
assert.deepEqual(anonymous.data, { loggedIn: false });
const myListAnon = await api.request("user_my_list", {});
assert.equal(myListAnon.error.code, "auth-required");

const loggedIn = await api.request("login_sms", { phone: "13800000000", code: "123456" });
assert.equal(loggedIn.ok, true);
assert.equal(sessions.peek().pacmtoken, "pacm-fake", "pacmtoken is stored in the DO session");
assert.equal(sessions.peek().msisdnMasked, "138****0000", "a whole msisdn from upstream is masked before storage (S4)");
assert.equal(loggedIn.data.msisdnMasked, "138****0000", "the browser only ever sees the masked number");
assert.ok(!JSON.stringify(loggedIn).includes("pacm-fake"), "pacmtoken never reaches the browser payload");
assert.ok(!JSON.stringify(sessions.peek()).includes("123456"), "the SMS code is not stored");
assert.ok(!JSON.stringify(sessions.peek()).includes("13800000000"), "the whole phone number is not stored");

const status = await api.request("login_status", {});
assert.equal(status.data.loggedIn, true);
assert.equal(status.data.nickname, "测试昵称");
const myList = await api.request("user_my_list", {});
assert.equal(myList.ok, true);
assert.equal(sessions.peek().pacmtoken, "pacm-fake", "empty rotation does not overwrite the stored token");

// login_status session clearing (B4): only token-invalid codes clear.
fakeSdk.checkToken = async () => ({ code: "199999", info: "系统繁忙，请稍后重试" });
const busyStatus = await api.request("login_status", {});
assert.equal(busyStatus.data.loggedIn, true, "a system-busy answer keeps the session");
assert.equal(busyStatus.data.stale, true);
assert.equal(busyStatus.data.msisdnMasked, "138****0000", "transient answers serve the cached identity");
assert.equal(sessions.peek().pacmtoken, "pacm-fake", "a transient check never clears a fresh login");
fakeSdk.checkToken = async () => { throw new Error("network down"); };
assert.equal((await api.request("login_status", {})).data.loggedIn, true, "a thrown check keeps the session");
fakeSdk.checkToken = async () => null;
assert.equal((await api.request("login_status", {})).data.loggedIn, true, "a malformed check answer keeps the session");
assert.equal(sessions.peek().pacmtoken, "pacm-fake");
fakeSdk.checkToken = async () => ({ code: "850002", info: "伪造令牌" });
assert.equal((await api.request("login_status", {})).data.loggedIn, false, "850002 clears the session");
assert.equal(sessions.peek(), null, "a forged-token verdict clears the stored session");
await api.request("login_sms", { phone: "13800000000", code: "123456" });
fakeSdk.checkToken = async () => ({ code: "850001", info: "未登录" });
assert.equal((await api.request("login_status", {})).data.loggedIn, false, "850001 clears the session");
assert.equal(sessions.peek(), null);
await api.request("login_sms", { phone: "13800000000", code: "123456" });
fakeSdk.checkToken = async t => (t === "pacm-fake" ? { code: "000000" } : { code: "850001", info: "未登录" });

const loggedOut = await api.request("logout", {});
assert.equal(loggedOut.data.loggedIn, false);
assert.equal(sessions.peek(), null, "logout clears the DO session");

// Rotation write-back guard (B7): an in-flight operation cannot resurrect a
// session that a logout (or a newer login) replaced mid-flight.
const raceSessions = makeSessions();
const raceSdk = {
  ...fakeSdk,
  getUserMyList: async () => {
    raceSessions.clear(); // logout lands while the upstream call is in flight
    return { data: { code: "000000", data: [] }, newPacmToken: "pacm-resurrected" };
  },
};
const raceApi = createMiguApiCore(raceSdk, { sessions: raceSessions });
await raceApi.request("login_sms", { phone: "13800000000", code: "123456" });
assert.equal(raceSessions.peek().pacmtoken, "pacm-fake");
await raceApi.request("user_my_list", {});
assert.equal(raceSessions.peek(), null, "a rotation arriving after logout is dropped, not resurrected");
raceSdk.getUserMyList = async () => {
  raceSessions.set({ pacmtoken: "pacm-newer-login", userId: "42" }); // re-login mid-flight
  return { data: { code: "000000", data: [] }, newPacmToken: "pacm-stale-rotation" };
};
await raceApi.request("login_sms", { phone: "13800000000", code: "123456" });
await raceApi.request("user_my_list", {});
assert.equal(raceSessions.peek().pacmtoken, "pacm-newer-login", "a stale rotation never overwrites a newer login's token");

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

// --- ProviderLoginChannel: identity, serialization, write order (B7/S9) ---
const channelWaits = [];
const makeChannelCtx = (storageMap, putDelays = []) => ({
  storage: {
    get: async key => storageMap.get(key),
    put: async (key, value) => {
      const delay = putDelays.shift() || 0;
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      storageMap.set(key, value);
    },
  },
  blockConcurrencyWhile: async fn => fn(),
  waitUntil: promise => { channelWaits.push(promise); },
});
const channelStorage = new Map();
const channel = new ProviderLoginChannelBase(
  makeChannelCtx(channelStorage),
  { MUSIC_PROVIDER_SESSION_SECRET: SECRET },
  {
    creators: {
      qishui: () => { throw new Error("unused"); },
      bodian: () => { throw new Error("unused"); },
      migu: ({ sessions }) => createMiguApiCore(fakeSdk, { sessions }),
    },
    operations: { migu: MIGU_OPERATIONS },
  },
);
const channelDevice = createMiguDeviceId();
const channelPost = (operation, params, device = channelDevice) => channel.fetch(new Request("https://provider-login-channel/request", {
  method: "POST",
  headers: { "content-type": "application/json", "x-provider": "migu", "x-device-id": device },
  body: JSON.stringify({ operation, params }),
}));
const channelSearch = await (await channelPost("search", { text: "周杰伦" })).json();
assert.equal(channelSearch.ok, true);
await Promise.all(channelWaits.splice(0));
assert.equal(channelStorage.size, 0, "anonymous channel traffic persists no identity snapshot (S9)");
const mismatch = await channelPost("search", { text: "x" }, createMiguDeviceId());
assert.equal(mismatch.status, 409, "a different device identity on the same channel is refused");
assert.equal((await (await channelPost("login_sms", { phone: "13800000000", code: "123456" })).json()).ok, true);
await Promise.all(channelWaits.splice(0));
assert.equal(channelStorage.size, 1, "a real login persists the sealed session");
const channelRestarted = new ProviderLoginChannelBase(
  makeChannelCtx(channelStorage),
  { MUSIC_PROVIDER_SESSION_SECRET: SECRET },
  {
    creators: {
      qishui: () => { throw new Error("unused"); },
      bodian: () => { throw new Error("unused"); },
      migu: ({ sessions }) => createMiguApiCore(fakeSdk, { sessions }),
    },
    operations: { migu: MIGU_OPERATIONS },
  },
);
const restoredStatus = await (await channelRestarted.fetch(new Request("https://provider-login-channel/request", {
  method: "POST",
  headers: { "content-type": "application/json", "x-provider": "migu", "x-device-id": channelDevice },
  body: JSON.stringify({ operation: "login_status", params: {} }),
}))).json();
assert.equal(restoredStatus.data.loggedIn, true, "the session restores after DO eviction");
// Requests serialize: a slow first operation cannot be overtaken by a second.
const order = [];
const slowChannel = new ProviderLoginChannelBase(
  makeChannelCtx(new Map()),
  { MUSIC_PROVIDER_SESSION_SECRET: SECRET },
  {
    creators: {
      qishui: () => { throw new Error("unused"); },
      bodian: () => { throw new Error("unused"); },
      migu: () => ({
        request: async operation => {
          order.push(`start:${operation}`);
          await new Promise(resolve => setTimeout(resolve, operation === "search" ? 30 : 1));
          order.push(`end:${operation}`);
          return { ok: true, data: {} };
        },
      }),
    },
    operations: { migu: MIGU_OPERATIONS },
  },
);
const slowPost = operation => slowChannel.fetch(new Request("https://provider-login-channel/request", {
  method: "POST",
  headers: { "content-type": "application/json", "x-provider": "migu", "x-device-id": channelDevice },
  body: JSON.stringify({ operation, params: {} }),
}));
await Promise.all([slowPost("search"), slowPost("lyric")]);
assert.deepEqual(order, ["start:search", "end:search", "start:lyric", "end:lyric"], "channel operations run one at a time");
// Persist write order: a slow first storage write cannot land after a newer one.
const orderStorage = new Map();
const orderChannel = new ProviderLoginChannelBase(
  makeChannelCtx(orderStorage, [40, 0]),
  { MUSIC_PROVIDER_SESSION_SECRET: SECRET },
  {
    creators: {
      qishui: () => { throw new Error("unused"); },
      bodian: () => { throw new Error("unused"); },
      migu: ({ sessions }) => createMiguApiCore(fakeSdk, { sessions }),
    },
    operations: { migu: MIGU_OPERATIONS },
  },
);
const orderPost = operation => orderChannel.fetch(new Request("https://provider-login-channel/request", {
  method: "POST",
  headers: { "content-type": "application/json", "x-provider": "migu", "x-device-id": channelDevice },
  body: JSON.stringify({ operation, params: operation === "login_sms" ? { phone: "13800000000", code: "123456" } : {} }),
}));
await orderPost("login_sms");
await orderPost("logout");
await Promise.all(channelWaits.splice(0));
const orderRestarted = new ProviderLoginChannelBase(
  makeChannelCtx(orderStorage),
  { MUSIC_PROVIDER_SESSION_SECRET: SECRET },
  {
    creators: {
      qishui: () => { throw new Error("unused"); },
      bodian: () => { throw new Error("unused"); },
      migu: ({ sessions }) => createMiguApiCore(fakeSdk, { sessions }),
    },
    operations: { migu: MIGU_OPERATIONS },
  },
);
const orderStatus = await (await orderRestarted.fetch(new Request("https://provider-login-channel/request", {
  method: "POST",
  headers: { "content-type": "application/json", "x-provider": "migu", "x-device-id": channelDevice },
  body: JSON.stringify({ operation: "login_status", params: {} }),
}))).json();
assert.equal(orderStatus.data.loggedIn, false, "the logout write wins over the slower login write");

// --- adapter with fake Durable Object namespaces ---
const adapterRateStorage = new Map();
const adapterRateDo = new MiguRateLimit(makeRateCtx(adapterRateStorage), {});
const rateNamespace = {
  idFromName: name => name,
  get: () => ({ fetch: (url, init) => adapterRateDo.fetch(new Request(url, init)) }),
};
const deviceSessions = new Map();
const sessionNamespace = {
  idFromName: name => name,
  get: name => ({
    fetch: async (_url, init) => {
      const body = JSON.parse(init.body);
      if (!deviceSessions.has(name)) deviceSessions.set(name, makeSessions());
      const inner = createMiguApiCore(fakeSdk, { sessions: deviceSessions.get(name) });
      const result = await inner.request(body.operation, body.params, { clientIp: init.headers["x-client-ip"] || "" });
      return new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } });
    },
  }),
};
const env = { MUSIC_PROVIDER_SESSION_SECRET: SECRET, PROVIDER_LOGIN_CHANNEL: sessionNamespace, MIGU_RATE_LIMIT: rateNamespace };
const post = (body, headers = {}) => new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { "content-type": "application/json", Origin: "https://music.qianzhi.pw", "Sec-Fetch-Site": "same-origin", ...headers },
  body: JSON.stringify(body),
});

const health = await (await handleMiguApi(new Request("https://music.qianzhi.pw/api/migu/healthz"), env)).json();
assert.equal(health.ok, true);
assert.equal(health.configured, true);
assert.equal(health.rateLimitConfigured, true);
assert.equal(health.operationCount, MIGU_OPERATIONS.length);

const crossSite = await handleMiguApi(new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { Origin: "https://example.net", "Sec-Fetch-Site": "cross-site" },
  body: JSON.stringify({ operation: "search", params: { text: "x" } }),
}), env);
assert.equal(crossSite.status, 403, "cross-site requests are blocked");

const noEvidence = await handleMiguApi(new Request("https://music.qianzhi.pw/api/migu/request", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ operation: "search", params: { text: "x" } }),
}), env);
assert.equal(noEvidence.status, 403, "a POST with no Origin and no Sec-Fetch-Site is refused (S1 fail-closed)");

const badToken = await handleMiguApi(post({ operation: "search", params: { text: "x" } }, { authorization: "Bearer forged.token" }), env);
assert.equal(badToken.status, 401, "a forged device token is rejected");

const unsupported = await handleMiguApi(post({ operation: "cloud_upload", params: {} }), env);
assert.equal(unsupported.status, 400, "non-whitelisted operations are rejected");

const badNumber = await handleMiguApi(post({ operation: "login_send_code", params: { phone: "123" } }), env);
assert.equal(badNumber.status, 400, "malformed numbers are rejected at the adapter");

const goodSearch = await (await handleMiguApi(post({ operation: "search", params: { text: "周杰伦" } }), env)).json();
assert.equal(goodSearch.ok, true);
assert.ok(goodSearch.sessionToken, "adapter issues a device session token");
const issuedInspection = inspectProviderToken(SECRET, "migu", goodSearch.sessionToken, Date.now());
assert.ok(issuedInspection.exp > Date.now(), "issued migu tokens carry a 30-day expiry");

// Global send-code limiting (B1): tokenless requests mint fresh devices, yet
// the phone-keyed limit still binds.
const sendOnce = await (await handleMiguApi(post({ operation: "login_send_code", params: { phone: "13800000000" } }, { "cf-connecting-ip": "203.0.113.9" }), env)).json();
assert.equal(sendOnce.ok, true);
const sendSpam = await (await handleMiguApi(post({ operation: "login_send_code", params: { phone: "13800000000" } }, { "cf-connecting-ip": "203.0.113.9" }), env)).json();
assert.equal(sendSpam.ok, false, "a second tokenless send inside 60s is rate-limited globally");
assert.equal(sendSpam.error.code, "rate-limited");
assert.ok(sendSpam.data.retryAfterMs > 0);
const sendOtherIp = await (await handleMiguApi(post({ operation: "login_send_code", params: { phone: "13800000000" } }, { "cf-connecting-ip": "198.51.100.7" }), env)).json();
assert.equal(sendOtherIp.error.code, "rate-limited", "changing IP does not reset the per-phone limit");

// Login attempt limiting (B6) at the adapter.
fakeSdk.loginPhone.authn = async () => ({ status: 4001, message: "验证码错误" });
for (let i = 0; i < MIGU_LOGIN_ATTEMPT_LIMIT; i += 1) {
  const attempt = await (await handleMiguApi(post({ operation: "login_sms", params: { phone: "13900000000", code: "000000" } }, { "cf-connecting-ip": "203.0.113.9" }), env)).json();
  assert.equal(attempt.error.code, "auth-required", `attempt ${i + 1} reaches upstream`);
}
const blockedAttempt = await (await handleMiguApi(post({ operation: "login_sms", params: { phone: "13900000000", code: "000000" } }, { "cf-connecting-ip": "203.0.113.9" }), env)).json();
assert.equal(blockedAttempt.error.code, "rate-limited", "the 11th login attempt is refused before upstream");
assert.ok(blockedAttempt.data.retryAfterMs > 0);
fakeSdk.loginPhone.authn = async () => ({ status: 2000, result: { token: "ST-fake" } });

// Expired-token reissue keeps the same device (and its DO session) (S11).
const loginViaAdapter = await (await handleMiguApi(post({ operation: "login_sms", params: { phone: "13700000000", code: "123456" } }, { "cf-connecting-ip": "203.0.113.9" }), env)).json();
assert.equal(loginViaAdapter.ok, true);
const loginDevice = inspectProviderToken(SECRET, "migu", loginViaAdapter.sessionToken, Date.now()).deviceId;
const expiredToken = issueMiguToken(SECRET, loginDevice, Date.now() - 1000);
const statusAfterExpiry = await (await handleMiguApi(post({ operation: "login_status", params: {} }, { authorization: `Bearer ${expiredToken}` }), env)).json();
assert.equal(statusAfterExpiry.data.loggedIn, true, "an expired token reissues for the same device and keeps the login");
assert.equal(inspectProviderToken(SECRET, "migu", statusAfterExpiry.sessionToken, Date.now()).deviceId, loginDevice);
assert.equal(inspectProviderToken(SECRET, "migu", statusAfterExpiry.sessionToken, Date.now()).expired, false);

// url rewriting through the media proxy, fail-closed (B5).
fakeSdk.getUrlV2 = async () => ({ code: "000000", data: { url: audioUrl } });
const goodUrl = await (await handleMiguApi(post({ operation: "url", params: { contentId: "1", copyrightId: "2", toneFlag: "PQ" } }), env)).json();
assert.equal(goodUrl.ok, true);
assert.ok(goodUrl.data.url.startsWith("/api/media/migu?u="), "issued audio URLs are rewritten through the media proxy");
assert.ok(!JSON.stringify(goodUrl).includes("freetyst"), "the raw CDN URL does not leak to the browser");
fakeSdk.getUrlV2 = async () => ({ code: "000000", data: { url: "//freetyst.nf.migu.cn/public/product9th/product/song.mp3" } });
const protocolRelative = await (await handleMiguApi(post({ operation: "url", params: { contentId: "1", copyrightId: "2", toneFlag: "PQ" } }), env)).json();
assert.equal(protocolRelative.ok, true);
assert.ok(protocolRelative.data.url.startsWith("/api/media/migu?u="), "protocol-relative URLs are completed to https and signed");
fakeSdk.getUrlV2 = async () => ({ code: "000000", data: { url: "https://unlisted.example/song.mp3" } });
const unsigned = await (await handleMiguApi(post({ operation: "url", params: { contentId: "1", copyrightId: "2", toneFlag: "PQ" } }), env)).json();
assert.equal(unsigned.ok, false, "an unsignable URL fails closed instead of leaking upstream");
assert.equal(unsigned.error.code, "unavailable");
assert.ok(!JSON.stringify(unsigned).includes("unlisted.example"), "the raw upstream URL never reaches the browser");
fakeSdk.getUrlV2 = async () => regionRefusal;

// Adapter error logs carry no credentials (S13).
const logLines = [];
const originalError = console.error;
console.error = (...args) => { logLines.push(JSON.stringify(args)); };
try {
  const brokenEnv = {
    ...env,
    PROVIDER_LOGIN_CHANNEL: {
      idFromName: name => name,
      get: () => ({ fetch: async () => { throw axiosLikeError; } }),
    },
  };
  await handleMiguApi(post({ operation: "search", params: { text: "x" } }), brokenEnv);
} finally {
  console.error = originalError;
}
assert.ok(logLines.length > 0, "the adapter failure was logged");
assert.ok(!logLines.join("").includes("pacm-secret") && !logLines.join("").includes("ST-secret"), "adapter logs contain no pacmtoken or ST token");

// --- BigInt RSA replacement: executed directly by the Vitest suite ---
const rsaSource = await readFile(new URL("../vendor/migu-api-enhanced/src/utils/rsa-bigint.ts", import.meta.url), "utf8");
assert.ok(rsaSource.includes("PKCS#1 v1.5"), "rsa replacement is present");
const rsaTest = await readFile(new URL("../overlays/migu/miguRsa.test.ts", import.meta.url), "utf8");
assert.ok(rsaTest.includes("new RSAKey()"), "the RSA module itself is executed by miguRsa.test.ts, not re-derived inline");

// --- capability honesty (B2): gated capabilities stay off while modules pend ---
const providerOverlay = await readFile(new URL("../overlays/migu/miguProvider.ts", import.meta.url), "utf8");
const capBlock = /capabilities:\s*\{([\s\S]*?)\}/.exec(providerOverlay)?.[1] || "";
for (const capability of ["playlists", "albums", "artists", "recommendations", "userLibrary", "likes", "mutations", "playlistTrackMutations", "playlistSubscription"]) {
  assert.ok(new RegExp(`\\b${capability}:\\s*false`).test(capBlock), `${capability} stays downgraded until vendoring completes`);
}
const applySource = await readFile(new URL("./apply-folia-migu-workers.mjs", import.meta.url), "utf8");
assert.ok(applySource.includes("CAPABILITY_MODULES"), "the apply script carries the capability gate");
assert.ok(applySource.includes("pending vendoring"), "the gate fails the build on premature capability claims");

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
assert.ok(workerEntry.includes('export { MiguRateLimit } from "../../worker/migu-rate-limit.mjs";'), "worker entry exports the rate-limit DO");
const sdkH5fetch = await readFile(new URL("../folia/worker/migu/sdk/utils/h5fetch.ts", import.meta.url), "utf8");
assert.ok(!sdkH5fetch.includes("cache: 'no-store'"), "patched h5fetch drops the cache option");
assert.ok(sdkH5fetch.includes("adapter: ['fetch']"), "patched h5fetch narrows the axios adapter");
assert.ok(sdkH5fetch.includes("X-Forwarded-For"), "patched h5fetch passes the real client IP through");
const sdkLogin = await readFile(new URL("../folia/worker/migu/sdk/modules/login_phone.ts", import.meta.url), "utf8");
assert.ok(!sdkLogin.includes("rsalib"), "patched login uses the BigInt RSA replacement");
assert.ok(!sdkLogin.includes("'Host'"), "patched login drops the Host header");
const sdkUrlH5 = await readFile(new URL("../folia/worker/migu/sdk/modules/url_h5v2.4.ts", import.meta.url), "utf8");
assert.ok(!sdkUrlH5.includes("location-data"), "patched url_h5v2.4 drops the forged location-data header (B3)");
assert.ok(!sdkUrlH5.includes("30.6698676660"), "no hard-coded coordinates remain in the patched SDK");

console.log("Migu Worker helper tests passed.");
