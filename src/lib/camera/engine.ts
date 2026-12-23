import type { FaceLandmarker, HandLandmarker } from "@mediapipe/tasks-vision";
import { faceMeshes, loadFaceLandmarker, loadHandLandmarker } from "@/lib/computer-vision/models";
import { performAction } from "@/lib/gestures/actions";
import { GESTURE_LABELS } from "@/lib/gestures/actions";
import { GestureEngine } from "@/lib/gestures/engine";
import { useAssistant } from "@/stores/assistant";
import { useSettings } from "@/stores/settings";
import { FilterRenderer, type Meshes } from "./filterRenderer";
import type { Point } from "./crop";

const assistant = () => useAssistant.getState();

interface Slot<T extends { close: () => void }> { task: T | null; loading: boolean; failed: boolean; key: string }
const slot = <T extends { close: () => void }>(): Slot<T> => ({ task: null, loading: false, failed: false, key: "" });

/**
 * Owns the camera stream and the single processing loop. Everything here runs
 * on the device; no frame is ever sent over the network or stored.
 */
class CameraEngine {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private renderer: FilterRenderer | null = null;
  private raf = 0;
  private session = 0;
  private face = slot<FaceLandmarker>();
  private hand = slot<HandLandmarker>();
  private meshes: Meshes | null = null;
  private landmarks: Point[] | null = null;
  private gestures = new GestureEngine();
  private lastVideoTime = -1;
  private lastHandAt = 0;
  private deviceId = "";

  /** The filtered output, used as the orb's texture. */
  get canvas() { return this.renderer?.canvas ?? null; }
  get active() { return this.stream !== null; }

  async start() {
    if (this.stream || assistant().cameraStarting) return;
    const session = ++this.session;
    assistant().set({ cameraStarting: true });
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access needs a modern browser over HTTPS or localhost.");
      this.deviceId = useSettings.getState().cameraDeviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 },
          ...(this.deviceId ? { deviceId: { ideal: this.deviceId } } : { facingMode: "user" }),
        },
      });
      if (session !== this.session) return stream.getTracks().forEach((t) => t.stop());
      this.stream = stream;
      const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, srcObject: stream });
      await video.play();
      if (session !== this.session) return;
      this.video = video;
      this.renderer = new FilterRenderer();
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        this.stop();
        assistant().flash("error", "The camera was disconnected.");
      });
      assistant().set({ cameraOn: true, cameraPermission: "granted" });
      this.raf = requestAnimationFrame(this.tick);
    } catch (error) {
      if (session !== this.session) return;
      this.stop();
      const name = error instanceof DOMException ? error.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        assistant().set({ cameraPermission: "denied" });
        assistant().flash("error", "Camera access is blocked. Allow it in your browser's site settings.");
      } else {
        assistant().flash("error", name === "NotFoundError" ? "No camera was found."
          : name === "NotReadableError" ? "The camera is in use by another app."
          : error instanceof Error ? error.message : "The camera could not start.");
      }
    } finally {
      assistant().set({ cameraStarting: false });
    }
  }

  async restartIfDeviceChanged() {
    if (this.stream && useSettings.getState().cameraDeviceId !== this.deviceId) {
      this.stop();
      await this.start();
    }
  }

  stop() {
    this.session++;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
    this.video = null;
    this.renderer?.dispose();
    this.renderer = null;
    this.unload(this.face);
    this.unload(this.hand);
    this.landmarks = null;
    this.gestures.reset();
    this.lastVideoTime = -1;
    assistant().set({ cameraOn: false, cameraExpanded: false, faceDetected: false, visionStatus: "", detectedPose: "", gestureFeedback: null });
  }

  private unload<T extends { close: () => void }>(s: Slot<T>) {
    s.task?.close();
    s.task = null;
    s.key = "";
    s.loading = s.failed = false;
  }

  /** Load or release a model to match settings. */
  private ensure<T extends { close: () => void }>(s: Slot<T>, wanted: boolean, key: string, load: () => Promise<T>, what: string) {
    if (!wanted) {
      if (s.task || s.failed) this.unload(s);
      return;
    }
    if (s.key !== key && !s.loading) this.unload(s);
    if (s.task || s.loading || s.failed) return;
    s.loading = true;
    s.key = key;
    const session = this.session;
    assistant().set({ visionStatus: `Loading ${what}…` });
    load().then(
      (task) => {
        if (session !== this.session) return task.close();
        s.task = task;
        s.loading = false;
        assistant().set({ visionStatus: "" });
      },
      () => {
        if (session !== this.session) return;
        s.loading = false;
        s.failed = true;
        assistant().set({ visionStatus: `${what} unavailable` });
        assistant().notify(`Could not load ${what}. Check your connection, then turn it off and on again.`, "error");
      },
    );
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const video = this.video;
    if (!video || !this.renderer || video.readyState < 2 || document.hidden) return;
    const settings = useSettings.getState();

    this.ensure(this.face, settings.faceTracking, "face", loadFaceLandmarker, "face tracking");
    this.ensure(this.hand, settings.gesturesEnabled, `hand:${settings.gestureConfidence}`,
      () => loadHandLandmarker(settings.gestureConfidence), "gesture recognition");
    if (settings.faceTracking && !this.meshes) void faceMeshes().then((m) => { this.meshes = m; });

    const fresh = video.currentTime !== this.lastVideoTime;
    this.lastVideoTime = video.currentTime;
    try {
      if (fresh) {
        this.landmarks = this.face.task ? (this.face.task.detectForVideo(video, now).faceLandmarks[0] ?? null) : null;
        if (assistant().faceDetected !== Boolean(this.landmarks)) assistant().set({ faceDetected: Boolean(this.landmarks) });
        // Hands run at about 20 fps to leave room for rendering.
        if (this.hand.task && now - this.lastHandAt >= 50) {
          this.lastHandAt = now;
          this.recognise(this.hand.task, video, now, settings.gestureConfidence);
        }
      }
      if (!settings.gesturesEnabled && assistant().detectedPose) assistant().set({ detectedPose: "" });
      this.renderer.render(video, settings.filter, this.landmarks, this.meshes, now);
    } catch (error) {
      console.warn("[camera] frame skipped", error);
    }
  };

  private recognise(task: HandLandmarker, video: HTMLVideoElement, now: number, confidence: number) {
    const result = task.detectForVideo(video, now);
    const score = result.handedness[0]?.[0]?.score ?? 0;
    const hand = score >= confidence ? (result.landmarks[0] ?? null) : null;
    const gesture = this.gestures.update(hand, now, video.videoWidth / video.videoHeight);
    const pose = this.gestures.current;
    const label = !hand ? "" : pose === "none" ? "Hand in view" : GESTURE_LABELS[pose];
    if (assistant().detectedPose !== label) assistant().set({ detectedPose: label });
    if (!gesture) return;
    if (useSettings.getState().gestureFeedback) assistant().set({ gestureFeedback: { label: GESTURE_LABELS[gesture], at: now } });
    performAction(useSettings.getState().gestureMap[gesture]);
  }
}

export const camera = new CameraEngine();
