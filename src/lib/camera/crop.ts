export interface Point { x: number; y: number }
/** A square region of the video in normalised video coordinates. */
export interface Crop { cx: number; cy: number; w: number; h: number }
export interface Box { cx: number; cy: number; size: number }

export function faceBox(landmarks: readonly Point[]): Box {
  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  for (const p of landmarks) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, size: maxY - minY };
}

/** Square crop (in pixels) centred on the face when there is one, kept inside the frame. */
export function computeCrop(width: number, height: number, face: Box | null): Crop {
  const short = Math.min(width, height);
  const side = face ? Math.min(short, Math.max(short * 0.5, face.size * height * 1.8)) : short;
  const w = side / width;
  const h = side / height;
  const clamp = (v: number, half: number) => Math.min(1 - half, Math.max(half, v));
  return { cx: clamp(face?.cx ?? 0.5, w / 2), cy: clamp(face?.cy ?? 0.5, h / 2), w, h };
}

/** Video coordinates to mirrored output coordinates (0..1, top-left origin). */
export const toOutput = (p: Point, c: Crop): Point => ({ x: 0.5 - (p.x - c.cx) / c.w, y: 0.5 + (p.y - c.cy) / c.h });

export const smooth = (from: Crop, to: Crop, k: number): Crop => ({
  cx: from.cx + (to.cx - from.cx) * k, cy: from.cy + (to.cy - from.cy) * k,
  w: from.w + (to.w - from.w) * k, h: from.h + (to.h - from.h) * k,
});
