import { useEffect } from 'react';
import { useIslandActions, type ActivityOptions } from '../lib/island';
import { isInApp } from '../lib/installedApp';
import './QianzhiIslandBatteryActivity.css';

/*
 * Battery island (app only, user rule 2026-12-12): layout follows the
 * islandcn battery-activity preset specs (50pt leading tile, 17pt title,
 * 15pt secondary line, 34pt trailing value, islandAccent green/red).
 * The reading is always the real navigator.getBattery() value; where the
 * WebView does not expose it, the activity never starts — no percentage
 * is ever invented. It only occupies the pill while charging or at low
 * charge, like the system island, so an idle phone keeps no pill.
 */

export interface BatteryReading {
  /** 0–1 */
  level: number;
  charging: boolean;
  /** Seconds until full, when the platform reports a finite estimate. */
  chargingTime: number | null;
}

export const BATTERY_LOW_LEVEL = 0.2;

export function shouldShowBatteryIsland(reading: BatteryReading | null): boolean {
  if (!reading || !Number.isFinite(reading.level)) return false;
  return reading.charging || reading.level <= BATTERY_LOW_LEVEL;
}

export function batteryPercent(level: number): number {
  return Math.max(0, Math.min(100, Math.round(level * 100)));
}

export function batteryDetail(reading: BatteryReading): string {
  if (reading.charging) {
    if (reading.level >= 1) return '已充满';
    if (reading.chargingTime !== null && Number.isFinite(reading.chargingTime) && reading.chargingTime > 0) {
      const minutes = Math.max(1, Math.round(reading.chargingTime / 60));
      return minutes >= 60
        ? `约 ${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分钟充满`
        : `约 ${minutes} 分钟充满`;
    }
    return '正在充电';
  }
  return reading.level <= 0.1 ? '电量严重不足，请尽快充电' : '电量不足，请充电';
}

function BatteryGlyph({ percent, charging }: { percent: number; charging: boolean }) {
  const fill = Math.max(6, Math.min(100, percent));
  return (
    <svg viewBox="0 0 34 18" aria-hidden="true" className="qz-battery-island-glyph">
      <rect x="1" y="2.5" width="28" height="13" rx="4" className="qz-battery-island-shell" />
      <rect x="3" y="4.5" width={(24 * fill) / 100} height="9" rx="2" className="qz-battery-island-fill" />
      <path d="M31.5 6.5v5" className="qz-battery-island-cap" />
      {charging ? <path d="M17.5 3.5 12.5 10h3.4l-1.4 4.5L19.5 8h-3.4l1.4-4.5Z" className="qz-battery-island-bolt" /> : null}
    </svg>
  );
}

export function createBatteryIslandActivity(reading: BatteryReading): ActivityOptions {
  const percent = batteryPercent(reading.level);
  const low = !reading.charging && reading.level <= BATTERY_LOW_LEVEL;
  const tone = low ? ' is-low' : reading.charging ? ' is-charging' : '';
  const title = reading.charging ? (reading.level >= 1 ? '已充满' : '正在充电') : '电量不足';
  return {
    id: 'qz-battery',
    label: `${title}，电量 ${percent}%`,
    // Above the class-event countdown (-5), below music (0): charging
    // never takes the pill away from anything live.
    priority: -2,
    compact: {
      leading: (
        <span className={'qz-battery-island-compact' + tone}>
          <BatteryGlyph percent={percent} charging={reading.charging} />
        </span>
      ),
      trailing: <span className={'qz-battery-island-percent' + tone}>{percent}%</span>,
    },
    minimal: (
      <span className={'qz-battery-island-minimal' + tone} aria-label={`电量 ${percent}%`}>
        <BatteryGlyph percent={percent} charging={reading.charging} />
      </span>
    ),
    expanded: {
      leading: (
        <span className={'qz-battery-island-tile' + tone}>
          <BatteryGlyph percent={percent} charging={reading.charging} />
        </span>
      ),
      center: (
        <span className="qz-battery-island-copy">
          <strong>{title}</strong>
          <small>{batteryDetail(reading)}</small>
        </span>
      ),
      trailing: <span className={'qz-battery-island-value' + tone}>{percent}%</span>,
    },
  };
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  chargingTime: number;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/**
 * Mounts the battery activity inside the island provider. App shell only;
 * on the website, or where getBattery is unavailable, renders nothing and
 * starts nothing.
 */
export function BatteryIslandActivity() {
  const api = useIslandActions();
  useEffect(() => {
    if (!isInApp()) return;
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery !== 'function') return;
    let battery: BatteryManagerLike | null = null;
    let cancelled = false;
    const sync = () => {
      if (!battery || cancelled) return;
      const reading: BatteryReading = {
        level: battery.level,
        charging: battery.charging,
        chargingTime: Number.isFinite(battery.chargingTime) ? battery.chargingTime : null,
      };
      if (shouldShowBatteryIsland(reading)) api.start(createBatteryIslandActivity(reading));
      else api.end('qz-battery');
    };
    nav.getBattery()
      .then((manager) => {
        if (cancelled) return;
        battery = manager;
        manager.addEventListener('levelchange', sync);
        manager.addEventListener('chargingchange', sync);
        manager.addEventListener('chargingtimechange', sync);
        sync();
      })
      .catch(() => {
        // No real reading available: show nothing rather than a guess.
      });
    return () => {
      cancelled = true;
      if (battery) {
        battery.removeEventListener('levelchange', sync);
        battery.removeEventListener('chargingchange', sync);
        battery.removeEventListener('chargingtimechange', sync);
      }
      api.end('qz-battery');
    };
  }, [api]);
  return null;
}
