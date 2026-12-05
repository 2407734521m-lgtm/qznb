import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { resolve, dirname, join } from "node:path";

// Wires the Migu web login channel into the Folia Worker: copies the vendored
// migu-api-enhanced subset (pinned b74100a, MIT) into folia/worker/migu-sdk with
// Workers patches, generates the whitelist registry, and routes /api/migu.
// Run after apply-folia-qishui-workers.mjs (it owns the ProviderLoginChannel export).
const vendorRoot = resolve("music/vendor/migu-api-enhanced/src");
const sdkRoot = resolve("music/folia/worker/migu-sdk");
const generatedPath = resolve("music/folia/worker/migu-modules.generated.ts");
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

// --- Generated whitelist registry ---------------------------------------------------
const generated = `// Generated by music/scripts/apply-folia-migu-workers.mjs. Do not edit by hand.
// Vendored SDK: music/vendor/migu-api-enhanced (Domdkw/miguMusic-api-enhanced,
// pinned b74100a, MIT). The operation logic lives in music/worker/migu-core.mjs.
import { searchSong } from "./migu-sdk/modules/search.ts";
import { searchSinger as searchSingerFn } from "./migu-sdk/modules/search_singer.ts";
import { searchAlbum as searchAlbumFn } from "./migu-sdk/modules/search_album.ts";
import { searchPlaylist as searchPlaylistFn } from "./migu-sdk/modules/search_playlist.ts";
import { getSongInfoByContentIds, getSongInfoBySongIds } from "./migu-sdk/modules/song_info.ts";
import { getLyric } from "./migu-sdk/modules/lyric.ts";
import { getMrc } from "./migu-sdk/modules/mrc.ts";
import { getUrlV2 } from "./migu-sdk/modules/url_v2.ts";
import { getUrlH5V24 } from "./migu-sdk/modules/url_h5v2.4.ts";
import { checkCanListen } from "./migu-sdk/modules/can-listen.ts";
import { loginPhone } from "./migu-sdk/modules/login_phone.ts";
import { loginNP } from "./migu-sdk/modules/login_np.ts";
import { getPacmToken } from "./migu-sdk/modules/passport_pacmToken.ts";
import { checkToken } from "./migu-sdk/modules/passport_checkToken.ts";
import { logout } from "./migu-sdk/modules/passport_logout.ts";
import { getUserHeader } from "./migu-sdk/modules/user_page_header.ts";
import { getUserMyList } from "./migu-sdk/modules/user_myList.ts";
import { withMiguContext } from "./migu-sdk/utils/h5fetch.ts";
import { getDeviceId } from "./migu-sdk/utils/device.ts";
// @ts-ignore Plain-JS operation core shared with the Node test suite.
import { createMiguApiCore, MIGU_OPERATIONS as CORE_OPERATIONS } from "../../worker/migu-core.mjs";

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
        console.error("[worker] Migu API adapter failed:", error);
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
await write(workerEntryPath, workerEntry);

console.log(`Prepared the Migu web login channel for Cloudflare Workers (${copied.length} SDK files).`);
