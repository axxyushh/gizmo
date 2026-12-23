import { base64ToFloat32 } from "./pcm";

/** Gapless playback of Gemini's 24 kHz PCM, with a level meter for the orb. */
class Player {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private samples = new Uint8Array(512);
  private queue = new Set<AudioBufferSourceNode>();
  private nextAt = 0;
  private volume = 1;
  onPlayingChange: ((playing: boolean) => void) | null = null;

  get playing() { return this.queue.size > 0; }

  /** Call from a user gesture at least once so autoplay rules allow sound. */
  async unlock() {
    this.ensure();
    if (this.context!.state === "suspended" && !this.held) await this.context!.resume();
  }

  private held = false;

  private ensure() {
    if (this.context) return;
    this.context = new AudioContext();
    this.gain = this.context.createGain();
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 512;
    this.gain.gain.value = this.volume;
    this.analyser.connect(this.gain).connect(this.context.destination);
  }

  enqueue(base64: string, rate = 24000) {
    this.ensure();
    const context = this.context!;
    const data = base64ToFloat32(base64);
    if (!data.length) return;
    const buffer = context.createBuffer(1, data.length, rate);
    buffer.copyToChannel(data, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser!);
    this.nextAt = Math.max(this.nextAt, context.currentTime + 0.04);
    source.start(this.nextAt);
    this.nextAt += buffer.duration;
    const wasPlaying = this.playing;
    this.queue.add(source);
    source.onended = () => {
      this.queue.delete(source);
      if (!this.playing) this.onPlayingChange?.(false);
    };
    if (!wasPlaying) this.onPlayingChange?.(true);
  }

  stop() {
    const was = this.playing;
    for (const source of this.queue) {
      source.onended = null;
      try { source.stop(); } catch { /* already stopped */ }
    }
    this.queue.clear();
    this.nextAt = 0;
    if (was) this.onPlayingChange?.(false);
  }

  /** Volume 0 mutes while the meter (and the orb) keeps following the reply. */
  setVolume(v: number) {
    this.volume = v;
    if (this.gain) this.gain.gain.value = v;
  }

  async setPaused(paused: boolean) {
    this.held = paused;
    if (!this.context) return;
    await (paused ? this.context.suspend() : this.context.resume());
  }

  level(): number {
    if (!this.analyser || !this.playing) return 0;
    this.analyser.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (const s of this.samples) sum += ((s - 128) / 128) ** 2;
    return Math.sqrt(sum / this.samples.length);
  }
}

export const player = new Player();
