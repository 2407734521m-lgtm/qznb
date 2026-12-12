import { describe, expect, it } from 'vitest';
import {
  batteryDetail,
  batteryDisplaySignature,
  batteryIslandAction,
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

describe('batteryDisplaySignature', () => {
  it('ignores second-level charging-time jitter, changes with the drawn minute', () => {
    const base = { level: 0.86, charging: true, chargingTime: 1800 };
    expect(batteryDisplaySignature({ ...base, chargingTime: 1799 })).toBe(batteryDisplaySignature(base));
    expect(batteryDisplaySignature({ ...base, chargingTime: 1740 })).not.toBe(batteryDisplaySignature(base));
    expect(batteryDisplaySignature({ ...base, level: 0.87 })).not.toBe(batteryDisplaySignature(base));
  });
});

describe('batteryIslandAction', () => {
  const charging86 = { level: 0.86, charging: true, chargingTime: 1800 };
  it('visits on open/plug-in/full, then stays gone while charging ticks', () => {
    expect(batteryIslandAction(null, charging86, false)).toBe('show-transient');
    expect(batteryIslandAction({ percent: 86, charging: false }, charging86, false)).toBe('show-transient');
    expect(batteryIslandAction({ percent: 99, charging: true }, { level: 1, charging: true, chargingTime: 0 }, false)).toBe('show-transient');
    // Already visited and left: a percentage tick must not pop it back up.
    expect(batteryIslandAction({ percent: 86, charging: true }, { ...charging86, level: 0.87 }, false)).toBe('none');
    // Still visiting: refresh in place.
    expect(batteryIslandAction({ percent: 86, charging: true }, { ...charging86, level: 0.87 }, true)).toBe('update');
  });
  it('keeps a low unplugged battery resident and hides when it recovers or unplugs high', () => {
    expect(batteryIslandAction({ percent: 21, charging: false }, { level: 0.2, charging: false, chargingTime: null }, false)).toBe('show-persistent');
    expect(batteryIslandAction({ percent: 20, charging: false }, { level: 0.19, charging: false, chargingTime: null }, true)).toBe('show-persistent');
    expect(batteryIslandAction({ percent: 86, charging: true }, { level: 0.86, charging: false, chargingTime: null }, true)).toBe('hide');
    expect(batteryIslandAction({ percent: 86, charging: false }, { level: 0.86, charging: false, chargingTime: null }, false)).toBe('none');
  });
});
