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
const wallpaperCss: string = readFileSync(new URL('../../styles-wallpaper-material.css', import.meta.url), 'utf8');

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

  it('Dock 固定之前的白色，不随壁纸/深色变色（用户 2026-12-12 指令）', () => {
    // 组件内无深色文字切换，恒深色文字 + 浅色选中底片
    expect(dock).not.toContain('@media (prefers-color-scheme: dark)');
    expect(dock).toContain('color: rgba(44, 62, 80, .94)');
    expect(dock).toContain('.qz-floating-dock-pill-bg');
    // 玻璃深色切换豁免 Dock（三处：主规则/不支持模糊/减少透明度）
    expect(glass.match(/\.fx-glass:not\(\.qz-floating-dock\)/g)).toHaveLength(3);
    expect(glass).toContain('--fx-glass-bg: linear-gradient(145deg, rgba(255, 255, 255, .86), rgba(244, 248, 254, .72))');
    // 壁纸适配层不再覆盖 Dock
    expect(wallpaperCss).not.toContain('data-wallpaper-active="1"] .qz-floating-dock');
    expect(wallpaperCss).not.toContain('--wp-dock-glass');
  });
});

describe('私信不取壁纸色（用户 2026-12-13 指令：私信列表与会话页保持冷调清透默认白底蓝按钮）', () => {

  it('列表页与会话页都在复位作用域内，--wp-* 钉回冷色默认', () => {
    expect(wallpaperCss).toContain('.inbox-shell');
    expect(wallpaperCss).toContain('--wp-accent: #007aff');
    expect(wallpaperCss).toContain('--wp-surface: #ffffff');
    expect(wallpaperCss).toContain('--wp-surface-strong: #f0f2f5');
  });

  it('私信两页的壳在壁纸激活时保持白底（骨架与透明间隙不透壁纸色）', () => {
    expect(wallpaperCss).toContain('.wrap.chat-shell');
    expect(wallpaperCss).toContain('.wrap.inbox-shell');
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
    expect(surface).toContain('stopColor="#232936" stopOpacity="0.95"');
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
