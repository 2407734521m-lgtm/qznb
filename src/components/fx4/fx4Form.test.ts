import { describe, expect, it } from 'vitest';
import {
  backspaceCode,
  bellSlashMs,
  bellSwingDeg,
  bellWaveDelayMs,
  checkboxBouncePeak,
  checkboxDrawMs,
  codeDigits,
  codeFilledCount,
  distributeCodeText,
  inputGlowMs,
  inputGlowTone,
  isCodeComplete,
  isCodeErrorMessage,
  nextEmptySlot,
} from './fx4FormHelpers';

describe('codeDigits（拆格）', () => {
  it('逐格拆分，缺位补空', () => {
    expect(codeDigits('123', 6)).toEqual(['1', '2', '3', '', '', '']);
    expect(codeDigits('', 6)).toEqual(['', '', '', '', '', '']);
  });

  it('剔除非数字并截断超长', () => {
    expect(codeDigits('12a34 56', 6)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(codeDigits('12345678', 6)).toEqual(['1', '2', '3', '4', '5', '6']);
  });
});

describe('distributeCodeText（粘贴整串分发）', () => {
  it('整串粘贴从第一格逐格分发，焦点停末格', () => {
    const r = distributeCodeText(['', '', '', '', '', ''], 0, '483920', 6);
    expect(r.value).toBe('483920');
    expect(r.nextFocus).toBe(5);
  });

  it('从中间格写入只覆盖其后格位', () => {
    const r = distributeCodeText(['1', '2', '', '', '', ''], 2, '34', 6);
    expect(r.value).toBe('1234');
    expect(r.nextFocus).toBe(4);
  });

  it('粘贴带空格/文字只取数字', () => {
    const r = distributeCodeText(['', '', '', '', '', ''], 0, '验证码 66 7788', 6);
    expect(r.value).toBe('667788');
  });

  it('单格输入跳下一格', () => {
    const r = distributeCodeText(['', '', '', '', '', ''], 0, '7', 6);
    expect(r.value).toBe('7');
    expect(r.nextFocus).toBe(1);
  });

  it('无数字时清空当前格且焦点不动', () => {
    const r = distributeCodeText(['1', '2', '3', '', '', ''], 1, '', 6);
    expect(r.value).toBe('13');
    expect(r.nextFocus).toBe(1);
  });

  it('超长分发截断到格数', () => {
    const r = distributeCodeText(['', '', '', '', '', ''], 4, '9999', 6);
    expect(r.value).toBe('99');
    expect(r.digits).toEqual(['', '', '', '', '9', '9']);
    expect(r.nextFocus).toBe(5);
  });
});

describe('backspaceCode（退格）', () => {
  it('当前格有数字先清当前格，焦点不动', () => {
    const r = backspaceCode(['1', '2', '3', '', '', ''], 2, 6);
    expect(r.value).toBe('12');
    expect(r.nextFocus).toBe(2);
  });

  it('当前格为空清上一格并退回', () => {
    const r = backspaceCode(['1', '2', '', '', '', ''], 2, 6);
    expect(r.value).toBe('1');
    expect(r.nextFocus).toBe(1);
  });

  it('第一格为空退格无副作用', () => {
    const r = backspaceCode(['', '', '', '', '', ''], 0, 6);
    expect(r.value).toBe('');
    expect(r.nextFocus).toBe(0);
  });
});

describe('isCodeComplete / codeFilledCount / nextEmptySlot（填满判定）', () => {
  it('填满才算 complete', () => {
    expect(isCodeComplete('123456', 6)).toBe(true);
    expect(isCodeComplete('12345', 6)).toBe(false);
    expect(isCodeComplete('', 6)).toBe(false);
  });

  it('填数只数数字且夹紧', () => {
    expect(codeFilledCount('12a3', 6)).toBe(3);
    expect(codeFilledCount('12345678', 6)).toBe(6);
  });

  it('下一个空格：未满指空格，填满停末格', () => {
    expect(nextEmptySlot('12', 6)).toBe(2);
    expect(nextEmptySlot('123456', 6)).toBe(5);
    expect(nextEmptySlot('', 6)).toBe(0);
  });
});

describe('isCodeErrorMessage（代码槽错误态判定）', () => {
  it('验证码/动态码类错误亮红', () => {
    expect(isCodeErrorMessage('验证码不正确或已过期，请核对后重试')).toBe(true);
    expect(isCodeErrorMessage('请输入身份验证器上的 6 位动态码')).toBe(true);
  });

  it('其他错误不误亮代码槽', () => {
    expect(isCodeErrorMessage('两次输入的密码不一致')).toBe(false);
    expect(isCodeErrorMessage('')).toBe(false);
  });
});

describe('checkboxBouncePeak / checkboxDrawMs（弹跳复选）', () => {
  it('正常峰值 1.18，减动效减弱到 1.06 不静止', () => {
    expect(checkboxBouncePeak(false)).toBe(1.18);
    expect(checkboxBouncePeak(true)).toBe(1.06);
  });

  it('描画时长：勾选 280、取消 160、减动效 90', () => {
    expect(checkboxDrawMs(true, false)).toBe(280);
    expect(checkboxDrawMs(false, false)).toBe(160);
    expect(checkboxDrawMs(true, true)).toBe(90);
  });
});

describe('inputGlowTone / inputGlowMs（发光输入）', () => {
  it('有错误红光优先，无错误冷色', () => {
    expect(inputGlowTone(true)).toBe('error');
    expect(inputGlowTone(false)).toBe('cool');
  });

  it('过渡时长：正常 240，减动效 90', () => {
    expect(inputGlowMs(false)).toBe(240);
    expect(inputGlowMs(true)).toBe(90);
  });
});

describe('bellSwingDeg / bellWaveDelayMs / bellSlashMs（铃铛开关）', () => {
  it('摇摆角度：正常 16°，减动效 5°', () => {
    expect(bellSwingDeg(false)).toBe(16);
    expect(bellSwingDeg(true)).toBe(5);
  });

  it('声波两圈依次扩散，减动效间隔缩短', () => {
    expect(bellWaveDelayMs(0, false)).toBe(0);
    expect(bellWaveDelayMs(1, false)).toBe(140);
    expect(bellWaveDelayMs(1, true)).toBe(60);
    expect(bellWaveDelayMs(-2, false)).toBe(0);
  });

  it('斜线时长：关时画出 260、开时收回 140、减动效 80', () => {
    expect(bellSlashMs(false, false)).toBe(260);
    expect(bellSlashMs(true, false)).toBe(140);
    expect(bellSlashMs(false, true)).toBe(80);
  });
});
