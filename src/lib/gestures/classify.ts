export interface Point { x: number; y: number; z?: number }
export type Pose = "open_palm" | "peace" | "thumbs_up" | "thumbs_down" | "pinch" | "fist" | "none";

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

/**
 * Classify one hand from MediaPipe's 21 landmarks. `aspect` (width / height)
 * turns normalised coordinates into equal-unit distances.
 */
export function classifyPose(landmarks: readonly Point[], aspect = 4 / 3): Pose {
  if (landmarks.length < 21) return "none";
  const p = landmarks.map((l) => ({ x: l.x * aspect, y: l.y, z: (l.z ?? 0) * aspect }));
  const wrist = p[0]!;
  const palm = dist(wrist, p[9]!);
  if (palm < 0.03) return "none"; // too small or far to judge

  const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]] as const;
  const extended = fingers.map(([, pip, tip]) => dist(p[tip]!, wrist) > dist(p[pip]!, wrist) * 1.15);
  const curled = fingers.map(([, pip, tip]) => dist(p[tip]!, wrist) < dist(p[pip]!, wrist) * 1.05);
  const [index, middle, ring, pinky] = extended;
  const allCurled = curled.every(Boolean);

  const thumbTip = p[4]!;
  const thumbOut = dist(thumbTip, p[17]!) > dist(p[3]!, p[17]!) * 1.05 && dist(thumbTip, p[5]!) > palm * 0.55;

  // Pinch: thumb and index touching away from the palm, other fingers relaxed open.
  if (dist(thumbTip, p[8]!) < palm * 0.28 && dist(p[8]!, wrist) > palm * 1.2 && [middle, ring, pinky].filter(Boolean).length >= 2) {
    return "pinch";
  }
  if (allCurled) {
    const dx = thumbTip.x - p[2]!.x;
    const dy = thumbTip.y - p[2]!.y;
    const vertical = Math.abs(dy) > Math.abs(dx) * 1.2 && Math.abs(dy) > palm * 0.55;
    if (thumbOut && vertical) {
      // Thumb must also clear the knuckles, or a loose fist would count.
      if (dy < 0 && thumbTip.y < Math.min(p[5]!.y, p[17]!.y) - palm * 0.3) return "thumbs_up";
      if (dy > 0 && thumbTip.y > Math.max(p[5]!.y, p[17]!.y) + palm * 0.3) return "thumbs_down";
    }
    return thumbOut ? "none" : "fist";
  }
  if (index && middle && curled[2] && curled[3] && dist(p[8]!, p[12]!) > palm * 0.3) return "peace";
  if (extended.every(Boolean) && thumbOut) return "open_palm";
  return "none";
}
