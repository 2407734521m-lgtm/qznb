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
 * is ever invented. Like the system island it only visits the pill:
 * plugging in, opening the app while charging, or reaching full shows it
 * for a few seconds, then it leaves; only a low battery that is not
 * charging stays, as a reminder. (It used to sit there for the whole
 * charge, covering the page title — user recording 2026-12-12.)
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

/** How long a charging visit stays on the pill before it leaves by itself. */
export const BATTERY_TRANSIENT_MS = 4500;

/**
 * Everything the pill and card actually draw for a reading. chargingTime is
 * a seconds-level estimate and chargingtimechange can fire every second in
 * the WebView; rebuilding the activity for each one restarted the island's
 * shape spring about once a second, which read on the phone as the pill
 * flickering between a grey rounded capsule and a black square bar (user
 * recording 2026-12-12). Only a changed signature may touch the island, so
 * the estimate only counts once its displayed minute changes.
 */
export function batteryDisplaySignature(reading: BatteryReading): string {
  return `${batteryPercent(reading.level)}|${reading.charging ? 1 : 0}|${batteryDetail(reading)}`;
}

export interface BatteryPrevReading {
  percent: number;
  charging: boolean;
}

export type BatteryIslandAction = 'show-transient' | 'show-persistent' | 'update' | 'hide' | 'none';

/**
 * What a fresh reading should do to the pill. Charging is a visit, not a
 * resident: it shows on the first reading (app opened while charging), on
 * plug-in, and on reaching full, then leaves on its timer; percentage
 * ticks while it is already gone never pop it back up. A low battery that
 * is not charging stays until it is plugged in or recovers.
 */
export function batteryIslandAction(
  prev: BatteryPrevReading | null,
  reading: BatteryReading,
  visible: boolean,
): BatteryIslandAction {
  if (!shouldShowBatteryIsland(reading)) return visible ? 'hide' : 'none';
  if (!reading.charging) return 'show-persistent';
  const percent = batteryPercent(reading.level);
  const visit = prev === null || !prev.charging || (prev.percent < 100 && percent >= 100);
  if (visit) return 'show-transient';
  return visible ? 'update' : 'none';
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
    let prev: BatteryPrevReading | null = null;
    let visible = false;
    let signature: string | null = null;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;

    const clearHideTimer = () => {
      if (hideTimer !== null) clearTimeout(hideTimer);
      hideTimer = null;
    };
    const hide = () => {
      clearHideTimer();
      if (!visible) return;
      visible = false;
      signature = null;
      api.end('qz-battery');
    };
    const armHideTimer = () => {
      clearHideTimer();
      hideTimer = setTimeout(() => {
        hideTimer = null;
        // Never yank the card away while the user has it expanded; check
        // again shortly after they collapse it.
        const expandedBattery =
          api.presentation === 'expanded' && api.activities[0]?.id === 'qz-battery';
        if (expandedBattery) {
          hideTimer = setTimeout(hide, 2000);
          return;
        }
        hide();
      }, BATTERY_TRANSIENT_MS);
    };
    const show = (reading: BatteryReading, transient: boolean) => {
      const next = batteryDisplaySignature(reading);
      if (!visible || next !== signature) {
        api.start(createBatteryIslandActivity(reading));
        visible = true;
        signature = next;
      }
      if (transient) armHideTimer();
      else clearHideTimer();
    };

    const sync = () => {
      if (!battery || cancelled) return;
      const reading: BatteryReading = {
        level: battery.level,
        charging: battery.charging,
        chargingTime: Number.isFinite(battery.chargingTime) ? battery.chargingTime : null,
      };
      const action = batteryIslandAction(prev, reading, visible);
      prev = { percent: batteryPercent(reading.level), charging: reading.charging };
      if (action === 'show-transient') show(reading, true);
      else if (action === 'show-persistent') show(reading, false);
      else if (action === 'update') {
        // Still on its visit: refresh the numbers in place, but only when
        // what is drawn actually changed, and without extending the visit.
        const next = batteryDisplaySignature(reading);
        if (next !== signature) {
          api.start(createBatteryIslandActivity(reading));
          signature = next;
        }
      } else if (action === 'hide') hide();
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
      clearHideTimer();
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
