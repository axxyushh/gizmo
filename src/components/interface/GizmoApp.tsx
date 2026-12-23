"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  FiArrowUp, FiCheckSquare, FiMaximize2, FiMessageSquare, FiMic, FiMicOff, FiMinimize2,
  FiPause, FiPlay, FiSettings, FiSquare, FiVideo, FiVideoOff, FiVolume2, FiVolumeX,
} from "react-icons/fi";
import Conversation, { Sources } from "@/components/chat/Conversation";
import OrbStage from "@/components/orb/OrbStage";
import Settings, { type SetupStatus } from "@/components/settings/Settings";
import { useReminders } from "@/hooks/useReminders";
import { camera } from "@/lib/camera/engine";
import { SUGGESTIONS } from "@/lib/gestures/actions";
import { voice } from "@/lib/voice/controller";
import { useAssistant } from "@/stores/assistant";
import { useChat } from "@/stores/chat";
import { useSettings } from "@/stores/settings";
import { FILTERS } from "@/types";
import Drawer from "./Drawer";
import Workspace from "./Workspace";

const GREETING = "Hey! What are we working on today?";
const STATE_TEXT = {
  idle: "", listening: "Listening", thinking: "Thinking", speaking: "Speaking",
  searching: "Working on it", success: "Done", error: "Something went wrong",
} as const;

type Panel = "chat" | "tasks" | "settings" | null;

function StatusBar() {
  const connection = useAssistant((s) => s.connection);
  const mic = useAssistant((s) => s.micStreaming);
  const micPermission = useAssistant((s) => s.micPermission);
  const cameraOn = useAssistant((s) => s.cameraOn);
  const cameraPermission = useAssistant((s) => s.cameraPermission);
  const wake = useAssistant((s) => s.wakeListening);
  const items = [
    { on: connection === "connected", bad: connection === "error", text: connection === "connected" ? "Connected" : connection === "error" ? "Connection lost" : connection === "disconnected" ? "Standby" : "Connecting" },
    { on: mic || wake, bad: micPermission === "denied", text: micPermission === "denied" ? "Mic blocked" : mic ? "Mic live" : wake ? "Waiting for “Hey Gizmo”" : "Mic off" },
    { on: cameraOn, bad: cameraPermission === "denied", text: cameraPermission === "denied" ? "Camera blocked" : cameraOn ? "Camera on, stays on device" : "Camera off" },
  ];
  return (
    <ul className="status" aria-label="Status">
      {items.map((i, n) => <li key={n} data-on={i.on} data-bad={i.bad}>{i.text}</li>)}
    </ul>
  );
}

function Caption() {
  const state = useAssistant((s) => s.orbState);
  const last = useChat((s) => s.messages.at(-1));
  const reply = useChat((s) => s.messages.findLast((m) => m.role === "assistant" || m.role === "user"));
  const fresh = last !== undefined;
  return (
    <div className="caption">
      <p className="state" role="status">{STATE_TEXT[state] || "\u00a0"}</p>
      {!fresh ? <h1>{GREETING}</h1> : (
        <>
          <p className="line" data-role={reply?.role}>{reply?.text}</p>
          {reply?.sources && <Sources items={reply.sources.slice(0, 4)} />}
          {last?.role === "tool" && <p className="hint">{last.text}</p>}
        </>
      )}
    </div>
  );
}

function CameraBar() {
  const on = useAssistant((s) => s.cameraOn);
  const expanded = useAssistant((s) => s.cameraExpanded);
  const vision = useAssistant((s) => s.visionStatus);
  const face = useAssistant((s) => s.faceDetected);
  const filter = useSettings((s) => s.filter);
  const tracking = useSettings((s) => s.faceTracking);
  if (!on) return null;
  return (
    <div className="camera-bar">
      <div className="filters" role="radiogroup" aria-label="Camera filter">
        {FILTERS.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => useSettings.getState().update({ filter: f })}>{f}</button>
        ))}
      </div>
      <div className="row center">
        <button type="button" className="text-btn" onClick={() => useAssistant.getState().set({ cameraExpanded: !expanded })}>
          {expanded ? <FiMinimize2 /> : <FiMaximize2 />} {expanded ? "Shrink view" : "Expand view"}
        </button>
        <span className="hint">{vision || (tracking ? (face ? "Face tracked" : "Looking for a face") : "Face tracking off")}</span>
      </div>
    </div>
  );
}

function Dock() {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const listening = useAssistant((s) => s.micStreaming);
  const cameraOn = useAssistant((s) => s.cameraOn);
  const cameraStarting = useAssistant((s) => s.cameraStarting);
  const playing = useAssistant((s) => s.outputPlaying);
  const paused = useAssistant((s) => s.paused);
  const output = useSettings((s) => s.voiceOutput);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    if (await voice.sendText(draft)) setDraft("");
    setSending(false);
  };

  return (
    <form className="dock" onSubmit={submit}>
      <button type="button" className="icon-btn big" data-active={listening} aria-pressed={listening} onClick={() => voice.toggleListening()} aria-label={listening ? "Stop listening" : "Start listening"} title={listening ? "Stop listening" : "Start listening"}>
        {listening ? <FiMic /> : <FiMicOff />}
      </button>
      <button type="button" className="icon-btn big" data-active={cameraOn} aria-pressed={cameraOn} disabled={cameraStarting} onClick={() => (cameraOn ? camera.stop() : void camera.start())} aria-label={cameraOn ? "Turn camera off" : "Turn camera on"} title={cameraOn ? "Turn camera off" : "Turn camera on"}>
        {cameraOn ? <FiVideo /> : <FiVideoOff />}
      </button>
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message Gizmo" aria-label="Message Gizmo" maxLength={8000} enterKeyHint="send" />
      {playing && (
        <button type="button" className="icon-btn" onClick={() => voice.stopSpeaking()} aria-label="Stop speaking" title="Stop speaking"><FiSquare /></button>
      )}
      <button type="button" className="icon-btn optional" onClick={() => useSettings.getState().update({ voiceOutput: !output })} aria-label={output ? "Mute voice" : "Unmute voice"} title={output ? "Mute voice" : "Unmute voice"}>
        {output ? <FiVolume2 /> : <FiVolumeX />}
      </button>
      <button type="button" className="icon-btn optional" aria-pressed={paused} onClick={() => void voice.togglePause()} aria-label={paused ? "Resume Gizmo" : "Pause Gizmo"} title={paused ? "Resume Gizmo" : "Pause Gizmo"}>
        {paused ? <FiPlay /> : <FiPause />}
      </button>
      <button type="submit" className="icon-btn send" disabled={!draft.trim() || sending} aria-label="Send message"><FiArrowUp /></button>
    </form>
  );
}

function ConfirmDialog() {
  const item = useAssistant((s) => s.confirmations[0]);
  return (
    <Drawer open={Boolean(item)} onClose={() => item && useAssistant.getState().settleConfirmation(item.id, false)} title={item?.title ?? "Confirm"}>
      {item && (
        <>
          <p className="confirm-detail">{item.detail}</p>
          <div className="row">
            <button type="button" className="btn primary" onClick={() => useAssistant.getState().settleConfirmation(item.id, true)}>{item.confirmLabel}</button>
            <button type="button" className="btn" onClick={() => useAssistant.getState().settleConfirmation(item.id, false)}>Don’t</button>
          </div>
        </>
      )}
    </Drawer>
  );
}

export default function GizmoApp() {
  const [ready, setReady] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const expanded = useAssistant((s) => s.cameraExpanded);
  const notice = useAssistant((s) => s.notice);
  const feedback = useAssistant((s) => s.gestureFeedback);
  const highlighted = useAssistant((s) => s.highlightedSuggestion);
  const gestures = useSettings((s) => s.gesturesEnabled);
  const theme = useSettings((s) => s.theme);
  const hasMessages = useChat((s) => s.messages.length > 0);
  useReminders(ready);

  useEffect(() => {
    let alive = true;
    void Promise.all([useSettings.persist.rehydrate(), useChat.persist.rehydrate(), import("@/stores/tasks").then((m) => m.useTasks.persist.rehydrate())]).then(() => {
      if (!alive) return;
      voice.init();
      void voice.syncWake();
      setReady(true);
    });
    fetch("/api/status").then((r) => r.json()).then((s: SetupStatus) => alive && setStatus(s)).catch(() => {});

    const unsubscribe = useSettings.subscribe((s, prev) => {
      voice.applyOutput();
      // Rewrite stored history at once, so turning it off removes the saved copy.
      if (s.saveHistory !== prev.saveHistory) useChat.setState({});
      if (s.wakeWord !== prev.wakeWord || s.wakeEngine !== prev.wakeEngine || s.wakeSensitivity !== prev.wakeSensitivity || s.micDeviceId !== prev.micDeviceId || s.voiceActivation !== prev.voiceActivation) {
        if (!s.voiceActivation) voice.stopListening(false);
        else if (s.micDeviceId !== prev.micDeviceId && voice.listening) { voice.stopListening(false); void voice.activate(); }
        void voice.syncWake();
      }
      if (s.cameraDeviceId !== prev.cameraDeviceId) void camera.restartIfDeviceChanged();
    });
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") useAssistant.getState().set({ cameraExpanded: false }); };
    const offline = () => useAssistant.getState().flash("error", "You are offline.");
    window.addEventListener("keydown", escape);
    window.addEventListener("offline", offline);
    return () => {
      alive = false;
      unsubscribe();
      window.removeEventListener("keydown", escape);
      window.removeEventListener("offline", offline);
      voice.dispose();
      camera.stop();
    };
  }, []);

  return (
    <main className="app" data-theme={theme} data-expanded={expanded} data-ready={ready}>
      <header className="top">
        <span className="wordmark">Gizmo</span>
        <StatusBar />
        <nav aria-label="Panels">
          <button type="button" className="icon-btn" onClick={() => setPanel("chat")} aria-label="Open conversation" title="Conversation"><FiMessageSquare /></button>
          <button type="button" className="icon-btn" onClick={() => setPanel("tasks")} aria-label="Open tasks and notes" title="Tasks and notes"><FiCheckSquare /></button>
          <button type="button" className="icon-btn" onClick={() => setPanel("settings")} aria-label="Open settings" title="Settings"><FiSettings /></button>
        </nav>
      </header>

      {status && !status.gemini && (
        <p className="setup" role="alert">
          Gizmo cannot talk yet. Add <code>GEMINI_API_KEY</code> to <code>.env.local</code> (or your host’s environment variables) and restart. Camera, filters, gestures, tasks and notes work without it.
        </p>
      )}

      <OrbStage />

      <div className="under">
        <Caption />
        <CameraBar />
        {(!hasMessages || gestures) && !expanded && (
          <ul className="suggestions" aria-label="Suggestions">
            {SUGGESTIONS.map((text, i) => (
              <li key={text}>
                <button type="button" data-highlighted={gestures && highlighted === i} onClick={() => void voice.sendText(text)}>{text}</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Dock />

      <div className="toasts" aria-live="polite">
        {feedback && <p key={feedback.at} className="gesture-toast">{feedback.label}</p>}
        {notice && <p className="toast" data-tone={notice.tone}>{notice.text}</p>}
      </div>

      <Drawer open={panel === "chat"} onClose={() => setPanel(null)} title="Conversation"><Conversation /></Drawer>
      <Drawer open={panel === "tasks"} onClose={() => setPanel(null)} title="Tasks and notes"><Workspace /></Drawer>
      <Drawer open={panel === "settings"} onClose={() => setPanel(null)} title="Settings"><Settings status={status} /></Drawer>
      <ConfirmDialog />
    </main>
  );
}
