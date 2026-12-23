import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeStorage } from "@/lib/storage/safeStorage";
import { FILTERS, type FilterId, type GestureAction, type GestureId } from "@/types";

export const DEFAULT_GESTURE_MAP: Record<GestureId, GestureAction> = {
  open_palm: "activate_listening",
  peace: "toggle_pause",
  thumbs_up: "confirm",
  thumbs_down: "cancel",
  pinch: "select",
  swipe_left: "previous",
  swipe_right: "next",
  fist: "stop_speech",
};

export interface Settings {
  voiceActivation: boolean;
  wakeWord: boolean;
  wakeEngine: "porcupine" | "browser";
  wakeSensitivity: number;
  voiceOutput: boolean;
  volume: number;
  voiceName: string;
  bargeIn: boolean;
  micDeviceId: string;
  cameraDeviceId: string;
  faceTracking: boolean;
  filter: FilterId;
  gesturesEnabled: boolean;
  gestureFeedback: boolean;
  gestureConfidence: number;
  gestureMap: Record<GestureId, GestureAction>;
  accent: "electric" | "violet" | "cyan";
  theme: "black" | "charcoal";
  intensity: number;
  cameraPresentation: "blend" | "clear";
  saveHistory: boolean;
  accessCode: string;
}

export const DEFAULT_SETTINGS: Settings = {
  voiceActivation: true,
  wakeWord: false,
  wakeEngine: "porcupine",
  wakeSensitivity: 0.6,
  voiceOutput: true,
  volume: 0.9,
  voiceName: "Puck",
  bargeIn: true,
  micDeviceId: "",
  cameraDeviceId: "",
  faceTracking: true,
  filter: "natural",
  gesturesEnabled: false,
  gestureFeedback: true,
  gestureConfidence: 0.7,
  gestureMap: DEFAULT_GESTURE_MAP,
  accent: "electric",
  theme: "black",
  intensity: 1,
  cameraPresentation: "blend",
  saveHistory: true,
  accessCode: "",
};

interface SettingsStore extends Settings {
  update: (patch: Partial<Settings>) => void;
  cycleFilter: (dir: 1 | -1) => void;
  reset: () => void;
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) => set(patch),
      cycleFilter: (dir) =>
        set((s) => ({ filter: FILTERS[(FILTERS.indexOf(s.filter) + dir + FILTERS.length) % FILTERS.length]! })),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    { name: "gizmo.settings", version: 1, storage: safeStorage<SettingsStore>() as never, skipHydration: true },
  ),
);
