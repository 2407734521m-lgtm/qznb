#!/usr/bin/env node
// 生成 App 网页同步标记（用户 2026-12-12 定规：明显更新才弹窗，小修静默同步）。
// 部署构建后运行：node scripts/gen-web-version.mjs
// - dist/web-build.json：本版构建号（打包进 App / 同步目录，App 靠它判新旧）
// - dist/app/web-version.json：线上标记 { build, level, notes }（App 联网查）
// - dist/app/web-manifest.json：可同步文件清单（壳按清单下载到本地同步目录）
// 级别默认 minor（小修静默）；明显更新发版前改 public/app/web-release.json
// 为 { "level": "major", "notes": "更新说明" }，不兼容改 "breaking"；
// 发完下一版记得改回 minor。
//
// H5 离线包（报告 §5，大厂通用做法，手写版，不接任何 SDK）：
// - dist/manifest.json：本次构建的离线包文件清单（version + 每文件 sha256/size），
//   打包进 APK 当内置版清单；壳用它判内置版号、拦截时只放行清单里的文件。
// - dist/app/offline/<app>/version.json：{version, minShellVersion, url, sha256,
//   size, manifestUrl}，壳启动时后台查它（version 是单调递增整数）。
// - dist/app/offline/<app>/web-<version>.zip：离线包（确定性 zip：固定时间戳、
//   排序、deflate；内容不变则字节不变，sha 可复现）。
// - dist/app/offline/<app>/web-<version>/manifest.json：与 zip 内 manifest.json 同内容。
// - 上一版的 zip + manifest 尽量从线上拉下来保留（全局回滚用）。
// 版本号来源：CI 传 OFFLINE_VERSION=${{ github.run_number }}；内容没变则沿用
// 线上版本号（不白升版）；内容变了取 max(OFFLINE_VERSION, 线上版本+1)。
// minShellVersion：壳的最低可用序号，壳发新版改了桥/能力时同步改默认值
// （也可用环境变量 OFFLINE_MIN_SHELL_WEB / _ADMIN / _MUSICDL 覆盖）。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import https from 'node:https';

const dist = join(process.cwd(), 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html 不存在，先 npm run build');
  process.exit(1);
}
const indexHtml = readFileSync(join(dist, 'index.html'));
const build = (process.env.GITHUB_SHA || '').slice(0, 12)
  || createHash('sha256').update(indexHtml).digest('hex').slice(0, 12);

let level = 'minor';
let notes = '';
const releasePath = join(process.cwd(), 'public/app/web-release.json');
if (existsSync(releasePath)) {
  try {
    const rel = JSON.parse(readFileSync(releasePath, 'utf8'));
    if (rel.level === 'major' || rel.level === 'breaking') level = rel.level;
    if (typeof rel.notes === 'string') notes = rel.notes;
  } catch { /* 标记文件坏了按小修处理，不挡部署 */ }
}

const skipDirs = new Set(['app', 'realworld', 'x-images', 'x-videos']);
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(dist, full).split('\\').join('/');
    if (statSync(full).isDirectory()) {
      if (!skipDirs.has(rel)) walk(full);
    } else if (rel !== '404.html' && rel !== 'web-build.json' && rel !== 'manifest.json') {
      files.push('/' + rel);
    }
  }
};
walk(dist);
files.sort();

mkdirSync(join(dist, 'app'), { recursive: true });
writeFileSync(join(dist, 'web-build.json'), JSON.stringify({ build }) + '\n');
writeFileSync(join(dist, 'app/web-version.json'), JSON.stringify({ build, level, notes }, null, 2) + '\n');
writeFileSync(join(dist, 'app/web-manifest.json'), JSON.stringify({ build, files }) + '\n');
console.log(`web-version: build=${build} level=${level} files=${files.length}`);

/* ================= H5 离线包（报告 §5） ================= */

const OFFLINE_BASE_URL = 'https://qianzhi.pw/app/offline';
const OFFLINE_VERSION_ENV = Math.max(1, parseInt(process.env.OFFLINE_VERSION || '1', 10) || 1);
const OFFLINE_MIN_SHELL = {
  web: Number(process.env.OFFLINE_MIN_SHELL_WEB || 16),
  admin: Number(process.env.OFFLINE_MIN_SHELL_ADMIN || 10),
  musicdl: Number(process.env.OFFLINE_MIN_SHELL_MUSICDL || 13),
};
const MAX_OFFLINE_ZIP_BYTES = 50 * 1024 * 1024;

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

// CRC-32 (IEEE 802.3) for zip entries.
const CRC_TABLE = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 确定性 zip：条目按路径排序、DOS 时间固定 1980-01-01 00:00、deflate level 9、
// 无扩展字段。内容不变则字节不变，sha256 可复现。
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const { path, data } of entries) {
    const name = Buffer.from(path, 'utf8');
    const crc = crc32(data);
    const compressed = deflateRawSync(data, { level: 9 });
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 文件名
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // mod time 00:00:00
    local.writeUInt16LE(0x0021, 12); // mod date 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = centralParts.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(centralParts.length / 2, 8);
  end.writeUInt16LE(centralParts.length / 2, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

function fetchBuffer(url, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    let req;
    try {
      req = https.get(url, { timeout: timeoutMs, headers: { 'Cache-Control': 'no-cache' } }, (res) => {
        if (res.statusCode !== 200) { res.resume(); finish(null); return; }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => finish(Buffer.concat(chunks)));
        res.on('error', () => finish(null));
      });
    } catch { finish(null); return; }
    req.on('timeout', () => { try { req.destroy(); } catch { /* ignore */ } finish(null); });
    req.on('error', () => finish(null));
  });
}
async function fetchJson(url, timeoutMs = 8000) {
  const buf = await fetchBuffer(url, timeoutMs);
  if (!buf) return null;
  try { return JSON.parse(buf.toString('utf8')); } catch { return null; }
}

// 离线包文件清单：与打包进 APK 的子集一致（跳过 app/ 与用户媒体目录）。
// 含 web-build.json 与 404.html；manifest.json 自身不列入自己的清单。
function collectWebFiles() {
  const out = [];
  const walkDir = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const rel = relative(dist, full).split('\\').join('/');
      if (statSync(full).isDirectory()) {
        if (!skipDirs.has(rel)) walkDir(full);
      } else if (rel !== 'manifest.json') {
        out.push(rel);
      }
    }
  };
  walkDir(dist);
  out.sort();
  return out;
}

async function buildOfflinePackage({ app, minShell, zipPrefix, files }) {
  // files: [{ path, data: Buffer }]，path 为相对路径（不带前导 /）。
  const manifestFiles = files.map(({ path, data }) => ({
    path,
    sha256: sha256Hex(data),
    size: data.length,
  }));
  const liveVersion = await fetchJson(`${OFFLINE_BASE_URL}/${app}/version.json`);
  const liveVer = Number(liveVersion?.version) || 0;
  let liveFiles = null;
  if (liveVersion?.manifestUrl) {
    const liveManifest = await fetchJson(liveVersion.manifestUrl);
    if (Array.isArray(liveManifest?.files)) liveFiles = liveManifest.files;
  }
  const unchanged = liveFiles !== null
    && JSON.stringify(liveFiles) === JSON.stringify(manifestFiles);
  const version = unchanged
    ? liveVer
    : Math.max(OFFLINE_VERSION_ENV, liveVer + 1);
  if (version <= 0) throw new Error(`offline version 非法: ${version}`);
  const manifest = { version, files: manifestFiles };
  const manifestJson = Buffer.from(JSON.stringify(manifest) + '\n', 'utf8');
  const zipEntries = [...files.map(({ path, data }) => ({ path, data })), { path: 'manifest.json', data: manifestJson }];
  zipEntries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const zip = buildZip(zipEntries);
  if (zip.length > MAX_OFFLINE_ZIP_BYTES) throw new Error(`离线包过大: ${zip.length} 字节`);
  const zipSha = sha256Hex(zip);
  const outDir = join(dist, 'app', 'offline', app);
  mkdirSync(outDir, { recursive: true });
  const zipName = `${zipPrefix}-${version}.zip`;
  const manifestDirName = `${zipPrefix}-${version}`;
  mkdirSync(join(outDir, manifestDirName), { recursive: true });
  writeFileSync(join(outDir, zipName), zip);
  writeFileSync(join(outDir, manifestDirName, 'manifest.json'), manifestJson);
  const versionJson = {
    version,
    minShellVersion: minShell,
    url: `${OFFLINE_BASE_URL}/${app}/${zipName}`,
    sha256: zipSha,
    size: zip.length,
    manifestUrl: `${OFFLINE_BASE_URL}/${app}/${manifestDirName}/manifest.json`,
  };
  writeFileSync(join(outDir, 'version.json'), JSON.stringify(versionJson, null, 2) + '\n');
  // 保留上一版（全局回滚用）：从线上拉旧 zip + manifest，失败就跳过。
  if (liveVer > 0 && liveVer !== version && liveVersion?.url) {
    try {
      const prevZip = await fetchBuffer(liveVersion.url, 60000);
      const prevManifest = liveVersion.manifestUrl
        ? await fetchBuffer(liveVersion.manifestUrl)
        : null;
      if (prevZip && prevZip.length > 0) {
        const prevZipName = liveVersion.url.split('/').pop();
        if (prevZipName && /^[\w.\-]+$/.test(prevZipName)) {
          writeFileSync(join(outDir, prevZipName), prevZip);
        }
        if (prevManifest) {
          mkdirSync(join(outDir, `${zipPrefix}-${liveVer}`), { recursive: true });
          writeFileSync(join(outDir, `${zipPrefix}-${liveVer}`, 'manifest.json'), prevManifest);
        }
        console.log(`offline ${app}: 保留上一版 v${liveVer}`);
      }
    } catch { /* 上一版拉不到不挡部署 */ }
  }
  console.log(`offline ${app}: version=${version} minShell=${minShell} zip=${zipName} sha256=${zipSha.slice(0, 16)}… size=${zip.length} files=${manifestFiles.length}${unchanged ? ' (内容未变，沿用线上版本)' : ''}`);
  return { version, manifest, zip, zipSha };
}

try {
  // 主站 + 管理版共用同一份网站构建产物（admin.qianzhi.pw 经 Worker 反代同一份
  // React 应用，线上 index.html 引用的 JS 分块与主站完全一致，已实查）。
  const webRelPaths = collectWebFiles();
  const webFiles = webRelPaths.map((rel) => ({ path: rel, data: readFileSync(join(dist, rel)) }));
  const webPkg = await buildOfflinePackage({ app: 'web', minShell: OFFLINE_MIN_SHELL.web, zipPrefix: 'web', files: webFiles });
  await buildOfflinePackage({ app: 'admin', minShell: OFFLINE_MIN_SHELL.admin, zipPrefix: 'web', files: webFiles });
  // 内置版清单（打包进 APK 用，与 web 包的 manifest 同内容）。
  writeFileSync(join(dist, 'manifest.json'), JSON.stringify(webPkg.manifest) + '\n');

  // 音乐下载：单页 download.html + web-build.json（build 取已 bump 的标记）。
  const dlPath = join(process.cwd(), 'radio', 'public', 'download.html');
  let musicdlBuild = 'musicdl-3.3';
  try {
    const marker = JSON.parse(readFileSync(join(process.cwd(), 'public', 'app', 'musicdl-web-version.json'), 'utf8'));
    if (typeof marker.build === 'string' && marker.build) musicdlBuild = marker.build;
  } catch { /* 读不到标记就用默认 build */ }
  const dlFiles = [
    { path: 'download.html', data: readFileSync(dlPath) },
    { path: 'web-build.json', data: Buffer.from(JSON.stringify({ build: musicdlBuild }) + '\n', 'utf8') },
  ];
  await buildOfflinePackage({ app: 'musicdl', minShell: OFFLINE_MIN_SHELL.musicdl, zipPrefix: 'musicdl', files: dlFiles });
} catch (e) {
  console.error(`::warning::离线包生成失败（不挡部署，App 将收不到离线更新）: ${e?.message || e}`);
}
