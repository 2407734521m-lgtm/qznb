// qianzhi-radio Worker — Mineradio 网页版 (radio.qianzhi.pw)
//
// 形态: 静态托管 public/ (Mineradio v2.2.0 渲染层, GPL-3.0, 见 ../LICENSE / ../NOTICE.md)
//       + /api/* 翻译层: 把 Mineradio 归一化形状翻译到现网 Workers 网易云 API
//         (https://music.qianzhi.pw/api/netease, XEAPI 4.41.1, 浏览器持有 Cookie 模式)。
// 登录 Cookie 默认只存访客浏览器 (本站域名 mr_session, HttpOnly), 服务端不落盘。
// 只有用户首次扫码登录后点确认绑定, 才把网易云凭证 AES-GCM 加密后存 Supabase
// public.netease_account_links、绑到本站账号 (见 /api/dl/netease/*); 换设备时
// 用该行解密恢复, 只给本次设备重新种 mr_session, 前端永不见明文/密文。
// 一期只接网易云; QQ/酷狗/汽水/Spotify 返回未开放形状 (入口已在渲染层隐藏)。

const XEAPI_BASE = 'https://music.qianzhi.pw/api/netease';
const SESSION_COOKIE = 'mr_session';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const APP_VERSION = '2.2.0';

// 本站账号（Supabase Auth）校验用：publishable key 是公开 key，不存任何密钥。
// 仅供下载页 /api/dl/* 门禁；Mineradio 主站 /api/* 不走这里。
const SUPABASE_URL = 'https://ldypnxxxgscibopgiaso.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_BRt1PSH8umGRsfKE-0BDiw_H5IUUWKr';

// ---------------------------------------------------------------- utilities

function json(data, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  for (const [name, value] of Object.entries(extraHeaders || {})) {
    if (Array.isArray(value)) value.forEach(item => headers.append(name, item));
    else headers.set(name, value);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

async function readRequestBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return {};
  const text = await request.text().catch(() => '');
  if (!text) return {};
  try { return JSON.parse(text); } catch (_) {}
  try {
    const out = {};
    new URLSearchParams(text).forEach((v, k) => { out[k] = v; });
    return out;
  } catch (_) { return {}; }
}

function hashString(value) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = String(value || '');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
}

// ---------------------------------------------------------------- XEAPI client

async function xeapi(route, params = {}, cookieStr = '', timeoutMs = 9000) {
  const url = new URL(XEAPI_BASE + route);
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  if (cookieStr) url.searchParams.set('cookie', cookieStr);
  url.searchParams.set('timestamp', String(Date.now()));
  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'user-agent': UA, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  let body = null;
  const text = await res.text();
  try { body = JSON.parse(text); } catch (_) { body = null; }
  let setCookies = [];
  try { setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : []; } catch (_) {}
  return { status: res.status, body, setCookies };
}

// ---------------------------------------------------------------- session cookie (browser-held)

const SESSION_PARTS_COOKIE = SESSION_COOKIE + '_parts';
const SESSION_PART_COOKIE_PREFIX = SESSION_COOKIE + '_';
const SESSION_PART_SIZE = 2800;
const SESSION_MAX_PARTS = 8;

function readSession(request) {
  const jar = {};
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    jar[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  // Backward compatibility for sessions issued before chunked cookies were enabled.
  if (jar[SESSION_COOKIE]) {
    try { return decodeURIComponent(jar[SESSION_COOKIE]); } catch (_) { return jar[SESSION_COOKIE]; }
  }
  const count = Number(jar[SESSION_PARTS_COOKIE] || 0);
  if (!Number.isInteger(count) || count < 1 || count > SESSION_MAX_PARTS) return '';
  let encoded = '';
  for (let i = 0; i < count; i++) {
    const chunk = jar[SESSION_PART_COOKIE_PREFIX + i];
    if (typeof chunk !== 'string') return '';
    encoded += chunk;
  }
  try { return decodeURIComponent(encoded); } catch (_) { return ''; }
}

function sessionSetCookie(cookieStr) {
  const encoded = encodeURIComponent(String(cookieStr || ''));
  const chunks = encoded.match(new RegExp('[\\s\\S]{1,' + SESSION_PART_SIZE + '}', 'g')) || [''];
  if (chunks.length > SESSION_MAX_PARTS) {
    throw new Error('NETEASE_SESSION_TOO_LARGE');
  }
  const attributes = 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000';
  return [
    // Remove the previous single-cookie session so readSession never prefers stale legacy data.
    `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    `${SESSION_PARTS_COOKIE}=${chunks.length}; ${attributes}`,
    ...chunks.map((chunk, index) => `${SESSION_PART_COOKIE_PREFIX}${index}=${chunk}; ${attributes}`),
  ];
}

function sessionClearCookie() {
  const attributes = 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
  return [
    `${SESSION_COOKIE}=; ${attributes}`,
    `${SESSION_PARTS_COOKIE}=; ${attributes}`,
    ...Array.from({ length: SESSION_MAX_PARTS }, (_, index) => `${SESSION_PART_COOKIE_PREFIX}${index}=; ${attributes}`),
  ];
}

function parseCookieString(cookieText) {
  const out = {};
  String(cookieText || '').split(';').forEach(part => {
    const raw = String(part || '').trim();
    if (!raw) return;
    const idx = raw.indexOf('=');
    if (idx <= 0) return;
    out[raw.slice(0, idx).trim()] = raw.slice(idx + 1).trim();
  });
  return out;
}

// Set-Cookie 响应头里跟在第一对后面的属性名：不是 cookie，归一化时丢掉。
const SET_COOKIE_ATTRS = new Set(['expires', 'max-age', 'domain', 'path', 'secure', 'httponly', 'samesite']);

function normalizeCookieHeader(raw) {
  if (!raw) return '';
  const list = Array.isArray(raw) ? raw : [raw];
  const merged = {};
  for (const item of list) {
    // 先把逗号拼起来的多条 Set-Cookie 拆开（Expires=... 里的逗号后面不跟
    // name=，不会被误拆），再按 ';' 拆出每一对；只丢已知的 Set-Cookie
    // 属性，保留全部真正的 cookie 对。
    // 扫码登录上游 body.cookie 是 "MUSIC_U=..; __csrf=..; MUSIC_A=.." 整串，
    // 以前这里每段只取第一个键值对，__csrf 等全被丢掉，存进 mr_session 的
    // 只有 MUSIC_U；网易云 weapi 校验的 csrf_token 为空，/login/status
    // 随即认不出这次登录，页面刚扫完码就弹回“未登录”。
    String(item || '').split(/,(?=\s*[^;,=]+?=)/).forEach(line => {
      String(line || '').split(';').forEach(piece => {
        const seg = String(piece || '').trim();
        if (!seg) return;
        const idx = seg.indexOf('=');
        if (idx <= 0) return; // HttpOnly / Secure 这类无值标记
        const name = seg.slice(0, idx).trim();
        if (SET_COOKIE_ATTRS.has(name.toLowerCase())) return;
        merged[name] = seg.slice(idx + 1).trim();
      });
    });
  }
  return Object.entries(merged).map(([k, v]) => `${k}=${v}`).join('; ');
}

// 从 XEAPI 响应 (body.cookie 字段 + Set-Cookie 头) 提取网易云 cookie 串
function extractUpstreamCookie(xeRes) {
  const candidates = [];
  if (xeRes && xeRes.body) {
    if (xeRes.body.cookie) candidates.push(xeRes.body.cookie);
    if (xeRes.body.data && xeRes.body.data.cookie) candidates.push(xeRes.body.data.cookie);
  }
  if (xeRes && Array.isArray(xeRes.setCookies)) candidates.push(...xeRes.setCookies);
  for (const candidate of candidates) {
    const normalized = normalizeCookieHeader(candidate);
    if (normalized && parseCookieString(normalized).MUSIC_U) return normalized;
  }
  for (const candidate of candidates) {
    const normalized = normalizeCookieHeader(candidate);
    if (normalized) return normalized;
  }
  return '';
}

// ---------------------------------------------------------------- mapping (ported from Mineradio server.js)

function mapArtists(raw) {
  return (raw || [])
    .map(a => ({ id: a && a.id, name: (a && a.name) || '' }))
    .filter(a => a.name);
}

function mapSongRecord(s) {
  s = s || {};
  const artists = mapArtists(s.ar || s.artists);
  const album = s.al || s.album || {};
  return {
    provider: 'netease',
    source: 'netease',
    type: 'song',
    id: s.id,
    name: s.name,
    artist: artists.map(a => a.name).join(' / '),
    artists,
    artistId: artists[0] && artists[0].id,
    album: album.name || '',
    albumId: album.id || '',
    cover: album.picUrl || album.coverUrl || '',
    duration: s.dt || s.duration || 0,
    popularity: Number(s.pop || s.popularity || s.score || s.hotScore || 0) || 0,
    searchRank: s.rank === null || s.rank === undefined || s.rank === '' ? null : Number(s.rank),
    fee: s.fee,
  };
}

function mapDiscoverPlaylist(pl, tag) {
  pl = pl || {};
  const creator = pl.creator || pl.user || {};
  const id = pl.id || pl.resourceId || pl.creativeId;
  return {
    provider: 'netease',
    source: 'netease',
    type: 'playlist',
    id,
    name: pl.name || pl.title || '',
    cover: pl.picUrl || pl.coverImgUrl || pl.coverUrl || (pl.uiElement && pl.uiElement.image && pl.uiElement.image.imageUrl) || '',
    trackCount: pl.trackCount || pl.songCount || pl.programCount || 0,
    playCount: pl.playCount || pl.playcount || 0,
    creator: creator.nickname || creator.name || '',
    tag: tag || pl.alg || '',
  };
}

function mapNeteasePlaylistMeta(pl, fallbackId) {
  pl = pl || {};
  return {
    id: pl.id || fallbackId,
    name: pl.name || '',
    cover: pl.coverImgUrl || pl.cover || '',
    trackCount: pl.trackCount || pl.track_count || 0,
    playCount: pl.playCount || pl.play_count || 0,
    creator: (pl.creator && pl.creator.nickname) || pl.creatorNickname || '',
    subscribed: !!pl.subscribed,
    specialType: pl.specialType || 0,
  };
}

function mapPodcastRadio(r) {
  r = r || {};
  const dj = r.dj || r.djSimple || r.djUser || r.creator || {};
  const id = r.id || r.rid || r.radioId;
  return {
    id,
    rid: id,
    name: r.name || r.radioName || '',
    cover: r.picUrl || r.picURL || r.coverUrl || r.coverImgUrl || r.avatarUrl || '',
    desc: r.desc || r.description || r.rcmdText || '',
    djName: dj.nickname || r.djName || r.nickname || '',
    category: r.category || r.categoryName || '',
    programCount: r.programCount || r.programNum || r.programCnt || 0,
    subCount: r.subCount || r.subedCount || r.subscriberCount || 0,
  };
}

function podcastCollectionMeta(key, items) {
  const meta = {
    collect: { key: 'collect', title: '收藏播客', sub: '你收藏的播客', itemType: 'radio' },
    created: { key: 'created', title: '创建播客', sub: '你创建的播客', itemType: 'radio' },
    liked: { key: 'liked', title: '喜欢的声音', sub: '收藏或最近喜欢的声音', itemType: 'voice' },
  }[key] || { key, title: key, sub: '', itemType: 'radio' };
  const first = (items || [])[0] || {};
  return { ...meta, count: (items || []).length, cover: first.cover || first.picUrl || first.coverUrl || '' };
}

// ---------------------------------------------------------------- VIP / login info (ported, minus vip_info_v2 enrichment: not in XEAPI allowlist)

function firstPositiveNumberFrom(objects, keys) {
  for (const obj of objects) {
    if (!obj || typeof obj !== 'object') continue;
    for (const key of keys) {
      const value = Number(obj[key]);
      if (Number.isFinite(value) && value > 0) return value;
    }
  }
  return 0;
}

function collectStringValues(value, out, depth) {
  if (depth > 4 || value == null) return out;
  if (typeof value === 'string') { if (value) out.push(value); return out; }
  if (Array.isArray(value)) { value.forEach(item => collectStringValues(item, out, depth + 1)); return out; }
  if (typeof value === 'object') Object.keys(value).forEach(key => collectStringValues(value[key], out, depth + 1));
  return out;
}

function collectVipStringValues(value, out, depth) {
  if (depth > 4 || value == null) return out;
  if (Array.isArray(value)) { value.forEach(item => collectVipStringValues(item, out, depth + 1)); return out; }
  if (typeof value !== 'object') return out;
  Object.keys(value).forEach(key => {
    const child = value[key];
    if (/vip|svip|member|associator|privilege|right|level|package|label|title|type/i.test(key)) {
      collectStringValues(child, out, depth + 1);
    } else if (child && typeof child === 'object') {
      collectVipStringValues(child, out, depth + 1);
    }
  });
  return out;
}

function activeNeteaseVipPackage(pkg) {
  if (!pkg || typeof pkg !== 'object') return false;
  const expire = Number(pkg.expireTime || pkg.expire_time || pkg.expire || pkg.endTime || 0) || 0;
  if (expire && expire < Date.now()) return false;
  return firstPositiveNumberFrom([pkg], ['vipLevel', 'vip_level', 'level', 'vipType', 'vip_type', 'vipCode', 'vip_code', 'status']) > 0;
}

function normalizeNeteaseVip(profile, account, extra) {
  profile = profile || {}; account = account || {}; extra = extra || {};
  const vipInfo = profile.vipInfo || profile.vipinfo || account.vipInfo || account.vipinfo || extra.vipInfo || extra.vipinfo || {};
  const vipExtra = extra.vipExtra || extra.vip_info || extra.vipInfoV2 || {};
  const vipData = vipExtra.data || vipExtra;
  const objects = [account, profile, vipInfo, extra, vipData];
  const vipType = firstPositiveNumberFrom(objects, [
    'vipType', 'vip_type', 'viptype', 'musicVipType', 'music_vip_type',
    'musicVipLevel', 'music_vip_level', 'redVipLevel', 'red_vip_level',
    'blackVipLevel', 'black_vip_level', 'luxuryVipLevel', 'luxury_vip_level',
  ]);
  const text = collectVipStringValues({ account, profile, vipInfo, extra, vipData }, [], 0).join(' ').toLowerCase();
  const redplus = vipData.redplus || vipData.redPlus || vipInfo.redplus || vipInfo.redPlus || extra.redplus || extra.redPlus;
  const associator = vipData.associator || vipInfo.associator || extra.associator;
  const musicPackage = vipData.musicPackage || vipData.music_package || vipInfo.musicPackage || vipInfo.music_package || extra.musicPackage || extra.music_package;
  const svipType = firstPositiveNumberFrom(objects, ['svipType', 'svip_type', 'superVipLevel', 'super_vip_level', 'superVipType', 'super_vip_type']);
  const svipFlag = objects.some(obj => obj && (
    obj.isSvip === true || obj.is_svip === true || obj.svip === true ||
    Number(obj.isSvip || obj.is_svip || obj.svip || obj.svipType || obj.svip_type || obj.superVipLevel || obj.super_vip_level || 0) > 0
  )) || /svip|supervip|super_vip|黑胶svip|超级会员/.test(text);
  const vipFlag = objects.some(obj => obj && (
    obj.isVip === true || obj.is_vip === true || obj.vip === true ||
    Number(obj.isVip || obj.is_vip || obj.vip || obj.vipFlag || obj.vipflag || 0) > 0
  )) || /vip|黑胶|会员/.test(text);
  const svipResolved = svipFlag || svipType > 0 || activeNeteaseVipPackage(redplus);
  const vipResolved = vipFlag || activeNeteaseVipPackage(associator) || activeNeteaseVipPackage(musicPackage);
  const isSvip = svipResolved;
  const isVip = isSvip || vipResolved || vipType > 0;
  const vipLevel = isSvip ? 'svip' : (isVip ? 'vip' : 'none');
  return { vipType, vipLevel, isVip, isSvip, vipLabel: vipLevel === 'svip' ? 'SVIP' : (vipLevel === 'vip' ? 'VIP' : '无VIP') };
}

function normalizeLoginInfo(profile, account, extra) {
  profile = profile || {}; account = account || {};
  const userId = profile.userId || profile.user_id || profile.id || account.userId || account.id || '';
  if (!(userId || userId === 0)) return { loggedIn: false };
  const vip = normalizeNeteaseVip(profile, account, extra);
  return {
    loggedIn: true,
    userId,
    nickname: profile.nickname || profile.userName || '网易云用户',
    avatar: profile.avatarUrl || profile.avatar || '',
    ...vip,
  };
}

function notLoggedInfo(extra = {}) {
  return { loggedIn: false, vipType: 0, vipLevel: 'none', isVip: false, isSvip: false, vipLabel: '无VIP', ...extra };
}

function isAuthInvalidPayload(payload) {
  const body = (payload && (payload.body || payload)) || {};
  const code = Number(body.code || 0);
  if (code === 301 || code === 401) return true;
  const msg = String(body.message || body.msg || '');
  return /未登录|需要登录|请先登录/.test(msg) && code >= 300;
}

const loginInfoCache = new Map(); // hash(cookie) -> {at, info}; isolate-local, 25s TTL (upstream: 30s)

async function getLoginInfo(cookieStr, { fresh = false } = {}) {
  if (!cookieStr) return notLoggedInfo();
  const key = hashString(cookieStr);
  const cached = loginInfoCache.get(key);
  if (!fresh && cached && Date.now() - cached.at < 25000) return cached.info;
  let info = null;
  try {
    const st = await xeapi('/login/status', {}, cookieStr, 6000);
    const body = st.body || {};
    const data = body.data || body;
    const parsed = normalizeLoginInfo(data.profile || body.profile, data.account || body.account, data);
    if (parsed.loggedIn) info = parsed;
  } catch (_) {}
  if (!info) {
    try {
      const acc = await xeapi('/user/account', {}, cookieStr, 6000);
      const body = acc.body || {};
      const parsed = normalizeLoginInfo(body.profile, body.account, body);
      if (parsed.loggedIn) info = parsed;
      else if (isAuthInvalidPayload(acc.body)) info = notLoggedInfo({ hasCookie: true, authInvalid: true });
    } catch (_) {}
  }
  if (!info) info = notLoggedInfo({ hasCookie: true });
  // 只缓存“已登录”的结果：未登录可能是上游一时没认出刚扫码拿到的凭证，
  // 缓存 25 秒会让紧接着的 /login/status 也跟着报未登录，页面直接把
  // 人弹回扫码。未登录每次都重新向上游核实一次。
  if (info.loggedIn) loginInfoCache.set(key, { at: Date.now(), info });
  return info;
}

async function requireLogin(request) {
  const cookieStr = readSession(request);
  const info = await getLoginInfo(cookieStr);
  if (!info.loggedIn || !info.userId) return null;
  return { info, cookieStr };
}

// ---------------------------------------------------------------- site auth (music download gate)
//
// 下载页专用：验本站 Supabase 登录凭证（Authorization: Bearer <access_token>）。
// 只认 /auth/v1/user 返回 200 且带 id 的 token；不验签名以外的任何本站权限，
// 注册即入班的本站账号都算通过。失败返回 null，由调用方回 401。
async function requireSiteAuth(request) {
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  try {
    const res = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) return null;
    const user = await res.json();
    if (!user || !user.id) return null;
    return { id: user.id, accessToken: token };
  } catch (_) {
    return null;
  }
}

// 下载页本站登录同源代理：/api/dl/site-login（登录）与 /api/dl/site-refresh（续期）。
// 手机网络直连 supabase.co 发不出去会报 Failed to fetch，与主站 /api 同源代理的道理一样。
// 只转发给 Supabase Auth，不做任何凭证落盘；上游状态码与 JSON 原样返回，
// 页面侧的错误文案映射（siteLoginError）与 session 结构（d.session || d）都不用改。
async function proxySiteAuth(pn, request) {
  let body = {};
  try { body = await request.json(); } catch (_) { body = {}; }
  let upstreamUrl, upstreamBody;
  let extraHeaders = {};
  if (pn === '/api/dl/site-refresh') {
    if (!body.refresh_token) return json({ error: 'invalid_request', error_description: '缺少 refresh_token。' }, 400);
    upstreamUrl = SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token';
    upstreamBody = { refresh_token: body.refresh_token };
  } else {
    const ident = String(body.ident || '').trim();
    const password = String(body.password || '');
    if (!ident || !password) return json({ error: 'invalid_request', error_description: '请输入账号与密码。' }, 400);
    if (ident.indexOf('@') !== -1) {
      upstreamUrl = SUPABASE_URL + '/auth/v1/token?grant_type=password';
      upstreamBody = { email: ident, password };
    } else {
      upstreamUrl = SUPABASE_URL + '/functions/v1/username-login';
      upstreamBody = { username: ident, password };
      extraHeaders = { Authorization: 'Bearer ' + SUPABASE_PUBLISHABLE_KEY };
    }
  }
  try {
    const res = await fetch(upstreamUrl, {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify(upstreamBody),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch (_) { data = { error: 'bad_upstream_response', message: String(text || '').slice(0, 200) }; }
    return json(data, res.status);
  } catch (err) {
    return json({ error: 'UPSTREAM_UNREACHABLE', error_description: '网络连不上，请检查网络后重试。' }, 502);
  }
}

// ---------------------------------------------------------------- App 浏览器授权（/api/dl/authorize*）
//
// OAuth2 授权码 + PKCE S256（路线 B）：浏览器（已登录本站）换一次性授权码，
// App 凭码 + code_verifier 换本站会话。不走 Supabase Admin API。
// 码明文只在 Worker 内存里出现一次：库里只存 SHA-256 hex；refresh_token 明文
// 只在 Worker 内存与 HTTPS POST body 里出现，库里只存 AES-GCM 密文
// （密钥复用 NETEASE_SYNC_KEY，AAD = 'app-auth-refresh:' + user_id）。
// 全程不记 token、不记 code 明文进日志；密文换完即在库里置 NULL，内存变量用完即弃。

const APP_AUTH_CLIENT_ID = 'musicdl';
const APP_AUTH_REDIRECT_URI = 'pw.qianzhi.musicdl://auth/callback';
const APP_AUTH_CODE_TTL_SECONDS = 600;
const APP_AUTH_REFRESH_AAD_PREFIX = 'app-auth-refresh:';
const APP_AUTH_BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

function appAuthInvalid(message, status = 400) {
  return json({ error: message }, status);
}

// POST /api/dl/authorize：要求本站 Bearer + JSON body
// {client_id, redirect_uri, code_challenge, code_challenge_method, state, scope, refresh_token}。
// 回 {code, expires_in: 600, token_type: 'authorization_code'}；code 是 43 位 base64url。
async function handleAppAuthorize(request, env) {
  if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), request);
  if (request.method !== 'POST') return withCors(json({ error: 'METHOD_NOT_ALLOWED' }, 405), request);
  const body = await readRequestBody(request);
  const redirectUri = String(body.redirect_uri || '');
  const clientId = String(body.client_id || '');
  const codeChallenge = String(body.code_challenge || '');
  const challengeMethod = String(body.code_challenge_method || '');
  const state = typeof body.state === 'string' ? body.state : '';
  const scope = typeof body.scope === 'string' ? body.scope : '';
  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token : '';
  if (redirectUri !== APP_AUTH_REDIRECT_URI) {
    return withCors(appAuthInvalid('invalid_redirect_uri'), request);
  }
  if (clientId !== APP_AUTH_CLIENT_ID
    || challengeMethod !== 'S256'
    || codeChallenge.length !== 43 || !APP_AUTH_BASE64URL_RE.test(codeChallenge)
    || !state || state.length > 128
    || (scope && scope.length > 64)
    || !refreshToken || refreshToken.length > 8192) {
    return withCors(appAuthInvalid('invalid_request'), request);
  }
  const site = await requireSiteAuth(request);
  if (!site) return withCors(json({ error: 'SITE_LOGIN_REQUIRED', siteLoggedIn: false }, 401), request);
  const headers = serviceHeaders(env);
  if (!headers) return withCors(appAuthInvalid('server_misconfigured', 503), request);
  const enc = await encryptWithAad(refreshToken, APP_AUTH_REFRESH_AAD_PREFIX + site.id, env);
  if (!enc) return withCors(appAuthInvalid('server_misconfigured', 503), request);
  const code = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const codeHash = await sha256Hex(code);
  if (!codeHash) return withCors(appAuthInvalid('server_misconfigured', 503), request);
  const expiresAt = new Date(Date.now() + APP_AUTH_CODE_TTL_SECONDS * 1000).toISOString();
  let res;
  try {
    res = await fetch(SUPABASE_URL + '/rest/v1/rpc/app_auth_issue', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_user_id: site.id,
        p_code_hash: codeHash,
        p_code_challenge: codeChallenge,
        p_redirect_uri: redirectUri,
        p_client_id: clientId,
        p_state: state,
        p_scope: scope || 'musicdl:read',
        p_enc_refresh_token: enc.ciphertext,
        p_enc_refresh_iv: enc.iv,
        p_expires_at: expiresAt,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (_) {
    return withCors(json({ error: 'UPSTREAM_UNREACHABLE' }, 502), request);
  }
  if (!res.ok) return withCors(json({ error: 'UPSTREAM_UNREACHABLE' }, 502), request);
  return withCors(json({ code, expires_in: APP_AUTH_CODE_TTL_SECONDS, token_type: 'authorization_code' }), request);
}

// POST /api/dl/authorize/exchange：不要求 Bearer（code+verifier 本身就是凭证）。
// Body {code, code_verifier, redirect_uri, client_id}。
// challenge 校验在 app_auth_exchange() 里用 pgcrypto 做；函数返回空行集时统一回
// invalid_grant（不区分码不存在/已用/过期/challenge 不对，防枚举）。
// verifier 格式错（非 43–128 位 base64url）才在 Worker 层回 invalid_verifier。
// 成功：解密 refresh_token 后立即调 Supabase 换新会话，原样转给 App；
// 密文已在函数里置 NULL，Worker 内存变量用完即弃。
async function handleAppAuthorizeExchange(request, env) {
  if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), request);
  if (request.method !== 'POST') return withCors(json({ error: 'METHOD_NOT_ALLOWED' }, 405), request);
  const body = await readRequestBody(request);
  const redirectUri = String(body.redirect_uri || '');
  const clientId = String(body.client_id || '');
  const code = String(body.code || '');
  const verifier = String(body.code_verifier || '');
  if (redirectUri !== APP_AUTH_REDIRECT_URI) {
    return withCors(appAuthInvalid('invalid_redirect_uri'), request);
  }
  if (clientId !== APP_AUTH_CLIENT_ID) {
    return withCors(appAuthInvalid('invalid_request'), request);
  }
  if (code.length !== 43 || !APP_AUTH_BASE64URL_RE.test(code)) {
    return withCors(appAuthInvalid('invalid_grant'), request);
  }
  if (verifier.length < 43 || verifier.length > 128 || !APP_AUTH_BASE64URL_RE.test(verifier)) {
    return withCors(appAuthInvalid('invalid_verifier'), request);
  }
  const headers = serviceHeaders(env);
  if (!headers) return withCors(appAuthInvalid('server_misconfigured', 503), request);
  const codeHash = await sha256Hex(code);
  if (!codeHash) return withCors(appAuthInvalid('server_misconfigured', 503), request);
  let rpcRes;
  try {
    rpcRes = await fetch(SUPABASE_URL + '/rest/v1/rpc/app_auth_exchange', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_code_hash: codeHash,
        p_code_verifier: verifier,
        p_redirect_uri: redirectUri,
        p_client_id: clientId,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (_) {
    return withCors(json({ error: 'UPSTREAM_UNREACHABLE' }, 502), request);
  }
  if (!rpcRes.ok) return withCors(json({ error: 'UPSTREAM_UNREACHABLE' }, 502), request);
  const rows = await rpcRes.json().catch(() => []);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || !row.user_id || !row.enc_refresh_token || !row.enc_refresh_iv) {
    return withCors(appAuthInvalid('invalid_grant'), request);
  }
  const refreshToken = await decryptWithAad(
    row.enc_refresh_token, row.enc_refresh_iv, APP_AUTH_REFRESH_AAD_PREFIX + row.user_id, env,
  );
  if (!refreshToken) return withCors(appAuthInvalid('invalid_grant'), request);
  let upstream;
  try {
    upstream = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (_) {
    return withCors(json({ error: 'UPSTREAM_UNREACHABLE' }, 502), request);
  }
  if (!upstream.ok) return withCors(appAuthInvalid('invalid_grant'), request);
  const data = await upstream.json().catch(() => null);
  if (!data || !data.access_token) return withCors(appAuthInvalid('invalid_grant'), request);
  return withCors(json({
    access_token: data.access_token,
    refresh_token: data.refresh_token || '',
    expires_in: data.expires_in || 3600,
    user: {
      id: (data.user && data.user.id) || row.user_id,
      email: (data.user && data.user.email) || '',
    },
  }), request);
}

// 下载日志同源代理：POST /api/dl/log-download。
// 手机网络直连 supabase.co 记日志发不出去，与本站登录同理。放在门禁之后，
// 复用门禁已验证的本站用户：site_user_id / site_username 一律取 token 里的值，不信任客户端
// （site_username 取 /auth/v1/user 返回的已验证邮箱，是账号的唯一标识）。
// 上游就是 log_music_download()（SECURITY DEFINER，9 参）；失败回 502，页面静默处理。
async function proxyLogDownload(site, request) {
  let body = {};
  try { body = await request.json(); } catch (_) { body = {}; }
  const rpcBody = {
    p_song_id: String(body.p_song_id || ''),
    p_song_name: String(body.p_song_name || ''),
    p_artist: String(body.p_artist || ''),
    p_status: String(body.p_status || ''),
    p_file_size: body.p_file_size == null ? null : Number(body.p_file_size),
    p_error: String(body.p_error || ''),
    p_device_label: String(body.p_device_label || ''),
    p_site_user_id: site.id,
  };
  try {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/log_music_download', {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + site.accessToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(rpcBody),
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch (_) { data = { ok: res.ok }; }
    return json(data, res.status);
  } catch (_) {
    return json({ error: 'UPSTREAM_UNREACHABLE' }, 502);
  }
}

// 软件点击统计同源代理：POST /api/dl/log-app-click。
// 与下载日志同一路：门禁之后复用已验证的本站用户，profile_id 由
// log_app_click() 在服务端取 auth.uid()，客户端不传人；失败回 502，页面静默处理。
async function proxyLogAppClick(site, request) {
  let body = {};
  try { body = await request.json(); } catch (_) { body = {}; }
  const rpcBody = {
    p_app: String(body.p_app || ''),
    p_event: String(body.p_event || ''),
    p_source: String(body.p_source || ''),
    p_app_version_name: String(body.p_app_version_name || ''),
    p_app_version_code: body.p_app_version_code == null ? null : Number(body.p_app_version_code),
    p_client_platform: String(body.p_client_platform || ''),
    p_device_label: String(body.p_device_label || ''),
    p_user_agent: String(body.p_user_agent || ''),
  };
  try {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/log_app_click', {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + site.accessToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(rpcBody),
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch (_) { data = { ok: res.ok }; }
    return json(data, res.status);
  } catch (_) {
    return json({ error: 'UPSTREAM_UNREACHABLE' }, 502);
  }
}

// ---------------------------------------------------------------- netease cross-device sync (/api/dl/netease/*)
//
// 网易云凭证跨设备同步：默认只存浏览器 mr_session；只有用户首次扫码后点确认
// 绑定，才把凭证 AES-GCM 加密后存 public.netease_account_links、绑本站账号。
// 密钥只放 Worker secret（NETEASE_SYNC_KEY / NETEASE_SYNC_KEY_PREVIOUS），
// 绝不进仓库、日志、错误信息或响应；前端永不见明文/密文。
// Supabase 读写只用 env.SUPABASE_SERVICE_ROLE_KEY 经 PostgREST，调用前都已
// 在 /api/dl/* 门禁里 requireSiteAuth()，再按 token 里的 id 过滤。

function bytesToBase64(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64ToBytes(value) {
  try {
    const clean = String(value || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch (_) {
    return null;
  }
}

// base64 解码成 32 字节后 importKey；缺失/长度不对/解码失败都回 null（不抛、不记值）。
async function importSyncKey(env, varName) {
  const raw = env && env[varName];
  if (!raw) return null;
  try {
    const bytes = base64ToBytes(String(raw).trim());
    if (!bytes || bytes.length !== 32) return null;
    return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } catch (_) {
    return null;
  }
}

// 每次保存重生成 12 字节 IV；AAD = site_user_id（uuid 字符串）；当前密钥版 1。
async function encryptNeteaseCookie(plaintext, siteUserId, env) {
  const key = await importSyncKey(env, 'NETEASE_SYNC_KEY');
  if (!key) return null;
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(plaintext);
    const aad = new TextEncoder().encode(siteUserId);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, data);
    return { ciphertext: bytesToBase64(new Uint8Array(ct)), iv: bytesToBase64(iv), key_version: 1 };
  } catch (_) {
    return null;
  }
}

// 先试当前密钥，再试旧密钥（若存在）。成功且用旧密钥解出的，调用方负责重加密回写。
async function decryptNeteaseCookie(row, siteUserId, env) {
  const ctBytes = base64ToBytes(row.cookie_ciphertext);
  const ivBytes = base64ToBytes(row.cookie_iv);
  if (!ctBytes || !ivBytes) return null;
  const aad = new TextEncoder().encode(siteUserId);
  const attempts = [];
  const current = await importSyncKey(env, 'NETEASE_SYNC_KEY');
  if (current) attempts.push({ key: current, usedPrevious: false });
  const previous = await importSyncKey(env, 'NETEASE_SYNC_KEY_PREVIOUS');
  if (previous) attempts.push({ key: previous, usedPrevious: true });
  for (const attempt of attempts) {
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes, additionalData: aad }, attempt.key, ctBytes);
      return { plaintext: new TextDecoder().decode(pt), usedPrevious: attempt.usedPrevious };
    } catch (_) {}
  }
  return null;
}

function neteaseLinkHeaders(env) {
  const serviceKey = env && env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  return { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' };
}

// 授权码流程专用的 service_role 头（与 neteaseLinkHeaders 同形，另起名供新代码用；
// netease 的函数不动）。未配 SUPABASE_SERVICE_ROLE_KEY 时回 null。
function serviceHeaders(env) {
  const serviceKey = env && env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  return { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' };
}

const NETEASE_LINK_SELECT = 'site_user_id,netease_user_id,nickname,avatar_url,cookie_ciphertext,cookie_iv,key_version,last_verified_at,updated_at';

// 未配置 service_role 时回 { notConfigured: true }；上游非 2xx 时抛错（调用方回 502，不带上游细节）。
async function fetchNeteaseLinkRow(env, siteUserId) {
  const headers = neteaseLinkHeaders(env);
  if (!headers) return { notConfigured: true, row: null };
  const res = await fetch(
    SUPABASE_URL + '/rest/v1/netease_account_links?site_user_id=eq.' + encodeURIComponent(siteUserId) + '&select=' + NETEASE_LINK_SELECT,
    { headers, signal: AbortSignal.timeout(10000) },
  );
  if (!res.ok) throw new Error('link read failed');
  const rows = await res.json().catch(() => []);
  return { notConfigured: false, row: Array.isArray(rows) ? (rows[0] || null) : null };
}

async function upsertNeteaseLinkRow(env, row) {
  const headers = neteaseLinkHeaders(env);
  if (!headers) throw new Error('sync not configured');
  const res = await fetch(SUPABASE_URL + '/rest/v1/netease_account_links', {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify(row),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('link upsert failed');
}

async function deleteNeteaseLinkRow(env, siteUserId) {
  const headers = neteaseLinkHeaders(env);
  if (!headers) throw new Error('sync not configured');
  const res = await fetch(
    SUPABASE_URL + '/rest/v1/netease_account_links?site_user_id=eq.' + encodeURIComponent(siteUserId),
    { method: 'DELETE', headers, signal: AbortSignal.timeout(10000) },
  );
  if (!res.ok) throw new Error('link delete failed');
}

// 对外只给非凭证字段：不解密、不验活、不返回任何凭证字段。
function publicNeteaseLink(row) {
  return {
    linked: true,
    neteaseUserId: row.netease_user_id,
    nickname: row.nickname || '',
    avatar: row.avatar_url || '',
    lastVerifiedAt: row.last_verified_at || null,
    updatedAt: row.updated_at || null,
  };
}

async function handleNeteaseLink(site, request, env) {
  const body = await readRequestBody(request);
  const cookieStr = readSession(request);
  if (!cookieStr) return json({ error: 'NOT_LINKED_NO_LOCAL_SESSION' }, 409);
  const info = await getLoginInfo(cookieStr, { fresh: true });
  if (!info.loggedIn || !info.userId) return json({ error: 'NETEASE_SESSION_INVALID' }, 401);
  const enc = await encryptNeteaseCookie(cookieStr, site.id, env);
  if (!enc) return json({ error: 'SYNC_NOT_CONFIGURED' }, 500);
  let existing;
  try {
    existing = await fetchNeteaseLinkRow(env, site.id);
  } catch (_) {
    return json({ error: 'LINK_STORE_UNAVAILABLE' }, 502);
  }
  if (existing.notConfigured) return json({ error: 'SYNC_NOT_CONFIGURED' }, 500);
  const oldRow = existing.row;
  if (oldRow && String(oldRow.netease_user_id) !== String(info.userId)) {
    if (body.confirm !== true) {
      return json({
        error: 'NETEASE_ACCOUNT_CHANGED',
        oldNickname: oldRow.nickname || '',
        newNickname: info.nickname || '',
        oldNeteaseUserId: oldRow.netease_user_id,
        newNeteaseUserId: String(info.userId),
      }, 409);
    }
  }
  const now = new Date().toISOString();
  try {
    await upsertNeteaseLinkRow(env, {
      site_user_id: site.id,
      netease_user_id: String(info.userId),
      nickname: info.nickname || '',
      avatar_url: info.avatar || '',
      cookie_ciphertext: enc.ciphertext,
      cookie_iv: enc.iv,
      key_version: enc.key_version,
      last_verified_at: now,
    });
  } catch (_) {
    return json({ error: 'LINK_STORE_UNAVAILABLE' }, 502);
  }
  return json({
    linked: true,
    neteaseUserId: String(info.userId),
    nickname: info.nickname || '',
    avatar: info.avatar || '',
    vipLabel: info.vipLabel || '无VIP',
    lastVerifiedAt: now,
  });
}

async function handleNeteaseStatus(site, env) {
  let result;
  try {
    result = await fetchNeteaseLinkRow(env, site.id);
  } catch (_) {
    return json({ error: 'LINK_STORE_UNAVAILABLE' }, 502);
  }
  if (result.notConfigured) return json({ error: 'SYNC_NOT_CONFIGURED' }, 500);
  if (!result.row) return json({ linked: false });
  return json(publicNeteaseLink(result.row));
}

async function handleNeteaseRestore(site, request, env) {
  let result;
  try {
    result = await fetchNeteaseLinkRow(env, site.id);
  } catch (_) {
    return json({ error: 'LINK_STORE_UNAVAILABLE' }, 502);
  }
  if (result.notConfigured) return json({ error: 'SYNC_NOT_CONFIGURED' }, 500);
  if (!result.row) return json({ linked: false, restored: false });
  const row = result.row;
  const failExpired = async () => {
    try { await deleteNeteaseLinkRow(env, site.id); } catch (_) {}
    const local = readSession(request);
    if (local) loginInfoCache.delete(hashString(local));
    return json({ linked: false, restored: false, reason: 'EXPIRED' }, 200, { 'set-cookie': sessionClearCookie() });
  };
  if (!env || !env.NETEASE_SYNC_KEY) return json({ error: 'SYNC_NOT_CONFIGURED' }, 500);
  const decrypted = await decryptNeteaseCookie(row, site.id, env);
  if (!decrypted) return await failExpired();
  const info = await getLoginInfo(decrypted.plaintext, { fresh: true });
  if (!info.loggedIn || !info.userId) return await failExpired();
  // 旧密钥解出的，立即用当前密钥重加密回写（best-effort：回写失败不影响本次恢复）。
  const now = new Date().toISOString();
  try {
    let ciphertext = row.cookie_ciphertext;
    let iv = row.cookie_iv;
    let keyVersion = row.key_version;
    if (decrypted.usedPrevious) {
      const reEnc = await encryptNeteaseCookie(decrypted.plaintext, site.id, env);
      if (reEnc) { ciphertext = reEnc.ciphertext; iv = reEnc.iv; keyVersion = reEnc.key_version; }
    }
    await upsertNeteaseLinkRow(env, {
      site_user_id: site.id,
      netease_user_id: row.netease_user_id,
      nickname: info.nickname || row.nickname || '',
      avatar_url: info.avatar || row.avatar_url || '',
      cookie_ciphertext: ciphertext,
      cookie_iv: iv,
      key_version: keyVersion,
      last_verified_at: now,
    });
  } catch (_) {}
  return json({
    linked: true,
    restored: true,
    loggedIn: true,
    userId: info.userId,
    nickname: info.nickname || '',
    avatar: info.avatar || '',
    vipType: info.vipType || 0,
    vipLevel: info.vipLevel || 'none',
    isVip: !!info.isVip,
    isSvip: !!info.isSvip,
    vipLabel: info.vipLabel || '无VIP',
    lastVerifiedAt: now,
  }, 200, { 'set-cookie': sessionSetCookie(decrypted.plaintext) });
}

async function handleNeteaseUnlink(site, request, env) {
  let result;
  try {
    result = await fetchNeteaseLinkRow(env, site.id);
  } catch (_) {
    return json({ error: 'LINK_STORE_UNAVAILABLE' }, 502);
  }
  if (result.notConfigured) return json({ error: 'SYNC_NOT_CONFIGURED' }, 500);
  const row = result.row;
  const local = readSession(request);
  if (row) {
    // 用解密出的 cookie 调一次上游作废；静默失败也不影响删行。
    try {
      const decrypted = await decryptNeteaseCookie(row, site.id, env);
      if (decrypted && decrypted.plaintext) {
        try { await xeapi('/logout', {}, decrypted.plaintext, 5000); } catch (_) {}
        loginInfoCache.delete(hashString(decrypted.plaintext));
      }
    } catch (_) {}
    try {
      await deleteNeteaseLinkRow(env, site.id);
    } catch (_) {
      return json({ error: 'LINK_STORE_UNAVAILABLE' }, 502);
    }
  }
  if (local) loginInfoCache.delete(hashString(local));
  return json({ ok: true, unlinked: true }, 200, { 'set-cookie': sessionClearCookie() });
}

function handleNeteaseLogoutLocal(request) {
  const local = readSession(request);
  if (local) loginInfoCache.delete(hashString(local));
  return json({ ok: true }, 200, { 'set-cookie': sessionClearCookie() });
}

// ---------------------------------------------------------------- search

async function handleSearch(keywords, limit, offset, cookieStr) {
limit = Math.max(1, Math.min(50, Number(limit) || 20));
offset = Math.max(0, Number(offset) || 0);
const result = await xeapi('/cloudsearch', { keywords, limit, offset}, cookieStr);
const body = result.body || {};
const songs = (body.result && body.result.songs) || [];
let mapped = songs.map(mapSongRecord);
const missing = mapped.filter(s =>!s.cover).map(s => s.id).filter(Boolean);
if (missing.length) {
try {
const dd = await xeapi('/song/detail', { ids: missing.join(',')}, cookieStr);
const songsArr = (dd.body && dd.body.songs) || [];
const idToPic = {};
songsArr.forEach(s => {
const pic = (s.al && s.al.picUrl) || (s.album && s.album.picUrl) || '';
if (pic) idToPic[s.id] = pic;
});
mapped = mapped.map(s => s.cover? s: {...s, cover: idToPic[s.id] || ''});
} catch (_) {}
}
return mapped;
}


// ---------------------------------------------------------------- 五平台账号绑定 + 聚合搜歌/试听
// 共享账号（/api/shared/*，管理员扫码绑定、全站借用）与自己绑定
// （/api/dl/providers/*，本站登录）共用同一套扫码流程；凭证 AES-GCM 加密存
// music_shared_accounts / music_provider_links（迁移 20261212151000），
// 前端永不见明文/密文。扫码中间态（酷狗 cookie、汽水/波点 sessionToken）
// 加密封进返回的 key，create/check 时在服务端解开。
// 上游 music worker 调用一律带浏览器 UA、不带 Origin（带了会被跨站检查拦）。

const MUSIC_BASE = 'https://music.qianzhi.pw';
const MUSIC_PROVIDERS = ['netease', 'kugou', 'qq', 'qishui', 'bodian'];
const SOURCE_LABELS = { netease: '网易云', kugou: '酷狗', qq: 'QQ音乐', qishui: '汽水', bodian: '波点' };
const SHARED_CORS_ORIGINS = new Set(['https://admin.qianzhi.pw', 'https://qianzhi.pw']);

function isMusicProvider(value) {
  return MUSIC_PROVIDERS.includes(String(value || ''));
}

function corsHeadersFor(request) {
  const origin = request.headers.get('origin') || '';
  if (!SHARED_CORS_ORIGINS.has(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Authorization, Content-Type',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

function withCors(response, request) {
  const extra = corsHeadersFor(request);
  if (!Object.keys(extra).length) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

function providerError(message, status = 400, code = '') {
  return json({ error: code || message, message }, status);
}

// ---- 通用 AES-GCM（AAD 区分用途；密钥与网易云同步共用 NETEASE_SYNC_KEY）----

async function encryptWithAad(plaintext, aadText, env) {
  const key = await importSyncKey(env, 'NETEASE_SYNC_KEY');
  if (!key) return null;
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aadText) },
      key, new TextEncoder().encode(plaintext),
    );
    return { ciphertext: bytesToBase64(new Uint8Array(ct)), iv: bytesToBase64(iv), key_version: 1 };
  } catch (_) {
    return null;
  }
}

async function decryptWithAad(ciphertext, iv, aadText, env) {
  const ctBytes = base64ToBytes(ciphertext);
  const ivBytes = base64ToBytes(iv);
  if (!ctBytes || !ivBytes) return null;
  const aad = new TextEncoder().encode(aadText);
  for (const varName of ['NETEASE_SYNC_KEY', 'NETEASE_SYNC_KEY_PREVIOUS']) {
    const key = await importSyncKey(env, varName);
    if (!key) continue;
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes, additionalData: aad }, key, ctBytes);
      return new TextDecoder().decode(pt);
    } catch (_) {}
  }
  return null;
}

function base64UrlEncode(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// SHA-256 hex（授权码只存哈希）；失败回 null（不抛、不记值）。
async function sha256Hex(text) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text || '')));
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (_) {
    return null;
  }
}

// 扫码 key 封包：JSON {p:provider,k:上游key,pending:中间态凭证} 加密后
// 以 iv.ciphertext（base64url）形式交给前端轮询时原样带回。
async function sealQrKey(payload, aadText, env) {
  const enc = await encryptWithAad(JSON.stringify(payload), aadText, env);
  if (!enc) return null;
  return base64UrlEncode(base64ToBytes(enc.iv)) + '.' + base64UrlEncode(base64ToBytes(enc.ciphertext));
}

async function unsealQrKey(sealed, aadText, env) {
  const text = String(sealed || '');
  if (!text || text.length > 8192) return null;
  const dot = text.indexOf('.');
  if (dot <= 0) return null;
  const plain = await decryptWithAad(text.slice(dot + 1), text.slice(0, dot), aadText, env);
  if (!plain) return null;
  try {
    const payload = JSON.parse(plain);
    return payload && typeof payload === 'object' ? payload : null;
  } catch (_) {
    return null;
  }
}

// ---- Supabase service role 读写（表无 anon/authenticated 权限）----

async function dbSelect(env, pathAndQuery) {
  const headers = neteaseLinkHeaders(env);
  if (!headers) return null; // 未配置 service_role
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + pathAndQuery, {
    headers, signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('db read failed');
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function dbWrite(env, method, pathAndQuery, body, prefer) {
  const headers = neteaseLinkHeaders(env);
  if (!headers) throw new Error('sync not configured');
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + pathAndQuery, {
    method,
    headers: prefer ? { ...headers, Prefer: prefer } : headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('db write failed');
}

const SHARED_SELECT = 'provider,nickname,avatar_url,account_id,credential_ciphertext,credential_iv,key_version,enabled,allow_preview,allow_download,usage_search,usage_preview,usage_download,bound_by,bound_at,last_used_at,updated_at';
const OWN_SELECT = 'site_user_id,provider,nickname,avatar_url,account_id,credential_ciphertext,credential_iv,key_version,bound_at,updated_at';

async function fetchSharedRows(env) {
  const rows = await dbSelect(env, 'music_shared_accounts?select=' + SHARED_SELECT);
  if (rows === null) return null;
  const map = {};
  rows.forEach(row => { map[row.provider] = row; });
  return map;
}

async function fetchOwnRows(env, siteUserId) {
  const rows = await dbSelect(env,
    'music_provider_links?site_user_id=eq.' + encodeURIComponent(siteUserId) + '&select=' + OWN_SELECT);
  if (rows === null) return null;
  const map = {};
  rows.forEach(row => { map[row.provider] = row; });
  return map;
}

// 共享账号借用计数：读-改-写，best-effort，失败不阻断搜歌/试听。
async function bumpSharedUsage(env, row, field) {
  if (!row || !row.provider) return;
  try {
    await dbWrite(env, 'PATCH',
      'music_shared_accounts?provider=eq.' + encodeURIComponent(row.provider),
      { [field]: (Number(row[field]) || 0) + 1, last_used_at: new Date().toISOString() });
  } catch (_) {}
}

async function requireAdmin(site, env) {
  const rows = await dbSelect(env,
    'profiles?id=eq.' + encodeURIComponent(site.id) + '&select=role');
  if (rows === null) return null; // 未配置
  const role = rows[0] && rows[0].role;
  return role === 'admin' || role === 'super_admin';
}

// ---- music worker 上游客户端 ----

async function musicGet(path, params = {}, cookieStr = '', timeoutMs = 9000, extraHeaders = null) {
  const url = new URL(MUSIC_BASE + path);
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  // 带 X-QQ-Session 头时不再把 sealed token 放进 URL query（会被日志完整记录）。
  if (cookieStr && !(extraHeaders && extraHeaders['X-QQ-Session'])) {
    url.searchParams.set('cookie', cookieStr);
  }
  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'user-agent': UA, accept: 'application/json', ...(extraHeaders || {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  let body = null;
  const text = await res.text();
  try { body = JSON.parse(text); } catch (_) { body = null; }
  let setCookies = [];
  try { setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : []; } catch (_) {}
  return { status: res.status, body, setCookies };
}

// 汽水/波点统一通道：POST {operation,params}，sessionToken 走 Bearer（可选）。
async function providerRequest(provider, operation, params = {}, sessionToken = '', timeoutMs = 12000) {
  const headers = { 'user-agent': UA, 'content-type': 'application/json', accept: 'application/json' };
  if (sessionToken) headers.Authorization = 'Bearer ' + sessionToken;
  const res = await fetch(MUSIC_BASE + '/api/' + provider + '/request', {
    method: 'POST',
    headers,
    body: JSON.stringify({ operation, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let body = null;
  const text = await res.text();
  try { body = JSON.parse(text); } catch (_) { body = null; }
  return { status: res.status, body };
}

function mergeCookieStrings(...parts) {
  const merged = {};
  for (const part of parts) {
    const normalized = normalizeCookieHeader(part);
    Object.assign(merged, parseCookieString(normalized));
  }
  return Object.entries(merged).map(([k, v]) => `${k}=${v}`).join('; ');
}

// ---- 扫码绑定流程（共享/自己共用，scope 区分封包 AAD）----

function qrAad(scope, provider) {
  return 'qr:' + scope + ':' + provider;
}

async function providerQrKey(provider, scope, env) {
  let upstreamKey = '';
  let pending = '';
  if (provider === 'netease') {
    const r = await xeapi('/login/qr/key', {}, '');
    upstreamKey = (r.body && r.body.data && r.body.data.unikey) || '';
  } else if (provider === 'kugou') {
    const r = await musicGet('/api/kugou/login/qr/key');
    upstreamKey = (r.body && r.body.data && (r.body.data.qrcode || r.body.data.key)) || '';
    pending = normalizeCookieHeader(r.setCookies);
  } else if (provider === 'qq') {
    const r = await musicGet('/api/qq/login/qr/key', { channel: 'qqmusic' });
    upstreamKey = (r.body && r.body.data && (r.body.data.unikey || r.body.data.key)) || '';
  } else {
    const r = await providerRequest(provider, 'login_qr_key', {});
    upstreamKey = (r.body && r.body.data && r.body.data.key) || '';
    pending = (r.body && r.body.sessionToken) || '';
  }
  if (!upstreamKey) throw new Error('qr key failed');
  const sealed = await sealQrKey({ p: provider, k: upstreamKey, pending }, qrAad(scope, provider), env);
  if (!sealed) throw new Error('sync not configured');
  return sealed;
}

async function providerQrCreate(provider, sealedKey, scope, env) {
  const payload = await unsealQrKey(sealedKey, qrAad(scope, provider), env);
  if (!payload || payload.p !== provider || !payload.k) return null;
  let img = '';
  if (provider === 'netease') {
    const r = await xeapi('/login/qr/create', { key: payload.k, qrimg: 'true' }, '');
    img = (r.body && r.body.data && r.body.data.qrimg) || '';
  } else if (provider === 'kugou') {
    const r = await musicGet('/api/kugou/login/qr/create', { key: payload.k, qrimg: 'true' }, payload.pending || '');
    const d = (r.body && r.body.data) || {};
    img = d.base64 || d.qrcode_img || d.qrimg || d.img || '';
  } else if (provider === 'qq') {
    const r = await musicGet('/api/qq/login/qr/create', { key: payload.k });
    const d = (r.body && r.body.data) || {};
    img = d.qrimg || d.img || d.base64 || '';
  } else {
    const r = await providerRequest(provider, 'login_qr_create', { key: payload.k }, payload.pending || '');
    const d = (r.body && r.body.data) || {};
    img = d.imageUrl || d.img || d.qrimg || '';
    if (r.body && r.body.ok === false && /expired/i.test(JSON.stringify(r.body.error || ''))) {
      return { expired: true };
    }
  }
  if (!img) throw new Error('qr create failed');
  return { img };
}

function pickProfile(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const user = src.user || src.profile || src.account || src.data || src;
  const u = user && typeof user === 'object' ? user : {};
  return {
    nickname: u.nickname || u.nickName || u.name || u.username || '',
    avatar: u.avatar || u.avatarUrl || u.avatar_url || u.pic || u.headimgurl || u.face || '',
    accountId: u.id || u.userId || u.userid || u.uin || u.uid || '',
  };
}

// 返回 {state,message?,nickname?,credential?,profile?}；credential 只在
// confirmed 时给调用方落库，绝不进响应。
async function providerQrCheck(provider, sealedKey, scope, env) {
  const payload = await unsealQrKey(sealedKey, qrAad(scope, provider), env);
  if (!payload || payload.p !== provider || !payload.k) {
    return { state: 'error', message: '二维码已失效，请重新生成。' };
  }
  const key = payload.k;
  const pending = payload.pending || '';
  try {
    if (provider === 'netease') {
      let r = await xeapi('/login/qr/check', { key, noCookie: true }, '', 8000);
      if (r.status >= 500 || Number(r.body && r.body.code) === 502) {
        r = await xeapi('/login/qr/check', { key, noCookie: true }, '', 8000);
      }
      const code = Number(r.body && r.body.code);
      if (code === 800) return { state: 'expired', message: '二维码已过期，请重新生成。' };
      if (code === 801) return { state: 'waiting', message: '等待扫码…' };
      if (code === 802) return { state: 'scanned', message: '已扫码，手机上点确认…' };
      if (code === 803) {
        const cookie = extractUpstreamCookie(r);
        if (!cookie) return { state: 'error', message: '登录凭证没拿到，请重新扫码。' };
        const info = await getLoginInfo(cookie, { fresh: true });
        if (!info.loggedIn) return { state: 'error', message: '登录状态没确认成功，请重新扫码。' };
        return {
          state: 'confirmed', credential: cookie, nickname: info.nickname || '',
          profile: { nickname: info.nickname || '', avatar: info.avatar || '', accountId: String(info.userId || '') },
        };
      }
      return { state: 'waiting', message: '等待扫码…' };
    }
    if (provider === 'kugou') {
      const r = await musicGet('/api/kugou/login/qr/check', { key }, pending);
      const d = (r.body && r.body.data) || {};
      const status = Number(d.status);
      if (status === 0) return { state: 'expired', message: '二维码已过期，请重新生成。' };
      if (status === 1) return { state: 'waiting', message: '等待扫码…' };
      if (status === 2) return { state: 'scanned', message: '已扫码，手机上点确认…' };
      if (status === 4) {
        const bodyCookie = (r.body && (r.body.cookie || d.cookie)) || '';
        const credential = mergeCookieStrings(pending, r.setCookies, bodyCookie);
        if (!credential) return { state: 'error', message: '登录凭证没拿到，请重新扫码。' };
        let profile = pickProfile(d);
        try {
          const detail = await musicGet('/api/kugou/user/detail', {}, credential, 6000);
          const picked = pickProfile(detail.body);
          if (picked.nickname || picked.accountId) profile = { ...profile, ...picked };
        } catch (_) {}
        const jar = parseCookieString(credential);
        if (!profile.accountId) profile.accountId = jar.userid || jar.UserId || jar.userId || '';
        return { state: 'confirmed', credential, nickname: profile.nickname || '', profile };
      }
      return { state: 'waiting', message: '等待扫码…' };
    }
    if (provider === 'qq') {
      const r = await musicGet('/api/qq/login/qr/check', { key });
      const code = Number(r.body && r.body.code);
      if (code === 800) return { state: 'expired', message: '二维码已过期，请重新生成。' };
      if (code === 801) return { state: 'waiting', message: '等待扫码…' };
      if (code === 802) return { state: 'scanned', message: '已扫码，手机上点确认…' };
      if (code === 803) {
        const d = (r.body && r.body.data) || {};
        const credential = normalizeCookieHeader((r.body && r.body.cookie) || d.cookie || r.setCookies);
        if (!credential) return { state: 'error', message: '登录凭证没拿到，请重新扫码。' };
        let profile = pickProfile(r.body);
        try {
          const st = await musicGet('/api/qq/login/status', {}, credential, 6000);
          const picked = pickProfile(st.body);
          if (picked.nickname || picked.accountId) profile = { ...profile, ...picked };
        } catch (_) {}
        const jar = parseCookieString(credential);
        if (!profile.accountId) profile.accountId = jar.uin || jar.qqmusic_uin || '';
        return { state: 'confirmed', credential, nickname: profile.nickname || '', profile };
      }
      return { state: 'waiting', message: '等待扫码…' };
    }
    // qishui / bodian
    const r = await providerRequest(provider, 'login_qr_check', { key }, pending);
    const d = (r.body && r.body.data) || {};
    const rawState = String(d.state || d.status || '').toLowerCase();
    if (rawState === 'expired' || rawState === 'timeout') {
      return { state: 'expired', message: '二维码已过期，请重新生成。' };
    }
    if (rawState === 'scanned' || rawState === 'scan' || rawState === 'confirming') {
      return { state: 'scanned', message: '已扫码，手机上点确认…' };
    }
    if (rawState === 'confirmed' || rawState === 'authorized' || rawState === 'success' || rawState === 'logged_in') {
      const credential = (r.body && r.body.sessionToken) || pending;
      if (!credential) return { state: 'error', message: '登录凭证没拿到，请重新扫码。' };
      let profile = pickProfile(d);
      try {
        const st = await providerRequest(provider, 'login_status', {}, credential, 8000);
        const picked = pickProfile(st.body && st.body.data);
        if (picked.nickname || picked.accountId) profile = { ...profile, ...picked };
      } catch (_) {}
      return { state: 'confirmed', credential, nickname: profile.nickname || '', profile };
    }
    if (r.body && r.body.ok === false) {
      return { state: 'error', message: '扫码状态查询失败，请重新生成二维码。' };
    }
    return { state: 'waiting', message: '等待扫码…' };
  } catch (_) {
    return { state: 'error', message: '网络有点慢，正在重试…' };
  }
}

async function upstreamLogout(provider, credential) {
  if (!credential) return;
  try {
    if (provider === 'netease') await xeapi('/logout', {}, credential, 5000);
    else if (provider === 'kugou') await musicGet('/api/kugou/logout', {}, credential, 5000);
    else if (provider === 'qq') await musicGet('/api/qq/logout', {}, credential, 5000);
    else await providerRequest(provider, 'logout', {}, credential, 5000);
  } catch (_) {}
}

async function saveSharedBinding(env, provider, check, adminId) {
  const enc = await encryptWithAad(check.credential, 'shared:' + provider, env);
  if (!enc) throw new Error('sync not configured');
  let existing = null;
  try {
    const rows = await fetchSharedRows(env);
    existing = rows && rows[provider];
  } catch (_) {}
  const now = new Date().toISOString();
  await dbWrite(env, 'POST', 'music_shared_accounts', {
    provider,
    nickname: (check.profile && check.profile.nickname) || check.nickname || '',
    avatar_url: (check.profile && check.profile.avatar) || '',
    account_id: String((check.profile && check.profile.accountId) || ''),
    credential_ciphertext: enc.ciphertext,
    credential_iv: enc.iv,
    key_version: enc.key_version,
    enabled: true,
    usage_search: existing ? (Number(existing.usage_search) || 0) : 0,
    usage_preview: existing ? (Number(existing.usage_preview) || 0) : 0,
    bound_by: adminId,
    bound_at: now,
  }, 'resolution=merge-duplicates');
}

async function saveOwnBinding(env, site, provider, check) {
  const enc = await encryptWithAad(check.credential, site.id + ':' + provider, env);
  if (!enc) throw new Error('sync not configured');
  await dbWrite(env, 'POST', 'music_provider_links', {
    site_user_id: site.id,
    provider,
    nickname: (check.profile && check.profile.nickname) || check.nickname || '',
    avatar_url: (check.profile && check.profile.avatar) || '',
    account_id: String((check.profile && check.profile.accountId) || ''),
    credential_ciphertext: enc.ciphertext,
    credential_iv: enc.iv,
    key_version: enc.key_version,
    bound_at: new Date().toISOString(),
  }, 'resolution=merge-duplicates');
}

// ---- 共享账号管理接口（/api/shared/*，管理员）----

async function handleShared(request, url, env) {
  const pn = url.pathname;
  const respond = response => withCors(response, request);
  if (request.method === 'OPTIONS') return respond(new Response(null, { status: 204 }));
  const site = await requireSiteAuth(request);
  if (!site) return respond(providerError('登录已失效，请重新登录后再试。', 401, 'SITE_LOGIN_REQUIRED'));
  let admin;
  try {
    admin = await requireAdmin(site, env);
  } catch (_) {
    return respond(providerError('账号服务暂时连不上，请稍后再试。', 502));
  }
  if (admin === null) return respond(providerError('共享账号存储未配置。', 500, 'SYNC_NOT_CONFIGURED'));
  if (!admin) return respond(providerError('没有权限操作共享账号，请确认当前是管理员账号。', 403, 'ADMIN_REQUIRED'));

  try {
    if (pn === '/api/shared/status') {
      if (request.method !== 'GET') return respond(providerError('请求方式不对。', 405));
      const rows = await fetchSharedRows(env);
      if (rows === null) return respond(providerError('共享账号存储未配置。', 500, 'SYNC_NOT_CONFIGURED'));
      return respond(json({
        providers: MUSIC_PROVIDERS.map(provider => {
          const row = rows[provider];
          if (!row) {
            return {
              provider, label: SOURCE_LABELS[provider], bound: false,
              nickname: null, avatar: null, accountId: null, enabled: false,
              allowPreview: true, allowDownload: false,
              usageSearch: 0, usagePreview: 0, usageDownload: 0, boundAt: null, lastUsedAt: null,
            };
          }
          return {
            provider, label: SOURCE_LABELS[provider], bound: true,
            nickname: row.nickname || '', avatar: row.avatar_url || '',
            accountId: row.account_id || '', enabled: row.enabled !== false,
            allowPreview: row.allow_preview !== false,
            allowDownload: row.allow_download === true,
            usageSearch: Number(row.usage_search) || 0,
            usagePreview: Number(row.usage_preview) || 0,
            usageDownload: Number(row.usage_download) || 0,
            boundAt: row.bound_at || null, lastUsedAt: row.last_used_at || null,
          };
        }),
      }));
    }

    if (pn === '/api/shared/qr/key' || pn === '/api/shared/qr/create' || pn === '/api/shared/qr/check'
      || pn === '/api/shared/toggle' || pn === '/api/shared/permissions' || pn === '/api/shared/unlink') {
      if (request.method !== 'POST') return respond(providerError('请求方式不对。', 405));
      const body = await readRequestBody(request);
      const provider = String(body.provider || '');
      if (!isMusicProvider(provider)) return respond(providerError('不支持的音乐平台。', 400));

      if (pn === '/api/shared/qr/key') {
        const key = await providerQrKey(provider, 'shared', env);
        return respond(json({ provider, key }));
      }
      if (pn === '/api/shared/qr/create') {
        const key = String(body.key || '');
        if (!key || key.length > 8192) return respond(providerError('二维码已失效，请重新生成。', 400));
        const created = await providerQrCreate(provider, key, 'shared', env);
        if (!created) return respond(providerError('二维码已失效，请重新生成。', 400));
        if (created.expired) return respond(providerError('二维码已过期，请重新生成。', 400));
        return respond(json({ provider, img: created.img }));
      }
      if (pn === '/api/shared/qr/check') {
        const key = String(body.key || '');
        if (!key || key.length > 8192) {
          return respond(json({ provider, state: 'error', message: '二维码已失效，请重新生成。' }));
        }
        const check = await providerQrCheck(provider, key, 'shared', env);
        if (check.state === 'confirmed') {
          await saveSharedBinding(env, provider, check, site.id);
        }
        const out = { provider, state: check.state };
        if (check.message) out.message = check.message;
        if (check.nickname) out.nickname = check.nickname;
        return respond(json(out));
      }
      if (pn === '/api/shared/toggle') {
        if (typeof body.enabled !== 'boolean') return respond(providerError('enabled 必须是 true 或 false。', 400));
        const rows = await fetchSharedRows(env);
        if (!rows || !rows[provider]) return respond(providerError('这个平台还没绑定共享账号。', 404));
        await dbWrite(env, 'PATCH', 'music_shared_accounts?provider=eq.' + encodeURIComponent(provider),
          { enabled: body.enabled });
        return respond(json({ ok: true, provider, enabled: body.enabled }));
      }
      if (pn === '/api/shared/permissions') {
        const hasPreview = typeof body.allowPreview === 'boolean';
        const hasDownload = typeof body.allowDownload === 'boolean';
        if (!hasPreview && !hasDownload) {
          return respond(providerError('allowPreview 或 allowDownload 必须是 true 或 false。', 400));
        }
        const rows = await fetchSharedRows(env);
        if (!rows || !rows[provider]) return respond(providerError('这个平台还没绑定共享账号。', 404));
        const row = rows[provider];
        const patch = {};
        if (hasPreview) patch.allow_preview = body.allowPreview;
        if (hasDownload) patch.allow_download = body.allowDownload;
        await dbWrite(env, 'PATCH', 'music_shared_accounts?provider=eq.' + encodeURIComponent(provider), patch);
        return respond(json({
          ok: true, provider,
          allowPreview: hasPreview ? body.allowPreview : row.allow_preview !== false,
          allowDownload: hasDownload ? body.allowDownload : row.allow_download === true,
        }));
      }
      // unlink
      const rows = await fetchSharedRows(env);
      const row = rows && rows[provider];
      if (row) {
        const credential = await decryptWithAad(row.credential_ciphertext, row.credential_iv, 'shared:' + provider, env);
        await upstreamLogout(provider, credential || '');
        await dbWrite(env, 'DELETE', 'music_shared_accounts?provider=eq.' + encodeURIComponent(provider));
      }
      return respond(json({ ok: true, provider }));
    }
  } catch (_) {
    return respond(providerError('操作没成功，请稍后再试。', 502));
  }
  return respond(providerError('接口不存在。', 404, 'NOT_FOUND'));
}

// ---- 自己绑定接口（/api/dl/providers/*，本站登录门禁内）----

async function handleOwnProviders(site, request, env, pn) {
  const respond = response => withCors(response, request);
  try {
    if (pn === '/api/dl/providers/status') {
      if (request.method !== 'GET') return respond(providerError('请求方式不对。', 405));
      let own = {};
      let shared = {};
      try { own = (await fetchOwnRows(env, site.id)) || {}; } catch (_) {}
      try { shared = (await fetchSharedRows(env)) || {}; } catch (_) {}
      let neteaseRow = null;
      try {
        const result = await fetchNeteaseLinkRow(env, site.id);
        neteaseRow = result.row;
      } catch (_) {}
      return respond(json({
        providers: MUSIC_PROVIDERS.map(provider => {
          const sharedRow = shared[provider];
          const sharedAvailable = !!(sharedRow && sharedRow.enabled !== false
            && sharedRow.allow_preview !== false);
          const sharedAllowPreview = !!(sharedRow && sharedRow.allow_preview !== false);
          const sharedAllowDownload = !!(sharedRow && sharedRow.allow_download === true);
          if (provider === 'netease') {
            return {
              provider, label: SOURCE_LABELS[provider],
              bound: !!neteaseRow, nickname: neteaseRow ? (neteaseRow.nickname || '') : '',
              sharedAvailable, sharedAllowPreview, sharedAllowDownload,
            };
          }
          const row = own[provider];
          return {
            provider, label: SOURCE_LABELS[provider],
            bound: !!row, nickname: row ? (row.nickname || '') : '',
            sharedAvailable, sharedAllowPreview, sharedAllowDownload,
          };
        }),
      }));
    }

    if (pn === '/api/dl/providers/qr/key' || pn === '/api/dl/providers/qr/create'
      || pn === '/api/dl/providers/qr/check' || pn === '/api/dl/providers/unlink') {
      if (request.method !== 'POST') return respond(providerError('请求方式不对。', 405));
      const body = await readRequestBody(request);
      const provider = String(body.provider || '');
      if (!isMusicProvider(provider)) return respond(providerError('不支持的音乐平台。', 400));
      if (provider === 'netease') {
        return respond(json({
          error: 'USE_EXISTING_NETEASE_FLOW',
          message: '网易云请走页面上方的网易云登录扫码绑定。',
        }, 400));
      }
      const scope = site.id;
      if (pn === '/api/dl/providers/qr/key') {
        const key = await providerQrKey(provider, scope, env);
        return respond(json({ provider, key }));
      }
      if (pn === '/api/dl/providers/qr/create') {
        const key = String(body.key || '');
        if (!key || key.length > 8192) return respond(providerError('二维码已失效，请重新生成。', 400));
        const created = await providerQrCreate(provider, key, scope, env);
        if (!created) return respond(providerError('二维码已失效，请重新生成。', 400));
        if (created.expired) return respond(providerError('二维码已过期，请重新生成。', 400));
        return respond(json({ provider, img: created.img }));
      }
      if (pn === '/api/dl/providers/qr/check') {
        const key = String(body.key || '');
        if (!key || key.length > 8192) {
          return respond(json({ provider, state: 'error', message: '二维码已失效，请重新生成。' }));
        }
        const check = await providerQrCheck(provider, key, scope, env);
        if (check.state === 'confirmed') await saveOwnBinding(env, site, provider, check);
        const out = { provider, state: check.state };
        if (check.message) out.message = check.message;
        if (check.nickname) out.nickname = check.nickname;
        return respond(json(out));
      }
      // unlink
      let own = {};
      try { own = (await fetchOwnRows(env, site.id)) || {}; } catch (_) {}
      const row = own[provider];
      if (row) {
        const credential = await decryptWithAad(
          row.credential_ciphertext, row.credential_iv, site.id + ':' + provider, env);
        await upstreamLogout(provider, credential || '');
        await dbWrite(env, 'DELETE',
          'music_provider_links?site_user_id=eq.' + encodeURIComponent(site.id)
          + '&provider=eq.' + encodeURIComponent(provider));
      }
      return respond(json({ ok: true, provider }));
    }
  } catch (_) {
    return respond(providerError('操作没成功，请稍后再试。', 502));
  }
  return respond(providerError('接口不存在。', 404, 'NOT_FOUND'));
}

// ---- 凭证解析：自己绑定优先，其次共享（enabled + 试听/下载开关），最后匿名 ----
// purpose='preview'：共享兜底要求 allow_preview!==false（搜歌/试听共用）；
// purpose='download'：共享兜底要求 allow_download!==false。自己绑定的凭证
// 永远不受这两个开关影响。

async function resolveProviderCredentials(site, request, env, purpose = 'preview') {
  let own = {};
  let shared = {};
  try { own = (await fetchOwnRows(env, site.id)) || {}; } catch (_) {}
  try { shared = (await fetchSharedRows(env)) || {}; } catch (_) {}
  const result = {};
  for (const provider of MUSIC_PROVIDERS) {
    let resolved = null;
    if (provider === 'netease') {
      const session = readSession(request);
      if (session) resolved = { credential: session, via: 'own' };
      if (!resolved) {
        try {
          const link = await fetchNeteaseLinkRow(env, site.id);
          if (link.row) {
            const decrypted = await decryptNeteaseCookie(link.row, site.id, env);
            if (decrypted && decrypted.plaintext) {
              resolved = { credential: decrypted.plaintext, via: 'own' };
            }
          }
        } catch (_) {}
      }
    } else if (own[provider]) {
      const credential = await decryptWithAad(
        own[provider].credential_ciphertext, own[provider].credential_iv,
        site.id + ':' + provider, env);
      if (credential) resolved = { credential, via: 'own' };
    }
    if (!resolved && shared[provider] && shared[provider].enabled !== false
      && (purpose === 'download'
        ? shared[provider].allow_download !== false
        : shared[provider].allow_preview !== false)) {
      const credential = await decryptWithAad(
        shared[provider].credential_ciphertext, shared[provider].credential_iv,
        'shared:' + provider, env);
      if (credential) resolved = { credential, via: 'shared', sharedRow: shared[provider] };
    }
    result[provider] = resolved || { credential: '', via: 'anon' };
  }
  return result;
}

// ---- 五平台搜索映射 ----

function mapKugouSong(t) {
  const coverRaw = t.Image || (t.trans_param && t.trans_param.union_cover) || '';
  return {
    id: 'kugou:' + (t.FileHash || ''),
    name: t.OriSongName || t.SongName || '',
    artist: t.SingerName || '',
    album: t.AlbumName || '',
    duration: Number(t.Duration || 0),
    cover: coverRaw ? coverRaw.replace('{size}', '240') : '',
    source: 'kugou', sourceLabel: SOURCE_LABELS.kugou,
    quality: t.Bitrate ? t.Bitrate + 'k' : '',
    trial: false,
    vip: Number(t.Privilege || 0) > 0 || Number(t.PayType || 0) > 0,
    hash: t.FileHash || '',
  };
}

function mapQqSong(t) {
  const album = t.album || {};
  const file = t.file || {};
  const pay = t.pay || {};
  const mid = t.mid || t.songmid || '';
  return {
    id: 'qq:' + mid,
    name: t.name || t.title || '',
    artist: (t.singer || []).map(s => s && s.name).filter(Boolean).join(' / '),
    album: album.name || album.title || '',
    duration: Number(t.interval || 0),
    cover: album.mid ? 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + album.mid + '.jpg' : '',
    source: 'qq', sourceLabel: SOURCE_LABELS.qq,
    quality: file.size_320mp3 ? '320k' : (file.size_128mp3 ? '128k' : ''),
    trial: false,
    vip: Number(pay.pay_play || 0) > 0 || Number(pay.pay_month || 0) > 0,
    songmid: mid,
    mediaId: file.media_mid || '',
    freeSign: t.freeSign || '',
  };
}

function qishuiCover(item) {
  const display = item.display_info || {};
  const direct = display.cover_url || item.cover_url;
  if (direct && Array.isArray(direct.urls) && direct.urls[0] && direct.uri) {
    return direct.urls[0] + direct.uri;
  }
  const cards = display.card_items || [];
  for (const card of cards) {
    const cover = card && card.entity && card.entity.cover;
    const url = cover && (cover.url || cover.cover_url);
    if (url && Array.isArray(url.urls) && url.urls[0] && url.uri) return url.urls[0] + url.uri;
    if (typeof url === 'string' && url) return url;
  }
  return '';
}

function mapQishuiSong(t) {
  const base = t.base_info || {};
  const related = t.related_info || {};
  const commerce = t.commerce_info || {};
  return {
    id: 'qishui:' + (t.id || base.id || ''),
    name: base.name || t.name || '',
    artist: (related.artist_links || []).map(a => a && a.name).filter(Boolean).join(' / '),
    album: (related.album_link && related.album_link.name) || '',
    duration: Math.round((Number(base.duration_ms) || 0) / 1000),
    cover: qishuiCover(t),
    source: 'qishui', sourceLabel: SOURCE_LABELS.qishui,
    quality: '',
    trial: false,
    vip: Number(commerce.payment_type || 0) > 1,
  };
}

function mapBodianSong(t) {
  const payInfo = t.payInfo || {};
  const feeType = payInfo.feeType || {};
  const mp3 = (t.audios || []).filter(a => a && a.format === 'mp3')
    .map(a => Number(a.bitrate) || 0).sort((a, b) => b - a)[0];
  return {
    id: 'bodian:' + (t.id || ''),
    name: t.name || '',
    artist: t.artist || (t.artists || []).map(a => a && a.name).filter(Boolean).join(' / '),
    album: t.album || '',
    duration: Number(t.duration || 0),
    cover: t.albumPic || t.albumPic120 || '',
    source: 'bodian', sourceLabel: SOURCE_LABELS.bodian,
    quality: mp3 ? mp3 + 'k' : '',
    trial: String(payInfo.listen_fragment || '') === '1',
    vip: String(feeType.vip || '') === '1' && Number(payInfo.limitfree || 0) === 0,
  };
}

async function searchProvider(provider, keywords, credential) {
  if (provider === 'netease') {
    const songs = await handleSearch(keywords, 20, 0, credential || '');
    return songs.map(t => ({
      ...t, source: 'netease', sourceLabel: SOURCE_LABELS.netease,
      quality: t.quality || '', trial: !!t.trial, vip: !!t.vip || Number(t.fee) === 1,
    }));
  }
  if (provider === 'kugou') {
    const r = await musicGet('/api/kugou/search', { keywords, pagesize: 20 }, credential);
    const lists = r.body && r.body.data && r.body.data.lists;
    if (!Array.isArray(lists)) throw new Error('kugou search failed');
    return lists.map(mapKugouSong).filter(t => t.hash);
  }
  if (provider === 'qq') {
    const r = await musicGet('/api/qq/search',
      { keyword: keywords, type: 'song', page: 1, limit: 20 }, credential);
    const items = (r.body && (r.body.items || (r.body.data && r.body.data.items))) || null;
    if (!Array.isArray(items)) throw new Error('qq search failed');
    return items.map(mapQqSong).filter(t => t.songmid);
  }
  const r = await providerRequest(provider, 'search', { query: keywords, limit: 20, offset: 0 }, credential);
  if (!r.body || r.body.ok === false) throw new Error(provider + ' search failed');
  const data = r.body.data || {};
  if (provider === 'qishui') {
    const items = data.items || [];
    return items.map(mapQishuiSong).filter(t => t.id !== 'qishui:');
  }
  const items = data.resultList || [];
  return items.map(mapBodianSong).filter(t => t.id !== 'bodian:');
}

// 五平台聚合搜歌：每平台自己绑定优先、其次共享账号、都没有匿名尝试。
async function handleAggregateSearch(keywords, site, request, env) {
  const credentials = await resolveProviderCredentials(site, request, env, 'preview');
  const perProvider = await Promise.all(MUSIC_PROVIDERS.map(async provider => {
    const { credential, via, sharedRow } = credentials[provider];
    try {
      const songs = await searchProvider(provider, keywords, credential);
      if (via === 'shared') await bumpSharedUsage(env, sharedRow, 'usage_search');
      return {
        provider, via, ok: true,
        songs: songs.map(t => ({ ...t, via })),
      };
    } catch (_) {
      if (via === 'shared') await bumpSharedUsage(env, sharedRow, 'usage_search');
      return { provider, via, ok: false, songs: [] };
    }
  }));
  const out = [];
  const providers = perProvider.map(result => {
    result.songs.forEach(t => out.push(t));
    const entry = {
      source: result.provider, label: SOURCE_LABELS[result.provider],
      ok: result.ok, count: result.songs.length, via: result.via,
    };
    if (!result.ok) {
      entry.note = result.via === 'anon'
        ? '匿名搜索被平台拒绝，绑定账号后可用'
        : '这个平台暂时搜不了，请稍后再试';
    }
    return entry;
  });
  // 同名同歌手去重保留多来源：按歌名+歌手分组，组内多来源展开
  const groups = new Map();
  out.forEach(t => {
    const key = (t.name || '').trim().toLowerCase() + '|' + (t.artist || '').trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  });
  const songs = [];
  groups.forEach(list => { list.forEach((t, i) => songs.push({ ...t, altSources: list.length - 1, groupFirst: i === 0 })); });
  return { songs, providers };
}

// ---- 试听（/api/dl/preview）：只回试听用途地址，trial 如实标注 ----

function absolutizeMusicUrl(url) {
  const text = String(url || '');
  if (!text) return '';
  if (text.startsWith('/')) return MUSIC_BASE + text;
  return text;
}

async function fetchPreviewUrl(provider, body, credential) {
  const rawId = String(body.id || '');
  const bareId = rawId.includes(':') ? rawId.slice(rawId.indexOf(':') + 1) : rawId;
  if (provider === 'netease') {
    const r = await xeapi('/song/url/v1', { id: bareId, level: 'exhigh' }, credential, 8000);
    const d = r.body && r.body.data && r.body.data[0];
    if (!d || !d.url) return null;
    return { url: d.url, trial: !!d.freeTrialInfo, quality: d.br ? Math.round(d.br / 1000) + 'k' : '' };
  }
  if (provider === 'kugou') {
    const hash = String(body.hash || bareId || '');
    if (!hash) return null;
    const r = await musicGet('/api/kugou/song/url', { hash }, credential);
    const d = (r.body && r.body.data) || {};
    const url = d.url || d.play_url || d.playUrl || (r.body && r.body.url) || '';
    if (!url) return null;
    return {
      url, trial: !!(d.trial || d.is_trial || d.isTrial),
      quality: d.bitrate ? d.bitrate + 'k' : '',
    };
  }
  if (provider === 'qq') {
    const songmid = String(body.songmid || bareId || '');
    if (!songmid) return null;
    const params = { preview: 1 };
    if (body.mediaId) params.mediaId = String(body.mediaId);
    if (body.freeSign) params.freeSign = String(body.freeSign);
    // 上游 serverless 播放路由是 /getMusicPlay/<songmid>（music_play 只是内部操作名，
    // 直调会回 501）；QQ 会话按规范走 X-QQ-Session 头带裸 token。带会话取播放地址
    // 最慢可达数十秒，超时放宽到 45 秒。
    const qqToken = credential ? (parseCookieString(credential).qqmusic_session || '') : '';
    const r = await musicGet(
      '/api/qq/getMusicPlay/' + encodeURIComponent(songmid),
      params, credential, 45000,
      qqToken ? { 'X-QQ-Session': qqToken } : null,
    );
    const playUrl = r.body && r.body.data && r.body.data.playUrl;
    const entry = playUrl && (playUrl[songmid] || Object.values(playUrl)[0]);
    const url = entry && (entry.url || entry.preview);
    if (!url) return null;
    return { url, trial: !!(entry.preview || entry.trial), quality: entry.quality || '' };
  }
  const r = await providerRequest(provider, 'audio',
    { id: provider === 'bodian' && /^\d+$/.test(bareId) ? Number(bareId) : bareId, quality: 'standard' },
    credential);
  if (!r.body || r.body.ok === false) return null;
  const d = r.body.data || {};
  const url = absolutizeMusicUrl(d.url || d.playUrl || '');
  if (!url) return null;
  return {
    url,
    trial: !!(d.preview || d.trial || d.isTrial),
    quality: d.quality || '',
  };
}

async function handlePreview(site, request, env) {
  const respond = response => withCors(response, request);
  const body = await readRequestBody(request);
  const provider = String(body.provider || '');
  if (!isMusicProvider(provider)) {
    return respond(json({ ok: false, message: '不支持的音乐平台。' }, 400));
  }
  const id = String(body.id || '');
  if (!id || id.length > 200) {
    return respond(json({ ok: false, message: '缺少歌曲编号。' }, 400));
  }
  const credentials = await resolveProviderCredentials(site, request, env, 'preview');
  const { credential, via, sharedRow } = credentials[provider];
  let preview = null;
  try {
    preview = await fetchPreviewUrl(provider, body, credential);
  } catch (_) {
    preview = null;
  }
  if (via === 'shared') await bumpSharedUsage(env, sharedRow, 'usage_preview');
  if (!preview || !preview.url) {
    return respond(json({
      ok: false, source: provider, via,
      message: via === 'anon'
        ? '匿名拿不到这首歌的试听，绑定账号后再试。'
        : '这首歌暂时拿不到试听地址，换一首或稍后再试。',
    }));
  }
  return respond(json({
    ok: true, url: preview.url, trial: !!preview.trial,
    quality: preview.quality || '', source: provider, via,
  }));
}

// ---- 下载（/api/dl/download）：完整版地址，共享下载受 allow_download 开关管 ----
// 自己绑定的凭证永远不受开关影响；共享下载默认关闭，管理员打开后才放行。
// trial 片段不给下载（只试听）。成功且 via==='shared' 时记 usage_download。

async function handleDownload(site, request, env) {
  const respond = response => withCors(response, request);
  const body = await readRequestBody(request);
  const provider = String(body.provider || '');
  if (!isMusicProvider(provider)) {
    return respond(json({ ok: false, message: '不支持的音乐平台。' }, 400));
  }
  const id = String(body.id || '');
  if (!id || id.length > 200) {
    return respond(json({ ok: false, message: '缺少歌曲编号。' }, 400));
  }
  const credentials = await resolveProviderCredentials(site, request, env, 'download');
  const { credential, via, sharedRow } = credentials[provider];
  // 共享下载开关显式拦截：共享行存在且未明确放行下载时，拒绝借用共享账号
  // 下载。resolve 在 allow_download===false 时已不解析共享凭证；这里再按
  // 行显式拦截，避免匿名兜底把本该由开关管住的下载放过去。
  if (via !== 'own') {
    let shared = null;
    try {
      const rows = await fetchSharedRows(env);
      shared = rows && rows[provider];
    } catch (_) {}
    if (shared && shared.enabled !== false && shared.allow_download !== true) {
      return respond(json({
        ok: false, error: 'SHARED_DOWNLOAD_DISABLED',
        message: '管理员已关闭该平台的共享下载',
      }, 403));
    }
  }
  // 下载必须有账号凭证（自己绑定，或管理员放行下载的共享账号）：
  // 匿名兜底只供搜歌/试听，不能用来下载，否则开关关了也拦不住免费歌。
  if (via === 'anon') {
    return respond(json({
      ok: false, error: 'DOWNLOAD_LOGIN_REQUIRED',
      message: '下载需要先绑定自己的平台账号，或等管理员开启该平台的共享下载。',
    }, 403));
  }
  let preview = null;
  try {
    preview = await fetchPreviewUrl(provider, body, credential);
  } catch (_) {
    preview = null;
  }
  if (!preview || !preview.url) {
    return respond(json({
      ok: false, source: provider, via,
      message: via === 'anon'
        ? '匿名拿不到这首歌的完整版地址，绑定账号后再试。'
        : '这首歌暂时拿不到完整版地址，换一首或稍后再试。',
    }));
  }
  if (preview.trial) {
    return respond(json({
      ok: false, source: provider, via,
      message: '这首歌只有试听片段，不能下载完整版。',
    }));
  }
  if (via === 'shared') await bumpSharedUsage(env, sharedRow, 'usage_download');
  return respond(json({
    ok: true, url: preview.url, trial: false,
    quality: preview.quality || '', source: provider, via,
  }));
}


// ---- 我的歌单（/api/dl/my-playlists、/api/dl/my-playlist-tracks）----
// 只用自己绑定的账号凭证（via=own），绝不拿共享账号看别人的歌单。
// 网易云走既有 /api/dl/user/playlists + /api/dl/playlist/tracks，前端直用；
// 酷狗上游有 user/playlist 与 playlist/track/all；QQ 上游只有 user/playlist
// （歌单歌曲接口 serverless 未实现）；汽水/波点协议包无歌单操作，如实回不支持。

function pickList(body, paths) {
  for (const path of paths) {
    let cur = body;
    for (const key of path) cur = cur && typeof cur === 'object' ? cur[key] : null;
    if (Array.isArray(cur) && cur.length) return cur;
  }
  return [];
}

function mapKugouPlaylist(p) {
  const id = p.listid ?? p.listId ?? p.id ?? p.specialid ?? p.specialId ?? '';
  return {
    id: String(id),
    name: p.name || p.listname || p.specialname || p.title || '未命名歌单',
    cover: String(p.pic || p.imgurl || p.img || p.cover || '').replace('{size}', '240'),
    trackCount: Number(p.count ?? p.songcount ?? p.total ?? p.song_count ?? 0) || 0,
    kind: Number(p.type ?? p.list_type ?? 0) === 1 || p.is_like ? 'liked' : 'created',
    source: 'kugou', sourceLabel: SOURCE_LABELS.kugou,
  };
}

function mapQqPlaylist(p) {
  const id = p.dissid ?? p.tid ?? p.id ?? p.dirid ?? '';
  return {
    id: String(id),
    name: p.dissname || p.title || p.name || p.dirname || '未命名歌单',
    cover: p.diss_cover || p.picurl || p.logo || p.cover || '',
    trackCount: Number(p.songnum ?? p.song_count ?? p.total_song_num ?? p.count ?? 0) || 0,
    kind: p.is_like || Number(p.dirid ?? 0) === 201 ? 'liked' : 'created',
    source: 'qq', sourceLabel: SOURCE_LABELS.qq,
  };
}

async function handleMyPlaylists(site, request, env, url) {
  const provider = String(url.searchParams.get('provider') || '');
  if (!isMusicProvider(provider)) {
    return json({ ok: false, message: '不支持的音乐平台。' }, 400);
  }
  if (provider === 'netease') {
    return json({ ok: true, provider, via: 'existing', playlists: [],
      note: '网易云歌单走既有「我的歌单」入口。' });
  }
  if (provider === 'qishui' || provider === 'bodian') {
    return json({ ok: false, provider, unsupported: true,
      message: SOURCE_LABELS[provider] + '的接口暂时不支持查看歌单，搜歌试听不受影响。' });
  }
  const credentials = await resolveProviderCredentials(site, request, env);
  const { credential, via } = credentials[provider];
  if (via !== 'own' || !credential) {
    return json({ ok: false, provider, bound: false,
      message: '先在「我的音乐账号」里扫码绑定' + SOURCE_LABELS[provider] + '，再看自己的歌单。' });
  }
  try {
    if (provider === 'kugou') {
      const r = await musicGet('/api/kugou/user/playlist', { page: 1, pagesize: 100 }, credential);
      const lists = pickList(r.body, [['data', 'lists'], ['data', 'list'], ['data', 'info'], ['data'], ['lists']]);
      const playlists = lists.map(mapKugouPlaylist).filter(p => p.id);
      if (!playlists.length) throw new Error('empty');
      return json({ ok: true, provider, playlists });
    }
    const r = await musicGet('/api/qq/user/playlist', {}, credential);
    const body = r.body || {};
    const created = pickList(body, [['data', 'created'], ['created'], ['data', 'mymusic'], ['mymusic']]);
    const collected = pickList(body, [['data', 'collected'], ['collected'], ['data', 'collect'], ['collect']]);
    const flat = pickList(body, [['data', 'list'], ['data', 'playlists'], ['list'], ['playlists']]);
    const playlists = [
      ...created.map(p => ({ ...mapQqPlaylist(p), kind: mapQqPlaylist(p).kind === 'liked' ? 'liked' : 'created' })),
      ...collected.map(p => ({ ...mapQqPlaylist(p), kind: 'collected' })),
      ...(created.length || collected.length ? [] : flat.map(mapQqPlaylist)),
    ].filter(p => p.id);
    if (!playlists.length) throw new Error('empty');
    return json({ ok: true, provider, playlists,
      note: 'QQ音乐歌单歌曲接口暂未接入，先能看歌单列表。' });
  } catch (_) {
    return json({ ok: false, provider,
      message: SOURCE_LABELS[provider] + '歌单读取失败，绑定可能已失效，重新扫码绑定后再试。' });
  }
}

async function handleMyPlaylistTracks(site, request, env, url) {
  const provider = String(url.searchParams.get('provider') || '');
  const id = String(url.searchParams.get('id') || '').slice(0, 100);
  if (!isMusicProvider(provider) || !id) {
    return json({ ok: false, message: '缺少歌单编号。' }, 400);
  }
  if (provider !== 'kugou') {
    return json({ ok: false, provider, unsupported: true,
      message: provider === 'qq'
        ? 'QQ音乐歌单歌曲接口暂未接入，先能看歌单列表。'
        : SOURCE_LABELS[provider] + '歌单走既有入口或暂不支持。' });
  }
  const credentials = await resolveProviderCredentials(site, request, env);
  const { credential, via } = credentials[provider];
  if (via !== 'own' || !credential) {
    return json({ ok: false, provider, bound: false,
      message: '先扫码绑定酷狗，再看自己的歌单。' });
  }
  try {
    const r = await musicGet('/api/kugou/playlist/track/all',
      { id, page: 1, pagesize: 300 }, credential, 15000);
    const lists = pickList(r.body, [['data', 'songs'], ['data', 'lists'], ['data', 'info'], ['data'], ['songs']]);
    const songs = lists.map(t => mapKugouSong({
      FileHash: t.hash || t.FileHash || t.filehash || '',
      OriSongName: t.name || t.OriSongName || t.songname || '',
      SingerName: t.singername || t.SingerName || t.author_name || '',
      AlbumName: t.albumname || t.AlbumName || '',
      Duration: t.timelen ? Math.round(Number(t.timelen) / 1000) : (t.Duration || t.duration || 0),
      Image: t.cover || t.Image || t.imgurl || '',
      Bitrate: t.bitrate || t.Bitrate || 0,
      Privilege: t.privilege || t.Privilege || 0,
    })).filter(t => t.hash);
    if (!songs.length) throw new Error('empty');
    return json({ ok: true, provider, songs: songs.map(t => ({ ...t, via: 'own' })) });
  } catch (_) {
    return json({ ok: false, provider,
      message: '酷狗歌单歌曲读取失败，绑定可能已失效，重新扫码绑定后再试。' });
  }
}

// ---------------------------------------------------------------- song url (ported, budgeted for Workers)

const NETEASE_QUALITY_CANDIDATES = [
{ level: 'jymaster', br: 1999000, label: '超清母带', svip: true},
{ level: 'hires', br: 1999000, label: '高清臻音'},
{ level: 'lossless', br: 1411000, label: '无损'},
{ level: 'exhigh', br: 999000, label: '极高'},
{ level: 'standard', br: 128000, label: '标准'},
];

function normalizeQualityPreference(value) {
const raw = String(value || '').toLowerCase().trim();
if (['jymaster', 'master', 'studio', 'svip'].includes(raw)) return 'jymaster';
if (['hires', 'hi-res', 'highres', 'zhenyin', 'spatial'].includes(raw)) return 'hires';
if (['lossless', 'flac', 'sq'].includes(raw)) return 'lossless';
if (['exhigh', 'high', '320', '320k', 'hq'].includes(raw)) return 'exhigh';
if (['standard', 'normal', '128', '128k', 'std'].includes(raw)) return 'standard';
return 'hires';
}

function qualityCandidatesFrom(target, candidates) {
target = normalizeQualityPreference(target);
let start = candidates.findIndex(item => item.level === target);
if (start < 0) start = 0;
return candidates.slice(start);
}

function playbackRestriction(provider, category, message, action, extra) {
return { provider, category, action: action || '', message,...(extra || {})};
}

function classifyNeteasePlaybackRestriction(lastData, loginInfo) {
const loggedIn =!!(loginInfo && loginInfo.loggedIn);
const vipReady =!!(loginInfo && (loginInfo.isVip || loginInfo.isSvip || loginInfo.vipLevel === 'vip' || loginInfo.vipLevel === 'svip' || Number(loginInfo.vipType || 0) > 0));
const fee = Number(lastData && lastData.fee);
const code = Number(lastData && lastData.code);
const freeTrial = lastData && lastData.freeTrialInfo;
if (freeTrial) return playbackRestriction('netease', 'trial_only', '网易云仅返回试听片段，完整播放需要会员或购买', 'upgrade', { code, fee});
// radio-web 二期修复: 上游明确 404/403 (无地址、无试听) 是「这首歌拿不到」而非「未登录」——
// 实测游客态下大量曲目 (屋顶/晴天/稻香/麻雀等) 经 XEAPI 返回 code=404, 旧顺序先判
// !loggedIn 会把它们全误标 login_required, 触发渲染层自动弹登录框。404 判定必须在登录判定之前。
if (code === 404 || code === 403) return playbackRestriction('netease', 'copyright_unavailable', '网易云没有返回这首歌的播放地址，多为版权下架或地区限制', 'switch_source', { code, fee});
if (!loggedIn) return playbackRestriction('netease', 'login_required', '网易云需要登录后尝试获取完整播放地址', 'login', { code, fee});
if (fee === 1) {
if (vipReady) return playbackRestriction('netease', 'copyright_unavailable', '当前会员状态下仍未取得可播放地址，已尝试在网易云内匹配同一录音版本', 'switch_source', { code, fee});
return playbackRestriction('netease', 'vip_required', '网易云歌曲需要 VIP 权限，当前无法获取完整播放地址', 'upgrade', { code, fee});
}
if (fee === 4) return playbackRestriction('netease', 'paid_required', '网易云歌曲需要单曲、专辑购买或更高权限', 'purchase', { code, fee});
if (fee === 8) return playbackRestriction('netease', 'copyright_unavailable', '当前网易云版本没有返回完整音源，已尝试匹配站内同一录音版本', 'switch_source', { code, fee});
return playbackRestriction('netease', 'url_unavailable', '网易云没有返回可播放地址，可能是版权、会员或地区限制', loggedIn? 'switch_source': 'login', { code, fee});
}

function audioProbeMagic(bytes) {
if (!bytes ||!bytes.length) return '';
const ascii = (from, to) => { try { return new TextDecoder('ascii').decode(bytes.subarray(from, to));} catch (_) { return '';}};
if (bytes.length >= 3 && ascii(0, 3) === 'ID3') return 'mp3-id3';
if (bytes.length >= 4 && ascii(0, 4) === 'fLaC') return 'flac';
if (bytes.length >= 4 && ascii(0, 4) === 'OggS') return 'ogg';
if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wave';
if (bytes.length >= 12 && ascii(4, 8) === 'ftyp') return 'mp4';
const scan = Math.min(bytes.length - 1, 2048);
for (let i = 0; i < scan; i++) {
if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) return 'mpeg-frame';
}
return '';
}

// 轻量探测: 只读前 8KB 判断是否为真实音频 (与上游 probePlaybackAudioUrl 同判定: >=512B + magic + 非文本类型)
async function probePlaybackAudioUrl(audioUrl, timeoutMs = 2500) {
try {
const resp = await fetch(audioUrl, {
headers: { 'user-agent': UA, referer: 'https://music.163.com/', range: 'bytes=0-8191'},
signal: AbortSignal.timeout(timeoutMs),
});
const status = resp.status;
const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
let sample = new Uint8Array(0);
if (resp.body && (status === 200 || status === 206)) {
const reader = resp.body.getReader();
const chunks = [];
let bytes = 0;
try {
while (bytes < 8192) {
const chunk = await reader.read();
if (chunk.done) break;
chunks.push(chunk.value);
bytes += chunk.value.length;
}
} finally {
try { await reader.cancel();} catch (_) {}
}
sample = new Uint8Array(bytes);
let at = 0;
for (const c of chunks) { sample.set(c, at); at += c.length;}
} else if (resp.body) {
try { await resp.body.cancel();} catch (_) {}
}
const magic = audioProbeMagic(sample);
const contentLooksText = /text\/html|application\/(json|xml)|text\/plain/.test(contentType);
return { ok: (status === 200 || status === 206) && sample.length >= 512 &&!contentLooksText &&!!magic, status, bytes: sample.length, magic};
} catch (err) {
return { ok: false, status: 0, reason: err && err.name === 'TimeoutError'? 'timeout': 'network'};
}
}

async function resolveNeteaseDirectSongUrl(id, loginInfo, qualityPreference, cookieStr) {
const requestedQuality = normalizeQualityPreference(qualityPreference);
const svipReady =!!(loginInfo && loginInfo.loggedIn && (loginInfo.vipLevel === 'svip' || loginInfo.isSvip));
const qualities = qualityCandidatesFrom(requestedQuality, NETEASE_QUALITY_CANDIDATES)
.filter(q =>!q.svip || svipReady)
.slice(0, 3); // Workers 预算: 最多试 3 档 (上游桌面版试全部 5 档)
let trialFallback = null;
let lastData = null;
let lastError = null;
const probeFailures = [];
for (const q of qualities) {
try {
const result = await xeapi('/song/url/v1', { id, level: q.level}, cookieStr, 6000);
const d = result.body && result.body.data && result.body.data[0];
if (d) lastData = d;
// radio-web 二期修复: 上游对该曲明确返回 404 (无 url、无试听信息) 时, 其余音质档
// 实测均为同一 404 (standard/exhigh/hires 已逐档核验), 不再逐档重试, 直接进同曲匹配,
// 把单曲解析耗时从约 5-11 秒压下来。
if (d && Number(d.code) === 404 && !d.url && !d.freeTrialInfo) break;
const url = d && d.url;
const freeTrial = d && d.freeTrialInfo;
let probe = null;
if (url) {
probe = await probePlaybackAudioUrl(url);
if (!probe.ok) { probeFailures.push(q.level + ':' + (probe.status || probe.reason || 'invalid-audio')); continue;}
}
if (url &&!freeTrial && probe && probe.ok) {
return { provider: 'netease', source: 'netease', url, trial: false, playable: true, level: q.level, quality: q.label, br: d.br, requestedQuality, probeStatus: probe.status, probeBytes: probe.bytes, probeMagic: probe.magic};
}
if (url && freeTrial && probe && probe.ok &&!trialFallback) {
trialFallback = { provider: 'netease', source: 'netease', url, trial: true, playable: true, level: q.level, quality: q.label, br: d.br, requestedQuality, trialInfo: freeTrial, restriction: classifyNeteasePlaybackRestriction(d, loginInfo), probeStatus: probe.status, probeBytes: probe.bytes, probeMagic: probe.magic};
}
} catch (err) {
lastError = err;
}
}
if (trialFallback) return trialFallback;
const restriction = classifyNeteasePlaybackRestriction(lastData, loginInfo);
return {
provider: 'netease', source: 'netease', url: null, trial: false, playable: false,
reason: restriction.category, message: restriction.message, restriction,
lastCode: lastData && lastData.code, fee: lastData && lastData.fee,
error: lastError && lastError.message, probeFailures: probeFailures.slice(0, 12), requestedQuality,
};
}

// 同曲匹配 (简化版): cloudsearch 候选 + 名称/歌手/时长打分; 上游还有指纹与官方推荐通道, 一期从略
function matchText(value) {
return String(value || '').normalize('NFKC').toLowerCase()
.replace(/[（(\]]*[）)】\]]/g, '')
.replace(/[\s·・\-—_.,，。:：'"“”‘’/\\|!?！？]+/g, '');
}

async function resolveNeteaseSameTrackPlayback(id, loginInfo, qualityPreference, hints, cookieStr) {
const name = String(hints.name || '').trim();
const artist = String(hints.artist || '').trim();
if (!name ||!artist) return null;
const excluded = new Set(String(hints.excludeIds || '').split(',').map(v => v.trim()).filter(Boolean));
excluded.add(String(id || ''));
let rawSongs = [];
try {
const r = await xeapi('/cloudsearch', { keywords: `${name} ${artist}`, limit: 12, offset: 0}, cookieStr, 6000);
rawSongs = (r.body && r.body.result && r.body.result.songs) || [];
} catch (_) { return null;}
const wantName = matchText(name);
const wantArtists = new Set(artist.split(/[/、,，&]/).map(matchText).filter(Boolean));
const wantDuration = Number(hints.duration) || 0;
const candidates = [];
for (const raw of rawSongs) {
const song = mapSongRecord(raw);
if (!song.id || excluded.has(String(song.id))) continue;
let score = 0;
if (matchText(song.name) === wantName) score += 50;
else if (matchText(song.name).includes(wantName) || wantName.includes(matchText(song.name))) score += 20;
const candArtists = new Set(String(song.artist || '').split(' / ').map(matchText).filter(Boolean));
let artistHit = 0;
wantArtists.forEach(a => { if (candArtists.has(a)) artistHit += 1;});
score += artistHit * 25;
const candDuration = Number(song.duration) || 0;
if (wantDuration && candDuration) {
const diff = Math.abs(candDuration - (wantDuration < 10000? wantDuration * 1000: wantDuration));
if (diff <= 3000) score += 15; else if (diff <= 8000) score += 5; else score -= 10;
}
if (score >= 70) candidates.push({ song, score});
}
candidates.sort((a, b) => b.score - a.score);
const triedIds = [...excluded];
for (const candidate of candidates.slice(0, 3)) {
triedIds.push(String(candidate.song.id));
try {
const playback = await resolveNeteaseDirectSongUrl(candidate.song.id, loginInfo, qualityPreference, cookieStr);
if (playback && playback.url &&!playback.trial) {
return { candidate: {...candidate, fingerprintMatches: 0, officialRecommendation: false}, playback, triedIds};
}
} catch (_) {}
}
return null;
}

async function handleSongUrl(id, loginInfo, qualityPreference, matchHints, cookieStr) {
const hints = matchHints || {};
let direct = null;
if (!hints.skipDirect) {
direct = await resolveNeteaseDirectSongUrl(id, loginInfo, qualityPreference, cookieStr);
} else {
const restriction = playbackRestriction('netease', 'url_unavailable', '正在继续尝试网易云站内的其它同曲版本', 'retry', { code: 'NETEASE_DIRECT_SKIPPED_AFTER_MATCH_FAILURE'});
direct = { provider: 'netease', source: 'netease', url: null, trial: false, playable: false, reason: restriction.category, message: restriction.message, restriction, error: 'NETEASE_DIRECT_SKIPPED_AFTER_MATCH_FAILURE'};
}
if (direct && direct.url &&!direct.trial) return direct;
const sourceMatchAttempted =!!(String(hints.name || '').trim() && String(hints.artist || '').trim());
const matched = await resolveNeteaseSameTrackPlayback(id, loginInfo, qualityPreference, hints, cookieStr);
if (!matched) return {...direct, sourceMatchAttempted};
return {
...matched.playback,
provider: 'netease',
source: 'netease-same-track',
sourceMatch: true,
matchKind: 'netease_same_track_metadata',
matchedFromId: String(id || ''),
requestedSongId: String(id || ''),
resolvedNeteaseId: String(matched.candidate.song.id || ''),
resolvedSongId: String(matched.candidate.song.id || ''),
matchedSong: matched.candidate.song,
matchScore: Math.round(matched.candidate.score || 0),
fingerprintMatches: 0,
sourceMatchTriedIds: matched.triedIds || [String(matched.candidate.song.id || '')],
originalRestriction: (direct && direct.restriction) || null,
};
}

// ---------------------------------------------------------------- playlists

async function fetchPlaylistDetailMeta(id, cookieStr) {
const detail = await xeapi('/playlist/detail', { id, s: 0}, cookieStr);
const pl = (detail.body && detail.body.playlist) || {};
return { playlistMeta: mapNeteasePlaylistMeta(pl, id), tracks: Array.isArray(pl.tracks)? pl.tracks: [], trackIds: Array.isArray(pl.trackIds)? pl.trackIds.map(t => t && (t.id || t.songId || t.trackId)).filter(Boolean): []};
}

async function fetchNeteasePlaylistTracksPage(id, limit, offset, cookieStr) {
limit = Math.max(1, Math.min(200, parseInt(limit || '48', 10) || 48));
offset = Math.max(0, parseInt(offset || '0', 10) || 0);
let rawTracks = [];
let playlistMeta = { id, name: '', cover: '', trackCount: 0};
let total = 0;
let requestedCount = 0;
try {
const index = await fetchPlaylistDetailMeta(id, cookieStr);
if (index.trackIds && index.trackIds.length) {
playlistMeta = index.playlistMeta || playlistMeta;
total = index.trackIds.length;
const pageIds = index.trackIds.slice(offset, offset + limit);
requestedCount = pageIds.length;
if (pageIds.length) {
const detail = await xeapi('/song/detail', { ids: pageIds.join(',')}, cookieStr);
const rows = (detail.body && (detail.body.songs || detail.body.tracks)) || [];
const byId = new Map(rows.map(track => [String(track && track.id || ''), track]));
rawTracks = pageIds.map(trackId => byId.get(String(trackId))).filter(Boolean);
}
}
} catch (_) {}
if (!requestedCount &&!rawTracks.length) {
try {
const page = await xeapi('/playlist/track/all', { id, limit, offset}, cookieStr);
const body = page.body || {};
rawTracks = body.songs || body.tracks || [];
requestedCount = rawTracks.length;
total = Number(body.total || body.count || body.songCount || body.trackCount || 0) || 0;
} catch (_) {}
}
if (!rawTracks.length &&!requestedCount) {
try {
const detail = await fetchPlaylistDetailMeta(id, cookieStr);
playlistMeta = detail.playlistMeta || playlistMeta;
total = Math.max(total, Number(playlistMeta.trackCount || 0) || 0);
rawTracks = (detail.tracks || []).slice(offset, offset + limit);
} catch (_) {}
}
if (!playlistMeta.trackCount && total) playlistMeta.trackCount = total;
const nextOffset = offset + Math.max(requestedCount, rawTracks.length);
return { playlistMeta, rawTracks, total, offset, limit, nextOffset, hasMore: total? nextOffset < total: rawTracks.length >= limit};
}

async function fetchAllNeteasePlaylistTracks(id, cookieStr) {
let playlistMeta = { id, name: '', cover: '', trackCount: 0};
let detailTracks = [];
try {
const detail = await fetchPlaylistDetailMeta(id, cookieStr);
playlistMeta = detail.playlistMeta || playlistMeta;
detailTracks = detail.tracks || [];
} catch (_) {}
const rawTracks = [];
const seen = new Set();
const expectedTotal = Number(playlistMeta.trackCount || 0) || 0;
let offset = 0;
for (let page = 0; page < 20; page += 1) {
try {
const all = await xeapi('/playlist/track/all', { id, limit: 500, offset}, cookieStr, 12000);
const body = all.body || {};
const rows = body.songs || body.tracks || [];
let added = 0;
for (const track of rows) {
const key = String(track && track.id || '');
if (!key || seen.has(key)) continue;
seen.add(key);
rawTracks.push(track);
added += 1;
}
if (!rows.length ||!added) break;
if (expectedTotal && rawTracks.length >= expectedTotal) break;
if (!expectedTotal && rows.length < 500) break;
offset += 500;
} catch (_) { break;}
}
if (!rawTracks.length && detailTracks.length) rawTracks.push(...detailTracks);
return { playlistMeta, rawTracks};
}

async function fetchNeteaseUserPlaylistsPage(uid, limit, offset, cookieStr) {
limit = Math.max(1, Math.min(200, parseInt(limit || '48', 10) || 48));
offset = Math.max(0, parseInt(offset || '0', 10) || 0);
const r = await xeapi('/user/playlist', { uid, limit, offset}, cookieStr);
const body = r.body || {};
const playlists = Array.isArray(body.playlist)? body.playlist: [];
const total = Math.max(Number(body.total || body.count || 0) || 0, offset + playlists.length);
const nextOffset = offset + playlists.length;
return { playlists, total, offset, limit, nextOffset, hasMore: total? nextOffset < total: playlists.length >= limit};
}

async function fetchAllNeteaseUserPlaylists(uid, maxItems, cookieStr) {
const playlists = [];
const seen = new Set();
let offset = 0;
for (let page = 0; page < 20; page += 1) {
const r = await xeapi('/user/playlist', { uid, limit: 200, offset}, cookieStr);
const body = r.body || {};
const raw = Array.isArray(body.playlist)? body.playlist: [];
for (const pl of raw) {
const pid = String(pl && pl.id || '').trim();
if (!pid || seen.has(pid)) continue;
seen.add(pid);
playlists.push(pl);
}
if (maxItems && playlists.length >= maxItems) break;
if (!raw.length || raw.length < 200) break;
offset += 200;
}
return maxItems? playlists.slice(0, maxItems): playlists;
}

// ---------------------------------------------------------------- discover home

async function handleDiscoverHome(cookieStr) {
const info = await getLoginInfo(cookieStr);
const loggedIn =!!(info && info.loggedIn);
if (!loggedIn) {
return { loggedIn: false, user: null, dailySongs: [], dailySongTotal: 0, dailySongsComplete: true, playlists: [], podcasts: [], mode: 'starter', updatedAt: Date.now()};
}
const settle = p => p.then(v => ({ ok: true, v})).catch(() => ({ ok: false, v: null}));
const [pers, resource, songs] = await Promise.all([
settle(xeapi('/personalized', { limit: 8}, cookieStr)),
settle(xeapi('/recommend/resource', {}, cookieStr)),
settle(xeapi('/recommend/songs', {}, cookieStr)),
]);
const personalizedBody = (pers.ok && pers.v && pers.v.body) || {};
const publicPlaylists = (personalizedBody.result || personalizedBody.data || [])
.map(pl => mapDiscoverPlaylist(pl, '推荐歌单')).filter(pl => pl.id && pl.name).slice(0, 8);
let privatePlaylists = [];
if (resource.ok && resource.v) {
const body = resource.v.body || {};
const raw = body.recommend || body.data || [];
privatePlaylists = (Array.isArray(raw)? raw: []).map(pl => mapDiscoverPlaylist(pl, '私人推荐')).filter(pl => pl.id && pl.name).slice(0, 6);
}
let dailySongs = [];
if (songs.ok && songs.v) {
const body = songs.v.body || {};
const raw = (body.data && (body.data.dailySongs || body.data.recommend)) || body.recommend || [];
dailySongs = (Array.isArray(raw)? raw: []).map(mapSongRecord).filter(song => song && song.id && song.name);
}
return {
loggedIn,
user: { userId: info.userId, nickname: info.nickname || '', avatar: info.avatar || ''},
dailySongs,
dailySongTotal: dailySongs.length,
dailySongsComplete: true,
playlists: privatePlaylists.concat(publicPlaylists).slice(0, 10),
podcasts: [],
updatedAt: Date.now(),
};
}

// ---------------------------------------------------------------- lyric

function lyricNodeText(body, key) {
return body && body[key] && typeof body[key].lyric === 'string'? body[key].lyric: '';
}

async function handleLyric(id, cookieStr) {
// XEAPI 现网仅开放 /lyric/new (上游服务端还会并 /lyric 老接口合并, 一期以 new 为准)
const nr = await xeapi('/lyric/new', { id}, cookieStr);
const body = nr.body || {};
return {
lyric: lyricNodeText(body, 'lrc'),
tlyric: lyricNodeText(body, 'tlyric'),
yrc: lyricNodeText(body, 'yrc'),
ytlrc: lyricNodeText(body, 'ytlrc'),
romalrc: lyricNodeText(body, 'romalrc'),
yromalrc: lyricNodeText(body, 'yromalrc'),
source: 'lyric_new',
};
}

// ---------------------------------------------------------------- album

async function handleNeteaseAlbumDetail(id, limit, cookieStr) {
  const albumId = String(id || '').trim();
  const num = Math.max(10, Math.min(120, parseInt(limit || '80', 10) || 80));
  if (!albumId) return { provider: 'netease', error: 'MISSING_ALBUM_ID', album: null, songs: [] };
  const result = await xeapi('/album', { id: albumId }, cookieStr);
  const body = result.body || {};
  const info = body.album || (body.data && (body.data.album || body.data)) || {};
  const rawSongs = Array.isArray(body.songs) ? body.songs : (Array.isArray(info.songs) ? info.songs : []);
  const artists = mapArtists(info.artists || info.ar || []);
  const songs = rawSongs.slice(0, num).map(mapSongRecord).filter(song => song && song.id);
  return {
    provider: 'netease',
    album: {
      provider: 'netease',
      id: info.id || albumId,
      albumId: info.id || albumId,
      name: info.name || '',
      artist: artists.map(a => a.name).join(' / ') || (info.artist && info.artist.name) || (songs[0] && songs[0].artist) || '',
      artists,
      cover: info.picUrl || info.coverUrl || '',
      releaseDate: info.publishTime || info.publishTime === 0 ? info.publishTime : '',
      trackCount: Number(info.size || info.trackCount || rawSongs.length) || songs.length,
    },
    songs,
    total: Number(info.size || info.trackCount || rawSongs.length) || songs.length,
  };
}

function normalizeApiCode(payload) {
  const body = payload && (payload.body || payload);
  return Number((body && body.code) || (body && body.body && body.body.code) || (payload && payload.status) || 0);
}

// ---------------------------------------------------------------- media proxies

const COVER_HOST_SUFFIXES = ['126.net', '163.com', 'gtimg.cn', 'qq.com'];
const AUDIO_HOST_SUFFIXES = ['126.net', '127.net', '163.com'];

function hostAllowed(hostname, suffixes) {
  const host = String(hostname || '').toLowerCase();
  return suffixes.some(suffix => host === suffix || host.endsWith('.' + suffix));
}

function audioContentTypeForUrl(audioUrl, upstreamType) {
  let pathname = '';
  try { pathname = new URL(audioUrl).pathname.toLowerCase(); } catch (_) {}
  if (/\.flac$/.test(pathname)) return 'audio/flac';
  if (/\.mp3$/.test(pathname)) return 'audio/mpeg';
  if (/\.(m4a|mp4)$/.test(pathname)) return 'audio/mp4';
  if (/\.ogg$/.test(pathname)) return 'audio/ogg';
  if (/\.wav$/.test(pathname)) return 'audio/wav';
  return upstreamType || 'audio/mpeg';
}

async function handleCoverProxy(target) {
  if (!target || !/^https?:\/\//i.test(target)) return new Response('Invalid cover url', { status: 400, headers: { 'access-control-allow-origin': '*' } });
  let parsed;
  try { parsed = new URL(target); } catch (_) { return new Response('Invalid cover url', { status: 400 }); }
  if (!hostAllowed(parsed.hostname, COVER_HOST_SUFFIXES)) return new Response('Cover host not allowed', { status: 403 });
  const resp = await fetch(parsed.toString(), { headers: { 'user-agent': UA, referer: 'https://music.163.com/' } });
  const headers = {
    'content-type': resp.headers.get('content-type') || 'image/jpeg',
    'access-control-allow-origin': '*',
    'cross-origin-resource-policy': 'cross-origin',
    'cache-control': 'public, max-age=86400',
  };
  const cl = resp.headers.get('content-length');
  if (cl) headers['content-length'] = cl;
  return new Response(resp.body, { status: resp.status, headers });
}

async function handleAudioProxy(request, target) {
  if (!target) return new Response('Missing url', { status: 400 });
  if (target.includes('#auth=')) return new Response('Decrypted audio source is not available on web', { status: 400 });
  let parsed;
  try { parsed = new URL(target); } catch (_) { return new Response('Invalid audio url', { status: 400 }); }
  if (!/^https?:$/.test(parsed.protocol) || !hostAllowed(parsed.hostname, AUDIO_HOST_SUFFIXES)) {
    return new Response('Audio host not allowed', { status: 403 });
  }
  const headers = { 'user-agent': UA, referer: 'https://music.163.com/' };
  const range = request.headers.get('range');
  if (range) headers.range = range;
  const up = await fetch(parsed.toString(), { headers });
  const out = {
    'content-type': audioContentTypeForUrl(target, up.headers.get('content-type')),
    'access-control-allow-origin': '*',
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
  };
  const cl = up.headers.get('content-length'); if (cl) out['content-length'] = cl;
  const cr = up.headers.get('content-range'); if (cr) out['content-range'] = cr;
  return new Response(up.body, { status: up.status, headers: out });
}

// ---------------------------------------------------------------- cut providers / stubs

function providerUnavailable(pn) {
  const provider = pn.startsWith('/api/qq/') || pn === '/api/qq' ? 'qq'
    : pn.startsWith('/api/kugou/') ? 'kugou'
    : pn.startsWith('/api/qishui/') ? 'qishui' : 'spotify';
  const base = { provider, error: 'PROVIDER_NOT_AVAILABLE_ON_WEB', message: '该音源暂未开放' };
  if (pn.endsWith('/search')) return json({ ...base, songs: [], podcasts: [] });
  if (pn.endsWith('/user/playlists')) return json({ ...base, loggedIn: false, playlists: [] });
  if (pn.endsWith('/playlist/tracks')) return json({ ...base, playlist: null, tracks: [] });
  if (pn.endsWith('/song/url')) return json({ ...base, url: null, trial: false, playable: false, reason: 'provider_unavailable' });
  if (pn.endsWith('/lyric')) return json({ ...base, lyric: '', tlyric: '', yrc: '' });
  if (pn.endsWith('/login/status') || pn.endsWith('/status')) return json({ ...base, loggedIn: false });
  if (pn.endsWith('/logout')) return json({ ok: true });
  if (pn.endsWith('/song/like/check')) return json({ ...base, loggedIn: false, liked: {}, ids: [] });
  if (pn.endsWith('/recommendations')) return json({ ...base, playlists: [], songs: [] });
  if (pn.endsWith('/feed')) return json({ ...base, songs: [], items: [] });
  return json(base);
}

// ---------------------------------------------------------------- API router

async function handleApi(request, url, env) {
  let pn = url.pathname;
  const q = url.searchParams;
  const cookieStr = readSession(request);

  // ---- site login proxy: /api/dl/site-login & /api/dl/site-refresh ----
  // 下载页本站登录走同源代理（登录前还没有本站 token，必须放在门禁之前）。
  if (pn === '/api/dl/site-login' || pn === '/api/dl/site-refresh') {
    if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    return await proxySiteAuth(pn, request);
  }

  // ---- App 浏览器授权：/api/dl/authorize 与 /api/dl/authorize/exchange ----
  // exchange 不要求 Bearer（code+verifier 本身就是凭证），必须放在 /api/dl 门禁之前。
  if (pn === '/api/dl/authorize') {
    return await handleAppAuthorize(request, env);
  }
  if (pn === '/api/dl/authorize/exchange') {
    return await handleAppAuthorizeExchange(request, env);
  }

  // ---- 共享账号管理: /api/shared/*（管理员，CORS 限 admin/qianzhi 两源）----
  if (pn === '/api/shared' || pn.startsWith('/api/shared/')) {
    return await handleShared(request, url, env);
  }

  // ---- music download gate: /api/dl/* 先验本站账号，再把路径改写回 /api/* ----
  // 只拦截 /api/dl 前缀；Mineradio 主站 /api/* 原样走下面各分支，不受影响。
  // 网易云 Cookie 逻辑不变：本站通过后仍需第二步网易云扫码登录。
  if (pn === '/api/dl' || pn.startsWith('/api/dl/')) {
    if (request.method === 'OPTIONS'
      && (pn.startsWith('/api/dl/providers/') || pn === '/api/dl/preview' || pn === '/api/dl/download')) {
      return withCors(new Response(null, { status: 204 }), request);
    }
    const site = await requireSiteAuth(request);
    if (!site) return json({ error: 'SITE_LOGIN_REQUIRED', siteLoggedIn: false }, 401);
    if (pn === '/api/dl/log-download') {
      if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
      return await proxyLogDownload(site, request);
    }
    if (pn === '/api/dl/log-app-click') {
      if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
      return await proxyLogAppClick(site, request);
    }
    // ---- netease cross-device sync: /api/dl/netease/*（门禁内，改写回 /api/* 之前截获）----
    if (pn === '/api/dl/netease/link') {
      if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
      return await handleNeteaseLink(site, request, env);
    }
    if (pn === '/api/dl/netease/status') {
      if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
      return await handleNeteaseStatus(site, env);
    }
    if (pn === '/api/dl/netease/restore') {
      if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
      return await handleNeteaseRestore(site, request, env);
    }
    if (pn === '/api/dl/netease/unlink') {
      if (request.method !== 'DELETE') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
      return await handleNeteaseUnlink(site, request, env);
    }
    if (pn === '/api/dl/netease/logout-local') {
      if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
      return handleNeteaseLogoutLocal(request);
    }
    if (pn === '/api/dl/aggregate-search') {
      const kw = (url.searchParams.get('keywords') || '').trim().slice(0, 100);
      if (!kw) return json({ songs: [], providers: [] });
      return json(await handleAggregateSearch(kw, site, request, env));
    }
    if (pn === '/api/dl/providers/status' || pn.startsWith('/api/dl/providers/qr/')
      || pn === '/api/dl/providers/unlink') {
      return await handleOwnProviders(site, request, env, pn);
    }
    if (pn === '/api/dl/preview') {
      if (request.method !== 'POST') return json({ ok: false, message: '请求方式不对。' }, 405);
      return await handlePreview(site, request, env);
    }
    if (pn === '/api/dl/download') {
      if (request.method !== 'POST') return json({ ok: false, message: '请求方式不对。' }, 405);
      return await handleDownload(site, request, env);
    }
    if (pn === '/api/dl/my-playlists') {
      if (request.method !== 'GET') return json({ ok: false, message: '请求方式不对。' }, 405);
      return await handleMyPlaylists(site, request, env, url);
    }
    if (pn === '/api/dl/my-playlist-tracks') {
      if (request.method !== 'GET') return json({ ok: false, message: '请求方式不对。' }, 405);
      return await handleMyPlaylistTracks(site, request, env, url);
    }
    pn = '/api/' + pn.slice('/api/dl/'.length);
  }

  if (pn.startsWith('/api/qq/') || pn === '/api/qq' || pn.startsWith('/api/kugou/') || pn.startsWith('/api/qishui/') || pn.startsWith('/api/spotify/') || pn === '/api/spotify') {
    return providerUnavailable(pn);
  }

  // ---- stubs / platform ----
  if (pn === '/api/app/version') {
    return json({ name: 'mineradio', productName: 'Mineradio', version: APP_VERSION, update: { provider: 'web', configured: false, owner: '', repo: '', preview: false, manifestOverride: false } });
  }
  if (pn === '/api/platform/capabilities') {
    return json({
      netease: { playlists: true, likeRead: true, likeWrite: true, albumRead: true, albumCollect: true, commentsRead: false, commentsWrite: false, listenReport: false },
      qq: { playlists: false, likeRead: false, likeWrite: false, albumRead: false, albumCollect: false, commentsRead: false, commentsWrite: false, listenReport: false },
      kugou: { playlists: false, likeRead: false, likeWrite: false, albumRead: false, albumCollect: false, commentsRead: false, commentsWrite: false, listenReport: false },
      qishui: { playlists: false, likeRead: false, likeWrite: false, albumRead: false, albumCollect: false, commentsRead: false, commentsWrite: false, recentPlayReport: false, listenReport: false },
      spotify: { playlists: false, likeRead: false, likeWrite: false, albumRead: false, albumCollect: false, commentsRead: false, commentsWrite: false, listenReport: false },
    });
  }
  if (pn === '/api/update/latest') {
    return json({
      configured: false, preview: false, updateAvailable: false,
      currentVersion: APP_VERSION, latestVersion: APP_VERSION,
      release: { tagName: 'v' + APP_VERSION, name: 'Mineradio v' + APP_VERSION, version: APP_VERSION, htmlUrl: '', externalUrl: '', downloadPageUrl: '', downloadPages: [], downloadUrl: '', asset: null, patch: null, patchAvailable: false, summary: '网页版无需更新，刷新页面即为最新。', notes: '' },
      reason: 'WEB_EDITION',
    });
  }
  if (pn.startsWith('/api/update/download') || pn.startsWith('/api/update/patch')) {
    return json({ ok: false, externalOnly: true, error: 'UPDATE_EXTERNAL_ONLY', message: '网页版无需下载更新，刷新页面即可。' }, 410);
  }
  if (pn === '/api/beatmap/cache/status') {
    return json({ enabled: false, dir: '', drive: '', reason: 'WEB_MEMORY_ONLY', mode: 'memory-only' });
  }
  if (pn === '/api/beatmap/cache') {
    if (request.method === 'GET') return json({ ok: true, hit: false, key: q.get('key') || '' });
    return json({ ok: false, enabled: false, mode: 'memory-only', reason: 'WEB_MEMORY_ONLY' });
  }
  if (pn === '/api/cuefield/transition') return json({ ok: false, error: 'CUEFIELD_UNAVAILABLE_ON_WEB' });
  if (pn === '/api/cuefield/feedback') {
    if (request.method === 'GET') return json({ ok: true, stats: {} });
    return json({ ok: true, record: null });
  }
  if (pn === '/api/weather/radio') {
    return json({ ok: false, error: 'WEATHER_UNAVAILABLE_ON_WEB', weather: null, radio: { title: '天气电台', subtitle: '网页版暂未开放天气电台，可以先听今日推荐。', seedQueries: [], songs: [] } });
  }
  if (pn === '/api/weather/ip-location') return json({ ok: false, error: 'WEATHER_UNAVAILABLE_ON_WEB', location: null });
  if (pn === '/api/podcast/dj-beatmap') return json({ ok: false, error: 'DJ_ANALYSIS_UNAVAILABLE_ON_WEB' });

  // ---- media proxies ----
  if (pn === '/api/cover') {
    try { return await handleCoverProxy(q.get('url')); }
    catch (err) { return new Response('Cover proxy failed', { status: 502 }); }
  }
  if (pn === '/api/audio') {
    try { return await handleAudioProxy(request, q.get('url')); }
    catch (err) { return new Response('Audio proxy failed', { status: 502, headers: { 'cache-control': 'no-store' } }); }
  }

  // ---- auth ----
  if (pn === '/api/login/qr/key') {
    try {
      const r = await xeapi('/login/qr/key', {}, '');
      const key = r.body && r.body.data && r.body.data.unikey;
      return json({ key });
    } catch (err) { return json({ error: String(err && err.message || err) }, 500); }
  }
  if (pn === '/api/login/qr/create') {
    try {
      const r = await xeapi('/login/qr/create', { key: q.get('key') || '', qrimg: 'true' }, '');
      const d = (r.body && r.body.data) || {};
      return json({ img: d.qrimg, url: d.qrurl });
    } catch (err) { return json({ error: String(err && err.message || err) }, 500); }
  }
  if (pn === '/api/login/qr/check') {
    try {
      const key = String(q.get('key') || '').trim();
      if (!key) return json({ error: 'MISSING_QR_KEY', code: 400, message: '缺少二维码登录 key。' }, 400);

      let r = await xeapi('/login/qr/check', { key }, '', 8000);
      let body = r.body || {};
      const firstCode = Number(body.code || 0);

      // NetEase may reject the normal QR confirmation response with HTTP/business
      // 502 when its cookie set is too large for Set-Cookie headers. Its documented
      // fallback is the same polling request with noCookie=true, which keeps the
      // complete cookie string in JSON so this Worker can store its own mr_session.
      if (r.status === 502 || firstCode === 502) {
        r = await xeapi('/login/qr/check', { key, noCookie: true }, '', 8000);
        body = r.body || {};
      }

      const code = Number(body.code || 0);
      const msg = body.message || body.msg || '';
      if (r.status >= 500 || code === 502) {
        return json({
          code: 502,
          message: '网易云暂时无法确认扫码状态，请保持页面并稍后重试。',
          retryable: true,
        });
      }

      if (code === 803) {
        const cookie = extractUpstreamCookie(r);
        let info = notLoggedInfo({ hasCookie: !!cookie });
        if (cookie) {
          loginInfoCache.delete(hashString(cookie));
          const fresh = await getLoginInfo(cookie, { fresh: true });
          if (fresh.loggedIn) info = fresh;
          else {
            const profile = body.profile || (body.data && body.data.profile) || {};
            const account = body.account || (body.data && body.data.account);
            const parsed = normalizeLoginInfo(profile, account, body.data || body);
            info = parsed.loggedIn ? parsed : { loggedIn: true, pendingProfile: true, nickname: body.nickname || profile.nickname || '网易云用户', avatar: body.avatarUrl || profile.avatarUrl || '', vipType: 0, vipLevel: 'none', isVip: false, isSvip: false, vipLabel: '无VIP' };
          }
        }
        const headers = cookie ? { 'set-cookie': sessionSetCookie(cookie) } : {};
        return json({ code, message: msg, ...info, hasCookie: !!cookie }, 200, headers);
      }
      return json({ code, message: msg, nickname: body.nickname, avatar: body.avatarUrl });
    } catch (err) { return json({ error: String(err && err.message || err) }, 500); }
  }
  if (pn === '/api/login/status') {
    const info = await getLoginInfo(cookieStr);
    const headers = info.authInvalid ? { 'set-cookie': sessionClearCookie() } : {};
    const { authInvalid, ...rest } = info;
    return json(rest, 200, headers);
  }
  if (pn === '/api/login/cookie') {
    try {
      const body = await readRequestBody(request);
      const raw = body.cookie || body.data || body.text || '';
      const normalized = normalizeCookieHeader(raw);
      if (!parseCookieString(normalized).MUSIC_U) {
        return json({ loggedIn: false, error: 'INVALID_NETEASE_COOKIE', message: '网易云 cookie 缺少 MUSIC_U' }, 400);
      }
      const info = await getLoginInfo(normalized, { fresh: true });
      const finalInfo = info.loggedIn ? info : { loggedIn: true, pendingProfile: true, nickname: '网易云用户', avatar: '', vipType: 0, vipLevel: 'none', isVip: false, isSvip: false, vipLabel: '无VIP' };
      return json({ ...finalInfo, saved: true, hasCookie: true }, 200, { 'set-cookie': sessionSetCookie(normalized) });
    } catch (err) { return json({ loggedIn: false, error: String(err && err.message || err) }, 500); }
  }
  if (pn === '/api/logout') {
    if (cookieStr) { try { await xeapi('/logout', {}, cookieStr, 5000); } catch (_) {} loginInfoCache.delete(hashString(cookieStr)); }
    return json({ ok: true }, 200, { 'set-cookie': sessionClearCookie() });
  }

  // ---- content ----
  if (pn === '/api/search') {
    try {
      const kw = q.get('keywords') || '';
      const limit = Math.max(1, Math.min(50, parseInt(q.get('limit') || '20', 10) || 20));
      const offset = Math.max(0, parseInt(q.get('offset') || '0', 10) || 0);
      const songs = await handleSearch(kw, limit, offset, cookieStr);
      return json({ songs, offset, limit, nextOffset: offset + songs.length, hasMore: songs.length >= limit });
    } catch (err) { return json({ error: String(err && err.message || err), songs: [] }, 500); }
  }

  if (pn === '/api/song/url') {
    try {
      const id = q.get('id');
      const quality = q.get('quality') || '';
      const hints = {
        name: q.get('name') || '', artist: q.get('artist') || '',
        artistId: q.get('artistId') || '', artistIds: q.get('artistIds') || '', artistNames: q.get('artistNames') || '',
        album: q.get('album') || '', duration: q.get('duration') || '',
        excludeIds: q.get('excludeIds') || '', skipDirect: q.get('skipDirect') === '1',
      };
      const loginInfo = cookieStr ? await getLoginInfo(cookieStr) : notLoggedInfo();
      const info = await handleSongUrl(id, loginInfo, quality, hints, cookieStr);
      return json({
        ...info,
        loggedIn: !!loginInfo.loggedIn,
        vipType: loginInfo.vipType || 0,
        vipLevel: loginInfo.vipLevel || 'none',
        isVip: !!loginInfo.isVip,
        isSvip: !!loginInfo.isSvip,
        vipLabel: loginInfo.vipLabel || '无VIP',
      });
    } catch (err) { return json({ error: String(err && err.message || err) }, 500); }
  }

  if (pn === '/api/lyric') {
    try {
      const id = q.get('id');
      if (!id) return json({ error: 'Missing song id', lyric: '' }, 400);
      return json(await handleLyric(id, cookieStr));
    } catch (err) { return json({ error: String(err && err.message || err), lyric: '' }, 500); }
  }

  if (pn === '/api/discover/home') {
    try { return json(await handleDiscoverHome(cookieStr)); }
    catch (err) { return json({ error: String(err && err.message || err), loggedIn: false, dailySongs: [], playlists: [], podcasts: [] }, 500); }
  }

  if (pn === '/api/user/playlists') {
    try {
      const info = await getLoginInfo(cookieStr);
      if (!info.loggedIn || !info.userId) return json({ loggedIn: false, playlists: [] });
      const requestedLimit = Math.max(0, parseInt(q.get('limit') || '0', 10) || 0);
      const requestedOffset = Math.max(0, parseInt(q.get('offset') || '0', 10) || 0);
      if (requestedLimit || requestedOffset || q.has('paged')) {
        const pageData = await fetchNeteaseUserPlaylistsPage(info.userId, requestedLimit || 48, requestedOffset, cookieStr);
        return json({
          loggedIn: true, userId: info.userId,
          playlists: pageData.playlists.map(pl => mapNeteasePlaylistMeta(pl, pl && pl.id)),
          total: pageData.total, offset: pageData.offset, limit: pageData.limit,
          nextOffset: pageData.nextOffset, hasMore: pageData.hasMore, partial: true,
        });
      }
      const rawPlaylists = await fetchAllNeteaseUserPlaylists(info.userId, requestedLimit, cookieStr);
      return json({ loggedIn: true, userId: info.userId, playlists: rawPlaylists.map(pl => mapNeteasePlaylistMeta(pl, pl && pl.id)) });
    } catch (err) { return json({ error: String(err && err.message || err), loggedIn: false, playlists: [] }, 500); }
  }

  if (pn === '/api/playlist/tracks') {
    try {
      const id = q.get('id');
      if (!id) return json({ error: 'Missing playlist id', tracks: [] }, 400);
      const pageLimit = parseInt(q.get('limit') || '0', 10) || 0;
      const pageOffset = parseInt(q.get('offset') || '0', 10) || 0;
      if (pageLimit || pageOffset) {
        const pageData = await fetchNeteasePlaylistTracksPage(id, pageLimit || 48, pageOffset, cookieStr);
        return json({
          playlist: pageData.playlistMeta || { id, name: '', cover: '', trackCount: 0 },
          tracks: (pageData.rawTracks || []).map(mapSongRecord).filter(t => t.id),
          offset: pageData.offset, limit: pageData.limit, nextOffset: pageData.nextOffset,
          hasMore: pageData.hasMore, total: pageData.total || Number(pageData.playlistMeta && pageData.playlistMeta.trackCount) || 0, partial: true,
        });
      }
      const synced = await fetchAllNeteasePlaylistTracks(id, cookieStr);
      const meta = synced.playlistMeta || { id, name: '', cover: '', trackCount: 0 };
      const tracks = (synced.rawTracks || []).map(mapSongRecord).filter(t => t.id);
      if (!meta.trackCount) meta.trackCount = tracks.length;
      return json({ playlist: meta, tracks });
    } catch (err) { return json({ error: String(err && err.message || err), tracks: [] }, 500); }
  }

  if (pn === '/api/album/detail') {
    try {
      const id = q.get('id') || q.get('albumId') || '';
      const limit = Math.max(10, Math.min(120, parseInt(q.get('limit') || '80', 10) || 80));
      if (!id) return json({ provider: 'netease', error: 'Missing album id', album: null, songs: [] }, 400);
      return json(await handleNeteaseAlbumDetail(id, limit, cookieStr));
    } catch (err) { return json({ provider: 'netease', error: String(err && err.message || err), album: null, songs: [] }, 500); }
  }

  if (pn === '/api/artist/detail') {
    try {
      const id = q.get('id');
      const limit = Math.max(10, Math.min(80, parseInt(q.get('limit') || '30', 10) || 30));
      if (!id) return json({ error: 'Missing artist id', songs: [] }, 400);
      let detailBody = {};
      try {
        const detail = await xeapi('/artist/detail', { id }, cookieStr);
        detailBody = detail.body || {};
      } catch (_) {}
      let rawSongs = [];
      try {
        const top = await xeapi('/artist/top/song', { id }, cookieStr);
        rawSongs = (top.body && top.body.songs) || [];
      } catch (_) {}
      const artist = detailBody.artist || (detailBody.data && (detailBody.data.artist || detailBody.data)) || {};
      const songs = rawSongs.map(mapSongRecord).filter(s => s.id).slice(0, limit);
      return json({
        id,
        artist: {
          id: artist.id || id,
          name: artist.name || artist.artistName || '',
          avatar: artist.avatar || artist.cover || artist.picUrl || artist.img1v1Url || '',
          brief: artist.briefDesc || artist.description || artist.desc || '',
          musicSize: artist.musicSize || artist.songSize || 0,
          albumSize: artist.albumSize || 0,
        },
        songs,
        body: detailBody,
      });
    } catch (err) { return json({ error: String(err && err.message || err), songs: [] }, 500); }
  }

  // ---- like / collect (login required) ----
  if (pn === '/api/song/like/check') {
    const auth = await requireLogin(request);
    if (!auth) return json({ error: 'LOGIN_REQUIRED', loggedIn: false }, 401);
    try {
      const ids = String(q.get('ids') || q.get('id') || '').split(',').map(s => s.trim()).filter(Boolean);
      if (!ids.length) return json({ error: 'Missing song id', liked: {}, ids: [] }, 400);
      // XEAPI 未开放 song_like_check, 用 likelist 全量比对 (与上游兜底路径一致)
      const r = await xeapi('/likelist', { uid: auth.info.userId }, auth.cookieStr);
      const likedIds = (((r.body || {}).ids) || []).map(String);
      const set = new Set(likedIds);
      const liked = {};
      ids.forEach(id => { liked[id] = set.has(String(id)); });
      return json({ loggedIn: true, ids, liked });
    } catch (err) { return json({ error: String(err && err.message || err) }, 500); }
  }

  if (pn === '/api/song/like') {
    const auth = await requireLogin(request);
    if (!auth) return json({ error: 'LOGIN_REQUIRED', loggedIn: false }, 401);
    try {
      const body = request.method === 'POST' ? await readRequestBody(request) : {};
      const id = body.id || q.get('id');
      const nextLike = String(body.like != null ? body.like : (q.get('like') || 'true')) !== 'false';
      if (!id) return json({ error: 'Missing song id' }, 400);
      const r = await xeapi('/like', { id, like: String(nextLike) }, auth.cookieStr);
      const code = (r.body && r.body.code) || 200;
      return json({ loggedIn: true, id, liked: nextLike, code, body: r.body || {} });
    } catch (err) { return json({ error: String(err && err.message || err) }, 500); }
  }

  if (pn === '/api/playlist/create') {
    const auth = await requireLogin(request);
    if (!auth) return json({ error: 'LOGIN_REQUIRED', loggedIn: false }, 401);
    // XEAPI 现网未开放 playlist_create 路由, 一期降级
    return json({ loggedIn: true, error: 'PLAYLIST_CREATE_UNAVAILABLE_ON_WEB', message: '网页版暂不支持新建网易云歌单', playlist: null });
  }

  if (pn === '/api/playlist/add-song') {
    const auth = await requireLogin(request);
    if (!auth) return json({ error: 'LOGIN_REQUIRED', loggedIn: false }, 401);
    try {
      const body = request.method === 'POST' ? await readRequestBody(request) : {};
      const pid = body.pid || q.get('pid');
      const id = body.id || body.ids || q.get('id') || q.get('ids');
      if (!pid || !id) return json({ error: 'Missing playlist id or song id' }, 400);
      const primary = await xeapi('/playlist/tracks', { op: 'add', pid, tracks: String(id) }, auth.cookieStr);
      const finalBody = primary.body || {};
      const finalCode = normalizeApiCode(primary);
      const success = finalCode === 200 && !(finalBody && finalBody.error);
      const attempts = [{ api: 'playlist_tracks', code: finalCode, body: finalBody }];
      if (!success) return json({ loggedIn: true, pid, id, success: false, code: finalCode, error: (finalBody && (finalBody.message || finalBody.msg)) || 'PLAYLIST_ADD_FAILED', attempts }, finalCode === 401 ? 401 : 409);
      return json({ loggedIn: true, pid, id, success: true, code: finalCode, body: finalBody, attempts });
    } catch (err) { return json({ error: String(err && err.message || err) }, 500); }
  }

  if (pn === '/api/playlist/subscribe') {
    const auth = await requireLogin(request);
    if (!auth) return json({ error: 'LOGIN_REQUIRED', loggedIn: false }, 401);
    try {
      const body = request.method === 'POST' ? await readRequestBody(request) : {};
      const id = body.id || body.playlistId || q.get('id') || '';
      const subscribed = String(body.subscribed != null ? body.subscribed : (q.get('subscribed') || 'true')) !== 'false';
      if (!id) return json({ success: false, error: 'Missing playlist id' }, 400);
      const result = await xeapi('/playlist/subscribe', { id, t: subscribed ? 1 : 0 }, auth.cookieStr);
      const code = normalizeApiCode(result);
      return json({ provider: 'netease', id, subscribed, success: code === 200, code, body: result.body || {} });
    } catch (err) { return json({ provider: 'netease', success: false, error: String(err && err.message || err) }, 500); }
  }

  if (pn === '/api/album/subscribe') {
    const auth = await requireLogin(request);
    if (!auth) return json({ error: 'LOGIN_REQUIRED', loggedIn: false }, 401);
    try {
      const body = request.method === 'POST' ? await readRequestBody(request) : {};
      const id = body.id || body.albumId || q.get('id') || '';
      const subscribed = String(body.subscribed != null ? body.subscribed : (q.get('subscribed') || 'true')) !== 'false';
      if (!id) return json({ success: false, error: 'Missing album id' }, 400);
      const result = await xeapi('/album/sub', { id, t: subscribed ? 1 : 0 }, auth.cookieStr);
      const code = normalizeApiCode(result);
      return json({ provider: 'netease', id, subscribed, success: code === 200, code, body: result.body || {} });
    } catch (err) { return json({ provider: 'netease', success: false, error: String(err && err.message || err) }, 500); }
  }

  if (pn === '/api/album/subscribe/check') {
    const auth = await requireLogin(request);
    if (!auth) return json({ error: 'LOGIN_REQUIRED', loggedIn: false }, 401);
    try {
      const ids = String(q.get('ids') || q.get('id') || '').split(',').map(v => v.trim()).filter(Boolean);
      if (!ids.length) return json({ provider: 'netease', subscribed: {} });
      const wanted = new Set(ids);
      const found = new Set();
      let offset = 0;
      for (let page = 0; page < 8 && found.size < wanted.size; page++) {
        const result = await xeapi('/album/sublist', { limit: 50, offset }, auth.cookieStr);
        const body = result.body || {};
        const rows = Array.isArray(body.data) ? body.data : (body.albums || []);
        rows.forEach(item => { const id = String(item && item.id || ''); if (wanted.has(id)) found.add(id); });
        if (!body.hasMore || rows.length < 50) break;
        offset += rows.length;
      }
      const subscribed = {};
      ids.forEach(id => { subscribed[id] = found.has(id); });
      return json({ provider: 'netease', ids, subscribed });
    } catch (err) { return json({ provider: 'netease', subscribed: {}, error: String(err && err.message || err) }, 500); }
  }

  // ---- comments (XEAPI 未开放评论路由, 一期降级为空) ----
  if (pn === '/api/song/comments') {
    if (request.method === 'POST') return json({ provider: 'netease', created: false, success: false, error: 'COMMENTS_UNAVAILABLE_ON_WEB' });
    const id = q.get('id');
    if (!id) return json({ error: 'Missing song id', comments: [] }, 400);
    return json({ id, total: 0, comments: [], hot: false });
  }
  if (pn === '/api/song/comments/like') {
    return json({ provider: 'netease', success: false, error: 'COMMENTS_UNAVAILABLE_ON_WEB' });
  }

  // ---- podcasts (search 走 cloudsearch type=1009; dj/hot|detail|program 未在 XEAPI 开放, 降级) ----
  if (pn === '/api/podcast/search') {
    try {
      const kw = String(q.get('keywords') || '').trim();
      const limit = Math.max(6, Math.min(30, parseInt(q.get('limit') || '18', 10) || 18));
      if (!kw) return json({ podcasts: [] });
      const r = await xeapi('/cloudsearch', { keywords: kw, type: 1009, limit }, cookieStr);
      const result = (r.body && r.body.result) || {};
      const raw = result.djRadios || result.djradios || result.radios || [];
      const podcasts = raw.map(mapPodcastRadio).filter(p => p.id);
      return json({ podcasts, total: result.djRadiosCount || result.djradiosCount || podcasts.length });
    } catch (err) { return json({ error: String(err && err.message || err), podcasts: [] }, 500); }
  }
  if (pn === '/api/podcast/hot') return json({ podcasts: [], more: false, error: 'PODCAST_HOT_UNAVAILABLE_ON_WEB' });
  if (pn === '/api/podcast/detail') {
    const rid = q.get('id') || q.get('rid');
    if (!rid) return json({ error: 'Missing podcast id' }, 400);
    return json({ podcast: mapPodcastRadio({ id: rid }), error: 'PODCAST_DETAIL_UNAVAILABLE_ON_WEB' });
  }
  if (pn === '/api/podcast/programs') {
    const rid = q.get('id') || q.get('rid');
    if (!rid) return json({ error: 'Missing podcast id', programs: [] }, 400);
    return json({ radio: { id: rid, rid }, programs: [], more: false, total: 0, error: 'PODCAST_PROGRAMS_UNAVAILABLE_ON_WEB' });
  }
  if (pn === '/api/podcast/my') {
    const info = await getLoginInfo(cookieStr);
    const collections = ['collect', 'created', 'liked'].map(k => podcastCollectionMeta(k, []));
    return json({ loggedIn: !!info.loggedIn, collections });
  }
  if (pn === '/api/podcast/my/items') {
    const info = await getLoginInfo(cookieStr);
    if (!info.loggedIn || !info.userId) return json({ loggedIn: false, items: [] });
    const key = String(q.get('key') || 'collect');
    return json({ loggedIn: true, key, ...podcastCollectionMeta(key, []), itemType: key === 'liked' ? 'voice' : 'radio', items: [] });
  }

  // ---- listen report / total ----
  if (pn === '/api/listen/report') {
    if (request.method !== 'POST') return json({ accepted: false, error: 'METHOD_NOT_ALLOWED' }, 405);
    try {
      const body = await readRequestBody(request);
      const song = (body && body.song) || {};
      const provider = String(body.provider || song.provider || song.source || 'netease').toLowerCase();
      const songId = String(song.id || '');
      const listenMs = Math.max(0, Number(body.listenMs) || 0);
      const base = { provider: provider === 'netease' ? 'netease' : provider, songId, sessionId: String(body.sessionId || '').slice(0, 160), listenMs, durationMs: Math.max(0, Number(body.durationMs) || 0), localRecorded: false, platformSubmitted: false, historySynced: false, accountDurationSync: 'unsupported' };
      if (provider !== 'netease' || !songId || !cookieStr) return json({ ...base, accepted: false, eligible: false, reason: 'LISTEN_REPORT_NOT_ELIGIBLE' });
      try {
        await xeapi('/scrobble/v1', { id: songId, sourceid: '', time: Math.max(1, Math.round(listenMs / 1000)) }, cookieStr, 6000);
        return json({ ...base, accepted: true, eligible: true, platformSubmitted: true });
      } catch (_) {
        return json({ ...base, accepted: true, eligible: true, platformSubmitted: false });
      }
    } catch (err) { return json({ accepted: false, platformSubmitted: false, error: String(err && err.message || err) }, 502); }
  }
  if (pn === '/api/listen/total') {
    return json({ provider: 'netease', supported: false, accountDurationSync: 'unsupported' });
  }

  return json({ error: 'NOT_FOUND', path: pn }, 404);
}

// ---------------------------------------------------------------- entry

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, url, env);
      } catch (err) {
        return json({ error: String(err && err.message || err) }, 500);
      }
    }
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },
};
