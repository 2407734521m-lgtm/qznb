/**
 * 字体大小（小 / 标准 / 大 / 特大）。
 *
 * 根因（2026-12-12 用户真机反馈「字体都没有效果」）：旧实现只写
 * document.body.style.fontSize，但全站字号几乎全部写死 px（styles 里
 * font-size 声明绝大多数是 px、几乎没有 rem/em），body 字号没人读，
 * 切换四档界面纹丝不动。
 *
 * 现行机制：档位映射为缩放系数，写到 <html> 的 --qz-font-scale 与
 * data-qz-font-size，styles-font-scale.css 用 zoom 把全站内容缩放，
 * 写死 px 的文字也随之可见地变大变小。普通页缩放 .wrap / .topnav；
 * 私聊会话与列表缩放内层路由容器（外壳壁纸不动、百分比宽高由
 * zoom 自动换算、输入区不溢出）；Dock 只放大标签字号。灵动岛不在
 * 缩放作用域内，保持原样。
 * （2026-12-12 用户真机录屏反馈私聊不跟随「字体大小没用」后扩为全站。）
 * 存储沿用设备级 qznb_font_size_v1（不并入云端同步，与旧行为一致），
 * main.tsx 首帧前重读套用，刷新保留。
 *
 * 后台作用域（2026-12-12）：admin.qianzhi.pw 与主站不同 origin，
 * localStorage 不互通，后台用同一键名存自己的档位；main.tsx 在后台
 * 调用 applyFontSize 时传 { writeBodyFontSize: false }，只写
 * --qz-font-scale / data-qz-font-size 与存储，不写 body 基础字号——
 * 避免 body 字号与 zoom 叠加，也保证标准档下后台渲染与改前像素级
 * 一致。后台只缩放 .admin-workspace-content 与登录页（见
 * styles-font-scale.css），壳层与侧栏不缩放。
 */
export const FONT_SIZE_KEY = 'qznb_font_size_v1';
export const FONT_SIZES = [13, 14, 16, 18] as const;
export type FontSize = (typeof FONT_SIZES)[number];

/** 档位 → 内容区缩放系数；标准=1，档间差 ≥10% 保证肉眼可见。 */
export const FONT_SIZE_SCALES: Record<FontSize, number> = {
  13: 0.9,
  14: 1,
  16: 1.13,
  18: 1.26,
};

export function normalizeFontSize(value: unknown): FontSize {
  const n = Number(value);
  return (FONT_SIZES as readonly number[]).includes(n) ? (n as FontSize) : 14;
}

export function readFontSize(): FontSize {
  try {
    return normalizeFontSize(localStorage.getItem(FONT_SIZE_KEY));
  } catch {
    return 14;
  }
}

/** 套用一档：写 CSS 变量 + data 属性 + body 基础字号，并持久化到设备。
 * 选项 writeBodyFontSize=false 时不写 body 字号（后台调用：后台只靠
 * zoom 缩放内容区，body 字号与 zoom 叠加会让标准档也变样）。 */
export function applyFontSize(size: FontSize, options?: { writeBodyFontSize?: boolean }): void {
  const scale = FONT_SIZE_SCALES[size];
  document.documentElement.dataset.qzFontSize = String(size);
  document.documentElement.style.setProperty('--qz-font-scale', String(scale));
  if (options?.writeBodyFontSize !== false && document.body) document.body.style.fontSize = size + 'px';
  try {
    localStorage.setItem(FONT_SIZE_KEY, String(size));
  } catch { /* storage unavailable */ }
}
