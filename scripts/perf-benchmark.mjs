#!/usr/bin/env node
/* 本地跑分：对 vite preview 起的本地站实测首屏/帧率/弱网。
 * 用法：npm run build && node scripts/perf-benchmark.mjs [out.json]
 * 不碰线上（维护模式开着，线上会被拦），只测本地构建。
 * 指标口径：LCP/FCP 取 PerformanceObserver 实测；FPS 取滚动 3 秒内
 * rAF 帧间隔；弱网用 CDP 模拟 Slow 3G（400kbps / 400ms RTT）+ 4x CPU 节流。
 * 数字全部来自本次运行，不编造。
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}/`;
const outPath = process.argv[2] || '/tmp/perf-benchmark-20261231.json';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitReady() {
  for (let i = 0; i < 180; i++) {
    try {
      const res = await fetch(BASE);
      if (res.ok) return;
    } catch {}
    await sleep(500);
  }
  throw new Error('preview 未起来');
}

async function measure(browser, label, throttle) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  if (throttle) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await page.addInitScript(() => {
    window.__vitals = {};
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.entryType === 'largest-contentful-paint') window.__vitals.lcp = Math.round(e.startTime);
          if (e.entryType === 'paint') window.__vitals[e.name === 'first-contentful-paint' ? 'fcp' : 'fp'] = Math.round(e.startTime);
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.entryType === 'paint') window.__vitals[e.name === 'first-contentful-paint' ? 'fcp' : 'fp'] = Math.round(e.startTime);
        }
      }).observe({ type: 'paint', buffered: true });
    } catch {}
  });
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'load', timeout: 60000 });
  await sleep(4000);
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    return n ? { ttfb: Math.round(n.responseStart), domContentLoaded: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) } : null;
  });
  const vitals = await page.evaluate(() => window.__vitals || {});
  // 滚动帧率：3 秒内匀速滚到底再滚回，数 rAF 帧
  const fps = await page.evaluate(() => new Promise((resolve) => {
    const gaps = [];
    let last = performance.now();
    const start = performance.now();
    const h = document.documentElement.scrollHeight || 2000;
    function tick(now) {
      gaps.push(now - last);
      last = now;
      const p = Math.min(1, (now - start) / 3000);
      window.scrollTo(0, p < 0.5 ? h * p * 2 : h * (2 - p * 2));
      if (now - start < 3000) requestAnimationFrame(tick);
      else {
        // 掉帧/卡死（>250ms 的间隔）单独计 stalls，不计入平均 FPS，
        // 否则一次长任务会把整段平均拉垮、数字失去意义。
        const stalls = gaps.filter((g) => g > 250).length;
        const steady = gaps.filter((g) => g <= 250);
        const long = gaps.filter((g) => g > 50).length;
        const total = steady.reduce((a, b) => a + b, 0);
        resolve({ frames: gaps.length, avgFps: total > 0 ? Math.round((steady.length * 1000) / total) : 0, longFrames: long, stalls, worstGapMs: Math.round(Math.max(...gaps)) });
      }
    }
    requestAnimationFrame(tick);
  }));
  const wallMs = Date.now() - t0;
  await ctx.close();
  return { label, wallMs, ...nav, ...vitals, fps };
}

const preview = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'pipe' });
let results = null;
try {
  await waitReady();
  const browser = await chromium.launch();
  const normal = await measure(browser, 'normal-4G-ish-390px', false);
  const slow = await measure(browser, 'slow-3G-4xCPU-390px', true);
  await browser.close();
  results = { at: new Date().toISOString(), base: BASE, runs: [normal, slow] };
  console.log(JSON.stringify(results, null, 2));
  writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(`\n写到 ${outPath}`);
} finally {
  preview.kill('SIGTERM');
}
if (!results) process.exit(1);
