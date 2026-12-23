export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "searching" | "success" | "error";

export type ConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting" | "error";

export type PermissionStatus = "unknown" | "prompt" | "granted" | "denied" | "unsupported";

export const FILTERS = ["natural", "neon", "hologram", "cyberpunk", "monochrome", "digital", "ambient"] as const;
export type FilterId = (typeof FILTERS)[number];

export const GESTURES = [
  "open_palm", "peace", "thumbs_up", "thumbs_down", "pinch", "swipe_left", "swipe_right", "fist",
] as const;
export type GestureId = (typeof GESTURES)[number];

export const GESTURE_ACTIONS = [
  "activate_listening", "toggle_pause", "confirm", "cancel", "select", "previous", "next", "stop_speech", "none",
] as const;
export type GestureAction = (typeof GESTURE_ACTIONS)[number];

export interface Source { title: string; url: string }

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  text: string;
  at: number;
  sources?: Source[];
  status?: "running" | "done" | "failed";
}

export interface Task {
  id: string;
  kind: "timer" | "reminder" | "task";
  title: string;
  dueAt: number | null;
  done: boolean;
  notified: boolean;
  createdAt: number;
}

export interface Note { id: string; title: string; body: string; updatedAt: number }

export interface Confirmation {
  id: string;
  title: string;
  detail: string;
  /** Sensitive actions can only be approved with a click, never a gesture. */
  sensitive: boolean;
  confirmLabel: string;
  /** Runs synchronously inside the click, so it may open a tab. */
  onConfirm?: () => void;
  resolve: (approved: boolean) => void;
}
