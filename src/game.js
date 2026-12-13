// Harmattan scene and game rules, drawn on a 2D canvas.
import { Pacer } from './pacer.js';

export const PLAY_PHASES = [
  { dur: 60000, bpm: 12, name: 'Sea breeze' },
  { dur: 60000, bpm: 8, name: 'The wind rises' },
  { dur: 60000, bpm: 6, name: 'Harmattan' },
];

const KENTE = ['#f2b705', '#1f8a4c', '#c8102e', '#f2b705', '#111111'];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;

export class Scene {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.haze = 0;
    this.kiteN = 0.3;          // smoothed kite height 0..1
    this.kiteVel = 0;
    this.tail = [];
    this.bands = [];           // woven tail: one band per ring threaded
    this.scroll = 0;
    this.dust = Array.from({ length: 220 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random(), v: 0.4 + Math.random() }));
    this.sparks = [];
    this.lastNow = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.cv.clientWidth || window.innerWidth;
    const h = this.cv.clientHeight || window.innerHeight;
    this.cv.width = Math.round(w * dpr);
    this.cv.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.W = w; this.H = h;
    this.top = h * 0.1; this.bottom = h * 0.66;
    this.kiteX = w * 0.3;
    this.speed = w * 0.11; // px per second of world time
  }

  yOf(n) { return this.top + (1 - n) * (this.bottom - this.top); }

  // ---- background -------------------------------------------------------
  drawSky(now) {
    const { ctx, W, H } = this;
    const hz = this.haze;
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
    g.addColorStop(0, mix('#2f6f9f', '#a7794a', hz));
    g.addColorStop(0.55, mix('#f4a259', '#c9965f', hz));
    g.addColorStop(1, mix('#ffd6a0', '#d9b58a', hz));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H * 0.72);

    // sun
    const sx = W * 0.8, sy = H * 0.2, r = H * 0.07;
    ctx.save();
    ctx.globalAlpha = 1 - hz * 0.6;
    const sg = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, r * 3);
    sg.addColorStop(0, 'rgba(255,240,200,0.9)');
    sg.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(sx, sy, r * 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = mix('#fff1c9', '#f0dcc0', hz);
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // birds when the sky is clear
    if (hz < 0.25) {
      ctx.save();
      ctx.globalAlpha = (0.25 - hz) * 3;
      ctx.strokeStyle = '#3a2a20'; ctx.lineWidth = 1.6;
      for (let i = 0; i < 4; i++) {
        const bx = ((W * (0.5 + i * 0.13) - this.scroll * 0.15 * (1 + i * 0.1)) % (W * 1.2) + W * 1.2) % (W * 1.2) - W * 0.1;
        const by = H * (0.14 + 0.05 * Math.sin(i * 2 + now / 3000));
        const f = Math.sin(now / 180 + i) * 4;
        ctx.beginPath();
        ctx.moveTo(bx - 9, by - f); ctx.quadraticCurveTo(bx - 4, by - 4, bx, by);
        ctx.quadraticCurveTo(bx + 4, by - 4, bx + 9, by - f);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawGround() {
    const { ctx, W, H } = this;
    const hz = this.haze;
    // sea
    const sg = ctx.createLinearGradient(0, H * 0.72, 0, H * 0.8);
    sg.addColorStop(0, mix('#1f6f8b', '#7f7560', hz));
    sg.addColorStop(1, mix('#2a9db5', '#958568', hz));
    ctx.fillStyle = sg;
    ctx.fillRect(0, H * 0.72, W, H * 0.08);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const y = H * (0.735 + i * 0.011);
      const off = (this.scroll * (0.2 + i * 0.05)) % 40;
      ctx.beginPath();
      for (let x = -off; x < W; x += 40) { ctx.moveTo(x, y); ctx.lineTo(x + 18, y); }
      ctx.stroke();
    }
    // beach
    const bg = ctx.createLinearGradient(0, H * 0.8, 0, H);
    bg.addColorStop(0, mix('#f1d3a1', '#cfae84', hz));
    bg.addColorStop(1, mix('#d9a96a', '#b38c62', hz));
    ctx.fillStyle = bg;
    ctx.fillRect(0, H * 0.8, W, H * 0.2);
    // palms
    const span = W * 0.45;
    for (let i = 0; i < 4; i++) {
      const x = ((i * span - this.scroll * 0.6) % (span * 4) + span * 4) % (span * 4) - span * 0.5;
      this.palm(x, H * 0.86, H * (0.2 + (i % 2) * 0.05));
    }
  }

  palm(x, y, h) {
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = 'rgba(40,26,18,0.85)';
    ctx.lineWidth = h * 0.04; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + h * 0.15, y - h * 0.5, x + h * 0.08, y - h); ctx.stroke();
    const tx = x + h * 0.08, ty = y - h;
    ctx.lineWidth = h * 0.025;
    for (let a = 0; a < 7; a++) {
      const ang = -Math.PI + (a / 6) * Math.PI + Math.sin(this.scroll / 300 + a) * 0.04;
      ctx.beginPath(); ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + Math.cos(ang) * h * 0.25, ty + Math.sin(ang) * h * 0.25 - h * 0.05,
        tx + Math.cos(ang) * h * 0.42, ty + Math.sin(ang) * h * 0.3 + h * 0.12);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawDust(dt) {
    const { ctx, W, H } = this;
    const hz = this.haze;
    if (hz > 0.01) {
      ctx.fillStyle = `rgba(190,140,85,${hz * 0.55})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.save();
    for (const p of this.dust) {
      p.x -= (p.v * (0.05 + hz * 0.25)) * dt;
      p.y += Math.sin(p.x * 20 + p.s * 10) * 0.0004;
      if (p.x < 0) { p.x += 1; p.y = Math.random(); }
      const a = clamp(hz * 1.4 - p.s * 0.5, 0, 0.8);
      if (a <= 0) continue;
      ctx.fillStyle = `rgba(235,200,150,${a})`;
      ctx.fillRect(p.x * W, p.y * H * 0.8, 1.5 + p.s * 2.5, 1 + p.s);
    }
    ctx.restore();
  }

  // ---- kite -------------------------------------------------------------
  drawKite(n, wobble) {
    const { ctx, H } = this;
    const x = this.kiteX, y = this.yOf(n);
    const s = H * 0.045;
    // string to the beach
    ctx.save();
    ctx.strokeStyle = 'rgba(30,20,15,0.6)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y + s);
    ctx.quadraticCurveTo(x - this.W * 0.1, this.H * 0.75, this.W * 0.06, this.H * 0.93); ctx.stroke();
    // tail: a red string until the first ring, then the woven cloth
    if (this.bands.length) {
      const bw = Math.min(14, (x - 12) / this.bands.length);
      const at = (d) => { // ribbon height d px behind the kite, following its path
        const f = Math.min(this.tail.length - 1, d / 7), i = Math.max(0, Math.floor(f));
        const ty = f < 0 ? y : lerp(this.tail[i], this.tail[Math.ceil(f)], f - i);
        return ty + s + Math.sin(d * 0.11 + this.scroll / 40) * 3;
      };
      for (let i = 0; i < this.bands.length; i++) {
        const d = i * bw, right = at(d), left = at(d + bw);
        ctx.save(); // sheared so that neighbouring bands always share an edge
        ctx.transform(1, (right - left) / bw, 0, 1, x - d - bw, left);
        drawBand(ctx, 0, -9, bw + 0.5, 18, this.bands[this.bands.length - 1 - i]); // newest next to the kite
        ctx.restore();
      }
    } else {
    ctx.strokeStyle = '#c8102e'; ctx.lineWidth = 2;
    ctx.beginPath();
    this.tail.forEach((ty, i) => {
      const tx = x - i * 7;
      const yy = ty + Math.sin(i * 0.8 + this.scroll / 40) * 3;
      if (i === 0) ctx.moveTo(tx, yy + s); else ctx.lineTo(tx, yy + s);
    });
    ctx.stroke();
    this.tail.forEach((ty, i) => {
      if (i % 6 !== 5) return;
      ctx.fillStyle = KENTE[(i / 6) % KENTE.length | 0];
      const tx = x - i * 7, yy = ty + s + Math.sin(i * 0.8 + this.scroll / 40) * 3;
      ctx.beginPath(); ctx.moveTo(tx - 5, yy - 4); ctx.lineTo(tx + 5, yy + 4); ctx.lineTo(tx + 5, yy - 4); ctx.lineTo(tx - 5, yy + 4); ctx.fill();
    });
    }
    // body
    ctx.translate(x, y);
    ctx.rotate(clamp(-this.kiteVel * 0.25, -0.35, 0.35) + Math.sin(this.scroll / 25) * 0.03 * (1 + wobble * 4));
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.3); ctx.lineTo(s * 0.9, -s * 0.2); ctx.lineTo(0, s); ctx.lineTo(-s * 0.9, -s * 0.2); ctx.closePath();
    ctx.save(); ctx.clip();
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = KENTE[i % KENTE.length];
      ctx.fillRect(-s, -s * 1.3 + i * (s * 2.3 / 7), s * 2, s * 2.3 / 7 + 0.5);
    }
    ctx.fillStyle = 'rgba(17,17,17,0.85)';
    ctx.fillRect(-s * 0.08, -s * 1.3, s * 0.16, s * 2.3);
    ctx.restore();
    ctx.strokeStyle = '#3a2414'; ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.9, -s * 0.2); ctx.lineTo(s * 0.9, -s * 0.2); ctx.stroke();
    ctx.restore();
  }

  updateKite(target, dt) {
    const prev = this.kiteN;
    const k = 1 - Math.exp(-dt / 0.12);
    this.kiteN += (target - this.kiteN) * k;
    this.kiteVel = dt > 0 ? (this.kiteN - prev) / dt : 0;
    this.tail.unshift(this.yOf(this.kiteN));
    if (this.tail.length > (this.bands.length ? 90 : 36)) this.tail.pop();
  }

  // ---- rings ------------------------------------------------------------
  ringGeom(r) {
    const x = this.kiteX + ((r.t + this.lag - this.T) / 1000) * this.speed;
    return { x, y: this.yOf(r.n), ry: this.ringR * (this.bottom - this.top), rx: this.ringR * (this.bottom - this.top) * 0.32 };
  }

  drawRingHalf(r, front, visible) {
    const { ctx } = this;
    const g = this.ringGeom(r);
    if (g.x < -60 || g.x > this.W + 60) return;
    let alpha = 1;
    // Dust hides rings far ahead: the higher the haze, the shorter you see.
    const sight = lerp(this.W, this.W * 0.18, clamp(this.haze / 0.8, 0, 1));
    const dist = g.x - this.kiteX;
    if (dist > sight) alpha = clamp(1 - (dist - sight) / 80, 0, 1);
    alpha *= visible;
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    const col = r.state === 'pass' ? '#ffe27a' : r.state === 'miss' ? 'rgba(80,50,40,0.55)' : r.state === 'skip' ? 'rgba(120,120,120,0.5)' : '#1f8a4c';
    ctx.lineWidth = Math.max(4, this.H * 0.008);
    ctx.strokeStyle = col;
    if (r.state === 'pass') { ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = 18; }
    ctx.beginPath();
    if (front) ctx.ellipse(g.x, g.y, g.rx, g.ry, 0, -Math.PI / 2, Math.PI / 2);
    else ctx.ellipse(g.x, g.y, g.rx, g.ry, 0, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    if (front && r.state === 'pending') {
      // small pennant on top of the ring
      ctx.fillStyle = '#c8102e';
      ctx.beginPath(); ctx.moveTo(g.x, g.y - g.ry); ctx.lineTo(g.x + 14, g.y - g.ry - 6); ctx.lineTo(g.x, g.y - g.ry - 12); ctx.fill();
    }
    ctx.restore();
  }

  drawGuide(pacer) {
    // Dotted path through the rings: where your breath should take the kite.
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    const sight = lerp(this.W, this.W * 0.18, clamp(this.haze / 0.8, 0, 1));
    for (let x = this.kiteX; x < this.kiteX + sight; x += 14) {
      const t = this.T - this.lag + ((x - this.kiteX) / this.speed) * 1000;
      if (t > pacer.end) break;
      ctx.beginPath(); ctx.arc(x, this.yOf(pacer.target(t)), 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  burst(x, y) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 120;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c: KENTE[i % 4] });
    }
  }

  drawSparks(dt) {
    const { ctx } = this;
    for (const p of this.sparks) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 120 * dt; p.life -= dt * 1.4;
      if (p.life <= 0) continue;
      ctx.globalAlpha = p.life; ctx.fillStyle = p.c;
      ctx.fillRect(p.x, p.y, 4, 4);
    }
    ctx.globalAlpha = 1;
    this.sparks = this.sparks.filter((p) => p.life > 0);
  }
}

// One woven band. Colour follows the ring count, motif follows the wind phase.
function drawBand(ctx, x, y, w, h, band) {
  const base = KENTE[band.n % KENTE.length];
  const ink = base === '#111111' || base === '#c8102e' ? '#f2b705' : '#111111';
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = ink;
  if (band.motif === 0) {            // sea breeze: two weft stripes
    ctx.fillRect(x, y + h * 0.22, w, h * 0.12);
    ctx.fillRect(x, y + h * 0.66, w, h * 0.12);
  } else if (band.motif === 1) {     // rising wind: diamond
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + h * 0.15); ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w / 2, y + h * 0.85); ctx.lineTo(x, y + h / 2);
    ctx.fill();
  } else {                           // harmattan: checks
    for (let i = 0; i < 4; i++) ctx.fillRect(x + (i % 2) * (w / 2), y + i * (h / 4), w / 2, h / 4);
  }
}

// The finished cloth on the results screen (drawn only, never saved).
export function drawCloth(canvas, bands) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!bands.length) return;
  const w = Math.min(32, canvas.width / bands.length);
  const left = (canvas.width - w * bands.length) / 2;
  bands.forEach((b, i) => drawBand(ctx, left + i * w, 0, w + 0.5, canvas.height, b));
}

// One 3-minute flight.
export class Flight {
  constructor(scene, t0) {
    this.scene = scene;
    scene.bands = [];
    this.pacer = new Pacer(t0, PLAY_PHASES);
    this.rings = this.pacer.gateTimes().map((g) => ({ t: g.t, n: this.pacer.target(g.t), state: 'pending', phase: this.pacer.segs.indexOf(g.phase) }));
    this.score = 0; this.streak = 0; this.best = 0;
    this.passed = 0; this.judged = 0;
    this.harmonySum = 0; this.harmonyN = 0;
    this.calmMs = 0; this.playMs = 0;
    this.breathSamples = [];
    this.done = false;
  }

  // T: world (playback) time; lag: pacer->trace lag; kiteTarget: 0..1 or null
  step(now, T, lag, kiteTarget, signalOk, dt, haze) {
    const sc = this.scene;
    sc.T = T; sc.lag = lag;
    const radius = [0.2, 0.18, 0.17][this.pacer.phaseIndex(T - lag)] || 0.17;
    sc.ringR = radius;
    if (kiteTarget != null) sc.updateKite(kiteTarget, dt);
    const tw = T - lag; // pacer time represented at the kite

    if (tw > this.pacer.t0 && tw < this.pacer.end) {
      this.playMs += dt * 1000;
      if (haze < 0.2) this.calmMs += dt * 1000;
      if (signalOk) {
        const err = Math.abs(sc.kiteN - this.pacer.target(tw));
        this.harmonySum += clamp(1 - err / 0.45, 0, 1); this.harmonyN++;
      }
    }

    for (const r of this.rings) {
      if (r.state !== 'pending' || tw < r.t) continue;
      if (!signalOk) { r.state = 'skip'; continue; }
      this.judged++;
      if (Math.abs(sc.kiteN - r.n) <= radius + 0.03) {
        r.state = 'pass'; this.passed++; this.streak++;
        this.best = Math.max(this.best, this.streak);
        this.score += 10 + Math.min(this.streak, 10) * 2;
        sc.bands.push({ n: this.passed - 1, motif: r.phase });
        const g = sc.ringGeom(r); sc.burst(g.x, g.y);
      } else {
        r.state = 'miss'; this.streak = 0;
      }
    }
    if (tw > this.pacer.end + 1500) this.done = true;
  }

  draw(now, dt, signalOk, visible = 1) {
    const sc = this.scene;
    sc.drawSky(now);
    sc.drawGround();
    sc.drawGuide(this.pacer);
    for (const r of this.rings) sc.drawRingHalf(r, false, visible);
    sc.drawKite(sc.kiteN, signalOk ? 0 : 1);
    for (const r of this.rings) sc.drawRingHalf(r, true, visible);
    sc.drawSparks(dt);
    sc.drawDust(dt);
  }

  stats() {
    return {
      score: this.score,
      passed: this.passed,
      total: this.rings.filter((r) => r.state !== 'skip').length,
      streak: this.best,
      harmony: this.harmonyN ? Math.round((this.harmonySum / this.harmonyN) * 100) : 0,
      calm: this.playMs ? Math.round((this.calmMs / this.playMs) * 100) : 0,
    };
  }
}

function mix(a, b, t) {
  const pa = hex(a), pb = hex(b);
  const c = pa.map((v, i) => Math.round(lerp(v, pb[i], clamp(t, 0, 1))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
function hex(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
