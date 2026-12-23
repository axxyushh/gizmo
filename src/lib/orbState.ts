import type { OrbState } from "@/types";

/** Facts reported by the running systems. The orb state is derived from these, never set directly. */
export interface OrbSignals {
  errorFlash: boolean;
  successFlash: boolean;
  toolsRunning: number;
  outputPlaying: boolean;
  awaitingReply: boolean;
  connecting: boolean;
  micStreaming: boolean;
}

export const idleSignals: OrbSignals = {
  errorFlash: false, successFlash: false, toolsRunning: 0, outputPlaying: false,
  awaitingReply: false, connecting: false, micStreaming: false,
};

/** Single precedence order, so two states can never be active at once. */
export function deriveOrbState(s: OrbSignals): OrbState {
  if (s.errorFlash) return "error";
  if (s.outputPlaying) return "speaking";
  if (s.toolsRunning > 0) return "searching";
  if (s.successFlash) return "success";
  if (s.awaitingReply || s.connecting) return "thinking";
  if (s.micStreaming) return "listening";
  return "idle";
}
