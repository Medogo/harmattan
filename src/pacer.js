// A breathing pacer: a smooth target curve with phases of decreasing rate.
// target(t) is 0..1 (0 = exhaled, 1 = inhaled); t in ms on the local clock.

export class Pacer {
  // phases: [{ dur: ms, bpm: breaths per minute }]
  constructor(t0, phases) {
    this.t0 = t0;
    this.segs = [];
    let t = t0, phi = 0;
    for (const p of phases) {
      const period = 60000 / p.bpm;
      this.segs.push({ start: t, end: t + p.dur, phi0: phi, period, bpm: p.bpm });
      phi += (2 * Math.PI * p.dur) / period;
      t += p.dur;
    }
    this.end = t;
  }

  seg(t) {
    const s = this.segs;
    if (t < s[0].start) return s[0];
    for (const x of s) if (t < x.end) return x;
    return s[s.length - 1];
  }

  phase(t) {
    const s = this.seg(t);
    return s.phi0 + (2 * Math.PI * (t - s.start)) / s.period;
  }

  // Start exhaled, rise on the first inhale.
  target(t) { return 0.5 - 0.38 * Math.cos(this.phase(t)); }

  inhaling(t) { return Math.sin(this.phase(t)) > 0; }

  bpm(t) { return this.seg(t).bpm; }

  phaseIndex(t) { return this.segs.indexOf(this.seg(t)); }

  // Times where the phase crosses k*pi/2 (top, bottom and both midpoints).
  gateTimes() {
    const out = [];
    for (const s of this.segs) {
      const phiEnd = s.phi0 + (2 * Math.PI * (s.end - s.start)) / s.period;
      let k = Math.ceil(s.phi0 / (Math.PI / 2) + 1e-9);
      for (;;) {
        const phi = k * (Math.PI / 2);
        if (phi >= phiEnd - 1e-9) break;
        const t = s.start + ((phi - s.phi0) / (2 * Math.PI)) * s.period;
        if (t - this.t0 > 3000) out.push({ t, phase: s, k });
        k++;
      }
    }
    return out;
  }
}
