/**
 * fx5 批次2 纯函数助手：462 LetterPhysics 字母物理。
 * 全部无副作用地算数值（stepPhysics 例外：就地推进传入的 bodies 数组，
 * 这是模拟步的定义，供组件以 ref 持有状态、逐帧直写 DOM，不触发 React 重渲染）。
 * 不碰 DOM / 数据请求。拆字复用 fx4 splitGraphemes（按字素簇，组合字不拆散）。
 *
 * 模型：每个字是一个物理体——弹簧锚定原位（锚点带极轻微呼吸漂移）+ 重力微扰
 * （小幅下坠平衡偏移）+ 指针/触摸排斥推挤 + 字间软碰撞（间距不压过自然间距的
 * 一定比例）；弹簧欠阻尼，松手后弹性回位带过冲。封顶：位移 ≤18px、旋转 ≤8°
 * （英文小字行按字号缩放封顶）；步长夹紧（dt ≤ 1/30s）+ 子步积分，帧率封顶 60fps 口径。
 * 减弱动效只减弱幅度/速度（封顶、推力、呼吸、弹簧刚度同比例收小），不整卡静止。
 *
 * 字数上限：单个模拟组 ≤16 个字母体（碰撞为组内两两计算，成本有界）。
 * 超长文本按词边界分组成多个模拟组（如英文小字行 20 个字母分两组），
 * 每个字仍是物理体；组间由空格分隔，跨组碰撞可忽略不计。
 */
import { splitGraphemes } from '../fx4/fx4TextHelpers';

/** 单个模拟组最多字母体数（空格不占体） */
export const MAX_LETTERS_PER_SIM = 16;
/** 标题位移封顶（px） */
export const MAX_DISPLACEMENT_PX = 18;
/** 标题旋转封顶（deg） */
export const MAX_ROTATION_DEG = 8;
/** 单帧步长上限（ms）：掉帧时夹紧，不让模拟跳变 */
export const MAX_DT_MS = 1000 / 30;
/** 积分子步上限（s）：大步长拆子步保稳定 */
export const MAX_SUBSTEP_S = 1 / 240;

export interface LetterBody {
  /** 相对锚点（原位）的位移 px */
  dx: number;
  dy: number;
  /** 速度 px/s */
  vx: number;
  vy: number;
  /** 旋转 deg 与角速度 deg/s */
  rot: number;
  vrot: number;
}

export interface LetterHome {
  /** 字心在容器坐标系中的原位（px），由组件测量布局后传入 */
  cx: number;
  cy: number;
}

export interface PointerState {
  x: number;
  y: number;
  active: boolean;
}

export interface PhysicsParams {
  springK: number;
  dampingC: number;
  gravity: number;
  maxDisplacementPx: number;
  maxRotationDeg: number;
  maxVelocityPxS: number;
  pointerRadiusPx: number;
  pointerStrength: number;
  collisionK: number;
  collisionMinRatio: number;
  rotPerPx: number;
  rotSpringK: number;
  rotDampingC: number;
  breathingAmpXPx: number;
  breathingAmpYPx: number;
  breathingSpeedRadS: number;
}

export type LetterPhysicsVariant = 'title' | 'kicker';

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * 物理参数：title 大标题 / kicker 英文小字行（按字号缩放封顶与半径）。
 * reduce=true 时幅度与速度同比例收小（位移/旋转封顶、推力、呼吸、刚度），
 * 阻尼比略升（过冲变小），但模拟照常运行、不静止。
 */
export function physicsParams(variant: LetterPhysicsVariant, reduce: boolean): PhysicsParams {
  const base: PhysicsParams = variant === 'title'
    ? {
      springK: 190, // ω≈13.8 rad/s
      dampingC: 9.4, // ζ≈0.34，欠阻尼带过冲
      gravity: 90,
      maxDisplacementPx: MAX_DISPLACEMENT_PX,
      maxRotationDeg: MAX_ROTATION_DEG,
      maxVelocityPxS: 460,
      pointerRadiusPx: 96,
      pointerStrength: 3400,
      collisionK: 1100,
      collisionMinRatio: 0.58,
      rotPerPx: 0.46,
      rotSpringK: 289,
      rotDampingC: 14.3,
      breathingAmpXPx: 0.55,
      breathingAmpYPx: 1.15,
      breathingSpeedRadS: 2.1,
    }
    : {
      springK: 170,
      dampingC: 9.4,
      gravity: 70,
      maxDisplacementPx: 6.5,
      maxRotationDeg: 5,
      maxVelocityPxS: 240,
      pointerRadiusPx: 56,
      pointerStrength: 2000,
      collisionK: 900,
      collisionMinRatio: 0.6,
      rotPerPx: 0.8,
      rotSpringK: 260,
      rotDampingC: 13.5,
      breathingAmpXPx: 0.3,
      breathingAmpYPx: 0.55,
      breathingSpeedRadS: 2.4,
    };
  if (!reduce) return base;
  return {
    ...base,
    springK: base.springK * 0.8,
    dampingC: base.dampingC * 1.25,
    gravity: base.gravity * 0.7,
    maxDisplacementPx: base.maxDisplacementPx * 0.55,
    maxRotationDeg: base.maxRotationDeg * 0.55,
    maxVelocityPxS: base.maxVelocityPxS * 0.7,
    pointerStrength: base.pointerStrength * 0.55,
    rotSpringK: base.rotSpringK * 0.8,
    rotDampingC: base.rotDampingC * 1.2,
    breathingAmpXPx: base.breathingAmpXPx * 0.45,
    breathingAmpYPx: base.breathingAmpYPx * 0.45,
    breathingSpeedRadS: base.breathingSpeedRadS * 0.6,
  };
}

/** 新建静止物理体（位移/速度/旋转全 0） */
export function createBody(): LetterBody {
  return { dx: 0, dy: 0, vx: 0, vy: 0, rot: 0, vrot: 0 };
}

export function createBodies(count: number): LetterBody[] {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return Array.from({ length: n }, () => createBody());
}

/** 步长夹紧：非有限/负数回 0，超过单帧上限夹到上限 */
export function clampDtMs(dtMs: number): number {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return 0;
  return Math.min(dtMs, MAX_DT_MS);
}

/** 给定帧步长需要的积分拆分步数（子步 ≤ 1/240s） */
export function substepCount(dtMs: number): number {
  const dt = clampDtMs(dtMs) / 1000;
  if (dt <= 0) return 0;
  return Math.max(1, Math.ceil(dt / MAX_SUBSTEP_S));
}

/**
 * 呼吸漂移：锚点目标的极轻微正弦偏移，逐字相位错开（黄金角步进），
 * 静止时标题仍有缓慢起伏。幅度由 params 封顶（标题纵向约 1.15px）。
 */
export function breathingOffset(index: number, tMs: number, params: PhysicsParams): { x: number; y: number } {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const t = Number.isFinite(tMs) ? tMs / 1000 : 0;
  const phase = i * 2.399963; // 黄金角，相邻字相位不重叠
  const w = params.breathingSpeedRadS;
  return {
    x: Math.sin(t * w * 0.83 + phase) * params.breathingAmpXPx,
    y: Math.cos(t * w + phase * 1.7) * params.breathingAmpYPx,
  };
}

/**
 * 指针排斥加速度：半径内按 (1 - dist/R)^2 衰减，方向背离指针。
 * 指针未激活 / 非有限 / 半径外回零加速度。
 */
export function pointerAccel(
  centerX: number,
  centerY: number,
  pointer: PointerState | null,
  params: PhysicsParams,
): { ax: number; ay: number } {
  if (!pointer || !pointer.active) return { ax: 0, ay: 0 };
  if (!Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)) return { ax: 0, ay: 0 };
  const dx = centerX - pointer.x;
  const dy = centerY - pointer.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= params.pointerRadiusPx) return { ax: 0, ay: 0 };
  const falloff = (1 - dist / params.pointerRadiusPx) ** 2;
  if (dist < 0.5) return { ax: 0, ay: -params.pointerStrength * falloff };
  const scale = (params.pointerStrength * falloff) / dist;
  return { ax: dx * scale, ay: dy * scale };
}

/**
 * 字间软碰撞加速度：当前字心距小于「自然间距 × collisionMinRatio」时，
 * 沿连心线互相推开，加速度与重叠量成正比并封顶。自然间距下为零。
 */
export function collisionAccels(
  bodies: LetterBody[],
  homes: LetterHome[],
  params: PhysicsParams,
): { ax: number; ay: number }[] {
  const accels = bodies.map(() => ({ ax: 0, ay: 0 }));
  const cap = params.pointerStrength * 1.8;
  for (let i = 0; i < bodies.length; i += 1) {
    for (let j = i + 1; j < bodies.length; j += 1) {
      const hi = homes[i];
      const hj = homes[j];
      if (!hi || !hj) continue;
      const homeDist = Math.hypot(hj.cx - hi.cx, hj.cy - hi.cy);
      if (homeDist <= 0) continue;
      const minDist = homeDist * params.collisionMinRatio;
      const cix = hi.cx + bodies[i].dx;
      const ciy = hi.cy + bodies[i].dy;
      const cjx = hj.cx + bodies[j].dx;
      const cjy = hj.cy + bodies[j].dy;
      let ax = cjx - cix;
      let ay = cjy - ciy;
      let dist = Math.hypot(ax, ay);
      if (dist >= minDist) continue;
      if (dist < 0.001) {
        ax = 1;
        ay = 0;
        dist = 1;
      }
      const push = Math.min(params.collisionK * (minDist - dist), cap);
      const ux = ax / dist;
      const uy = ay / dist;
      accels[i].ax -= ux * push;
      accels[i].ay -= uy * push;
      accels[j].ax += ux * push;
      accels[j].ay += uy * push;
    }
  }
  return accels;
}

/** 位移封顶：超过上限按比例缩放位移并同步收速度，避免贴边抖动 */
export function clampDisplacement(body: LetterBody, params: PhysicsParams): void {
  const mag = Math.hypot(body.dx, body.dy);
  if (mag > params.maxDisplacementPx && mag > 0) {
    const s = params.maxDisplacementPx / mag;
    body.dx *= s;
    body.dy *= s;
    body.vx *= s;
    body.vy *= s;
  }
}

/** 速度封顶 */
export function clampVelocity(body: LetterBody, params: PhysicsParams): void {
  const mag = Math.hypot(body.vx, body.vy);
  if (mag > params.maxVelocityPxS && mag > 0) {
    const s = params.maxVelocityPxS / mag;
    body.vx *= s;
    body.vy *= s;
  }
}

/** 旋转目标：由横向位移驱动（被推向一侧时轻微倾斜），封顶 ±maxRotationDeg */
export function rotationTargetDeg(body: LetterBody, params: PhysicsParams): number {
  return clamp(body.dx * params.rotPerPx, -params.maxRotationDeg, params.maxRotationDeg);
}

export interface StepContext {
  /** 当前时刻 ms（performance.now 口径），驱动呼吸相位 */
  tMs: number;
  pointer: PointerState | null;
  params: PhysicsParams;
}

/**
 * 推进一帧模拟（就地修改 bodies）：半隐式欧拉 + 子步积分。
 * 力 = 弹簧（朝向呼吸锚点）+ 阻尼 + 重力微扰 + 指针排斥 + 软碰撞；
 * 旋转独立走欠阻尼角弹簧追向 rotationTargetDeg。每子步后做速度/位移/旋转封顶。
 */
export function stepPhysics(
  bodies: LetterBody[],
  homes: LetterHome[],
  dtMs: number,
  ctx: StepContext,
): void {
  const steps = substepCount(dtMs);
  if (steps <= 0 || bodies.length === 0) return;
  const { params } = ctx;
  const h = clampDtMs(dtMs) / 1000 / steps;
  for (let s = 0; s < steps; s += 1) {
    const tMs = ctx.tMs + s * h * 1000;
    const collisions = collisionAccels(bodies, homes, params);
    for (let i = 0; i < bodies.length; i += 1) {
      const body = bodies[i];
      const home = homes[i] ?? { cx: 0, cy: 0 };
      const target = breathingOffset(i, tMs, params);
      const pointer = pointerAccel(home.cx + body.dx, home.cy + body.dy, ctx.pointer, params);
      const collision = collisions[i] ?? { ax: 0, ay: 0 };
      const ax = -params.springK * (body.dx - target.x) - params.dampingC * body.vx + pointer.ax + collision.ax;
      const ay = -params.springK * (body.dy - target.y) - params.dampingC * body.vy + params.gravity + pointer.ay + collision.ay;
      body.vx += ax * h;
      body.vy += ay * h;
      clampVelocity(body, params);
      body.dx += body.vx * h;
      body.dy += body.vy * h;
      clampDisplacement(body, params);
      const rotTarget = rotationTargetDeg(body, params);
      body.vrot += (-params.rotSpringK * (body.rot - rotTarget) - params.rotDampingC * body.vrot) * h;
      body.rot += body.vrot * h;
      if (body.rot > params.maxRotationDeg) {
        body.rot = params.maxRotationDeg;
        if (body.vrot > 0) body.vrot = 0;
      } else if (body.rot < -params.maxRotationDeg) {
        body.rot = -params.maxRotationDeg;
        if (body.vrot < 0) body.vrot = 0;
      }
    }
  }
}

/** 逐字 transform 字符串（只动 transform，组件直写 DOM 用） */
export function letterTransform(body: LetterBody): string {
  return `translate3d(${body.dx.toFixed(2)}px, ${body.dy.toFixed(2)}px, 0) rotate(${body.rot.toFixed(2)}deg)`;
}

/** 被推开时轻微提亮（只动 filter），位移越大越亮，上限 +12% */
export function letterFilter(body: LetterBody, params: PhysicsParams): string {
  const ratio = params.maxDisplacementPx > 0
    ? clamp(Math.hypot(body.dx, body.dy) / params.maxDisplacementPx, 0, 1)
    : 0;
  return `brightness(${(1 + ratio * 0.12).toFixed(3)})`;
}

/* ---------- 入场（物理驱动：从下方偏移释放，弹簧带过冲落定） ---------- */

/** 入场逐字释放延迟 ms（减弱动效时更短） */
export function entranceDelayMs(index: number, reduce: boolean): number {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return i * (reduce ? 28 : 46);
}

/** 入场初始下沉偏移 px（释放后由弹簧拉回并过冲） */
export function entranceOffsetPx(variant: LetterPhysicsVariant, reduce: boolean): number {
  if (variant === 'title') return reduce ? 5 : 9;
  return reduce ? 2.5 : 4.5;
}

/** 入场透明度 0..1：释放后 260ms 内淡入 */
export function entranceOpacity(elapsedMs: number, index: number, reduce: boolean): number {
  if (!Number.isFinite(elapsedMs)) return 1;
  const local = elapsedMs - entranceDelayMs(index, reduce);
  return clamp(local / 260, 0, 1);
}

/** 入场是否全部完成（组件据此停止逐帧写 opacity） */
export function entranceDone(elapsedMs: number, letterCount: number, reduce: boolean): boolean {
  if (!Number.isFinite(elapsedMs)) return true;
  const last = Math.max(0, letterCount - 1);
  return elapsedMs >= entranceDelayMs(last, reduce) + 260;
}

/* ---------- 文本分组：单个模拟组 ≤16 个字母体 ---------- */

export interface LetterToken {
  char: string;
  isSpace: boolean;
}

/**
 * 把文本拆成模拟组：每组字母体（非空格字素）≤ MAX_LETTERS_PER_SIM，
 * 优先在词边界断组；单个词超过上限时按上限硬拆。空格保留为间隔符（不占体）。
 */
export function chunkLetters(text: string): LetterToken[][] {
  const graphemes = splitGraphemes(text ?? '');
  if (graphemes.length === 0) return [];
  const segments: { tokens: LetterToken[]; letters: number }[] = [];
  for (const g of graphemes) {
    const isSpace = /^\s+$/u.test(g);
    const last = segments[segments.length - 1];
    if (last && last.tokens[0].isSpace === isSpace) {
      last.tokens.push({ char: g, isSpace });
      if (!isSpace) last.letters += 1;
    } else {
      segments.push({ tokens: [{ char: g, isSpace }], letters: isSpace ? 0 : 1 });
    }
  }
  const groups: LetterToken[][] = [];
  let current: LetterToken[] = [];
  let currentLetters = 0;
  const flush = () => {
    if (current.length > 0) groups.push(current);
    current = [];
    currentLetters = 0;
  };
  for (const segment of segments) {
    if (segment.letters === 0) {
      current.push(...segment.tokens);
      continue;
    }
    if (segment.letters > MAX_LETTERS_PER_SIM) {
      flush();
      let rest = [...segment.tokens];
      while (rest.length > MAX_LETTERS_PER_SIM) {
        groups.push(rest.slice(0, MAX_LETTERS_PER_SIM));
        rest = rest.slice(MAX_LETTERS_PER_SIM);
      }
      current = rest;
      currentLetters = rest.length;
      continue;
    }
    if (currentLetters > 0 && currentLetters + segment.letters > MAX_LETTERS_PER_SIM) flush();
    current.push(...segment.tokens);
    currentLetters += segment.letters;
  }
  flush();
  return groups;
}

/** 组内字母体数（非空格 token 数） */
export function groupLetterCount(group: LetterToken[]): number {
  return group.reduce((sum, token) => sum + (token.isSpace ? 0 : 1), 0);
}
