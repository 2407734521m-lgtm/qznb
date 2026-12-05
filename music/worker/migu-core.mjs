// Migu operation core for the Folia Worker: whitelist dispatch, DO session handling
// (pacmtoken rotation with write-order guards) and upstream result shaping. The SDK
// functions are injected by the generated registry (folia/worker/migu/modules.generated.ts)
// so this file stays plain JS and unit-testable with fakes. The browser only ever
// holds an HMAC device token; the pacmtoken never leaves the Durable Object.
// Send-code and login-attempt rate limiting lives in the adapter + the singleton
// MiguRateLimit DO (migu-rate-limit.mjs), keyed by phone/IP HMACs rather than by
// device, so this core no longer keeps a per-device rate record.

export const MIGU_OPERATIONS = [
  "search",
  "search_singer",
  "search_album",
  "search_playlist",
  "song_info",
  "lyric",
  "mrc",
  "url",
  "can_listen",
  "login_send_code",
  "login_sms",
  "login_np",
  "login_status",
  "logout",
  "user_header",
  "user_my_list",
  "playlist_info",
  "playlist_song",
  "album_info",
  "album_song",
  "singer_index",
  "singer_song",
  "singer_album",
  "singer_similar",
  "recommend_song",
  "recommend_playlist",
  "rank_index",
  "rank_info",
  "radio_song",
  "user_my_list_add",
  "user_my_list_edit",
  "user_my_list_remove",
  "user_my_list_song_add",
  "user_my_list_song_remove",
  "user_like_list",
  "user_like_add",
  "user_like_remove",
  "user_collect_list",
  "user_collect_add",
  "user_collect_remove",
  "user_home_page",
];

export const MIGU_SCENES = ["TODAY_RECOMMEND", "PRIVATE_FM"];
export const MIGU_COLLECT_TYPES = ["playlist", "album"];

export const MIGU_TONE_FLAGS = ["LQ", "PQ", "HQ", "SQ", "ZQ24", "ZQ32", "Z3D"];
export const MIGU_PHONE_PATTERN = /^1[3-9]\d{9}$/;

// Playback downgrade ladder (S2): an entitlement refusal at one tone retries
// the next lower one. Z3D is a distinct spatial format, not a rung, so it
// never downgrades into the stereo ladder.
const MIGU_TONE_LADDER = ["ZQ32", "ZQ24", "SQ", "HQ", "PQ", "LQ"];
export const MIGU_REGION_CANNOT_CODE = "440001";
// checkPacMtoken business codes meaning the stored token itself is dead
// (850001 not logged in; 850002 forged/invalid token, spike-observed). Only
// these clear the session; every other outcome is treated as transient (B4).
export const MIGU_TOKEN_INVALID_CODES = ["850001", "850002"];

const ok = data => ({ ok: true, data });
const fail = (code, message, data) => ({
  ok: false,
  error: { code, message },
  ...(data !== undefined ? { data } : {}),
});

const text = (value, max = 512) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const pageOf = value => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 1000 ? page : 1;
};
const sizeOf = (value, fallback = 20) => {
  const size = Number(value);
  return Number.isSafeInteger(size) && size >= 1 && size <= 100 ? size : fallback;
};

// Ids are upstream identifiers (contentId, playlistId, singerId...): word
// characters and dashes only, length-capped. Anything else is rejected here
// rather than interpolated into an upstream URL by the SDK module.
const idOf = (value, max = 64) => {
  const id = typeof value === "string" ? value.trim() : "";
  return id.length <= max && /^[A-Za-z0-9_-]+$/.test(id) ? id : "";
};

const idsOf = (value, maxItems = 100) => {
  const raw = text(value, 8000);
  if (!raw) return "";
  const ids = raw.split(",").map(part => idOf(part)).filter(Boolean);
  return ids.length && ids.length <= maxItems ? ids.join(",") : "";
};

const titleOf = value => text(value, 100);

/**
 * Defensive msisdn masking (S4): keep the first 3 and last 4 digits and mask
 * the middle, whether upstream already masked the number or sent it whole.
 * Anything without at least 7 digits yields "" rather than leaking a raw value.
 */
export function maskMsisdn(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length < 7) return "";
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}

/**
 * Rotation rule: a ckfetch response carries newPacmToken ('' when upstream did
 * not rotate). Only a non-empty value different from the current one may replace
 * the stored token; an empty string must never overwrite it.
 */
export function applyRotation(session, newPacmToken) {
  if (!session || typeof newPacmToken !== "string" || !newPacmToken) return session;
  if (newPacmToken === session.pacmtoken) return session;
  return { ...session, pacmtoken: newPacmToken, updatedAt: Date.now() };
}

const upstreamOk = result => result && typeof result === "object" && String(result.code) === "000000";

const unwrapCatalog = result => {
  if (!result || typeof result !== "object") return fail("invalid-response", "咪咕返回了无法识别的响应");
  if (!upstreamOk(result)) {
    const code = String(result.code ?? "");
    // 290001 is upstream's "please log in" business code: surface it as an
    // auth failure so the frontend can prompt for login instead of retrying.
    if (code === "290001") return fail("auth-required", text(result.info, 200) || "请先登录咪咕", { code });
    return fail("unavailable", text(result.info, 200) || "咪咕暂时不可用", { code });
  }
  return ok(result.data ?? result);
};

const cannotInfo = result => {
  const data = result?.data;
  if (!data || typeof data !== "object" || !data.cannotCode) return null;
  return {
    cannotCode: String(data.cannotCode),
    message: text(data.dialogInfo?.text, 200) || "该内容暂时无法播放",
    freeListenType: data.freeListenType ?? null,
  };
};

const urlRefusal = info => fail(
  info.cannotCode === MIGU_REGION_CANNOT_CODE ? "region-restricted" : "unavailable",
  info.message,
  { cannotCode: info.cannotCode, freeListenType: info.freeListenType },
);

// Region refusals outrank every other cannotCode (S12): when either playback
// channel reports 440001 the answer is region-restricted, whatever the other
// channel said.
const pickRefusal = (first, second) => {
  if (first?.cannotCode === MIGU_REGION_CANNOT_CODE) return first;
  if (second?.cannotCode === MIGU_REGION_CANNOT_CODE) return second;
  return second || first || null;
};

/**
 * Creates the per-device Migu API. `sessions` is the Durable Object repository:
 * { get(), set(session), clear() }.
 * `sdk` carries the vendored upstream functions (see the generated registry).
 * Each request runs inside sdk.withContext({ clientIp, deviceId }) when present so
 * the patched h5fetch can pass the real client IP through and reuse a stable
 * upstream device id; the IP is only ever the real connecting IP, never forged.
 */
export function createMiguApiCore(sdk, { sessions } = {}) {
  const session = () => sessions?.get() || null;

  // Anonymous read-only traffic must not persist a DO identity snapshot (S9):
  // the upstream device id lives in memory until a login session exists to
  // carry it. The login channel serializes requests, so the in-memory id is
  // stable for the object's lifetime.
  let memoryDeviceId = "";
  const ensureDeviceId = () => {
    const current = session();
    if (current?.miguDeviceId) return current.miguDeviceId;
    if (!memoryDeviceId) memoryDeviceId = sdk.createDeviceId();
    if (current?.pacmtoken) {
      sessions?.set({ ...current, miguDeviceId: memoryDeviceId, updatedAt: Date.now() });
    }
    return memoryDeviceId;
  };

  const storeLogin = async token => {
    const { pacmToken, body } = await sdk.getPacmToken(token);
    if (!upstreamOk(body) || !pacmToken) {
      return fail("auth-required", text(body?.info, 200) || "咪咕登录校验失败，请重试");
    }
    const data = body.data || {};
    const userId = text(String(data.userId ?? ""), 64);
    const msisdnMasked = maskMsisdn(data.msisdn);
    sessions?.set({
      pacmtoken: pacmToken,
      userId,
      msisdnMasked,
      miguDeviceId: ensureDeviceId(),
      updatedAt: Date.now(),
    });
    return ok({ loggedIn: true, userId, msisdnMasked });
  };

  const loginFromAuthn = async authnResult => {
    if (!authnResult || typeof authnResult !== "object" || authnResult.error) {
      return fail("auth-required", text(authnResult?.error, 200) || "咪咕登录失败，请重试");
    }
    if (Number(authnResult.status) !== 2000 || !authnResult.result?.token) {
      const risk = authnResult.result?.risk_msg || authnResult.message;
      return fail("auth-required", text(risk, 200) || "咪咕登录失败，请检查后重试", { status: authnResult.status ?? null });
    }
    return storeLogin(authnResult.result.token);
  };

  // SDK functions for operations whose vendored modules are still pending
  // (see apply-folia-migu-workers.mjs) resolve to a structured unsupported
  // answer instead of throwing, so the rest of the provider keeps working.
  const sdkFn = name => (typeof sdk[name] === "function" ? sdk[name] : null);
  const pendingModule = () => fail("unsupported", "咪咕该功能尚未接通");

  const catalogOp = async (name, ...args) => {
    const fn = sdkFn(name);
    if (!fn) return pendingModule();
    return unwrapCatalog(await fn(...args));
  };

  // Rotation write-back guard (B7): a rotated token is stored only when the
  // session still holds the exact token the operation started with. A logout
  // or re-login that landed while the upstream call was in flight therefore
  // wins, and the in-flight answer can never resurrect a cleared session.
  const writeBackRotation = (startToken, newPacmToken) => {
    const latest = session();
    if (!latest?.pacmtoken || latest.pacmtoken !== startToken) return;
    const rotated = applyRotation(latest, newPacmToken);
    if (rotated !== latest) sessions?.set(rotated);
  };

  // ckfetch user operations: pacmtoken first, { data, newPacmToken } back.
  // Rotation is written back only when upstream issued a new token. Write
  // operations share the read unwrapping: upstream code "000000" is success,
  // anything else becomes a structured error carrying the upstream code.
  const userOp = async (name, ...args) => {
    const current = session();
    if (!current?.pacmtoken) return fail("auth-required", "请先登录咪咕");
    const fn = sdkFn(name);
    if (!fn) return pendingModule();
    const startToken = current.pacmtoken;
    const result = await fn(startToken, ...args);
    writeBackRotation(startToken, result?.newPacmToken);
    return unwrapCatalog(result?.data);
  };

  const operations = {
    async search(params) {
      const keyword = text(params.text, 200);
      if (!keyword) return fail("invalid-response", "缺少搜索关键词");
      return unwrapCatalog(await sdk.searchSong(keyword, pageOf(params.page)));
    },
    async search_singer(params) {
      const keyword = text(params.text, 200);
      if (!keyword) return fail("invalid-response", "缺少搜索关键词");
      return unwrapCatalog(await sdk.searchSinger(keyword, pageOf(params.page)));
    },
    async search_album(params) {
      const keyword = text(params.text, 200);
      if (!keyword) return fail("invalid-response", "缺少搜索关键词");
      return unwrapCatalog(await sdk.searchAlbum(keyword, pageOf(params.page)));
    },
    async search_playlist(params) {
      const keyword = text(params.text, 200);
      if (!keyword) return fail("invalid-response", "缺少搜索关键词");
      return unwrapCatalog(await sdk.searchPlaylist(keyword, pageOf(params.page)));
    },
    async song_info(params) {
      const contentIds = idsOf(params.contentIds);
      const songIds = idsOf(params.songIds);
      if (contentIds) return unwrapCatalog(await sdk.getSongInfoByContentIds(contentIds));
      if (songIds) return unwrapCatalog(await sdk.getSongInfoBySongIds(songIds));
      return fail("invalid-response", "缺少歌曲标识");
    },
    async lyric(params) {
      const contentId = idOf(params.contentId);
      if (!contentId) return fail("invalid-response", "缺少歌曲标识");
      const type = params.type === "lrc,trc" ? "lrc,trc" : "lrc";
      const result = await sdk.getLyric(contentId, type);
      if (!result?.success) return fail("unavailable", text(result?.error, 200) || "歌词暂时不可用");
      return ok({ lrc: result.lrc || "", lrcUrl: result.lrcUrl || "", trc: result.trc || "", trcUrl: result.trcUrl || "" });
    },
    async mrc(params) {
      const contentId = idOf(params.contentId);
      if (!contentId) return fail("invalid-response", "缺少歌曲标识");
      const type = params.type === "standard" ? "standard" : "mg";
      const result = await sdk.getMrc(contentId, type);
      if (!result?.success) return fail("unavailable", text(result?.error, 200) || "逐字歌词暂时不可用");
      return ok({ mrc: result.mrc || "", mrcUrl: result.mrcUrl || "", type });
    },
    async can_listen(params) {
      const contentIds = idsOf(params.contentIds) || idOf(params.contentId);
      if (!contentIds) return fail("invalid-response", "缺少歌曲标识");
      return unwrapCatalog(await sdk.checkCanListen(contentIds));
    },
    async url(params) {
      const contentId = idOf(params.contentId);
      const copyrightId = idOf(params.copyrightId);
      if (!contentId || !copyrightId) return fail("invalid-response", "缺少歌曲标识");
      const requestedTone = MIGU_TONE_FLAGS.includes(params.toneFlag) ? params.toneFlag : "PQ";
      const ladderIndex = MIGU_TONE_LADDER.indexOf(requestedTone);
      const attempts = ladderIndex >= 0 ? MIGU_TONE_LADDER.slice(ladderIndex) : [requestedTone];
      const pacmtoken = session()?.pacmtoken || "";
      // The tone upstream actually served wins over the requested one: the
      // response may echo its own toneFlag, and a downgrade retry serves a
      // lower rung than asked (S2). The frontend derives quality from this.
      const served = (result, tone, source) => {
        const echoed = text(result.data?.toneFlag, 16).toUpperCase();
        return ok({
          url: String(result.data.url),
          toneFlag: MIGU_TONE_FLAGS.includes(echoed) ? echoed : tone,
          requestedToneFlag: requestedTone,
          source,
          data: result.data,
        });
      };
      const refusals = [];
      for (const tone of attempts) {
        let toneRefusal = null;
        try {
          const v2 = await sdk.getUrlV2(contentId, copyrightId, tone, pacmtoken);
          if (v2?.data?.url) return served(v2, tone, "v2");
          toneRefusal = cannotInfo(v2);
        } catch {
          toneRefusal = null; // technical failure: the h5 channel may still answer
        }
        try {
          const h5 = await sdk.getUrlH5V24({ contentId, copyrightId, toneFlag: tone });
          if (h5?.data?.url) return served(h5, tone, "h5");
          toneRefusal = pickRefusal(toneRefusal, cannotInfo(h5));
        } catch {
          // Keep the v2 refusal when the fallback also fails.
        }
        if (!toneRefusal) break; // both channels failed technically: downgrading cannot help
        refusals.push(toneRefusal);
        if (toneRefusal.cannotCode === MIGU_REGION_CANNOT_CODE) break; // region refusals never downgrade
        // Any other cannotCode is an entitlement refusal: retry one rung lower.
      }
      const refusal = refusals.find(info => info.cannotCode === MIGU_REGION_CANNOT_CODE) || refusals[0] || null;
      if (refusal) return urlRefusal(refusal);
      return fail("unavailable", "咪咕播放地址暂时不可用");
    },
    async login_send_code(params) {
      const phone = text(params.phone, 20);
      if (!MIGU_PHONE_PATTERN.test(phone)) return fail("invalid-response", "手机号格式不正确");
      // Rate limiting is enforced by the adapter against the global
      // MiguRateLimit DO before this operation is forwarded (B1); a send that
      // reaches here already holds a reservation.
      const result = await sdk.loginPhone.getMsgCode(phone);
      if (!result || typeof result !== "object" || result.error) {
        return fail("unavailable", text(result?.error, 200) || "验证码发送失败，请稍后再试");
      }
      if (Number(result.status) !== 2000) {
        return fail("unavailable", text(result.message, 200) || "验证码发送失败，请稍后再试", { status: result.status ?? null });
      }
      return ok({ sent: true });
    },
    async login_sms(params) {
      const phone = text(params.phone, 20);
      const code = text(params.code, 12);
      if (!MIGU_PHONE_PATTERN.test(phone)) return fail("invalid-response", "手机号格式不正确");
      if (!/^\d{4,8}$/.test(code)) return fail("invalid-response", "验证码格式不正确");
      return loginFromAuthn(await sdk.loginPhone.authn(phone, code));
    },
    async login_np(params) {
      const username = text(params.username, 128);
      const password = typeof params.password === "string" ? params.password : "";
      if (!username || !password) return fail("invalid-response", "缺少账号或密码");
      // The password is used for this one upstream call only: never stored, never logged.
      return loginFromAuthn(await sdk.loginNP.authn(username, password));
    },
    async login_status() {
      const current = session();
      if (!current?.pacmtoken) return ok({ loggedIn: false });
      let checked = null;
      try {
        checked = await sdk.checkToken(current.pacmtoken);
      } catch {
        checked = null; // a thrown check is transient, never a logout (B4)
      }
      const code = checked && typeof checked === "object" ? String(checked.code ?? "") : "";
      if (MIGU_TOKEN_INVALID_CODES.includes(code)) {
        sessions?.clear();
        return ok({ loggedIn: false });
      }
      if (!upstreamOk(checked)) {
        // System-busy and malformed answers keep the session: serve the
        // cached identity and let the next check decide, instead of logging
        // a just-signed-in user out on a transient upstream hiccup.
        return ok({
          loggedIn: true,
          userId: current.userId || "",
          msisdnMasked: current.msisdnMasked || "",
          nickname: "",
          avatar: "",
          stale: true,
        });
      }
      let header = null;
      if (current.userId) {
        try {
          const result = await sdk.getUserHeader(current.userId);
          if (upstreamOk(result)) header = result.data?.userInfoItem || result.data || null;
        } catch {
          header = null;
        }
      }
      return ok({
        loggedIn: true,
        userId: current.userId || "",
        msisdnMasked: current.msisdnMasked || "",
        nickname: text(header?.nickName, 64),
        avatar: text(header?.bigIcon || header?.middleIcon || header?.smallIcon, 512),
      });
    },
    async logout() {
      const current = session();
      if (current?.pacmtoken) {
        try {
          await sdk.logout(current.pacmtoken);
        } catch {
          // Local logout proceeds even when upstream is unreachable.
        }
      }
      sessions?.clear();
      return ok({ loggedIn: false });
    },
    async user_header(params) {
      const userId = idOf(params.userId) || session()?.userId || "";
      if (!userId) return fail("invalid-response", "缺少用户标识");
      return unwrapCatalog(await sdk.getUserHeader(userId));
    },
    async user_my_list(params) {
      const queryType = Number(params.queryType) === 1 ? 1 : 0;
      return userOp("getUserMyList", queryType, pageOf(params.page), sizeOf(params.size));
    },
    async playlist_info(params) {
      const playlistId = idOf(params.playlistId);
      if (!playlistId) return fail("invalid-response", "缺少歌单标识");
      return catalogOp("getPlaylistInfo", playlistId);
    },
    async playlist_song(params) {
      const playlistId = idOf(params.playlistId);
      if (!playlistId) return fail("invalid-response", "缺少歌单标识");
      return catalogOp("getPlaylistSong", playlistId, pageOf(params.page), sizeOf(params.size));
    },
    async album_info(params) {
      const albumId = idOf(params.albumId);
      if (!albumId) return fail("invalid-response", "缺少专辑标识");
      return catalogOp("getAlbumInfo", albumId);
    },
    async album_song(params) {
      const albumId = idOf(params.albumId);
      if (!albumId) return fail("invalid-response", "缺少专辑标识");
      return catalogOp("getAlbumSong", albumId, pageOf(params.page));
    },
    async singer_index(params) {
      const singerId = idOf(params.singerId);
      if (!singerId) return fail("invalid-response", "缺少歌手标识");
      return catalogOp("getSingerIndex", singerId);
    },
    async singer_song(params) {
      const singerId = idOf(params.singerId);
      if (!singerId) return fail("invalid-response", "缺少歌手标识");
      return catalogOp("getSingerSong", singerId, pageOf(params.page));
    },
    async singer_album(params) {
      const singerId = idOf(params.singerId);
      if (!singerId) return fail("invalid-response", "缺少歌手标识");
      return catalogOp("getSingerAlbum", singerId, pageOf(params.page));
    },
    async singer_similar(params) {
      const singerId = idOf(params.singerId);
      if (!singerId) return fail("invalid-response", "缺少歌手标识");
      return catalogOp("getSingerSimilar", singerId);
    },
    async recommend_song(params) {
      const scene = MIGU_SCENES.includes(params.scene) ? params.scene : "TODAY_RECOMMEND";
      const size = Math.min(sizeOf(params.size, 10), 50);
      return catalogOp("getSceneRecommend", scene, size);
    },
    async recommend_playlist() {
      return catalogOp("getRecommendPlaylist");
    },
    async rank_index() {
      return catalogOp("getRankIndex");
    },
    async rank_info(params) {
      const rankId = idOf(params.rankId);
      if (!rankId) return fail("invalid-response", "缺少榜单标识");
      return catalogOp("getRankInfo", rankId, pageOf(params.page));
    },
    async radio_song(params) {
      const radioId = idOf(params.radioId);
      if (!radioId) return fail("invalid-response", "缺少电台标识");
      return catalogOp("getRadioSong", radioId, pageOf(params.page));
    },
    async user_my_list_add(params) {
      const title = titleOf(params.title);
      if (!title) return fail("invalid-response", "缺少歌单名称");
      return userOp("addUserMyList", title);
    },
    async user_my_list_edit(params) {
      const title = titleOf(params.title);
      const playlistId = idOf(params.playlistId);
      if (!title || !playlistId) return fail("invalid-response", "缺少歌单名称或标识");
      return userOp("editUserMyList", title, playlistId);
    },
    async user_my_list_remove(params) {
      const playlistId = idOf(params.playlistId);
      if (!playlistId) return fail("invalid-response", "缺少歌单标识");
      return userOp("removeUserMyList", playlistId);
    },
    async user_my_list_song_add(params) {
      const playlistId = idOf(params.playlistId);
      const contentIds = idsOf(params.contentIds);
      if (!playlistId || !contentIds) return fail("invalid-response", "缺少歌单或歌曲标识");
      return userOp("addSongToMyList", playlistId, contentIds);
    },
    async user_my_list_song_remove(params) {
      const playlistId = idOf(params.playlistId);
      const contentId = idOf(params.contentId);
      if (!playlistId || !contentId) return fail("invalid-response", "缺少歌单或歌曲标识");
      return userOp("removeSongFromMyList", playlistId, contentId);
    },
    async user_like_list(params) {
      const playlistId = idOf(params.playlistId);
      if (!playlistId) return fail("invalid-response", "缺少歌单标识");
      // Spike signature: getUserLikeList(playlistId, page, size, pacmtoken).
      // The token rides last here, unlike the other ckfetch modules, so this
      // one does not go through userOp's token-first call.
      const current = session();
      if (!current?.pacmtoken) return fail("auth-required", "请先登录咪咕");
      const fn = sdkFn("getUserLikeList");
      if (!fn) return pendingModule();
      const startToken = current.pacmtoken;
      const result = await fn(playlistId, pageOf(params.page), sizeOf(params.size), startToken);
      writeBackRotation(startToken, result?.newPacmToken);
      return unwrapCatalog(result?.data);
    },
    async user_like_add(params) {
      const contentIds = idsOf(params.contentIds) || idOf(params.contentId);
      if (!contentIds) return fail("invalid-response", "缺少歌曲标识");
      return userOp("likeSong", contentIds);
    },
    async user_like_remove(params) {
      const contentId = idOf(params.contentId);
      if (!contentId) return fail("invalid-response", "缺少歌曲标识");
      return userOp("dislikeSong", contentId);
    },
    async user_collect_list(params) {
      return userOp("getUserCollectList", pageOf(params.page), sizeOf(params.size));
    },
    async user_collect_add(params) {
      const type = MIGU_COLLECT_TYPES.includes(params.type) ? params.type : "";
      const contentId = idOf(params.contentId);
      const title = titleOf(params.title);
      if (!type || !contentId) return fail("invalid-response", "缺少收藏类型或标识");
      if (!title) return fail("invalid-response", "缺少收藏名称");
      return userOp("addUserCollect", type, contentId, title);
    },
    async user_collect_remove(params) {
      const type = MIGU_COLLECT_TYPES.includes(params.type) ? params.type : "";
      const contentId = idOf(params.contentId);
      if (!type || !contentId) return fail("invalid-response", "缺少收藏类型或标识");
      return userOp("removeUserCollect", type, contentId);
    },
    async user_home_page() {
      return userOp("getUserHomePage");
    },
  };

  return {
    async request(operation, params = {}, context = {}) {
      const handler = typeof operation === "string" && Object.hasOwn(operations, operation)
        ? operations[operation]
        : null;
      if (!handler) return fail("unsupported", "Unsupported operation");
      const run = () => handler(params && typeof params === "object" ? params : {});
      if (typeof sdk.withContext === "function") {
        return sdk.withContext({ clientIp: context.clientIp || "", deviceId: ensureDeviceId() }, run);
      }
      return run();
    },
  };
}
