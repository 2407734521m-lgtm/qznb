/**
 * Dinggao 灵动岛液态融合（motion-dynamic-island）落站层。
 *
 * 挂在 .qz-island-host 内、真实岛面之下（z-index 0，岛面 z 4001），只在
 * 展开/收起转场期间出现 DG_FUSION_MS，随后卸载。平时不渲染、不跑动画、
 * 不占 WebGL 上下文。
 *
 * 结构：药丸剪影（与真药丸同宽同高，取 host 的 --qz-island-capsule-width /
 * --qz-island-shape-height）+ 一颗液滴；父层挂 SVG gooey 滤镜
 * （feGaussianBlur + alpha 对比 = CSS 版 smooth-min），液滴拉出/收回时
 * 与药丸之间形成液态桥。颜色取岛体深色 #0b0e14（原版 shader 内色），
 * 转场中只在真卡面边缘外露出一圈液态影，落定后卸载、不留痕。
 *
 * 硬约束：不改展开卡几何（248 上限在 qianzhi-metrics.ts 原样）、不碰
 * EQ（5 根在 QianzhiMusicIslandActivity 原样）、不改数据与权限逻辑。
 * reduced-motion / p3 性能档直接不渲染（见 islandFusion.ts）。
 */
import { useEffect, useRef, useState } from 'react';

import type { PresentationKind } from '../../lib/island/types';
import type { IslandPerfTier } from '../../lib/island/perf-tier';
import { DG_FUSION_MS, fusionEnabled, fusionPhase, type DgFusionPhase } from './islandFusion';

export default function DgIslandFusion({ presentation, reducedMotion, perfTier }: {
  presentation: PresentationKind;
  reducedMotion: boolean;
  perfTier: IslandPerfTier;
}) {
  const prevRef = useRef<PresentationKind>(presentation);
  const timerRef = useRef(0);
  const [phase, setPhase] = useState<DgFusionPhase | null>(null);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = presentation;
    if (!fusionEnabled(reducedMotion, perfTier)) return;
    const next = fusionPhase(prev, presentation);
    if (!next) return;
    window.clearTimeout(timerRef.current);
    setPhase(next);
    timerRef.current = window.setTimeout(() => setPhase(null), DG_FUSION_MS + 80);
    return () => window.clearTimeout(timerRef.current);
  }, [presentation, reducedMotion, perfTier]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  if (!phase || !fusionEnabled(reducedMotion, perfTier)) return null;

  return (
    <div className="dg-island-fusion" data-phase={phase} aria-hidden="true">
      {/* gooey 滤镜定义：与 CSS 里的 filter: url(#dg-gooey) 配对。 */}
      <svg className="dg-island-fusion-defs" aria-hidden="true" width="0" height="0" focusable="false">
        <defs>
          <filter id="dg-gooey">
            <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="blur" />
            <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" result="goo" />
          </filter>
        </defs>
      </svg>
      <div className="dg-island-fusion-blobs">
        <div className="dg-island-fusion-pill" />
        <div className="dg-island-fusion-droplet" />
      </div>
    </div>
  );
}
