import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { resolve, dirname, join } from "node:path";

// Wires the Migu web login channel into the Folia Worker: copies the vendored
// migu-api-enhanced subset (pinned b74100a, MIT) into folia/worker/migu/sdk with
// Workers patches, generates the whitelist registry, and routes /api/migu.
// Run after apply-folia-qishui-workers.mjs (it owns the ProviderLoginChannel export).
const vendorRoot = resolve("music/vendor/migu-api-enhanced/src");
const sdkRoot = resolve("music/folia/worker/migu/sdk");
const generatedPath = resolve("music/folia/worker/migu/modules.generated.ts");
const workerEntryPath = resolve("music/folia/worker/index.ts");

const read = async path => readFile(path, "utf8");
const write = async (path, text) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, "utf8");
};
const replaceOnce = (source, anchor, replacement, label) => {
  if (replacement && source.includes(replacement)) return source;
  if (!source.includes(anchor)) throw new Error(`Migu ${label} anchor changed`);
  return source.replace(anchor, replacement);
};

// --- Copy the vendored SDK subset -------------------------------------------------
await rm(sdkRoot, { recursive: true, force: true });
await rm(resolve("music/folia/worker/migu-sdk"), { recursive: true, force: true });
await rm(resolve("music/folia/worker/migu-modules.generated.ts"), { force: true });
const copied = [];
for (const dir of ["modules", "utils", "types"]) {
  for (const name of await readdir(join(vendorRoot, dir))) {
    if (!name.endsWith(".ts")) continue;
    const source = await read(join(vendorRoot, dir, name));
    // Upstream types are not held to Folia's strict config; the bundler still compiles them.
    await write(join(sdkRoot, dir, name), `// @ts-nocheck\n${source}`);
    copied.push(`${dir}/${name}`);
  }
}

// --- Patch h5fetch: fetch-only adapter, no cache option, request context, robust cookies
const h5fetchPath = join(sdkRoot, "utils/h5fetch.ts");
let h5fetch = await read(h5fetchPath);
h5fetch = replaceOnce(
  h5fetch,
  `import axios, { AxiosRequestConfig } from 'axios';`,
  `import axios, { AxiosRequestConfig } from 'axios';
import { AsyncLocalStorage } from 'node:async_hooks';

// Folia Workers patch: per-request context carrying the real connecting IP (passed
// through for upstream region checks, never forged) and the session-stable device id.
export interface MiguRequestContext { clientIp?: string; deviceId?: string }
const miguContext = new AsyncLocalStorage<MiguRequestContext>();
export const withMiguContext = <T>(context: MiguRequestContext, run: () => Promise<T>): Promise<T> =>
    miguContext.run(context, run);
export const getMiguContext = (): MiguRequestContext => miguContext.getStore() || {};`,
  "context import",
);
h5fetch = replaceOnce(
  h5fetch,
  `// 统一 axios 实例，所有请求都由该实例发出
const client = axios.create({
    adapter: ['fetch', 'xhr', 'http'],
    fetchOptions: {
        cache: 'no-store',
    }
});`,
  `// 统一 axios 实例，所有请求都由该实例发出
// Folia Workers patch: fetch adapter only (xhr/http pull in Node builtins the
// runtime lacks) and no fetchOptions.cache (Workers rejects several cache modes;
// 'no-store' happens to pass but buys nothing server-side).
const client = axios.create({
    adapter: ['fetch'],
});`,
  "axios client",
);
h5fetch = replaceOnce(
  h5fetch,
  `    const axiosConfig: AxiosRequestConfig = {
        url,
        method,
        headers,`,
  `    const context = getMiguContext();
    if (context.clientIp) {
        headers['X-Forwarded-For'] = context.clientIp;
        headers['X-Real-IP'] = context.clientIp;
    }

    const axiosConfig: AxiosRequestConfig = {
        url,
        method,
        headers,`,
  "client ip passthrough",
);
h5fetch = replaceOnce(
  h5fetch,
  `    const cookies: Record<string, string> = {};
    const setCookieRaw = response.headers['set-cookie'] as string | string[] | undefined;
    if (setCookieRaw) {
        const setCookies = Array.isArray(setCookieRaw) ? setCookieRaw : [setCookieRaw];
        for (const item of setCookies.flatMap(c => c.split(',').map(s => s.trim()))) {
            const [pair] = item.split(';');
            const eqIndex = pair.indexOf('=');
            if (eqIndex > 0) {
                const key = pair.slice(0, eqIndex).trim();
                const value = pair.slice(eqIndex + 1).trim();
                if (value) cookies[key] = value;
            }
        }
    }`,
  `    const cookies: Record<string, string> = {};
    // Folia Workers patch: a joined Set-Cookie string contains commas inside
    // Expires dates, so split only where a new cookie pair begins; axios may
    // also expose an array. (Headers.getSetCookie() is not reachable through
    // the axios response object, so the joined form is parsed robustly here.)
    const setCookieRaw = response.headers['set-cookie'] as string | string[] | undefined;
    if (setCookieRaw) {
        const setCookies = (Array.isArray(setCookieRaw) ? setCookieRaw : [setCookieRaw])
            .flatMap(c => String(c).split(/,\\s*(?=[^;,=\\s]+=)/).map(s => s.trim()));
        for (const item of setCookies) {
            const [pair] = item.split(';');
            const eqIndex = pair.indexOf('=');
            if (eqIndex > 0) {
                const key = pair.slice(0, eqIndex).trim();
                const value = pair.slice(eqIndex + 1).trim();
                if (value) cookies[key] = value;
            }
        }
    }`,
  "set-cookie parsing",
);
await write(h5fetchPath, h5fetch);

// --- Patch device: session-stable device id ---------------------------------------
const devicePath = join(sdkRoot, "utils/device.ts");
let device = await read(devicePath);
device = replaceOnce(
  device,
  `export function getDeviceId(a?:number, b?:number): string {`,
  `import { getMiguContext } from './h5fetch';

// Folia Workers patch: a random device id per call looks like script traffic and
// breaks upstream device continuity; reuse the session-stable id from context.
export function getDeviceId(a?:number, b?:number): string {
    const stable = getMiguContext().deviceId;
    if (!a && stable) return stable;`,
  "stable device id",
);
await write(devicePath, device);

// --- Patch login modules: drop Host header, BigInt RSA -----------------------------
for (const name of ["login_phone.ts", "login_np.ts"]) {
  const path = join(sdkRoot, "modules", name);
  let source = await read(path);
  source = source.replaceAll(`const { RSAKey } = await import('../utils/rsalib');`, `const { RSAKey } = await import('../utils/rsa-bigint');`);
  if (source.includes("rsalib")) throw new Error(`Migu ${name} still references rsalib`);
  source = source.replaceAll(`                'Host': 'passport.migu.cn',\n`, "");
  if (source.includes("'Host'")) throw new Error(`Migu ${name} still sets a Host header`);
  await write(path, source);
}

// --- Patch url_h5v2.4: drop the forged location-data header ------------------------
// Upstream hard-codes a Chengdu coordinate in `location-data`; sending a
// forged location to pass region checks is exactly what this integration must
// not do (the real connecting IP is passed through instead). Remove the
// header and sweep the whole copied SDK for leftovers.
{
  const urlH5Path = join(sdkRoot, "modules/url_h5v2.4.ts");
  let urlH5 = await read(urlH5Path);
  urlH5 = urlH5.replaceAll(`        "location-data": "30.6698676660,104.1229614820",\n`, "");
  if (urlH5.includes("location-data") || urlH5.includes("30.6698676660")) {
    throw new Error("Migu url_h5v2.4 still carries a forged location-data header");
  }
  await write(urlH5Path, urlH5);
  for (const file of copied) {
    const text = await read(join(sdkRoot, file));
    if (text.includes("location-data") || text.includes("104.1229614820")) {
      throw new Error(`Migu SDK file ${file} still references a forged location`);
    }
  }
}

// --- Patch album_song: upstream http URL to https -----------------------------------
// album_song's upstream URL is written with http://; the same path answers on
// https (spike-verified), and Workers subrequests should not gamble on http.
if (copied.includes("modules/album_song.ts")) {
  const albumSongPath = join(sdkRoot, "modules/album_song.ts");
  let albumSong = await read(albumSongPath);
  for (const host of ["app.c.nf.migu.cn", "app.u.nf.migu.cn", "c.musicapp.migu.cn", "music.migu.cn"]) {
    albumSong = albumSong.replaceAll(`http://${host}`, `https://${host}`);
  }
  if (/http:\/\/[\w.-]*migu\.cn/.test(albumSong)) throw new Error("Migu album_song still references an http migu URL");
  await write(albumSongPath, albumSong);
}

// --- Generated whitelist registry ---------------------------------------------------
// Stage-2 modules are vendored incrementally: a module present in the vendor
// tree is imported and wired; a missing one leaves its sdk entry undefined and
// migu-core answers those operations with a structured "unsupported" instead
// of failing the whole build. Vendoring the file is all it takes to light the
// operation up (signatures per spike §5: ckfetch modules take pacmtoken first
// and return { data, newPacmToken }).
const OPTIONAL_MODULES = [
  ["playlist_info.ts", ["getPlaylistInfo"]],
  ["playlist_song.ts", ["getPlaylistSong"]],
  ["album_info.ts", ["getAlbumInfo"]],
  ["album_song.ts", ["getAlbumSong"]],
  ["singer_index.ts", ["getSingerIndex"]],
  ["singer_song.ts", ["getSingerSong"]],
  ["singer_album.ts", ["getSingerAlbum"]],
  ["singer_similar.ts", ["getSingerSimilar"]],
  ["recommend_song.ts", ["getSceneRecommend"]],
  ["recommend_playlist.ts", ["getRecommendPlaylist"]],
  ["rank_index.ts", ["getRankIndex"]],
  ["rank_info.ts", ["getRankInfo"]],
  ["radio_song.ts", ["getRadioSong"]],
  ["user_myList_add.ts", ["addUserMyList"]],
  ["user_myList_edit.ts", ["editUserMyList"]],
  ["user_myList_remove.ts", ["removeUserMyList"]],
  ["user_myList_song_add.ts", ["addSongToMyList"]],
  ["user_myList_song_remove.ts", ["removeSongFromMyList"]],
  ["user_like_list.ts", ["getUserLikeList"]],
  ["user_like_add.ts", ["likeSong"]],
  ["user_like_remove.ts", ["dislikeSong"]],
  ["user_collect_list.ts", ["getUserCollectList"]],
  ["user_collect_add.ts", ["addUserCollect"]],
  ["user_collect_remove.ts", ["removeUserCollect"]],
  ["user_homePage.ts", ["getUserHomePage"]],
];
const pendingModules = [];
const optionalImports = [];
const optionalEntries = [];
for (const [file, exports] of OPTIONAL_MODULES) {
  if (copied.includes(`modules/${file}`)) {
    optionalImports.push(`import { ${exports.join(", ")} } from "./sdk/modules/${file}";`);
    optionalEntries.push(...exports.map(name => `  ${name},`));
  } else {
    pendingModules.push(file);
    optionalEntries.push(...exports.map(name => `  ${name}: undefined, // pending vendored module ${file}`));
  }
}

const generated = `// Generated by music/scripts/apply-folia-migu-workers.mjs. Do not edit by hand.
// Vendored SDK: music/vendor/migu-api-enhanced (Domdkw/miguMusic-api-enhanced,
// pinned b74100a, MIT). The operation logic lives in music/worker/migu-core.mjs.
import { searchSong } from "./sdk/modules/search.ts";
import { searchSinger as searchSingerFn } from "./sdk/modules/search_singer.ts";
import { searchAlbum as searchAlbumFn } from "./sdk/modules/search_album.ts";
import { searchPlaylist as searchPlaylistFn } from "./sdk/modules/search_playlist.ts";
import { getSongInfoByContentIds, getSongInfoBySongIds } from "./sdk/modules/song_info.ts";
import { getLyric } from "./sdk/modules/lyric.ts";
import { getMrc } from "./sdk/modules/mrc.ts";
import { getUrlV2 } from "./sdk/modules/url_v2.ts";
import { getUrlH5V24 } from "./sdk/modules/url_h5v2.4.ts";
import { checkCanListen } from "./sdk/modules/can-listen.ts";
import { loginPhone } from "./sdk/modules/login_phone.ts";
import { loginNP } from "./sdk/modules/login_np.ts";
import { getPacmToken } from "./sdk/modules/passport_pacmToken.ts";
import { checkToken } from "./sdk/modules/passport_checkToken.ts";
import { logout } from "./sdk/modules/passport_logout.ts";
import { getUserHeader } from "./sdk/modules/user_page_header.ts";
import { getUserMyList } from "./sdk/modules/user_myList.ts";
${optionalImports.join("\n")}
import { withMiguContext } from "./sdk/utils/h5fetch.ts";
import { getDeviceId } from "./sdk/utils/device.ts";
// @ts-ignore Plain-JS operation core shared with the Node test suite.
import { createMiguApiCore, MIGU_OPERATIONS as CORE_OPERATIONS } from "../../../worker/migu-core.mjs";

export const MIGU_OPERATIONS: readonly string[] = CORE_OPERATIONS;

const sdk = {
  searchSong,
  searchSinger: searchSingerFn,
  searchAlbum: searchAlbumFn,
  searchPlaylist: searchPlaylistFn,
  getSongInfoByContentIds,
  getSongInfoBySongIds,
  getLyric,
  getMrc,
  getUrlV2,
  getUrlH5V24,
  checkCanListen,
  loginPhone,
  loginNP,
  getPacmToken,
  checkToken,
  logout,
  getUserHeader,
  getUserMyList,
${optionalEntries.join("\n")}
  withContext: withMiguContext,
  createDeviceId: () => getDeviceId(),
};

export const createMiguApi = (options: { deviceId: string; sessions: unknown }) =>
  createMiguApiCore(sdk, options);
`;
await write(generatedPath, generated);

// --- Worker routes ------------------------------------------------------------------
let workerEntry = await read(workerEntryPath);
const importAnchor = 'import { QQ_API_PREFIX, type QqServerlessEnv, handleQq } from "./qq.ts";';
const apiImport = 'import { handleMiguApi } from "../../worker/migu-api-adapter.mjs";';
const routeAnchor = '    if (url.pathname === "/api/generate-theme") {';
const routeBlock = `    if (url.pathname === "/api/migu" || url.pathname.startsWith("/api/migu/")) {
      try {
        return await handleMiguApi(request, env);
      } catch (error) {
        console.error("[worker] Migu API adapter failed:", error instanceof Error ? \`\${error.name}: \${String(error.message).replace(/https?:\\/\\/\\S+/g, "[url]").slice(0, 200)}\` : "unknown error");
        return new Response(
          JSON.stringify({ code: 502, msg: "Migu API adapter failed" }),
          { status: 502, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } },
        );
      }
    }

`;
if (!workerEntry.includes(importAnchor)) throw new Error("Folia Worker QQ import anchor changed");
if (!workerEntry.includes(routeAnchor)) throw new Error("Folia Worker route anchor changed");
if (!workerEntry.includes(apiImport)) workerEntry = workerEntry.replace(importAnchor, importAnchor + "\n" + apiImport);
if (!workerEntry.includes("/api/migu/")) workerEntry = workerEntry.replace(routeAnchor, routeBlock + routeAnchor);
// The singleton rate-limit DO must be exported from the Worker entry for its
// wrangler binding (MIGU_RATE_LIMIT) to resolve.
const channelExportAnchor = 'export { ProviderLoginChannel } from "../../worker/provider-login-channel.mjs";';
const rateExport = 'export { MiguRateLimit } from "../../worker/migu-rate-limit.mjs";';
if (!workerEntry.includes(channelExportAnchor)) throw new Error("Folia Worker ProviderLoginChannel export anchor changed");
if (!workerEntry.includes(rateExport)) workerEntry = workerEntry.replace(channelExportAnchor, channelExportAnchor + "\n" + rateExport);
await write(workerEntryPath, workerEntry);

// --- Frontend provider overlay --------------------------------------------------------
// Templates live in music/overlays/migu/ and are copied into the Folia tree at
// build time (the folia submodule stays untouched). Anchor patches fail the
// build loudly when upstream moves.
const overlayRoot = resolve("music/overlays/migu");
const foliaRoot = resolve("music/folia");
const PROVIDER_FILES = [
  "miguTransport.ts", "miguNormalize.ts", "miguLyrics.ts", "miguFailure.ts",
  "miguCatalog.ts", "miguLibrary.ts", "miguMutations.ts", "miguProvider.ts",
];
for (const name of PROVIDER_FILES) {
  await write(join(foliaRoot, "src/services/onlineMusic/migu", name), await read(join(overlayRoot, name)));
}
for (const name of ["miguNormalize.test.ts", "miguTransport.test.ts", "miguLyrics.test.ts", "miguLibrary.test.ts", "miguRsa.test.ts"]) {
  await write(join(foliaRoot, "test/unit/onlineMusic", name), await read(join(overlayRoot, name)));
}

// --- Capability honesty gate (B2) ------------------------------------------------------
// A capability may only be declared while every vendored module it needs is
// present. While stage-2 modules are still pending vendoring, the provider
// declares those capabilities false (honest downgrade); this gate fails the
// build if a capability is flipped back on early, and passes automatically
// once the modules land.
const CAPABILITY_MODULES = {
  playlists: ["playlist_info.ts", "playlist_song.ts"],
  albums: ["album_info.ts", "album_song.ts"],
  artists: ["singer_index.ts", "singer_song.ts", "singer_album.ts"],
  recommendations: ["recommend_song.ts", "recommend_playlist.ts", "rank_index.ts", "rank_info.ts"],
  userLibrary: ["user_collect_list.ts", "user_homePage.ts"],
  likes: ["user_like_list.ts", "user_like_add.ts", "user_like_remove.ts"],
  mutations: ["user_myList_add.ts", "user_myList_edit.ts", "user_myList_remove.ts", "user_myList_song_add.ts", "user_myList_song_remove.ts", "user_like_add.ts", "user_like_remove.ts", "user_collect_add.ts", "user_collect_remove.ts"],
  playlistTrackMutations: ["user_myList_song_add.ts", "user_myList_song_remove.ts"],
  playlistSubscription: ["user_collect_add.ts", "user_collect_remove.ts", "album_info.ts"],
};
{
  const providerSource = await read(join(overlayRoot, "miguProvider.ts"));
  const capBlock = /capabilities:\s*\{([\s\S]*?)\}/.exec(providerSource)?.[1];
  if (!capBlock) throw new Error("Migu provider capabilities block not found");
  for (const [capability, modules] of Object.entries(CAPABILITY_MODULES)) {
    const declared = new RegExp(`\\b${capability}:\\s*(true|false)`).exec(capBlock)?.[1];
    if (declared === undefined) throw new Error(`Migu capability "${capability}" is not declared in miguProvider.ts`);
    if (declared === "true") {
      const missing = modules.filter(module => pendingModules.includes(module));
      if (missing.length) {
        throw new Error(`Migu capability "${capability}" is declared but its modules are still pending vendoring: ${missing.join(", ")}`);
      }
    }
  }
}

// Provider registry
const registryPath = join(foliaRoot, "src/services/onlineMusic/providerRegistry.ts");
let registry = await read(registryPath);
const registryImportAnchor = "import { fnmusicProvider } from './fnmusic/fnmusicProvider';";
const registryImport = "import { miguProvider } from './migu/miguProvider';";
if (!registry.includes(registryImport)) {
  registry = replaceOnce(registry, registryImportAnchor, registryImportAnchor + "\n" + registryImport, "provider registry import");
}
const registerAnchor = "registerOnlineMusicProvider(fnmusicProvider);";
if (!registry.includes("registerOnlineMusicProvider(miguProvider);")) {
  registry = replaceOnce(registry, registerAnchor, registerAnchor + "\nregisterOnlineMusicProvider(miguProvider);", "provider registration");
}
await write(registryPath, registry);

// Storage keys (the device token's localStorage key must be declared)
const storageKeysPath = join(foliaRoot, "dev/dedicatus/storageKeys.mjs");
let storageKeys = await read(storageKeysPath);
if (!storageKeys.includes("'provider:migu:webSession'")) {
  storageKeys = replaceOnce(storageKeys, "'provider:qishui:webSession',", "'provider:migu:webSession',\n    'provider:qishui:webSession',", "storageKeys");
  await write(storageKeysPath, storageKeys);
}

// Login form types: methods (tabs), field actions (send-code button) and the
// digits/maxLength field guards the Migu form declares.
const typesPath = join(foliaRoot, "src/types/onlineMusic.ts");
let types = await read(typesPath);
if (!types.includes("ProviderLoginFormMethod")) {
  types = replaceOnce(types, `export interface ProviderLoginFormField {`, `/** A button beside a login field (e.g. "send SMS code"); run through ProviderLoginForm.runFieldAction. */
export interface ProviderLoginFormFieldAction {
    id: string;
    labelKey?: string;
    label?: string;
}

export interface ProviderLoginFormField {`, "login form field action type");
  types = replaceOnce(types, `    placeholder?: string;
    required?: boolean;
}`, `    placeholder?: string;
    required?: boolean;
    /** Keep digits only (phone numbers, SMS codes). */
    digitsOnly?: boolean;
    maxLength?: number;
    action?: ProviderLoginFormFieldAction;
}`, "login form field guards");
  types = replaceOnce(types, `    errorKeys?: Record<string, string>;
}`, `    errorKeys?: Record<string, string>;
    /** Login methods shown as tabs (e.g. SMS / password). The chosen id arrives as values.method. */
    methods?: ProviderLoginFormMethod[];
    /**
     * Runs a field action (ProviderLoginFormField.action). Resolves with an
     * optional info message key and a cooldown for the action button; rejects
     * with an OnlineProviderError whose code (or coreCode) errorKeys words.
     */
    runFieldAction?(actionId: string, values: Record<string, string>): Promise<{ messageKey?: string; cooldownSeconds?: number }>;
}

/** One login method of a form login: its own fields and submit wording. */
export interface ProviderLoginFormMethod {
    id: string;
    labelKey?: string;
    label?: string;
    fields: ProviderLoginFormField[];
    submitLabelKey?: string;
    submitLabel?: string;
    noteKey?: string;
    note?: string;
}`, "login form methods");
  await write(typesPath, types);
}

// FormLogin: replaced wholesale by the overlay template (methods tabs, field
// actions with countdown, coreCode-aware error wording). The marker check
// keeps the replacement honest if upstream rewrites the component.
const formLoginPath = join(foliaRoot, "src/components/login/window/FormLogin.tsx");
const formLoginCurrent = await read(formLoginPath);
if (!formLoginCurrent.includes("omni.getLoginForm(providerId)") && !formLoginCurrent.includes("runFieldAction")) {
  throw new Error("Migu FormLogin anchor changed");
}
await write(formLoginPath, await read(join(overlayRoot, "FormLogin.tsx")));

// i18n: provider name, login window texts and the migu form strings.
const MIGU_LOCALES = {
  "zh-CN": {
    providerName: "咪咕",
    loginTitle: "登录咪咕音乐",
    loginNote: "用手机号验证码或咪咕账号密码登录",
    strings: {
      phone: "手机号", phonePlaceholder: "请输入手机号",
      smsCode: "验证码", smsCodePlaceholder: "请输入短信验证码",
      sendCode: "获取验证码", codeSent: "验证码已发送，请查收短信",
      loginBySms: "短信登录", loginByPassword: "账号密码", login: "登录",
      username: "账号", usernamePlaceholder: "咪咕账号（手机号或用户名）", password: "密码",
      passwordNote: "密码只用于本次登录校验，不会被保存。",
      loginNote: "登录后可同步你的咪咕歌单与喜欢的歌曲。",
      errorPhoneOrCode: "手机号或验证码格式不正确，请检查后重试",
      errorSmsCode: "验证码错误或已过期，请重新获取",
      errorSendTooOften: "验证码发送太频繁，请稍后再试",
      errorBadCredentials: "账号或密码不正确，请检查后重试",
      errorRiskControl: "触发了咪咕的安全验证，请改用短信登录或稍后重试",
      errorNetwork: "网络连接失败，请检查网络后重试",
      errorUnavailable: "咪咕暂时不可用，请稍后重试",
    },
  },
  en: {
    providerName: "Migu",
    loginTitle: "Sign in to Migu Music",
    loginNote: "Sign in with an SMS code or your Migu account password",
    strings: {
      phone: "Phone number", phonePlaceholder: "Enter your phone number",
      smsCode: "SMS code", smsCodePlaceholder: "Enter the SMS code",
      sendCode: "Send code", codeSent: "Code sent — check your messages",
      loginBySms: "SMS code", loginByPassword: "Password", login: "Sign in",
      username: "Account", usernamePlaceholder: "Migu account (phone or username)", password: "Password",
      passwordNote: "Your password is only used for this sign-in and is never stored.",
      loginNote: "Sign in to sync your Migu playlists and liked songs.",
      errorPhoneOrCode: "The phone number or code looks wrong — check and try again",
      errorSmsCode: "That code is wrong or has expired — request a new one",
      errorSendTooOften: "Codes are being sent too often — wait a moment and try again",
      errorBadCredentials: "Account or password is incorrect — check and try again",
      errorRiskControl: "Migu asked for a security check — use SMS sign-in or try again later",
      errorNetwork: "Network failed — check your connection and try again",
      errorUnavailable: "Migu is unavailable right now — try again later",
    },
  },
  vi: {
    providerName: "Migu",
    loginTitle: "Đăng nhập Migu Music",
    loginNote: "Đăng nhập bằng mã SMS hoặc mật khẩu tài khoản Migu",
    strings: {
      phone: "Số điện thoại", phonePlaceholder: "Nhập số điện thoại",
      smsCode: "Mã SMS", smsCodePlaceholder: "Nhập mã SMS",
      sendCode: "Gửi mã", codeSent: "Đã gửi mã — hãy kiểm tra tin nhắn",
      loginBySms: "Mã SMS", loginByPassword: "Mật khẩu", login: "Đăng nhập",
      username: "Tài khoản", usernamePlaceholder: "Tài khoản Migu (số điện thoại hoặc tên)", password: "Mật khẩu",
      passwordNote: "Mật khẩu chỉ dùng cho lần đăng nhập này và không được lưu.",
      loginNote: "Đăng nhập để đồng bộ danh sách phát và bài hát yêu thích trên Migu.",
      errorPhoneOrCode: "Số điện thoại hoặc mã chưa đúng — hãy kiểm tra lại",
      errorSmsCode: "Mã sai hoặc đã hết hạn — hãy yêu cầu mã mới",
      errorSendTooOften: "Gửi mã quá thường xuyên — hãy đợi một lúc rồi thử lại",
      errorBadCredentials: "Tài khoản hoặc mật khẩu không đúng — hãy kiểm tra lại",
      errorRiskControl: "Migu yêu cầu kiểm tra bảo mật — hãy dùng đăng nhập SMS hoặc thử lại sau",
      errorNetwork: "Kết nối mạng thất bại — hãy kiểm tra mạng rồi thử lại",
      errorUnavailable: "Migu tạm thời không khả dụng — hãy thử lại sau",
    },
  },
  in: {
    providerName: "Migu",
    loginTitle: "Masuk ke Migu Music",
    loginNote: "Masuk dengan kode SMS atau kata sandi akun Migu",
    strings: {
      phone: "Nomor telepon", phonePlaceholder: "Masukkan nomor telepon",
      smsCode: "Kode SMS", smsCodePlaceholder: "Masukkan kode SMS",
      sendCode: "Kirim kode", codeSent: "Kode terkirim — periksa pesan Anda",
      loginBySms: "Kode SMS", loginByPassword: "Kata sandi", login: "Masuk",
      username: "Akun", usernamePlaceholder: "Akun Migu (telepon atau nama pengguna)", password: "Kata sandi",
      passwordNote: "Kata sandi hanya digunakan untuk masuk ini dan tidak pernah disimpan.",
      loginNote: "Masuk untuk menyinkronkan daftar putar dan lagu favorit Migu Anda.",
      errorPhoneOrCode: "Nomor telepon atau kode tampaknya salah — periksa dan coba lagi",
      errorSmsCode: "Kode itu salah atau kedaluwarsa — minta kode baru",
      errorSendTooOften: "Kode dikirim terlalu sering — tunggu sebentar dan coba lagi",
      errorBadCredentials: "Akun atau kata sandi salah — periksa dan coba lagi",
      errorRiskControl: "Migu meminta pemeriksaan keamanan — gunakan masuk SMS atau coba lagi nanti",
      errorNetwork: "Jaringan gagal — periksa koneksi dan coba lagi",
      errorUnavailable: "Migu tidak tersedia saat ini — coba lagi nanti",
    },
  },
};
for (const [locale, texts] of Object.entries(MIGU_LOCALES)) {
  const localePath = join(foliaRoot, `src/i18n/locales/${locale}.ts`);
  let source = await read(localePath);
  if (source.includes('"migu": {')) continue;
  source = replaceOnce(source, `  "onlineProviderName": {`, `  "onlineProviderName": {\n    "migu": ${JSON.stringify(texts.providerName)},`, `${locale} provider name`);
  const noteBodian = /(\s*"loginNoteBodian": "[^"]*",)/.exec(source);
  if (!noteBodian) throw new Error(`Migu ${locale} loginNoteBodian anchor changed`);
  source = source.replace(noteBodian[1], `${noteBodian[1]}\n    "loginTitleMigu": ${JSON.stringify(texts.loginTitle)},\n    "loginNoteMigu": ${JSON.stringify(texts.loginNote)},`);
  const miguBlock = `  "migu": {\n${Object.entries(texts.strings).map(([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)},`).join("\n")}\n  },\n`;
  source = replaceOnce(source, `  "login": {`, miguBlock + `  "login": {`, `${locale} migu strings`);
  await write(localePath, source);
}

// Architecture test registration: migu joins the counted platforms, and the
// files outside its own folders that name it are pinned in the places list
// (providerRegistry is the platform list; the Worker entries are server
// entries found by path, like QQ's).
const platformCountPath = join(foliaRoot, "test/unit/onlineMusic/platformNameCount.ts");
let platformCount = await read(platformCountPath);
if (!platformCount.includes("migu: /migu|咪咕/i")) {
  platformCount = replaceOnce(platformCount, "    fnmusic: /fnmusic|飞牛/i,", "    fnmusic: /fnmusic|飞牛/i,\n    migu: /migu|咪咕/i,", "architecture platform names");
  await write(platformCountPath, platformCount);
}
const platformPlacesPath = join(foliaRoot, "test/unit/onlineMusic/platformNamePlaces.ts");
let platformPlaces = await read(platformPlacesPath);
if (!platformPlaces.includes("| 'migu'")) {
  platformPlaces = replaceOnce(platformPlaces, "| 'appleMusic', number>>", "| 'appleMusic' | 'migu', number>>", "architecture places union");
  platformPlaces = replaceOnce(platformPlaces, "appleMusic: 2, fnmusic: 2 }", "appleMusic: 2, fnmusic: 2, migu: 2 }", "architecture registry place");
  platformPlaces = replaceOnce(platformPlaces, "'src/utils/lyrics/parserCore.ts': { n: { qq: 1, kugou: 6, appleMusic: 1 }", "'src/utils/lyrics/parserCore.ts': { n: { qq: 1, kugou: 6, appleMusic: 1, migu: 1 }", "architecture lyric place");
  platformPlaces = replaceOnce(platformPlaces, "'worker/index.ts': { n: { qq: 11 }, kind: 'main', why: 'routes the QQ backend' },",
    "'worker/index.ts': { n: { qq: 11, migu: 6 }, kind: 'main', why: 'routes the QQ backend; the Migu lines route /api/migu to its adapter and export its rate-limit DO' },",
    "architecture worker places");
  await write(platformPlacesPath, platformPlaces);
}
// The MiguRateLimit export added a sixth migu line to worker/index.ts; trees
// applied before it carry the old count.
if (platformPlaces.includes("migu: 5")) {
  platformPlaces = platformPlaces.replace("migu: 5", "migu: 6");
  await write(platformPlacesPath, platformPlaces);
}

// Sign-in member census: migu's form login joins the per-platform rows.
const authMembersPath = join(foliaRoot, "test/unit/onlineMusic/authMembers.test.ts");
let authMembers = await read(authMembersPath);
if (!authMembers.includes("    migu: [")) {
  authMembers = replaceOnce(authMembers, `    fnmusic: [
        'checkLogin', 'describeLoginFailure', 'getLoginForm', 'getLoginStatus', 'getLoginTexts', 'logout', 'startLogin', 'submitLoginForm',
    ],`, `    fnmusic: [
        'checkLogin', 'describeLoginFailure', 'getLoginForm', 'getLoginStatus', 'getLoginTexts', 'logout', 'startLogin', 'submitLoginForm',
    ],
    // Form login like fnmusic (SMS code or account password in the login
    // window), but the session lives in the Worker DO, so there is no
    // startLogin/checkLogin pair of its own.
    migu: [
        'getLoginForm', 'getLoginStatus', 'getLoginTexts', 'logout', 'submitLoginForm',
    ],`, "auth members migu row");
  await write(authMembersPath, authMembers);
}

console.log(`Prepared the Migu web login channel for Cloudflare Workers (${copied.length} SDK files, ${pendingModules.length} stage-2 modules pending vendoring: ${pendingModules.join(", ") || "none"}).`);
