import { GoogleGenAI, type LiveServerMessage, type Session } from "@google/genai";
import { api } from "@/lib/tools/api";
import { runTool } from "@/lib/tools/executor";
import { liveConfig } from "./config";

export interface LiveHandlers {
  audio: (base64: string, rate: number) => void;
  transcript: (role: "user" | "assistant", text: string) => void;
  interrupted: () => void;
  turnComplete: () => void;
  toolCall: () => void;
  status: (s: "connecting" | "connected" | "reconnecting" | "disconnected") => void;
  failed: (message: string) => void;
}

/** One Live API conversation, surviving server-initiated reconnects. */
export class LiveClient {
  private session: Session | null = null;
  private connecting: Promise<void> | null = null;
  private handle: string | undefined;
  private voice = "Puck";
  private generation = 0;
  private retries = 0;
  private goingAway = false;
  private calls = new Map<string, AbortController>();

  constructor(private handlers: LiveHandlers) {}

  get connected() { return this.session !== null; }

  connect(voice: string): Promise<void> {
    if (voice !== this.voice) { this.close(); this.voice = voice; }
    if (this.session) return Promise.resolve();
    this.connecting ??= this.open("connecting").finally(() => { this.connecting = null; });
    return this.connecting;
  }

  private async open(phase: "connecting" | "reconnecting") {
    const generation = ++this.generation;
    this.handlers.status(phase);
    try {
      const { token, model, apiVersion } = await api<{ token: string; model: string; apiVersion: string }>(
        "/api/session/live", { voice: this.voice, handle: this.handle },
      );
      if (generation !== this.generation) return;
      const ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion } });
      let rejectSetup: (e: Error) => void = () => {};
      const closedEarly = new Promise<never>((_, reject) => { rejectSetup = reject; });
      const pending = ai.live.connect({
        model,
        config: liveConfig(this.voice, this.handle),
        callbacks: {
          onmessage: (m) => { if (generation === this.generation) this.receive(m); },
          onerror: () => rejectSetup(new Error("The voice connection failed.")),
          onclose: (e) => {
            rejectSetup(new Error(e.reason || "The voice connection closed during setup."));
            if (generation === this.generation) this.dropped(e.reason);
          },
        },
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Timed out connecting to Gemini Live.")), 15_000);
      });
      const session = await Promise.race([pending, closedEarly, timeout]).finally(() => clearTimeout(timer));
      if (generation !== this.generation) { session.close(); return; }
      this.session = session;
      this.goingAway = false;
      this.handlers.status("connected");
    } catch (error) {
      if (generation === this.generation) {
        this.generation++;
        this.handlers.status("disconnected");
      }
      throw error;
    }
  }

  private dropped(reason?: string) {
    if (!this.session) return; // setup failures are reported by open()
    this.session = null;
    this.cancelCalls();
    void this.resume(reason);
  }

  private async resume(reason?: string) {
    this.handlers.interrupted();
    while (this.handle && this.retries < 3) {
      const attempt = ++this.retries;
      this.handlers.status("reconnecting");
      const generation = this.generation;
      await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
      if (generation !== this.generation) return; // closed or replaced meanwhile
      try {
        this.connecting = this.open("reconnecting");
        await this.connecting;
        return;
      } catch {
        /* try again */
      } finally {
        this.connecting = null;
      }
    }
    this.handle = undefined;
    this.handlers.status("disconnected");
    this.handlers.failed(reason ? `Voice session ended: ${reason.slice(0, 140)}` : "The voice session ended.");
  }

  private receive(message: LiveServerMessage) {
    const update = message.sessionResumptionUpdate;
    if (update?.resumable && update.newHandle) this.handle = update.newHandle;
    if (message.goAway) this.goingAway = true;

    const content = message.serverContent;
    if (content) {
      this.retries = 0;
      if (content.interrupted) this.handlers.interrupted();
      if (content.inputTranscription?.text) this.handlers.transcript("user", content.inputTranscription.text);
      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) {
          const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType ?? "")?.[1]) || 24000;
          this.handlers.audio(part.inlineData.data, rate);
        }
      }
      if (content.outputTranscription?.text) this.handlers.transcript("assistant", content.outputTranscription.text);
      if (content.turnComplete) {
        this.handlers.turnComplete();
        // Swap connections between turns when the server says it is closing.
        if (this.goingAway && this.handle && this.calls.size === 0) this.rotate();
      }
    }

    for (const id of message.toolCallCancellation?.ids ?? []) this.calls.get(id)?.abort();
    for (const call of message.toolCall?.functionCalls ?? []) void this.execute(call.id ?? "", call.name ?? "", call.args);
  }

  private rotate() {
    const old = this.session;
    this.session = null;
    this.generation++;
    old?.close();
    this.connecting = this.open("reconnecting")
      .catch(() => this.handlers.failed("Could not renew the voice session."))
      .finally(() => { this.connecting = null; });
  }

  private async execute(id: string, name: string, args: unknown) {
    const controller = new AbortController();
    this.calls.set(id, controller);
    this.handlers.toolCall();
    const generation = this.generation;
    const response = await runTool(name, args, controller.signal);
    this.calls.delete(id);
    if (!controller.signal.aborted && generation === this.generation) {
      this.session?.sendToolResponse({ functionResponses: [{ id, name, response }] });
    }
  }

  private cancelCalls() {
    for (const c of this.calls.values()) c.abort();
    this.calls.clear();
  }

  sendAudio(data: string) {
    this.session?.sendRealtimeInput({ audio: { data, mimeType: "audio/pcm;rate=16000" } });
  }

  endAudio() {
    this.session?.sendRealtimeInput({ audioStreamEnd: true });
  }

  sendText(text: string) {
    if (!this.session) throw new Error("Not connected.");
    this.session.sendRealtimeInput({ text });
  }

  close() {
    this.generation++;
    this.cancelCalls();
    const session = this.session;
    this.session = null;
    this.connecting = null;
    this.handle = undefined;
    this.retries = 0;
    session?.close();
    this.handlers.status("disconnected");
  }
}
