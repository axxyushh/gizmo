import { microphone } from "@/lib/audio/mic";
import { api } from "@/lib/tools/api";
import { WAKE_PHRASE } from "./phrase";

export { WAKE_PHRASE } from "./phrase";

export interface WakeOptions {
  engine: "porcupine" | "browser";
  sensitivity: number;
  micDeviceId: string;
  onWake: () => void;
  onError: (message: string) => void;
}
export type StopWake = () => Promise<void>;

export const KEYWORD_PATH = "/models/porcupine/hey_gizmo_wasm.ppn";
const MODEL_PATH = "/models/porcupine/porcupine_params.pv";

async function porcupine(o: WakeOptions): Promise<StopWake> {
  const head = await fetch(KEYWORD_PATH, { method: "HEAD" });
  if (!head.ok || head.headers.get("content-type")?.includes("text/html")) {
    throw new Error("Wake word model missing: add public/models/porcupine/hey_gizmo_wasm.ppn (see README).");
  }
  const { accessKey } = await api<{ accessKey: string }>("/api/wakeword", {});
  const { PorcupineWorker } = await import("@picovoice/porcupine-web");
  const worker = await PorcupineWorker.create(
    accessKey,
    { publicPath: KEYWORD_PATH, label: "Hey Gizmo", sensitivity: o.sensitivity, forceWrite: true },
    () => o.onWake(),
    { publicPath: MODEL_PATH, forceWrite: true },
    { processErrorCallback: (e) => o.onError(e.message) },
  );
  try {
    // 512 samples at 16 kHz, matching Porcupine's frame length.
    const release = await microphone.subscribe(({ pcm }) => worker.process(pcm.slice()), o.micDeviceId);
    return async () => {
      release();
      await worker.release();
      worker.terminate();
    };
  } catch (error) {
    worker.terminate();
    throw error;
  }
}

interface Recognition {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void; abort: () => void;
}

/** Opt-in fallback. The browser vendor's speech service receives the audio. */
function browserSpeech(o: WakeOptions): StopWake {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) throw new Error("This browser has no speech recognition. Use Porcupine or the mic button.");
  const recognition = new Ctor();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-US";
  let stopped = false;
  let restart: ReturnType<typeof setTimeout> | undefined;
  recognition.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (!stopped && WAKE_PHRASE.test(e.results[i]![0]!.transcript)) {
        stopped = true;
        recognition.abort();
        o.onWake();
        return;
      }
    }
  };
  recognition.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    stopped = true;
    o.onError(`Browser wake word stopped: ${e.error}`);
  };
  recognition.onend = () => {
    if (!stopped) restart = setTimeout(() => { if (!stopped) recognition.start(); }, 400);
  };
  recognition.start();
  return async () => {
    stopped = true;
    clearTimeout(restart);
    recognition.abort();
  };
}

export async function startWake(o: WakeOptions): Promise<StopWake> {
  return o.engine === "browser" ? browserSpeech(o) : porcupine(o);
}
