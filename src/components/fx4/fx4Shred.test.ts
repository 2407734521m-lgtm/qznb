import { describe, expect, it } from 'vitest';
import {
  crumpleDurationMs,
  crumpleMotion,
  crumpleWaitMs,
  extractInternalRoutes,
  gooeyBounceScaleAt,
  gooeyMotion,
  isInternalRoute,
  routePreview,
  shredDurationMs,
  shredStripCount,
  shredStripMotion,
  shredWaitMs,
} from './fx4ShredHelpers';

describe('Shredder 碎纸机（310）', () => {
  it('碎纸总时长不超过 600ms，减弱动效更短但不为零', () => {
    expect(shredDurationMs(false)).toBeLessThanOrEqual(600);
    expect(shredDurationMs(true)).toBeLessThan(shredDurationMs(false));
    expect(shredDurationMs(true)).toBeGreaterThan(0);
    expect(shredWaitMs(false)).toBeGreaterThan(shredDurationMs(false));
  });

  it('条数减弱动效略减但仍多条', () => {
    expect(shredStripCount(false)).toBeGreaterThanOrEqual(6);
    expect(shredStripCount(true)).toBeGreaterThanOrEqual(4);
    expect(shredStripCount(true)).toBeLessThanOrEqual(shredStripCount(false));
  });

  it('每条延迟+时长不超过总时长，下落与转角减弱动效收小', () => {
    const count = shredStripCount(false);
    for (let i = 0; i < count; i += 1) {
      const m = shredStripMotion(i, count, false);
      expect(m.delayMs + m.durationMs).toBeLessThanOrEqual(shredDurationMs(false));
      expect(m.fallPx).toBeGreaterThan(0);
      const r = shredStripMotion(i, count, true);
      expect(r.fallPx).toBeLessThan(m.fallPx);
      expect(Math.abs(r.rotateDeg)).toBeLessThan(Math.abs(m.rotateDeg));
      expect(r.delayMs + r.durationMs).toBeLessThanOrEqual(shredDurationMs(true));
    }
  });

  it('条序延迟自左向右递增，越界下标夹紧不崩', () => {
    expect(shredStripMotion(1, 9).delayMs).toBeGreaterThan(shredStripMotion(0, 9).delayMs);
    expect(shredStripMotion(99, 9).delayMs).toBe(shredStripMotion(8, 9).delayMs);
    expect(shredStripMotion(-3, 9).delayMs).toBe(0);
    expect(shredStripMotion(0, 0).durationMs).toBeGreaterThan(0);
  });
});

describe('LinkPreview 站内路由识别（356）', () => {
  it('识别 #/ 形式与裸路径，归一化为站内路由', () => {
    expect(extractInternalRoutes('看这个 #/albums/1 很好看')).toEqual([
      { to: '/albums/1', pathname: '/albums/1', param: '1' },
    ]);
    expect(extractInternalRoutes('去 /events 看看')).toEqual([
      { to: '/events', pathname: '/events', param: '' },
    ]);
    expect(extractInternalRoutes('#/members/abc-123 的主页')).toEqual([
      { to: '/members/abc-123', pathname: '/members/abc-123', param: 'abc-123' },
    ]);
  });

  it('完整 URL 里的 #/ 段只取站内路由，不保留外链', () => {
    const hits = extractInternalRoutes('链接 https://example.com/#/albums/2 点开');
    expect(hits).toEqual([{ to: '/albums/2', pathname: '/albums/2', param: '2' }]);
  });

  it('外链与非白名单路径不生成预览', () => {
    expect(extractInternalRoutes('https://example.com/some/page')).toEqual([]);
    expect(extractInternalRoutes('看 #/admin 后台')).toEqual([]);
    expect(extractInternalRoutes('私聊 #/chat/123')).toEqual([]);
    expect(extractInternalRoutes('随便 #/unknown/path')).toEqual([]);
    expect(extractInternalRoutes('12/06 的作业')).toEqual([]);
    expect(extractInternalRoutes('没有链接的正文')).toEqual([]);
    expect(extractInternalRoutes('')).toEqual([]);
  });

  it('尾部标点剥离、去重、封顶 2 条', () => {
    expect(extractInternalRoutes('去 #/events。')[0]?.to).toBe('/events');
    expect(extractInternalRoutes('（#/greetings）')[0]?.to).toBe('/greetings');
    const dup = extractInternalRoutes('#/events #/events #/events');
    expect(dup).toHaveLength(1);
    const many = extractInternalRoutes('#/events #/greetings #/albums #/home');
    expect(many).toHaveLength(2);
    expect(many.map(h => h.to)).toEqual(['/events', '/greetings']);
    expect(extractInternalRoutes('#/events #/greetings', 1)).toHaveLength(1);
    expect(extractInternalRoutes('#/events', 0)).toEqual([]);
  });

  it('query 保留在跳转目标里，白名单按 pathname 判定', () => {
    const hits = extractInternalRoutes('#/feed?tab=albums');
    expect(hits[0]?.to).toBe('/feed?tab=albums');
    expect(isInternalRoute('/feed?tab=albums')).toBe(true);
  });

  it('isInternalRoute 白名单边界', () => {
    expect(isInternalRoute('/members/abc')).toBe(true);
    expect(isInternalRoute('/members')).toBe(false);
    expect(isInternalRoute('/albums')).toBe(true);
    expect(isInternalRoute('/albums/1/extra')).toBe(false);
    expect(isInternalRoute('/')).toBe(false);
    expect(isInternalRoute('')).toBe(false);
  });
});

describe('LinkPreview 预览映射（356）', () => {
  it('成员有映射显示真名，无映射用通用文案', () => {
    const hit = { to: '/members/u1', pathname: '/members/u1', param: 'u1' };
    expect(routePreview(hit, { memberNames: { u1: '小陈' } }).title).toBe('小陈 的主页');
    expect(routePreview(hit, {}).title).toBe('同学主页');
    expect(routePreview(hit, { memberNames: { u1: '  ' } }).title).toBe('同学主页');
  });

  it('相册有映射显示真名，无映射用通用文案；相册列表单独文案', () => {
    const hit = { to: '/albums/3', pathname: '/albums/3', param: '3' };
    expect(routePreview(hit, { albumNames: { 3: '运动会' } }).title).toBe('运动会');
    expect(routePreview(hit, {}).title).toBe('班级相册');
    expect(routePreview({ to: '/albums', pathname: '/albums', param: '' }, {}).title).toBe('全部相册');
  });

  it('固定路由映射到对应标题与图标', () => {
    expect(routePreview({ to: '/events', pathname: '/events', param: '' }).icon).toBe('calendar');
    expect(routePreview({ to: '/greetings', pathname: '/greetings', param: '' }).title).toBe('留言祝福墙');
    expect(routePreview({ to: '/home', pathname: '/home', param: '' }).title).toContain('Class Memory');
    expect(routePreview({ to: '/feed', pathname: '/feed', param: '' }).icon).toBe('feed');
  });
});

describe('PaperCrumple 纸团揉皱（311）', () => {
  it('揉皱时长合理，等待时长覆盖动画', () => {
    expect(crumpleDurationMs(false)).toBeGreaterThan(0);
    expect(crumpleDurationMs(true)).toBeLessThan(crumpleDurationMs(false));
    expect(crumpleWaitMs(false)).toBeGreaterThan(crumpleDurationMs(false));
  });

  it('先揉成团再滚走：中段缩放大于终态，终态有位移与转角', () => {
    const m = crumpleMotion(false);
    expect(m.midScale).toBeLessThan(1);
    expect(m.endScale).toBeLessThan(m.midScale);
    expect(m.travelXPx).toBeGreaterThan(0);
    expect(Math.abs(m.endRotateDeg)).toBeGreaterThan(Math.abs(m.midRotateDeg));
  });

  it('减弱动效幅度收小但仍揉皱滚走（不静止）', () => {
    const full = crumpleMotion(false);
    const reduced = crumpleMotion(true);
    expect(reduced.endScale).toBeGreaterThan(full.endScale);
    expect(reduced.endScale).toBeLessThan(1);
    expect(reduced.travelXPx).toBeLessThan(full.travelXPx);
    expect(reduced.travelXPx).toBeGreaterThan(0);
    expect(Math.abs(reduced.endRotateDeg)).toBeLessThan(Math.abs(full.endRotateDeg));
    expect(reduced.durationMs).toBeLessThan(full.durationMs);
  });
});

describe('GooeyInput 果冻输入（355）', () => {
  it('聚焦放大、输入横拉纵压，减弱动效幅度减半', () => {
    const full = gooeyMotion(false);
    expect(full.focusScale).toBeGreaterThan(1);
    expect(full.typingScaleX).toBeGreaterThan(1);
    expect(full.typingScaleY).toBeLessThan(1);
    const reduced = gooeyMotion(true);
    expect(reduced.focusScale).toBeGreaterThan(1);
    expect(reduced.focusScale).toBeLessThan(full.focusScale);
    expect(reduced.typingScaleX).toBeLessThan(full.typingScaleX);
    expect(reduced.bounceMs).toBeLessThan(full.bounceMs);
  });

  it('回弹起止为 1，中途先下压后过冲', () => {
    expect(gooeyBounceScaleAt(0)).toBe(1);
    expect(gooeyBounceScaleAt(1)).toBe(1);
    expect(gooeyBounceScaleAt(0.3)).toBeLessThan(1);
    expect(gooeyBounceScaleAt(0.58)).toBeGreaterThan(1);
    expect(gooeyBounceScaleAt(-1)).toBe(1);
    expect(gooeyBounceScaleAt(2)).toBe(1);
    expect(gooeyBounceScaleAt(Number.NaN)).toBe(1);
  });
});
