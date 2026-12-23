// Resamples the microphone to 16 kHz mono PCM16 and posts 512-sample frames
// (the frame size Porcupine expects; Gemini Live accepts it too).
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.pos = 0;
    this.sum = 0;
    this.count = 0;
    this.frame = new Int16Array(512);
    this.len = 0;
    this.energy = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      // box-filter decimation: average the input samples behind each output one
      this.sum += channel[i];
      this.count++;
      this.pos++;
      while (this.pos >= this.step) {
        this.pos -= this.step;
        const value = Math.max(-1, Math.min(1, this.count ? this.sum / this.count : channel[i]));
        this.sum = 0;
        this.count = 0;
        this.energy += value * value;
        this.frame[this.len++] = value < 0 ? value * 0x8000 : value * 0x7fff;
        if (this.len === 512) {
          const pcm = this.frame.slice();
          this.port.postMessage({ pcm, rms: Math.sqrt(this.energy / 512) }, [pcm.buffer]);
          this.len = 0;
          this.energy = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("pcm-capture", PcmCapture);
