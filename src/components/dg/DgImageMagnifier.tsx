import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import './dg.css';

/**
 * 液态玻璃轨道放大镜（Dinggao motion-liquid-magnifier 的轻量落站版）。
 * 原版是全屏 WebGL2 演示：可抓取拖动的实体光学镜片（球面折射 + 边缘高光）。
 * 这里只取效果本身，用纯 DOM 实现：圆形镜片层以同一张图做 zoom 倍背景，
 * 跟随指针移动；镜片边缘用内阴影 + 高光模拟球面折射与焦散。
 * 只动 transform/opacity（背景定位除外，那是放大镜本体）；不改查看器任何逻辑，
 * 不接管点击关闭（点图片本来就不关，拖动后松手也不会误关）。
 * 桌面：指针悬停即跟随；触屏：按住拖动才跟随，松手隐藏。
 */

export interface DgLensGeometry {
  /** 镜片中心（视口坐标） */
  x: number;
  y: number;
  /** 背景图左上角偏移（相对镜片） */
  bgX: number;
  bgY: number;
  /** 背景图放大后尺寸 */
  bgW: number;
  bgH: number;
  /** 镜片半径（实测值，CSS 在窄屏会缩小） */
  radius: number;
  visible: boolean;
}

/** 纯函数：由指针在图内的位置算镜片几何，便于单测。 */
export function computeLensGeometry(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  lensSize: number,
  zoom: number,
): DgLensGeometry {
  const radius = lensSize / 2;
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  const inside = px >= 0 && py >= 0 && px <= rect.width && py <= rect.height;
  const cx = Math.max(radius, Math.min(rect.width - radius, px));
  const cy = Math.max(radius, Math.min(rect.height - radius, py));
  return {
    x: rect.left + cx,
    y: rect.top + cy,
    bgX: -(cx * zoom - radius),
    bgY: -(cy * zoom - radius),
    bgW: rect.width * zoom,
    bgH: rect.height * zoom,
    radius,
    visible: inside,
  };
}

export interface DgImageMagnifierProps {
  /** 被放大的 <img> 元素引用（调用方把 ref 传给图片） */
  imgRef: RefObject<HTMLImageElement | null>;
  src: string;
  zoom?: number;
}

export default function DgImageMagnifier({ imgRef, src, zoom = 2 }: DgImageMagnifierProps) {
  const lensRef = useRef<HTMLDivElement | null>(null);
  const [lens, setLens] = useState<DgLensGeometry | null>(null);
  const [hinted, setHinted] = useState(true);
  const draggingRef = useRef(false);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;

    const update = (event: PointerEvent) => {
      const rect = img.getBoundingClientRect();
      const size = lensRef.current?.offsetWidth || 140;
      const next = computeLensGeometry(event.clientX, event.clientY, rect, size, zoom);
      setLens(next.visible ? next : null);
      if (next.visible) setHinted(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      draggingRef.current = true;
      update(event);
    };
    const onPointerMove = (event: PointerEvent) => {
      // 鼠标悬停跟随；触屏/触控笔只在按住拖动时跟随
      if (event.pointerType === 'mouse' || draggingRef.current) update(event);
    };
    const onPointerUp = (event: PointerEvent) => {
      draggingRef.current = false;
      if (event.pointerType !== 'mouse') setLens(null);
    };
    const onPointerLeave = () => {
      draggingRef.current = false;
      setLens(null);
    };

    img.addEventListener('pointerdown', onPointerDown);
    img.addEventListener('pointermove', onPointerMove);
    img.addEventListener('pointerup', onPointerUp);
    img.addEventListener('pointerleave', onPointerLeave);
    return () => {
      img.removeEventListener('pointerdown', onPointerDown);
      img.removeEventListener('pointermove', onPointerMove);
      img.removeEventListener('pointerup', onPointerUp);
      img.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [imgRef, zoom]);

  const lensStyle: CSSProperties = lens
    ? {
        backgroundImage: `url("${src}")`,
        backgroundSize: `${lens.bgW}px ${lens.bgH}px`,
        backgroundPosition: `${lens.bgX}px ${lens.bgY}px`,
        transform: `translate3d(${lens.x}px, ${lens.y}px, 0) translate(-50%, -50%)`,
        opacity: 1,
      }
    : { opacity: 0, transform: 'translate3d(-9999px, -9999px, 0) translate(-50%, -50%)' };

  return (
    <>
      <div
        ref={lensRef}
        className="dg-magnifier-lens"
        style={lensStyle}
        aria-hidden="true"
      />
      <div className={`dg-magnifier-hint${hinted ? '' : ' is-hidden'}`} aria-hidden="true">
        悬停或拖动图片可放大查看
      </div>
    </>
  );
}
