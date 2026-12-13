/**
 * LiquidGlass 第一批 · 纯函数 helpers（可单测，无 DOM 依赖）。
 * 数值来源：liquidglass-batch1-spec.md（原库 search-motion / input-motion /
 * toast-motion / engine 的字面值），与组件同目录 colocated 测试见 helpers.test.ts。
 */

/** 真折射试点口子：本批不接线。置 true 也不开 WebGL，只在组件上写属性。 */
export const REFRACTION_PILOT_ENABLED = false;

/** 搜索折叠比较：NFKD + 去重音符 + ı→i + 小写（"sik" 能找到 "Şikâyet"）。 */
export function normalizeSearchQuery(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase();
}

/** 搜索评分：空查询=1；label 开头=5；单词开头=4；包含=3；keyword 包含=2；否则 0。 */
export function rankSearchItem(
  item: { label: string; keywords?: string[] },
  query: string,
): number {
  const q = normalizeSearchQuery(query.trim());
  if (q === '') return 1;
  const label = normalizeSearchQuery(item.label);
  if (label.startsWith(q)) return 5;
  if (label.split(/[\s\-_/]+/).some(word => word.startsWith(q))) return 4;
  if (label.includes(q)) return 3;
  if ((item.keywords ?? []).some(k => normalizeSearchQuery(k).includes(q))) return 2;
  return 0;
}

/** 本地 + 远程结果合并去重（layer:value），按分降序，截断至 limit。 */
export function rankAndLimitSearch<T extends { value: string; label: string; keywords?: string[] }>(
  items: readonly T[],
  query: string,
  limit: number,
): T[] {
  const capped = Math.max(1, limit);
  const seen = new Set<string>();
  return items
    .map(item => ({ item, score: rankSearchItem(item, query) }))
    .filter(({ item, score }) => {
      if (score <= 0) return false;
      if (seen.has(item.value)) return false;
      seen.add(item.value);
      return true;
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, capped)
    .map(({ item }) => item);
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 弹簧 → CSS linear() 曲线（toast/dialog 入场共用）。
 * 二阶欠阻尼弹簧解析解：omega/zeta；采样 24 步；
 * 时长 time = ln(500)/(zeta·omega)，钳制 0.15–3s（原库 toast-motion 口径）。
 */
export function springLinearEasing(
  opts: { mass?: number; stiffness: number; damping: number },
  steps = 24,
): { easing: string; durationMs: number } {
  const mass = opts.mass ?? 1;
  const omega = Math.sqrt(opts.stiffness / mass);
  const zeta = opts.damping / (2 * Math.sqrt(opts.stiffness * mass));
  const duration = clampNumber(Math.log(500) / (zeta * omega), 0.15, 3);
  const points: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = (i / steps) * duration;
    let x: number;
    if (zeta >= 1) {
      x = 1 - Math.exp(-omega * t) * (1 + omega * t);
    } else {
      const wd = omega * Math.sqrt(1 - zeta * zeta);
      const exp = Math.exp(-zeta * omega * t);
      x = 1 - exp * (Math.cos(wd * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * t));
    }
    points.push(`${(i / steps).toFixed(4)} ${x.toFixed(4)}`);
  }
  return { easing: `linear(${points.join(', ')})`, durationMs: Math.round(duration * 1000) };
}

/** toast 入场弹簧（toast-motion ARRIVE）：mass 1 / stiffness 256 / damping 19.2。 */
export const TOAST_ARRIVE_SPRING = { mass: 1, stiffness: 256, damping: 19.2 } as const;
/** dialog 入场弹簧（omega 16 / zeta 0.6，0.6s 采样，过冲至 1.094 后回落）。 */
export const DIALOG_ENTER_SPRING = { mass: 1, stiffness: 256, damping: 19.2 } as const;

/** 错误 pill 替换防抖：新 error 距上一次 born >150ms 才替换，否则忽略。 */
export function shouldReplaceErrorPill(nowMs: number, bornMs: number): boolean {
  return nowMs - bornMs > 150;
}

/** invalid 事件触发的替换阈值：距 born >100ms 才用 error/validationMessage 替换。 */
export function shouldReplaceErrorOnInvalid(nowMs: number, bornMs: number): boolean {
  return nowMs - bornMs > 100;
}

/** 60ms 内重复抖动忽略（INPUT_SHAKE 口径）。 */
export function shouldShake(nowMs: number, lastShakeMs: number): boolean {
  return nowMs - lastShakeMs >= 60;
}

export type FlickDirection = 'on' | 'off' | 'position';
/**
 * Switch 甩动判定（FLICK：末 80ms 内平均速度 ≥0.11 px/ms 则顺甩动方向，
 * 否则按 dragPos > 0.5）。positions 为 [时间 ms, 归一化位置] 采样。
 */
export function flickDirection(
  samples: readonly (readonly [number, number])[],
  dragPos: number,
): FlickDirection {
  if (samples.length < 2) return dragPos > 0.5 ? 'on' : 'off';
  const [endT, endP] = samples[samples.length - 1];
  const windowStart = endT - 80;
  let winStartP = endP;
  let winStartT = endT;
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    if (samples[i][0] >= windowStart) { winStartP = samples[i][1]; winStartT = samples[i][0]; }
    else break;
  }
  const winDt = endT - winStartT;
  if (winDt > 0) {
    // 归一化位置 1 = 全行程 47 设计单位；0.11 px/ms 阈值对应归一化速度 0.11/47 每 ms。
    const normSpeed = Math.abs(endP - winStartP) / winDt;
    if (normSpeed >= 0.11 / 47) return endP > winStartP ? 'on' : 'off';
  }
  return dragPos > 0.5 ? 'on' : 'off';
}

/** GlassTabs：选中值不在选项里回落第 0 段（沿用 dgSegmentIndex 口径）。 */
export function glassTabIndex<T extends string>(
  options: readonly { value: T }[],
  value: T | null,
): number {
  const index = options.findIndex(option => option.value === value);
  return index < 0 ? 0 : index;
}

/** GlassActionButton 字母入场总时长：0.25 + 0.01 × (字符数-1)。 */
export function actionLetterDurationMs(label: string): number {
  const len = Array.from(label).length;
  return Math.round((0.25 + 0.01 * Math.max(0, len - 1)) * 1000);
}
