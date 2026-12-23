// Copies the MediaPipe WASM runtime into public/ and downloads the two model
// files. A failed download is not fatal: the app falls back to Google's CDN.
import { cp, mkdir, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();
const wasmFrom = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const wasmTo = join(root, "public/mediapipe/wasm");
const modelDir = join(root, "public/models/mediapipe");
const BASE = "https://storage.googleapis.com/mediapipe-models";
const models = {
  "face_landmarker.task": `${BASE}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
  "hand_landmarker.task": `${BASE}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
};

await mkdir(wasmTo, { recursive: true });
await cp(wasmFrom, wasmTo, { recursive: true });
await mkdir(modelDir, { recursive: true });

for (const [name, url] of Object.entries(models)) {
  const target = join(modelDir, name);
  if (await stat(target).then((s) => s.size > 0, () => false)) continue;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await writeFile(`${target}.part`, Buffer.from(await res.arrayBuffer()));
    await rename(`${target}.part`, target);
    console.log(`[assets] downloaded ${name}`);
  } catch (error) {
    console.warn(`[assets] could not download ${name} (${error.message}); the browser will use the CDN copy.`);
  }
}
