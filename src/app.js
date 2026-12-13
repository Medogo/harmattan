// Harmattan: renderer entry point. Screens: consent -> calibration -> flight -> results.
import { LiveSource, SimSource } from './sources.js';
import { BreathTrack } from './breath.js';
import { Pacer } from './pacer.js';
import { Scene, Flight, PLAY_PHASES, drawCloth } from './game.js';
import { lights, READY_MS } from './setup.js';
import { Wind } from './wind.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const CAL_MS = 25000;
const BEST_KEY = 'harmattan.best';

const state = {
  cfg: null,
  mode: null,           // 'live' | 'sim'
  source: null,
  track: null,
  pacer: null,          // pacer currently shown to the player
  flight: null,
  screen: 'consent',
  validation: { ok: true, hint: '' },
  validationSince: 0,
  rates: { breath: null, breathStable: false, pulse: null, pulseStable: false },
  calPulses: [],
  baseline: null,
  haze: 0,
  calStart: 0,
  calResult: null,
  okSince: 0,           // placement guide: when the SDK first said OK
};

const scene = new Scene($('scene'));
const wind = new Wind();

function toggleSound() {
  wind.muted = !wind.muted;
  $('btn-sound').textContent = `Sound: ${wind.muted ? 'off' : 'on'} (M)`;
}

// ---------- storage: only the best score, never any vital sign -------------
function readBest() { try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch (e) { return 0; } }
function writeBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* ignore */ } }
function clearBest() { try { localStorage.removeItem(BEST_KEY); } catch (e) { /* ignore */ } }

// ---------- screens --------------------------------------------------------
function show(screen) {
  state.screen = screen;
  for (const id of ['consent', 'setup', 'calib', 'results']) $(id).hidden = id !== screen;
  document.body.classList.toggle('setup', screen === 'setup');
  const inGame = screen === 'calib' || screen === 'flight';
  $('hud').hidden = screen !== 'flight';
  $('btn-sound').hidden = !inGame;
  $('pacer').hidden = !inGame;
  $('vitals').hidden = !(inGame || screen === 'results');
}

async function init() {
  let cfg = { apiKey: '', forceSim: false, sdkAvailable: false, browser: true };
  if (window.harmattan && window.harmattan.getConfig) {
    try { cfg = { ...(await window.harmattan.getConfig()), browser: false }; } catch (e) { /* keep defaults */ }
  }
  state.cfg = cfg;
  const liveReady = !cfg.browser && !cfg.forceSim && cfg.sdkAvailable && !!cfg.apiKey && !!window.__smartspectraBridge;
  const liveBtn = $('btn-live');
  liveBtn.disabled = true;
  let why = '';
  if (cfg.browser) why = 'Live mode runs in the desktop app (npm start).';
  else if (cfg.forceSim) why = 'Started with --sim.';
  else if (!cfg.sdkAvailable) why = 'SmartSpectra native runtime not found. Run npm install.';
  else if (!cfg.apiKey) why = 'Add SMARTSPECTRA_API_KEY to .env, then restart.';
  $('live-why').textContent = why;
  const sync = () => { liveBtn.disabled = !(liveReady && $('agree').checked); };
  $('agree').addEventListener('change', sync);
  sync();
  liveBtn.addEventListener('click', () => begin('live'));
  $('btn-sim').addEventListener('click', () => begin('sim'));
  $('btn-again').addEventListener('click', () => startFlight());
  $('btn-end').addEventListener('click', () => endSession());
  $('btn-delete').addEventListener('click', () => { clearBest(); $('best').textContent = '0'; $('deleted').hidden = false; });
  $('btn-retry').addEventListener('click', () => startCalibration());
  $('btn-anyway').addEventListener('click', () => { state.track.apply({ sign: 1, lag: 1500 }); startFlight(); });
  // blur: otherwise Space (breathe, in simulation) would press the button again
  $('btn-sound').addEventListener('click', () => { toggleSound(); $('btn-sound').blur(); });
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyM') toggleSound(); });
  $('btn-quit').addEventListener('click', () => endSession());
  $('btn-start').addEventListener('click', () => startCalibration());
  $('btn-skip').addEventListener('click', () => startCalibration());
  $('btn-cancel').addEventListener('click', () => endSession());
  if (params.get('auto') === '1') { setTimeout(() => begin('sim'), 300); }
  show('consent');
  requestAnimationFrame(loop);
}

async function begin(mode) {
  wind.start();
  state.mode = mode;
  state.track = new BreathTrack();
  state.rates = { breath: null, breathStable: false, pulse: null, pulseStable: false };
  state.baseline = null;
  state.validation = { ok: true, hint: '' };
  state.okSince = 0;
  const src = mode === 'live'
    ? new LiveSource(state.cfg.apiKey)
    : new SimSource({
      auto: params.get('auto') === '1',
      autoTarget: (t) => (state.pacer ? state.pacer.target(t) : 0.12),
      lag: Number(params.get('simlag')) || 0,
      flip: params.get('simflip') === '1',
    });
  state.source = src;
  src.onTrace = (batch, arrival) => state.track.push(batch, arrival);
  src.onRate = (r) => {
    state.rates = r;
    if (state.screen === 'calib' && r.pulseStable && r.pulse) state.calPulses.push(r.pulse);
  };
  src.onValidation = (v) => {
    if (v.ok !== state.validation.ok) state.validationSince = performance.now();
    state.validation = v;
  };
  src.onError = (msg) => { $('banner').textContent = msg; $('banner').hidden = false; };
  src.onStream = (stream) => { const v = $('camvid'); v.srcObject = stream; $('camera').hidden = false; };
  $('simtag').hidden = mode !== 'sim';
  $('sim-help').hidden = mode !== 'sim';
  try {
    await src.start();
  } catch (e) {
    $('live-why').textContent = 'Could not start: ' + (e && e.message ? e.message : e);
    state.source = null;
    try { await src.stop(); } catch (e2) { /* ignore */ }
    $('camera').hidden = true; $('simtag').hidden = true;
    return;
  }
  if (mode === 'live' || params.get('setup') === '1') show('setup');
  else startCalibration();
}

function startCalibration() {
  scene.bands = [];
  state.track.unlock();
  state.calPulses = [];
  state.calResult = null;
  state.calStart = performance.now() + 1500;
  state.pacer = new Pacer(state.calStart, [{ dur: CAL_MS, bpm: 12 }]);
  $('cal-status').textContent = 'Breathe with the circle. In as it grows, out as it shrinks.';
  $('cal-fail').hidden = true;
  $('cal-bar').style.width = '0%';
  show('calib');
}

function finishCalibration() {
  const tr = state.track;
  const from = state.calStart + 4000;
  const to = state.calStart + CAL_MS;
  tr.updateRange(performance.now(), CAL_MS);
  const res = tr.hasData ? tr.calibrate((t) => state.pacer.target(t), from, to) : { quality: 0, sign: 1, lag: 0 };
  state.calResult = res;
  const p = state.calPulses.slice().sort((a, b) => a - b);
  state.baseline = p.length >= 3 ? p[Math.floor(p.length / 2)] : null;
  if (res.quality >= 0.35) {
    tr.apply(res);
    $('cal-status').textContent = `Locked on to your breath (match ${Math.round(res.quality * 100)}%, delay ${(res.lag / 1000).toFixed(1)} s). Take off!`;
    setTimeout(() => { if (state.screen === 'calib') startFlight(); }, 1800);
  } else {
    $('cal-status').textContent = 'The kite could not follow your breathing yet.';
    $('cal-fail').hidden = false;
  }
}

function startFlight() {
  const t0 = performance.now() + 2500;
  state.flight = new Flight(scene, t0);
  state.pacer = state.flight.pacer;
  state.haze = 0;
  $('deleted').hidden = true;
  show('flight');
}

function showResults() {
  const s = state.flight.stats();
  const best = Math.max(readBest(), s.score);
  writeBest(best);
  $('r-score').textContent = s.score;
  $('r-rings').textContent = `${s.passed} / ${s.total}`;
  $('r-harmony').textContent = s.harmony + '%';
  $('r-calm').textContent = state.baseline ? s.calm + '%' : 'n/a';
  $('r-streak').textContent = s.streak;
  $('best').textContent = best;
  state.pacer = null;
  const n = scene.bands.length;
  $('cloth-label').textContent = n ? `The cloth your breath wove: ${n} band${n > 1 ? 's' : ''}` : 'Thread a ring to weave the first band.';
  drawCloth($('cloth'), scene.bands);
  show('results');
}

async function endSession() {
  const src = state.source;
  state.source = null; state.flight = null; state.pacer = null; scene.bands = [];
  if (src) await src.stop();
  const v = $('camvid'); v.srcObject = null; $('camera').hidden = true;
  $('simtag').hidden = true;
  $('banner').hidden = true;
  show('consent');
}

window.harmattanShutdown = endSession; // main process: stop the SDK before closing

window.addEventListener('beforeunload', () => { if (state.source) state.source.stop(); });

// ---------- main loop ------------------------------------------------------
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const tr = state.track;
  const live = state.source && tr;
  const signalOk = !!live && state.validation.ok && tr.hasData && tr.staleness(now) < 3000 + tr.delay;
  const T = live ? now - tr.delay : now;
  if (live) tr.updateRange(now);

  // haze from pulse relative to the player's own calibration baseline
  if (state.baseline && state.rates.pulse && state.rates.pulseStable) {
    const goal = clamp((state.rates.pulse - state.baseline - 3) / 12, 0, 0.8);
    state.haze += (goal - state.haze) * (1 - Math.exp(-dt / 3));
  } else {
    state.haze += (0 - state.haze) * (1 - Math.exp(-dt / 3));
  }
  if (state.mode === 'sim' && params.has('forcehaze')) state.haze = Number(params.get('forcehaze')); // visual test only
  scene.haze = state.haze;
  scene.scroll += scene.speed * dt;

  if (state.screen === 'flight' && state.flight) {
    const f = state.flight;
    f.step(now, T, tr.lag, signalOk ? tr.norm(T) : null, signalOk, dt, state.haze);
    f.draw(now, dt, signalOk);
    const st = f.stats();
    $('h-score').textContent = st.score;
    $('h-streak').textContent = f.streak > 1 ? `×${f.streak} streak` : '';
    const ph = f.pacer.phaseIndex(now);
    const pre = now < f.pacer.t0;
    $('h-phase').textContent = pre ? 'Get ready…' : `${PLAY_PHASES[ph].name} · ${PLAY_PHASES[ph].bpm} breaths/min`;
    const prog = clamp((now - f.pacer.t0) / (f.pacer.end - f.pacer.t0), 0, 1);
    $('h-bar').style.width = (prog * 100).toFixed(1) + '%';
    if (f.done) showResults();
  } else {
    // calibration / menus: scenery with a kite that follows the trace
    scene.T = T; scene.lag = 0;
    if (state.screen === 'calib' && signalOk) scene.updateKite(tr.norm(T), dt);
    else scene.updateKite(0.45 + 0.08 * Math.sin(now / 1500), dt);
    scene.drawSky(now);
    scene.drawGround();
    scene.drawKite(scene.kiteN, 0);
    scene.drawDust(dt);
  }

  if (state.screen === 'calib' && state.pacer) {
    const p = clamp((now - state.calStart) / CAL_MS, 0, 1);
    $('cal-bar').style.width = (p * 100).toFixed(1) + '%';
    drawSpark(tr, now);
    // wait until the trace for the whole window has arrived
    if (!state.calResult && now - tr.delay > state.calStart + CAL_MS + 300) finishCalibration();
  }

  // pacer circle: real-time instruction
  if (state.pacer && (state.screen === 'calib' || state.screen === 'flight')) {
    const tgt = state.pacer.target(now);
    const sc = 0.55 + (tgt - 0.12) / 0.76 * 0.45;
    $('pacer-dot').style.transform = `scale(${sc.toFixed(3)})`;
    const started = now >= state.pacer.t0;
    $('pacer-label').textContent = !started ? 'Get ready' : (state.pacer.inhaling(now) ? 'Breathe in' : 'Breathe out');
  }

  // validation banner (live only)
  const showHint = state.source && !state.validation.ok && now - state.validationSince > 800;
  if (state.source) {
    $('banner').hidden = !showHint;
    if (showHint) $('banner').textContent = state.validation.hint;
  }

  // wind: follows the kite while playing, soft when the signal drops, silent in menus
  const playing = state.screen === 'calib' || state.screen === 'flight';
  wind.update(!playing ? null : signalOk ? scene.kiteN : 0.15);

  // placement guide lights
  if (state.screen === 'setup') {
    const code = state.validation.code;
    for (const [k, v] of Object.entries(lights(code))) $('l-' + k).className = v;
    if (code !== 0) state.okSince = 0;
    else if (!state.okSince) state.okSince = now;
    const ready = !!state.okSince && now - state.okSince >= READY_MS;
    $('btn-start').disabled = !ready;
    $('setup-hint').textContent = ready ? 'All good. Press Start.' : code === 0 ? 'Hold still…' : state.validation.hint || 'Looking for you…';
  }

  // vitals card
  const r = state.rates;
  $('v-breath').textContent = r.breath && r.breathStable ? r.breath.toFixed(0) : '–';
  $('v-pulse').textContent = r.pulse && r.pulseStable ? r.pulse.toFixed(0) : '–';
  $('v-sky').textContent = !state.baseline ? 'calibrating' : state.haze < 0.2 ? 'clear' : state.haze < 0.5 ? 'dusty' : 'harmattan';

  requestAnimationFrame(loop);
}

function drawSpark(tr, now) {
  const cv = $('spark');
  const ctx = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  ctx.clearRect(0, 0, w, h);
  if (!tr || !tr.hasData) {
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '13px system-ui';
    ctx.fillText('Waiting for the breathing signal…', 10, h / 2);
    return;
  }
  const pts = tr.recent(now, 12000);
  ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2;
  ctx.beginPath();
  pts.forEach((n, i) => {
    const x = (i / (pts.length - 1)) * w;
    const y = h - 6 - clamp(n, 0, 1) * (h - 12);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

init();
