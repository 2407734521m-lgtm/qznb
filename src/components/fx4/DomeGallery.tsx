import './fx4-dome.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import BlurImg from '../fx/BlurImg';
import {
  DOME_CLICK_MAX_MOVE_PX,
  domeAutoSpeedDegPerSec,
  domeClampPitch,
  domeDragDelta,
  domeFacing,
  domeInertiaStep,
  domeIsClick,
  domeNudgeVelocity,
  domePositions,
  domeRadiusPx,
  domeRenderCount,
  domeSphereTransform,
  domeTileShade,
  domeTileTransform,
  stageFrameDtMs,
} from './fx4StageHelpers';
import { useFx4InView } from './useFx4InView';

export interface DomeAlbumItem {
  id: number;
  title: string;
  category: string;
  coverUrl?: string | null;
  count: number;
}

/**
 * DomeGallery 穹顶画廊（fx4 批次5 · 240）：相册页穹顶曲面区。
 * 相册封面贴在球面穹顶上（CSS 3D：逐环经纬排布、preserve-3d），
 * 可拖动旋转、松手惯性衰减滑行、无人操作时自动缓慢旋转；
 * 点正面照片进对应相册（复用页面既有导航），侧对/背对的照片不抢命中。
 * 与 252 手风琴（同屏展开条）、184 照片墙（可拖卡片堆）的区别：
 * 本效果是整球旋转取景，适合扫全部相册封面；三者并存互不替代。
 * 渲染封顶 24 张；旋转与定影逐帧直写 DOM（transform/opacity/filter），
 * 离屏/切后台暂停自动旋转（useFx4InView），悬停与键盘聚焦时暂停自动转。
 * 数据复用页面已有 rows + signedCovers，零新增请求；
 * 减弱动效只放慢转速、收小俯仰与定影落差，不静止。
 */
export default function DomeGallery({ items, onOpen }: {
  items: DomeAlbumItem[];
  onOpen: (id: number) => void;
}) {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLElement>();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sphereRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [stageWidth, setStageWidth] = useState(360);
  const [dragging, setDragging] = useState(false);
  const rotationRef = useRef({ yaw: -14, pitch: 0 });
  const velocityRef = useRef({ yaw: 0, pitch: 0 });
  const dragRef = useRef<{ pointerId: number; lastX: number; lastY: number; lastT: number; moved: number } | null>(null);
  const dragMovedRef = useRef(0);
  const holdRef = useRef(false);

  const capped = useMemo(() => items.slice(0, domeRenderCount(items.length)), [items]);
  const positions = useMemo(() => domePositions(capped.length), [capped.length]);
  const radius = domeRadiusPx(stageWidth, reduce);
  const baseTransforms = useMemo(
    () => positions.map(pos => domeTileTransform(pos, radius)),
    [positions, radius],
  );
  const baseTransformsRef = useRef<string[]>([]);
  baseTransformsRef.current = baseTransforms;

  // 舞台宽度测量：半径随宽度伸缩，ResizeObserver 只在尺寸变化时更新。
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const measure = () => setStageWidth(stage.clientWidth || 360);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // 逐帧：惯性衰减 + 自动旋转 + 定影。仅在屏内运行，离屏整环暂停。
  useEffect(() => {
    if (!inView || positions.length === 0) return undefined;
    let raf = 0;
    let last = performance.now();
    const apply = () => {
      const { yaw, pitch } = rotationRef.current;
      if (sphereRef.current) {
        sphereRef.current.style.transform = domeSphereTransform(yaw, pitch);
      }
      positions.forEach((pos, index) => {
        const el = tileRefs.current[index];
        if (!el) return;
        const shade = domeTileShade(domeFacing(pos.thetaDeg, pos.phiDeg, yaw, pitch), reduce);
        el.style.transform = `${baseTransformsRef.current[index] ?? ''} scale(${shade.scale})`;
        el.style.opacity = String(shade.opacity);
        el.style.filter = `brightness(${shade.brightness})`;
        el.style.pointerEvents = shade.clickable ? 'auto' : 'none';
        // 背对/侧对的照片退出键盘焦点序与读屏树，转到正面自动恢复；
        // 全部相册仍可经下方手风琴与文件夹网格到达，穹顶不做唯一入口。
        el.tabIndex = shade.clickable ? 0 : -1;
        if (shade.clickable) el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', 'true');
      });
    };
    const tick = (now: number) => {
      const dt = stageFrameDtMs(last, now);
      last = now;
      if (!dragRef.current) {
        const auto = holdRef.current ? 0 : domeAutoSpeedDegPerSec(reduce);
        const yawStep = domeInertiaStep(velocityRef.current.yaw, dt, reduce);
        const pitchStep = domeInertiaStep(velocityRef.current.pitch, dt, reduce);
        velocityRef.current.yaw = yawStep.velocityDegPerSec;
        velocityRef.current.pitch = pitchStep.velocityDegPerSec;
        rotationRef.current.yaw += yawStep.deltaDeg + (auto * dt) / 1000;
        const nextPitch = domeClampPitch(rotationRef.current.pitch + pitchStep.deltaDeg, reduce);
        if (nextPitch !== rotationRef.current.pitch + pitchStep.deltaDeg) velocityRef.current.pitch = 0;
        rotationRef.current.pitch = nextPitch;
      }
      apply();
      raf = window.requestAnimationFrame(tick);
    };
    apply();
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [inView, positions, reduce]);

  if (capped.length === 0) return null;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== undefined && e.button !== 0) return;
    dragRef.current = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY, lastT: performance.now(), moved: 0 };
    velocityRef.current = { yaw: 0, pitch: 0 };
    setDragging(true);
    // 不做 pointer capture：捕获会把 click 改投到舞台、照片按钮收不到点击；
    // 与 254 纵深轮播同口径，靠舞台上的 move/up 跟踪，滑出舞台即松手滑行。
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const now = performance.now();
    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    const dtSec = Math.max(1, now - drag.lastT) / 1000;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    const delta = domeDragDelta(dx, dy, stageWidth);
    rotationRef.current.yaw += delta.yawDeg;
    rotationRef.current.pitch = domeClampPitch(rotationRef.current.pitch + delta.pitchDeg, reduce);
    // 速度平滑：瞬时速度与历史速度混合，松手惯性更稳。
    const instYaw = delta.yawDeg / dtSec - domeAutoSpeedDegPerSec(reduce);
    const instPitch = delta.pitchDeg / dtSec;
    velocityRef.current.yaw = velocityRef.current.yaw * 0.55 + instYaw * 0.45;
    velocityRef.current.pitch = velocityRef.current.pitch * 0.55 + instPitch * 0.45;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.lastT = now;
  };
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  };
  const handleTileClick = (id: number) => {
    // 拖动旋转后松手触发的 click 不进相册；moved 在下一次按下时清零。
    if (!domeIsClick(dragMovedRef.current)) return;
    onOpen(id);
  };
  const nudge = (direction: number) => {
    velocityRef.current.yaw += domeNudgeVelocity(direction, reduce);
  };

  return (
    <section ref={ref} className="fx4-dome" aria-label="穹顶画廊">
      <div className="fx4-dome-head">
        <h3>穹顶画廊</h3>
        <span>拖动旋转 · 点照片进入相册</span>
      </div>
      <div
        ref={stageRef}
        className="fx4-dome-stage"
        data-dragging={dragging ? 'true' : 'false'}
        onPointerDown={e => { dragMovedRef.current = 0; onPointerDown(e); }}
        onPointerMove={e => { onPointerMove(e); dragMovedRef.current = dragRef.current?.moved ?? dragMovedRef.current; }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={endDrag}
        onMouseEnter={() => { holdRef.current = true; }}
        onMouseLeave={() => { holdRef.current = false; }}
        onFocus={() => { holdRef.current = true; }}
        onBlur={() => { holdRef.current = false; }}
      >
        <div className="fx4-dome-scene">
          <span className="fx4-dome-ring fx4-dome-ring--outer" aria-hidden="true" />
          <span className="fx4-dome-ring fx4-dome-ring--mid" aria-hidden="true" />
          <span className="fx4-dome-ring fx4-dome-ring--tilt" aria-hidden="true" />
          <div
            ref={sphereRef}
            className="fx4-dome-sphere"
            style={{ transform: domeSphereTransform(rotationRef.current.yaw, rotationRef.current.pitch) }}
          >
            {capped.map((item, index) => {
              const pos = positions[index];
              const initialShade = domeTileShade(
                domeFacing(pos.thetaDeg, pos.phiDeg, rotationRef.current.yaw, rotationRef.current.pitch),
                reduce,
              );
              const tileStyle = {
                transform: `${baseTransforms[index]} scale(${initialShade.scale})`,
                opacity: initialShade.opacity,
                filter: `brightness(${initialShade.brightness})`,
                pointerEvents: initialShade.clickable ? 'auto' : 'none',
              } as CSSProperties;
              return (
                <button
                  key={item.id}
                  ref={el => { tileRefs.current[index] = el; }}
                  type="button"
                  className="fx4-dome-tile"
                  style={tileStyle}
                  tabIndex={initialShade.clickable ? 0 : -1}
                  aria-hidden={initialShade.clickable ? undefined : true}
                  aria-label={`打开相册${item.title}`}
                  onClick={() => handleTileClick(item.id)}
                >
                  {item.coverUrl ? (
                    <BlurImg src={item.coverUrl} alt="" />
                  ) : (
                    <span className="fx4-dome-fallback">{(item.title || '?').slice(0, 1)}</span>
                  )}
                  <span className="fx4-dome-cap">{item.title} · {item.count} 张</span>
                </button>
              );
            })}
          </div>
        </div>
        <span className="fx4-dome-floor" aria-hidden="true" />
        <span className="fx4-dome-sheen" aria-hidden="true" />
        <div className="fx4-dome-controls">
          <span className="fx4-dome-count">
            {items.length > capped.length ? `展示 ${capped.length} / ${items.length} 个相册` : `${capped.length} 个相册`}
          </span>
          <span className="fx4-dome-nav">
            <button type="button" aria-label="向左旋转穹顶" onClick={() => nudge(-1)}>‹</button>
            <button type="button" aria-label="向右旋转穹顶" onClick={() => nudge(1)}>›</button>
          </span>
        </div>
      </div>
    </section>
  );
}

// 拖动分界常量供页面侧理解点击语义（与 helpers 同源，此处仅转发说明）。
export { DOME_CLICK_MAX_MOVE_PX };
