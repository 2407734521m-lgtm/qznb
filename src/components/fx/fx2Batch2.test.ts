import { describe, expect, it } from 'vitest';
import {
  clampStackIndex,
  shouldCaptureStackDrag,
  shouldDismissStackCard,
  stackDismissDirection,
  stackDragLock,
} from './StackCards';
import { bounceTagOf, pickBouncePosts } from './BounceCards';
import { bentoLocalPoint, clampBento } from './MagicBentoGrid';
import {
  clampSliderValue,
  elasticStretch,
  isSliderCommitKey,
  sliderPercent,
  snapSliderValue,
} from './ElasticSlider';
import { orbitIsPaused, orbitSlots, selectOrbitPeople } from './OrbitingCircles';
import { holoPositionFor, profileTiltReady } from './TiltCard';

describe('Stack 方向锁定（纵滚不误触抽换）', () => {
  it('小位移保持 pending', () => {
    expect(stackDragLock(12, 0)).toBe('pending');
    expect(stackDragLock(0, 0)).toBe('pending');
    expect(stackDragLock(20, 17)).toBe('pending');
  });
  it('横向占优才捕获', () => {
    expect(stackDragLock(13, 0)).toBe('horizontal');
    expect(stackDragLock(-30, 10)).toBe('horizontal');
    expect(shouldCaptureStackDrag(13, 0)).toBe(true);
    expect(shouldCaptureStackDrag(20, 17)).toBe(false);
  });
  it('纵向占优放行滚动', () => {
    expect(stackDragLock(20, 20)).toBe('vertical');
    expect(stackDragLock(5, 30)).toBe('vertical');
    expect(shouldCaptureStackDrag(5, 30)).toBe(false);
  });
});

describe('Stack 抽换去留判定', () => {
  it('位移严格大于 90px 才飞出', () => {
    expect(shouldDismissStackCard(90, 0)).toBe(false);
    expect(shouldDismissStackCard(91, 0)).toBe(true);
    expect(shouldDismissStackCard(-91, 0)).toBe(true);
  });
  it('速度严格大于 500px/s 才飞出', () => {
    expect(shouldDismissStackCard(0, 500)).toBe(false);
    expect(shouldDismissStackCard(0, -501)).toBe(true);
  });
  it('飞出方向：速度过阈值按速度、否则按位移', () => {
    expect(stackDismissDirection(0, -501)).toBe(-1);
    expect(stackDismissDirection(-10, 600)).toBe(1);
    expect(stackDismissDirection(120, 0)).toBe(1);
    expect(stackDismissDirection(-120, 0)).toBe(-1);
    expect(stackDismissDirection(10, 0)).toBe(0);
  });
  it('clampStackIndex 钳制在 0..total', () => {
    expect(clampStackIndex(5, 3)).toBe(3);
    expect(clampStackIndex(-1, 3)).toBe(0);
    expect(clampStackIndex(0, 0)).toBe(0);
    expect(clampStackIndex(2, 6)).toBe(2);
  });
});

describe('BounceCards 取数（精选门槛/补足顺序）', () => {
  const post = (id: number, extra: object = {}) => ({ id, is_featured: false, pinned_at: null, moderation_status: 'approved', ...extra });
  it('无精选不渲染', () => {
    expect(pickBouncePosts([post(1), post(2, { pinned_at: 'x' })])).toEqual([]);
  });
  it('精选优先、置顶与最新补足、隐藏排除', () => {
    const picked = pickBouncePosts([
      post(1),
      post(2, { is_featured: true }),
      post(3, { pinned_at: 'x' }),
      post(4, { is_featured: true, moderation_status: 'hidden' }),
      post(5),
    ]);
    expect(picked.map((p) => p.id)).toEqual([2, 3, 1, 5]);
  });
  it('上限与去重', () => {
    const picked = pickBouncePosts([
      post(1, { is_featured: true }), post(1, { is_featured: true }),
      post(2, { is_featured: true }), post(3, { is_featured: true }),
    ], 2);
    expect(picked.map((p) => p.id)).toEqual([1, 2]);
    expect(pickBouncePosts([post(1, { is_featured: true })], 0)).toEqual([]);
  });
  it('bounceTagOf 标签优先级', () => {
    expect(bounceTagOf(post(1, { is_featured: true, pinned_at: 'x' }))).toBe('精选');
    expect(bounceTagOf(post(2, { pinned_at: 'x' }))).toBe('置顶');
    expect(bounceTagOf(post(3))).toBe('最新');
  });
});

describe('MagicBento 坐标钳制与换算', () => {
  it('clampBento 钳制在 0..max、非法回 0', () => {
    expect(clampBento(50, 100)).toBe(50);
    expect(clampBento(150, 100)).toBe(100);
    expect(clampBento(-5, 100)).toBe(0);
    expect(clampBento(Number.NaN, 100)).toBe(0);
    expect(clampBento(50, 0)).toBe(0);
  });
  it('bentoLocalPoint 网格坐标转格内坐标', () => {
    expect(bentoLocalPoint(120, 80, 100, 60)).toEqual({ x: 20, y: 20 });
    expect(bentoLocalPoint(10, 10, 100, 60)).toEqual({ x: -90, y: -50 });
  });
});

describe('ElasticSlider 钳制/吸附/百分比', () => {
  it('clampSliderValue 钳制在区间内、非法回 min', () => {
    expect(clampSliderValue(50, 0, 100)).toBe(50);
    expect(clampSliderValue(150, 0, 100)).toBe(100);
    expect(clampSliderValue(-5, 0, 100)).toBe(0);
    expect(clampSliderValue(Number.NaN, 10, 20)).toBe(10);
  });
  it('snapSliderValue 按 step 网格吸附并去浮点尘', () => {
    expect(snapSliderValue(0.3, 0, 1, 0.1)).toBe(0.3);
    expect(snapSliderValue(2.004, 1, 4, 0.01)).toBe(2);
    expect(snapSliderValue(47, 0, 100, 5)).toBe(45);
    expect(snapSliderValue(99, 0, 100, 5)).toBe(100);
    expect(snapSliderValue(50, 0, 100, 0)).toBe(50);
  });
  it('sliderPercent 0–100、退化区间回 0', () => {
    expect(sliderPercent(25, 0, 100)).toBe(25);
    expect(sliderPercent(2, 1, 4)).toBeCloseTo(100 / 3);
    expect(sliderPercent(5, 5, 5)).toBe(0);
    expect(sliderPercent(Number.NaN, 0, 100)).toBe(0);
  });
  it('elasticStretch 速度映射钳制 0–0.35', () => {
    expect(elasticStretch(0, 100)).toBe(0);
    expect(elasticStretch(20, 100)).toBeCloseTo(0.1);
    expect(elasticStretch(10000, 100)).toBe(0.35);
    expect(elasticStretch(-10000, 100)).toBe(0.35);
    expect(elasticStretch(10, 0)).toBe(0);
  });
  it('isSliderCommitKey 只认改值键', () => {
    expect(isSliderCommitKey('ArrowRight')).toBe(true);
    expect(isSliderCommitKey('Home')).toBe(true);
    expect(isSliderCommitKey('PageDown')).toBe(true);
    expect(isSliderCommitKey('a')).toBe(false);
    expect(isSliderCommitKey('Tab')).toBe(false);
  });
});

describe('OrbitingCircles 选人/槽位/暂停', () => {
  it('selectOrbitPeople 排除本人、上限 8、保序', () => {
    const people = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}` }));
    const picked = selectOrbitPeople(people, 'p0');
    expect(picked).toHaveLength(8);
    expect(picked[0].id).toBe('p1');
    expect(selectOrbitPeople(people, 'p0', 3)).toHaveLength(3);
    expect(selectOrbitPeople([], 'p0')).toEqual([]);
  });
  it('orbitSlots 双圈均布、外圈错开半步', () => {
    expect(orbitSlots(0)).toEqual([]);
    const slots = orbitSlots(8);
    expect(slots.filter((s) => s.ring === 0)).toHaveLength(4);
    expect(slots.filter((s) => s.ring === 1)).toHaveLength(4);
    expect(slots[0]).toEqual({ ring: 0, angle: 0 });
    expect(slots[4].angle).toBe(45);
    const odd = orbitSlots(5);
    expect(odd.filter((s) => s.ring === 0)).toHaveLength(2);
    expect(odd.filter((s) => s.ring === 1)).toHaveLength(3);
  });
  it('orbitIsPaused 任一条件成立即暂停', () => {
    const base = { reducedMotion: false, inViewport: true, documentHidden: false, scrolling: false };
    expect(orbitIsPaused(base)).toBe(false);
    expect(orbitIsPaused({ ...base, reducedMotion: true })).toBe(true);
    expect(orbitIsPaused({ ...base, inViewport: false })).toBe(true);
    expect(orbitIsPaused({ ...base, documentHidden: true })).toBe(true);
    expect(orbitIsPaused({ ...base, scrolling: true })).toBe(true);
  });
});

describe('ProfileCard 倾斜入场门控与光泽坐标', () => {
  it('profileTiltReady：飞入中/未入场/reduced 时不启用', () => {
    expect(profileTiltReady({ flying: false, entered: true, reducedMotion: false })).toBe(true);
    expect(profileTiltReady({ flying: true, entered: true, reducedMotion: false })).toBe(false);
    expect(profileTiltReady({ flying: false, entered: false, reducedMotion: false })).toBe(false);
    expect(profileTiltReady({ flying: false, entered: true, reducedMotion: true })).toBe(false);
  });
  it('holoPositionFor 输出百分比坐标字符串（入参为 0–100 百分比）', () => {
    expect(holoPositionFor(50, 50)).toBe('50% 50%');
    expect(holoPositionFor(0, 100)).toBe('0% 100%');
    expect(holoPositionFor(200, -5)).toBe('100% 0%');
    expect(holoPositionFor(Number.NaN, 25)).toBe('50% 25%');
  });
});
