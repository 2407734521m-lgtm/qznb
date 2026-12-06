/**
 * 第三轮批次4纯函数助手：157 Marquee3D 三维成员跑马灯排布 / 173 InteractiveHoverButton 互动参数。
 * 全部无副作用，供单测与组件共用；组件只负责读数据、写 DOM 样式变量。
 */

export interface MarqueeMember {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

/** 跑马灯最多取 12 位不重复成员：3 列 × 每列 4 张，复制 1 份循环，渲染总数封顶 24。 */
export const MARQUEE3D_MAX_UNIQUE = 12;
/** 少于 6 位成员时三列太空，整块不渲染（头像叠圈与成员页已覆盖小班级场景）。 */
export const MARQUEE3D_MIN_UNIQUE = 6;
export const MARQUEE3D_COLUMNS = 3;
/** 每列循环单元固定 4 张：单元高度（4×76px）盖得住舞台高度，translateY(-50%) 循环不断档。 */
export const MARQUEE3D_COPY_SIZE = 4;
/** 渲染卡数上限：3 列 × 4 张 × 2 份（原份 + 循环副本）。 */
export const MARQUEE3D_MAX_RENDERED = MARQUEE3D_COLUMNS * MARQUEE3D_COPY_SIZE * 2;

/**
 * 从成员列表挑跑马灯候选：丢弃 id / 名字为空的条目，按 id 去重（保留首次出现），
 * 最多取 max 位（上限 MARQUEE3D_MAX_UNIQUE）。max 异常时回落到上限。
 */
export function pickMarqueeMembers(
  members: readonly MarqueeMember[],
  max: number = MARQUEE3D_MAX_UNIQUE,
): MarqueeMember[] {
  const limit = Number.isFinite(max)
    ? Math.min(MARQUEE3D_MAX_UNIQUE, Math.max(0, Math.floor(max)))
    : MARQUEE3D_MAX_UNIQUE;
  if (limit === 0) return [];
  const seen = new Set<string>();
  const picked: MarqueeMember[] = [];
  for (const member of members) {
    const id = (member.id ?? '').trim();
    const name = (member.name ?? '').trim();
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    picked.push({ id, name, avatarUrl: member.avatarUrl ?? null });
    if (picked.length >= limit) break;
  }
  return picked;
}

/**
 * 把成员轮流分进 3 列，每列的循环单元补齐到 MARQUEE3D_COPY_SIZE 张
 * （列内成员不足时按顺序循环复用本列成员，保证单元高度盖住舞台）。
 * 不重复成员少于 MARQUEE3D_MIN_UNIQUE 时回空数组，组件据此整块隐藏。
 */
export function buildMarqueeColumns(members: readonly MarqueeMember[]): MarqueeMember[][] {
  const picked = pickMarqueeMembers(members);
  if (picked.length < MARQUEE3D_MIN_UNIQUE) return [];
  const columns: MarqueeMember[][] = Array.from({ length: MARQUEE3D_COLUMNS }, () => []);
  picked.forEach((member, index) => {
    columns[index % MARQUEE3D_COLUMNS].push(member);
  });
  return columns.map(column => {
    const copy: MarqueeMember[] = [];
    for (let i = 0; i < MARQUEE3D_COPY_SIZE; i += 1) {
      copy.push(column[i % column.length]);
    }
    return copy;
  });
}

/** 实际渲染卡数：每列循环单元渲染 2 份（原份 + aria-hidden 副本）实现无缝循环。 */
export function marqueeRenderedCount(columns: readonly (readonly MarqueeMember[])[]): number {
  return columns.reduce((sum, column) => sum + column.length * 2, 0);
}

const MARQUEE3D_BASE_DURATIONS = [40, 48, 44] as const;

/**
 * 每列滚完一个循环单元的时长（秒）：三列错开速度避免整齐划一；
 * reduced-motion 时整体放慢 1.8 倍但不停摆。下标异常回落第 0 列速度。
 */
export function marqueeColumnDuration(columnIndex: number, reduce: boolean): number {
  const index = Number.isFinite(columnIndex)
    ? Math.abs(Math.floor(columnIndex)) % MARQUEE3D_BASE_DURATIONS.length
    : 0;
  const base = MARQUEE3D_BASE_DURATIONS[index];
  return Math.round(base * (reduce ? 1.8 : 1) * 10) / 10;
}

export interface MarqueeTilt {
  /** 平面绕 X 轴后仰角度（deg） */
  rotateX: number;
  /** 平面绕 Z 轴斜置角度（deg），负值为逆时针斜 */
  rotateZ: number;
  /** 平面放大倍数，盖住旋转后露出的舞台边角 */
  scale: number;
}

/** 三维倾斜参数：reduced-motion 时倾角与放大都减小，但保留倾斜与滚动。 */
export function marqueeTilt(reduce: boolean): MarqueeTilt {
  return reduce
    ? { rotateX: 7, rotateZ: -3, scale: 1.12 }
    : { rotateX: 14, rotateZ: -7, scale: 1.22 };
}

export interface InteractiveButtonMotion {
  /** 背景展开 / 文字位移 / 箭头滑入的共用时长（ms） */
  durationMs: number;
  /** hover / 按压时文字左移距离（px），给右侧箭头让位 */
  labelShiftPx: number;
  /** 箭头滑入前的右偏距离（px） */
  arrowShiftPx: number;
  /** 按压时按钮缩放比（<1） */
  activeScale: number;
  /** 背景圆点展开倍数：足够大到盖满整颗药丸按钮 */
  fillScale: number;
}

/**
 * 互动按钮动效参数：reduced-motion 时位移与缩放幅度减弱、时长缩短，
 * 但展开与滑入照常发生，不退化为静态按钮。
 */
export function interactiveButtonMotion(reduce: boolean): InteractiveButtonMotion {
  return reduce
    ? { durationMs: 200, labelShiftPx: 3, arrowShiftPx: 4, activeScale: 0.99, fillScale: 42 }
    : { durationMs: 340, labelShiftPx: 8, arrowShiftPx: 10, activeScale: 0.97, fillScale: 42 };
}
