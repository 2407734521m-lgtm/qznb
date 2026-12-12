import { describe, expect, it } from 'vitest';
import {
  batteryDetail,
  batteryPercent,
  createBatteryIslandActivity,
  shouldShowBatteryIsland,
} from './QianzhiIslandBatteryActivity';

describe('shouldShowBatteryIsland', () => {
  it('shows while charging or at low charge only', () => {
    expect(shouldShowBatteryIsland({ level: 0.62, charging: true, chargingTime: 1800 })).toBe(true);
    expect(shouldShowBatteryIsland({ level: 0.2, charging: false, chargingTime: null })).toBe(true);
    expect(shouldShowBatteryIsland({ level: 0.62, charging: false, chargingTime: null })).toBe(false);
    expect(shouldShowBatteryIsland(null)).toBe(false);
    expect(shouldShowBatteryIsland({ level: Number.NaN, charging: true, chargingTime: null })).toBe(false);
  });
});

describe('batteryPercent / batteryDetail', () => {
  it('rounds and clamps the real reading', () => {
    expect(batteryPercent(0.624)).toBe(62);
    expect(batteryPercent(1.2)).toBe(100);
    expect(batteryPercent(-0.1)).toBe(0);
  });
  it('only quotes a charge estimate when the platform reports one', () => {
    expect(batteryDetail({ level: 0.62, charging: true, chargingTime: 1800 })).toBe('约 30 分钟充满');
    expect(batteryDetail({ level: 0.62, charging: true, chargingTime: null })).toBe('正在充电');
    expect(batteryDetail({ level: 1, charging: true, chargingTime: 0 })).toBe('已充满');
    expect(batteryDetail({ level: 0.08, charging: false, chargingTime: null })).toContain('严重不足');
  });
});

describe('createBatteryIslandActivity', () => {
  it('sits below music and above the countdown in priority', () => {
    const activity = createBatteryIslandActivity({ level: 0.62, charging: true, chargingTime: 1800 });
    expect(activity).toMatchObject({ id: 'qz-battery', priority: -2 });
    expect(activity.label).toContain('62%');
  });
});
