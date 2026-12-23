import { describe, expect, it } from "vitest";
import { computeCrop, toOutput } from "@/lib/camera/crop";
import { classifyPose, type Point } from "@/lib/gestures/classify";
import { GestureEngine } from "@/lib/gestures/engine";
import { deriveOrbState, idleSignals } from "@/lib/orbState";
import { addToDate, currentTime, daysBetween, resolveDue } from "@/lib/tools/datetime";
import { WAKE_PHRASE } from "@/lib/wakeword/phrase";

/** Synthetic right hand, wrist at (cx, 0.8), in units where aspect = 1. */
export function hand(shape: "open" | "fist" | "peace" | "up" | "down" | "pinch", cx = 0.5): Point[] {
  const p: Point[] = Array.from({ length: 21 }, () => ({ x: cx, y: 0.8 }));
  const set = (i: number, x: number, y: number) => { p[i] = { x: cx + x, y }; };
  const fingers: [number, number, boolean][] = [
    [5, -0.07, shape === "open" || shape === "peace"],
    [9, -0.02, shape === "open" || shape === "peace" || shape === "pinch"],
    [13, 0.03, shape === "open" || shape === "pinch"],
    [17, 0.08, shape === "open" || shape === "pinch"],
  ];
  for (const [base, x, out] of fingers) {
    set(base, x, 0.6);
    set(base + 1, x * 1.2, out ? 0.5 : 0.54);
    set(base + 2, x * 1.35, out ? 0.43 : 0.6);
    set(base + 3, x * 1.5, out ? 0.36 : 0.66);
  }
  if (shape === "peace") set(12, 0.05, 0.36);
  set(1, -0.05, 0.76); set(2, -0.09, 0.7);
  if (shape === "open" || shape === "peace") { set(3, -0.15, 0.65); set(4, -0.2, 0.6); }
  if (shape === "fist") { set(3, -0.06, 0.64); set(4, -0.02, 0.63); }
  if (shape === "up") { set(3, -0.1, 0.55); set(4, -0.1, 0.42); }
  if (shape === "down") {
    set(2, -0.09, 0.74); set(3, -0.1, 0.84); set(4, -0.1, 0.95);
  }
  if (shape === "pinch") { set(7, -0.13, 0.52); set(8, -0.16, 0.55); set(3, -0.15, 0.63); set(4, -0.17, 0.56); }
  return p;
}

describe("gesture classification", () => {
  it.each([
    ["open", "open_palm"], ["fist", "fist"], ["peace", "peace"], ["up", "thumbs_up"], ["down", "thumbs_down"], ["pinch", "pinch"],
  ] as const)("%s → %s", (shape, pose) => expect(classifyPose(hand(shape), 1)).toBe(pose));

  it("ignores missing or tiny hands", () => {
    expect(classifyPose([], 1)).toBe("none");
    expect(classifyPose(hand("open").map((p) => ({ x: p.x * 0.05, y: p.y * 0.05 })), 1)).toBe("none");
  });
});

function feed(engine: GestureEngine, frame: (t: number) => Point[] | null, from: number, to: number) {
  const fired: string[] = [];
  for (let t = from; t < to; t += 50) {
    const g = engine.update(frame(t), t, 1);
    if (g) fired.push(g);
  }
  return fired;
}

describe("gesture engine", () => {
  it("needs a sustained pose and fires only once while held", () => {
    const e = new GestureEngine();
    expect(feed(e, () => hand("fist"), 0, 300)).toEqual([]);
    expect(feed(e, () => hand("fist"), 300, 5000)).toEqual(["fist"]);
  });
  it("re-arms after release, subject to cooldown", () => {
    const e = new GestureEngine();
    feed(e, () => hand("fist"), 0, 1500);
    feed(e, () => null, 1500, 2500);
    expect(feed(e, () => hand("fist"), 2500, 4000)).toEqual(["fist"]);
  });
  it("smooths out a single noisy frame", () => {
    const e = new GestureEngine();
    expect(feed(e, (t) => (t === 200 ? hand("open") : hand("fist")), 0, 900)).toEqual(["fist"]);
  });
  it("reads a swipe toward the image's right as the user's left, without an open-palm trigger", () => {
    const e = new GestureEngine();
    expect(feed(e, (t) => hand("open", 0.2 + Math.min(t, 350) / 700), 0, 1200)).toEqual(["swipe_left"]);
    const f = new GestureEngine();
    expect(feed(f, (t) => hand("open", 0.8 - Math.min(t, 350) / 700), 0, 1200)).toEqual(["swipe_right"]);
  });
  it("does not treat slow drifting as a swipe", () => {
    const e = new GestureEngine();
    expect(feed(e, (t) => hand("fist", 0.2 + t / 8000), 0, 3000).filter((g) => g.startsWith("swipe"))).toEqual([]);
  });
});

describe("orb state", () => {
  it("uses one precedence order", () => {
    expect(deriveOrbState(idleSignals)).toBe("idle");
    const busy = { ...idleSignals, micStreaming: true };
    expect(deriveOrbState(busy)).toBe("listening");
    expect(deriveOrbState({ ...busy, awaitingReply: true })).toBe("thinking");
    expect(deriveOrbState({ ...busy, toolsRunning: 1 })).toBe("searching");
    expect(deriveOrbState({ ...busy, toolsRunning: 1, outputPlaying: true })).toBe("speaking");
    expect(deriveOrbState({ ...busy, outputPlaying: true, errorFlash: true })).toBe("error");
  });
});

describe("dates", () => {
  it("clamps month ends", () => {
    expect(addToDate("2026-01-31", 1, "months")).toBe("2026-02-28");
    expect(addToDate("2028-02-29", 1, "years")).toBe("2029-02-28");
    expect(daysBetween("2026-03-01", "2026-04-01")).toBe(31);
  });
  it("rejects nonsense", () => {
    expect(() => addToDate("2026-02-30", 1, "days")).toThrow();
    expect(() => currentTime("Mars/Olympus")).toThrow();
    expect(() => resolveDue({ due_at: "2000-01-01T00:00" })).toThrow();
    expect(() => resolveDue({ in_minutes: -5 })).toThrow();
    expect(resolveDue({ in_minutes: 2 }, 1000)).toBe(121_000);
  });
});

describe("camera crop", () => {
  it("is a centred square without a face, mirrored on output", () => {
    const crop = computeCrop(1280, 720, null);
    expect(crop).toMatchObject({ cx: 0.5, cy: 0.5, h: 1 });
    expect(toOutput({ x: 0.5 + crop.w / 2, y: 0 }, crop)).toEqual({ x: 0, y: 0 });
  });
  it("stays inside the frame when the face is at the edge", () => {
    const c = computeCrop(1280, 720, { cx: 0.02, cy: 0.98, size: 0.3 });
    expect(c.cx - c.w / 2).toBeGreaterThanOrEqual(0);
    expect(c.cy + c.h / 2).toBeLessThanOrEqual(1.000001);
  });
});

it("matches the wake phrase and near-misses of the name only", () => {
  expect(WAKE_PHRASE.test("um, hey Gizmo what's up")).toBe(true);
  expect(WAKE_PHRASE.test("the gizmo is broken")).toBe(false);
});
