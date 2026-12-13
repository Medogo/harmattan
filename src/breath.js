// BreathTrack turns the SmartSpectra chest-movement trace into a smooth 0..1
// kite height, and learns (during calibration) the polarity of the trace and
// the lag between "the pacer said breathe in" and "the trace went up".
//
// Clock model
//   Samples carry the SDK's own timestamps (ms). We map them onto the local
//   performance.now() clock with offsetMin = min(arrival - lastSampleTs), so the
//   fastest batch ever seen counts as zero transport latency. The remaining
//   real-world delay (capture, processing, the player's own reaction) is what
//   the calibration measures as `lag`.

export class BreathTrack {
  constructor() {
    this.raw = [];           // [{ ts, v }] in SDK time, ascending
    this.batches = [];       // [{ arrival, firstTs }]
    this.offsetMin = Infinity;
    this.sign = 1;
    this.lag = 0;            // ms between pacer and trace (from calibration)
    this.lo = -1; this.hi = 1;
    this.refSpan = 0;        // chest amplitude measured by the calibration; 0 = not yet
    this.lastNormAt = 0;
    this.lastArrival = 0;
  }

  push(batch, arrival) {
    if (!batch.length) return;
    const lastTs = batch[batch.length - 1].ts;
    const off = arrival - lastTs;
    if (off < this.offsetMin) this.offsetMin = off;
    const tail = this.raw.length ? this.raw[this.raw.length - 1].ts : -Infinity;
    for (const s of batch) if (s.ts > tail) this.raw.push(s);
    this.batches.push({ arrival, firstTs: batch[0].ts });
    if (this.batches.length > 12) this.batches.shift();
    this.lastArrival = arrival;
    // keep 60 s
    const cut = lastTs - 60000;
    let i = 0;
    while (i < this.raw.length && this.raw[i].ts < cut) i++;
    if (i) this.raw.splice(0, i);
  }

  // Local time of a sample.
  local(ts) { return ts + this.offsetMin; }

  // Buffering delay so that the playback head always has data.
  get delay() {
    if (!this.batches.length) return 0;
    let d = 0;
    for (const b of this.batches) d = Math.max(d, b.arrival - this.local(b.firstTs));
    return d + 80;
  }

  get hasData() { return this.raw.length > 10; }

  // ms since the last batch arrived
  staleness(now) { return this.lastArrival ? now - this.lastArrival : Infinity; }

  rawAt(localT) {
    const r = this.raw;
    if (!r.length) return 0;
    const ts = localT - this.offsetMin;
    if (ts <= r[0].ts) return r[0].v;
    if (ts >= r[r.length - 1].ts) return r[r.length - 1].v;
    let a = 0, b = r.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (r[m].ts <= ts) a = m; else b = m; }
    const f = (ts - r[a].ts) / Math.max(1e-6, r[b].ts - r[a].ts);
    return r[a].v + (r[b].v - r[a].v) * f;
  }

  // Robust range over the last `windowMs` of data (5th to 95th percentile).
  updateRange(now, windowMs = 25000) {
    if (now - this.lastNormAt < 400 && this.lastNormAt) return;
    this.lastNormAt = now;
    if (!this.raw.length) return;
    const lastTs = this.raw[this.raw.length - 1].ts;
    const vals = [];
    for (let i = this.raw.length - 1; i >= 0 && this.raw[i].ts > lastTs - windowMs; i--) vals.push(this.raw[i].v);
    if (vals.length < 20) return;
    vals.sort((x, y) => x - y);
    const lo = vals[Math.floor(vals.length * 0.05)];
    const hi = vals[Math.floor(vals.length * 0.95)];
    if (hi - lo <= 1e-9) return;
    // Until calibrated, follow the data: a start-up jolt must not stick.
    if (!this.refSpan) { this.lo = lo; this.hi = hi; return; }
    // Breath held: keep the scale, so the kite flies level instead of having
    // tiny movements stretched over the whole sky.
    if (this.holding(this.refSpan)) return;
    const span = this.hi - this.lo;
    // Otherwise grow at once, but never past twice the calibrated amplitude (a
    // jolt must not flatten the flight), and shrink slowly (2% per update), so
    // the flat stretch left by a hold does not magnify the breaths that follow.
    const excess = Math.max(0, (hi - lo) - 2 * this.refSpan) / 2;
    const l = lo + excess, h = hi - excess;
    const pad = Math.max(0, span * 0.98 - (h - l)) / 2;
    this.lo = l - pad; this.hi = h + pad;
  }

  // Has the trace stayed almost still for the last 3 s?
  holding(span) {
    const r = this.raw;
    const from = r[r.length - 1].ts - 3000;
    if (r[0].ts > from) return false;
    let min = Infinity, max = -Infinity;
    for (let i = r.length - 1; i >= 0 && r[i].ts >= from; i--) { min = Math.min(min, r[i].v); max = Math.max(max, r[i].v); }
    return max - min < span * 0.15;
  }

  // 0 = fully exhaled, 1 = fully inhaled, at local time localT.
  norm(localT) {
    const v = this.rawAt(localT);
    let n = (v - this.lo) / (this.hi - this.lo);
    if (this.sign < 0) n = 1 - n;
    // a little headroom so peaks reach the ring centre, not beyond the sky
    return Math.max(-0.05, Math.min(1.05, n));
  }

  // Cross-correlate the trace with the pacer target over [from, to] (local ms).
  // target(t) returns 0..1. Returns { sign, lag, quality }.
  calibrate(target, from, to) {
    const step = 50;
    const xs = [];
    for (let t = from; t <= to; t += step) xs.push(t);
    const trace = xs.map((t) => this.rawAt(t));
    let best = { r: 0, lag: 0 };
    for (let lag = 0; lag <= 4000; lag += 50) {
      const tgt = xs.map((t) => target(t - lag));
      const r = pearson(trace, tgt);
      if (Math.abs(r) > Math.abs(best.r)) best = { r, lag };
    }
    return { sign: best.r >= 0 ? 1 : -1, lag: best.lag, quality: Math.abs(best.r) };
  }

  apply({ sign, lag }) { this.sign = sign; this.lag = lag; this.refSpan = this.hi - this.lo; }

  // Forget the reference scale (calibration is starting again).
  unlock() { this.refSpan = 0; }

  // Last `ms` of normalised trace in local time, for the calibration sparkline.
  recent(now, ms) {
    const out = [];
    const head = now - this.delay;
    for (let t = head - ms; t <= head; t += 50) out.push(this.norm(t));
    return out;
  }
}

function pearson(a, b) {
  const n = a.length;
  if (n < 3) return 0;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    sab += x * y; saa += x * x; sbb += y * y;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}
