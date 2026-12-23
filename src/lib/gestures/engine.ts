import type { GestureId } from "@/types";
import { classifyPose, type Point, type Pose } from "./classify";

/** How long a pose must be held before it fires. */
export const HOLD_MS: Record<Exclude<Pose, "none">, number> = {
  open_palm: 650, peace: 650, thumbs_up: 700, thumbs_down: 700, pinch: 250, fist: 500,
};
const WINDOW = 5;
const COOLDOWN_MS = 1200;
const RELEASE_MS = 300;
const SWIPE_MS = 400;
const SWIPE_DISTANCE = 0.22;

/** Temporal filtering on top of per-frame classification: smoothing, hold, latch, cooldown, swipes. */
export class GestureEngine {
  private recent: Pose[] = [];
  private pose: Pose = "none";
  private since = 0;
  private latched: Pose = "none";
  private releasedAt = 0;
  private cooldownUntil = 0;
  private trail: { x: number; y: number; t: number }[] = [];

  get current() { return this.pose; }

  reset() {
    this.recent = [];
    this.trail = [];
    this.pose = this.latched = "none";
    this.releasedAt = 0;
  }

  update(hand: readonly Point[] | null, now: number, aspect = 4 / 3): GestureId | null {
    if (!hand) {
      // A vanished hand releases the latch but never fires anything.
      this.trail = [];
      this.recent = [];
      this.pose = "none";
      this.release(now);
      return null;
    }

    const raw = classifyPose(hand, aspect);
    this.recent.push(raw);
    if (this.recent.length > WINDOW) this.recent.shift();
    const majority = this.recent.find((p) => this.recent.filter((q) => q === p).length >= 3) ?? "none";
    if (majority !== this.pose) {
      this.pose = majority;
      this.since = now;
    }

    const centre = { x: (hand[0]!.x + hand[9]!.x) / 2, y: (hand[0]!.y + hand[9]!.y) / 2, t: now };
    // Swipes are only read from an open hand.
    if (raw === "open_palm") this.trail.push(centre);
    else if (raw !== "none") this.trail = [];
    this.trail = this.trail.filter((s) => now - s.t <= SWIPE_MS);

    const first = this.trail[0];
    if (first && this.trail.length >= 3 && now >= this.cooldownUntil) {
      const dx = centre.x - first.x;
      const dy = centre.y - first.y;
      if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dy) < Math.abs(dx) * 0.6) {
        this.trail = [];
        this.latched = "open_palm";
        this.releasedAt = 0;
        this.cooldownUntil = now + COOLDOWN_MS;
        // The camera faces the user: their left is the image's right.
        return dx > 0 ? "swipe_left" : "swipe_right";
      }
    }
    // A moving palm is a swipe in progress, not a held "open palm".
    if (this.pose === "open_palm" && first && Math.hypot(centre.x - first.x, centre.y - first.y) > 0.06) this.since = now;

    if (this.pose !== this.latched) this.release(now);
    else this.releasedAt = 0;

    if (this.pose === "none" || this.pose === this.latched || now < this.cooldownUntil) return null;
    if (now - this.since < HOLD_MS[this.pose]) return null;
    this.latched = this.pose;
    this.cooldownUntil = now + COOLDOWN_MS;
    return this.pose;
  }

  private release(now: number) {
    if (this.latched === "none") return;
    this.releasedAt ||= now;
    if (now - this.releasedAt >= RELEASE_MS) {
      this.latched = "none";
      this.releasedAt = 0;
    }
  }
}
