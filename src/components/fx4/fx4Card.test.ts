import { describe, expect, it } from 'vitest';
import {
  FLIP_DURATION_MS,
  FLIP_DURATION_REDUCED_MS,
  FOLDER_ENTRANCE_MAX_DELAY_MS,
  FOLDER_FLOAT_AMP_PX,
  FOLDER_FLOAT_AMP_REDUCED_PX,
  SUBSCRIBE_BELL_SWING_DEG,
  SUBSCRIBE_BELL_SWING_REDUCED_DEG,
  TEAR_COMPLETE_THRESHOLD,
  bellSwingDeg,
  flipBackText,
  flipDurationMs,
  flipFaceAriaHidden,
  flipHintLabel,
  flipRotateYDeg,
  folderEntranceDelayMs,
  folderFloatAmplitudePx,
  folderFloatDelayMs,
  folderFloatDurationMs,
  folderPressScale,
  shouldCompleteTear,
  subscribeAriaLabel,
  subscribeLabel,
  subscribePhase,
  subscribePressScale,
  tearDetailOpacity,
  tearProgressFromDrag,
  tearStubMotion,
  ticketFieldLabel,
  ticketStatusLabel,
} from './fx4CardHelpers';

describe('subscribePhase / subscribeLabel（280 订阅按钮形态）', () => {
  it('处理中优先于已报名', () => {
    expect(subscribePhase(true, true)).toBe('busy');
    expect(subscribePhase(false, true)).toBe('busy');
    expect(subscribePhase(true, false)).toBe('joined');
    expect(subscribePhase(false, false)).toBe('idle');
  });

  it('文案与原按钮一致', () => {
    expect(subscribeLabel('idle')).toBe('报名参加');
    expect(subscribeLabel('busy')).toBe('处理中…');
    expect(subscribeLabel('joined')).toBe('已报名');
  });

  it('无障碍名说清已报名点按是取消', () => {
    expect(subscribeAriaLabel('joined')).toContain('取消报名');
    expect(subscribeAriaLabel('joined', true)).toContain('已签到');
    expect(subscribeAriaLabel('idle')).toContain('报名参加');
    expect(subscribeAriaLabel('busy')).toContain('处理');
  });
});

describe('bellSwingDeg / subscribePressScale（280 铃铛摆动与按压）', () => {
  it('摆动起止回 0、幅度不超上限', () => {
    expect(bellSwingDeg(0)).toBe(0);
    expect(bellSwingDeg(1)).toBe(0);
    for (let p = 0; p <= 1; p += 0.05) {
      expect(Math.abs(bellSwingDeg(p))).toBeLessThanOrEqual(SUBSCRIBE_BELL_SWING_DEG);
      expect(Math.abs(bellSwingDeg(p, true))).toBeLessThanOrEqual(SUBSCRIBE_BELL_SWING_REDUCED_DEG);
    }
  });

  it('摆动方向交替（阻尼正弦）', () => {
    expect(bellSwingDeg(1 / 6)).toBeGreaterThan(0);
    expect(bellSwingDeg(0.5)).toBeLessThan(0);
  });

  it('减弱动效只减弱幅度不静止', () => {
    expect(Math.abs(bellSwingDeg(1 / 6, true))).toBeGreaterThan(0);
    expect(Math.abs(bellSwingDeg(1 / 6, true))).toBeLessThan(Math.abs(bellSwingDeg(1 / 6)));
    expect(subscribePressScale(true, true)).toBeGreaterThan(subscribePressScale(true));
    expect(subscribePressScale(false)).toBe(1);
  });

  it('进度越界夹紧', () => {
    expect(bellSwingDeg(-1)).toBe(0);
    expect(bellSwingDeg(2)).toBe(0);
    expect(bellSwingDeg(Number.NaN)).toBe(0);
  });
});

describe('tearProgressFromDrag / shouldCompleteTear（312 撕票判定）', () => {
  it('按轨道宽度换算并夹紧', () => {
    expect(tearProgressFromDrag(50, 100)).toBe(0.5);
    expect(tearProgressFromDrag(150, 100)).toBe(1);
    expect(tearProgressFromDrag(-20, 100)).toBe(0);
    expect(tearProgressFromDrag(10, 0)).toBe(0);
    expect(tearProgressFromDrag(Number.NaN, 100)).toBe(0);
  });

  it('进度过阈值完成，未过且慢速回弹', () => {
    expect(shouldCompleteTear(TEAR_COMPLETE_THRESHOLD)).toBe(true);
    expect(shouldCompleteTear(0.9)).toBe(true);
    expect(shouldCompleteTear(0.2, 0.1)).toBe(false);
    expect(shouldCompleteTear(0)).toBe(false);
  });

  it('快速甩动可补完成，但几乎没拖动时不误触', () => {
    expect(shouldCompleteTear(0.2, 0.8)).toBe(true);
    expect(shouldCompleteTear(0.03, 2)).toBe(false);
    expect(shouldCompleteTear(0.2, Number.NaN)).toBe(false);
  });
});

describe('tearStubMotion / tearDetailOpacity（312 票根位移与详情显现）', () => {
  it('未撕时票根原位全显，撕完离场透明', () => {
    expect(tearStubMotion(0)).toEqual({ translateXPct: 0, rotateDeg: 0, opacity: 1 });
    const done = tearStubMotion(1);
    expect(done.translateXPct).toBeGreaterThan(100);
    expect(done.opacity).toBe(0);
  });

  it('位移与转角随进度单调增长', () => {
    expect(tearStubMotion(0.5).translateXPct).toBeGreaterThan(tearStubMotion(0.2).translateXPct);
    expect(tearStubMotion(0.5).rotateDeg).toBeGreaterThan(tearStubMotion(0.2).rotateDeg);
    expect(tearStubMotion(0.5).opacity).toBe(1);
    expect(tearStubMotion(0.8).opacity).toBeLessThan(1);
  });

  it('减弱动效转角收小、横移不变', () => {
    expect(tearStubMotion(1, true).rotateDeg).toBeLessThan(tearStubMotion(1).rotateDeg);
    expect(tearStubMotion(1, true).translateXPct).toBe(tearStubMotion(1).translateXPct);
  });

  it('详情前 15% 不露、75% 后全显', () => {
    expect(tearDetailOpacity(0)).toBe(0);
    expect(tearDetailOpacity(0.15)).toBe(0);
    expect(tearDetailOpacity(0.45)).toBeCloseTo(0.5);
    expect(tearDetailOpacity(0.75)).toBe(1);
    expect(tearDetailOpacity(1)).toBe(1);
  });
});

describe('ticketStatusLabel / ticketFieldLabel（312 票面文案）', () => {
  it('签到优先于结束', () => {
    expect(ticketStatusLabel(true, true)).toBe('已签到');
    expect(ticketStatusLabel(false, true)).toBe('已结束');
    expect(ticketStatusLabel(false, false)).toBe('已报名');
  });

  it('空字段回占位文案', () => {
    expect(ticketFieldLabel('  操场 ', '地点待定')).toBe('操场');
    expect(ticketFieldLabel('', '地点待定')).toBe('地点待定');
    expect(ticketFieldLabel(null, '时间待定')).toBe('时间待定');
    expect(ticketFieldLabel(undefined, '时间待定')).toBe('时间待定');
  });
});

describe('folderFloat 系列（314 浮动文件夹节奏）', () => {
  it('入场延迟 50ms 步进、封顶 400ms', () => {
    expect(folderEntranceDelayMs(0)).toBe(0);
    expect(folderEntranceDelayMs(3)).toBe(150);
    expect(folderEntranceDelayMs(20)).toBe(FOLDER_ENTRANCE_MAX_DELAY_MS);
    expect(folderEntranceDelayMs(-2)).toBe(0);
    expect(folderEntranceDelayMs(Number.NaN)).toBe(0);
  });

  it('浮动相位与周期按下标错开', () => {
    expect(folderFloatDelayMs(0)).toBe(0);
    expect(folderFloatDelayMs(1)).toBe(140);
    expect(folderFloatDelayMs(6)).toBe(0);
    expect(folderFloatDurationMs(0)).not.toBe(folderFloatDurationMs(1));
    expect(folderFloatDurationMs(4)).toBe(folderFloatDurationMs(0));
  });

  it('减弱动效幅度收小、周期放慢、不静止', () => {
    expect(folderFloatAmplitudePx()).toBe(FOLDER_FLOAT_AMP_PX);
    expect(folderFloatAmplitudePx(true)).toBe(FOLDER_FLOAT_AMP_REDUCED_PX);
    expect(FOLDER_FLOAT_AMP_REDUCED_PX).toBeGreaterThan(0);
    expect(folderFloatDurationMs(0, true)).toBeGreaterThan(folderFloatDurationMs(0));
    expect(folderPressScale(true, true)).toBeGreaterThan(folderPressScale(true));
    expect(folderPressScale(false)).toBe(1);
  });
});

describe('flip 系列（270 翻卡）', () => {
  it('角度与时长', () => {
    expect(flipRotateYDeg(false)).toBe(0);
    expect(flipRotateYDeg(true)).toBe(180);
    expect(flipDurationMs()).toBe(FLIP_DURATION_MS);
    expect(flipDurationMs(true)).toBe(FLIP_DURATION_REDUCED_MS);
    expect(FLIP_DURATION_REDUCED_MS).toBeGreaterThan(0);
  });

  it('隐藏面与可见面互斥', () => {
    expect(flipFaceAriaHidden(false, 'front')).toBe(false);
    expect(flipFaceAriaHidden(false, 'back')).toBe(true);
    expect(flipFaceAriaHidden(true, 'front')).toBe(true);
    expect(flipFaceAriaHidden(true, 'back')).toBe(false);
  });

  it('背面取材：签名优先、其次简介、兜底成员名', () => {
    expect(flipBackText('  向阳而生 ', '简介', '小明')).toEqual({ text: '向阳而生', source: 'signature' });
    expect(flipBackText('', '喜欢打球', '小明')).toEqual({ text: '喜欢打球', source: 'bio' });
    expect(flipBackText(null, undefined, '小明')).toEqual({ text: '小明 的资料卡', source: 'fallback' });
    expect(flipBackText('', '', '  ')).toEqual({ text: '这位同学 的资料卡', source: 'fallback' });
  });

  it('长简介截断加省略号', () => {
    const long = '字'.repeat(80);
    const picked = flipBackText('', long, '小明');
    expect(picked.source).toBe('bio');
    expect(picked.text.endsWith('…')).toBe(true);
    expect(picked.text.length).toBe(61);
  });

  it('提示文案随面与取材变化', () => {
    expect(flipHintLabel(false, 'signature')).toContain('个性签名');
    expect(flipHintLabel(false, 'bio')).toContain('简介');
    expect(flipHintLabel(true, 'signature')).toContain('翻回');
  });
});
