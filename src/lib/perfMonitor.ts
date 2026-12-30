/* 前端监控：真实用户性能（RUM）+ 报错上报，免费/开源方案。
 *
 * 这是 GitHub 上面的项目：
 * - GoogleChrome/web-vitals（Apache-2.0）：onLCP/onINP/onCLS/onFCP/onTTFB，
 *   按 Chrome 统计口径量首屏与交互指标，本文件只做“照搬调用 + 上报”，
 *   不自己重算 Core Web Vitals。
 * - 帧率与弱网、报错捕获用浏览器标准 API（requestAnimationFrame、
 *   PerformanceObserver、navigator.connection、window.onerror），
 *   无第三方依赖。
 * - 上报目标是本站自己的 Supabase 表 perf_events / client_errors
 *  （迁移 20261231021500），不发给任何第三方监控服务。
 *   Sentry/GlitchTip/Uptime Kuma 等需另搭服务，本批只留了对接位，
 *   见 docs/perf-monitor.md（要钱的方案一律跳过、单列在文档里）。
 *
 * 隐私：只采指标数值与脱敏后的路由/报错文本；URL 查询串、邮箱、
 * QQ 号、token、用户 ID 一律不采（见 scrubUrl / scrubMessage）。
 * 采样：性能指标全量（本站量小）；报错同条去重、每会话最多 20 条。
 */

import { onCLS, onFCP, onINP, onLCP, onTTFB } from 'web-vitals';
import type { Metric } from 'web-vitals';
import { supabase, supabaseAnonKey, supabaseBaseUrl } from './supabase';

/* web-vitals 库自带的阈值（与 Chrome / PageSpeed 一致），照搬，不自造。 */
export const VITALS_THRESHOLDS = {
  lcp: [2500, 4000],
  inp: [200, 500],
  cls: [0.1, 0.25],
  fcp: [1800, 3000],
  ttfb: [800, 1800],
} as const;

export type VitalName = keyof typeof VITALS_THRESHOLDS;
export type VitalRating = 'good' | 'needs-improvement' | 'poor';

export function rateMetric(name: VitalName, value: number): VitalRating {
  const [good, poor] = VITALS_THRESHOLDS[name];
  if (value <= good) return 'good';
  if (value <= poor) return 'needs-improvement';
  return 'poor';
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LONG_DIGITS_RE = /\b\d{5,}\b/g;

/** 去掉 URL 的查询串与 hash 参数，只留路径；路由里的 id 段折成 :id。 */
export function scrubUrl(raw: string): string {
  try {
    const u = new URL(raw, 'http://localhost');
    // HashRouter：真实路由在 # 后面（如 /#/member?token=…）。
    if (u.hash.startsWith('#/')) return scrubRoute(u.hash.slice(1).split('?')[0]);
    return scrubRoute(u.pathname);
  } catch {
    return scrubRoute(raw.split('?')[0].split('#')[0]);
  }
}

export function scrubRoute(path: string): string {
  return path
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id')
    .replace(/\/\d{5,}(?=\/|$)/g, '/:id')
    .slice(0, 120);
}

/** 报错文本脱敏：去邮箱、长数字（QQ 号/手机号/验证码）、token 形长串，截断。 */
export function scrubMessage(raw: string): string {
  return raw
    .replace(EMAIL_RE, '[email]')
    .replace(LONG_DIGITS_RE, '[num]')
    .replace(/([A-Za-z0-9_-]{32,})/g, '[token]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

export function currentRoute(): string {
  try {
    // HashRouter：真实路由在 location.hash 里；无 hash 时用 pathname。
    const hash = window.location.hash.replace(/^#/, '');
    return scrubRoute(hash.split('?')[0] || window.location.pathname || '/');
  } catch {
    return '/';
  }
}

type NetworkInfo = { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean };

function readNetwork(): NetworkInfo {
  try {
    const c = (navigator as Navigator & { connection?: Record<string, unknown> }).connection;
    if (!c) return {};
    return {
      effectiveType: typeof c.effectiveType === 'string' ? c.effectiveType : undefined,
      downlink: typeof c.downlink === 'number' ? c.downlink : undefined,
      rtt: typeof c.rtt === 'number' ? c.rtt : undefined,
      saveData: c.saveData === true,
    };
  } catch {
    return {};
  }
}

/* ---- 上报（insert-only 表，见迁移；失败静默，不影响页面） ---- */

type PerfRow = {
  kind: string;
  route: string;
  value: number;
  rating: string;
  effective_type: string | null;
  extra: Record<string, unknown>;
};

const perfQueue: PerfRow[] = [];
const errorQueue: Array<Record<string, unknown>> = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;

function queuePerf(row: PerfRow) {
  perfQueue.push(row);
  scheduleFlush();
}

function scheduleFlush() {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushNow();
  }, 5000);
}

async function flushNow() {
  const perf = perfQueue.splice(0, perfQueue.length);
  const errs = errorQueue.splice(0, errorQueue.length);
  if (!supabaseBaseUrl || !supabaseAnonKey) return;
  try {
    if (perf.length) await (supabase as never as { from: (t: string) => { insert: (r: unknown) => Promise<unknown> } }).from('perf_events').insert(perf);
  } catch { /* 监控失败不打扰用户 */ }
  try {
    if (errs.length) await (supabase as never as { from: (t: string) => { insert: (r: unknown) => Promise<unknown> } }).from('client_errors').insert(errs);
  } catch { /* 同上 */ }
}

/* ---- 帧率：rAF 采样，统计长帧（>50ms）与平均 FPS ---- */

export type FpsSummary = { frames: number; longFrames: number; avgFps: number; worstGapMs: number };

export function summarizeFrames(gapsMs: number[]): FpsSummary {
  const frames = gapsMs.length;
  if (!frames) return { frames: 0, longFrames: 0, avgFps: 0, worstGapMs: 0 };
  const longFrames = gapsMs.filter((g) => g > 50).length;
  const worstGapMs = Math.max(...gapsMs);
  const total = gapsMs.reduce((a, b) => a + b, 0);
  return { frames, longFrames, avgFps: total > 0 ? Math.round((frames * 1000) / total) : 0, worstGapMs: Math.round(worstGapMs) };
}

const frameGaps: number[] = [];
let lastFrameAt = 0;
let rafId = 0;

function fpsTick(now: number) {
  if (lastFrameAt) {
    const gap = now - lastFrameAt;
    if (gap > 0 && gap < 5000) frameGaps.push(gap);
    if (frameGaps.length > 3600) frameGaps.splice(0, frameGaps.length - 3600);
  }
  lastFrameAt = now;
  rafId = requestAnimationFrame(fpsTick);
}

/* ---- 报错上报 ---- */

const seenErrors = new Map<string, number>();
const MAX_ERRORS_PER_SESSION = 20;

export function reportClientError(message: string, source?: string, line?: number, col?: number, stack?: string) {
  if (seenErrors.size >= MAX_ERRORS_PER_SESSION) return;
  const clean = scrubMessage(message || '未知错误');
  const key = `${clean}|${scrubUrl(source || '')}`;
  const n = (seenErrors.get(key) ?? 0) + 1;
  if (n > 3) return; // 同一条报错每会话最多报 3 次
  seenErrors.set(key, n);
  errorQueue.push({
    message: clean,
    source: source ? scrubUrl(source) : null,
    line: typeof line === 'number' ? line : null,
    col: typeof col === 'number' ? col : null,
    stack: stack ? scrubMessage(stack) : null,
    route: currentRoute(),
    occurrences: n,
  });
  scheduleFlush();
}

/* ---- 启动（幂等，main.tsx 里调一次） ---- */

export function initPerfMonitor() {
  if (started) return;
  started = true;
  try {
    if (typeof window === 'undefined') return;
    if (!supabaseBaseUrl || !supabaseAnonKey) return;

    const net = readNetwork();
    const onMetric = (m: Metric) => {
      const name = m.name.toLowerCase() as VitalName;
      if (!(name in VITALS_THRESHOLDS)) return;
      queuePerf({
        kind: name,
        route: currentRoute(),
        value: Math.round(m.value * 100) / 100,
        rating: m.rating ?? rateMetric(name, m.value),
        effective_type: net.effectiveType ?? null,
        extra: { navigationType: (m as { navigationType?: string }).navigationType ?? null, saveData: net.saveData ?? false },
      });
    };
    onLCP(onMetric);
    onINP(onMetric);
    onCLS(onMetric);
    onFCP(onMetric);
    onTTFB(onMetric);

    // 帧率：只在页面可见时采样；切走/关闭时上报一次汇总。
    const startFps = () => {
      if (!rafId) {
        lastFrameAt = 0;
        rafId = requestAnimationFrame(fpsTick);
      }
    };
    const stopFpsAndReport = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      const s = summarizeFrames(frameGaps.splice(0, frameGaps.length));
      if (s.frames >= 30) {
        queuePerf({
          kind: 'fps',
          route: currentRoute(),
          value: s.avgFps,
          rating: s.avgFps >= 55 ? 'good' : s.avgFps >= 30 ? 'needs-improvement' : 'poor',
          effective_type: net.effectiveType ?? null,
          extra: { frames: s.frames, longFrames: s.longFrames, worstGapMs: s.worstGapMs },
        });
      }
      void flushNow();
    };
    if (!document.hidden) startFps();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopFpsAndReport();
      else startFps();
    });
    window.addEventListener('pagehide', () => stopFpsAndReport());

    // 全局报错：JS 异常 + 未处理 Promise 拒绝 + 资源加载失败。
    window.addEventListener('error', (e) => {
      if (e.target && e.target !== window) {
        const el = e.target as HTMLElement;
        reportClientError(`资源加载失败: ${el.tagName || 'unknown'}`, (el as HTMLImageElement).src || (el as HTMLLinkElement).href);
        return;
      }
      reportClientError(e.message || '未知错误', e.filename, e.lineno, e.colno, e.error?.stack);
    });
    window.addEventListener('unhandledrejection', (e) => {
      const reason = e.reason;
      const msg = reason instanceof Error ? `${reason.message}\n${reason.stack ?? ''}` : String(reason);
      reportClientError(`未处理 Promise 拒绝: ${msg}`);
    });
  } catch { /* 监控初始化失败不影响页面 */ }
}
