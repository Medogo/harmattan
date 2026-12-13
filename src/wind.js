// Wind you can hear: filtered noise that swells as you breathe in. It is
// synthesised here (no audio file) and nothing is recorded: output only.

// level: kite height 0..1, or null for silence.
export function windParams(level) {
  if (level == null) return { gain: 0, freq: 250 };
  const l = Math.max(0, Math.min(1, level));
  return { gain: 0.06 + 0.5 * l * l, freq: 250 + 950 * l };
}

export class Wind {
  constructor() { this.ctx = null; this.muted = false; this.next = 0; }

  // Call from a click, so the browser lets the audio start.
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = new AudioContext();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { // brown noise: softer than white
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass'; this.filter.frequency.value = 250; this.filter.Q.value = 1.2;
    this.gain = ctx.createGain(); this.gain.gain.value = 0;
    src.connect(this.filter).connect(this.gain).connect(ctx.destination);
    src.start();
    this.ctx = ctx;
  }

  update(level) {
    if (!this.ctx || this.ctx.currentTime < this.next) return;
    this.next = this.ctx.currentTime + 0.05;
    const p = windParams(this.muted ? null : level);
    this.gain.gain.setTargetAtTime(p.gain, this.ctx.currentTime, 0.15);
    this.filter.frequency.setTargetAtTime(p.freq, this.ctx.currentTime, 0.15);
  }
}
