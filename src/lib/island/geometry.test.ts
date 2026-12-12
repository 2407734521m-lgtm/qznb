import { describe, expect, it } from "vitest";
import { compactSensorWidth, expandedStageWidth, isCallExpandedLayer, isMusicExpandedLayer, BATTERY_COMPACT_SENSOR_WIDTH, MUSIC_EXPANDED_STAGE_WIDTH, CALL_EXPANDED_STAGE_WIDTH } from "./geometry";
import { islandMetrics } from "./metrics";

describe("expandedStageWidth", () => {
  it("caps the music player's expanded stage at 500 on desktop", () => {
    expect(expandedStageWidth("music-playback", 640)).toBe(MUSIC_EXPANDED_STAGE_WIDTH);
    expect(MUSIC_EXPANDED_STAGE_WIDTH).toBe(500);
  });

  it("caps the call card's expanded stage at 500 on desktop, like the music player", () => {
    expect(expandedStageWidth("qz-call-session", 640)).toBe(CALL_EXPANDED_STAGE_WIDTH);
    expect(CALL_EXPANDED_STAGE_WIDTH).toBe(500);
  });

  it("leaves every other activity on the shared stage", () => {
    expect(expandedStageWidth("qz-route-navigation", 640)).toBe(640);
    expect(expandedStageWidth(null, 640)).toBe(640);
  });

  it("keeps phones on their own container, music card as wide as the rest", () => {
    expect(expandedStageWidth("music-playback", 390)).toBe(390);
    expect(expandedStageWidth("music-playback", 320)).toBe(320);
    expect(expandedStageWidth("qz-call-session", 390)).toBe(390);
    expect(expandedStageWidth("qz-call-session", 320)).toBe(320);
  });
});

describe("isCallExpandedLayer", () => {
  it("matches the call's expanded layer with or without a revision", () => {
    expect(isCallExpandedLayer("expanded:qz-call-session")).toBe(true);
    expect(isCallExpandedLayer("expanded:qz-call-session#2")).toBe(true);
  });

  it("rejects other activities and other presentations", () => {
    expect(isCallExpandedLayer("expanded:music-playback")).toBe(false);
    expect(isCallExpandedLayer("compact:qz-call-session")).toBe(false);
    expect(isCallExpandedLayer("expanded:qz-call-session-2")).toBe(false);
    expect(isCallExpandedLayer("expanded:qz-call-sessionx")).toBe(false);
  });
});

describe("isMusicExpandedLayer", () => {
  it("matches the music player's expanded layer with or without a revision", () => {
    expect(isMusicExpandedLayer("expanded:music-playback")).toBe(true);
    expect(isMusicExpandedLayer("expanded:music-playback#2")).toBe(true);
  });

  it("rejects other activities and other presentations", () => {
    expect(isMusicExpandedLayer("expanded:qz-call-session")).toBe(false);
    expect(isMusicExpandedLayer("compact:music-playback")).toBe(false);
    expect(isMusicExpandedLayer("expanded:music-playback-2")).toBe(false);
    expect(isMusicExpandedLayer("expanded:music-playbackx")).toBe(false);
  });
});

describe("compactSensorWidth", () => {
  it("hugs the battery pill to its content, leaves other activities on the shared gap", () => {
    expect(compactSensorWidth("qz-battery", islandMetrics)).toBe(BATTERY_COMPACT_SENSOR_WIDTH);
    expect(BATTERY_COMPACT_SENSOR_WIDTH).toBeLessThan(islandMetrics.compact.sensorWidth);
    expect(compactSensorWidth("music-playback", islandMetrics)).toBe(islandMetrics.compact.sensorWidth);
    expect(compactSensorWidth(null, islandMetrics)).toBe(islandMetrics.compact.sensorWidth);
  });
});
