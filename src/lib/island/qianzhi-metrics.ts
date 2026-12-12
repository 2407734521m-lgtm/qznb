import type { IslandMetricsOverrides } from './config';

/**
 * Qianzhi's web island profile: a slightly longer, slimmer compact capsule.
 * The upstream engine remains unchanged; only the public-site presentation is tuned.
 */
export const qianzhiIslandMetrics = {
  top: 12.5,
  /**
   * Wider expanded card on desktop: the expanded player is a large floating
   * card (cover, progress, five controls), not a phone-width slab. Phones are
   * unaffected: the stage clamps to the container when it is narrower.
   */
  screen: { width: 640 },
  idle: {
    width: 104,
    height: 31.5,
  },
  compact: {
    height: 31.5,
    /**
     * Centre gap between the leading and trailing slots. This used to be the
     * full 104px idle width, reserving room for a hardware sensor housing
     * that does not exist inside a web page: the pill stretched past 200px
     * with a pure-black capsule painted over its middle, eating the song
     * title (user, 2026-12-12: 灵动岛太不对). 44px still left a dead black
     * void while the title truncated at 78px (measured 2026-12-12 polish
     * pass); 28px keeps a breathing gap and hands the freed 16px to the
     * title slot, so the pill's total width is unchanged.
     */
    sensorWidth: 28,
    edgePadding: 8,
    /** Wider leading slot so more of the title shows beside the cover. */
    maxSlotWidth: 124,
  },
  /**
   * No sensor housing is drawn: on the web there is no camera cutout for it
   * to merge with, so the opaque black capsule read as a black bar stuck
   * across the translucent glass pill and the expanded card's top edge.
   */
  sensor: { opacity: 0 },
  minimal: {
    height: 31.5,
  },
  /**
   * The compact player layout is sized around a 52px cover, progress, controls
   * and volume row. The full player needs about 211px of content plus the
   * expanded padding on a phone, so 224 left only ~13px of slack — on a real
   * phone (Android Chrome range inputs, system font) the volume row, the last
   * row, was cut in half by the card's bottom edge (user screenshot
   * 2026-11-28). 248 keeps headroom for the complete controls while staying
   * well under the oversized 300px expansion on mobile. The cap is a maximum:
   * shorter cards (calls, alerts) still size to their own content.
   */
  expanded: { maxHeight: 248 },
  /** C版 press swell: scaleX 1.015 / scaleY 1.025 at full press. */
  press: { swell: 0.015, swellY: 0.025 },
} satisfies IslandMetricsOverrides;


/** 设置页预览药丸的中央空档宽度：与真岛同公式，默认宽 104 时为 28px。 */
export function islandPreviewSensorWidth(width: number) {
  return Math.round(width * 0.27);
}

/** Build runtime geometry from the user's saved capsule dimensions. */
export function createQianzhiIslandMetrics(dimensions: { width: number; height: number }) {
  const { width, height } = dimensions;
  return {
    ...qianzhiIslandMetrics,
    idle: { ...qianzhiIslandMetrics.idle, width, height },
    // The saved capsule length still scales the centre gap, at the same
    // ratio as the default profile (104 -> 28), instead of reserving the
    // whole saved width as empty sensor space.
    compact: { ...qianzhiIslandMetrics.compact, sensorWidth: islandPreviewSensorWidth(width), height },
    minimal: { ...qianzhiIslandMetrics.minimal, height },
  } satisfies IslandMetricsOverrides;
}
