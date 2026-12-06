import { describe, expect, it } from "vitest";
import type { IslandClock } from "./clock";
import type { IslandMotion } from "./motion";
import { createIslandStore, deriveCycleState, deriveScene, type IslandSnapshot } from "./store";
import type { Activity } from "./types";

const makeActivity = (id: string, order: number): Activity => ({
  id,
  label: id,
  priority: 0,
  order,
  content: {
    compact: { leading: id + "-compact" },
    minimal: id + "-minimal",
  },
  onPress: null,
  revision: 0,
  group: null,
  startedAt: 0,
  lastUpdatedAt: 0,
});

const makeSnapshot = (activities: readonly Activity[], manualPrimary: string | null = null): IslandSnapshot => ({
  activities,
  expanded: null,
  changeId: 0,
  changedAt: 0,
  instant: false,
  pressed: null,
  joining: null,
  front: {},
  manualPrimary,
  handoff: null,
});

const makeActivityWithPriority = (id: string, order: number, priority: number): Activity => ({
  ...makeActivity(id, order),
  priority,
});

/** A clock that never fires: `cycle()` needs no timers, so the stub stays inert. */
const stubClock: IslandClock = {
  now: () => 0,
  onFrame: () => () => {},
  at: () => () => {},
};

const makeStore = () => createIslandStore({ clock: stubClock, motion: () => ({}) as IslandMotion });

/** A small controllable clock for lifecycle races involving delayed press callbacks. */
const makeTimedStore = () => {
  let time = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: (due: number) => void }>();
  const clock: IslandClock = {
    now: () => time,
    onFrame: () => () => {},
    at: (at, run) => {
      const id = nextId++;
      timers.set(id, { at, run });
      return () => timers.delete(id);
    },
  };
  const motion = {
    longPress: 0.5,
    press: {
      decide: 0.15,
      holdReturn: 0.2,
      tapReturn: 0.1,
      releaseReturn: 0.05,
    },
  } as unknown as IslandMotion;
  const advance = (ms: number) => {
    const target = time + ms;
    for (;;) {
      const next = [...timers.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      timers.delete(next[0]);
      time = next[1].at;
      next[1].run(next[1].at);
    }
    time = target;
  };
  return { store: createIslandStore({ clock, motion: () => motion }), advance };
};


describe("deriveScene", () => {
  it("keeps route loading in one capsule while retaining the secondary activity", () => {
    const navigation = makeActivity("qz-route-navigation", 0);
    const music = makeActivity("music-playback", 1);
    const snapshot = makeSnapshot([navigation, music]);

    const scene = deriveScene(snapshot);

    expect(scene.presentation).toEqual({
      kind: "compact",
      leading: "qz-route-navigation-compact",
    });
    expect(scene.primary?.id).toBe("qz-route-navigation");
    expect(scene.detached).toBeNull();
    expect(snapshot.activities.map((activity) => activity.id)).toEqual([
      "qz-route-navigation",
      "music-playback",
    ]);
  });

  it("keeps a minimized call in the full capsule while retaining secondary activities", () => {
    const call = makeActivity("qz-call-session", 0);
    const music = makeActivity("music-playback", 1);
    const snapshot = makeSnapshot([call, music]);

    const scene = deriveScene(snapshot);

    expect(scene.presentation).toEqual({
      kind: "compact",
      leading: "qz-call-session-compact",
    });
    expect(scene.primary?.id).toBe("qz-call-session");
    expect(scene.detached).toBeNull();
    expect(snapshot.activities.map((activity) => activity.id)).toEqual([
      "qz-call-session",
      "music-playback",
    ]);
  });

  it("keeps the detached bubble for other combinations of activities", () => {
    const music = makeActivity("music-playback", 0);
    const download = makeActivity("download-task", 1);

    const scene = deriveScene(makeSnapshot([music, download]));

    expect(scene.presentation.kind).toBe("minimal");
    expect(scene.detached?.id).toBe("download-task");
  });
});

describe("swipe to cycle activities", () => {
  it("brings the swipe-chosen activity to the front without changing priorities", () => {
    const music = makeActivityWithPriority("music-playback", 0, 0);
    const download = makeActivityWithPriority("download-task", 1, 22);

    const scene = deriveScene(makeSnapshot([download, music], "music-playback"));

    expect(scene.presentation.kind).toBe("minimal");
    expect(scene.primary?.id).toBe("music-playback");
    expect(scene.detached?.id).toBe("download-task");
    expect(download.priority).toBe(22);
    expect(music.priority).toBe(0);
  });

  it("ignores a swipe choice for an activity that no longer shows", () => {
    const music = makeActivity("music-playback", 0);

    const scene = deriveScene(makeSnapshot([music], "gone-activity"));

    expect(scene.primary?.id).toBe("music-playback");
  });

  it("walks through every shown activity and wraps around", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.start({ id: "upload-task", priority: 22 });
    store.api.start({ id: "download-task", priority: 22 });

    // Priority order: upload, download, music.
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("upload-task");
    store.api.cycle("next");
    let scene = deriveScene(store.getSnapshot());
    expect(scene.primary?.id).toBe("download-task");
    expect(scene.detached?.id).toBe("upload-task");
    store.api.cycle("next");
    scene = deriveScene(store.getSnapshot());
    expect(scene.primary?.id).toBe("music-playback");
    expect(scene.detached?.id).toBe("upload-task");
    store.api.cycle("next");
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("upload-task");
    store.api.cycle("previous");
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("music-playback");
  });

  it("does nothing with one activity or while a call holds the capsule", () => {
    const single = makeStore();
    single.api.start({ id: "music-playback", priority: 0 });
    single.api.cycle("next");
    expect(deriveScene(single.getSnapshot()).primary?.id).toBe("music-playback");
    expect(single.getSnapshot().manualPrimary).toBeNull();

    const calling = makeStore();
    calling.api.start({ id: "music-playback", priority: 0 });
    calling.api.start({ id: "qz-call-session", priority: 120 });
    calling.api.cycle("next");
    expect(deriveScene(calling.getSnapshot()).primary?.id).toBe("qz-call-session");
    expect(calling.getSnapshot().manualPrimary).toBeNull();
  });

  it("collapses a user-expanded card into the swipe target (batch 2)", () => {
    const expanded = makeStore();
    expanded.api.start({ id: "music-playback", priority: 0 });
    expanded.api.start({ id: "upload-task", priority: 22 });
    expanded.api.expand("music-playback");
    expect(expanded.getSnapshot().expanded?.reason).toBe("user");

    const rotation = deriveCycleState(expanded.getSnapshot());
    expect(rotation).not.toBeNull();
    const at = rotation!.ids.indexOf(rotation!.currentId);
    const target = rotation!.ids[(at + 1) % rotation!.ids.length];

    expanded.api.cycle("next");

    expect(expanded.getSnapshot().expanded).toBeNull();
    expect(expanded.getSnapshot().manualPrimary).toBe(target);
    expect(deriveScene(expanded.getSnapshot()).primary?.id).toBe(target);
  });

  it("leaves an alert-expanded card alone", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.start({ id: "upload-task", priority: 22 });
    store.api.start({ id: "qz-alert-message-1", priority: 36, alert: true });
    expect(store.getSnapshot().expanded?.reason).toBe("alert");

    store.api.cycle("next");

    expect(store.getSnapshot().expanded?.reason).toBe("alert");
    expect(store.getSnapshot().manualPrimary).toBeNull();
  });

  it("merges consecutive swipes onto the final target", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.start({ id: "upload-task", priority: 22 });
    store.api.start({ id: "download-task", priority: 22 });

    // A→B→C with no settle in between: each swipe retargets immediately.
    store.api.cycle("next");
    store.api.cycle("next");
    expect(store.getSnapshot().manualPrimary).toBe("music-playback");
    store.api.cycle("previous");
    store.api.cycle("previous");
    expect(store.getSnapshot().manualPrimary).toBe("upload-task");
  });

  it("reports the rotation for the indicator dots", () => {
    const store = makeStore();
    expect(deriveCycleState(store.getSnapshot())).toBeNull();

    store.api.start({ id: "music-playback", priority: 0 });
    expect(deriveCycleState(store.getSnapshot())).toBeNull();

    store.api.start({ id: "upload-task", priority: 22 });
    const state = deriveCycleState(store.getSnapshot());
    expect(state?.ids).toEqual(["upload-task", "music-playback"]);
    expect(state?.currentId).toBe("upload-task");

    store.api.cycle("next");
    expect(deriveCycleState(store.getSnapshot())?.currentId).toBe("music-playback");

    store.api.start({ id: "qz-call-session", priority: 120 });
    expect(deriveCycleState(store.getSnapshot())).toBeNull();
  });

  it("lets a newer, higher-priority arrival take the front back", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.start({ id: "upload-task", priority: 22 });
    store.api.cycle("next");
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("music-playback");

    store.api.start({ id: "qz-alert-1", priority: 36 });

    expect(store.getSnapshot().manualPrimary).toBeNull();
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("qz-alert-1");
  });

  it("keeps the swipe choice when a lower-priority activity arrives, and clears it when the chosen one ends", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.start({ id: "upload-task", priority: 22 });
    store.api.start({ id: "download-task", priority: 22 });
    store.api.cycle("next");
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("download-task");

    store.api.start({ id: "qz-route-navigation", priority: 14 });

    expect(store.getSnapshot().manualPrimary).toBe("download-task");
    store.api.end("download-task");
    expect(store.getSnapshot().manualPrimary).toBeNull();
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("upload-task");
  });
});


describe("multi-activity call coordination", () => {
  it("locks group calls to the full capsule and prevents lower-priority expansion", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.start({ id: "upload-task", priority: 22 });
    store.api.start({ id: "qz-group-call-session", priority: 116 });

    let scene = deriveScene(store.getSnapshot());
    expect(scene.presentation.kind).toBe("compact");
    expect(scene.primary?.id).toBe("qz-group-call-session");
    expect(scene.detached).toBeNull();

    store.api.cycle("next");
    store.api.expand("music-playback");
    expect(store.getSnapshot().manualPrimary).toBeNull();
    expect(store.getSnapshot().expanded).toBeNull();

    store.api.expand("qz-group-call-session");
    expect(store.getSnapshot().expanded?.id).toBe("qz-group-call-session");

    // A higher-priority one-to-one call can take over a group call.
    store.api.start({ id: "qz-call-session", priority: 120, alert: true });
    scene = deriveScene(store.getSnapshot());
    expect(scene.presentation.kind).toBe("expanded");
    expect(scene.primary?.id).toBe("qz-call-session");
  });

  it("returns to the manually selected activity after the last call ends", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 40 });
    store.api.start({ id: "upload-task", priority: 22 });
    store.api.cycle("next");
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("upload-task");

    store.api.start({ id: "qz-call-session", priority: 120, alert: true });
    expect(store.getSnapshot().expanded?.id).toBe("qz-call-session");

    // A lower-priority notification is retained but cannot expand over the call.
    store.api.start({ id: "qz-alert-message-1", priority: 10, alert: true });
    expect(store.getSnapshot().expanded?.id).toBe("qz-call-session");

    store.api.end("qz-call-session");
    expect(store.getSnapshot().manualPrimary).toBe("upload-task");
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("upload-task");
  });

  it("does not restore an old selection over a higher-priority activity that arrived during the call", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 40 });
    store.api.start({ id: "upload-task", priority: 22 });
    store.api.cycle("next");
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("upload-task");

    store.api.start({ id: "qz-call-session", priority: 120 });
    store.api.start({ id: "qz-alert-security", priority: 100, alert: true });
    expect(store.getSnapshot().expanded).toBeNull();

    store.api.end("qz-call-session");
    expect(store.getSnapshot().manualPrimary).toBeNull();
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("qz-alert-security");
  });

  it("collapses a previously expanded non-call activity when a call takes priority", () => {
    const store = makeStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.expand("music-playback");
    expect(store.getSnapshot().expanded?.id).toBe("music-playback");

    store.api.start({ id: "qz-call-session", priority: 120 });
    expect(store.getSnapshot().expanded).toBeNull();
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("qz-call-session");
  });
});


describe("press lifecycle", () => {
  it("cancels a pending long-press when its activity ends", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "music-playback" });

    store.press("pill");
    advance(200); // The press is now classified as a long-press, but has not expanded yet.
    expect(store.getSnapshot().pressed).toBe("pill");

    store.api.end("music-playback");

    expect(store.getSnapshot().activities).toHaveLength(0);
    expect(store.getSnapshot().pressed).toBeNull();
    expect(store.getSnapshot().joining).toBeNull();

    advance(500);
    expect(store.getSnapshot().expanded).toBeNull();
    expect(store.getSnapshot().activities).toHaveLength(0);
  });
});


describe("heartbeat sweep", () => {
  it("marks a silent running task timed out, then removes it after the fail hold", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "qz-upload-progress", priority: 22, task: { status: "running", progress: 40 } });

    advance(29_999);
    expect(store.api.activities[0]?.task?.status).toBe("running");

    advance(1); // 30s of silence: the sweep marks it failed instead of leaving a ghost pill.
    expect(store.api.activities[0]?.task).toEqual({ status: "error", detail: "已超时，请重试", progress: 40 });

    advance(5000); // Fail hold over (the 35s sweep): it leaves.
    expect(store.api.activities).toHaveLength(0);
  });

  it("removes a silent activity without task state outright", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "some-activity", priority: 10 });

    advance(35_000);
    expect(store.api.activities).toHaveLength(0);
  });

  it("keeps activities that keep reporting, and revives one marked timed out", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "qz-upload-progress", priority: 22, task: { status: "running", progress: 10 } });

    advance(20_000);
    store.api.update("qz-upload-progress", { task: { status: "running", progress: 55 } });
    advance(20_000);
    expect(store.api.activities[0]?.task?.status).toBe("running");

    advance(10_000); // 30s since the last update: marked timed out.
    expect(store.api.activities[0]?.task?.status).toBe("error");
    store.api.update("qz-upload-progress", { task: { status: "running", progress: 80 } });
    advance(5000);
    expect(store.api.activities[0]?.task?.status).toBe("running");
  });

  it("never sweeps calls, music, voice recording, navigation or alerts", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.start({ id: "qz-call-session", priority: 120 });
    store.api.start({ id: "qz-voice-recording", priority: 68 });
    store.api.start({ id: "qz-route-navigation", priority: 14 });
    store.api.start({ id: "qz-alert-message-1", priority: 55 });

    advance(180_000);
    expect(store.api.activities.map((a) => a.id).sort()).toEqual([
      "music-playback",
      "qz-alert-message-1",
      "qz-call-session",
      "qz-route-navigation",
      "qz-voice-recording",
    ]);
  });
});

describe("primary switch guard", () => {
  it("holds a fresh primary against a newcomer, then settles to the final order", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "music-playback", priority: 0 });
    advance(100);
    store.api.start({ id: "upload-task", priority: 22 });
    // The newcomer outranks music, but music only just took the slot: no flash switch.
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("music-playback");
    advance(200);
    store.api.start({ id: "download-task", priority: 30 });
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("music-playback");

    advance(2700); // Hold expires at 3000ms: one switch, straight to the final order.
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("download-task");
  });

  it("lets same-instant arrivals settle immediately and never holds back a call", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "music-playback", priority: 0 });
    store.api.start({ id: "upload-task", priority: 22 });
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("upload-task");

    advance(100);
    store.api.start({ id: "qz-call-session", priority: 120 });
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("qz-call-session");
  });

  it("yields to a swipe and to the held activity ending", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "music-playback", priority: 0 });
    advance(100);
    store.api.start({ id: "upload-task", priority: 22 });
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("music-playback");

    store.api.cycle("next");
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("upload-task");

    const second = makeTimedStore();
    second.store.api.start({ id: "music-playback", priority: 0 });
    second.advance(100);
    second.store.api.start({ id: "upload-task", priority: 22 });
    second.store.api.end("music-playback");
    expect(deriveScene(second.store.getSnapshot()).primary?.id).toBe("upload-task");
    expect(second.store.getSnapshot().primaryGuard).toBeNull();
  });
});

describe("call reminder banner", () => {
  it("rides a due reminder over the call instead of expanding, then settles back", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "qz-call-session", priority: 120 });
    store.api.start({ id: "qz-alert-system-1", priority: 36, label: "上课提醒", alert: true });

    expect(store.getSnapshot().expanded).toBeNull();
    expect(deriveScene(store.getSnapshot()).primary?.id).toBe("qz-call-session");
    expect(store.getSnapshot().callBanner).toMatchObject({ activityId: "qz-alert-system-1", label: "上课提醒" });

    advance(4000);
    expect(store.getSnapshot().callBanner).toBeNull();
    // The reminder itself stays in the stack for the drawer; only the banner left.
    expect(store.api.activities.map((a) => a.id)).toContain("qz-alert-system-1");
  });

  it("opens the reminder on press and clears the banner with the call", () => {
    const { store } = makeTimedStore();
    let pressed = 0;
    store.api.start({ id: "qz-call-session", priority: 120 });
    store.api.start({
      id: "qz-alert-message-9",
      priority: 55,
      label: "好友发来新私信",
      alert: true,
      onPress: () => { pressed += 1; },
    });
    expect(store.getSnapshot().callBanner?.activityId).toBe("qz-alert-message-9");

    store.api.pressCallBanner();
    expect(pressed).toBe(1);
    expect(store.getSnapshot().callBanner).toBeNull();

    store.api.start({ id: "qz-alert-system-2", priority: 36, label: "系统通知", alert: true });
    expect(store.getSnapshot().callBanner?.activityId).toBe("qz-alert-system-2");
    store.api.end("qz-call-session");
    expect(store.getSnapshot().callBanner).toBeNull();
  });

  it("does not banner without a call, and a newer reminder replaces the banner", () => {
    const { store, advance } = makeTimedStore();
    store.api.start({ id: "qz-alert-system-1", priority: 36, label: "系统通知", alert: true });
    expect(store.getSnapshot().callBanner).toBeNull();

    store.api.start({ id: "qz-call-session", priority: 120 });
    store.api.start({ id: "qz-alert-system-2", priority: 36, label: "第二条", alert: true });
    advance(3000);
    store.api.start({ id: "qz-alert-system-3", priority: 36, label: "第三条", alert: true });
    expect(store.getSnapshot().callBanner?.label).toBe("第三条");
    advance(3000); // The replacement restarted the 4s window.
    expect(store.getSnapshot().callBanner?.label).toBe("第三条");
    advance(1000);
    expect(store.getSnapshot().callBanner).toBeNull();
  });
});
