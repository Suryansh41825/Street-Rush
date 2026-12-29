/* ==========================================================================
   STREET RUSH — game.js
   A complete top-down endless highway racer in vanilla JavaScript.
   ----------------------------------------------------------------------------
   Architecture overview:
     • Persistence   – best score / coin bank / owned cars / settings in
                        localStorage (keys prefixed "sr_").
     • AudioEngine   – fully synthesized WebAudio sound (music, engine,
                        coin, nitro, whoosh, crash). Zero audio files, so the
                        game works 100% offline.
     • Cars catalog  – 6 unlockable player cars with different stat profiles.
     • drawCar()     – procedural top-down car renderer (wheels, glass,
                        spoilers, stripes, headlights, police light-bar…).
     • Game state    – menu (attract mode) → countdown → playing ⇄ paused
                        → crashing → game over.
     • Main loop     – requestAnimationFrame with clamped delta-time.
   ========================================================================== */

'use strict';

/* ============================== Constants ============================== */

const W = 720;                 // logical canvas width  (game units)
const H = 960;                 // logical canvas height (game units)
const ROAD = { x: 118, w: 484 };          // asphalt spans x=118 … 602
const LANES = 4;
const LANE_W = ROAD.w / LANES;            // 121 units per lane
const PLAYER_W = 64, PLAYER_H = 122;

const laneCenter = (i) => ROAD.x + LANE_W * (i + 0.5);

/* ============================ Persistence ============================== */

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('sr_' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('sr_' + key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }
};

const save = {
  best:  store.get('best', 0),
  bank:  store.get('bank', 0),                 // lifetime coins (shop currency)
  owned: store.get('owned', ['viper']),        // unlocked car ids
  carId: store.get('car', 'viper'),
  settings: Object.assign(
    { muted: false, music: 70, sfx: 80, difficulty: 'normal', touch: 'auto' },
    store.get('settings', {})
  )
};
function persistSettings() { store.set('settings', save.settings); }

/* ========================= Player car catalog ========================== */
/* cost = coin-bank price · stats multiply speed / handling / nitro refill */

const CARS = [
  { id: 'viper',   name: 'Crimson Viper',  cost: 0,    style: 'stripe',
    body: '#e11d2e', dark: '#8a0f1d', light: '#ff7a86', accent: '#ffd23e',
    speed: 1.00, handling: 1.00, nitro: 1.00 },
  { id: 'bolt',    name: 'Azure Bolt',     cost: 75,   style: 'double',
    body: '#2563eb', dark: '#122f7a', light: '#7db4ff', accent: '#a5f3fc',
    speed: 1.04, handling: 1.12, nitro: 1.00 },
  { id: 'volt',    name: 'Volt Striker',   cost: 200,  style: 'chevron',
    body: '#84cc16', dark: '#3f6212', light: '#bef264', accent: '#1c1917',
    speed: 1.10, handling: 1.02, nitro: 1.05 },
  { id: 'solar',   name: 'Solar Flare',    cost: 400,  style: 'stripe',
    body: '#f97316', dark: '#8a3a08', light: '#fdba74', accent: '#fff7ed',
    speed: 1.12, handling: 1.08, nitro: 1.12 },
  { id: 'ultra',   name: 'Ultraviolet',    cost: 700,  style: 'double',
    body: '#9333ea', dark: '#4c1d95', light: '#c4b5fd', accent: '#f0abfc',
    speed: 1.15, handling: 1.14, nitro: 1.20 },
  { id: 'phantom', name: 'Stealth Phantom', cost: 1200, style: 'goldtrim',
    body: '#27272a', dark: '#0c0c0e', light: '#71717a', accent: '#ffd23e',
    speed: 1.22, handling: 1.18, nitro: 1.28 }
];
const carById = (id) => CARS.find(c => c.id === id) || CARS[0];

/* Traffic colour palettes (body / dark / light / accent) */
const TRAFFIC_COLORS = [
  { body: '#f8fafc', dark: '#94a3b8', light: '#ffffff', accent: '#64748b' },
  { body: '#0ea5e9', dark: '#075985', light: '#7dd3fc', accent: '#e0f2fe' },
  { body: '#22c55e', dark: '#14532d', light: '#86efac', accent: '#dcfce7' },
  { body: '#eab308', dark: '#854d0e', light: '#fde047', accent: '#422006' },
  { body: '#64748b', dark: '#334155', light: '#cbd5e1', accent: '#0f172a' },
  { body: '#be185d', dark: '#500724', light: '#f9a8d4', accent: '#fdf2f8' },
  { body: '#b45309', dark: '#451a03', light: '#fcd34d', accent: '#fffbeb' },
  { body: '#475569', dark: '#1e293b', light: '#94a3b8', accent: '#e2e8f0' }
];

/* Difficulty presets: base cruise speed, top speed, spawn density, ramp */
const DIFFICULTIES = {
  easy:   { label: 'CRUISE', base: 250, max: 530, spawnRate: 0.78, ramp: 5200 },
  normal: { label: 'STREET', base: 290, max: 670, spawnRate: 1.00, ramp: 4200 },
  hard:   { label: 'INSANE', base: 330, max: 800, spawnRate: 1.28, ramp: 3200 }
};

/* ============================ DOM refs ================================= */

const $ = (id) => document.getElementById(id);
const canvas = $('gameCanvas');
const ctx = canvas.getContext('2d');

const els = {
  hud: $('hud'), hudScore: $('hudScore'), hudBest: $('hudBest'), hudCoins: $('hudCoins'),
  hudCombo: $('hudCombo'), hudSpeed: $('hudSpeed'), speedArc: $('speedArc'),
  nitroFill: $('nitroFill'), distanceLabel: $('distanceLabel'),
  countdown: $('countdown'), countdownText: $('countdownText'),
  menu: $('menuScreen'), menuBest: $('menuBest'), menuBank: $('menuBank'),
  garage: $('garageScreen'), garageBank: $('garageBank'), carGrid: $('carGrid'),
  settings: $('settingsScreen'), pause: $('pauseScreen'),
  pauseScore: $('pauseScore'), pauseDistance: $('pauseDistance'),
  gameOver: $('gameOverScreen'), finalScore: $('finalScore'), goBest: $('goBest'),
  newBestBadge: $('newBestBadge'),
  statOvertakes: $('statOvertakes'), statDistance: $('statDistance'),
  statCoins: $('statCoins'), statTopSpeed: $('statTopSpeed'),
  statNearMiss: $('statNearMiss'), statTime: $('statTime'),
  touchControls: $('touchControls'), btnMuteHud: $('btnMuteHud')
};

/* Speedometer tick marks (pre-generated once) */
(function buildTicks() {
  const g = $('speedTicks'); let html = '';
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI - (i / 10) * Math.PI;
    const x1 = 60 + Math.cos(a) * 47, y1 = 68 - Math.sin(a) * 47;
    const x2 = 60 + Math.cos(a) * 53, y2 = 68 - Math.sin(a) * 53;
    html += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  }
  g.innerHTML = html;
})();

/* ============================ Audio engine ============================= */
/* Everything is synthesized with WebAudio — no files needed, fully offline.
   Music: a tiny 8-step sequencer (bass + arp + hats) at ~118 BPM.
   Engine: sawtooth oscillator whose pitch follows road speed.            */

const AudioEngine = {
  ctx: null, master: null, musicGain: null, sfxGain: null,
  engineOsc: null, engineSub: null, engineGain: null, engineFilter: null,
  noiseBuffer: null, musicTimer: null, step: 0, nextNoteTime: 0,

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();

    this.master = c.createGain();
    this.master.gain.value = save.settings.muted ? 0 : 1;
    this.master.connect(c.destination);

    this.musicGain = c.createGain();
    this.musicGain.gain.value = save.settings.music / 100 * 0.5;
    this.musicGain.connect(this.master);

    this.sfxGain = c.createGain();
    this.sfxGain.gain.value = save.settings.sfx / 100;
    this.sfxGain.connect(this.master);

    /* Shared white-noise buffer for whooshes / crash / hats */
    const len = c.sampleRate;
    this.noiseBuffer = c.createBuffer(1, len, c.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    /* --- Engine loop: two detuned oscillators through a low-pass filter --- */
    this.engineFilter = c.createBiquadFilter();
    this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 420;
    this.engineGain = c.createGain(); this.engineGain.gain.value = 0;
    this.engineOsc = c.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 55;
    this.engineSub = c.createOscillator(); this.engineSub.type = 'square'; this.engineSub.frequency.value = 28;
    const subGain = c.createGain(); subGain.gain.value = 0.5;
    this.engineOsc.connect(this.engineFilter);
    this.engineSub.connect(subGain); subGain.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.sfxGain);
    this.engineOsc.start(); this.engineSub.start();

    this.startMusicSequencer();
  },

  /* Music sequencer: schedules notes slightly ahead of time (lookahead). */
  startMusicSequencer() {
    if (this.musicTimer) return;
    this.nextNoteTime = this.ctx.currentTime + 0.1;
    this.musicTimer = setInterval(() => {
      if (!this.ctx || save.settings.muted) return;
      if (!['menu', 'countdown', 'playing'].includes(G.state)) return;
      const STEP_DUR = 60 / 118 / 2;               // 8th notes @118 BPM
      while (this.nextNoteTime < this.ctx.currentTime + 0.18) {
        this.playStep(this.step, this.nextNoteTime);
        this.nextNoteTime += STEP_DUR;
        this.step = (this.step + 1) % 64;
      }
    }, 42);
  },

  playStep(step, t) {
    /* Chord progression Am – F – C – G, one chord per 16 steps */
    const roots = [110, 87.31, 130.81, 98.00];        // A2 F2 C3 G2
    const arpNotes = [0, 4, 7, 12, 7, 4, 12, 16];     // semitone offsets
    const chord = Math.floor(step / 16);
    const root = roots[chord];
    const s = step % 16;

    // Bass on every 8th note
    if (s % 2 === 0) this.tone(root, t, 0.22, 'triangle', 0.16, this.musicGain);
    // Sparkly arpeggio on off-steps
    if (s % 2 === 1) {
      const f = root * 2 * Math.pow(2, arpNotes[(s - 1) / 2] / 12);
      this.tone(f, t, 0.14, 'square', 0.045, this.musicGain);
    }
    // Hi-hat tick on the off-beats
    if (s % 4 === 2) this.noise(t, 0.04, 0.05, 7000, this.musicGain);
  },

  /* Helper: one enveloped oscillator note */
  tone(freq, startAt, dur, type, vol, dest) {
    const c = this.ctx; if (!c) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), startAt + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    o.connect(g); g.connect(dest || this.sfxGain);
    o.start(startAt); o.stop(startAt + dur + 0.05);
  },

  /* Helper: filtered noise burst (whoosh, crash, hats) */
  noise(startAt, dur, vol, freq, dest, type = 'bandpass') {
    const c = this.ctx; if (!c) return;
    const src = c.createBufferSource(); src.buffer = this.noiseBuffer; src.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, startAt);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    src.connect(f); f.connect(g); g.connect(dest || this.sfxGain);
    src.start(startAt, Math.random() * 0.5); src.stop(startAt + dur + 0.05);
  },

  now() { return this.ctx ? this.ctx.currentTime : 0; },

  /* ---- Engine sound follows speed (0…1 normalized) ---- */
  setEngine(level, nitroOn) {
    if (!this.ctx || !this.engineGain) return;
    const t = this.ctx.currentTime;
    const target = (G.state === 'playing' || G.state === 'countdown') ? 0.055 + level * 0.05 : 0;
    this.engineGain.gain.setTargetAtTime(target, t, 0.09);
    const base = 52 + level * 135 + (nitroOn ? 14 : 0);
    this.engineOsc.frequency.setTargetAtTime(base, t, 0.08);
    this.engineSub.frequency.setTargetAtTime(base / 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(380 + level * 900, t, 0.1);
  },

  /* ---- One-shot SFX ---- */
  click()  { if (this.ctx) this.tone(880, this.now(), 0.07, 'sine', 0.12); },
  coin()   { if (!this.ctx) return; const t = this.now();
             this.tone(988, t, 0.07, 'sine', 0.16); this.tone(1319, t + 0.06, 0.16, 'sine', 0.16); },
  beep(fin){ if (!this.ctx) return; this.tone(fin ? 880 : 440, this.now(), fin ? 0.34 : 0.14, 'square', 0.14); },
  whoosh() { if (!this.ctx) return; this.noise(this.now(), 0.22, 0.22, 900); },
  nearMiss(){ if (!this.ctx) return; const t = this.now();
             this.noise(t, 0.16, 0.2, 1600); this.tone(1568, t + 0.05, 0.12, 'sine', 0.1); },
  nitroOn(){ if (!this.ctx) return; const t = this.now();
             this.noise(t, 0.35, 0.25, 2400); this.tone(220, t, 0.3, 'sawtooth', 0.08); },
  crash()  { if (!this.ctx) return; const t = this.now();
             this.noise(t, 0.55, 0.5, 700, this.sfxGain, 'lowpass');
             this.noise(t, 0.3, 0.3, 3000);
             this.tone(140, t, 0.5, 'sine', 0.4); this.tone(55, t, 0.7, 'sine', 0.45); },
  buy()    { if (!this.ctx) return; const t = this.now();
             [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, t + i * 0.07, 0.14, 'sine', 0.14)); },

  applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = save.settings.muted ? 0 : 1;
    this.musicGain.gain.value = save.settings.music / 100 * 0.5;
    this.sfxGain.gain.value = save.settings.sfx / 100;
  }
};

/* ============================ Game state =============================== */

const G = {
  state: 'menu',              // menu | countdown | playing | paused | crashing | gameover
  time: 0,                    // global animation clock
  roadOffset: 0,              // lane-dash scroll position
  shake: 0,
  countdownT: 0, countdownStep: -1,
  crashT: 0,

  /* run statistics */
  score: 0, coins: 0, distance: 0, overtakes: 0, nearMisses: 0,
  topSpeedKmh: 0, runTime: 0,

  speed: 0,                   // current road speed, px/sec
  nitro: 100, nitroActive: false, wasNitro: false,
  combo: 0, comboTimer: 0,

  traffic: [], coinsArr: [], scenery: [], particles: [], floaters: [], skids: [],
  spawnTimer: 1.2, coinTimer: 2.5, sceneryAcc: 0, exhaustAcc: 0, skidAcc: 0,

  player: { x: W / 2, y: H - 210, vx: 0, tilt: 0, spin: 0 }
};

const keys = {};              // keyboard state by e.code
const touch = { left: false, right: false, gas: false, brake: false, nitro: false, dragX: null };

/* ============================ Helpers ================================== */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const fmt = (n) => Math.floor(n).toLocaleString('en-US');

function roundedRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/* ============================ Canvas sizing ============================ */
/* Canvas backing store follows the CSS size × devicePixelRatio (capped at
   2 for performance); rendering uses logical 720×960 coordinates.        */

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
}
window.addEventListener('resize', resizeCanvas);

/* ========================= Traffic spawning ============================ */

const TRAFFIC_SPECS = {
  sports: { w: 64, h: 120, weight: 0.13 },
  sedan:  { w: 66, h: 126, weight: 0.38 },
  taxi:   { w: 66, h: 126, weight: 0.12 },
  van:    { w: 72, h: 154, weight: 0.17 },
  truck:  { w: 76, h: 208, weight: 0.14 },
  police: { w: 66, h: 128, weight: 0.06 }
};

function pickTrafficType() {
  let r = Math.random(), acc = 0;
  for (const [type, spec] of Object.entries(TRAFFIC_SPECS)) {
    acc += spec.weight;
    if (r <= acc) return type;
  }
  return 'sedan';
}

function trafficPalette(type) {
  if (type === 'taxi')   return { body: '#facc15', dark: '#854d0e', light: '#fde047', accent: '#111827' };
  if (type === 'police') return { body: '#f8fafc', dark: '#0f172a', light: '#ffffff', accent: '#1d4ed8' };
  return pick(TRAFFIC_COLORS);
}

function spawnTraffic(forceY, forceLane) {
  const type = pickTrafficType();
  const spec = TRAFFIC_SPECS[type];
  // Prefer a lane that is free near the top so a passable gap always exists.
  const order = forceLane !== undefined ? [forceLane]
    : [0, 1, 2, 3].sort(() => Math.random() - 0.5);
  for (const lane of order) {
    const blocked = G.traffic.some(t =>
      Math.floor((t.x - ROAD.x) / LANE_W) === lane && t.y < 210);
    if (blocked && forceLane === undefined) continue;
    G.traffic.push({
      type, w: spec.w, h: spec.h, lane,
      x: laneCenter(lane), y: forceY !== undefined ? forceY : -spec.h - 20,
      speed: rand(80, 195),                        // their own forward speed
      color: trafficPalette(type),
      driftAt: Math.random() < 0.22 ? rand(2.5, 6) : -1,   // lane-change timer
      driftTarget: null, passed: false, crossed: false,
      blinkPhase: rand(0, 10)
    });
    return;
  }
}

/* Coins spawn in short lines in a random lane */
function spawnCoinLine() {
  const lane = Math.floor(rand(0, LANES));
  const n = 3 + Math.floor(rand(0, 3));            // 3–5 coins
  for (let i = 0; i < n; i++) {
    G.coinsArr.push({ x: laneCenter(lane), y: -40 - i * 58, phase: rand(0, Math.PI * 2), taken: false });
  }
}

/* Roadside scenery: trees, lamps, signs, rocks on both grass shoulders */
function spawnSceneryPair() {
  const kinds = ['tree', 'tree', 'lamp', 'bush', 'sign', 'rock'];
  const mk = (sideX) => ({
    x: clamp(sideX + rand(-16, 26), 36, W - 36), y: -40, kind: pick(kinds), s: rand(0.8, 1.25), flip: Math.random() < 0.5
  });
  G.scenery.push(mk(rand(8, 66)));
  G.scenery.push(mk(W - rand(8, 66)));
}

/* ============================ Particles ================================ */

function burst(x, y, n, colors, speed, life, size, type = 'spark') {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), v = rand(speed * 0.3, speed);
    G.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
      life: 0, maxLife: rand(life * 0.5, life), size: rand(size * 0.5, size),
      color: pick(colors), type
    });
  }
}

function addFloater(x, y, text, color = '#ffd23e', big = false) {
  G.floaters.push({ x, y, text, color, life: 0, maxLife: 1.15, big });
}

/* ============================ Car renderer ============================= */
/* Draws a detailed top-down car facing UP. (x,y) is the car centre.
   `car` = { type, body, dark, light, accent, style }                       */

function drawCar(c, x, y, w, h, car, opt = {}) {
  const type = car.type || 'sports';
  c.save();
  c.translate(x, y);
  if (opt.tilt) c.rotate(opt.tilt);
  if (opt.spin) c.rotate(opt.spin);

  /* --- drop shadow --- */
  c.fillStyle = 'rgba(0,0,0,0.38)';
  c.beginPath(); c.ellipse(5, 7, w * 0.55, h * 0.52, 0, 0, Math.PI * 2); c.fill();

  /* --- nitro flames (drawn before the body so they shoot out the rear) --- */
  if (opt.nitro) {
    const flick = 0.75 + Math.sin(G.time * 42 + x) * 0.25;
    [-w * 0.22, w * 0.22].forEach((fx) => {
      const len = h * 0.42 * flick;
      const grad = c.createLinearGradient(0, h / 2 - 4, 0, h / 2 + len);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.25, 'rgba(103,232,249,0.9)');
      grad.addColorStop(0.6, 'rgba(255,140,24,0.85)');
      grad.addColorStop(1, 'rgba(255,60,0,0)');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(fx - 8, h / 2 - 6); c.lineTo(fx + 8, h / 2 - 6); c.lineTo(fx, h / 2 + len);
      c.closePath(); c.fill();
    });
  }

  /* --- wheels --- */
  const ww = w * 0.17, wh = h * (type === 'truck' ? 0.11 : 0.17);
  c.fillStyle = '#0a0a0d';
  [[-w / 2 - ww * 0.25, -h * 0.36], [w / 2 - ww * 0.75, -h * 0.36],
   [-w / 2 - ww * 0.25, h * 0.22], [w / 2 - ww * 0.75, h * 0.22]].forEach(([wx, wy]) => {
    roundedRect(c, wx, wy, ww, wh, 4); c.fill();
    c.fillStyle = '#3f4756';
    roundedRect(c, wx + ww * 0.28, wy + wh * 0.3, ww * 0.44, wh * 0.4, 3); c.fill();
    c.fillStyle = '#0a0a0d';
  });

  /* --- body silhouette (tapered nose, rounded corners) --- */
  const noseW = w * (type === 'sports' ? 0.34 : 0.42);   // half-width at nose
  c.beginPath();
  c.moveTo(-noseW, -h / 2 + h * 0.05);
  c.quadraticCurveTo(-noseW, -h / 2, -noseW + w * 0.12, -h / 2);
  c.lineTo(noseW - w * 0.12, -h / 2);
  c.quadraticCurveTo(noseW, -h / 2, noseW, -h / 2 + h * 0.05);
  c.bezierCurveTo(w / 2, -h * 0.3, w / 2, h * 0.18, w * 0.46, h * 0.38);
  c.quadraticCurveTo(w * 0.44, h / 2, w * 0.3, h / 2);
  c.lineTo(-w * 0.3, h / 2);
  c.quadraticCurveTo(-w * 0.44, h / 2, -w * 0.46, h * 0.38);
  c.bezierCurveTo(-w / 2, h * 0.18, -w / 2, -h * 0.3, -noseW, -h / 2 + h * 0.05);
  c.closePath();

  const bodyGrad = c.createLinearGradient(-w / 2, 0, w / 2, 0);
  bodyGrad.addColorStop(0, car.dark);
  bodyGrad.addColorStop(0.28, car.body);
  bodyGrad.addColorStop(0.55, car.light);
  bodyGrad.addColorStop(0.78, car.body);
  bodyGrad.addColorStop(1, car.dark);
  c.fillStyle = bodyGrad; c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 2; c.stroke();

  c.save(); c.clip();   // clip decorative paint inside the silhouette

  /* --- paint styles (stripes per garage car / traffic accents) --- */
  if (type === 'sports') {
    if (car.style === 'stripe') {
      c.fillStyle = car.accent; c.fillRect(-w * 0.09, -h / 2, w * 0.18, h);
    } else if (car.style === 'double') {
      c.fillStyle = car.accent;
      c.fillRect(-w * 0.26, -h / 2, w * 0.13, h); c.fillRect(w * 0.13, -h / 2, w * 0.13, h);
    } else if (car.style === 'chevron') {
      c.fillStyle = car.accent;
      for (let i = 0; i < 5; i++) {
        const cy = -h / 2 + i * h * 0.22;
        c.beginPath();
        c.moveTo(-w * 0.3, cy + 12); c.lineTo(0, cy); c.lineTo(w * 0.3, cy + 12);
        c.lineTo(w * 0.3, cy + 24); c.lineTo(0, cy + 12); c.lineTo(-w * 0.3, cy + 24);
        c.closePath(); c.fill();
      }
    } else if (car.style === 'goldtrim') {
      c.fillStyle = car.accent;
      c.fillRect(-w * 0.46, -h * 0.16, w * 0.06, h * 0.44);
      c.fillRect(w * 0.40, -h * 0.16, w * 0.06, h * 0.44);
      c.fillRect(-w * 0.5, h * 0.24, w, 5);
    } else {
      c.fillStyle = car.accent; c.globalAlpha = 0.85;
      c.fillRect(-w * 0.09, -h / 2, w * 0.18, h); c.globalAlpha = 1;
    }
  }

  /* --- glass helper: windshield + roof + rear window --- */
  const glass = (gy, gh, inset = 0.16) => {
    const gg = c.createLinearGradient(0, gy, 0, gy + gh);
    gg.addColorStop(0, '#3d6494'); gg.addColorStop(0.4, '#101f36'); gg.addColorStop(1, '#0a1424');
    c.fillStyle = gg;
    c.beginPath();
    c.moveTo(-w * (0.5 - inset), gy + gh * 0.7);
    c.lineTo(-w * (0.5 - inset - 0.05), gy + gh * 0.15);
    c.quadraticCurveTo(0, gy - 2, w * (0.5 - inset - 0.05), gy + gh * 0.15);
    c.lineTo(w * (0.5 - inset), gy + gh * 0.7);
    c.closePath(); c.fill();
    // windshield shine streak
    c.fillStyle = 'rgba(255,255,255,0.22)';
    c.beginPath();
    c.moveTo(-w * 0.1, gy + gh); c.lineTo(w * 0.08, gy); c.lineTo(w * 0.24, gy); c.lineTo(w * 0.06, gy + gh);
    c.closePath(); c.fill();
  };

  if (type === 'sports') {
    glass(-h * 0.14, h * 0.2, 0.13);                              // windshield
    c.fillStyle = car.dark;                                        // roof
    roundedRect(c, -w * 0.3, -h * 0.02, w * 0.6, h * 0.24, 10); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.13)';
    roundedRect(c, -w * 0.3, -h * 0.02, w * 0.6, h * 0.07, 8); c.fill();
    glass(h * 0.22, h * 0.11, 0.18);                              // rear window
    // hood vents
    c.fillStyle = 'rgba(0,0,0,0.28)';
    [-0.2, 0.13].forEach(fx => { roundedRect(c, w * fx, -h * 0.4, w * 0.11, h * 0.12, 5); c.fill(); });
  } else if (type === 'truck') {
    // cargo box with panel lines + brand stripe
    c.fillStyle = 'rgba(255,255,255,0.13)';
    roundedRect(c, -w * 0.44, -h * 0.08, w * 0.88, h * 0.54, 6); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 2;
    for (let i = 1; i < 4; i++) {
      c.beginPath(); c.moveTo(-w * 0.44, -h * 0.08 + i * h * 0.135);
      c.lineTo(w * 0.44, -h * 0.08 + i * h * 0.135); c.stroke();
    }
    c.fillStyle = car.accent; c.fillRect(-w * 0.44, h * 0.1, w * 0.88, h * 0.07);
    glass(-h * 0.42, h * 0.16, 0.1);                              // cab windshield
    c.fillStyle = car.dark;
    roundedRect(c, -w * 0.34, -h * 0.22, w * 0.68, h * 0.1, 6); c.fill();   // cab roof
  } else if (type === 'van') {
    glass(-h * 0.4, h * 0.16, 0.08);
    c.fillStyle = '#0d1a2e';
    [-0.05, 0.16, 0.37].forEach(fy => {                            // side windows
      roundedRect(c, -w * 0.38, h * fy, w * 0.76, h * 0.13, 6); c.fill();
    });
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 2;
    c.strokeRect(-w * 0.38, -h * 0.2, w * 0.76, h * 0.66);
  } else {  // sedan / taxi / police
    glass(-h * 0.24, h * 0.17, 0.1);
    c.fillStyle = car.body;
    roundedRect(c, -w * 0.36, -h * 0.08, w * 0.72, h * 0.3, 10); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 2;
    roundedRect(c, -w * 0.36, -h * 0.08, w * 0.72, h * 0.3, 10); c.stroke();
    glass(h * 0.2, h * 0.12, 0.12);

    if (type === 'taxi') {
      // checker band + roof sign
      const y0 = h * 0.3;
      c.fillStyle = '#111827';
      for (let i = 0; i < 8; i++) if (i % 2 === 0) c.fillRect(-w * 0.44 + i * w * 0.11, y0, w * 0.11, 9);
      c.fillStyle = '#fef9c3'; roundedRect(c, -w * 0.16, -h * 0.015, w * 0.32, h * 0.06, 4); c.fill();
      c.fillStyle = '#111827'; c.font = `bold ${Math.max(8, w * 0.13)}px sans-serif`;
      c.textAlign = 'center'; c.fillText('TAXI', 0, h * 0.035);
    }
    if (type === 'police') {
      // black doors band + flashing light bar
      c.fillStyle = '#0f172a'; c.fillRect(-w * 0.5, h * 0.02, w, h * 0.2);
      c.fillStyle = 'rgba(255,255,255,0.9)'; c.font = `bold ${Math.max(7, w * 0.12)}px sans-serif`;
      c.textAlign = 'center'; c.fillText('POLICE', 0, h * 0.155);
      const blink = Math.floor((G.time + (opt.phase || 0)) * 3) % 2 === 0;
      c.fillStyle = blink ? '#ef4444' : '#7f1d1d';
      roundedRect(c, -w * 0.3, -h * 0.045, w * 0.28, h * 0.055, 4); c.fill();
      c.fillStyle = blink ? '#1e3a8a' : '#3b82f6';
      roundedRect(c, w * 0.02, -h * 0.045, w * 0.28, h * 0.055, 4); c.fill();
      if (blink) { c.fillStyle = 'rgba(239,68,68,0.35)'; c.beginPath(); c.arc(-w * 0.16, -h * 0.02, w * 0.55, 0, 7); c.fill(); }
      else { c.fillStyle = 'rgba(59,130,246,0.35)'; c.beginPath(); c.arc(w * 0.16, -h * 0.02, w * 0.55, 0, 7); c.fill(); }
    }
  }

  if (type === 'truck') {
    // cargo rear doors
    c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, h * 0.16); c.lineTo(0, h * 0.46); c.stroke();
  }
  c.restore(); // un-clip paint

  /* --- mirrors --- */
  c.fillStyle = car.dark;
  roundedRect(c, -w / 2 - 7, -h * 0.13, 10, h * 0.07, 3); c.fill();
  roundedRect(c, w / 2 - 3, -h * 0.13, 10, h * 0.07, 3); c.fill();

  /* --- rear spoiler (sports cars / player) --- */
  if (type === 'sports') {
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.fillRect(-w * 0.3, h * 0.3, 6, h * 0.09); c.fillRect(w * 0.3 - 6, h * 0.3, 6, h * 0.09);
    const sg = c.createLinearGradient(0, h * 0.36, 0, h * 0.44);
    sg.addColorStop(0, car.dark); sg.addColorStop(1, '#05070a');
    c.fillStyle = sg;
    roundedRect(c, -w * 0.54, h * 0.36, w * 1.08, h * 0.075, 5); c.fill();
    c.fillStyle = car.accent; c.fillRect(-w * 0.54, h * 0.36, w * 1.08, 3);
  }

  /* --- headlights (front = top) --- */
  const hlGlow = (opt.lights && opt.lightsOn) ? 0.9 : 0.45;
  [-1, 1].forEach(s => {
    const hx = s * w * 0.3;
    c.fillStyle = `rgba(255,240,180,${hlGlow})`;
    c.beginPath(); c.ellipse(hx, -h / 2 + 8, w * 0.11, h * 0.045, s * -0.35, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.beginPath(); c.ellipse(hx, -h / 2 + 8, w * 0.06, h * 0.025, s * -0.35, 0, 7); c.fill();
  });

  /* --- taillights (rear = bottom); brighter while braking --- */
  const brake = opt.brake;
  c.fillStyle = brake ? '#ff2233' : '#b91c1c';
  roundedRect(c, -w * 0.4, h / 2 - 9, w * 0.24, 7, 3); c.fill();
  roundedRect(c, w * 0.16, h / 2 - 9, w * 0.24, 7, 3); c.fill();
  if (brake) {
    c.fillStyle = 'rgba(255,34,51,0.3)';
    c.beginPath(); c.ellipse(0, h / 2 - 5, w * 0.55, 14, 0, 0, 7); c.fill();
  }

  /* --- exhausts --- */
  c.fillStyle = '#1f2937';
  [-w * 0.22, w * 0.22].forEach(ex => {
    c.beginPath(); c.arc(ex, h / 2 - 1, 4.5, 0, 7); c.fill();
    c.fillStyle = '#9ca3af'; c.beginPath(); c.arc(ex, h / 2 - 1, 2, 0, 7); c.fill();
    c.fillStyle = '#1f2937';
  });

  c.restore();
}

function playerCarStyle() {
  const car = carById(save.carId);
  return { type: 'sports', style: car.style, body: car.body, dark: car.dark, light: car.light, accent: car.accent };
}

/* ============================ Scene drawing ============================ */

function drawRoad() {
  // grass
  const grass = ctx.createLinearGradient(0, 0, 0, H);
  grass.addColorStop(0, '#14532d'); grass.addColorStop(0.5, '#166534'); grass.addColorStop(1, '#14532d');
  ctx.fillStyle = grass; ctx.fillRect(0, 0, W, H);

  // mow stripes scrolling on the grass (subtle motion cue)
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  const stripeH = 120, off = G.roadOffset % (stripeH * 2);
  for (let y = -stripeH * 2 + off; y < H; y += stripeH * 2) {
    ctx.fillRect(0, y, ROAD.x - 22, stripeH);
    ctx.fillRect(ROAD.x + ROAD.w + 22, y, W - ROAD.x - ROAD.w - 22, stripeH);
  }

  // dirt shoulders
  ctx.fillStyle = '#7c5a36';
  ctx.fillRect(ROAD.x - 24, 0, 24, H);
  ctx.fillRect(ROAD.x + ROAD.w, 0, 24, H);

  // red/white rumble strips
  const blockH = 46, ro = G.roadOffset % (blockH * 2);
  for (let y = -blockH * 2 + ro, i = 0; y < H; y += blockH, i++) {
    ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f8fafc';
    ctx.fillRect(ROAD.x - 14, y, 14, blockH);
    ctx.fillRect(ROAD.x + ROAD.w, y, 14, blockH);
  }

  // asphalt
  const road = ctx.createLinearGradient(ROAD.x, 0, ROAD.x + ROAD.w, 0);
  road.addColorStop(0, '#232936'); road.addColorStop(0.5, '#2e3547'); road.addColorStop(1, '#232936');
  ctx.fillStyle = road; ctx.fillRect(ROAD.x, 0, ROAD.w, H);

  // asphalt texture streaks
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  const toff = G.roadOffset % 260;
  for (let y = -260 + toff; y < H; y += 260) {
    ctx.fillRect(ROAD.x + 18, y, ROAD.w - 36, 34);
  }

  // edge lines
  ctx.fillStyle = '#facc15';
  ctx.fillRect(ROAD.x + 5, 0, 5, H);
  ctx.fillRect(ROAD.x + ROAD.w - 10, 0, 5, H);

  // lane dashes
  ctx.fillStyle = 'rgba(248,250,252,0.92)';
  const dashH = 54, gapH = 46, period = dashH + gapH;
  const doff = G.roadOffset % period;
  for (let lane = 1; lane < LANES; lane++) {
    const x = ROAD.x + lane * LANE_W - 4;
    for (let y = -period + doff; y < H; y += period) {
      roundedRect(ctx, x, y, 8, dashH, 4); ctx.fill();
    }
  }
}

function drawSceneryItem(s) {
  ctx.save(); ctx.translate(s.x, s.y); ctx.scale(s.s, s.s);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(3, 6, 20, 12, 0, 0, 7); ctx.fill();

  if (s.kind === 'tree') {
    ctx.fillStyle = '#5b3a1e'; ctx.fillRect(-4, -4, 8, 18);
    const greens = ['#15803d', '#16a34a', '#22c55e'];
    [[0, -18, 22], [-14, -6, 15], [14, -6, 15]].forEach(([gx, gy, r], i) => {
      ctx.fillStyle = greens[i % 3];
      ctx.beginPath(); ctx.arc(gx, gy, r, 0, 7); ctx.fill();
    });
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.arc(-6, -22, 8, 0, 7); ctx.fill();
  } else if (s.kind === 'bush') {
    ctx.fillStyle = '#15803d';
    [[-10, 0, 12], [8, -3, 14], [0, 5, 11]].forEach(([gx, gy, r]) => {
      ctx.beginPath(); ctx.arc(gx, gy, r, 0, 7); ctx.fill();
    });
    ctx.fillStyle = '#ef4444';
    [[-8, -4], [6, -8], [12, 2]].forEach(([gx, gy]) => { ctx.beginPath(); ctx.arc(gx, gy, 2.6, 0, 7); ctx.fill(); });
  } else if (s.kind === 'lamp') {
    ctx.fillStyle = '#334155'; ctx.fillRect(-2, -18, 4, 34);
    ctx.fillStyle = '#fbbf24';
    const glow = ctx.createRadialGradient(0, -20, 2, 0, -20, 18);
    glow.addColorStop(0, 'rgba(251,191,36,0.9)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, -20, 18, 0, 7); ctx.fill();
    ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(0, -20, 4.5, 0, 7); ctx.fill();
  } else if (s.kind === 'sign') {
    ctx.fillStyle = '#475569'; ctx.fillRect(-2, -4, 4, 18);
    ctx.fillStyle = '#0ea5e9'; roundedRect(ctx, -24, -26, 48, 24, 5); ctx.fill();
    ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 2; roundedRect(ctx, -21, -23, 42, 18, 4); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('STREET →', 0, -11);
  } else { // rock
    ctx.fillStyle = '#6b7280';
    ctx.beginPath();
    ctx.moveTo(-14, 8); ctx.lineTo(-8, -8); ctx.lineTo(6, -12); ctx.lineTo(15, 2); ctx.lineTo(10, 9);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.moveTo(-8, -8); ctx.lineTo(6, -12); ctx.lineTo(2, -2); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawCoin(coin) {
  const spin = Math.abs(Math.cos(G.time * 4.5 + coin.phase));     // 0…1 coin spin
  const r = 15;
  ctx.save(); ctx.translate(coin.x, coin.y);
  // ground shadow + glow
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(2, 8, r * 0.9, r * 0.45, 0, 0, 7); ctx.fill();
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 2.1);
  glow.addColorStop(0, 'rgba(255,210,62,0.35)'); glow.addColorStop(1, 'rgba(255,210,62,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, r * 2.1, 0, 7); ctx.fill();

  ctx.scale(0.25 + spin * 0.75, 1);
  const g = ctx.createRadialGradient(-4, -5, 2, 0, 0, r);
  g.addColorStop(0, '#fff3b0'); g.addColorStop(0.45, '#ffd23e'); g.addColorStop(1, '#b45309');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = 'rgba(146,64,14,0.7)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.66, 0, 7); ctx.stroke();
  ctx.fillStyle = '#92400e'; ctx.font = `bold ${r}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('$', 0, 1);
  ctx.restore();
}

function drawSkids() {
  ctx.strokeStyle = 'rgba(10,10,12,0.5)';
  for (const s of G.skids) {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
    ctx.globalAlpha = clamp(s.life / s.maxLife, 0, 1) * 0.55;
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(-4, -16, 8, 32);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawParticles() {
  for (const p of G.particles) {
    const a = 1 - p.life / p.maxLife;
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    if (p.type === 'smoke') {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 + p.life * 1.6), 0, 7); ctx.fill();
    } else if (p.type === 'flame') {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * a + 1.5, 0, 7); ctx.fill();
    } else {
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
  }
  ctx.globalAlpha = 1;
}

function drawFloaters() {
  ctx.textAlign = 'center';
  for (const f of G.floaters) {
    const a = 1 - f.life / f.maxLife;
    ctx.globalAlpha = a;
    ctx.font = `italic 900 ${f.big ? 30 : 21}px "Segoe UI", sans-serif`;
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

function drawPlayer() {
  const p = G.player;
  const braking = input().brake && G.state === 'playing';
  // headlight cone ahead of the car
  if (G.state !== 'menu') {
    ctx.save();
    const hg = ctx.createLinearGradient(p.x, p.y - PLAYER_H / 2, p.x, p.y - PLAYER_H / 2 - 170);
    hg.addColorStop(0, 'rgba(255,240,180,0.20)'); hg.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(p.x - 24, p.y - PLAYER_H / 2);
    ctx.lineTo(p.x + 24, p.y - PLAYER_H / 2);
    ctx.lineTo(p.x + 62, p.y - PLAYER_H / 2 - 170);
    ctx.lineTo(p.x - 62, p.y - PLAYER_H / 2 - 170);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  drawCar(ctx, p.x, p.y, PLAYER_W, PLAYER_H, playerCarStyle(), {
    tilt: p.tilt, spin: p.spin, nitro: G.nitroActive && G.state === 'playing',
    brake: braking, lightsOn: true
  });
}

/* ============================ Input ==================================== */

function input() {
  return {
    left:  keys['ArrowLeft']  || keys['KeyA'] || touch.left,
    right: keys['ArrowRight'] || keys['KeyD'] || touch.right,
    up:    keys['ArrowUp']    || keys['KeyW'] || touch.gas,
    brake: keys['ArrowDown']  || keys['KeyS'] || touch.brake,
    nitro: keys['Space'] || touch.nitro
  };
}

window.addEventListener('keydown', (e) => {
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) { keys[e.code] = true; return; }
  keys[e.code] = true;
  AudioEngine.init();

  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'Enter') {
    if (G.state === 'menu') startRace();
    else if (G.state === 'gameover') startRace();
    else if (G.state === 'paused') resumeGame();
  }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (G.state === 'playing' || G.state === 'countdown') pauseGame();
    else if (G.state === 'paused') resumeGame();
    else if ((e.code === 'Escape')) closePanels();
  }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

/* Auto-pause if the tab loses focus mid-race */
document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.state === 'playing') pauseGame();
});

/* --- Touch: hold buttons + drag-to-steer on the canvas --- */
function bindHold(id, prop) {
  const el = $(id); if (!el) return;
  const on = (e) => { e.preventDefault(); touch[prop] = true; el.classList.add('active'); AudioEngine.init(); };
  const off = (e) => { e.preventDefault(); touch[prop] = false; el.classList.remove('active'); };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
}
bindHold('touchLeft', 'left'); bindHold('touchRight', 'right');
bindHold('touchGas', 'gas'); bindHold('touchBrake', 'brake'); bindHold('touchNitro', 'nitro');

canvas.addEventListener('pointerdown', (e) => { AudioEngine.init(); setDragX(e); });
canvas.addEventListener('pointermove', (e) => { if (e.buttons) setDragX(e); });
const endDrag = () => { touch.dragX = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

function setDragX(e) {
  const rect = canvas.getBoundingClientRect();
  touch.dragX = ((e.clientX - rect.left) / rect.width) * W;
}

function touchControlsEnabled() {
  const mode = save.settings.touch;
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
}
function refreshTouchControls() {
  const show = touchControlsEnabled() && (G.state === 'playing' || G.state === 'countdown');
  els.touchControls.classList.toggle('hidden', !show);
}

/* ============================ Flow control ============================= */

function showScreen(which) {
  els.menu.classList.toggle('hidden', which !== 'menu');
  els.garage.classList.toggle('hidden', which !== 'garage');
  els.settings.classList.toggle('hidden', which !== 'settings');
  els.pause.classList.toggle('hidden', which !== 'pause');
  els.gameOver.classList.toggle('hidden', which !== 'gameover');
  const hudOn = (which === 'game' || which === 'pause');
  els.hud.classList.toggle('hidden', !hudOn);
  refreshTouchControls();
}

function closePanels() {
  if (G.state === 'menu') { showScreen('menu'); }
}

function startRace() {
  AudioEngine.init();
  const p = G.player;
  p.x = W / 2; p.y = H - 210; p.vx = 0; p.tilt = 0; p.spin = 0;
  G.traffic = []; G.coinsArr = []; G.particles = []; G.floaters = []; G.skids = [];
  G.score = 0; G.coins = 0; G.distance = 0; G.overtakes = 0; G.nearMisses = 0;
  G.topSpeedKmh = 0; G.runTime = 0;
  G.speed = 0; G.nitro = 100; G.nitroActive = false;
  G.combo = 0; G.comboTimer = 0; G.shake = 0;
  G.spawnTimer = 1.1; G.coinTimer = 2.2;

  // Pre-populate the road so the action starts immediately (outer lanes)
  spawnTraffic(130, 0);
  spawnTraffic(360, 3);

  G.state = 'countdown';
  G.countdownT = 0; G.countdownStep = -1;
  els.countdown.classList.remove('hidden');
  showScreen('game');
  updateHud(true);
}

function pauseGame() {
  if (G.state !== 'playing' && G.state !== 'countdown') return;
  G.resumeTo = G.state;
  G.state = 'paused';
  els.pauseScore.textContent = fmt(G.score);
  els.pauseDistance.textContent = fmt(G.distance) + ' m';
  showScreen('pause');
  AudioEngine.setEngine(0, false);
}

function resumeGame() {
  if (G.state !== 'paused') return;
  els.countdown.classList.toggle('hidden', G.resumeTo !== 'countdown');
  G.state = G.resumeTo || 'playing';
  showScreen('game');
}

function toMenu() {
  G.state = 'menu';
  G.player.spin = 0; G.player.tilt = 0;
  G.player.x = W / 2; G.player.y = H - 210;
  G.traffic = []; G.coinsArr = []; G.floaters = [];
  G.speed = 320;                        // attract-mode cruise behind the menu
  els.countdown.classList.add('hidden');
  refreshMetaUI();
  showScreen('menu');
  AudioEngine.setEngine(0, false);
}

function crash() {
  G.state = 'crashing';
  G.crashT = 0;
  G.shake = 22;
  G.player.spinVel = rand(2.2, 3.4) * (Math.random() < 0.5 ? -1 : 1);
  const p = G.player;
  burst(p.x, p.y - 20, 46, ['#ff7a18', '#ffd23e', '#ff3860', '#f8fafc'], 380, 0.9, 6);
  burst(p.x, p.y, 22, ['rgba(120,120,130,0.9)', 'rgba(80,80,90,0.9)'], 120, 1.8, 14, 'smoke');
  AudioEngine.crash();
  AudioEngine.setEngine(0, false);
  store.set('bank', save.bank);          // bank already increments per coin
  refreshTouchControls();
}

function gameOver() {
  G.state = 'gameover';
  const final = Math.floor(G.score);
  const isNewBest = final > save.best;
  if (isNewBest) { save.best = final; store.set('best', save.best); }

  els.finalScore.textContent = fmt(final);
  els.goBest.textContent = fmt(save.best);
  els.newBestBadge.classList.toggle('hidden', !isNewBest);
  els.statOvertakes.textContent = fmt(G.overtakes);
  els.statDistance.textContent = fmt(G.distance) + ' m';
  els.statCoins.textContent = fmt(G.coins);
  els.statTopSpeed.textContent = Math.round(G.topSpeedKmh) + ' km/h';
  els.statNearMiss.textContent = fmt(G.nearMisses);
  els.statTime.textContent = formatTime(G.runTime);

  showScreen('gameover');
  refreshMetaUI();
}

function formatTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return m > 0 ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`;
}

/* ============================ Update logic ============================= */

function speedTargetKmhToPx(kmh) { return kmh / 0.38; }   // px/sec ↔ km/h display factor

function update(dt) {
  G.time += dt;
  const diff = DIFFICULTIES[save.settings.difficulty] || DIFFICULTIES.normal;
  const car = carById(save.carId);
  const p = G.player;

  /* ---- COUNTDOWN ---- */
  if (G.state === 'countdown') {
    G.countdownT += dt;
    G.speed = lerp(G.speed, 165, dt * 1.6);
    const stepIdx = Math.floor(G.countdownT / 0.72);
    if (stepIdx !== G.countdownStep && stepIdx <= 3) {
      G.countdownStep = stepIdx;
      const labels = ['3', '2', '1', 'GO!'];
      els.countdownText.textContent = labels[stepIdx];
      els.countdownText.classList.toggle('go', stepIdx === 3);
      // restart the pop animation
      els.countdownText.style.animation = 'none'; void els.countdownText.offsetWidth;
      els.countdownText.style.animation = '';
      AudioEngine.beep(stepIdx === 3);
    }
    if (stepIdx >= 4 || G.countdownT > 0.72 * 3 + 0.45) {
      els.countdown.classList.add('hidden');
      G.state = 'playing';
      refreshTouchControls();
    }
  }

  /* ---- PLAYING ---- */
  if (G.state === 'playing') {
    G.runTime += dt;
    const inp = input();

    // target road speed: ramps up with distance, modified by car / pedals / nitro
    const ramp = clamp(G.distance / diff.ramp, 0, 1);            // reaches top speed after a few km
    let target = lerp(diff.base, diff.max, ramp) * car.speed;
    if (inp.up) target *= 1.16;
    if (inp.brake) target *= 0.52;

    // nitro boost
    const wantNitro = inp.nitro && G.nitro > 1 && !inp.brake;
    if (wantNitro && !G.wasNitro) AudioEngine.nitroOn();
    G.wasNitro = wantNitro;
    G.nitroActive = wantNitro;
    if (G.nitroActive) {
      target *= 1.55;
      G.nitro = Math.max(0, G.nitro - 34 * dt);
      G.score += target * dt * 0.012;                            // speed bonus while boosting
      spawnNitroParticles();
    } else {
      G.nitro = Math.min(100, G.nitro + 5.5 * dt * car.nitro);   // slow refill
    }

    // accelerate / decelerate smoothly toward target
    const accel = G.speed < target ? 150 : 340;
    G.speed += clamp(target - G.speed, -accel * dt, accel * dt);

    // steering (keyboard/touch buttons) or drag-to-steer
    let steer = 0;
    if (inp.left) steer -= 1;
    if (inp.right) steer += 1;
    const steerSpeed = 470 * car.handling;
    if (touch.dragX !== null && steer === 0) {
      p.vx = clamp((touch.dragX - p.x) * 9, -steerSpeed * 1.25, steerSpeed * 1.25);
    } else {
      p.vx = lerp(p.vx, steer * steerSpeed, 1 - Math.pow(0.0001, dt)); // smooth ease
    }
    p.x += p.vx * dt;
    p.tilt = lerp(p.tilt, clamp(p.vx * 0.00038, -0.16, 0.16), 1 - Math.pow(0.001, dt));

    // vertical positioning (drive up/down the screen a little)
    if (inp.up) p.y -= 205 * dt;
    if (inp.brake) p.y += 165 * dt;

    // keep the car on the asphalt
    p.x = clamp(p.x, ROAD.x + PLAYER_W / 2 + 4, ROAD.x + ROAD.w - PLAYER_W / 2 - 4);
    p.y = clamp(p.y, H * 0.38, H - 118);

    // distance + score from travel
    const kmh = G.speed * 0.38;
    G.distance += (kmh / 3.6) * dt;
    G.score += (G.speed / 9) * dt * (G.nitroActive ? 1.4 : 1);
    G.topSpeedKmh = Math.max(G.topSpeedKmh, kmh);

    // combo decay
    if (G.comboTimer > 0) { G.comboTimer -= dt; if (G.comboTimer <= 0) G.combo = 0; }

    // spawning
    G.spawnTimer -= dt;
    if (G.spawnTimer <= 0) {
      spawnTraffic();
      const densityBoost = 1 - Math.min(0.38, G.distance / 26000);
      G.spawnTimer = rand(0.95, 1.55) / diff.spawnRate * densityBoost;
    }
    G.coinTimer -= dt;
    if (G.coinTimer <= 0) { spawnCoinLine(); G.coinTimer = rand(2.4, 4.4); }

    // exhaust puffs + skid marks when cornering hard
    G.exhaustAcc += dt;
    if (G.exhaustAcc > 0.05 && G.speed > 60) {
      G.exhaustAcc = 0;
      G.particles.push({
        x: p.x + rand(-14, 14), y: p.y + PLAYER_H / 2 + 4,
        vx: rand(-14, 14), vy: rand(50, 120), life: 0, maxLife: rand(0.3, 0.6),
        size: rand(3.5, 6.5), color: G.nitroActive ? '#7dd3fc' : 'rgba(180,190,205,0.8)', type: 'smoke'
      });
    }
    G.skidAcc += dt;
    if (Math.abs(p.vx) > 300 && G.speed > 380 && G.skidAcc > 0.03) {
      G.skidAcc = 0;
      [-PLAYER_W * 0.34, PLAYER_W * 0.34].forEach(ox =>
        G.skids.push({ x: p.x + ox, y: p.y + PLAYER_H * 0.34, angle: p.tilt, life: 2.4, maxLife: 2.4 }));
    }

    AudioEngine.setEngine(clamp(G.speed / 950, 0, 1), G.nitroActive);
  }

  /* ---- CRASHING (brief slow-motion wreck before the panel) ---- */
  if (G.state === 'crashing') {
    G.crashT += dt;
    G.speed = Math.max(0, G.speed - 520 * dt);
    p.spin += (p.spinVel || 0) * dt;
    p.spinVel *= 0.985;
    if (Math.random() < 0.4) {
      G.particles.push({
        x: p.x + rand(-24, 24), y: p.y + rand(-30, 10),
        vx: rand(-20, 20), vy: rand(-70, -25), life: 0, maxLife: rand(0.8, 1.6),
        size: rand(8, 16), color: 'rgba(90,90,100,0.75)', type: 'smoke'
      });
    }
    if (G.crashT > 1.35) gameOver();
  }

  /* ---- MENU attract mode: gentle cruise, traffic drifts past ---- */
  if (G.state === 'menu') {
    G.speed = lerp(G.speed, 330, dt * 0.8);
    p.x = W / 2 + Math.sin(G.time * 0.4) * 70;
    p.y = H - 132 + Math.sin(G.time * 0.7) * 6;
    p.tilt = Math.cos(G.time * 0.4) * 0.05;
    G.spawnTimer -= dt;
    if (G.spawnTimer <= 0) { spawnTraffic(); G.spawnTimer = rand(1.4, 2.6); }
  }

  /* ---- shared world scroll (all states except fully paused/gameover) ---- */
  if (!['paused', 'gameover'].includes(G.state)) {
    G.roadOffset = (G.roadOffset + G.speed * dt) % 100000;

    // scenery spawns as the world scrolls by
    G.sceneryAcc += G.speed * dt;
    if (G.sceneryAcc > 115) { G.sceneryAcc = 0; spawnSceneryPair(); }
    for (const s of G.scenery) s.y += G.speed * dt;
    G.scenery = G.scenery.filter(s => s.y < H + 70);

    // traffic moves at (player speed − their speed): same direction, slower
    for (const t of G.traffic) {
      t.y += (G.speed - t.speed) * dt;
      // occasional lane change with indicator blink
      if (t.driftAt > 0) {
        t.driftAt -= dt;
        if (t.driftAt <= 0) {
          const dir = Math.random() < 0.5 ? -1 : 1;
          const nl = clamp(t.lane + dir, 0, LANES - 1);
          t.driftTarget = laneCenter(nl);
          t.driftLane = nl;
        }
      } else if (t.driftTarget !== null) {
        t.x += clamp(t.driftTarget - t.x, -55 * dt, 55 * dt);
        if (Math.abs(t.driftTarget - t.x) < 3) { t.lane = t.driftLane; t.driftTarget = null; t.driftAt = -1; }
      }
    }

    // coins are static on the road → they scroll at full player speed
    for (const coin of G.coinsArr) {
      coin.y += G.speed * dt;
      // gentle magnet pull when very close
      if (G.state === 'playing') {
        const dx = p.x - coin.x, dy = p.y - coin.y;
        const d = Math.hypot(dx, dy);
        if (d < 105 && d > 1) { coin.x += (dx / d) * 170 * dt; coin.y += (dy / d) * 170 * dt; }
      }
    }
    G.coinsArr = G.coinsArr.filter(c => c.y < H + 50 && !c.taken);

    if (G.state === 'playing') {
      handleTrafficInteractions(dt);
      handleCoinPickups();
    } else {
      // menu attract mode / crash slow-motion: still cull off-screen traffic
      G.traffic = G.traffic.filter(t => t.y > -340 && t.y < H + 340);
    }
  }

  /* ---- particles / floaters / skids always animate (except pause) ---- */
  if (G.state !== 'paused') {
    for (const pt of G.particles) {
      pt.life += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      if (pt.type === 'spark') pt.vy += 260 * dt;
    }
    G.particles = G.particles.filter(pt => pt.life < pt.maxLife);
    for (const f of G.floaters) { f.life += dt; f.y -= 52 * dt; }
    G.floaters = G.floaters.filter(f => f.life < f.maxLife);
    for (const s of G.skids) s.life -= dt;
    G.skids = G.skids.filter(s => s.life > 0);
  }

  G.shake = Math.max(0, G.shake - dt * 26);
  if (['playing', 'countdown'].includes(G.state)) updateHud(false);
}

/* Traffic: overtake scoring, near-miss detection, collision */
function handleTrafficInteractions(dt) {
  const p = G.player;
  // forgiving hitboxes: shrink both cars a little so grazes feel fair
  const pw = PLAYER_W * 0.74, ph = PLAYER_H * 0.86;

  for (const t of G.traffic) {
    const dx = t.x - p.x;
    const dy = t.y - p.y;

    // crossing the player's centre line → near-miss check at closest pass
    if (!t.crossed && dy > 0) {
      t.crossed = true;
      const gap = Math.abs(dx) - (PLAYER_W + t.w) / 2;
      if (gap > -6 && gap < 30) {
        G.nearMisses++;
        G.score += 50;
        G.nitro = Math.min(100, G.nitro + 6);
        addFloater(p.x, p.y - 96, 'NEAR MISS +50', '#67e8f9', true);
        AudioEngine.nearMiss();
        burst(p.x + Math.sign(dx) * PLAYER_W / 2, p.y, 8, ['#67e8f9', '#ffffff'], 180, 0.4, 4);
      }
    }

    // fully passed the player → overtake points × combo
    if (!t.passed && t.y - t.h / 2 > p.y + PLAYER_H / 2) {
      t.passed = true;
      G.overtakes++;
      G.combo = G.comboTimer > 0 ? Math.min(G.combo + 1, 8) : 1;
      G.comboTimer = 4;
      const pts = 100 * G.combo;
      G.score += pts;
      G.nitro = Math.min(100, G.nitro + 7);
      addFloater(t.x, t.y - 30, `OVERTAKE +${pts}`, G.combo > 1 ? '#ffd23e' : '#e2e8f0');
      if (G.combo >= 3) addFloater(p.x, p.y - 110, `COMBO ×${G.combo}`, '#ff9f1c', true);
      AudioEngine.whoosh();
    }

    // AABB collision with shrunk hitboxes
    const tw = t.w * 0.74, th = t.h * 0.86;
    if (Math.abs(dx) < (pw + tw) / 2 && Math.abs(dy) < (ph + th) / 2) {
      crash();
      return;
    }
  }
  // cull traffic far above/below
  G.traffic = G.traffic.filter(t => t.y > -320 && t.y < H + 320);
}

function handleCoinPickups() {
  const p = G.player;
  for (const coin of G.coinsArr) {
    if (coin.taken) continue;
    const dx = coin.x - p.x, dy = coin.y - p.y;
    if (Math.abs(dx) < PLAYER_W / 2 + 16 && Math.abs(dy) < PLAYER_H / 2 + 16) {
      coin.taken = true;
      G.coins++;
      save.bank++;
      G.score += 25;
      G.nitro = Math.min(100, G.nitro + 4);
      addFloater(coin.x, coin.y - 18, '+25 🪙', '#ffd23e');
      burst(coin.x, coin.y, 10, ['#ffd23e', '#fff3b0', '#f59e0b'], 150, 0.45, 4);
      AudioEngine.coin();
    }
  }
}

function spawnNitroParticles() {
  const p = G.player;
  for (let i = 0; i < 2; i++) {
    G.particles.push({
      x: p.x + (i === 0 ? -14 : 14) + rand(-3, 3), y: p.y + PLAYER_H / 2 + 8,
      vx: rand(-24, 24), vy: rand(260, 430), life: 0, maxLife: rand(0.18, 0.34),
      size: rand(5, 10), color: pick(['#67e8f9', '#22d3ee', '#ff9f1c', '#ffd23e']), type: 'flame'
    });
  }
  if (G.shake < 2.2) G.shake = 2.2;   // subtle vibration while boosting
}

/* ============================== Rendering ============================== */

function render() {
  // fit logical 720×960 space onto the canvas backing store
  const sx = canvas.width / W, sy = canvas.height / H;
  ctx.setTransform(sx, 0, 0, sy, 0, 0);

  // screen shake
  if (G.shake > 0.2) {
    ctx.translate(rand(-G.shake, G.shake), rand(-G.shake, G.shake));
  }

  drawRoad();
  drawSkids();

  // scenery above the grass, below the cars
  for (const s of G.scenery) drawSceneryItem(s);

  // coins
  for (const coin of G.coinsArr) drawCoin(coin);

  // traffic (sorted so lower cars draw over higher ones)
  const sorted = [...G.traffic].sort((a, b) => a.y - b.y);
  for (const t of sorted) {
    drawCar(ctx, t.x, t.y, t.w, t.h,
      { type: t.type, ...t.color },
      { brake: G.speed > t.speed + 130, phase: t.blinkPhase });
    // lane-change indicator blink
    if (t.driftTarget !== null && Math.floor(G.time * 4) % 2 === 0) {
      const dir = Math.sign(t.driftTarget - t.x);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(t.x + dir * t.w * 0.52, t.y - t.h * 0.28);
      ctx.lineTo(t.x + dir * (t.w * 0.52 + 12), t.y - t.h * 0.21);
      ctx.lineTo(t.x + dir * t.w * 0.52, t.y - t.h * 0.14);
      ctx.closePath(); ctx.fill();
    }
  }

  drawPlayer();
  drawParticles();

  // nitro speed lines at the screen edges
  if (G.nitroActive && G.state === 'playing') {
    ctx.strokeStyle = 'rgba(255,255,255,0.20)'; ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const y = (G.time * 900 + i * 170) % (H + 120) - 60;
      const x = i % 2 === 0 ? rand(6, 44) : W - rand(6, 44);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + rand(40, 90)); ctx.stroke();
    }
  }

  drawFloaters();

  // vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = vg; ctx.fillRect(-30, -30, W + 60, H + 60);
}

/* Main loop — requestAnimationFrame with clamped delta-time so physics
   stays stable even on slow frames / tab switches. */
let lastTime = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = clamp((now - lastTime) / 1000, 0, 0.05);
  lastTime = now;
  update(dt);
  render();
}

/* ================================ HUD ================================== */

const hudCache = {};
function setText(el, key, val) {
  if (hudCache[key] !== val) { hudCache[key] = val; el.textContent = val; }
}

function updateHud(force) {
  setText(els.hudScore, 'score', fmt(G.score));
  setText(els.hudBest, 'best', fmt(Math.max(save.best, G.score)));
  setText(els.hudCoins, 'coins', fmt(G.coins));

  const kmh = Math.round(G.speed * 0.38);
  setText(els.hudSpeed, 'speed', String(kmh));
  const frac = clamp(kmh / 300, 0, 1);
  els.speedArc.style.strokeDashoffset = String(176 * (1 - frac));
  els.speedArc.style.stroke = G.nitroActive ? '#ffb020' : (frac > 0.78 ? '#ff5d5d' : '#22d3ee');

  els.nitroFill.style.width = G.nitro.toFixed(1) + '%';
  els.nitroFill.classList.toggle('boosting', G.nitroActive);
  els.nitroFill.classList.toggle('low', G.nitro < 18 && !G.nitroActive);

  setText(els.distanceLabel, 'dist', fmt(G.distance) + ' m');

  const showCombo = G.combo >= 2 && G.comboTimer > 0;
  els.hudCombo.classList.toggle('hidden', !showCombo);
  if (showCombo) setText(els.hudCombo, 'combo', `COMBO ×${G.combo}`);
}

/* ============================ Meta UI ================================== */

function refreshMetaUI() {
  els.menuBest.textContent = fmt(save.best);
  els.menuBank.textContent = fmt(save.bank);
  els.garageBank.textContent = fmt(save.bank);
  els.btnMuteHud.textContent = save.settings.muted ? '🔇' : '🔊';
}

/* ---- Garage: cards built from the catalog, mini canvases reuse drawCar ---- */
function renderGarage() {
  els.garageBank.textContent = fmt(save.bank);
  els.carGrid.innerHTML = '';
  for (const car of CARS) {
    const owned = save.owned.includes(car.id);
    const selected = save.carId === car.id;
    const card = document.createElement('div');
    card.className = 'car-card' + (selected ? ' selected' : '');

    const cv = document.createElement('canvas');
    cv.width = 150; cv.height = 210;
    cv.style.width = '104px'; cv.style.height = '146px';
    const c2 = cv.getContext('2d');
    c2.translate(75, 105);
    // soft floor glow under the showroom car
    const rg = c2.createRadialGradient(0, 10, 6, 0, 10, 78);
    rg.addColorStop(0, car.body + '55'); rg.addColorStop(1, 'transparent');
    c2.fillStyle = rg; c2.beginPath(); c2.arc(0, 10, 78, 0, 7); c2.fill();
    drawCar(c2, 0, 0, 64, 122,
      { type: 'sports', style: car.style, body: car.body, dark: car.dark, light: car.light, accent: car.accent },
      { lightsOn: true });

    const stat = (label, v) =>
      `<div class="stat-line"><span style="width:38px;text-align:left">${label}</span>
       <span class="bar"><i style="width:${Math.round(clamp(v,0,1.35)/1.35*100)}%"></i></span></div>`;

    card.appendChild(cv);
    const info = document.createElement('div');
    info.innerHTML = `
      <div class="car-name">${car.name}</div>
      <div class="car-stats">
        ${stat('SPD', car.speed)}${stat('GRIP', car.handling)}${stat('NITRO', car.nitro)}
      </div>`;
    card.appendChild(info);

    let action;
    if (selected) {
      action = document.createElement('div');
      action.className = 'owned-tag';
      action.textContent = '★ CURRENT RIDE';
    } else if (owned) {
      action = document.createElement('button');
      action.className = 'btn btn-ghost car-action';
      action.textContent = 'DRIVE THIS';
      action.addEventListener('click', () => {
        save.carId = car.id; store.set('car', car.id);
        AudioEngine.init(); AudioEngine.click();
        renderGarage();
      });
    } else {
      action = document.createElement('button');
      action.className = 'btn btn-primary car-action';
      const afford = save.bank >= car.cost;
      action.textContent = afford ? `🪙 ${fmt(car.cost)} · BUY` : `🔒 ${fmt(car.cost)} COINS`;
      action.disabled = !afford;
      action.addEventListener('click', () => {
        if (save.bank < car.cost) return;
        save.bank -= car.cost; store.set('bank', save.bank);
        save.owned.push(car.id); store.set('owned', save.owned);
        save.carId = car.id; store.set('car', car.id);
        AudioEngine.init(); AudioEngine.buy();
        burst(G.player.x, G.player.y - 60, 26, ['#ffd23e', '#fff3b0', '#ff9f1c'], 240, 0.8, 5);
        renderGarage(); refreshMetaUI();
      });
    }
    card.appendChild(action);
    els.carGrid.appendChild(card);
  }
}

/* ---- Settings bindings ---- */
function syncSettingsUI() {
  $('setMuted').checked = !save.settings.muted;
  $('setMusic').value = save.settings.music;
  $('musicVal').textContent = save.settings.music + '%';
  $('setSfx').value = save.settings.sfx;
  $('sfxVal').textContent = save.settings.sfx + '%';
  document.querySelectorAll('#setDifficulty button').forEach(b =>
    b.classList.toggle('active', b.dataset.diff === save.settings.difficulty));
  document.querySelectorAll('#setTouch button').forEach(b =>
    b.classList.toggle('active', b.dataset.touch === save.settings.touch));
  refreshMetaUI();
}

$('setMuted').addEventListener('change', (e) => {
  save.settings.muted = !e.target.checked;
  persistSettings(); AudioEngine.init(); AudioEngine.applyVolumes(); refreshMetaUI();
});
$('setMusic').addEventListener('input', (e) => {
  save.settings.music = +e.target.value; $('musicVal').textContent = e.target.value + '%';
  persistSettings(); AudioEngine.applyVolumes();
});
$('setSfx').addEventListener('input', (e) => {
  save.settings.sfx = +e.target.value; $('sfxVal').textContent = e.target.value + '%';
  persistSettings(); AudioEngine.applyVolumes();
});
$('setDifficulty').addEventListener('click', (e) => {
  const btn = e.target.closest('button'); if (!btn) return;
  save.settings.difficulty = btn.dataset.diff; persistSettings(); syncSettingsUI(); AudioEngine.click();
});
$('setTouch').addEventListener('click', (e) => {
  const btn = e.target.closest('button'); if (!btn) return;
  save.settings.touch = btn.dataset.touch; persistSettings(); syncSettingsUI(); refreshTouchControls(); AudioEngine.click();
});

/* Two-step reset (first click arms, second confirms) */
let resetArmed = false, resetTimer = null;
$('btnResetSave').addEventListener('click', (e) => {
  if (!resetArmed) {
    resetArmed = true;
    e.currentTarget.textContent = '⚠️ Sure? Click again to erase';
    e.currentTarget.classList.add('armed');
    resetTimer = setTimeout(() => {
      resetArmed = false;
      e.currentTarget.textContent = 'Reset best & coins';
      e.currentTarget.classList.remove('armed');
    }, 3000);
    return;
  }
  clearTimeout(resetTimer); resetArmed = false;
  save.best = 0; save.bank = 0; save.owned = ['viper']; save.carId = 'viper';
  store.set('best', 0); store.set('bank', 0); store.set('owned', ['viper']); store.set('car', 'viper');
  e.currentTarget.textContent = 'Reset best & coins';
  e.currentTarget.classList.remove('armed');
  renderGarage(); refreshMetaUI();
  AudioEngine.crash();
});

/* ============================ Button wiring ============================ */

function wireClick(id, fn) {
  $(id).addEventListener('click', (e) => { AudioEngine.init(); AudioEngine.click(); fn(e); });
}

wireClick('btnPlay', startRace);
wireClick('btnGarage', () => { renderGarage(); showScreen('garage'); });
wireClick('btnSettings', () => { syncSettingsUI(); showScreen('settings'); });
wireClick('btnPause', pauseGame);
wireClick('btnResume', resumeGame);
wireClick('btnRestartFromPause', startRace);
wireClick('btnMenuFromPause', toMenu);
wireClick('btnRestart', startRace);
wireClick('btnMenuFromGameOver', toMenu);
wireClick('btnMuteHud', toggleMute);

document.querySelectorAll('[data-close]').forEach(btn =>
  btn.addEventListener('click', () => { AudioEngine.init(); AudioEngine.click(); showScreen('menu'); }));

function toggleMute() {
  AudioEngine.init();
  save.settings.muted = !save.settings.muted;
  persistSettings();
  AudioEngine.applyVolumes();
  syncSettingsUI();
}

/* Any first interaction unlocks the AudioContext (browser autoplay policy) */
window.addEventListener('pointerdown', () => AudioEngine.init(), { once: false });

/* ================================ Boot ================================= */

resizeCanvas();
refreshMetaUI();
syncSettingsUI();
renderGarage();
showScreen('menu');
G.speed = 320;
requestAnimationFrame(loop);
