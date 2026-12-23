"use client";

import { useEffect, useState, type ReactNode } from "react";
import { camera } from "@/lib/camera/engine";
import { ACTION_LABELS, GESTURE_LABELS } from "@/lib/gestures/actions";
import { VOICES } from "@/lib/gemini/config";
import { voice } from "@/lib/voice/controller";
import { useAssistant } from "@/stores/assistant";
import { useNotes } from "@/stores/notes";
import { DEFAULT_GESTURE_MAP, useSettings, type Settings as SettingsShape } from "@/stores/settings";
import { useTasks } from "@/stores/tasks";
import { FILTERS, GESTURES, GESTURE_ACTIONS } from "@/types";

export interface SetupStatus { gemini: boolean; picovoice: boolean; tavily: boolean; accessCodeRequired: boolean }

type BoolKey = { [K in keyof SettingsShape]: SettingsShape[K] extends boolean ? K : never }[keyof SettingsShape];

function Toggle({ k, label, hint }: { k: BoolKey; label: string; hint?: string }) {
  const value = useSettings((s) => s[k]);
  return (
    <label className="toggle">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => useSettings.getState().update({ [k]: e.target.checked })} />
    </label>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field">{label}{children}</label>;
}

function useDevices(kind: MediaDeviceKind, refresh: unknown) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const load = () => navigator.mediaDevices?.enumerateDevices().then((all) => setDevices(all.filter((d) => d.kind === kind && d.deviceId)));
    void load();
    navigator.mediaDevices?.addEventListener("devicechange", load);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", load);
  }, [kind, refresh]);
  return devices;
}

function DeviceSelect({ label, k, kind, refresh }: { label: string; k: "micDeviceId" | "cameraDeviceId"; kind: MediaDeviceKind; refresh: unknown }) {
  const value = useSettings((s) => s[k]);
  const devices = useDevices(kind, refresh);
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => useSettings.getState().update({ [k]: e.target.value })}>
        <option value="">System default</option>
        {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Device ${i + 1}`}</option>)}
      </select>
    </Field>
  );
}

async function clearAll() {
  if (!window.confirm("Delete all conversation history, tasks, notes and settings stored by Gizmo in this browser?")) return;
  voice.clearConversation();
  camera.stop();
  useTasks.getState().clear();
  await useNotes.getState().clear();
  useSettings.getState().reset();
  useAssistant.getState().notify("Local data cleared.");
}

const TABS = ["Voice", "Camera", "Gestures", "Appearance", "Privacy"] as const;

export default function Settings({ status }: { status: SetupStatus | null }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Voice");
  const s = useSettings();
  const a = useAssistant();

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      {tab === "Voice" && (
        <div className="stack" role="tabpanel">
          <Toggle k="voiceActivation" label="Voice input" />
          <Toggle k="wakeWord" label="Wake word “Hey Gizmo”" hint={`Status: ${a.wakeStatus}. Stops when the tab is closed or suspended.`} />
          <Field label="Wake word engine">
            <select value={s.wakeEngine} onChange={(e) => s.update({ wakeEngine: e.target.value as SettingsShape["wakeEngine"] })}>
              <option value="porcupine">Porcupine (on this device)</option>
              <option value="browser">Browser speech (sends audio to your browser vendor)</option>
            </select>
          </Field>
          {s.wakeEngine === "porcupine" && (
            <Field label={`Wake sensitivity ${s.wakeSensitivity.toFixed(2)}`}>
              <input type="range" min={0.1} max={0.9} step={0.05} value={s.wakeSensitivity} onChange={(e) => s.update({ wakeSensitivity: Number(e.target.value) })} />
            </Field>
          )}
          <Toggle k="voiceOutput" label="Voice output" hint="When off, replies appear as captions only." />
          <Field label="Volume">
            <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => s.update({ volume: Number(e.target.value) })} />
          </Field>
          <Field label="Gizmo’s voice">
            <select value={s.voiceName} onChange={(e) => s.update({ voiceName: e.target.value })}>
              {VOICES.map((v) => <option key={v}>{v}</option>)}
            </select>
          </Field>
          <Toggle k="bargeIn" label="Interrupt by speaking" hint="Turn off if Gizmo hears itself through your speakers." />
          <DeviceSelect label="Microphone" k="micDeviceId" kind="audioinput" refresh={a.micPermission} />
        </div>
      )}

      {tab === "Camera" && (
        <div className="stack" role="tabpanel">
          <label className="toggle">
            <span>Camera<small>Permission: {a.cameraPermission}</small></span>
            <input type="checkbox" role="switch" checked={a.cameraOn} disabled={a.cameraStarting} onChange={(e) => (e.target.checked ? void camera.start() : camera.stop())} />
          </label>
          <DeviceSelect label="Camera device" k="cameraDeviceId" kind="videoinput" refresh={a.cameraPermission} />
          <Toggle k="faceTracking" label="Face tracking" hint="Keeps the crop and filter overlays on your face." />
          <Field label="Filter">
            <select value={s.filter} onChange={(e) => s.update({ filter: e.target.value as SettingsShape["filter"] })}>
              {FILTERS.map((f) => <option key={f} value={f}>{f[0]!.toUpperCase() + f.slice(1)}</option>)}
            </select>
          </Field>
          <p className="hint">Camera frames are processed on this device. They are never uploaded, recorded or sent to Gemini.</p>
        </div>
      )}

      {tab === "Gestures" && (
        <div className="stack" role="tabpanel">
          <Toggle k="gesturesEnabled" label="Gesture recognition" hint="Needs the camera on. Voice works without it." />
          <Toggle k="gestureFeedback" label="Show recognised gestures" />
          <p className="hint" aria-live="polite">
            {!s.gesturesEnabled ? "Off." : !a.cameraOn ? "Turn on the camera to start." : a.visionStatus || a.detectedPose || "No hand in view."}
          </p>
          <Field label={`Confidence needed ${Math.round(s.gestureConfidence * 100)}%`}>
            <input type="range" min={0.5} max={0.95} step={0.05} value={s.gestureConfidence} onChange={(e) => s.update({ gestureConfidence: Number(e.target.value) })} />
          </Field>
          {GESTURES.map((g) => (
            <Field key={g} label={GESTURE_LABELS[g]}>
              <select value={s.gestureMap[g]} onChange={(e) => s.update({ gestureMap: { ...s.gestureMap, [g]: e.target.value as SettingsShape["gestureMap"][typeof g] } })}>
                {GESTURE_ACTIONS.map((action) => <option key={action} value={action}>{ACTION_LABELS[action]}</option>)}
              </select>
            </Field>
          ))}
          <button type="button" className="btn" onClick={() => s.update({ gestureMap: DEFAULT_GESTURE_MAP })}>Reset gesture mapping</button>
          <p className="hint">Deleting and opening links always need a click. A thumbs up cannot approve them.</p>
        </div>
      )}

      {tab === "Appearance" && (
        <div className="stack" role="tabpanel">
          <Field label="Orb colour">
            <select value={s.accent} onChange={(e) => s.update({ accent: e.target.value as SettingsShape["accent"] })}>
              <option value="electric">Electric blue</option><option value="violet">Violet</option><option value="cyan">Cyan</option>
            </select>
          </Field>
          <Field label="Animation intensity">
            <input type="range" min={0.2} max={1.4} step={0.1} value={s.intensity} onChange={(e) => s.update({ intensity: Number(e.target.value) })} />
          </Field>
          <Field label="Background">
            <select value={s.theme} onChange={(e) => s.update({ theme: e.target.value as SettingsShape["theme"] })}>
              <option value="black">Deep black</option><option value="charcoal">Charcoal</option>
            </select>
          </Field>
          <Field label="Camera in the orb">
            <select value={s.cameraPresentation} onChange={(e) => s.update({ cameraPresentation: e.target.value as SettingsShape["cameraPresentation"] })}>
              <option value="blend">Blended with the orb</option><option value="clear">Clear</option>
            </select>
          </Field>
        </div>
      )}

      {tab === "Privacy" && (
        <div className="stack" role="tabpanel">
          <dl className="status-list">
            <dt>Camera permission</dt><dd>{a.cameraPermission}</dd>
            <dt>Microphone permission</dt><dd>{a.micPermission}</dd>
            <dt>Gemini API key</dt><dd>{status ? (status.gemini ? "configured" : "missing") : "unknown"}</dd>
            <dt>Picovoice key</dt><dd>{status ? (status.picovoice ? "configured" : "not set") : "unknown"}</dd>
            <dt>Web search</dt><dd>{status ? (status.tavily ? "Tavily" : status.gemini ? "Google Search via Gemini" : "unavailable") : "unknown"}</dd>
          </dl>
          <p className="hint">While you talk, microphone audio and typed text go to Google’s Gemini service. Camera video never leaves this device.</p>
          {status?.accessCodeRequired && (
            <Field label="Access code">
              <input type="password" value={s.accessCode} onChange={(e) => s.update({ accessCode: e.target.value })} autoComplete="off" />
            </Field>
          )}
          <Toggle k="saveHistory" label="Keep conversation history on this device" />
          <button type="button" className="btn" onClick={() => voice.clearConversation()}>Clear conversation history</button>
          <button type="button" className="btn danger" onClick={() => void clearAll()}>Clear all local data</button>
        </div>
      )}
    </>
  );
}
