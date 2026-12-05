import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";

// Prepares the pinned Bodian package for Cloudflare Workers and wires the /api/bodian
// adapter plus the transport's web branch. The Qishui overlay generates the shared
// provider module registry and the Durable Object export; run it first.
const packageRoot = resolve("music/folia/node_modules/bodian-music-api");
const httpPath = resolve(packageRoot, "src/http.cjs");
const authPath = resolve(packageRoot, "src/auth.cjs");
const workerEntryPath = resolve("music/folia/worker/index.ts");
const transportPath = resolve("music/folia/src/services/onlineMusic/bodian/bodianTransport.ts");
const storageKeysPath = resolve("music/folia/dev/dedicatus/storageKeys.mjs");

const read = async path => readFile(path, "utf8");
const write = async (path, text) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, "utf8");
};
const replaceOnce = (source, anchor, replacement, label) => {
  if (replacement && source.includes(replacement)) return source;
  if (!source.includes(anchor)) {
    throw new Error(`Bodian ${label} anchor changed`);
  }
  return source.replace(anchor, replacement);
};

let httpSource = await read(httpPath);
if (!httpSource.includes("Workers edition: bounded fetch requests")) {
  httpSource = replaceOnce(
    httpSource,
    "const https = require('node:https');\n",
    "",
    "https import",
  );
// Workers fetch cannot send a GET body; the playback endpoints accept the same fields
// as signed query parameters, so GET requests sign and send without a body.
httpSource = replaceOnce(
  httpSource,
  "      const bodyText = body === undefined ? '' : JSON.stringify(body);",
  "      const bodyText = method === 'GET' || method === 'HEAD' || body === undefined ? '' : JSON.stringify(body);",
  "GET body",
);
const requestJsonStart = httpSource.indexOf("// Bounded requests support the desktop API's GET-with-JSON-body playback endpoints.");
const requestJsonEnd = httpSource.indexOf("\nfunction createBodianClient", requestJsonStart);
if (requestJsonStart < 0 || requestJsonEnd < 0) throw new Error("Bodian requestJson anchor changed");
const fetchRequestJson = `// Workers edition: bounded fetch requests. GET playback endpoints carry their fields
// as signed query parameters (see createBodianClient), so no GET body is ever sent.
async function requestJson(url, { method = 'GET', headers = {}, body = '', timeoutMs = 15000 } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : (body || undefined),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
    });
  } catch (error) {
    throw new BodianError('network', error?.name === 'TimeoutError' ? 'Bodian request timed out' : 'Bodian request failed');
  }
  if (response.status < 200 || response.status >= 300) {
    throw new BodianError(response.status === 401 ? 'auth-required' : 'network',
      \`Bodian HTTP \${response.status}\`);
  }
  let bytes;
  try {
    bytes = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new BodianError('network', 'Bodian response was interrupted');
  }
  if (bytes.length > MAX_RESPONSE_BYTES) {
    throw new BodianError('invalid-response', 'Bodian response exceeded the size limit');
  }
  try {
    const encoding = String(response.headers.get('content-encoding') || '');
    // Fetch already decompresses responses but retains Content-Encoding.
    const compressed = encoding.includes('gzip') && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const decoded = compressed ? zlib.gunzipSync(bytes, { maxOutputLength: MAX_RESPONSE_BYTES }) : bytes;
    return JSON.parse(decoded.toString('utf8'));
  } catch {
    throw new BodianError('invalid-response', 'Bodian returned an unreadable response');
  }
}
`;
httpSource = httpSource.slice(0, requestJsonStart) + fetchRequestJson + httpSource.slice(requestJsonEnd);
}
await write(httpPath, httpSource);

let authSource = await read(authPath);
authSource = replaceOnce(
  authSource,
  "      return { imageUrl: await QRCode.toDataURL(url.toString(), { width: 320, margin: 3 }) };",
  `      // SVG rendering is pure JavaScript and avoids PNG/native bindings in Workers.
      const svg = await QRCode.toString(url.toString(), { type: 'svg', margin: 3 });
      return { imageUrl: \`data:image/svg+xml;charset=utf-8,\${encodeURIComponent(svg)}\` };`,
  "qr create",
);
await write(authPath, authSource);

let workerEntry = await read(workerEntryPath);
const importAnchor = 'import { QQ_API_PREFIX, type QqServerlessEnv, handleQq } from "./qq.ts";';
const apiImport = 'import { handleBodianApi } from "../../worker/bodian-api-adapter.mjs";';
const routeAnchor = '    if (url.pathname === "/api/generate-theme") {';
const routeBlock = `    if (url.pathname === "/api/bodian" || url.pathname.startsWith("/api/bodian/")) {
      try {
        return await handleBodianApi(request, env);
      } catch (error) {
        console.error("[worker] Bodian API adapter failed:", error);
        return new Response(
          JSON.stringify({ code: 502, msg: "Bodian API adapter failed" }),
          { status: 502, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } },
        );
      }
    }

`;
if (!workerEntry.includes(importAnchor)) throw new Error("Folia Worker QQ import anchor changed");
if (!workerEntry.includes(routeAnchor)) throw new Error("Folia Worker route anchor changed");
if (!workerEntry.includes(apiImport)) workerEntry = workerEntry.replace(importAnchor, importAnchor + "\n" + apiImport);
if (!workerEntry.includes("/api/bodian/")) workerEntry = workerEntry.replace(routeAnchor, routeBlock + routeAnchor);
await write(workerEntryPath, workerEntry);

let transportSource = await read(transportPath);
transportSource = replaceOnce(
  transportSource,
  "import { OnlineProviderError } from '../../../types/onlineMusic';",
  `import { OnlineProviderError } from '../../../types/onlineMusic';
import { readProviderSessionValue, removeProviderSessionValue, writeProviderSessionValue } from '../providerStorage';`,
  "providerStorage import",
);

const webHelpers = `const getBodianWebApiBase = (): string => {
    const viteValue = typeof import.meta !== 'undefined' && import.meta.env?.MODE !== 'test'
        ? String((import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_BODIAN_API_BASE || '')
        : '';
    const processValue = typeof process !== 'undefined'
        ? String(process.env?.VITE_BODIAN_API_BASE || '')
        : '';
    const value = viteValue || processValue;
    return value.trim().replace(/\\/$/, '');
};

// The web session token names this browser's Durable Object login channel; the account
// session itself stays server-side, sealed in the channel.
const readBodianWebSessionToken = (): string => readProviderSessionValue('bodian', 'webSession') || '';
const rememberBodianWebSessionToken = (token: string): void => writeProviderSessionValue('bodian', 'webSession', token);
const forgetBodianWebSessionToken = (): void => removeProviderSessionValue('bodian', 'webSession');

async function requestBodianWeb(operation: BodianOperation, params: BodianParams): Promise<BodianBridgeResult> {
    const token = readBodianWebSessionToken();
    let response: Response;
    try {
        response = await fetch(\`\${getBodianWebApiBase()}/request\`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'content-type': 'application/json',
                ...(token ? { authorization: \`Bearer \${token}\` } : {}),
            },
            body: JSON.stringify({ operation, params }),
        });
    } catch (error) {
        throw new OnlineProviderError('network', BODIAN_BRIDGE_FAILED, 'bodian', error);
    }
    type BodianWebPayload = { ok?: unknown; sessionToken?: unknown; error?: { message?: unknown } };
    const payload = await response.json().catch(() => null) as BodianWebPayload | null;
    if (typeof payload?.sessionToken === 'string' && payload.sessionToken) {
        rememberBodianWebSessionToken(payload.sessionToken);
    }
    if (!payload || typeof payload.ok !== 'boolean') {
        // A rejected device token starts over with a fresh channel on the next request.
        if (response.status === 401) forgetBodianWebSessionToken();
        const message = typeof payload?.error?.message === 'string' && payload.error.message
            ? payload.error.message
            : \`Bodian web request failed: \${response.status}\`;
        return { ok: false, error: { code: response.status === 401 ? 'auth-required' : 'network', message } };
    }
    return payload as BodianBridgeResult;
}

`;
transportSource = replaceOnce(
  transportSource,
  "export const getBodianTransportAvailability = () => (",
  webHelpers + "export const getBodianTransportAvailability = () => (",
  "web helpers",
);
transportSource = replaceOnce(
  transportSource,
  `export const getBodianTransportAvailability = () => (
    typeof window !== 'undefined' && typeof window.electron?.bodianRequest === 'function'
        ? { configured: true } as const
        : { configured: false, reason: 'runtime-unavailable' } as const
);`,
  `export const getBodianTransportAvailability = () => (
    typeof window !== 'undefined' && typeof window.electron?.bodianRequest === 'function'
        ? { configured: true } as const
        : getBodianWebApiBase()
            ? { configured: true } as const
            : { configured: false, reason: 'runtime-unavailable' } as const
);`,
  "availability",
);
transportSource = replaceOnce(
  transportSource,
  `    try { result = await window.electron!.bodianRequest(operation, boundedParams); }
    catch (error) { throw new OnlineProviderError('network', BODIAN_BRIDGE_FAILED, 'bodian', error); }`,
  `    if (typeof window !== 'undefined' && typeof window.electron?.bodianRequest === 'function') {
        try { result = await window.electron!.bodianRequest(operation, boundedParams); }
        catch (error) { throw new OnlineProviderError('network', BODIAN_BRIDGE_FAILED, 'bodian', error); }
    } else {
        result = await requestBodianWeb(operation, boundedParams);
    }`,
  "request branch",
);
await write(transportPath, transportSource);

let storageKeys = await read(storageKeysPath);
if (!storageKeys.includes("'provider:bodian:webSession'")) {
  storageKeys = replaceOnce(
    storageKeys,
    "    'provider:kugou:cookie',",
    "    'provider:bodian:webSession',\n    'provider:kugou:cookie',",
    "storage key",
  );
  await write(storageKeysPath, storageKeys);
}

console.log("Prepared the Bodian web login channel for Cloudflare Workers.");
