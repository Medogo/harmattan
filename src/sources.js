// Signal sources. Both emit the same events:
//   onTrace(batch, arrivalMs)  batch = [{ ts: ms, v: number }]
//   onRate({ breath, breathStable, pulse, pulseStable })
//   onValidation({ ok, code, hint })
//   onStatus(text)
//   onError(text)
import { SmartSpectraSDK, breathingMetrics, cardioMetrics } from '@smartspectra/node-sdk/renderer';
import { decodeMetrics } from '@smartspectra/node-sdk/messages';

const noop = () => {};

function toMs(ts) {
  // protobuf int64 may arrive as a Long object, a number or a string (µs).
  if (ts == null) return NaN;
  if (typeof ts === 'number') return ts / 1000;
  if (typeof ts === 'string') return Number(ts) / 1000;
  if (typeof ts.toNumber === 'function') return ts.toNumber() / 1000;
  return Number(ts) / 1000;
}

function lastOf(arr) {
  return Array.isArray(arr) && arr.length ? arr[arr.length - 1] : null;
}

const VALIDATION_TEXT = {
  1: 'No face found. Sit in front of the camera.',
  2: 'More than one face. Only one player at a time.',
  3: 'Move to the centre of the frame.',
  4: 'Adjust your distance to the camera.',
  5: 'Too dark. Add light in front of you.',
  6: 'Too bright. Avoid light behind or on the camera.',
  7: 'Your chest must be visible. Step back a little.',
  10: 'Camera is adjusting…',
  11: 'Frame rate too low. Close other camera apps.',
  12: 'Too much movement. Stay still, only breathe.',
  13: 'Too close. Move back a little.',
  14: 'Too far. Come a little closer.',
  15: 'Lower the camera or your seat a little.',
  16: 'Raise the camera or your seat a little.',
  17: 'Face the camera.',
};

export class LiveSource {
  constructor(apiKey) {
    this.apiKey = apiKey;
    this.onTrace = noop; this.onRate = noop; this.onValidation = noop;
    this.onStatus = noop; this.onError = noop; this.onStream = noop;
    this.sdk = null;
    this.lastBreath = null; this.lastPulse = null;
  }

  async start() {
    this.sdk = new SmartSpectraSDK({
      apiKey: this.apiKey,
      requestedMetrics: [...breathingMetrics, ...cardioMetrics],
      enableTelemetry: false,          // nothing is sent to Presage for diagnostics
      enableAccumulatedOutput: false,  // we never keep a session history
    });
    const sdk = this.sdk;
    sdk.on('streamAvailable', (stream) => this.onStream(stream));
    sdk.on('processingStatus', (s) => this.onStatus(['uninitialized', 'idle', 'starting', 'running', 'stopping', 'error'][s] || String(s)));
    sdk.on('validationStatus', (code, _ts, hint) => {
      this.onValidation({ ok: code === 0, code, hint: code === 0 ? '' : (VALIDATION_TEXT[code] || hint || 'Adjust your position.') });
    });
    sdk.on('error', (code, message, retryable) => {
      this.onError(`SmartSpectra error ${code}: ${message}${retryable ? ' (retrying)' : ''}`);
    });
    sdk.on('metrics', (buf) => {
      const arrival = performance.now();
      let m;
      try { m = decodeMetrics(buf); } catch (e) { return; }
      const breathing = m.breathing || {};
      const trace = (breathing.upperTrace && breathing.upperTrace.length) ? breathing.upperTrace : (breathing.lowerTrace || []);
      const batch = [];
      for (const s of trace) {
        const ts = toMs(s.timestamp);
        if (Number.isFinite(ts) && Number.isFinite(s.value)) batch.push({ ts, v: s.value });
      }
      if (batch.length) this.onTrace(batch, arrival);

      const br = lastOf(breathing.rate);
      const pr = lastOf(m.cardio && m.cardio.pulseRate);
      if (br) this.lastBreath = br;
      if (pr) this.lastPulse = pr;
      if (br || pr) {
        this.onRate({
          breath: this.lastBreath ? this.lastBreath.value : null,
          breathStable: !!(this.lastBreath && this.lastBreath.stable),
          pulse: this.lastPulse ? this.lastPulse.value : null,
          pulseStable: !!(this.lastPulse && this.lastPulse.stable),
        });
      }
    });
    // Linux: keep auto exposure. The SDK's manual camera lock can turn
    // the picture black on some webcams.
    if (navigator.userAgent.includes('Linux')) {
      sdk._tryLockCameraParameters = () => {};
      // Linux: feed the SDK 640x480 instead of its 1280x720 default, so a
      // modest CPU can keep up. We open this stream, so we also close it.
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' },
      });
      sdk.useMediaStream(this.stream);
      this.onStream(this.stream); // streamAvailable does not fire for our own stream
    }
    await sdk.start();
  }

  async stop() {
    if (!this.sdk) return;
    const sdk = this.sdk;
    this.sdk = null;
    try { await sdk.stop(); } catch (e) { /* ignore */ }
    try { sdk.destroy(); } catch (e) { /* ignore */ }
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop()); // camera off
    this.stream = null;
  }
}

// Keyboard / mouse simulation. Hold SPACE (or the mouse button) to breathe in.
// Clearly labelled in the UI as simulated data. Query options for testing:
//   ?auto=1        follow the pacer automatically
//   ?simlag=1500   add transport latency (ms) to test the calibration
//   ?simflip=1     invert the trace polarity to test the calibration
export class SimSource {
  constructor(opts = {}) {
    this.onTrace = noop; this.onRate = noop; this.onValidation = noop;
    this.onStatus = noop; this.onError = noop; this.onStream = noop;
    this.auto = !!opts.auto;
    this.autoTarget = opts.autoTarget || null; // (realMs) => 0..1
    this.lag = opts.lag || 0;
    this.flip = !!opts.flip;
    this.pressed = false;
    this.level = 0;
    this.pending = [];
    this.stress = 0;
    this.timers = [];
  }

  async start() {
    const down = (e) => { if (e.code === 'Space') { this.pressed = true; e.preventDefault(); } };
    const up = (e) => { if (e.code === 'Space') { this.pressed = false; e.preventDefault(); } };
    const mdown = () => { this.pressed = true; };
    const mup = () => { this.pressed = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('pointerdown', mdown);
    window.addEventListener('pointerup', mup);
    this.unbind = () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('pointerdown', mdown);
      window.removeEventListener('pointerup', mup);
    };
    this.onStatus('running (simulation)');
    this.onValidation({ ok: true, code: 0, hint: '' });

    let last = performance.now();
    let batch = [];
    // 30 Hz samples, delivered in 1 s batches like the real SDK.
    this.timers.push(setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000; last = now;
      let goal;
      if (this.auto && this.autoTarget) goal = this.autoTarget(now);
      else goal = this.pressed ? 1 : 0;
      const k = 1 - Math.exp(-dt / (this.auto ? 0.15 : 0.9));
      this.level += (goal - this.level) * k;
      const v = (this.level + (Math.random() - 0.5) * 0.03) * (this.flip ? -1 : 1);
      batch.push({ ts: now, v });
      if (this.autoTarget) {
        const err = Math.abs(this.autoTarget(now) - this.level);
        this.stress += (err - this.stress) * 0.004;
      }
    }, 33));
    this.timers.push(setInterval(() => {
      const out = batch; batch = [];
      const deliver = () => this.onTrace(out, performance.now());
      if (this.lag > 0) setTimeout(deliver, this.lag); else deliver();
      const pulse = 70 + 30 * this.stress + (Math.random() - 0.5) * 1.5;
      this.onRate({ breath: null, breathStable: false, pulse, pulseStable: true });
    }, 1000));
  }

  async stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    if (this.unbind) this.unbind();
  }
}
