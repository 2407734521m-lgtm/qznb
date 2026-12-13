import { describe, expect, it } from 'vitest';

// CSS 的 ?raw 在 vitest 里回空串，改用 node fs 读（vitest 在 node 环境跑；
// 本仓 tsc 没装 node 类型，故对这一行忽略类型检查）。同 fxBatch3.test.ts 惯例。
// @ts-ignore
import { readFileSync } from 'node:fs';
const css: string = readFileSync(new URL('./fx6-icons.css', import.meta.url), 'utf8');

describe('fx6-icons.css 减动效', () => {
  it('含 prefers-reduced-motion 媒体查询，旋转/位移压成淡入淡出、对勾静态描完', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('fx6-soft-pulse');
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*\.fx6-check-path[\s\S]*?stroke-dashoffset:\s*0/);
  });

  it('只动 transform/opacity：无 backdrop-filter、无 !important', () => {
    expect(css).not.toContain('backdrop-filter');
    expect(css).not.toContain('!important');
  });
});
