import { describe, expect, it } from 'vitest';
import { qianzhiIslandMetrics } from '../../lib/island/qianzhi-metrics';
import dock from '../FloatingDock.tsx?raw';
import surface from '../../lib/island/surface.tsx?raw';

// CSS 的 ?raw 在 vitest 里回空串，改用 node fs 读（vitest 在 node 环境跑；
// 本仓 tsc 没装 node 类型，故对这一行忽略类型检查）。
// @ts-ignore
import { readFileSync } from 'node:fs';
const glass: string = readFileSync(new URL('./glass.css', import.meta.url), 'utf8');
const islandCss: string = readFileSync(new URL('../MusicIsland.css', import.meta.url), 'utf8');

describe('液态玻璃 token（效果 16，对齐 #927）', () => {

  it('浅玻璃数值与 #927 强玻璃一致', () => {
    expect(glass).toContain('linear-gradient(145deg, rgba(255, 255, 255, .86), rgba(244, 248, 254, .72))');
    expect(glass).toContain('--fx-glass-blur: 24px');
    expect(glass).toContain('--fx-glass-sat: 1.48');
    expect(glass).toContain('inset 0 1px 0 #ffffff');
  });

  it('深玻璃与岛玻璃档齐全', () => {
    expect(glass).toContain('.fx-glass-dark');
    expect(glass).toContain('--fx-island-glass-blur: 20px');
    expect(glass).toContain('--fx-island-glass-sat: 1.4');
  });

  it('减少透明度与不支持 backdrop-filter 时实色回退', () => {
    expect(glass).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(glass).toContain('background: rgba(248, 251, 255, .98)');
    expect(glass).toContain('@supports not ((backdrop-filter: blur(1px))');
  });
});

describe('FloatingDock 玻璃材质（几何与交互不动）', () => {

  it('胶囊走共享 .fx-glass，不引 liquid-glass-react', () => {
    expect(dock).toContain('qz-floating-dock fx-glass');
    expect(dock).toContain("import './fx/glass.css'");
    expect(dock).not.toContain("from 'liquid-glass-react'");
    expect(dock).not.toContain('backdropFilter');
  });

  it('几何常量与改版前一致（防整条偏移）', () => {
    expect(dock).toContain("width: 'min(360px, calc(100vw - 24px))'");
    expect(dock).toContain('height: 56');
    expect(dock).toContain("bottom: 'calc(16px + env(safe-area-inset-bottom))'");
    expect(dock).toContain("margin: '0 auto'");
    expect(dock).not.toContain('translate(-50%');
  });

  it('深色配对文字色在组件样式里', () => {
    expect(dock).toContain('@media (prefers-color-scheme: dark)');
    expect(dock).toContain('.qz-floating-dock-pill-bg');
  });
});

describe('灵动岛玻璃材质（度量红线不动）', () => {

  it('展开卡上限仍为 248（音乐 bridge 检查 ≥240）', () => {
    expect(qianzhiIslandMetrics.expanded.maxHeight).toBe(248);
  });

  it('样式表无 420ms 字面量', () => {
    expect(islandCss).not.toContain('420ms');
  });

  it('形状填充走深玻璃渐变，传感器保持纯黑', () => {
    expect(surface).toContain('stopColor="#232936" stopOpacity="0.60"');
    expect(surface).toContain('fill={`url(#${filterId}-glass)`}');
    expect(surface).toContain('data-islandcn-sensor');
  });

  it('玻璃 backdrop 层在裁剪内容内且有回退', () => {
    expect(surface).toContain('className="qz-island-glass"');
    expect(islandCss).toContain('.qz-island-glass');
    expect(islandCss).toContain('blur(var(--fx-island-glass-blur)) saturate(var(--fx-island-glass-sat))');
    expect(islandCss).toContain('background: var(--fx-island-glass-solid)');
  });
});
