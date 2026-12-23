import { create } from "zustand";
import { deriveOrbState, idleSignals, type OrbSignals } from "@/lib/orbState";
import type { Confirmation, ConnectionState, OrbState, PermissionStatus } from "@/types";

interface AssistantStore extends OrbSignals {
  orbState: OrbState;
  connection: ConnectionState;
  paused: boolean;
  wakeListening: boolean;
  wakeStatus: string;
  micPermission: PermissionStatus;
  cameraPermission: PermissionStatus;
  cameraOn: boolean;
  cameraStarting: boolean;
  cameraExpanded: boolean;
  faceDetected: boolean;
  visionStatus: string;
  gestureFeedback: { label: string; at: number } | null;
  detectedPose: string;
  notice: { text: string; tone: "info" | "error" } | null;
  confirmations: Confirmation[];
  highlightedSuggestion: number;

  signal: (patch: Partial<OrbSignals>) => void;
  toolStarted: () => void;
  toolFinished: () => void;
  flash: (kind: "success" | "error", message?: string) => void;
  notify: (text: string, tone?: "info" | "error") => void;
  set: (patch: Partial<Omit<AssistantStore, keyof OrbSignals | "orbState" | "set">>) => void;
  requestConfirmation: (c: Omit<Confirmation, "id" | "resolve">) => Promise<boolean>;
  settleConfirmation: (id: string, approved: boolean) => void;
}

const timers: Partial<Record<"success" | "error" | "notice", ReturnType<typeof setTimeout>>> = {};

function after(key: keyof typeof timers, ms: number, fn: () => void) {
  clearTimeout(timers[key]);
  timers[key] = setTimeout(fn, ms);
}

export const useAssistant = create<AssistantStore>()((set, get) => ({
  ...idleSignals,
  orbState: "idle",
  connection: "disconnected",
  paused: false,
  wakeListening: false,
  wakeStatus: "off",
  micPermission: "unknown",
  cameraPermission: "unknown",
  cameraOn: false,
  cameraStarting: false,
  cameraExpanded: false,
  faceDetected: false,
  visionStatus: "",
  gestureFeedback: null,
  detectedPose: "",
  notice: null,
  confirmations: [],
  highlightedSuggestion: 0,

  signal: (patch) => set((s) => ({ ...patch, orbState: deriveOrbState({ ...s, ...patch }) })),
  toolStarted: () => get().signal({ toolsRunning: get().toolsRunning + 1 }),
  toolFinished: () => get().signal({ toolsRunning: Math.max(0, get().toolsRunning - 1) }),
  flash: (kind, message) => {
    const key = kind === "success" ? "successFlash" : "errorFlash";
    get().signal({ [key]: true });
    after(kind, kind === "success" ? 1200 : 2400, () => get().signal({ [key]: false }));
    if (message) get().notify(message, kind === "error" ? "error" : "info");
  },
  notify: (text, tone = "info") => {
    set({ notice: { text, tone } });
    after("notice", tone === "error" ? 9000 : 4000, () => set({ notice: null }));
  },
  set: (patch) => set(patch),
  requestConfirmation: (c) =>
    new Promise<boolean>((resolve) => {
      set((s) => ({ confirmations: [...s.confirmations, { ...c, id: crypto.randomUUID(), resolve }] }));
    }),
  settleConfirmation: (id, approved) => {
    const item = get().confirmations.find((c) => c.id === id);
    if (!item) return;
    set((s) => ({ confirmations: s.confirmations.filter((c) => c.id !== id) }));
    if (approved) item.onConfirm?.();
    item.resolve(approved);
  },
}));
