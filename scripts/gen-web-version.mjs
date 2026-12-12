#!/usr/bin/env node
// 生成 App 网页同步标记（用户 2026-12-12 定规：明显更新才弹窗，小修静默同步）。
// 部署构建后运行：node scripts/gen-web-version.mjs
// - dist/web-build.json：本版构建号（打包进 App / 同步目录，App 靠它判新旧）
// - dist/app/web-version.json：线上标记 { build, level, notes }（App 联网查）
// - dist/app/web-manifest.json：可同步文件清单（壳按清单下载到本地同步目录）
// 级别默认 minor（小修静默）；明显更新发版前改 public/app/web-release.json
// 为 { "level": "major", "notes": "更新说明" }，不兼容改 "breaking"；
// 发完下一版记得改回 minor。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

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
    } else if (rel !== '404.html' && rel !== 'web-build.json') {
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
