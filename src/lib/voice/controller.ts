import { microphone, type MicFrame } from "@/lib/audio/mic";
import { pcm16ToBase64 } from "@/lib/audio/pcm";
import { player } from "@/lib/audio/player";
import { LiveClient } from "@/lib/gemini/live";
import { startWake, type StopWake } from "@/lib/wakeword";
import { useAssistant } from "@/stores/assistant";
import { useChat } from "@/stores/chat";
import { useSettings } from "@/stores/settings";

const IDLE_WITH_WAKE = 30_000;
const IDLE_WITHOUT_WAKE = 120_000;
const SPEECH_RMS = 0.02;

const assistant = () => useAssistant.getState();
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Coordinates mic ownership, the Live session, playback and wake word. */
class VoiceController {
  private releaseMic: (() => void) | null = null;
  private starting = false;
  private stopWake: StopWake | null = null;
  private wakeQueue: Promise<void> = Promise.resolve();
  private wakeSignature = "";
  private turnOpen = false;
  private muteTurn = false;
  private lastActivity = 0;
  private speechSeen = false;
  private silentSince = 0;
  private idleTimer: ReturnType<typeof setInterval> | undefined;
  private replyTimer: ReturnType<typeof setTimeout> | undefined;

  readonly live = new LiveClient({
    audio: (data, rate) => {
      this.turnOpen = true;
      this.touch();
      this.awaiting(false);
      if (!this.muteTurn) player.enqueue(data, rate);
    },
    transcript: (role, text) => {
      this.touch();
      if (role === "assistant") { this.turnOpen = true; this.awaiting(false); }
      if (!(role === "assistant" && this.muteTurn)) useChat.getState().stream(role, text);
    },
    interrupted: () => {
      player.stop();
      this.endTurn();
    },
    turnComplete: () => this.endTurn(),
    toolCall: () => { this.turnOpen = true; this.touch(); this.awaiting(false); },
    status: (status) => {
      assistant().set({ connection: status });
      assistant().signal({ connecting: status === "connecting" || status === "reconnecting" });
    },
    failed: (text) => {
      this.stopListening(false);
      player.stop();
      this.awaiting(false);
      assistant().set({ connection: "error" });
      assistant().flash("error", text);
    },
  });

  init() {
    player.onPlayingChange = (playing) => { this.touch(); assistant().signal({ outputPlaying: playing }); };
    microphone.onEnded = () => {
      this.releaseMic = null;
      assistant().signal({ micStreaming: false });
      assistant().flash("error", "The microphone was disconnected.");
    };
    this.applyOutput();
  }

  applyOutput() {
    const { voiceOutput, volume } = useSettings.getState();
    player.setVolume(voiceOutput ? volume : 0);
  }

  get listening() { return this.releaseMic !== null; }

  private touch() { this.lastActivity = Date.now(); }

  private awaiting(value: boolean) {
    clearTimeout(this.replyTimer);
    if (value) this.replyTimer = setTimeout(() => assistant().signal({ awaitingReply: false }), 10_000);
    if (assistant().awaitingReply !== value) assistant().signal({ awaitingReply: value });
  }

  private endTurn() {
    this.turnOpen = false;
    this.muteTurn = false;
    this.awaiting(false);
    useChat.getState().endTurn();
  }

  private async ready() {
    if (assistant().paused) await this.setPaused(false);
    await player.unlock();
    await this.live.connect(useSettings.getState().voiceName);
  }

  private onFrame = ({ pcm, rms }: MicFrame) => {
    const { bargeIn } = useSettings.getState();
    if (!bargeIn && player.playing) return;
    this.live.sendAudio(pcm16ToBase64(pcm));
    // Local end-of-speech detection, only to show the "thinking" state.
    const now = Date.now();
    if (rms > SPEECH_RMS && !player.playing) {
      this.speechSeen = true;
      this.silentSince = 0;
      this.touch();
      this.awaiting(false);
    } else if (this.speechSeen) {
      this.silentSince ||= now;
      if (now - this.silentSince > 800) {
        this.speechSeen = false;
        if (!this.turnOpen) this.awaiting(true);
      }
    }
  };

  async activate() {
    if (!useSettings.getState().voiceActivation) {
      assistant().notify("Voice input is off. Turn it on in Settings.", "error");
      return;
    }
    if (this.releaseMic || this.starting) return;
    this.starting = true;
    try {
      await this.ready();
      // The session may have been closed or Gizmo paused while connecting.
      if (!this.live.connected || assistant().paused) return this.syncWake();
      await this.stopWakeNow();
      this.releaseMic = await microphone.subscribe(this.onFrame, useSettings.getState().micDeviceId);
      assistant().set({ micPermission: "granted" });
      assistant().signal({ micStreaming: true });
      this.touch();
      clearInterval(this.idleTimer);
      this.idleTimer = setInterval(() => {
        const limit = useSettings.getState().wakeWord ? IDLE_WITH_WAKE : IDLE_WITHOUT_WAKE;
        const busy = player.playing || this.turnOpen || assistant().toolsRunning > 0;
        if (!busy && Date.now() - this.lastActivity > limit) this.stopListening();
      }, 2000);
    } catch (error) {
      if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")) {
        assistant().set({ micPermission: "denied" });
        assistant().flash("error", "Microphone access is blocked. Allow it in your browser's site settings.");
      } else {
        assistant().flash("error", message(error));
      }
      this.syncWake();
    } finally {
      this.starting = false;
    }
  }

  stopListening(restartWake = true) {
    clearInterval(this.idleTimer);
    if (this.releaseMic) {
      this.releaseMic();
      this.releaseMic = null;
      this.live.endAudio();
    }
    this.speechSeen = false;
    assistant().signal({ micStreaming: false });
    if (restartWake) this.syncWake();
  }

  toggleListening() {
    if (this.releaseMic) this.stopListening();
    else void this.activate();
  }

  async sendText(text: string) {
    const value = text.trim().slice(0, 8000);
    if (!value) return false;
    try {
      await this.ready();
      if (!this.live.connected) return false;
      // Typing over a reply cuts it off locally; the server interrupts its side.
      player.stop();
      this.muteTurn = false;
      useChat.getState().endTurn();
      this.live.sendText(value);
      useChat.getState().add({ role: "user", text: value });
      this.awaiting(true);
      return true;
    } catch (error) {
      assistant().flash("error", message(error));
      return false;
    }
  }

  stopSpeaking() {
    if (this.turnOpen) this.muteTurn = true;
    player.stop();
  }

  async setPaused(paused: boolean) {
    assistant().set({ paused });
    if (paused) {
      this.stopListening(false);
      await player.setPaused(true);
      await this.stopWakeNow();
      assistant().notify("Paused");
    } else {
      await player.setPaused(false);
      assistant().notify("Resumed");
      this.syncWake();
    }
  }

  togglePause() { return this.setPaused(!assistant().paused); }

  /** Start or stop the wake-word engine to match settings. Calls are serialised. */
  syncWake() {
    this.wakeQueue = this.wakeQueue.then(() => this.applyWake()).catch(() => {});
    return this.wakeQueue;
  }

  private async stopWakeNow() {
    this.wakeQueue = this.wakeQueue.then(() => this.releaseWake()).catch(() => {});
    await this.wakeQueue;
  }

  private async releaseWake() {
    const stop = this.stopWake;
    this.stopWake = null;
    this.wakeSignature = "";
    assistant().set({ wakeListening: false });
    await stop?.();
  }

  private async applyWake() {
    const s = useSettings.getState();
    const wanted = s.wakeWord && s.voiceActivation && !this.releaseMic && !this.starting && !assistant().paused;
    const signature = wanted ? `${s.wakeEngine}|${s.wakeSensitivity}|${s.micDeviceId}` : "";
    if (signature === this.wakeSignature && (this.stopWake || !wanted)) return;
    await this.releaseWake();
    if (!wanted) {
      assistant().set({ wakeStatus: "off" });
      return;
    }
    assistant().set({ wakeStatus: "starting" });
    try {
      this.stopWake = await startWake({
        engine: s.wakeEngine,
        sensitivity: s.wakeSensitivity,
        micDeviceId: s.micDeviceId,
        onWake: () => { assistant().flash("success"); void this.activate(); },
        onError: (text) => {
          void this.stopWakeNow();
          assistant().set({ wakeStatus: text });
          assistant().notify(text, "error");
        },
      });
      this.wakeSignature = signature;
      assistant().set({ wakeListening: true, wakeStatus: "listening for “Hey Gizmo”" });
    } catch (error) {
      assistant().set({ wakeStatus: message(error) });
      assistant().notify(message(error), "error");
    }
  }

  clearConversation() {
    this.stopListening();
    this.live.close();
    player.stop();
    this.endTurn();
    useChat.getState().clear();
  }

  dispose() {
    this.stopListening(false);
    void this.stopWakeNow();
    player.stop();
    this.live.close();
  }
}

export const voice = new VoiceController();
