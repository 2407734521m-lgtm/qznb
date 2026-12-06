import { describe, expect, it } from 'vitest';
import {
  MAX_DISPLACEMENT_PX,
  MAX_DT_MS,
  MAX_LETTERS_PER_SIM,
  MAX_ROTATION_DEG,
  breathingOffset,
  chunkLetters,
  clampDisplacement,
  clampDtMs,
  clampVelocity,
  collisionAccels,
  createBodies,
  createBody,
  entranceDelayMs,
  entranceDone,
  entranceOffsetPx,
  entranceOpacity,
  groupLetterCount,
  letterFilter,
  letterTransform,
  physicsParams,
  pointerAccel,
  rotationTargetDeg,
  stepPhysics,
  substepCount,
} from './fx5PhysicsHelpers';
import type { LetterBody, LetterHome } from './fx5PhysicsHelpers';

const titleParams = physicsParams('title', false);
const titleReduced = physicsParams('title', true);
const kickerParams = physicsParams('kicker', false);

/** 一排等距字心（间距 40px） */
function rowHomes(count: number, spacing = 40): LetterHome[] {
  return Array.from({ length: count }, (_, i) => ({ cx: i * spacing, cy: 0 }));
}

/** 以 60fps 推进模拟若干秒，返回每帧位移采样（首个 body 的 dx） */
function simulate(
  bodies: LetterBody[],
  homes: LetterHome[],
  seconds: number,
  pointer: { x: number; y: number; active: boolean } | null = null,
  params = titleParams,
): number[] {
  const samples: number[] = [];
  const frames = Math.round(seconds * 60);
  for (let f = 0; f < frames; f += 1) {
    stepPhysics(bodies, homes, 1000 / 60, { tMs: f * (1000 / 60), pointer, params });
    samples.push(bodies[0].dx);
  }
  return samples;
}

describe('physicsParams（462 参数封顶与减弱动效）', () => {
  it('标题封顶为位移 18px / 旋转 8°，小字行按字号缩放更小', () => {
    expect(titleParams.maxDisplacementPx).toBe(MAX_DISPLACEMENT_PX);
    expect(titleParams.maxRotationDeg).toBe(MAX_ROTATION_DEG);
    expect(kickerParams.maxDisplacementPx).toBeLessThan(titleParams.maxDisplacementPx);
    expect(kickerParams.maxRotationDeg).toBeLessThanOrEqual(MAX_ROTATION_DEG);
    expect(kickerParams.pointerRadiusPx).toBeLessThan(titleParams.pointerRadiusPx);
  });

  it('减弱动效只减弱幅度/速度：封顶、推力、呼吸、刚度收小但全部非零', () => {
    expect(titleReduced.maxDisplacementPx).toBeLessThan(titleParams.maxDisplacementPx);
    expect(titleReduced.maxDisplacementPx).toBeGreaterThan(0);
    expect(titleReduced.maxRotationDeg).toBeGreaterThan(0);
    expect(titleReduced.pointerStrength).toBeLessThan(titleParams.pointerStrength);
    expect(titleReduced.pointerStrength).toBeGreaterThan(0);
    expect(titleReduced.breathingAmpYPx).toBeLessThan(titleParams.breathingAmpYPx);
    expect(titleReduced.breathingAmpYPx).toBeGreaterThan(0);
    expect(titleReduced.springK).toBeLessThan(titleParams.springK);
    expect(titleReduced.springK).toBeGreaterThan(0);
  });

  it('弹簧欠阻尼（阻尼比 < 1，回位带过冲）', () => {
    const zeta = titleParams.dampingC / (2 * Math.sqrt(titleParams.springK));
    expect(zeta).toBeGreaterThan(0.2);
    expect(zeta).toBeLessThan(1);
  });
});

describe('clampDtMs / substepCount（步长夹紧与子步）', () => {
  it('正常帧步长原样通过，超长帧夹到上限', () => {
    expect(clampDtMs(16.7)).toBeCloseTo(16.7);
    expect(clampDtMs(500)).toBe(MAX_DT_MS);
    expect(clampDtMs(MAX_DT_MS)).toBe(MAX_DT_MS);
  });

  it('非有限 / 负数 / 零回 0', () => {
    expect(clampDtMs(0)).toBe(0);
    expect(clampDtMs(-5)).toBe(0);
    expect(clampDtMs(Number.NaN)).toBe(0);
    expect(clampDtMs(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('子步数随步长增长且子步不超 1/240s', () => {
    expect(substepCount(0)).toBe(0);
    expect(substepCount(1000 / 60)).toBe(4);
    expect(substepCount(500)).toBe(8);
    const steps = substepCount(1000 / 60);
    expect((1000 / 60) / 1000 / steps).toBeLessThanOrEqual(1 / 240 + 1e-9);
  });
});

describe('breathingOffset（静止呼吸漂移）', () => {
  it('幅度不超参数封顶且随时间变化（全动态）', () => {
    let maxY = 0;
    let minY = 0;
    for (let t = 0; t < 6000; t += 50) {
      const o = breathingOffset(1, t, titleParams);
      expect(Math.abs(o.x)).toBeLessThanOrEqual(titleParams.breathingAmpXPx + 1e-9);
      expect(Math.abs(o.y)).toBeLessThanOrEqual(titleParams.breathingAmpYPx + 1e-9);
      maxY = Math.max(maxY, o.y);
      minY = Math.min(minY, o.y);
    }
    expect(maxY - minY).toBeGreaterThan(titleParams.breathingAmpYPx);
  });

  it('逐字相位错开、确定性可复现', () => {
    const a = breathingOffset(0, 1234, titleParams);
    const b = breathingOffset(1, 1234, titleParams);
    expect(a).not.toEqual(b);
    expect(breathingOffset(0, 1234, titleParams)).toEqual(a);
  });

  it('减弱动效时呼吸幅度更小但不为零', () => {
    let maxReduced = 0;
    for (let t = 0; t < 6000; t += 50) {
      maxReduced = Math.max(maxReduced, Math.abs(breathingOffset(0, t, titleReduced).y));
    }
    expect(maxReduced).toBeGreaterThan(0);
    expect(maxReduced).toBeLessThan(titleParams.breathingAmpYPx);
  });
});

describe('pointerAccel（指针推挤排斥）', () => {
  it('半径内背离指针加速，越近越强', () => {
    const near = pointerAccel(10, 0, { x: 0, y: 0, active: true }, titleParams);
    const far = pointerAccel(70, 0, { x: 0, y: 0, active: true }, titleParams);
    expect(near.ax).toBeGreaterThan(0);
    expect(far.ax).toBeGreaterThan(0);
    expect(near.ax).toBeGreaterThan(far.ax);
    const left = pointerAccel(-10, 0, { x: 0, y: 0, active: true }, titleParams);
    expect(left.ax).toBeLessThan(0);
  });

  it('半径外 / 未激活 / 非有限坐标回零', () => {
    expect(pointerAccel(500, 0, { x: 0, y: 0, active: true }, titleParams)).toEqual({ ax: 0, ay: 0 });
    expect(pointerAccel(0, 0, { x: 0, y: 0, active: false }, titleParams)).toEqual({ ax: 0, ay: 0 });
    expect(pointerAccel(0, 0, null, titleParams)).toEqual({ ax: 0, ay: 0 });
    expect(pointerAccel(0, 0, { x: Number.NaN, y: 0, active: true }, titleParams)).toEqual({ ax: 0, ay: 0 });
  });

  it('指针正压字心时向上推（不除零）', () => {
    const a = pointerAccel(0, 0, { x: 0, y: 0, active: true }, titleParams);
    expect(a.ay).toBeLessThan(0);
    expect(Number.isFinite(a.ax)).toBe(true);
  });
});

describe('collisionAccels（字间软碰撞）', () => {
  it('自然间距下零碰撞力', () => {
    const bodies = createBodies(4);
    const accels = collisionAccels(bodies, rowHomes(4), titleParams);
    for (const a of accels) expect(a).toEqual({ ax: 0, ay: 0 });
  });

  it('被压近于最小间距时互相推开', () => {
    const bodies = createBodies(2);
    bodies[0].dx = 16; // 字心距 40 → 24 < 40×0.58=23.2? 24 仍大于；推到 20
    bodies[0].dx = 20; // 字心距 20 < 23.2，重叠
    const accels = collisionAccels(bodies, rowHomes(2), titleParams);
    expect(accels[0].ax).toBeLessThan(0);
    expect(accels[1].ax).toBeGreaterThan(0);
  });

  it('碰撞力封顶，不无限放大', () => {
    const bodies = createBodies(2);
    bodies[0].dx = 39.9;
    const accels = collisionAccels(bodies, rowHomes(2), titleParams);
    expect(Math.abs(accels[0].ax)).toBeLessThanOrEqual(titleParams.pointerStrength * 1.8 + 1e-9);
  });
});

describe('stepPhysics 积分与回弹', () => {
  it('被推开后弹性回位并带过冲（位移穿过零点）', () => {
    const bodies = createBodies(1);
    bodies[0].dx = 12;
    const samples = simulate(bodies, rowHomes(1), 2.5);
    expect(Math.min(...samples)).toBeLessThan(0); // 过冲到反侧
    expect(Math.abs(bodies[0].dx)).toBeLessThan(0.6); // 最终回到锚点附近（呼吸漂移内）
  });

  it('重力微扰产生小幅下坠平衡偏移（隔离呼吸后 dy 收敛到 g/k）', () => {
    const noBreathing = { ...titleParams, breathingAmpXPx: 0, breathingAmpYPx: 0 };
    const bodies = createBodies(1);
    simulate(bodies, rowHomes(1), 3, null, noBreathing);
    const expectedSag = titleParams.gravity / titleParams.springK;
    expect(bodies[0].dy).toBeGreaterThan(0.1);
    expect(Math.abs(bodies[0].dy - expectedSag)).toBeLessThan(0.05);
    expect(Math.abs(bodies[0].dx)).toBeLessThan(0.05);
    // 呼吸开启时：下坠 + 呼吸叠加仍有界（不超 g/k + 呼吸幅度 + 余量）
    const bodies2 = createBodies(1);
    let maxDy = 0;
    for (let f = 0; f < 60 * 6; f += 1) {
      stepPhysics(bodies2, rowHomes(1), 1000 / 60, { tMs: f * (1000 / 60), pointer: null, params: titleParams });
      if (f >= 60 * 3) maxDy = Math.max(maxDy, bodies2[0].dy);
    }
    expect(maxDy).toBeLessThan(expectedSag + titleParams.breathingAmpYPx + 0.4);
  });

  it('指针持续压住时位移停在封顶内且被推开', () => {
    const bodies = createBodies(1);
    simulate(bodies, rowHomes(1), 1.5, { x: 0, y: 0, active: true });
    expect(bodies[0].dy).toBeLessThan(-2); // 被向上推开
    expect(Math.hypot(bodies[0].dx, bodies[0].dy)).toBeLessThanOrEqual(MAX_DISPLACEMENT_PX + 1e-9);
  });

  it('指针推挤一排字：近字让开、远字基本不动、字间不重叠穿透', () => {
    const bodies = createBodies(4);
    const homes = rowHomes(4);
    simulate(bodies, homes, 1.2, { x: 0, y: 0, active: true });
    expect(Math.hypot(bodies[0].dx, bodies[0].dy)).toBeGreaterThan(2);
    expect(Math.hypot(bodies[3].dx, bodies[3].dy)).toBeLessThan(2.5);
    for (let i = 0; i < 3; i += 1) {
      const dist = Math.hypot(
        homes[i + 1].cx + bodies[i + 1].dx - (homes[i].cx + bodies[i].dx),
        homes[i + 1].cy + bodies[i + 1].dy - (homes[i].cy + bodies[i].dy),
      );
      expect(dist).toBeGreaterThan(40 * titleParams.collisionMinRatio * 0.7);
    }
  });

  it('dt=0 不推进；非有限指针不产生 NaN', () => {
    const bodies = createBodies(2);
    bodies[0].dx = 5;
    stepPhysics(bodies, rowHomes(2), 0, { tMs: 0, pointer: null, params: titleParams });
    expect(bodies[0].dx).toBe(5);
    simulate(bodies, rowHomes(2), 0.5, { x: Number.NaN, y: Number.NaN, active: true });
    for (const b of bodies) {
      expect(Number.isFinite(b.dx)).toBe(true);
      expect(Number.isFinite(b.dy)).toBe(true);
      expect(Number.isFinite(b.rot)).toBe(true);
    }
  });

  it('掉帧大步长被夹紧：单帧位移变化有界', () => {
    const bodies = createBodies(1);
    bodies[0].dx = 18;
    stepPhysics(bodies, rowHomes(1), 5000, { tMs: 0, pointer: null, params: titleParams });
    expect(Math.abs(bodies[0].dx)).toBeLessThan(18);
    expect(Math.hypot(bodies[0].vx, bodies[0].vy)).toBeLessThanOrEqual(titleParams.maxVelocityPxS + 1e-9);
  });
});

describe('封顶：位移 / 速度 / 旋转', () => {
  it('clampDisplacement 按比例缩放位移与速度', () => {
    const body = createBody();
    body.dx = 36;
    body.vx = 100;
    clampDisplacement(body, titleParams);
    expect(Math.hypot(body.dx, body.dy)).toBeCloseTo(MAX_DISPLACEMENT_PX);
    expect(body.vx).toBeCloseTo(50);
  });

  it('clampVelocity 封顶速度模长', () => {
    const body = createBody();
    body.vx = 1000;
    body.vy = 1000;
    clampVelocity(body, titleParams);
    expect(Math.hypot(body.vx, body.vy)).toBeCloseTo(titleParams.maxVelocityPxS);
  });

  it('极端推力下旋转不超 8°、位移不超 18px', () => {
    const bodies = createBodies(1);
    simulate(bodies, rowHomes(1), 2, { x: -5, y: 30, active: true });
    expect(Math.abs(bodies[0].rot)).toBeLessThanOrEqual(MAX_ROTATION_DEG + 1e-9);
    expect(Math.hypot(bodies[0].dx, bodies[0].dy)).toBeLessThanOrEqual(MAX_DISPLACEMENT_PX + 1e-9);
  });

  it('rotationTargetDeg 随横向位移线性并封顶', () => {
    const body = createBody();
    body.dx = 10;
    expect(rotationTargetDeg(body, titleParams)).toBeCloseTo(4.6);
    body.dx = 100;
    expect(rotationTargetDeg(body, titleParams)).toBe(MAX_ROTATION_DEG);
    body.dx = -100;
    expect(rotationTargetDeg(body, titleParams)).toBe(-MAX_ROTATION_DEG);
  });

  it('减弱动效下封顶更小且模拟仍收敛回位', () => {
    const bodies = createBodies(1);
    bodies[0].dx = 9;
    simulate(bodies, rowHomes(1), 3, { x: -5, y: 30, active: true }, titleReduced);
    expect(Math.hypot(bodies[0].dx, bodies[0].dy)).toBeLessThanOrEqual(titleReduced.maxDisplacementPx + 1e-9);
    expect(Math.abs(bodies[0].rot)).toBeLessThanOrEqual(titleReduced.maxRotationDeg + 1e-9);
  });
});

describe('letterTransform / letterFilter（直写 DOM 的样式串）', () => {
  it('transform 只含 translate3d + rotate，数值保留两位', () => {
    const body = createBody();
    body.dx = 3.456;
    body.dy = -2;
    body.rot = 1.234;
    expect(letterTransform(body)).toBe('translate3d(3.46px, -2.00px, 0) rotate(1.23deg)');
  });

  it('filter 提亮随位移增大且封顶 +12%', () => {
    const rest = createBody();
    expect(letterFilter(rest, titleParams)).toBe('brightness(1.000)');
    const pushed = createBody();
    pushed.dx = MAX_DISPLACEMENT_PX;
    expect(letterFilter(pushed, titleParams)).toBe('brightness(1.120)');
  });
});

describe('入场（弹簧释放）', () => {
  it('逐字延迟递增，减弱动效更短', () => {
    expect(entranceDelayMs(0, false)).toBe(0);
    expect(entranceDelayMs(3, false)).toBe(138);
    expect(entranceDelayMs(3, true)).toBeLessThan(entranceDelayMs(3, false));
  });

  it('入场偏移：标题大于小字行，减弱动效更小但非零', () => {
    expect(entranceOffsetPx('title', false)).toBeGreaterThan(entranceOffsetPx('kicker', false));
    expect(entranceOffsetPx('title', true)).toBeLessThan(entranceOffsetPx('title', false));
    expect(entranceOffsetPx('title', true)).toBeGreaterThan(0);
  });

  it('透明度从 0 到 1，entranceDone 在末字淡入后为真', () => {
    expect(entranceOpacity(0, 2, false)).toBe(0);
    expect(entranceOpacity(10000, 2, false)).toBe(1);
    expect(entranceDone(0, 4, false)).toBe(false);
    expect(entranceDone(entranceDelayMs(3, false) + 260, 4, false)).toBe(true);
  });
});

describe('chunkLetters（≤16 字分组）', () => {
  it('短标题单组，每字一个体', () => {
    const groups = chunkLetters('命运笔记');
    expect(groups).toHaveLength(1);
    expect(groupLetterCount(groups[0])).toBe(4);
    expect(groups[0].map(t => t.char).join('')).toBe('命运笔记');
  });

  it('英文小字行 20 字母按词边界分两组，每组 ≤16 且拼回原文', () => {
    const text = 'A LITTLE GAME OF DESTINY';
    const groups = chunkLetters(text);
    expect(groups.length).toBe(2);
    for (const g of groups) expect(groupLetterCount(g)).toBeLessThanOrEqual(MAX_LETTERS_PER_SIM);
    expect(groups.flat().map(t => t.char).join('')).toBe(text);
    expect(groups.reduce((sum, g) => sum + groupLetterCount(g), 0)).toBe(20);
  });

  it('空格保留为间隔符不占体', () => {
    const groups = chunkLetters('A B');
    expect(groups).toHaveLength(1);
    expect(groups[0].filter(t => t.isSpace)).toHaveLength(1);
    expect(groupLetterCount(groups[0])).toBe(2);
  });

  it('超长单词按上限硬拆', () => {
    const groups = chunkLetters('ABCDEFGHIJKLMNOPQRSTUV'); // 22 字母
    expect(groups.length).toBe(2);
    expect(groupLetterCount(groups[0])).toBe(MAX_LETTERS_PER_SIM);
    expect(groupLetterCount(groups[1])).toBe(6);
  });

  it('空文本回空组', () => {
    expect(chunkLetters('')).toEqual([]);
  });
});
