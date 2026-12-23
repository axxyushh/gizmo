"use client";

import dynamic from "next/dynamic";
import { Component, useSyncExternalStore, type ReactNode } from "react";
import { camera } from "@/lib/camera/engine";
import { voice } from "@/lib/voice/controller";
import { useAssistant } from "@/stores/assistant";

const Orb = dynamic(() => import("./Orb"), { ssr: false });

/** Without WebGL a static orb is shown; chat, voice and tools still work, the camera does not. */
class OrbBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="orb-fallback" role="img" aria-label="Gizmo orb (3D unavailable on this device)" />;
  }
}

const query = "(prefers-reduced-motion: reduce)";
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(query);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

export default function OrbStage() {
  const reduced = useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
  const cameraOn = useAssistant((s) => s.cameraOn);
  const expanded = useAssistant((s) => s.cameraExpanded);
  const listening = useAssistant((s) => s.micStreaming);
  const state = useAssistant((s) => s.orbState);

  const label = cameraOn ? (expanded ? "Shrink camera view" : "Expand camera view") : listening ? "Stop listening" : "Start listening";
  const press = () => {
    if (camera.active) useAssistant.getState().set({ cameraExpanded: !expanded });
    else voice.toggleListening();
  };

  return (
    <div className="orb-stage" data-state={state}>
      <OrbBoundary>
        <Orb reducedMotion={reduced} />
      </OrbBoundary>
      <button type="button" className="orb-hit" onClick={press} aria-label={label} title={label} aria-pressed={cameraOn ? expanded : listening} />
    </div>
  );
}
