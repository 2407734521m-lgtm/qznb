import { describe, expect, it } from 'vitest';
import {
  galleryAutoPaused,
  galleryDragLock,
  galleryRadius,
  galleryRotationForIndex,
  snapGalleryIndex,
  snapGalleryRotation,
} from './CircularGallery';
import {
  cellThresholds,
  isRevealDone,
  pixelGridSize,
  revealProgress,
  revealedRatio,
} from './PixelReveal';
import { GOOEY_SWITCH_MS, gooeyShouldFilter, indicatorLeftFor } from './GooeyNav';
import {
  CLOUD_ITEMS,
  cloudShouldAnimate,
  pickCloudIndex,
  projectPoint,
  spherePoints,
} from './IconCloud';
import { beamSegmentX, nextUpcomingLabel } from './AnimatedBeam';
import { containerScrollProgress, containerScrollTransform } from './ContainerScroll';
import { clampMagnet, magnetOffset } from './Magnet';

describe('CircularGallery 方向锁定（纵滚不误触旋转）', () => {
  it('|dx|>10 且横向占优才捕获', () => {
    expect(galleryDragLock(11, 5)).toBe('horizontal');
    expect(galleryDragLock(-30, 10)).toBe('horizontal');
  });
  it('小位移保持 pending', () => {
    expect(galleryDragLock(10, 0)).toBe('pending');
    expect(galleryDragLock(0, 0)).toBe('pending');
    expect(galleryDragLock(Number.NaN, 0)).toBe('pending');
  });
  it('纵向占优放行滚动', () => {
    expect(galleryDragLock(5, 20)).toBe('vertical');
    expect(galleryDragLock(20, 20)).toBe('vertical');
  });
});

describe('CircularGallery 吸附与目标角', () => {
  it('snapGalleryIndex 按 -rotation/step 取最近卡并环绕', () => {
    expect(snapGalleryIndex(0, 8)).toBe(0);
    expect(snapGalleryIndex(-45, 8)).toBe(1);
    expect(snapGalleryIndex(45, 8)).toBe(7);
    expect(snapGalleryIndex(-22.5, 8)).toBe(1);
    expect(snapGalleryIndex(22.5, 8)).toBe(0);
    expect(snapGalleryIndex(10, 0)).toBe(0);
  });
  it('snapGalleryRotation 选最近等价角，不多转一圈', () => {
    expect(snapGalleryRotation(-350, 8)).toBe(-360);
    expect(snapGalleryRotation(350, 8)).toBe(360);
    expect(snapGalleryRotation(-44, 8)).toBe(-45);
    expect(snapGalleryRotation(-22.5, 8)).toBe(0);
  });
  it('galleryRotationForIndex 给出离当前角最近的目标角', () => {
    expect(galleryRotationForIndex(1, 8, 0)).toBe(-45);
    expect(galleryRotationForIndex(7, 8, 0)).toBe(45);
    expect(galleryRotationForIndex(0, 8, -350)).toBe(-360);
    expect(galleryRotationForIndex(9, 8, 0)).toBe(-45);
  });
  it('galleryRadius 随数量增大且有下限', () => {
    expect(galleryRadius(3)).toBe(120);
    expect(galleryRadius(6)).toBe(139);
    expect(galleryRadius(8)).toBe(193);
    expect(galleryRadius(8)).toBeGreaterThan(galleryRadius(6));
    expect(galleryRadius(0)).toBe(120);
  });
  it('galleryAutoPaused 任一条件成立即暂停自转', () => {
    const base = {
      reducedMotion: false,
      inViewport: true,
      documentHidden: false,
      scrolling: false,
      interacting: false,
      animating: false,
    };
    expect(galleryAutoPaused(base)).toBe(false);
    expect(galleryAutoPaused({ ...base, reducedMotion: true })).toBe(true);
    expect(galleryAutoPaused({ ...base, inViewport: false })).toBe(true);
    expect(galleryAutoPaused({ ...base, documentHidden: true })).toBe(true);
    expect(galleryAutoPaused({ ...base, scrolling: true })).toBe(true);
    expect(galleryAutoPaused({ ...base, interacting: true })).toBe(true);
    expect(galleryAutoPaused({ ...base, animating: true })).toBe(true);
  });
});

describe('PixelReveal 阈值与进度', () => {
  it('cellThresholds 可复现、长度正确且都在 [0, 1)', () => {
    const first = cellThresholds(5, 42);
    expect(first).toHaveLength(5);
    expect(cellThresholds(5, 42)).toEqual(first);
    expect(cellThresholds(5, 43)).not.toEqual(first);
    expect(first.every(value => value >= 0 && value < 1)).toBe(true);
    expect(cellThresholds(0, 42)).toEqual([]);
    expect(cellThresholds(3.9, 42)).toHaveLength(3);
  });
  it('revealedRatio 端点正确、钳制且单调', () => {
    expect(revealedRatio(0)).toBe(0);
    expect(revealedRatio(1)).toBe(1);
    expect(revealedRatio(0.5)).toBeCloseTo(0.875);
    expect(revealedRatio(-1)).toBe(0);
    expect(revealedRatio(2)).toBe(1);
    expect(revealedRatio(Number.NaN)).toBe(0);
    const samples = [0, 0.25, 0.5, 0.75, 1].map(revealedRatio);
    expect(samples).toEqual([...samples].sort((a, b) => a - b));
  });
  it('revealProgress 处理延迟前、进行中、完成与非法时长', () => {
    expect(revealProgress(-1, 900)).toBe(0);
    expect(revealProgress(450, 900)).toBe(0.5);
    expect(revealProgress(900, 900)).toBe(1);
    expect(revealProgress(1000, 900)).toBe(1);
    expect(revealProgress(10, 0)).toBe(1);
    expect(revealProgress(Number.NaN, 900)).toBe(0);
  });
  it('isRevealDone 只认有限且达到 1 的进度', () => {
    expect(isRevealDone(0.999)).toBe(false);
    expect(isRevealDone(1)).toBe(true);
    expect(isRevealDone(1.2)).toBe(true);
    expect(isRevealDone(Number.NaN)).toBe(false);
    expect(isRevealDone(Number.POSITIVE_INFINITY)).toBe(false);
  });
  it('pixelGridSize 按 14px 格子向上取整、非法尺寸回空', () => {
    expect(pixelGridSize(100, 50)).toEqual({ cols: 8, rows: 4, count: 32 });
    expect(pixelGridSize(0, 50)).toEqual({ cols: 0, rows: 0, count: 0 });
    expect(pixelGridSize(100, 50, 0)).toEqual({ cols: 0, rows: 0, count: 0 });
  });
});

describe('GooeyNav 指示器定位', () => {
  it('按下标取实测左偏移', () => {
    expect(indicatorLeftFor(0, [4, 190])).toBe(4);
    expect(indicatorLeftFor(1, [4, 190])).toBe(190);
  });
  it('越界下标钳制到首尾', () => {
    expect(indicatorLeftFor(-3, [4, 190])).toBe(4);
    expect(indicatorLeftFor(99, [4, 190])).toBe(190);
  });
  it('空偏移数组回 0，未测量时指示器停在原点', () => {
    expect(indicatorLeftFor(0, [])).toBe(0);
    expect(indicatorLeftFor(1, [])).toBe(0);
  });
});

describe('GooeyNav goo 滤镜门控', () => {
  it('细指针且切换中才挂滤镜', () => {
    expect(gooeyShouldFilter(true, true)).toBe(true);
  });
  it('触屏永不挂滤镜，细指针闲置也不挂', () => {
    expect(gooeyShouldFilter(false, true)).toBe(false);
    expect(gooeyShouldFilter(true, false)).toBe(false);
    expect(gooeyShouldFilter(false, false)).toBe(false);
  });
  it('切换窗口为 350ms，与 P6 门控共用', () => {
    expect(GOOEY_SWITCH_MS).toBe(350);
  });
});

describe('IconCloud 球面分布', () => {
  it('生成 n 个单位球点', () => {
    const points = spherePoints(12);
    expect(points).toHaveLength(12);
    for (const p of points) {
      expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(1, 6);
    }
  });
  it('n<=0 回空数组，n=1 回北极点', () => {
    expect(spherePoints(0)).toEqual([]);
    expect(spherePoints(-5)).toEqual([]);
    expect(spherePoints(1)).toEqual([{ x: 0, y: 1, z: 0 }]);
  });
  it('首尾点落在南北极附近（Fibonacci 分布）', () => {
    const points = spherePoints(12);
    expect(points[0].y).toBeCloseTo(1, 6);
    expect(points[11].y).toBeCloseTo(-1, 6);
  });
});

describe('IconCloud 投影', () => {
  it('零旋转时球心前方点投影到圆心且 scale>1', () => {
    const projected = projectPoint({ x: 0, y: 0, z: 1 }, 0, 0, 100, 200, 150);
    expect(projected.x).toBeCloseTo(200, 6);
    expect(projected.y).toBeCloseTo(150, 6);
    expect(projected.z).toBeCloseTo(1, 6);
    expect(projected.scale).toBeCloseTo(1.5, 6);
  });
  it('背面点 scale<1（深度缩小）', () => {
    const projected = projectPoint({ x: 0, y: 0, z: -1 }, 0, 0, 100, 200, 150);
    expect(projected.scale).toBeCloseTo(0.75, 6);
  });
  it('绕 Y 旋转 90° 把 +x 点转到前方', () => {
    const projected = projectPoint({ x: 1, y: 0, z: 0 }, Math.PI / 2, 0, 100, 200, 150);
    expect(projected.x).toBeCloseTo(200, 6);
    expect(projected.z).toBeCloseTo(-1, 6);
  });
  it('半径线性缩放投影偏移', () => {
    const near = projectPoint({ x: 1, y: 0, z: 0 }, 0, 0, 50, 0, 0);
    const far = projectPoint({ x: 1, y: 0, z: 0 }, 0, 0, 100, 0, 0);
    expect(far.x).toBeCloseTo(near.x * 2, 6);
  });
});

describe('IconCloud 旋转帧门控（P3/P6 共存）', () => {
  const base = { visible: true, scrolling: false, now: 1000, switchUntil: 0, documentVisible: true };
  it('全部条件满足才跑旋转帧', () => {
    expect(cloudShouldAnimate(base)).toBe(true);
  });
  it('GooeyNav 切换窗口内暂停，窗口过后恢复', () => {
    expect(cloudShouldAnimate({ ...base, switchUntil: 1350 })).toBe(false);
    expect(cloudShouldAnimate({ ...base, now: 1350, switchUntil: 1350 })).toBe(false);
    expect(cloudShouldAnimate({ ...base, now: 1351, switchUntil: 1350 })).toBe(true);
  });
  it('离屏、滚动、切后台任一成立即暂停', () => {
    expect(cloudShouldAnimate({ ...base, visible: false })).toBe(false);
    expect(cloudShouldAnimate({ ...base, scrolling: true })).toBe(false);
    expect(cloudShouldAnimate({ ...base, documentVisible: false })).toBe(false);
  });
});

describe('IconCloud 点按命中', () => {
  const points = [{ x: 10, y: 10 }, { x: 100, y: 10 }, { x: 105, y: 12 }];
  it('半径内取最近点', () => {
    expect(pickCloudIndex(points, 102, 11, 30)).toBe(1);
    expect(pickCloudIndex(points, 104, 12, 30)).toBe(2);
  });
  it('半径外无命中回 -1，边界上算命中', () => {
    expect(pickCloudIndex(points, 200, 200, 30)).toBe(-1);
    expect(pickCloudIndex(points, 40, 10, 30)).toBe(0);
  });
  it('空点集回 -1', () => {
    expect(pickCloudIndex([], 0, 0, 30)).toBe(-1);
  });
});

describe('IconCloud 入口清单', () => {
  it('12 个内部路由入口，路由互不重复', () => {
    expect(CLOUD_ITEMS).toHaveLength(12);
    const routes = CLOUD_ITEMS.map(item => item.to);
    expect(new Set(routes).size).toBe(12);
    for (const item of CLOUD_ITEMS) {
      expect(item.to.startsWith('/')).toBe(true);
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.glyph.length).toBe(1);
    }
  });
});

describe('P5 AnimatedBeam 光束位移 beamSegmentX', () => {
  it('progress 0→1 线性映射到轨道宽', () => {
    expect(beamSegmentX(0, 200)).toBe(0);
    expect(beamSegmentX(0.5, 200)).toBe(100);
    expect(beamSegmentX(1, 200)).toBe(200);
  });
  it('progress 越界钳制，非法输入回退 0', () => {
    expect(beamSegmentX(-0.5, 200)).toBe(0);
    expect(beamSegmentX(2, 200)).toBe(200);
    expect(beamSegmentX(Number.NaN, 200)).toBe(0);
    expect(beamSegmentX(0.5, 0)).toBe(0);
    expect(beamSegmentX(0.5, -10)).toBe(0);
  });
});

describe('P5 最近未结束活动日期 nextUpcomingLabel', () => {
  const now = new Date('2026-12-06T12:00:00').getTime();
  it('无活动/全已结束/无日期时返回 null', () => {
    expect(nextUpcomingLabel([], now)).toBeNull();
    expect(nextUpcomingLabel([{ event_at: '2026-12-01T10:00:00' }], now)).toBeNull();
    expect(nextUpcomingLabel([{ event_at: null }, {}], now)).toBeNull();
    expect(nextUpcomingLabel([{ event_at: 'not-a-date' }], now)).toBeNull();
  });
  it('取未结束中最早一期，按页面 toLocaleString 格式化', () => {
    const label = nextUpcomingLabel([
      { event_at: '2026-12-20T09:00:00' },
      { event_at: '2026-12-10T14:30:00' },
      { event_at: '2026-12-01T10:00:00' },
    ], now);
    expect(label).toBe(new Date('2026-12-10T14:30:00').toLocaleString());
  });
  it('恰在 now 的活动算未结束（与页面 ended 判定一致）', () => {
    expect(nextUpcomingLabel([{ event_at: '2026-12-06T12:00:00' }], now)).toBe(new Date(now).toLocaleString());
  });
});

describe('P7 ContainerScroll 进度 containerScrollProgress', () => {
  it('scrollY/240 钳制 0..1', () => {
    expect(containerScrollProgress(0)).toBe(0);
    expect(containerScrollProgress(120)).toBe(0.5);
    expect(containerScrollProgress(240)).toBe(1);
    expect(containerScrollProgress(999)).toBe(1);
    expect(containerScrollProgress(-50)).toBe(0);
  });
  it('自定义 span 与非法输入', () => {
    expect(containerScrollProgress(50, 100)).toBe(0.5);
    expect(containerScrollProgress(Number.NaN)).toBe(0);
    expect(containerScrollProgress(100, 0)).toBe(0);
  });
});

describe('P7 ContainerScroll 变换 containerScrollTransform', () => {
  it('progress=1 恒等变换（飞入期保护）', () => {
    expect(containerScrollTransform(1, false)).toBe('rotateX(0deg) scale(1)');
    expect(containerScrollTransform(1, true)).toBe('rotateX(0deg) scale(1)');
  });
  it('progress=0 全幅度：12deg/.94，reduced 减弱为 4deg/.98', () => {
    expect(containerScrollTransform(0, false)).toBe('rotateX(12deg) scale(0.94)');
    expect(containerScrollTransform(0, true)).toBe('rotateX(4deg) scale(0.98)');
  });
  it('中途线性插值，越界钳制', () => {
    expect(containerScrollTransform(0.5, false)).toBe('rotateX(6deg) scale(0.97)');
    expect(containerScrollTransform(2, false)).toBe('rotateX(0deg) scale(1)');
    expect(containerScrollTransform(-1, false)).toBe('rotateX(12deg) scale(0.94)');
  });
});

describe('P4 Magnet 磁吸钳制（接线所用纯函数）', () => {
  it('clampMagnet 钳制 ±max', () => {
    expect(clampMagnet(10, 6)).toBe(6);
    expect(clampMagnet(-10, 6)).toBe(-6);
    expect(clampMagnet(3, 6)).toBe(3);
    expect(clampMagnet(Number.NaN, 6)).toBe(0);
  });
  it('magnetOffset 按 strength 缩放后钳制', () => {
    expect(magnetOffset(8, -8)).toEqual({ x: 2, y: -2 });
    expect(magnetOffset(100, 100)).toEqual({ x: 6, y: 6 });
    expect(magnetOffset(0, 0)).toEqual({ x: 0, y: 0 });
  });
});
