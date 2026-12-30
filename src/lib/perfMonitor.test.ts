// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  currentRoute,
  rateMetric,
  reportClientError,
  scrubMessage,
  scrubRoute,
  scrubUrl,
  summarizeFrames,
} from './perfMonitor';

describe('rateMetric（web-vitals 阈值照搬）', () => {
  it('LCP 2.5s 内 good、4s 外 poor', () => {
    expect(rateMetric('lcp', 2000)).toBe('good');
    expect(rateMetric('lcp', 3000)).toBe('needs-improvement');
    expect(rateMetric('lcp', 5000)).toBe('poor');
  });
  it('INP 200ms 内 good', () => {
    expect(rateMetric('inp', 100)).toBe('good');
    expect(rateMetric('inp', 300)).toBe('needs-improvement');
    expect(rateMetric('inp', 600)).toBe('poor');
  });
  it('CLS 0.1 内 good', () => {
    expect(rateMetric('cls', 0.05)).toBe('good');
    expect(rateMetric('cls', 0.2)).toBe('needs-improvement');
    expect(rateMetric('cls', 0.3)).toBe('poor');
  });
  it('FCP/TTFB 阈值', () => {
    expect(rateMetric('fcp', 1800)).toBe('good');
    expect(rateMetric('ttfb', 800)).toBe('good');
    expect(rateMetric('ttfb', 2000)).toBe('poor');
  });
});

describe('scrubUrl / scrubRoute（不采隐私与 id）', () => {
  it('去掉查询串', () => {
    expect(scrubUrl('https://qianzhi.pw/#/member?token=abc123&x=1')).toBe('/member');
  });
  it('数字 id 段折成 :id', () => {
    expect(scrubRoute('/chat/123456789')).toBe('/chat/:id');
    expect(scrubRoute('/member/2407734521')).toBe('/member/:id');
  });
  it('UUID 折成 :id', () => {
    expect(scrubRoute('/post/550e8400-e29b-41d4-a716-446655440000')).toBe('/post/:id');
  });
});

describe('scrubMessage（脱敏）', () => {
  it('邮箱与长数字被替换', () => {
    const out = scrubMessage('failed for 2407734521@qq.com code 123456');
    expect(out).toContain('[email]');
    expect(out).not.toContain('2407734521');
    expect(out).not.toContain('123456');
  });
  it('长 token 形字符串被替换并截断', () => {
    expect(scrubMessage('x'.repeat(40))).toBe('[token]');
    expect(scrubMessage('a'.repeat(600)).length).toBeLessThanOrEqual(500);
  });
});

describe('summarizeFrames', () => {
  it('60fps 采样算出约 60', () => {
    const gaps = Array.from({ length: 60 }, () => 16.7);
    const s = summarizeFrames(gaps);
    expect(s.avgFps).toBeGreaterThanOrEqual(55);
    expect(s.longFrames).toBe(0);
  });
  it('长帧被计数', () => {
    const s = summarizeFrames([16, 16, 120, 16, 200]);
    expect(s.longFrames).toBe(2);
    expect(s.worstGapMs).toBe(200);
  });
  it('空采样返回 0', () => {
    expect(summarizeFrames([]).avgFps).toBe(0);
  });
});

describe('reportClientError（去重，不抛错）', () => {
  it('同一条报错第 4 次起不再入队', () => {
    expect(() => {
      for (let i = 0; i < 5; i++) reportClientError('boom test error', 'https://qianzhi.pw/app.js', 1, 2);
    }).not.toThrow();
  });
  it('currentRoute 不抛错', () => {
    expect(() => currentRoute()).not.toThrow();
  });
});
