import { describe, expect, it } from 'vitest';
import { qrModules, qrSvg } from './qrCode';

describe('qrCode', () => {
  it('同一文本每次编出的矩阵相同', () => {
    const a = qrModules('https://qianzhi.pw/#/auth/qr-approve?req=11111111-1111-4111-8111-111111111111');
    const b = qrModules('https://qianzhi.pw/#/auth/qr-approve?req=11111111-1111-4111-8111-111111111111');
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(21);
    expect(a.length).toBe(a[0].length);
  });

  it('左上角定位图案是 7x7 的实心方框（QR 结构自检）', () => {
    const m = qrModules('hello');
    // 定位图案：外圈 7x7 全黑边、中间 3x3 黑块，(1..5,1..5) 内圈白。
    for (let i = 0; i < 7; i++) {
      expect(m[0][i]).toBe(true);
      expect(m[6][i]).toBe(true);
      expect(m[i][0]).toBe(true);
      expect(m[i][6]).toBe(true);
    }
    expect(m[3][3]).toBe(true);
    expect(m[1][1]).toBe(false);
    expect(m[1][5]).toBe(false);
    expect(m[5][1]).toBe(false);
  });

  it('SVG 是白底黑块、viewBox 含 4 格留白、文本不进标记', () => {
    const svg = qrSvg('https://example.test/<script>');
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('fill="#111111"');
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('https://example.test');
    const viewBox = svg.match(/viewBox="0 0 (\d+) \1"/);
    expect(viewBox).not.toBe(null);
    expect(Number(viewBox![1])).toBe(qrModules('https://example.test/<script>').length + 8);
  });
});
