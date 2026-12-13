import { describe, expect, it } from "vitest";

import { DG_FUSION_MS, fusionEnabled, fusionPhase } from "./islandFusion";

describe("fusionPhase（岛展开/收起才播液态融合）", () => {
  it("进 expanded 播 expand，出 expanded 播 collapse", () => {
    expect(fusionPhase("compact", "expanded")).toBe("expand");
    expect(fusionPhase("idle", "expanded")).toBe("expand");
    expect(fusionPhase("expanded", "compact")).toBe("collapse");
    expect(fusionPhase("expanded", "idle")).toBe("collapse");
  });

  it("不进出 expanded 的切换不播", () => {
    expect(fusionPhase("compact", "minimal")).toBeNull();
    expect(fusionPhase("idle", "compact")).toBeNull();
    expect(fusionPhase("expanded", "expanded")).toBeNull();
    expect(fusionPhase("compact", "compact")).toBeNull();
  });
});

describe("fusionEnabled", () => {
  it("reduced-motion 与 p3 不播，p1/p2 播", () => {
    expect(fusionEnabled(false, "p1")).toBe(true);
    expect(fusionEnabled(false, "p2")).toBe(true);
    expect(fusionEnabled(false, "p3")).toBe(false);
    expect(fusionEnabled(true, "p1")).toBe(false);
  });
});

describe("DG_FUSION_MS", () => {
  it("与引擎 expand 弹簧同量级（约半秒），不拖过转场", () => {
    expect(DG_FUSION_MS).toBeGreaterThanOrEqual(400);
    expect(DG_FUSION_MS).toBeLessThanOrEqual(700);
  });
});
