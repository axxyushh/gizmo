import type { FaceLandmarker, HandLandmarker } from "@mediapipe/tasks-vision";

const CDN = "https://storage.googleapis.com/mediapipe-models";
const FILES = {
  face: { local: "/models/mediapipe/face_landmarker.task", remote: `${CDN}/face_landmarker/face_landmarker/float16/1/face_landmarker.task` },
  hand: { local: "/models/mediapipe/hand_landmarker.task", remote: `${CDN}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task` },
};

async function modelPath(kind: keyof typeof FILES) {
  const { local, remote } = FILES[kind];
  const ok = await fetch(local, { method: "HEAD" }).then((r) => r.ok && !r.headers.get("content-type")?.includes("text/html"), () => false);
  return ok ? local : remote;
}

/** GPU first, CPU if the device refuses. Loaded only when the feature is on. */
async function withDelegate<T>(create: (delegate: "GPU" | "CPU") => Promise<T>) {
  try { return await create("GPU"); } catch { return create("CPU"); }
}

export async function loadFaceLandmarker(): Promise<FaceLandmarker> {
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const [files, modelAssetPath] = await Promise.all([FilesetResolver.forVisionTasks("/mediapipe/wasm"), modelPath("face")]);
  return withDelegate((delegate) =>
    FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", numFaces: 1 }));
}

export async function loadHandLandmarker(confidence: number): Promise<HandLandmarker> {
  const { HandLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const [files, modelAssetPath] = await Promise.all([FilesetResolver.forVisionTasks("/mediapipe/wasm"), modelPath("hand")]);
  return withDelegate((delegate) =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", numHands: 1,
      minHandDetectionConfidence: confidence, minHandPresenceConfidence: confidence, minTrackingConfidence: confidence,
    }));
}

export async function faceMeshes() {
  const { FaceLandmarker } = await import("@mediapipe/tasks-vision");
  return { contours: FaceLandmarker.FACE_LANDMARKS_CONTOURS, tesselation: FaceLandmarker.FACE_LANDMARKS_TESSELATION };
}
