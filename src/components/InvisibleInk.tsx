import { Children, cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactElement, ReactNode } from 'react';

// iMessage-style invisible ink: a uniform, fine-grain particle veil covers the whole
// message area. Dragging a finger removes only the veil beneath the gesture; the
// original text is revealed in place. A tap reveals everything temporarily.
const WIPE_RADIUS = 26;
const RECOVER_DELAY = 5000;
const RECOVER_FADE_MS = 900;
const FRAME_INTERVAL_MS = 30;
const MAX_PARTICLES = 2200;
// Use the exact opaque bubble color. A translucent fill makes an inner rectangle
// visible over the text span, especially on saturated blue outgoing bubbles.
const INK_FIELD_ALPHA = 1;

type Particle = {
  x: number;
  y: number;
  radius: number;
  aspect: number;
  rotation: number;
  opacity: number;
  phase: number;
  phaseY: number;
  speed: number;
  driftX: number;
  driftY: number;
  light: boolean;
};

type Point = { x: number; y: number };

type InkPalette = {
  background: string;
  light: string;
  shade: string;
};

function seededRandom(seed: number): number {
  let value = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

// The veil must be opaque even when the chat bubble itself is translucent.
// Otherwise the original message is still visible through an rgba()/alpha background.
export function makeOpaqueCanvasColor(color: string, fallback: string): string {
  const value = color.trim();
  if (!value || value.toLowerCase() === 'transparent') return fallback;

  const rgba = value.match(/^rgba\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)$/i);
  if (rgba) {
    const alpha = Number.parseFloat(rgba[4]);
    if (Number.isFinite(alpha) && alpha <= 0) return fallback;
    return `rgb(${rgba[1].trim()} ${rgba[2].trim()} ${rgba[3].trim()})`;
  }

  // Also support modern CSS color syntax, e.g. rgb(28 54 91 / 62%) or hsl(... / .6).
  const slashAlpha = value.match(/^([a-z][a-z0-9]*)\((.*)\/\s*([^)]+)\)$/i);
  if (slashAlpha) {
    const alpha = Number.parseFloat(slashAlpha[3]);
    if (Number.isFinite(alpha) && alpha <= 0) return fallback;
    return `${slashAlpha[1]}(${slashAlpha[2].trim()})`;
  }

  // CSS 8-digit hex is #RRGGBBAA. Drop its alpha channel for the veil.
  const hexAlpha = value.match(/^#([0-9a-f]{6})([0-9a-f]{2})$/i);
  if (hexAlpha) {
    return Number.parseInt(hexAlpha[2], 16) === 0 ? fallback : `#${hexAlpha[1]}`;
  }

  return value;
}

export default function InvisibleInk({ children }: { children: ReactNode }) {
  // 「已揭示」是二值状态：点按/回车/空格整块揭示后为 true，5 秒自动盖回后为 false。
  // 滑动只擦掉局部遮罩，不改这个状态——局部擦除时文字仍大部盖着，读屏不读、链接不点。
  const [revealed, setRevealed] = useState(false);
  const revealedRef = useRef(false);
  // 点按揭示后紧随其到的 click 属于同一手势：不拦它，剧透里的链接/@会被顺带点开。
  const suppressClickRef = useRef(false);
  // 上一次 pointer 手势是不是一次干净点按（移动 <10px 且 <400ms）。
  // 只有干净点按后的 click 才能激活链接/@；滑动擦除后松手产生的 click 不能点开链接。
  const lastTapRef = useRef(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<HTMLCanvasElement | null>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const paletteRef = useRef<InkPalette>({
    background: 'rgb(233, 233, 235)',
    light: 'rgba(255, 255, 255, 0.82)',
    shade: 'rgba(75, 85, 99, 0.3)',
  });
  // 提示字色随遮罩底色亮度切换：浅色调对方气泡是浅灰底，白字对比约 1.2:1
  // 几乎看不见（审计 R5），浅底改深字。
  const [hintOnLight, setHintOnLight] = useState(true);
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 });
  const rafRef = useRef(0);
  const lastFrameRef = useRef(0);
  const recoveryTimerRef = useRef<number | null>(null);
  const recoveringRef = useRef(false);
  const recoveryStartedRef = useRef(0);
  const reducedMotionRef = useRef(false);
  const inViewRef = useRef(true);
  const pendingScrollRecoverRef = useRef(false);
  const pointerRef = useRef<{
    x: number;
    y: number;
    startX: number;
    startY: number;
    startedAt: number;
    mode: 'pending' | 'wipe' | 'scroll';
  } | null>(null);

  // Keep a loose, jittered grain field rather than filling every pixel with noise.
  // A few omitted cells and a sparse secondary grain make the spacing feel organic
  // without forming the large, clumped blobs that obscure the message.
  const seedParticles = () => {
    const { width, height } = sizeRef.current;
    if (!width || !height) return;

    const area = width * height;
    const spacing = Math.max(6.4, Math.sqrt(area / MAX_PARTICLES));
    const particles: Particle[] = [];
    let index = 0;

    for (let y = spacing * 0.5; y < height; y += spacing) {
      for (let x = spacing * 0.5; x < width; x += spacing) {
        const seed = Math.imul(index + 1, 0x45d9f3b);
        index += 1;

        // Leave occasional gaps so the veil does not read as a rigid dotted grid.
        if (seededRandom(seed ^ 0x3c6ef372) < 0.1) continue;

        const rx = seededRandom(seed ^ 0x68bc21eb);
        const ry = seededRandom(seed ^ 0x02e5be93);
        const size = seededRandom(seed ^ 0x967a889b);
        particles.push({
          x: Math.min(width, x + (rx - 0.5) * spacing * 0.86),
          y: Math.min(height, y + (ry - 0.5) * spacing * 0.86),
          radius: 0.42 + size * 0.52,
          aspect: 0.62 + seededRandom(seed ^ 0x51ed270b) * 0.86,
          rotation: seededRandom(seed ^ 0x165667b1) * Math.PI,
          opacity: 0.2 + seededRandom(seed ^ 0x7f4a7c15) * 0.28,
          phase: seededRandom(seed ^ 0x94d049bb) * Math.PI * 2,
          phaseY: seededRandom(seed ^ 0x27d4eb2f) * Math.PI * 2,
          speed: 0.62 + seededRandom(seed ^ 0x165667b1) * 0.72,
          driftX: 1.05 + seededRandom(seed ^ 0x68bc21eb) * 1.75,
          driftY: 0.72 + seededRandom(seed ^ 0x02e5be93) * 1.35,
          light: seededRandom(seed ^ 0x51ed270b) > 0.32,
        });
      }
    }

    // A small number of finer grains adds texture while keeping the blue field airy.
    const fineCount = Math.min(520, Math.floor((area / (spacing * spacing)) * 0.18));
    for (let i = 0; i < fineCount; i += 1) {
      const seed = Math.imul(i + 1, 0x27d4eb2d) ^ 0x165667b1;
      particles.push({
        x: seededRandom(seed ^ 0x68bc21eb) * width,
        y: seededRandom(seed ^ 0x02e5be93) * height,
        radius: 0.22 + seededRandom(seed ^ 0x967a889b) * 0.32,
        aspect: 0.72 + seededRandom(seed ^ 0x51ed270b) * 0.7,
        rotation: seededRandom(seed ^ 0x165667b1) * Math.PI,
        opacity: 0.08 + seededRandom(seed ^ 0x7f4a7c15) * 0.19,
        phase: seededRandom(seed ^ 0x94d049bb) * Math.PI * 2,
        phaseY: seededRandom(seed ^ 0x27d4eb2f) * Math.PI * 2,
        speed: 0.5 + seededRandom(seed ^ 0x3c6ef372) * 0.74,
        driftX: 0.7 + seededRandom(seed ^ 0x68bc21eb) * 1.25,
        driftY: 0.48 + seededRandom(seed ^ 0x02e5be93) * 1.0,
        light: seededRandom(seed ^ 0x51ed270b) > 0.27,
      });
    }

    particlesRef.current = particles;
  };

  const resolvePalette = () => {
    const root = rootRef.current;
    if (!root) return;
    const bubble = root.closest<HTMLElement>('.im-bubble');
    const isMine = bubble?.classList.contains('mine') ?? false;
    const computedBackground = bubble ? window.getComputedStyle(bubble).backgroundColor : '';
    const fallbackBackground = isMine ? 'rgb(10, 132, 255)' : 'rgb(233, 233, 235)';
    // Keep the bubble's hue, but never its alpha: a translucent canvas would leak
    // the original text through the invisible-ink veil.
    const background = makeOpaqueCanvasColor(computedBackground, fallbackBackground);

    paletteRef.current = {
      background,
      light: isMine ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.88)',
      shade: isMine ? 'rgba(0, 42, 112, 0.42)' : 'rgba(75, 85, 99, 0.32)',
    };
    const rgb = background.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    if (rgb.length >= 3) {
      const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
      setHintOnLight(lum > 0.55);
    }
  };

  const paintField = (now = performance.now()) => {
    const field = fieldRef.current;
    if (!field) return;
    const { width, height, dpr } = sizeRef.current;
    const ctx = field.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = INK_FIELD_ALPHA;
    ctx.fillStyle = paletteRef.current.background;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;

    const time = now / 1000;
    for (const particle of particlesRef.current) {
      const phase = time * particle.speed + particle.phase;
      // Two out-of-sync waves give each grain its own slow, visible drift.
      const waveX = Math.sin(phase) + Math.sin(phase * 0.47 + particle.phaseY) * 0.24;
      const waveY = Math.cos(phase * 0.82 + particle.phaseY) + Math.sin(phase * 0.39 + particle.phase) * 0.2;
      const driftX = reducedMotionRef.current ? 0 : waveX * particle.driftX;
      const driftY = reducedMotionRef.current ? 0 : waveY * particle.driftY;
      const shimmer = reducedMotionRef.current
        ? 1
        : 0.54 + (Math.sin(phase * 1.35 + particle.phaseY) + 1) * 0.23;

      ctx.globalAlpha = particle.opacity * shimmer;
      ctx.fillStyle = particle.light ? paletteRef.current.light : paletteRef.current.shade;
      ctx.beginPath();
      ctx.ellipse(
        particle.x + driftX,
        particle.y + driftY,
        particle.radius,
        particle.radius * particle.aspect,
        particle.rotation,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const drawFrame = (now: number) => {
    const canvas = canvasRef.current;
    const field = fieldRef.current;
    const mask = maskRef.current;
    if (!canvas || !field || !mask) return;

    const { width, height, dpr } = sizeRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    paintField(now);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(field, 0, 0, width, height);

    ctx.globalCompositeOperation = 'destination-out';
    if (recoveringRef.current) {
      const progress = Math.min(1, (now - recoveryStartedRef.current) / RECOVER_FADE_MS);
      ctx.globalAlpha = 1 - progress;
      ctx.drawImage(mask, 0, 0, width, height);
      ctx.globalAlpha = 1;
      if (progress >= 1) {
        recoveringRef.current = false;
        mask.getContext('2d')?.clearRect(0, 0, mask.width, mask.height);
        setCovered();
      }
    } else {
      ctx.drawImage(mask, 0, 0, width, height);
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const eraseMaskAlongPath = (start: Point, end: Point) => {
    const mask = maskRef.current;
    if (!mask) return;
    const ctx = mask.getContext('2d');
    if (!ctx) return;

    const { dpr } = sizeRef.current;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = WIPE_RADIUS * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 7;
    ctx.beginPath();
    if (start.x === end.x && start.y === end.y) {
      ctx.arc(start.x, start.y, WIPE_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
    ctx.restore();
  };

  const wipeBetween = (
    clientStartX: number,
    clientStartY: number,
    clientEndX: number,
    clientEndY: number,
  ) => {
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    eraseMaskAlongPath(
      { x: clientStartX - rect.left, y: clientStartY - rect.top },
      { x: clientEndX - rect.left, y: clientEndY - rect.top },
    );
  };

  // 只擦掉遮罩画布（纯 canvas 操作，jsdom 里 getContext 为空时直接跳过）。
  const fillMask = () => {
    const mask = maskRef.current;
    if (!mask) return;
    const { width, height, dpr } = sizeRef.current;
    const ctx = mask.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
  };

  // 遮罩是否已被手动擦干净：采样遮罩画布的透明度，擦掉面积 ≥95% 才算全擦掉——
  // 只擦掉一半时点链接仍要先揭示。jsdom 里 getContext 为空时返回 false。
  const maskFullyErased = (): boolean => {
    const mask = maskRef.current;
    if (!mask) return false;
    const ctx = mask.getContext('2d');
    if (!ctx) return false;
    const { width, height, dpr } = sizeRef.current;
    if (!width || !height) return false;
    let image: ImageData;
    try {
      image = ctx.getImageData(0, 0, mask.width, mask.height);
    } catch {
      return false;
    }
    const data = image.data;
    const step = 14;
    let total = 0;
    let erased = 0;
    for (let y = step / 2; y < height; y += step) {
      for (let x = step / 2; x < width; x += step) {
        const px = Math.min(mask.width - 1, Math.floor(x * dpr));
        const py = Math.min(mask.height - 1, Math.floor(y * dpr));
        total += 1;
        if (data[(py * mask.width + px) * 4 + 3] >= 128) erased += 1;
      }
    }
    return total > 0 && erased / total >= 0.95;
  };

  const setCovered = () => {
    revealedRef.current = false;
    setRevealed(false);
  };

  const revealAll = () => {
    fillMask();
    recoveringRef.current = false;
    revealedRef.current = true;
    setRevealed(true);
    scheduleRecover();
  };

  const scheduleRecover = () => {
    if (recoveryTimerRef.current !== null) {
      window.clearTimeout(recoveryTimerRef.current);
    }
    recoveringRef.current = false;
    recoveryTimerRef.current = window.setTimeout(() => {
      recoveryTimerRef.current = null;
      if (reducedMotionRef.current) {
        const mask = maskRef.current;
        mask?.getContext('2d')?.clearRect(0, 0, mask.width, mask.height);
        drawFrame(performance.now());
        setCovered();
        return;
      }
      recoveringRef.current = true;
      recoveryStartedRef.current = performance.now();
    }, RECOVER_DELAY);
  };

  useEffect(() => {
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotionPreference = () => {
      reducedMotionRef.current = motionQuery.matches;
      if (reducedMotionRef.current) drawFrame(performance.now());
    };
    syncMotionPreference();

    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

    fieldRef.current = document.createElement('canvas');
    maskRef.current = document.createElement('canvas');

    const resize = () => {
      const rect = root.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.ceil(rect.width));
      const height = Math.max(1, Math.ceil(rect.height));
      if (width === sizeRef.current.width && height === sizeRef.current.height && dpr === sizeRef.current.dpr) {
        return;
      }

      sizeRef.current = { width, height, dpr };
      for (const surface of [canvas, fieldRef.current, maskRef.current]) {
        if (!surface) continue;
        surface.width = Math.ceil(width * dpr);
        surface.height = Math.ceil(height * dpr);
      }

      resolvePalette();
      recoveringRef.current = false;
      const mask = maskRef.current;
      mask?.getContext('2d')?.clearRect(0, 0, mask.width, mask.height);
      seedParticles();
      // 布局变化会清空遮罩画布；已揭示时把遮罩重新擦掉，保持视觉与无障碍状态一致。
      if (revealedRef.current) fillMask();
      drawFrame(performance.now());
    };

    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(root);

    const visibilityObserver = new IntersectionObserver(
      entries => { inViewRef.current = entries[0]?.isIntersecting ?? true; },
      { threshold: 0 },
    );
    visibilityObserver.observe(root);

    const recoverAfterScroll = () => {
      if (!pendingScrollRecoverRef.current) return;
      pendingScrollRecoverRef.current = false;
      scheduleRecover();
    };
    document.addEventListener('scrollend', recoverAfterScroll, true);
    // 旧版 Safari 无 scrollend：滚动停下 400ms 后兜底盖回（审计 Y10）。
    let scrollFallbackTimer: number | null = null;
    const onAnyScroll = () => {
      if (!pendingScrollRecoverRef.current) return;
      if (scrollFallbackTimer !== null) window.clearTimeout(scrollFallbackTimer);
      scrollFallbackTimer = window.setTimeout(recoverAfterScroll, 400);
    };
    document.addEventListener('scroll', onAnyScroll, true);
    motionQuery.addEventListener('change', syncMotionPreference);

    const loop = (now: number) => {
      rafRef.current = requestAnimationFrame(loop);
      if (!inViewRef.current || reducedMotionRef.current) return;
      if (now - lastFrameRef.current < FRAME_INTERVAL_MS) return;
      lastFrameRef.current = now;
      drawFrame(now);
    };
    rafRef.current = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafRef.current);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      document.removeEventListener('scrollend', recoverAfterScroll, true);
      document.removeEventListener('scroll', onAnyScroll, true);
      if (scrollFallbackTimer !== null) window.clearTimeout(scrollFallbackTimer);
      motionQuery.removeEventListener('change', syncMotionPreference);
      if (recoveryTimerRef.current !== null) {
        window.clearTimeout(recoveryTimerRef.current);
      }
    };
    // The children are immutable for a mounted spoiler node; resize observes line wrapping and font changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 盖回去时如果焦点正落在剧透里的链接/@上，把焦点收回根节点：
  // 焦点不能留在 aria-hidden 的子树里，否则读屏会读到盖住的内容。
  useEffect(() => {
    if (revealed) return;
    const root = rootRef.current;
    if (!root) return;
    const active = document.activeElement;
    if (active && active !== root && root.contains(active)) {
      (active as HTMLElement).blur?.();
      root.focus({ preventScroll: true });
    }
  }, [revealed]);

  // 盖着时把剧透里的可聚焦元素（链接/@）逐个拿出 Tab 顺序，揭示后恢复。
  // 用 cloneElement 逐层改 tabIndex，不动原元素的 key 与事件处理；
  // tabIndex={undefined} 时 React 不渲染该属性，等于恢复默认可聚焦。
  const applyCoverTabState = (nodes: ReactNode, covered: boolean): ReactNode => {
    type InkChildProps = { children?: ReactNode; tabIndex?: number };
    return Children.map(nodes, (node) => {
      if (!isValidElement<InkChildProps>(node)) return node;
      if (node.type === 'a' || node.type === 'button') {
        return cloneElement(node, {
          tabIndex: covered ? -1 : undefined,
          children: node.props.children
            ? applyCoverTabState(node.props.children, covered)
            : node.props.children,
        });
      }
      if (node.props.children) {
        return cloneElement(node, {
          children: applyCoverTabState(node.props.children, covered),
        });
      }
      return node;
    });
  };

  const onPointerDown = (event: PointerEvent<HTMLSpanElement>) => {
    // 右键/中键不启动擦除与揭示：右键开操作菜单时 pointerup 同样会到这里，
    // 不拦的话菜单弹出的同时文字就被揭示了。
    if (event.button !== 0) return;
    // 上一次点按揭示后如果 click 没到（极少数情况），清掉残留的拦截标记，
    // 免得下一次点链接被误拦。
    suppressClickRef.current = false;
    // 从链接/@上按下去的手势不抓 pointer capture：抓了的话 pointerup 的目标会变成
    // 外层 span，随后的 click 按「按下/抬起目标的最近公共祖先」算到 span 身上，
    // 链接/@永远点不开（揭示后第二下也打不开）。从普通文字上按下去才抓 capture，
    // 保证滑动擦除拖出气泡也能继续跟手。
    const targetEl = event.target as Element | null;
    const startedOnInteractive = !!targetEl?.closest?.('a, button');
    pendingScrollRecoverRef.current = false;
    pointerRef.current = {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      startedAt: performance.now(),
      mode: event.pointerType === 'touch' ? 'pending' : 'wipe',
    };
    if (recoveryTimerRef.current !== null) {
      window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }
    recoveringRef.current = false;
    if (!startedOnInteractive) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture may be unavailable in embedded webviews; normal pointer events still work.
      }
    }
    // 鼠标/触控笔按下即进入擦除模式：先在落点擦一个点，快速拖动的第一段才不会丢。
    // 触屏先保持 pending（等分清是横滑擦除还是竖滑滚动），不在落点先擦。
    if (pointerRef.current.mode === 'wipe') {
      wipeBetween(event.clientX, event.clientY, event.clientX, event.clientY);
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    const previous = pointerRef.current;
    if (!previous) return;
    // 快速拖动时浏览器会把多次移动合并成一个事件：把合并的采样点都擦一遍，
    // 只擦最后一个点会在两次采样之间留下一段没擦掉的遮罩。
    const native = event.nativeEvent;
    const samples: Array<{ clientX: number; clientY: number }> =
      typeof native.getCoalescedEvents === 'function' && native.getCoalescedEvents().length > 0
        ? native.getCoalescedEvents()
        : [native];
    let current = previous;
    for (const sample of samples) {
      const next = { ...current, x: sample.clientX, y: sample.clientY };

      if (current.mode === 'pending') {
        const deltaX = sample.clientX - current.startX;
        const deltaY = sample.clientY - current.startY;
        if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 8) {
          current = next;
          continue;
        }
        if (Math.abs(deltaY) > Math.abs(deltaX)) {
          current = { ...next, mode: 'scroll' };
          continue;
        }
        current = { ...next, mode: 'wipe' };
        wipeBetween(current.startX, current.startY, sample.clientX, sample.clientY);
        continue;
      }

      if (current.mode === 'scroll') {
        current = next;
        continue;
      }

      wipeBetween(current.x, current.y, sample.clientX, sample.clientY);
      current = next;
    }
    pointerRef.current = current;
  };

  const onPointerUp = (event: PointerEvent<HTMLSpanElement>) => {
    // 非主按钮的抬起不揭示、也不调度恢复：左键手势还在继续就别打断它。
    if (event.button !== 0) return;
    const pointer = pointerRef.current;
    pointerRef.current = null;
    pendingScrollRecoverRef.current = false;
    if (!pointer) return;

    const moved = Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY);
    const elapsed = performance.now() - pointer.startedAt;
    const isTap = moved < 10 && elapsed < 400;
    lastTapRef.current = isTap;
    if (isTap) {
      if (!revealedRef.current) {
        // 这一 tap 会揭示；紧随其后的 click 属于同一手势，不拦它就会顺带点开
        // 剧透里的链接/@——拦截标记由 onClickCapture 消费。
        suppressClickRef.current = true;
      }
      revealAll();
    } else if (maskFullyErased()) {
      // 擦除手势结束时遮罩已经被手动擦干净，直接进入已揭示状态：
      // 之后点里面的链接/@ 不用再点一下揭示，直接打开。
      revealAll();
    } else {
      scheduleRecover();
    }
  };

  const onClickCapture = (event: MouseEvent<HTMLSpanElement>) => {
    // 盖着时点到剧透里的链接/@：只揭示，不跳转、不进对方主页；揭示后再点恢复正常。
    // 注意点按揭示（pointerup）先于 click 到达：同一手势的 click 必须用
    // suppressClickRef 拦下来，只看 revealed 状态会放行、当场打开链接。
    // 另外滑动擦除后松手也可能产生 click：那不是点按，不能点开链接。
    if (event.clientX === 0 && event.clientY === 0) {
      // 键盘/读屏触发的 click 没有落点坐标：盖着时只揭示、不放行；揭示后按原样放行。
      if (!revealedRef.current) {
        event.preventDefault();
        event.stopPropagation();
        revealAll();
      }
      return;
    }
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const onInteractive = !!target?.closest?.('a, button');
    if (!onInteractive) {
      suppressClickRef.current = false;
      return;
    }
    // 只有「已揭示 + 刚才是一次干净点按 + 不是刚揭示完的那一下」才放行；
    // 其余情况（还盖着、刚揭示、刚滑过）一律只揭示、不激活链接/@。
    const cleanTap = lastTapRef.current && !suppressClickRef.current;
    suppressClickRef.current = false;
    if (revealedRef.current && cleanTap) return;
    event.preventDefault();
    event.stopPropagation();
    if (!revealedRef.current) revealAll();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      revealAll();
    }
  };

  // 盖着时外层是可聚焦的 button（读屏只读标签，里面的链接/@ 已 aria-hidden
  // 且拿出 Tab 顺序，无障碍树里没有嵌套交互元素）；揭示后外层退回普通容器，
  // role/tabIndex/aria-label 全部去掉，里面的链接/@ 成为普通的顶层可聚焦元素。
  // 这样读屏与键盘用户揭示后直接 Tab 到链接，不用再经过一层 button。
  return (
    <span
      ref={rootRef}
      className="im-ink"
      role={revealed ? undefined : 'button'}
      tabIndex={revealed ? undefined : 0}
      aria-label={revealed ? undefined : '隐形消息，滑动擦除或点按显示内容'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClickCapture={onClickCapture}
      onDragStart={(event) => {
        // 从链接上开始拖动时，浏览器会启动原生链接拖拽（dragstart→pointercancel），
        // 擦除手势刚开始就被打断、遮罩擦不掉：在剧透里一律拦掉原生拖拽，
        // 让 pointer 事件继续走擦除。链接本身仍可点开，只是不能拖出去。
        event.preventDefault();
      }}
      onPointerCancel={(event) => {
        pointerRef.current = null;
        if (event.pointerType === 'touch') {
          // Let native vertical scrolling finish before starting the reveal recovery timer.
          pendingScrollRecoverRef.current = true;
        } else {
          scheduleRecover();
        }
      }}
      onKeyDown={onKeyDown}
      style={{
        position: 'relative',
        display: 'inline-block',
        // 未揭示时提示是绝对定位 nowrap 居中，根元素按隐藏内容定宽会在
        // 短内容时把提示两侧裁掉（2026-12-06 录屏 07:45 那条只剩「滑动擦」）；
        // 未揭示时给最小宽 150px 让提示完整可见，揭示后去掉不影响排版。
        // 用 vw 而非 %：气泡是 shrink-to-fit 定宽，百分比在内在尺寸计算时
        // 按 0 处理、最小宽会失效（harness 实测 inkW 仍为内容宽 42px）。
        minWidth: revealed ? undefined : 'min(150px, 70vw)',
        maxWidth: '100%',
        overflow: 'hidden',
        verticalAlign: 'baseline',
        borderRadius: '4px',
        isolation: 'isolate',
        lineHeight: 'inherit',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        touchAction: 'pan-y',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        cursor: 'pointer',
        // Reserve room for the instruction so it never overlaps the last line of text.
        paddingBottom: revealed ? 0 : 15,
      }}
    >
      <span
        className="im-ink-content"
        aria-hidden={!revealed}
        style={{ position: 'relative', zIndex: 0 }}
      >
        {applyCoverTabState(children, !revealed)}
      </span>
      <canvas
        ref={canvasRef}
        className="im-ink-canvas"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 1,
          display: 'block',
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          opacity: 1,
          mixBlendMode: 'normal',
        }}
      />
      {!revealed && (
        <span
          className="im-ink-hint"
          aria-hidden="true"
          style={{
            position: 'absolute',
            zIndex: 2,
            right: 0,
            bottom: 1,
            left: 0,
            margin: 0,
            color: hintOnLight ? 'rgba(60,70,84,.78)' : 'rgba(255,255,255,.84)',
            fontSize: 10,
            fontWeight: 600,
            lineHeight: '13px',
            textAlign: 'center',
            letterSpacing: '.02em',
            textShadow: hintOnLight ? '0 1px 4px rgba(255,255,255,.5)' : '0 1px 5px rgba(0,0,0,.42)',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          滑动擦除 · 点按显示
        </span>
      )}
    </span>
  );
}
