import './fx2.css';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ensureFxScrollPause } from './scrollPause';
import { GOOEY_SWITCH_MS } from './GooeyNav';

/**
 * 图标云球（IconCloud）：思路借鉴 Magic UI IconCloud（MIT），自研实现。
 * Discover 页新增入口面（原入口全部保留）：12 个内部路由入口。
 * 桌面细指针：canvas 球面（Fibonacci 球点 + 字形圆标 + 标签，深度缩放/透明），
 * rAF 上限 30fps、DPR 上限 1.5、IO 门控、fx-scrolling/切后台暂停；
 * 点按命中最近投影点跳转，横拖旋转（touch-action: pan-y，纵滑放行滚动）。
 * 触屏：不跑 canvas，真实 Link 芯片阵列 + 交错轻浮动（滚动时暂停）+ 点按反馈。
 * P3/P6 共存门控：监听 fx2-gooey-switch，切换窗口内跳过旋转帧，
 * 保证 390×844 视口内中成本同时活跃 ≤1。reduced-motion：桌面慢速自转、
 * 拖拽旋转保留（用户驱动动态），触屏浮动减弱。
 */

export type CloudItem = { to: string; label: string; glyph: string };

/** 12 个内部路由入口（已逐一核对 src/App.tsx 路由表真实存在）。 */
export const CLOUD_ITEMS: readonly CloudItem[] = [
  { to: '/love-wall', label: '表白墙', glyph: '表' },
  { to: '/capsule', label: '时光胶囊', glyph: '胶' },
  { to: '/events', label: '活动', glyph: '活' },
  { to: '/songs', label: '歌声墙', glyph: '歌' },
  { to: '/music', label: '音乐空间', glyph: '乐' },
  { to: '/questions', label: '匿名提问', glyph: '问' },
  { to: '/calendar', label: '日历', glyph: '历' },
  { to: '/daily', label: '日常', glyph: '常' },
  { to: '/greetings', label: '问候', glyph: '候' },
  { to: '/wishes', label: '心愿', glyph: '愿' },
  { to: '/particle-flower', label: '指尖生花', glyph: '花' },
  { to: '/air-ink', label: '空中书写', glyph: '书' },
];

export type SpherePoint = { x: number; y: number; z: number };

/** Fibonacci 球面均匀分布 n 个单位球点（n<=0 回空数组，n=1 回北极点）。 */
export function spherePoints(n: number): SpherePoint[] {
  if (!Number.isFinite(n) || n <= 0) return [];
  const count = Math.floor(n);
  if (count === 1) return [{ x: 0, y: 1, z: 0 }];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const points: SpherePoint[] = [];
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (i / (count - 1)) * 2;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    points.push({ x: Math.cos(theta) * ring, y, z: Math.sin(theta) * ring });
  }
  return points;
}

export type ProjectedPoint = { x: number; y: number; z: number; scale: number };

/**
 * 球点绕 Y 轴（rotY）再绕 X 轴（rotX）旋转后正交投影到 (cx, cy) 附近；
 * scale 为透视深度系数（z 越靠前越大），供字形尺寸/透明度与命中半径使用。
 */
export function projectPoint(
  p: SpherePoint,
  rotY: number,
  rotX: number,
  radius: number,
  cx: number,
  cy: number,
): ProjectedPoint {
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const x1 = p.x * cosY + p.z * sinY;
  const z1 = -p.x * sinY + p.z * cosY;
  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);
  const y2 = p.y * cosX - z1 * sinX;
  const z2 = p.y * sinX + z1 * cosX;
  const focal = 3;
  const scale = focal / (focal - z2);
  return { x: cx + x1 * radius, y: cy + y2 * radius, z: z2, scale };
}

export type CloudGateState = {
  visible: boolean;
  scrolling: boolean;
  now: number;
  switchUntil: number;
  documentVisible: boolean;
};

/** 旋转帧门控：可见、未滚动、文档可见、且不在 GooeyNav 切换窗口内才跑。 */
export function cloudShouldAnimate(state: CloudGateState): boolean {
  return state.visible && !state.scrolling && state.documentVisible && state.now > state.switchUntil;
}

/** 点按命中：半径内取离 (x, y) 最近的投影点下标，无命中回 -1。 */
export function pickCloudIndex(
  points: readonly { x: number; y: number }[],
  x: number,
  y: number,
  radius: number,
): number {
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    const dx = points[i].x - x;
    const dy = points[i].y - y;
    const dist = Math.hypot(dx, dy);
    if (dist <= radius && dist < bestDist) {
      best = i;
      bestDist = dist;
    }
  }
  return best;
}

const FRAME_MS = 1000 / 30;
const MAX_DPR = 1.5;
const AUTO_ROTATE = 0.0035;
const AUTO_ROTATE_REDUCED = 0.0006;
const MAX_ROT_X = 0.6;

export default function IconCloud({ items = CLOUD_ITEMS }: { items?: readonly CloudItem[] }) {
  const navigate = useNavigate();
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [coarsePointer, setCoarsePointer] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  // 指针类型与 reduced-motion：决定 canvas / 芯片阵列与自转速度。
  useEffect(() => {
    const coarseQuery = window.matchMedia('(pointer: coarse)');
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setCoarsePointer(coarseQuery.matches);
      setReducedMotion(reducedQuery.matches);
    };
    sync();
    coarseQuery.addEventListener('change', sync);
    reducedQuery.addEventListener('change', sync);
    return () => {
      coarseQuery.removeEventListener('change', sync);
      reducedQuery.removeEventListener('change', sync);
    };
  }, []);

  // 桌面 canvas 球面：细指针才启动；触屏走下方 Link 芯片阵列，不跑 canvas。
  useEffect(() => {
    if (coarsePointer) return;
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    if (!section || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ensureFxScrollPause();

    const points = spherePoints(items.length);
    let rotY = 0.4;
    let rotX = 0.18;
    let velY = 0;
    let visible = false;
    let documentVisible = document.visibilityState === 'visible';
    let switchUntil = 0;
    let dragging = false;
    let dragCaptured = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragLastX = 0;
    let dragLastY = 0;
    let dragMoved = 0;
    let lastFrame = 0;
    let raf = 0;
    let projected: ProjectedPoint[] = [];
    let cssWidth = 0;
    let cssHeight = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      cssWidth = Math.max(0, rect.width);
      cssHeight = Math.max(0, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };

    const draw = () => {
      if (cssWidth <= 0 || cssHeight <= 0) return;
      const cx = cssWidth / 2;
      const cy = cssHeight / 2;
      const radius = Math.min(cssWidth, cssHeight) * 0.36;
      projected = points.map(p => projectPoint(p, rotY, rotX, radius, cx, cy));
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      const order = projected
        .map((point, index) => ({ point, index }))
        .sort((a, b) => a.point.z - b.point.z);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const { point, index } of order) {
        const item = items[index];
        const depth = (point.z + 1) / 2;
        const alpha = 0.35 + depth * 0.65;
        const badgeR = 17 * point.scale;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(point.x, point.y, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = '#eef3f8';
        ctx.fill();
        ctx.strokeStyle = '#cfdde6';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#315564';
        ctx.font = `700 ${Math.round(15 * point.scale)}px system-ui, sans-serif`;
        ctx.fillText(item.glyph, point.x, point.y + 0.5);
        ctx.fillStyle = '#58717c';
        ctx.font = `${Math.round(11 * point.scale)}px system-ui, sans-serif`;
        ctx.fillText(item.label, point.x, point.y + badgeR + 11 * point.scale);
      }
      ctx.globalAlpha = 1;
    };

    const frame = (now: number) => {
      raf = window.requestAnimationFrame(frame);
      if (now - lastFrame < FRAME_MS) return;
      lastFrame = now;
      const animate = cloudShouldAnimate({
        visible,
        scrolling: document.documentElement.classList.contains('fx-scrolling'),
        now,
        switchUntil,
        documentVisible,
      });
      if (animate && !dragging) {
        rotY += reducedMotion ? AUTO_ROTATE_REDUCED : AUTO_ROTATE;
        if (Math.abs(velY) > 0.0001) {
          rotY += velY;
          velY *= 0.94;
        }
      }
      if (animate || dragging) draw();
    };

    const onPointerDown = (event: PointerEvent) => {
      dragging = true;
      dragCaptured = false;
      dragMoved = 0;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      dragLastX = event.clientX;
      dragLastY = event.clientY;
      velY = 0;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      const totalDx = event.clientX - dragStartX;
      const totalDy = event.clientY - dragStartY;
      dragMoved = Math.max(dragMoved, Math.hypot(totalDx, totalDy));
      if (!dragCaptured) {
        // 横向占优才捕获旋转；纵向占优放行页面滚动（touch-action: pan-y 兜底）。
        if (Math.abs(totalDx) > 8 && Math.abs(totalDx) > Math.abs(totalDy)) {
          dragCaptured = true;
          canvas.setPointerCapture(event.pointerId);
        } else {
          return;
        }
      }
      const dx = event.clientX - dragLastX;
      const dy = event.clientY - dragLastY;
      dragLastX = event.clientX;
      dragLastY = event.clientY;
      rotY += dx * 0.006;
      rotX = Math.max(-MAX_ROT_X, Math.min(MAX_ROT_X, rotX + dy * 0.004));
      velY = dx * 0.006;
      draw();
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!dragging) return;
      const wasTap = dragMoved < 6;
      dragging = false;
      dragCaptured = false;
      if (wasTap) {
        const rect = canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const hit = pickCloudIndex(projected, x, y, 30);
        if (hit >= 0 && items[hit]) navigate(items[hit].to);
      }
    };
    const onPointerCancel = () => {
      dragging = false;
      dragCaptured = false;
    };
    const onGooeySwitch = () => {
      switchUntil = performance.now() + GOOEY_SWITCH_MS;
    };
    const onVisibility = () => {
      documentVisible = document.visibilityState === 'visible';
    };

    const observer = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(entries => {
          visible = entries.some(entry => entry.isIntersecting);
        }, { threshold: 0.05 })
      : null;
    observer?.observe(section);
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(canvas);
    resize();
    raf = window.requestAnimationFrame(frame);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('fx2-gooey-switch', onGooeySwitch);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('fx2-gooey-switch', onGooeySwitch);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [coarsePointer, reducedMotion, items, navigate]);

  return (
    <section ref={sectionRef} className="fx2b3-cloud" aria-label="功能云">
      <span className="fx2b3-cloud-label">功能云</span>
      {coarsePointer ? (
        <div className="fx2b3-cloud-chips">
          {items.map((item, index) => (
            <Link
              key={item.to}
              className="fx2b3-cloud-chip"
              to={item.to}
              style={{ animationDelay: `${(index % 6) * 0.35}s` }}
              aria-label={`打开${item.label}`}
            >
              <span className="fx2b3-cloud-chip-glyph" aria-hidden="true">{item.glyph}</span>
              {item.label}
            </Link>
          ))}
        </div>
      ) : (
        <canvas ref={canvasRef} className="fx2b3-cloud-canvas" aria-label="功能云球面，可拖拽旋转，点按图标打开对应功能" />
      )}
    </section>
  );
}
