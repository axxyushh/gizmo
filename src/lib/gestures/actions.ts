import { voice } from "@/lib/voice/controller";
import { useAssistant } from "@/stores/assistant";
import { useSettings } from "@/stores/settings";
import type { GestureAction, GestureId } from "@/types";

export const SUGGESTIONS = [
  "What’s the weather in Tokyo?",
  "Help me plan my day",
  "Set a 10 minute focus timer",
  "Draft a polite follow-up email",
] as const;

export const GESTURE_LABELS: Record<GestureId, string> = {
  open_palm: "Open palm", peace: "Peace sign", thumbs_up: "Thumbs up", thumbs_down: "Thumbs down",
  pinch: "Pinch", swipe_left: "Swipe left", swipe_right: "Swipe right", fist: "Closed fist",
};

export const ACTION_LABELS: Record<GestureAction, string> = {
  activate_listening: "Start listening", toggle_pause: "Pause or resume", confirm: "Confirm", cancel: "Cancel",
  select: "Select highlighted item", previous: "Previous filter or suggestion", next: "Next filter or suggestion",
  stop_speech: "Stop speaking", none: "Nothing",
};

function step(dir: 1 | -1) {
  const a = useAssistant.getState();
  if (a.cameraExpanded) {
    useSettings.getState().cycleFilter(dir);
    a.notify(`Filter: ${useSettings.getState().filter}`);
  } else {
    a.set({ highlightedSuggestion: (a.highlightedSuggestion + dir + SUGGESTIONS.length) % SUGGESTIONS.length });
  }
}

export function performAction(action: GestureAction) {
  const a = useAssistant.getState();
  if (a.paused && action !== "toggle_pause") return;
  const pending = a.confirmations.at(-1);
  switch (action) {
    case "activate_listening": void voice.activate(); break;
    case "toggle_pause": void voice.togglePause(); break;
    case "confirm":
    case "select":
      if (pending) {
        if (pending.sensitive) a.notify("This one needs a click or tap to approve.");
        else a.settleConfirmation(pending.id, true);
      } else if (action === "select") {
        void voice.sendText(SUGGESTIONS[a.highlightedSuggestion]!);
      }
      break;
    case "cancel":
      if (pending) a.settleConfirmation(pending.id, false);
      else voice.stopSpeaking();
      break;
    case "previous": step(-1); break;
    case "next": step(1); break;
    case "stop_speech": voice.stopSpeaking(); break;
    case "none": break;
  }
}
