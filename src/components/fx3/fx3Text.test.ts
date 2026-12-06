import { describe, expect, it } from 'vitest';
import { applyEasing, countUpValue, formatCount } from './CountUp';
import { fallingDelay, fallingRotation, splitChars } from './FallingText';
import { scrollFloatOffset } from './ScrollFloat';
import { splitWords, splitWordTokens, wordDelay } from './TextGenerateEffect';
import { shinyDuration, shinyGradient } from './AnimatedShinyText';
import { boxRevealDuration, boxRevealPhase } from './BoxReveal';

describe('CountUp 助手（110）', () => {
  it('缓动端点恒为 0 与 1，越界进度被钳制', () => {
    for (const easing of ['linear', 'easeOutCubic', 'easeInOutCubic', 'easeOutExpo'] as const) {
      expect(applyEasing(0, easing)).toBe(0);
      expect(applyEasing(1, easing)).toBe(1);
      expect(applyEasing(-2, easing)).toBe(0);
      expect(applyEasing(3, easing)).toBe(1);
    }
  });

  it('easeOutCubic 前快后慢，中点过半', () => {
    expect(applyEasing(0.5, 'easeOutCubic')).toBeCloseTo(0.875);
    expect(applyEasing(0.5, 'linear')).toBe(0.5);
    expect(applyEasing(0.5, 'easeInOutCubic')).toBeCloseTo(0.5);
  });

  it('countUpValue 在 from/to 间插值，支持倒数', () => {
    expect(countUpValue(0, 0, 100)).toBe(0);
    expect(countUpValue(1, 0, 100)).toBe(100);
    expect(countUpValue(0.5, 0, 100, 'linear')).toBe(50);
    expect(countUpValue(0.5, 100, 0, 'linear')).toBe(50);
    expect(countUpValue(1, 100, 0)).toBe(0);
  });

  it('formatCount 处理小数位/千分位/前后缀', () => {
    expect(formatCount(1234)).toBe('1,234');
    expect(formatCount(3.14159, { decimals: 2 })).toBe('3.14');
    expect(formatCount(12, { suffix: ' 人' })).toBe('12 人');
    expect(formatCount(88, { prefix: '¥', decimals: 1 })).toBe('¥88.0');
    expect(formatCount(5, { decimals: -3 })).toBe('5');
  });
});

describe('FallingText 助手（111）', () => {
  it('splitChars 按字切分，含代理对字符不拆碎', () => {
    expect(splitChars('表白墙')).toEqual(['表', '白', '墙']);
    expect(splitChars('a😀b')).toEqual(['a', '😀', 'b']);
    expect(splitChars('')).toEqual([]);
  });

  it('fallingRotation 确定性生成且落在 [-13, 13]', () => {
    for (let i = 0; i < 40; i += 1) {
      const deg = fallingRotation(i);
      expect(deg).toBeGreaterThanOrEqual(-13);
      expect(deg).toBeLessThanOrEqual(13);
      expect(fallingRotation(i)).toBe(deg);
    }
    expect(fallingRotation(-5)).toBe(fallingRotation(0));
  });

  it('fallingDelay 随序号递增，负序号按 0', () => {
    expect(fallingDelay(0)).toBe(0);
    expect(fallingDelay(3)).toBeCloseTo(0.135);
    expect(fallingDelay(-2)).toBe(0);
    expect(fallingDelay(2, 0.1)).toBeCloseTo(0.2);
  });
});

describe('ScrollFloat 助手（114）', () => {
  it('元素居中时归位且最清晰', () => {
    const { y, opacity } = scrollFloatOffset(350, 100, 800);
    expect(y).toBe(0);
    expect(opacity).toBe(1);
  });

  it('元素在视口下缘时下移并变淡，上缘时上移', () => {
    const bottom = scrollFloatOffset(750, 100, 800);
    expect(bottom.y).toBeGreaterThan(0);
    expect(bottom.opacity).toBeLessThan(1);
    expect(bottom.opacity).toBeGreaterThanOrEqual(0.62);
    const top = scrollFloatOffset(-50, 100, 800);
    expect(top.y).toBeLessThan(0);
  });

  it('振幅与透明度下限可调，视口高度异常时安全归位', () => {
    expect(scrollFloatOffset(750, 100, 800, { amplitude: 4 }).y).toBeCloseTo(4);
    expect(scrollFloatOffset(750, 100, 800, { minOpacity: 0.88 }).opacity).toBeGreaterThanOrEqual(0.88);
    expect(scrollFloatOffset(100, 50, 0)).toEqual({ y: 0, opacity: 1 });
  });
});

describe('TextGenerateEffect 助手（125）', () => {
  it('splitWords：汉字逐字、英文按词', () => {
    expect(splitWords('欢迎来到 Class Memory')).toEqual(['欢', '迎', '来', '到', 'Class', 'Memory']);
    expect(splitWords('你好，世界')).toEqual(['你', '好', '，', '世', '界']);
    expect(splitWords('')).toEqual([]);
    expect(splitWords('  ')).toEqual([]);
  });

  it('splitWordTokens 保留空格位置', () => {
    const tokens = splitWordTokens('欢迎来到 Class Memory');
    expect(tokens[0]).toEqual({ text: '欢', spaceBefore: false });
    expect(tokens[4]).toEqual({ text: 'Class', spaceBefore: true });
    expect(tokens[5]).toEqual({ text: 'Memory', spaceBefore: true });
  });

  it('wordDelay 递增并封顶', () => {
    expect(wordDelay(0)).toBe(0);
    expect(wordDelay(2)).toBeCloseTo(0.18);
    expect(wordDelay(100)).toBe(2.2);
    expect(wordDelay(-1)).toBe(0);
  });
});

describe('AnimatedShinyText 助手（126）', () => {
  it('shinyGradient 生成 110deg 三段渐变', () => {
    expect(shinyGradient('#8c96a4', '#ffffff')).toBe(
      'linear-gradient(110deg, #8c96a4 35%, #ffffff 50%, #8c96a4 65%)',
    );
  });

  it('shinyDuration 钳制在 [1.2, 12]，异常值回落默认', () => {
    expect(shinyDuration(3.6)).toBe(3.6);
    expect(shinyDuration(0.2)).toBe(1.2);
    expect(shinyDuration(99)).toBe(12);
    expect(shinyDuration(Number.NaN)).toBe(3.6);
  });
});

describe('BoxReveal 助手（128）', () => {
  it('三阶段：扫入盖满、停留、退去揭字', () => {
    const start = boxRevealPhase(0);
    expect(start.scaleX).toBe(0);
    expect(start.origin).toBe('left');
    expect(start.textOpacity).toBe(0);

    const hold = boxRevealPhase(0.5);
    expect(hold.scaleX).toBe(1);
    expect(hold.textOpacity).toBe(0);

    const end = boxRevealPhase(1);
    expect(end.scaleX).toBe(0);
    expect(end.origin).toBe('right');
    expect(end.textOpacity).toBe(1);
    expect(end.textY).toBe(0);
  });

  it('退去阶段文字渐显、位移回收，进度越界被钳制', () => {
    const mid = boxRevealPhase(0.775);
    expect(mid.origin).toBe('right');
    expect(mid.textOpacity).toBeGreaterThan(0);
    expect(mid.textOpacity).toBeLessThan(1);
    expect(mid.textY).toBeLessThan(6);
    expect(boxRevealPhase(-1).scaleX).toBe(0);
    expect(boxRevealPhase(2).textOpacity).toBe(1);
  });

  it('减动效时时长缩短但不为零', () => {
    expect(boxRevealDuration(false)).toBe(0.95);
    expect(boxRevealDuration(true)).toBe(0.45);
    expect(boxRevealDuration(true)).toBeGreaterThan(0);
  });
});
