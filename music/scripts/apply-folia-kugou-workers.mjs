import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";

// Prepares the pinned KuGouMusicApi package for Cloudflare Workers and wires the
// /api/kugou adapter into the Folia Worker entry. Mirrors apply-folia-netease-workers.mjs.
const packageRoot = resolve("music/folia/node_modules/kugoumusicapi");
const requestPath = resolve(packageRoot, "util/request.js");
const runtimePath = resolve(packageRoot, "util/runtime.js");
const simulatePath = resolve(packageRoot, "util/generate_simulate.js");
const qrCreatePath = resolve(packageRoot, "module/login_qr_create.js");
const generatedPath = resolve("music/folia/worker/kugou-modules.generated.ts");
const workerEntryPath = resolve("music/folia/worker/index.ts");
const transportPath = resolve("music/folia/src/services/onlineMusic/kugou/kugouTransport.ts");

const read = async path => readFile(path, "utf8");
const write = async (path, text) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, "utf8");
};
const replaceOnce = (source, anchor, replacement, label) => {
  if (replacement && source.includes(replacement)) return source;
  if (!source.includes(anchor)) {
    throw new Error(`Kugou ${label} anchor changed`);
  }
  return source.replace(anchor, replacement);
};

let requestSource = await read(requestPath);
requestSource = replaceOnce(
  requestSource,
  "const axios = require('axios');",
  `const axiosModule = require('axios');
const axios = axiosModule.default || axiosModule;
axios.defaults.adapter = 'fetch';`,
  "axios import",
);
// The Fetch adapter returns ArrayBuffer for responseType 'arraybuffer'; register_dev
// decrypts res.body.toString('base64'), which needs a Buffer.
requestSource = replaceOnce(
  requestSource,
  "      const body = response.data;",
  `      const rawBody = response.data;
      const body = rawBody instanceof ArrayBuffer ? Buffer.from(rawBody) : rawBody;`,
  "arraybuffer body",
);
await write(requestPath, requestSource);

// The axios Fetch adapter stamps cache: 'default' onto every Request; the Workers
// runtime rejects that cache mode, so the adapter would fail before any fetch.
const axiosFetchPath = resolve("music/folia/node_modules/axios/lib/adapters/fetch.js");
let axiosFetchSource = await read(axiosFetchPath);
axiosFetchSource = replaceOnce(
  axiosFetchSource,
  "  cache: 'default',",
  "  cache: undefined, // Workers rejects the 'default' cache mode",
  "axios fetch cache mode",
);
await write(axiosFetchPath, axiosFetchSource);
// Bundlers may resolve axios through its dist builds instead of lib/, so the same
// cache-mode fix goes into every shipped build that carries the default.
for (const distFile of [
  "dist/esm/axios.js",
  "dist/esm/axios.min.js",
  "dist/browser/axios.cjs",
  "dist/node/axios.cjs",
  "dist/axios.js",
  "dist/axios.min.js",
]) {
  const distPath = resolve("music/folia/node_modules/axios", distFile);
  let distSource;
  try {
    distSource = await read(distPath);
  } catch {
    continue;
  }
  const patched = distSource.replace(/cache:\s*(["'])default\1/g, "cache:undefined");
  if (patched !== distSource) await write(distPath, patched);
}

let runtimeSource = await read(runtimePath);
runtimeSource = replaceOnce(
  runtimeSource,
  "  const source = Array.isArray(args) ? args : process.argv.slice(2);",
  "  const source = Array.isArray(args) ? args : (process.argv || []).slice(2);",
  "cli args",
);
await write(runtimePath, runtimeSource);

let simulateSource = await read(simulatePath);
simulateSource = replaceOnce(
  simulateSource,
  "  console.log(sidPlaintext);",
  "  // Workers edition: the sid plaintext carries device ids; it is never logged.",
  "simulate log",
);
await write(simulatePath, simulateSource);

let qrCreateSource = await read(qrCreatePath);
qrCreateSource = replaceOnce(
  qrCreateSource,
  "          base64: params?.qrimg ? await qrcode.toDataURL(url) : '',",
  "          // SVG rendering is pure JavaScript and avoids PNG/native bindings in Workers.\n          base64: params?.qrimg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await qrcode.toString(url, { type: 'svg', margin: 1 }))}` : '',",
  "qr create",
);
await write(qrCreatePath, qrCreateSource);

// The package has no logout module; the adapter answers /logout locally.
const routes = [
  ["register_dev", "/register/dev"],
  ["login_qr_key", "/login/qr/key"],
  ["login_qr_create", "/login/qr/create"],
  ["login_qr_check", "/login/qr/check"],
  ["user_detail", "/user/detail"],
  ["user_vip_detail", "/user/vip/detail"],
  ["youth_union_vip", "/youth/union/vip"],
  ["youth_day_vip", "/youth/day/vip"],
  ["youth_day_vip_upgrade", "/youth/day/vip/upgrade"],
  ["user_playlist", "/user/playlist"],
  ["user_cloud", "/user/cloud"],
  ["user_cloud_url", "/user/cloud/url"],
  ["user_listen", "/user/listen"],
  ["search", "/search"],
  ["audio", "/audio"],
  ["krm_audio", "/krm/audio"],
  ["song_url", "/song/url"],
  ["song_climax", "/song/climax"],
  ["search_lyric", "/search/lyric"],
  ["lyric", "/lyric"],
  ["playlist_track_all", "/playlist/track/all"],
  ["playlist_detail", "/playlist/detail"],
  ["album_detail", "/album/detail"],
  ["album_songs", "/album/songs"],
  ["artist_detail", "/artist/detail"],
  ["artist_albums", "/artist/albums"],
  ["artist_audios", "/artist/audios"],
  ["everyday_recommend", "/everyday/recommend"],
  ["everyday_history", "/everyday/history"],
  ["personal_fm", "/personal/fm"],
  ["top_card_youth", "/top/card_youth"],
  ["playlist_add", "/playlist/add"],
  ["playlist_del", "/playlist/del"],
  ["playlist_tracks_add", "/playlist/tracks/add"],
  ["playlist_tracks_del", "/playlist/tracks/del"],
];
const imports = routes.map(([name], index) =>
  `// @ts-ignore Upstream API module is CommonJS JavaScript without declaration files.\nimport module${index} from "../node_modules/kugoumusicapi/module/${name}.js";`
).join("\n");
const definitions = routes.map(([name, route], index) =>
  `  { name: ${JSON.stringify(name)}, route: ${JSON.stringify(route)}, handler: (module${index} as any)?.default ?? (module${index} as any) },`
).join("\n");
const generated = `// Generated by music/scripts/apply-folia-kugou-workers.mjs. Do not edit by hand.\n${imports}\n\nexport const KUGOU_MODULES = [\n${definitions}\n] as const;\n`;
await write(generatedPath, generated);

let workerEntry = await read(workerEntryPath);
const importAnchor = 'import { QQ_API_PREFIX, type QqServerlessEnv, handleQq } from "./qq.ts";';
const apiImport = 'import { handleKugouApi } from "../../worker/kugou-api-adapter.mjs";';
const routeAnchor = '    if (url.pathname === "/api/generate-theme") {';
const routeBlock = `    if (url.pathname === "/api/kugou" || url.pathname.startsWith("/api/kugou/")) {
      try {
        return await handleKugouApi(request, env);
      } catch (error) {
        console.error("[worker] Kugou API adapter failed:", error);
        return new Response(
          JSON.stringify({ code: 502, msg: "Kugou API adapter failed" }),
          { status: 502, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } },
        );
      }
    }

`;
if (!workerEntry.includes(importAnchor)) throw new Error("Folia Worker QQ import anchor changed");
if (!workerEntry.includes(routeAnchor)) throw new Error("Folia Worker route anchor changed");
if (!workerEntry.includes(apiImport)) workerEntry = workerEntry.replace(importAnchor, importAnchor + "\n" + apiImport);
if (!workerEntry.includes("/api/kugou/")) workerEntry = workerEntry.replace(routeAnchor, routeBlock + routeAnchor);
await write(workerEntryPath, workerEntry);

// The legacy playInfo fallback fetches m.kugou.com through the lyric proxy and plays the
// returned CDN URL directly; KuGou's audio CDN sends no CORS headers, so on the web the
// adapter serves it instead and rewrites the URL through the media proxy. The adapter
// answers 502 only for its own upstream failure, preserving the error semantics below.
let transportSource = await read(transportPath);
transportSource = replaceOnce(
  transportSource,
  `    const requestUrl = typeof window !== 'undefined' && window.electron
        ? targetUrlString
        : lyricProxyWebUrl(targetUrlString);`,
  `    const webApiBase = typeof window !== 'undefined' && window.electron ? '' : getWebApiBase();
    const requestUrl = webApiBase
        ? \`\${webApiBase}/legacy-play-info?hash=\${encodeURIComponent(hash)}\`
        : typeof window !== 'undefined' && window.electron
            ? targetUrlString
            : lyricProxyWebUrl(targetUrlString);`,
  "legacy playInfo web route",
);
await write(transportPath, transportSource);

// The legacy fallback now goes through the adapter on the web; keep its transport test
// asserting the route that is actually built.
const transportTestPath = resolve("music/folia/test/unit/onlineMusic/kugouTransport.test.ts");
let transportTest = await read(transportTestPath);
transportTest = replaceOnce(
  transportTest,
  "    it('builds the legacy mobile playInfo request through the Web lyric proxy', async () => {",
  "    it('builds the legacy mobile playInfo request through the configured Web adapter', async () => {",
  "legacy test name",
);
transportTest = replaceOnce(
  transportTest,
  `        const proxyUrl = new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost');
        const targetUrl = new URL(proxyUrl.searchParams.get('url') || '');
        expect(targetUrl.hostname).toBe('m.kugou.com');
        expect(targetUrl.pathname).toBe('/app/i/getSongInfo.php');
        expect(targetUrl.searchParams.get('cmd')).toBe('playInfo');
        expect(targetUrl.searchParams.get('hash')).toBe('B18B946D9B510FC72AB848FA17D06AFB');`,
  `        const adapterUrl = new URL(String(fetchMock.mock.calls[0][0]));
        expect(adapterUrl.origin).toBe('https://kugou.example.test');
        expect(adapterUrl.pathname).toBe('/legacy-play-info');
        expect(adapterUrl.searchParams.get('hash')).toBe('B18B946D9B510FC72AB848FA17D06AFB');`,
  "legacy test route",
);
await write(transportTestPath, transportTest);

console.log(`Prepared ${routes.length} allowlisted Kugou API routes for Cloudflare Workers.`);
