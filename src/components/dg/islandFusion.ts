/**
 * Dinggao 灵动岛液态融合（motion-dynamic-island）落地助手：纯函数。
 *
 * 原版是 WebGL2 smin 融球：主药丸 + 卫星圆以 polynomial smooth-min 粘连
 * 分合（液态桥）+ 7 根 EQ。落站取舍：
 * - 不替换岛引擎：岛是 islandcn 引擎 + 活动栈（展开卡、权限、数据逻辑
 *   都在里面），整岛改 canvas 会连 248 上限与 5 根 EQ 一起推翻。
 * - 落的是 smin 融合机制本身：展开/收起转场期间，在真实岛面之下叠一层
 *   SVG gooey（feGaussianBlur + alpha 对比 = CSS 版 smooth-min）双液滴——
 *   药丸剪影 + 一颗从药丸下沿拉出的液滴，转场结束即卸载；平时零成本、
 *   不跑 WebGL、不碰 EQ（5 根原样）、不改展开卡几何（248 上限原样）。
 * - 融合只沿纵向（药丸 ↔ 展开卡），不复刻原版横向卫星：本站岛没有横向
 *   卫星可分合，纵向拉出的液滴即展开卡生长方向。
 */

import type { PresentationKind } from "../../lib/island/types";
import type { IslandPerfTier } from "../../lib/island/perf-tier";

/** 融合层单次播放时长（ms）：对齐引擎 expand 弹簧响应 ~0.5s + 落定。 */
export const DG_FUSION_MS = 560;
/** 液滴直径（px）：原版卫星半径 26.5（≈药丸半高 29.5），等比取 26。 */
export const DG_FUSION_DROPLET_PX = 26;
/** 液滴纵向拉出行程（px）：展开卡生长方向，卡面盖住后液滴自然隐去。 */
export const DG_FUSION_DROPLET_TRAVEL_PX = 52;

export type DgFusionPhase = "expand" | "collapse";

/**
 * 展示态变化 -> 融合相位。只关心进出 expanded 的两次转场，其余切换
 * （compact/minimal/idle 之间）不播融合，避免无活动切换时凭空冒液滴。
 */
export function fusionPhase(prev: PresentationKind, next: PresentationKind): DgFusionPhase | null {
  if (next === "expanded" && prev !== "expanded") return "expand";
  if (prev === "expanded" && next !== "expanded") return "collapse";
  return null;
}

/**
 * 融合总开关：reduced-motion 不播；p3 性能档（已去 backdrop-blur 的
 * 最省档）不播。p1/p2 播。
 */
export function fusionEnabled(reducedMotion: boolean, perfTier: IslandPerfTier): boolean {
  return !reducedMotion && perfTier !== "p3";
}
