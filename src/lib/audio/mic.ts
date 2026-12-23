/**
 * The only owner of the microphone. Consumers (wake word, Gemini) subscribe to
 * 16 kHz frames; the device opens with the first subscriber and is released
 * with the last, so two engines never compete for it.
 */
export interface MicFrame { pcm: Int16Array; rms: number }
type Listener = (frame: MicFrame) => void;

class Microphone {
  private listeners = new Set<Listener>();
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private opening: Promise<void> | null = null;
  private deviceId = "";
  level = 0;
  onEnded: (() => void) | null = null;

  get active() { return this.stream !== null; }

  async subscribe(listener: Listener, deviceId = ""): Promise<() => void> {
    this.listeners.add(listener);
    try {
      if (this.stream && deviceId !== this.deviceId) this.close();
      await this.open(deviceId);
    } catch (error) {
      this.listeners.delete(listener);
      throw error;
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.close();
    };
  }

  private open(deviceId: string): Promise<void> {
    if (this.stream) return Promise.resolve();
    this.opening ??= this.start(deviceId).finally(() => { this.opening = null; });
    return this.opening;
  }

  private async start(deviceId: string) {
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") {
      throw new Error("This browser cannot capture microphone audio. Use HTTPS or localhost in a current browser.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
        ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
      },
    });
    try {
      const context = new AudioContext();
      await context.audioWorklet.addModule("/worklets/pcm-capture.js");
      await context.resume();
      const node = new AudioWorkletNode(context, "pcm-capture");
      node.port.onmessage = (event: MessageEvent<MicFrame>) => {
        this.level = event.data.rms;
        for (const listener of this.listeners) listener(event.data);
      };
      context.createMediaStreamSource(stream).connect(node);
      // A silent sink keeps the graph pulling in every browser.
      const sink = context.createGain();
      sink.gain.value = 0;
      node.connect(sink).connect(context.destination);
      stream.getAudioTracks()[0]?.addEventListener("ended", () => {
        this.close();
        this.listeners.clear();
        this.onEnded?.();
      });
      this.stream = stream;
      this.context = context;
      this.deviceId = deviceId;
      // Everyone may have unsubscribed while the permission prompt was open.
      if (this.listeners.size === 0) this.close();
    } catch (error) {
      stream.getTracks().forEach((t) => t.stop());
      throw error;
    }
  }

  private close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.context?.close();
    this.stream = null;
    this.context = null;
    this.level = 0;
  }
}

export const microphone = new Microphone();
