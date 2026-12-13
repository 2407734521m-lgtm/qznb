import { describe, expect, it } from 'vitest';

import {
  DG_DIAL_START_DEG,
  DG_DIAL_SWEEP_DEG,
  dialAngleForValue,
  dialDamp,
  dialPercent,
  dialValueFromPoint,
} from './dgDial';

describe('dialValueFromPoint（精密阻尼旋钮角度换算）', () => {
  const cx = 100;
  const cy = 100;

  it('起角 135°（左下）为 0，终角 405°（右下）为 1', () => {
    const r = 50;
    const start = dialValueFromPoint(cx + Math.cos((135 * Math.PI) / 180) * r, cy + Math.sin((135 * Math.PI) / 180) * r, cx, cy);
    expect(start).toBeCloseTo(0, 6);
    const end = dialValueFromPoint(cx + Math.cos((45 * Math.PI) / 180) * r, cy + Math.sin((45 * Math.PI) / 180) * r, cx, cy);
    expect(end).toBeCloseTo(1, 6);
  });

  it('正上方为一半（270° → 0.5）', () => {
    expect(dialValueFromPoint(cx, cy - 50, cx, cy)).toBeCloseTo(0.5, 6);
  });

  it('正右方约 0.833，正左方约 0.167', () => {
    expect(dialValueFromPoint(cx + 50, cy, cx, cy)).toBeCloseTo(0.833333, 5);
    expect(dialValueFromPoint(cx - 50, cy, cx, cy)).toBeCloseTo(0.166667, 5);
  });

  it('正下方死区取最近一端（0），不跳变到中间', () => {
    const v = dialValueFromPoint(cx, cy + 50, cx, cy);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(0.05);
  });

  it('中心点不抛错、结果夹在 0–1 内', () => {
    const v = dialValueFromPoint(cx, cy, cx, cy);
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  });
});

describe('dialAngleForValue', () => {
  it('0 对起角、1 对终角、0.5 对正上方', () => {
    expect(dialAngleForValue(0)).toBeCloseTo((DG_DIAL_START_DEG * Math.PI) / 180, 9);
    expect(dialAngleForValue(1)).toBeCloseTo(((DG_DIAL_START_DEG + DG_DIAL_SWEEP_DEG) * Math.PI) / 180, 9);
    expect(dialAngleForValue(0.5)).toBeCloseTo((270 * Math.PI) / 180, 9);
  });

  it('越界值夹紧', () => {
    expect(dialAngleForValue(-2)).toBe(dialAngleForValue(0));
    expect(dialAngleForValue(3)).toBe(dialAngleForValue(1));
  });
});

describe('dialPercent', () => {
  it('0–1 换算成 0–100 整数', () => {
    expect(dialPercent(0)).toBe(0);
    expect(dialPercent(0.724)).toBe(72);
    expect(dialPercent(1)).toBe(100);
    expect(dialPercent(2)).toBe(100);
    expect(dialPercent(-1)).toBe(0);
  });
});

describe('dialDamp（阻尼逼近）', () => {
  it('向目标逼近、不超调', () => {
    const next = dialDamp(0, 1, 0.0167);
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThan(1);
    expect(dialDamp(1, 1, 0.0167)).toBe(1);
  });

  it('dt 夹紧：长帧不一步跳飞', () => {
    expect(dialDamp(0, 1, 5000)).toBeLessThan(1);
    expect(dialDamp(0, 1, 5000)).toBeGreaterThan(0);
  });

  it('多步收敛到目标', () => {
    let v = 0;
    for (let i = 0; i < 120; i++) v = dialDamp(v, 1, 0.0167);
    expect(v).toBeGreaterThan(0.99);
  });
});
