/* ==========================================================================
   NORTH POLE ARCADE: THE CHRISTMAS GAMEVERSE
   Vanilla ES6+. One classic script so it runs straight from file://.

   Modules:
    1. Configuration and utilities      8. Snowball Pop
    2. Storage and player profile       9. Ornament Memory
    3. Two-screen sync                 10. Achievements
    4. Page transitions                11. Personal bests
    5. Web Audio synth                 12. Hub UI and game host
    6. North Pole Climber              13. Settings and accessibility
    7. Gift Catcher
   ========================================================================== */
(() => {
'use strict';

/* ==========================================================================
   1. CONFIGURATION AND UTILITIES
   ========================================================================== */
const MAX_DT = 0.05;            // seconds: a stalled tab never "teleports" objects
const TAU = Math.PI * 2;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const fmt = n => Math.round(n).toLocaleString('en-IN');
/** Smallest signed difference between two angles, in the range -PI..PI. */
const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** Create an element. Text is always set with textContent (never innerHTML). */
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const GAMES = {
  climber: {
    title: 'North Pole Climber', badge: 'Physics racing', difficulty: 3, featured: true,
    desc: "Drive Santa's Turbo Sleigh-Rover over snowy hills, flip through the air and reach the workshop before the fuel runs out.",
    how: ['Right arrow or D: gas. Left arrow or A: brake and reverse.', 'Space, W or Up: turbo (burns fuel faster).', 'In the air, gas tips the nose up and brake tips it down. Land on your runners for a flip bonus.', 'Grab gifts and magic fuel flasks. Watch out for slippery glacier ice!', 'E or M: Elf Magnet when charged. Q or Shift: Stabilize mid-air.', 'Reach the North Pole finish at 800 m. R restarts, P pauses.']
  }
};
const GAME_IDS = ['climber'];

/* ==========================================================================
   2. STORAGE AND PLAYER PROFILE MANAGER
   ========================================================================== */
const Store = (() => {
  const memory = {};            // used when localStorage is blocked or full
  let available = true;
  try { localStorage.setItem('npa.test', '1'); localStorage.removeItem('npa.test'); }
  catch (e) { available = false; console.warn('localStorage unavailable, progress lasts for this visit only.', e); }

  return {
    available: () => available,
    get(key, fallback) {
      try {
        const raw = available ? localStorage.getItem(key) : memory[key];
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) { console.warn('Unreadable saved value for', key, e); return fallback; }
    },
    set(key, value) {
      const raw = JSON.stringify(value);
      memory[key] = raw;
      try { if (available) localStorage.setItem(key, raw); }
      catch (e) { console.warn('Could not save', key, e); }
    }
  };
})();

const num = (v, d = 0) => (Number.isFinite(v) && v >= 0 ? v : d);

const Profile = (() => {
  const KEY = 'npa.profile.v1';
  const blank = () => ({ best: { climber: 0 }, bestDist: 0 });
  /** Merge saved data over defaults and reject bad types. */
  const load = () => {
    const base = blank();
    const saved = Store.get(KEY, null);
    if (!saved || typeof saved !== 'object') { Store.set(KEY, base); return base; }
    base.bestDist = num(saved.bestDist);
    if (saved.best && typeof saved.best === 'object') {
      GAME_IDS.forEach(id => { base.best[id] = num(saved.best[id]); });
    }
    return base;
  };
  let data = load();
  return {
    get data() { return data; },
    save() { Store.set(KEY, data); },
    reload() { data = load(); },
    reset() { data = blank(); this.save(); }
  };
})();

const Settings = (() => {
  const KEY = 'npa.settings.v2';
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const legacy = Store.get('npa.settings.v1', null);
  const saved = Store.get(KEY, null);
  const data = Object.assign(
    { sound: true, music: true, volume: 70, sfx: 80, reduced: !!prefersReduced, vibration: true, sensitivity: 100 },
    saved || (legacy ? { volume: legacy.volume ?? 70, sfx: legacy.sfx ?? 80, reduced: !!legacy.reduced, vibration: legacy.vibration ?? true, sensitivity: legacy.sensitivity ?? 100 } : {})
  );
  return { data, save() { Store.set(KEY, data); } };
})();

const vibrate = ms => {
  const touched = !navigator.userActivation || navigator.userActivation.hasBeenActive;
  if (Settings.data.vibration && navigator.vibrate && touched) {
    try { navigator.vibrate(ms); } catch (e) { console.warn('Vibration blocked', e); }
  }
};

/* ==========================================================================
   3. TWO-SCREEN SYNC MANAGER
   Protocol: { app, room, type, ts, payload, from, id }
   BroadcastChannel is the main road. localStorage "storage" events are the
   fallback, used until the peer has been heard on BroadcastChannel.
   Both only reach tabs of the SAME browser and origin, not other devices.
   ========================================================================== */
const Sync = (() => {
  const APP = 'north-pole-arcade';
  const BUS_KEY = 'npa.bus';
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const me = uid();
  const listeners = [];
  const seen = new Set();       // message ids, so BC + storage copies count once
  let channel = null;
  let room = '';
  let peerViaBC = false;
  let seq = 0;

  try {
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel('npa-arcade');
      channel.onmessage = e => receive(e.data, 'bc');
    }
  } catch (e) { console.warn('BroadcastChannel unavailable', e); channel = null; }

  window.addEventListener('storage', e => {
    if (e.key !== BUS_KEY || !e.newValue) return;
    try { receive(JSON.parse(e.newValue), 'storage'); }
    catch (err) { console.warn('Ignored a malformed sync message', err); }
  });

  /** Validate a message and drop anything from another app or room. */
  function receive(msg, via) {
    if (!msg || msg.app !== APP || msg.room !== room || msg.from === me) return;
    if (typeof msg.type !== 'string' || typeof msg.ts !== 'number') return;
    if (via === 'bc') peerViaBC = true;
    if (seen.has(msg.id)) return;
    seen.add(msg.id);
    if (seen.size > 300) seen.delete(seen.values().next().value);
    listeners.forEach(fn => fn(msg));
  }

  return {
    id: me,
    supported: () => !!channel || Store.available(),
    get room() { return room; },
    usingFallback: () => !peerViaBC,
    makeCode() { return Array.from({ length: 4 }, () => pick(ALPHABET.split(''))).join(''); },
    cleanCode: s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4),
    join(code) { room = code; peerViaBC = false; },
    on(fn) { listeners.push(fn); },
    send(type, payload = {}) {
      if (!room) return;
      const msg = { app: APP, room, type, ts: Date.now(), payload, from: me, id: me + ':' + (++seq) };
      if (channel) channel.postMessage(msg);
      if (!channel || !peerViaBC) {
        try { localStorage.setItem(BUS_KEY, JSON.stringify(msg)); }
        catch (e) { /* storage blocked: BroadcastChannel is still in use */ }
      }
    }
  };
})();

/* ==========================================================================
   5. WEB AUDIO SYNTH (module 4, transitions, follows below)
   ========================================================================== */
const Sfx = (() => {
  let ac = null, master, fxGain, musicGain, musicTimer = null, step = 0, nextTime = 0, engine = null, wind = null;

  /** Browsers only allow audio after a user gesture, so this runs on first input. */
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain(); fxGain = ac.createGain(); musicGain = ac.createGain();
    fxGain.connect(master); musicGain.connect(master); master.connect(ac.destination);
    apply();
  }
  function apply() {
    const s = Settings.data;
    if (!ac) return;
    master.gain.value = s.volume / 100;
    fxGain.gain.value = s.sound ? s.sfx / 100 : 0;
    musicGain.gain.value = s.music ? 0.55 : 0;
    if (s.music && !musicTimer) startMusic();
    if (!s.music && musicTimer) stopMusic();
  }
  /** One note with a quick attack and exponential release; `slide` bends the pitch. */
  function tone(freq, dur, type = 'sine', vol = 0.3, when = 0, slide = 0, out = fxGain) {
    if (!ac) return;
    const t = ac.currentTime + when;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }
  /** Filtered white noise for snow puffs, crashes and whooshes. */
  function noise(dur, cutoff, vol = 0.4) {
    if (!ac) return;
    const len = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf; f.type = 'lowpass'; f.frequency.value = cutoff; g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(fxGain); src.start();
  }
  const sounds = {
    click: () => tone(660, 0.07, 'triangle', 0.18),
    gift: () => { tone(880, 0.1, 'sine', 0.25); tone(1320, 0.16, 'sine', 0.2, 0.07); },
    gold: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.18, 'triangle', 0.2, i * 0.05)),
    fuel: () => tone(300, 0.25, 'square', 0.12, 0, 500),
    pop: () => { tone(520, 0.1, 'sine', 0.35, 0, -340); noise(0.08, 3000, 0.2); },
    flip: () => tone(420, 0.09, 'triangle', 0.16, 0, 200),
    match: () => [659, 831, 988].forEach((f, i) => tone(f, 0.22, 'sine', 0.22, i * 0.08)),
    wrong: () => tone(200, 0.22, 'sawtooth', 0.14, 0, -90),
    turbo: () => { tone(140, 0.45, 'sawtooth', 0.16, 0, 520); noise(0.4, 1400, 0.2); },
    crash: () => { noise(0.55, 700, 0.8); tone(120, 0.4, 'square', 0.2, 0, -80); },
    bump: () => noise(0.12, 500, 0.35),
    shake: () => [1568, 2093, 1760, 2349, 2637].forEach((f, i) => tone(f, 0.35, 'sine', 0.1, i * 0.06)),
    start: () => [523, 659, 784].forEach((f, i) => tone(f, 0.14, 'square', 0.1, i * 0.09)),
    victory: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.28, 'triangle', 0.25, i * 0.12)),
    gameover: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.34, 'triangle', 0.22, i * 0.18)),
    unlock: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.3, 'sine', 0.2, i * 0.09))
  };

  /* Public-domain Christmas "Jingle Bells" celesta & warm pad loop + alpine winter breeze (pure Web Audio). */
  const MELODY = [
    659,0,659,0,659,0,0,0, 659,0,659,0,659,0,0,0,
    659,0,784,0,523,0,587,0, 659,0,0,0,0,0,0,0,
    698,0,698,0,698,0,698,0, 698,0,659,0,659,0,659,659,
    659,0,587,0,587,0,659,0, 587,0,0,0,784,0,0,0,
    659,0,659,0,659,0,0,0, 659,0,659,0,659,0,0,0,
    659,0,784,0,523,0,587,0, 659,0,0,0,0,0,0,0,
    698,0,698,0,698,0,698,0, 698,0,659,0,659,0,659,659,
    784,0,784,0,698,0,587,0, 523,0,0,0,0,0,0,0
  ];
  const BASS = [131, 131, 131, 131, 87, 131, 147, 98, 131, 131, 131, 131, 87, 131, 98, 131];
  const CHORDS = [
    [262,330,392], [262,330,392], [262,330,392], [262,330,392],
    [175,220,262], [262,330,392], [147,220,294], [196,247,294],
    [262,330,392], [262,330,392], [262,330,392], [262,330,392],
    [175,220,262], [262,330,392], [196,247,294], [262,330,392]
  ];
  function padTone(freq, dur, vol, when) {
    if (!ac) return;
    const t = ac.currentTime + when, o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(freq, t);
    f.type = 'lowpass'; f.frequency.setValueAtTime(900, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(musicGain);
    o.start(t); o.stop(t + dur + 0.04);
  }
  function startWind() {
    if (!ac || wind) return;
    const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; d[i] = last * 3.2; }
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), lfo = ac.createOscillator(), lfoG = ac.createGain(), g = ac.createGain();
    src.buffer = buf; src.loop = true;
    f.type = 'bandpass'; f.frequency.value = 340; f.Q.value = 1.4;
    lfo.frequency.value = 0.09; lfoG.gain.value = 120;
    g.gain.value = 0.07;
    lfo.connect(lfoG); lfoG.connect(f.frequency);
    src.connect(f); f.connect(g); g.connect(musicGain);
    src.start(); lfo.start();
    wind = { src, lfo, f, lfoG, g };
  }
  function stopWind() {
    if (!wind) return;
    try { wind.src.stop(); wind.lfo.stop(); wind.src.disconnect(); wind.lfo.disconnect(); wind.g.disconnect(); } catch {}
    wind = null;
  }
  function startMusic() {
    startWind();
    nextTime = ac.currentTime + 0.1; step = 0;
    musicTimer = setInterval(() => {                       // look-ahead scheduler
      if (document.hidden || ac.state !== 'running') { nextTime = ac.currentTime + 0.1; return; }
      while (nextTime < ac.currentTime + 0.3) {
        const when = Math.max(0, nextTime - ac.currentTime);
        const s = step % 128, bar = Math.floor(s / 8);
        const n = MELODY[s];
        if (n) {
          tone(n, 0.36, 'sine', 0.21, when, 0, musicGain);
          tone(n * 2, 0.18, 'triangle', 0.045, when + 0.004, 0, musicGain);
        }
        if (step % 8 === 0) CHORDS[bar].forEach(cf => padTone(cf, 1.45, 0.05, when));
        if (step % 4 === 0) {
          tone(BASS[bar] * (step % 8 ? 1.5 : 1), 0.42, 'triangle', 0.19, when, 0, musicGain);
          tone(2637, 0.05, 'sine', 0.025, when, 0, musicGain);
        }
        nextTime += 0.19; step++;
      }
    }, 90);
  }
  function stopMusic() { clearInterval(musicTimer); musicTimer = null; stopWind(); }

  return {
    init, apply,
    pauseBg(hide) {
      if (!ac) return;
      if (hide && ac.state === 'running') ac.suspend().catch(() => {});
      else if (!hide && ac.state === 'suspended' && (Settings.data.sound || Settings.data.music)) ac.resume().catch(() => {});
    },
    play(name) { if (ac && Settings.data.sound && sounds[name]) sounds[name](); },
    bell(speedRatio = 0.5) {
      if (!ac || !Settings.data.sound) return;
      const base = 2093 * (0.985 + Math.random() * 0.03);
      const vol = 0.03 + clamp(speedRatio, 0, 1) * 0.04;
      tone(base, 0.085, 'sine', vol, 0);
      tone(base * 1.26, 0.07, 'sine', vol * 0.65, 0.004);
    },
    /** Continuous sleigh engine; pitch follows speed (0..1). null turns it off. */
    engine(level) {
      if (!ac) return;
      if (level === null) {
        if (engine) { engine.o.stop(); engine.o.disconnect(); engine.g.disconnect(); engine = null; }
        return;
      }
      if (!engine) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sawtooth'; g.gain.value = 0; o.connect(g); g.connect(fxGain); o.start();
        engine = { o, g };
      }
      engine.o.frequency.setTargetAtTime(45 + level * 110, ac.currentTime, 0.08);
      engine.g.gain.setTargetAtTime(Settings.data.sound ? 0.018 + level * 0.025 : 0, ac.currentTime, 0.08);
    }
  };
})();

/* ==========================================================================
   4. PAGE TRANSITION CONTROLLER
   A circle of winter night grows from where you clicked, Santa flies across
   while the view is swapped, then a second circle opens onto the new page.
   ========================================================================== */
const Transition = (() => {
  const curtain = $('#curtain');
  const main = $('#main');
  const canvas = el('canvas'); curtain.append(canvas);
  const c = canvas.getContext('2d');
  const COVER = 380, HOLD = 140, OPEN = 440;
  let busy = false, queued = null, point = null;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  addEventListener('pointerdown', e => { point = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);
  const ease = p => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;

  function rim(x, y, r, t) {
    if (r < 2) return;
    c.lineWidth = 7; c.strokeStyle = '#ffcf70'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
    c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.arc(x, y, r + 9, 0, TAU); c.stroke();
    for (let i = 0; i < 46; i++) {                    // snow swirling on the edge
      const a = i / 46 * TAU + t * 2.2, d = r + Math.sin(i * 7 + t * 8) * 18;
      Draw.circle(c, x + Math.cos(a) * d, y + Math.sin(a) * d, 2 + i % 4, '#fff');
    }
  }

  function play(swap) {
    return new Promise(done => {
      const w = innerWidth, h = innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = w * dpr; canvas.height = h * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const fresh = point && performance.now() - point.at < 1500;
      const ox = fresh ? point.x : w / 2, oy = fresh ? point.y : h / 2;
      const far = (x, y) => Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 30;
      const night = c.createLinearGradient(0, 0, 0, h);
      night.addColorStop(0, '#2b3466'); night.addColorStop(1, '#101530');
      const k = clamp(w / 900, 0.55, 1.5);
      let swapped = false, start = 0;
      curtain.classList.add('run');
      function frame(now) {
        if (!start) start = now;
        const ms = now - start, t = ms / 1000;
        c.clearRect(0, 0, w, h);
        c.fillStyle = night;
        if (ms < COVER) {
          const r = far(ox, oy) * ease(ms / COVER);
          c.beginPath(); c.arc(ox, oy, r, 0, TAU); c.fill(); rim(ox, oy, r, t);
        } else {
          c.fillRect(0, 0, w, h);
          if (!swapped) { swapped = true; swap(); }
        }
        const p = ms / (COVER + HOLD + OPEN);          // Santa crosses the whole screen
        const sx = lerp(-260 * k, w + 260 * k, p), sy = h * 0.5 - Math.sin(p * Math.PI) * h * 0.14;
        const r = ms > COVER + HOLD ? far(w / 2, h / 2) * ease(Math.min(1, (ms - COVER - HOLD) / OPEN)) : 0;
        if (r) {
          c.save(); c.globalCompositeOperation = 'destination-out';
          c.beginPath(); c.arc(w / 2, h / 2, r, 0, TAU); c.fill(); c.restore();
          rim(w / 2, h / 2, r, t);
        }
        for (let i = 1; i < 26; i++) Draw.circle(c, sx - (70 + i * 16) * k, sy + Math.sin(t * 9 + i) * (4 + i * 0.6), Math.max(1, 6 - i * 0.2) * k, `rgba(255,224,150,${0.9 - i * 0.032})`);
        c.save(); c.translate(sx, sy); c.rotate(Math.cos(p * Math.PI) * -0.14); c.scale(k, k);
        Draw.team(c, t, 4, t * 10, 0.95); Draw.sleigh(c, t);
        c.restore();
        if (ms < COVER + HOLD + OPEN) requestAnimationFrame(frame);
        else { curtain.classList.remove('run'); done(); }
      }
      Sfx.play('shake');
      requestAnimationFrame(frame);
    });
  }

  async function run(swap) {
    if (busy) { queued = swap; return; }          // latest click wins
    busy = true;
    if (Settings.data.reduced) {                  // reduced motion: quick fade
      main.classList.add('fading'); await wait(120);
      swap(); main.classList.remove('fading');
    } else await play(swap);
    busy = false;
    if (queued) { const next = queued; queued = null; run(next); }
  }
  return { run };
})();

/* ---------- Shared effects: full-screen confetti and snow bursts ---------- */
const FX = (() => {
  const canvas = $('#fx'), ctx = canvas.getContext('2d');
  let parts = [], raf = 0, last = 0;
  const COLORS = ['#f6c667', '#d13b57', '#2fc48d', '#8fd3ff', '#ffffff'];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function frame(t) {
    const dt = Math.min(MAX_DT, (t - last) / 1000 || 0.016);
    last = t;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0 || p.y >= innerHeight + 20) {
        parts[i] = parts[parts.length - 1];
        parts.pop();
        continue;
      }
      p.vy += p.g * dt; p.vx *= 1 - 0.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.spin * dt;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.globalAlpha = Math.min(1, p.life); ctx.fillStyle = p.c;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, TAU); ctx.fill(); }
      else if (p.gift) {
        ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s);
        ctx.fillStyle = '#fbf3e0'; ctx.fillRect(-p.s / 10, -p.s / 2, p.s / 5, p.s); ctx.fillRect(-p.s / 2, -p.s / 10, p.s, p.s / 5);
      } else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    raf = parts.length ? requestAnimationFrame(frame) : 0;   // loop stops when idle
    if (!raf) ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
  function add(list) {
    for (let i = 0; i < list.length; i++) parts.push(list[i]);
    if (parts.length > 320) parts.splice(0, parts.length - 320);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }
  return {
    confetti(amount = 160) {
      const n = Settings.data.reduced ? 20 : amount;
      add(Array.from({ length: n }, (_, i) => ({
        x: i % 2 ? innerWidth * 0.15 : innerWidth * 0.85, y: innerHeight * 0.72,
        vx: rand(-420, 420), vy: rand(-850, -250), g: 620, s: rand(7, 14), a: rand(0, TAU),
        spin: rand(-9, 9), c: pick(COLORS), life: rand(1.6, 3)
      })));
    },
    sparkle(x, y) {
      add([{ x: x + rand(-6, 6), y, vx: rand(-30, 30), vy: rand(-20, 30), g: 60, s: rand(3, 6), a: 0, spin: 0, c: pick(COLORS), round: true, life: rand(0.5, 0.9) }]);
    },
    presents(x, y) {
      if (Settings.data.reduced) return;
      add(Array.from({ length: 28 }, (_, i) => ({
        x, y, vx: rand(-190, 190), vy: rand(-620, -280), g: 640, s: i < 10 ? rand(15, 22) : rand(5, 9), a: rand(0, TAU),
        spin: rand(-6, 6), c: pick(COLORS), round: i >= 10, gift: i < 10, life: rand(1.2, 2)
      })));
    },
    snowBurst(x, y, amount = 24) {
      if (Settings.data.reduced) return;
      add(Array.from({ length: amount }, () => ({
        x, y, vx: rand(-260, 260), vy: rand(-320, 80), g: 500, s: rand(3, 8), a: 0, spin: 0,
        c: '#fff', round: true, life: rand(0.5, 1.1)
      })));
    }
  };
})();

/* ---------- Toasts and modals ---------- */
const UI = (() => {
  const root = $('#modalRoot');
  let lastFocus = null, onDismiss = null, dismissable = true;

  function toast(title, text, icon = '\u2744', cls = '') {
    const t = el('div', 'toast ' + cls);
    const body = el('div');
    body.append(el('strong', '', title), el('div', '', text));
    t.append(el('i', '', icon), body);
    $('#toasts').append(t);
    setTimeout(() => t.classList.add('gone'), 3600);
    setTimeout(() => t.remove(), 4100);
  }
  function close(silent) {
    if (root.hidden) return;
    root.hidden = true; root.textContent = '';
    const cb = onDismiss; onDismiss = null;
    if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
    if (cb && !silent) cb();
  }
  /** Accessible dialog: focus trap, Escape, click-outside, focus restore. */
  function modal({ title, nodes = [], actions = [], cls = '', closable = true, onClose = null }) {
    close(true);
    lastFocus = document.activeElement;
    dismissable = closable; onDismiss = onClose;
    const box = el('div', 'modal ' + cls);
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    const h = el('h2', '', title); h.id = 'modalTitle';
    box.setAttribute('aria-labelledby', 'modalTitle');
    const bar = el('div', 'modal-actions');
    actions.forEach(a => {
      const b = el('button', 'btn ' + (a.cls || 'btn-ghost'), a.label);
      b.addEventListener('click', () => { if (!a.keepOpen) close(true); if (a.run) a.run(); });
      bar.append(b);
    });
    box.append(h, ...nodes, bar);
    root.append(box); root.hidden = false;
    const first = bar.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }
  root.addEventListener('pointerdown', e => { if (e.target === root && dismissable) close(); });
  document.addEventListener('keydown', e => {
    if (root.hidden) return;
    if (e.key === 'Escape' && dismissable) { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') {
      const f = $$('button, input', root);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }, true);
  return { toast, modal, close, isOpen: () => !root.hidden };
})();

/* ==========================================================================
   SHARED CANVAS HELPERS (used by every game and the hub artwork)
   ========================================================================== */
const Draw = {
  circle(c, x, y, r, fill) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = fill; c.fill(); },
  rrect(c, x, y, w, h, r, fill) {
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
  },
  poly(c, pts, fill) {
    c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
    c.closePath(); c.fillStyle = fill; c.fill();
  },
  sky(c, w, h, t) {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#121735'); g.addColorStop(0.45, '#36396b'); g.addColorStop(0.78, '#875b78'); g.addColorStop(1, '#d4835b');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    const glow = c.createRadialGradient(w * 0.14, h * 0.94, 0, w * 0.14, h * 0.94, Math.max(w, h) * 0.72);
    glow.addColorStop(0, 'rgba(240,172,112,.68)');
    glow.addColorStop(0.45, 'rgba(212,131,91,.28)');
    glow.addColorStop(1, 'rgba(54,57,107,0)');
    c.fillStyle = glow; c.fillRect(0, 0, w, h);
    // Twinkling stars in upper twilight dome
    for (let i = 0; i < 65; i++) {
      c.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(t * 0.9 + i * 1.7));
      c.fillStyle = i % 5 === 0 ? '#ffe7b8' : '#e6ecff';
      c.fillRect((i * 137.5) % w, (i * 71.3) % (h * 0.55), i % 9 === 0 ? 2.2 : 1.5, i % 9 === 0 ? 2.2 : 1.5);
    }
    // Delicate lavender-gold twilight ribbons
    c.lineCap = 'round';
    [['#ffcf70', 0.22, 0], ['#9b8fe8', 0.15, 2.2]].forEach(([col, y, off]) => {
      c.strokeStyle = col;
      [42, 20, 8].forEach(lw => {
        c.globalAlpha = 0.055; c.lineWidth = lw; c.beginPath();
        for (let x = -20; x <= w + 20; x += 24) {
          const yy = h * y + Math.sin(x * 0.008 + t * 0.35 + off) * 24 + Math.sin(x * 0.021 - t * 0.2) * 9;
          if (x < 0) c.moveTo(x, yy); else c.lineTo(x, yy);
        }
        c.stroke();
      });
    });
    c.globalAlpha = 1;
  },
  /** Repeating mountain range; `scroll` creates parallax. */
  mountains(c, w, base, height, span, scroll, color, cap) {
    const off = -((scroll % span) + span) % span;
    for (let x = off - span; x < w + span; x += span) {
      const peak = base - height;
      Draw.poly(c, [[x - span * 0.2, base], [x + span * 0.45, peak], [x + span * 1.15, base]], color);
      if (cap) Draw.poly(c, [[x + span * 0.3, peak + height * 0.23], [x + span * 0.45, peak], [x + span * 0.6, peak + height * 0.22], [x + span * 0.5, peak + height * 0.17], [x + span * 0.43, peak + height * 0.27]], cap);
    }
  },
  /** Snowy alpine spruce: cobalt-shadowed tiers with cool snow caps. */
  pine(c, x, y, s, lit) {
    c.fillStyle = '#2d1e2b'; c.fillRect(x - s * 0.07, y - s * 0.2, s * 0.14, s * 0.22);
    const tier = (by, hw, th, fill, drop) => {
      c.beginPath(); c.moveTo(x, by - th);
      c.quadraticCurveTo(x + hw * 0.35, by - th * 0.4, x + hw, by);
      for (let k = 3; k > -3; k--) c.quadraticCurveTo(x + hw * (k - 0.5) / 3, by + drop, x + hw * (k - 1) / 3, by);
      c.quadraticCurveTo(x - hw * 0.35, by - th * 0.4, x, by - th);
      c.fillStyle = fill; c.fill();
    };
    for (let i = 0; i < 4; i++) {
      const by = y - s * (0.16 + i * 0.19), hw = s * (0.44 - i * 0.08), th = s * 0.36;
      tier(by + s * 0.025, hw, th, '#cad5ee', s * 0.05);            // cool cobalt snow below
      tier(by - s * 0.012, hw * 0.95, th, ['#162040', '#1c274d', '#243363', '#2e4078'][i], s * 0.04);
      if (lit) Draw.circle(c, x + (i % 2 ? -1 : 1) * hw * 0.42, by - s * 0.05, s * 0.032, ['#ffd97a', '#ff9438', '#ffe7b8', '#e85a6f'][i]);
    }
    Draw.circle(c, x, y - s * 1.07, s * 0.045, '#dce6fa');
  },
  gift(c, x, y, s, body = '#d13b57', ribbon = '#f6c667') {
    Draw.rrect(c, x - s / 2, y - s * 0.3, s, s * 0.8, s * 0.08, body);
    Draw.rrect(c, x - s * 0.56, y - s * 0.46, s * 1.12, s * 0.22, s * 0.05, body);
    c.fillStyle = ribbon;
    c.fillRect(x - s * 0.08, y - s * 0.46, s * 0.16, s * 0.96);
    c.fillRect(x - s * 0.56, y - s * 0.38, s * 1.12, s * 0.07);
    c.strokeStyle = ribbon; c.lineWidth = Math.max(1.5, s * 0.08);
    c.beginPath(); c.ellipse(x - s * 0.17, y - s * 0.56, s * 0.16, s * 0.09, 0.5, 0, TAU); c.stroke();
    c.beginPath(); c.ellipse(x + s * 0.17, y - s * 0.56, s * 0.16, s * 0.09, -0.5, 0, TAU); c.stroke();
  },
  star(c, x, y, r, fill, points = 5, rot = -Math.PI / 2) {
    const pts = [];
    for (let i = 0; i < points * 2; i++) {
      const a = rot + i * Math.PI / points, rr = i % 2 ? r * 0.45 : r;
      pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
    }
    Draw.poly(c, pts, fill);
  },
  snowman(c, x, y, r) {
    Draw.circle(c, x, y + r * 0.34, r * 0.66, '#f4f8ff');
    Draw.circle(c, x, y - r * 0.38, r * 0.46, '#fff');
    Draw.rrect(c, x - r * 0.44, y - r * 1.0, r * 0.88, r * 0.14, r * 0.05, '#1b3a32');
    Draw.rrect(c, x - r * 0.28, y - r * 1.34, r * 0.56, r * 0.38, r * 0.05, '#1b3a32');
    Draw.circle(c, x - r * 0.15, y - r * 0.48, r * 0.055, '#1b3a32');
    Draw.circle(c, x + r * 0.15, y - r * 0.48, r * 0.055, '#1b3a32');
    Draw.poly(c, [[x, y - r * 0.4], [x + r * 0.36, y - r * 0.31], [x, y - r * 0.27]], '#f08a2c');
    Draw.rrect(c, x - r * 0.42, y - r * 0.08, r * 0.84, r * 0.17, r * 0.08, '#d13b57');
    Draw.circle(c, x, y + r * 0.3, r * 0.06, '#1b3a32');
    Draw.circle(c, x, y + r * 0.54, r * 0.06, '#1b3a32');
  }
};

/* ---------- Santa's rig and layered 3D scenery (all drawn in code) ---------- */
Object.assign(Draw, {
  line(c, pts, color, width) {
    c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke();
  },
  oval(c, x, y, rx, ry, rot, fill) { c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU); c.fillStyle = fill; c.fill(); },
  shade(c, x0, y0, x1, y1, stops) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((col, i) => g.addColorStop(i / (stops.length - 1), col));
    return g;
  },

  /** Ornate red sleigh with Santa, facing right. Runners touch y = 31; reins start at (27, -12). */
  sleigh(c, t = 0) {
    const gold = Draw.shade(c, 0, -30, 0, 32, ['#ffe9a8', '#e0a93e', '#8a5a14']);
    const runner = dy => {
      c.strokeStyle = gold; c.lineWidth = 3.5; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-46, 31 + dy); c.lineTo(38, 31 + dy);
      c.bezierCurveTo(62, 31 + dy, 66, 8 + dy, 53, 9 + dy); c.bezierCurveTo(46, 10 + dy, 49, 19 + dy, 55, 16 + dy); c.stroke();
      [-30, 0, 28].forEach(x => Draw.line(c, [[x, 19 + dy], [x - 4, 26 + dy], [x, 31 + dy]], gold, 2.6));
    };
    c.save(); c.globalAlpha *= 0.55; c.translate(5, -4); runner(0); c.restore();   // far runner gives depth

    // Sacks and striped caps stacked in the back
    Draw.oval(c, -30, -18, 16, 17, -0.2, '#7c1d2e');
    Draw.oval(c, -44, -15, 10, 13, 0.3, '#98243a');
    Draw.poly(c, [[-42, -24], [-33, -48], [-24, -24]], '#c92b48');
    Draw.line(c, [[-39, -31], [-27, -31]], '#fff', 3); Draw.line(c, [[-36, -39], [-30, -39]], '#fff', 3);
    Draw.circle(c, -33, -49, 3.4, '#fff');

    // Santa: coat, fur trim, head, beard that sways, hat with swinging tip
    const sway = Math.sin(t * 6) * 1.4;
    Draw.oval(c, -7, -14, 14, 19, 0.08, Draw.shade(c, -20, -30, 8, 4, ['#e8364f', '#8f1428']));
    Draw.line(c, [[-2, -30], [3, -2]], '#f7f7f7', 4);
    Draw.circle(c, -3, -35, 8.5, '#efbf9d');
    c.beginPath(); c.moveTo(-9, -33); c.quadraticCurveTo(-6, -12, 6 + sway, -13); c.quadraticCurveTo(14 + sway, -22, 6, -33); c.quadraticCurveTo(0, -28, -9, -33);
    c.fillStyle = '#f4f1ea'; c.fill();
    Draw.circle(c, 5, -35, 2.6, '#e39a7e'); Draw.circle(c, 1.5, -38, 1.1, '#2a1a14');
    Draw.line(c, [[0, -32], [8, -31]], '#fff', 3);
    c.beginPath(); c.moveTo(-12, -40); c.quadraticCurveTo(-8, -58, 6, -44); c.lineTo(5, -40); c.closePath(); c.fillStyle = '#d12640'; c.fill();
    Draw.line(c, [[-10, -44], [-18 - sway, -37]], '#d12640', 6);
    Draw.circle(c, -19 - sway, -35, 3.6, '#fff');
    Draw.line(c, [[-12, -41], [7, -41]], '#fff', 5);
    Draw.line(c, [[-6, -22], [8, -11], [23, -13]], '#c92340', 7.5);
    Draw.line(c, [[20, -13], [23, -13]], '#fff', 9);
    Draw.circle(c, 27, -12, 4.2, '#eef2fa');

    // Lacquered body with gold rim, inner panel line and snowflakes
    c.beginPath();
    c.moveTo(-54, -22); c.bezierCurveTo(-42, -32, -30, -16, -18, -8); c.lineTo(8, -5);
    c.bezierCurveTo(22, -4, 24, -22, 38, -20); c.bezierCurveTo(52, -18, 50, 10, 36, 17);
    c.bezierCurveTo(26, 22, -22, 23, -36, 19); c.bezierCurveTo(-52, 13, -56, -4, -54, -22); c.closePath();
    c.fillStyle = Draw.shade(c, 0, -24, 0, 22, ['#e0354e', '#a8162f', '#5e0a1c']); c.fill();
    c.strokeStyle = gold; c.lineWidth = 3; c.stroke();
    c.lineWidth = 1.1; c.beginPath(); c.moveTo(-45, -10); c.bezierCurveTo(-46, 8, -34, 13, -18, 13); c.lineTo(22, 13); c.bezierCurveTo(38, 12, 41, 2, 41, -7); c.stroke();
    [[-30, 3], [28, 2]].forEach(([x, y]) => {
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 4; Draw.line(c, [[x - Math.cos(a) * 5, y - Math.sin(a) * 5], [x + Math.cos(a) * 5, y + Math.sin(a) * 5]], gold, 1.1); }
    });
    c.strokeStyle = gold; c.lineWidth = 2; c.beginPath(); c.arc(-48, -22, 5, 0, Math.PI * 1.6); c.stroke();
    c.beginPath(); c.arc(41, -20, 4.5, Math.PI, Math.PI * 2.6); c.stroke();
    Draw.line(c, [[-20, -1], [12, 3]], 'rgba(255,255,255,.22)', 3);
    runner(0);
  },

  /** Reindeer facing right, hooves at y = 0. `gait` is the stride angle; `fly` 0..1 stretches the legs. */
  reindeer(c, gait, t = 0, fly = 0, far = false) {
    const coat = far ? ['#a9743f', '#6e4524'] : ['#c99257', '#86562c'];
    const leg = (hx, hy, phase, front, color) => {
      const run = Math.sin(gait + phase), lift = Math.max(0, Math.cos(gait + phase));
      const swing = lerp(run * 9, front ? 13 : -13, fly), up = lerp(lift * 8, 7, fly);
      const knee = [hx + swing * 0.45 + (front ? 4 : -4), hy + 12 - up * 0.4];
      const hoof = [hx + swing, -up];
      Draw.line(c, [[hx, hy], knee], color, 5);
      Draw.line(c, [knee, hoof], color, 3.2);
      Draw.line(c, [hoof, [hoof[0] + 2.5, hoof[1]]], '#2b1a10', 4);
    };
    const bob = Math.sin(gait * 2) * 1.6 * (1 - fly);
    c.save(); c.translate(0, bob);
    leg(-14, -28 , Math.PI * 1.25, false, coat[1]); leg(13, -27, Math.PI * 0.25, true, coat[1]);
    const body = Draw.shade(c, 0, -44, 0, -20, [coat[0], coat[0], coat[1]]);
    Draw.oval(c, -20, -35, 5, 3, -0.6, '#f3e7d2');
    Draw.oval(c, 0, -32, 23, 11.5, -0.04, body);
    Draw.oval(c, -1, -25.5, 17, 4.5, 0, '#eee0c8');
    Draw.poly(c, [[9, -38], [22, -55], [31, -51], [23, -28]], body);
    Draw.line(c, [[24, -50], [22, -34]], '#f1e6d0', 6);
    leg(-12, -27, Math.PI, false, coat[0]); leg(15, -28, 0, true, coat[0]);
    // Head
    const nod = Math.sin(gait + 1) * 0.07;
    c.save(); c.translate(27, -53); c.rotate(nod);
    // Glowing antlers: soft wide strokes under a bright core
    const antler = (dx, a) => {
      const paths = [[[0, -4], [-4, -16], [-13, -21], [-18, -29]], [[-4, -16], [-1, -27]], [[-13, -21], [-12, -31]], [[-1, -6], [7, -12], [10, -19]], [[-10, -19], [-20, -20]]];
      c.save(); c.translate(dx, 0); c.globalAlpha *= a;
      const pulse = 0.85 + Math.sin(t * 3 + dx) * 0.15;
      [[9, 'rgba(255,214,140,.13)'], [5, 'rgba(255,226,165,.3)'], [2.2, '#fff4d6']].forEach(([w, col], i) => paths.forEach(p => Draw.line(c, p, col, i ? w : w * pulse)));
      c.restore();
    };
    antler(6, 0.6);
    Draw.oval(c, -3, -4, 2.6, 7, -0.8, coat[1]);
    Draw.oval(c, 3, 0, 9, 6.5, 0.25, coat[0]);
    Draw.oval(c, 11, 3, 7, 4.2, 0.3, coat[0]);
    Draw.oval(c, 10, 5, 6, 2.2, 0.3, '#eee0c8');
    Draw.circle(c, 17, 4, 2.3, '#2b1a10');
    Draw.circle(c, 5, -2, 1.5, '#120a06'); Draw.circle(c, 5.5, -2.5, 0.5, '#fff');
    antler(0, 1);
    c.restore();
    // Harness with bells
    Draw.line(c, [[13, -44], [27, -31]], '#c4213d', 4.5);
    [0.25, 0.55, 0.85].forEach(k => Draw.circle(c, 13 + 14 * k, -44 + 13 * k, 1.3, '#ffd97a'));
    c.restore();
  },

  /** Level team used for snow globe and transitions. Leader is drawn first. */
  team(c, t, count, gait, fly) {
    for (let i = count - 1; i >= 0; i--) {
      const x = 84 + i * 46, y = 31 - i * 3 + Math.sin(t * 5 + i) * 1.5 * fly;
      Draw.line(c, [[27, -12], [x * 0.55, -3], [x + 16, y - 36]], '#c4213d', 1.6);
      c.save(); c.translate(x, y); Draw.reindeer(c, gait + i * 1.3, t, fly, i % 2 === 1); c.restore();
    }
  },

  /** Sky with twilight ribbons and a shaded moon. */
  night(c, w, h, t) {
    Draw.sky(c, w, h, t);
    c.save(); c.globalCompositeOperation = 'lighter';
    for (let x = 0; x < w; x += 14) {
      const k = Math.sin(x * 0.011 + t * 0.5) + Math.sin(x * 0.027 - t * 0.33);
      const y = h * 0.12 + Math.sin(x * 0.006 + t * 0.25) * h * 0.06;
      c.fillStyle = `rgba(${k > 0 ? '255,207,112' : '148,140,235'},${0.015 + Math.abs(k) * 0.014})`;
      c.fillRect(x, y, 9, h * (0.14 + 0.07 * k));
    }
    c.restore();
    const mx = w * 0.82, my = h * 0.17, r = clamp(h * 0.06, 16, 34);
    const halo = c.createRadialGradient(mx, my, r, mx, my, r * 4);
    halo.addColorStop(0, 'rgba(255,230,175,.32)'); halo.addColorStop(1, 'rgba(255,230,175,0)');
    c.fillStyle = halo; c.fillRect(mx - r * 4, my - r * 4, r * 8, r * 8);
    const ball = c.createRadialGradient(mx - r * 0.35, my - r * 0.35, r * 0.1, mx, my, r);
    ball.addColorStop(0, '#fffdf0'); ball.addColorStop(1, '#e6d3a5');
    Draw.circle(c, mx, my, r, ball);
    [[0.3, -0.1, 0.2], [-0.2, 0.35, 0.14], [0.15, 0.45, 0.09]].forEach(([dx, dy, rr]) => Draw.circle(c, mx + dx * r, my + dy * r, rr * r, 'rgba(160,145,100,.25)'));
  },

  /** Mountain range with a lit face and a shadow face on every peak. */
  ridge(c, w, base, height, span, scroll, lit, dark, capLit, capDark) {
    const first = Math.floor(scroll / span) - 1;
    for (let i = first; i * span - scroll < w + span; i++) {
      const x = i * span - scroll + span * 0.5;
      const seed = Math.abs(Math.sin(i * 12.9898)), ph = height * (0.65 + seed * 0.5), top = base - ph;
      const l = [x - span * 0.85, base + 4], r = [x + span * 0.85, base + 4], peak = [x, top], foot = [x + span * (seed - 0.4) * 0.4, base + 4];
      Draw.poly(c, [l, peak, foot], lit); Draw.poly(c, [peak, r, foot], dark);
      const k = 0.3, at = p => [peak[0] + (p[0] - peak[0]) * k, peak[1] + (p[1] - peak[1]) * k];
      const a = at(l), m = at(foot), b = at(r);
      Draw.poly(c, [peak, a, [(a[0] + m[0]) / 2, a[1] - ph * 0.05], [m[0], m[1] + ph * 0.03]], capLit);
      Draw.poly(c, [peak, [m[0], m[1] + ph * 0.03], [(b[0] + m[0]) / 2, b[1] - ph * 0.06], b], capDark);
    }
  },

  /** Cabin drawn with a front and a side face so it reads as a solid box. */
  cabin(c, x, y, s, t) {
    const d = s * 0.45, lift = s * 0.22;
    Draw.oval(c, x + s * 0.6, y + 2, s, s * 0.14, 0, 'rgba(18,23,53,.35)');
    Draw.poly(c, [[x, y], [x + s, y], [x + s, y - s * 0.6], [x + s / 2, y - s], [x, y - s * 0.6]], '#4a3242');
    Draw.poly(c, [[x + s, y], [x + s + d, y - lift], [x + s + d, y - s * 0.6 - lift], [x + s, y - s * 0.6]], '#2b1e30');
    Draw.poly(c, [[x + s / 2, y - s - 3], [x + s / 2 + d, y - s - lift - 3], [x + s + d + 6, y - s * 0.58 - lift], [x + s + 6, y - s * 0.56]], '#a6b7de');
    Draw.line(c, [[x - 5, y - s * 0.57], [x + s / 2, y - s - 3], [x + s + 6, y - s * 0.56]], '#dde6fa', s * 0.11);
    c.globalAlpha = 0.8 + Math.sin(t * 2 + x) * 0.2;
    c.fillStyle = '#ffcf70'; c.fillRect(x + s * 0.14, y - s * 0.45, s * 0.22, s * 0.22); c.fillRect(x + s * 0.64, y - s * 0.45, s * 0.22, s * 0.22);
    c.globalAlpha = 1;
    c.fillStyle = '#251722'; c.fillRect(x + s * 0.41, y - s * 0.36, s * 0.18, s * 0.36);
  },

  /** Three depth layers of snow: near flakes are larger, faster and move more with the camera. */
  snowfall(c, w, h, t, cam = 0) {
    if (Settings.data.reduced) return;
    [[46, 1.1, 14, 0.1, 0.45], [30, 2, 26, 0.3, 0.65], [14, 3.4, 46, 0.7, 0.8]].forEach(([n, r, speed, depth, alpha], layer) => {
      for (let i = 0; i < n; i++) {
        const x = (((i * 197.3 + layer * 71 + Math.sin(t * 0.8 + i) * 18 - cam * depth) % w) + w) % w;
        const y = (i * 89.7 + layer * 43 + t * (speed + i % 9)) % h;
        Draw.circle(c, x, y, r, `rgba(255,255,255,${alpha})`);
      }
    });
  },

  /** Full backdrop: sky, two shaded alpine ranges, haze, village and pine row. */
  world(c, w, h, t, cam = 0, ground = 0.86) {
    Draw.night(c, w, h, t);
    Draw.ridge(c, w, h * (ground - 0.14), h * 0.3, 300, cam * 0.06, '#4d5082', '#202b54', '#f2b379', '#6e7fa8');
    c.fillStyle = 'rgba(70,74,120,.2)'; c.fillRect(0, h * (ground - 0.22), w, h * 0.1);
    Draw.ridge(c, w, h * (ground - 0.02), h * 0.24, 230, cam * 0.15, '#3b4d82', '#1b264d', '#cad5ee', '#586fa6');
    const hill = x => h * (ground - 0.04) + Math.sin((x + cam * 0.3) * 0.011) * 16;
    c.beginPath(); c.moveTo(0, h);
    for (let x = 0; x <= w + 16; x += 16) c.lineTo(x, hill(x));
    c.lineTo(w, h); c.closePath();
    c.fillStyle = Draw.shade(c, 0, h * (ground - 0.08), 0, h, ['#7a8db8', '#22305c']); c.fill();
    const scroll = cam * 0.3, span = 170;
    for (let i = Math.floor(scroll / span) - 1; i * span - scroll < w + span; i++) {
      const x = i * span - scroll, k = Math.abs(i);
      if (k % 3 === 0) Draw.cabin(c, x, hill(x) + 14, 34 + k % 2 * 8, t);
      else { Draw.pine(c, x + k * 37 % 40, hill(x) + 16, 44 + k * 17 % 30, false); Draw.pine(c, x + 70, hill(x + 70) + 10, 30 + k * 11 % 18, false); }
    }
  }
});

/** Particles and floating score text that live inside a game. */
class Particles {
  constructor() { this.list = []; this.texts = []; }
  burst(x, y, color, n = 14, speed = 180, g = 420) {
    const count = Settings.data.reduced ? Math.ceil(n / 4) : n;
    for (let i = 0; i < count && this.list.length < 350; i++) {
      const a = rand(0, TAU), s = rand(speed * 0.25, speed);
      this.list.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.3, g, life: rand(0.35, 0.9), r: rand(2, 5), c: color });
    }
  }
  text(x, y, str, color = '#fff', size = 20) { this.texts.push({ x, y, str, color, size, life: 1 }); }
  update(dt) {
    for (const p of this.list) { p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    for (const t of this.texts) { t.life -= dt; t.y -= 48 * dt; }
    this.list = this.list.filter(p => p.life > 0);
    this.texts = this.texts.filter(t => t.life > 0);
  }
  draw(c) {
    for (const p of this.list) { c.globalAlpha = clamp(p.life * 2, 0, 1); Draw.circle(c, p.x, p.y, p.r, p.c); }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const t of this.texts) {
      c.globalAlpha = clamp(t.life * 2, 0, 1);
      c.font = `800 ${t.size}px system-ui, sans-serif`;
      c.lineWidth = 4; c.strokeStyle = 'rgba(10,20,18,.8)'; c.strokeText(t.str, t.x, t.y);
      c.fillStyle = t.color; c.fillText(t.str, t.x, t.y);
    }
    c.globalAlpha = 1;
  }
}

/* ==========================================================================
   INPUT: keyboard, touch and remote controller are merged here
   ========================================================================== */
const Input = (() => {
  const blank = () => ({ left: false, right: false, turbo: false });
  const src = { keys: blank(), touch: blank(), remote: blank() };
  let remoteAt = 0;
  return {
    set(source, key, down) { src[source][key] = down; },
    remote(state) {
      src.remote = { left: !!state.left, right: !!state.right, turbo: !!state.turbo };
      remoteAt = performance.now();
    },
    /** Watchdog: if the controller goes quiet, release its pedals. */
    watchdog() {
      if (performance.now() - remoteAt > 700) src.remote = blank();
    },
    release(source) {
      (source ? [source] : ['keys', 'touch', 'remote']).forEach(s => { src[s] = blank(); });
      if (!source || source === 'touch') $$('.pad.down').forEach(p => p.classList.remove('down'));
    },
    get state() {
      const k = src.keys, t = src.touch, r = src.remote;
      return { left: k.left || t.left || r.left, right: k.right || t.right || r.right, turbo: k.turbo || t.turbo || r.turbo };
    }
  };
})();

/* ==========================================================================
   6. NORTH POLE CLIMBER: SLEIGH ENGINE (120 Hz Physics + Procedural Art)
   Units: world units and seconds. 25 units = 1 metre. +y points down.
   ========================================================================== */
const FINISH_M = 800;
const UNITS_PER_METRE = 25;
const FINISH_X = FINISH_M * UNITS_PER_METRE;
const CLIMBER_GHOST_KEY = 'npa.climber.ghost.v1';
let climberSessionGhost = null;
let climberCachedLayers = null;
let climberCachedLayerDpr = 0;
const climberLamps = new Map();
const climberPaths = new Map();

function createClimber(api) {
  const DT = 1 / 120;
  const INTRO_DURATION = 0.65;
  const GIFT_POINTS = 25;
  const TURBO_DRAIN = 30;
  const MAGNET_DURATION = 4.5;
  const STABILIZE_COOLDOWN = 7;
  const FIRST_GIFT_X = 470;
  const GIFT_SPACING = 740;
  const MAGNET_DISTANCE_CHARGE = 150 * UNITS_PER_METRE;
  const GRAVITY = 1050;
  const HALF_RUNNER = 43;
  const REST = 32;
  const SPRING = 240;
  const DAMPING = 21;
  const RIDE = REST - GRAVITY / (2 * SPRING);
  const SAMPLE = 22;
  const TILE = 1536;
  const depths = [0.08, 0.21, 0.43];

  const mix = lerp;
  const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
  const mod = (a, b) => ((a % b) + b) % b;
  const ease = n => { const t = clamp(n, 0, 1); return t * t * (3 - 2 * t); };
  const pedal = value => clamp(Number(value) || 0, 0, 1);
  const reduced = () => !!Settings.data.reduced;

  function noise(i) {
    const h = Math.sin(i * 129.71 + 77.3) * 43758.5453;
    return h - Math.floor(h);
  }

  function rawHillHeight(x) {
    if (x <= 350) return 0;
    const u = x - 350;
    const t = Math.min(1, u / 630);
    const fade = t * t * (3 - 2 * t);
    const hills = 106 * Math.sin(u / 271) + 46 * Math.sin(u / 127)
      + 24 * Math.sin(u / 78) + 8 * Math.sin(u / 43);
    const lip = mod(u + 150, 2400) - 1200;
    const jump = -87 * Math.exp(-((lip / 116) ** 2))
      + 52 * Math.exp(-(((lip - 300) / 206) ** 2));
    return fade * (hills + jump);
  }

  const FINISH_PLATEAU_Y = rawHillHeight(FINISH_X - 280);

  function height(x) {
    const y = rawHillHeight(x);
    if (x <= FINISH_X - 280) return y;
    const t = Math.min(1, (x - (FINISH_X - 280)) / 260);
    const smooth = t * t * (3 - 2 * t);
    return mix(y, FINISH_PLATEAU_Y, smooth);
  }

  function slope(x) {
    return (height(x + 1) - height(x - 1)) / 2;
  }

  function surface(x) {
    const span = HALF_RUNNER / Math.hypot(1, slope(x));
    const rear = height(x - span);
    const front = height(x + span);
    return { y: (rear + front) / 2, angle: Math.atan2(front - rear, 2 * span) };
  }

  // Seeded glacial shelves. The same mask controls grip, particles, and art.
  function iceAt(x) {
    if (x < 900 || x > FINISH_X - 320) return 0;
    const cell = Math.floor(x / 1550);
    const start = (cell ? 330 : 925) + noise(cell + 45) * 125;
    const len = (cell >= 8 && cell < 16 ? 710 : 390) + 190 * noise(cell + 93);
    const u = x - 1550 * cell - start;
    return ease(Math.min(u, Math.min(len, 1510 - start) - u, FINISH_X - 320 - x) / 42);
  }

  let ctx = null;
  let width = 960, heightView = 540, scale = 1;
  let sled, phase, outcome, reason, fuel, turboCharge, points, giftsCount, flips, streak, onIce;
  let magnetCharge, magnetTimer, stabilizeCooldown, stabilizeAssistTimer;
  let clock, accumulator, cameraY, stride, boost, nextGroup, intro;
  let winCelebrationTimer, nextFireworkIn, zoom, impact;
  let pickups, particles, labels, rings;
  let ticks, frames, record = null;
  let lastMilestone = 0, nextBellAt = 0;
  let badgeRects = { magnet: null, stabilize: null };

  function capturePose() {
    frames.push([Math.round(sled.x * 4), Math.round(sled.y * 4), Math.round(sled.angle * 1000)]);
  }

  function loadRecord() {
    const cached = climberSessionGhost;
    try {
      const r = JSON.parse(localStorage.getItem(CLIMBER_GHOST_KEY));
      if (!r || !Number.isSafeInteger(r.ticks) || r.ticks < FINISH_X / (940 * DT)
          || r.ticks > 900 / DT || !Array.isArray(r.frames)
          || r.frames.length !== Math.ceil(r.ticks / SAMPLE) + 1
          || !r.frames.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isSafeInteger))
          || r.frames[0][0] !== 0 || r.frames[r.frames.length - 1][0] !== 4 * FINISH_X) return cached;
      if (!cached || r.ticks < cached.ticks) {
        climberSessionGhost = r;
        return r;
      }
    } catch { /* File origins can deny storage. Keep the in-session PB. */ }
    return cached;
  }

  function score() {
    return points + Math.floor(sled.x / UNITS_PER_METRE);
  }

  function onGameEvent(type, details = {}) {
    if (type === 'gift') {
      if (details.points > 0) { Sfx.play('gift'); vibrate(15); }
      else { Sfx.play('gold'); api.shake(5); }
    } else if (type === 'refill') {
      Sfx.play('fuel'); vibrate(20); api.announce('Magic fuel refilled');
    } else if (type === 'turbo') {
      if (details.active) Sfx.play('turbo');
    } else if (type === 'magnet') {
      Sfx.play('unlock'); vibrate(25); api.announce('Elf Magnet active!');
    } else if (type === 'stabilize') {
      Sfx.play('gold'); vibrate(20); api.announce('Gyro stabilized!');
    } else if (type === 'flip') {
      Sfx.play('gold'); vibrate(40);
      api.announce(`${details.trick}${details.count > 1 ? ' x' + details.count : ''}!`);
    } else if (type === 'land') {
      if (sled.bounce > 0.35) { api.shake(Math.round(4 + sled.bounce * 8)); Sfx.play('bump'); }
      else if (details.seconds > 0.4) Sfx.play('bump');
    } else if (type === 'over') {
      if (outcome === 'win') { Sfx.play('victory'); api.announce('North Pole Finish Line!'); }
      else if (outcome === 'crash') { api.shake(16); Sfx.play('crash'); vibrate([80, 40, 120]); api.announce('Sleigh crashed!'); }
      else api.announce('Out of magic fuel!');
    }
  }

  function populate() {
    const limit = Math.min(FINISH_X - 180, sled.x + Math.max(width || 0, 1800) + 400);
    while (FIRST_GIFT_X + nextGroup * GIFT_SPACING < limit) {
      const x = FIRST_GIFT_X + nextGroup * GIFT_SPACING;
      if (nextGroup % 5 === 4) {
        pickups.push({ x, y: height(x) - 66, magic: true });
      } else {
        for (let i = 0; i < 4; i++) {
          const px = x + i * 60;
          const arch = 27 * Math.sin(i * Math.PI / 3);
          const high = nextGroup === 1;
          const lift = high ? 175 : 57;
          pickups.push({ x: px, y: height(px) - lift - arch, high, magic: false });
        }
      }
      nextGroup++;
    }
  }

  function reset() {
    sled = {
      x: 0, y: -235, vx: 0, vy: 0, angle: -0.14, spin: 0,
      grounded: false, flight: 0, launchAngle: 0, gasHeld: false,
      rear: RIDE, front: RIDE, bounce: 0
    };
    phase = 'running';
    outcome = '';
    reason = '';
    fuel = 100;
    turboCharge = 100;
    flips = points = giftsCount = nextGroup = streak = 0;
    onIce = false;
    magnetCharge = 0;
    magnetTimer = 0;
    stabilizeCooldown = 0;
    stabilizeAssistTimer = 0;
    clock = accumulator = stride = 0;
    cameraY = -RIDE;
    zoom = 1;
    impact = 0;
    ticks = 0;
    frames = [];
    record = loadRecord();
    boost = false;
    winCelebrationTimer = 0;
    nextFireworkIn = 0;
    lastMilestone = 0;
    nextBellAt = 0;
    intro = { active: true, t: 0, portalY: -255, lidOpen: 0, popped: false, portalAlpha: 1 };
    pickups = [];
    particles = [];
    labels = [];
    rings = [];
    populate();
  }

  const FIREWORK_COLORS = ['#ff4f6d', '#ffd966', '#6fffd2', '#7be7ff', '#ff8ef5'];

  function spawnFirework(x, y) {
    const palette = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
    const count = reduced() ? 10 : 24;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * TAU + (Math.random() - 0.5) * 0.2;
      const spd = 95 + Math.random() * 190;
      const life = 0.7 + Math.random() * 0.45;
      particles.push({
        x, y, life, total: life, kind: 'firework',
        color: i % 3 === 0 ? '#fff6c2' : palette,
        radius: 2.2 + Math.random() * 2.4,
        vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 40
      });
    }
  }

  function spawnRing(x, y, color, maxR = 72) {
    if (reduced()) return;
    rings.push({ x, y, color, maxR, life: 0.36, total: 0.36 });
  }

  function spark(x, y, kind) {
    if (reduced() && Math.random() > 0.25) return;
    const snow = kind === 'snow' || kind === 'shard';
    const burst = kind === 'gold';
    const life = 0.3 + Math.random() * (snow ? 0.2 : 0.46);
    particles.push({
      x, y, life, total: life, kind, radius: 1 + Math.random() * (snow ? 3 : 6),
      vx: burst ? Math.random() * 240 - 120 : -50 - Math.random() * 180,
      vy: burst || snow ? -40 - Math.random() * 140 : Math.random() * 120 - 60
    });
  }

  function spray(x, y, strength) {
    const frozen = iceAt(x) > 0.5;
    const count = reduced() ? 3 : Math.round(4 + 13 * strength);
    for (let i = 0; i < count; i++) {
      const life = 0.24 + Math.random() * 0.3;
      particles.push({
        x, y, life, total: life, kind: frozen ? 'shard' : 'clump',
        vx: sled.vx * 0.26 + (Math.random() - 0.55) * 330,
        vy: -(85 + Math.random() * 205) * (0.55 + strength * 0.55),
        radius: 1.8 + 4 * Math.random() * strength
      });
    }
  }

  function popup(text, x, y, color, group) {
    const previous = group == null ? null : labels.find(l => l.group === group);
    if (previous) {
      previous.value += GIFT_POINTS;
      previous.text = '+' + previous.value;
      previous.life = 1;
    } else {
      labels.push({ text, x, y, color, group, value: GIFT_POINTS, life: 1 });
    }
  }

  function finish(why) {
    if (phase === 'over') return;
    if (why === 'win') {
      sled.x = FINISH_X;
      if (!record || ticks < record.ticks) {
        capturePose();
        record = { ticks, frames };
        climberSessionGhost = record;
        try { localStorage.setItem(CLIMBER_GHOST_KEY, JSON.stringify(record)); } catch { /* file:// or private mode */ }
      }
    }
    const distM = why === 'win' ? FINISH_M : Math.floor(sled.x / UNITS_PER_METRE);
    phase = 'over';
    outcome = why;
    reason = why === 'win'
      ? 'North Pole Finish Line'
      : why === 'empty'
        ? 'Out of Magic Fuel'
        : 'Sleigh Crashed!';
    boost = false;
    Sfx.engine(null);
    if (why === 'win') {
      winCelebrationTimer = 4.2;
      nextFireworkIn = 0.25;
      const base = height(FINISH_X);
      spawnFirework(FINISH_X - 70, base - 210);
      spawnFirework(FINISH_X + 60, base - 250);
      spawnFirework(FINISH_X + 140, base - 190);
    }
    onGameEvent('over');
    api.finish({
      title: reason,
      win: outcome === 'win',
      score: score(),
      gifts: giftsCount,
      flips,
      distance: distM,
      stats: [
        ['Distance', `${distM} / ${FINISH_M} m`],
        ['Gifts', String(giftsCount)],
        ['Flips', String(flips)],
        ['Time', `${(ticks * DT).toFixed(1)} s`]
      ]
    });
  }

  function collect() {
    populate();
    for (let i = pickups.length - 1; i >= 0; i--) {
      const item = pickups[i];
      if (magnetTimer > 0) {
        const tx = sled.x + 12;
        const ty = sled.y - 22;
        const d = Math.hypot(tx - item.x, ty - item.y);
        if (d < 420 && d > 1) {
          item.magnetized = true;
          const pullSpeed = Math.max(560, Math.abs(sled.vx) + 420);
          item.x += ((tx - item.x) / d) * pullSpeed * DT;
          item.y += ((ty - item.y) / d) * pullSpeed * DT;
        }
      }
      const dx = item.x - sled.x;
      if (dx > 87) continue;
      if (dx < (item.magnetized ? -320 : -87)) {
        pickups.splice(i, 1);
        continue;
      }
      if (Math.abs(item.y - (sled.y - 22)) > (item.magic ? 124 : 77)) continue;
      pickups.splice(i, 1);
      if (item.magic) {
        const gain = Math.min(100 - fuel, 42);
        fuel += gain;
        turboCharge = Math.min(100, turboCharge + 35);
        popup('+' + Math.round(gain) + ' MAGIC FUEL', sled.x, sled.y - 102, '#92ffec');
        onGameEvent('refill', { amount: gain });
      } else {
        streak += 1;
        giftsCount += 1;
        points += GIFT_POINTS;
        turboCharge = Math.min(100, turboCharge + 15);
        if (magnetTimer <= 0) magnetCharge = Math.min(1, magnetCharge + 1 / 3);
        popup('+' + GIFT_POINTS, sled.x, sled.y - 100, '#fff1a5', Math.floor((item.x - FIRST_GIFT_X) / GIFT_SPACING));
        onGameEvent('gift', { points: GIFT_POINTS, streak });
      }
      for (let j = 0; j < 9; j++) spark(item.x, item.y, 'gold');
      spawnRing(item.x, item.y, item.magic ? '#42f0c2' : '#f5c451', item.magic ? 64 : 42);
    }
  }

  function triggerMagnet() {
    if (phase !== 'running' || (intro && intro.active)) return false;
    if (magnetTimer > 0 || magnetCharge < 0.999) return false;
    magnetCharge = 0;
    magnetTimer = MAGNET_DURATION;
    popup('ELF MAGNET!', sled.x + 15, sled.y - 122, '#ffe678');
    spawnRing(sled.x, sled.y - 12, '#f5c451', 150);
    for (let j = 0; j < 18; j++) spark(sled.x, sled.y - 15, 'gold');
    onGameEvent('magnet', { duration: MAGNET_DURATION });
    return true;
  }

  function triggerStabilize() {
    if (phase !== 'running' || (intro && intro.active)) return false;
    if (sled.grounded || stabilizeCooldown > 0.05) return false;
    const roadAngle = clamp(surface(sled.x).angle, -0.32, 0.32);
    const err = wrap(sled.angle - roadAngle);
    sled.angle -= err * 0.78;
    sled.spin *= 0.14;
    sled.vy = Math.min(sled.vy, 110);
    stabilizeCooldown = STABILIZE_COOLDOWN;
    stabilizeAssistTimer = 0.36;
    popup('GYRO LEVEL!', sled.x + 15, sled.y - 122, '#7bf7ff');
    spawnRing(sled.x, sled.y - 10, '#42f0c2', 120);
    for (let j = 0; j < 18; j++) spark(sled.x, sled.y - 10, j % 2 ? 'star' : 'shard');
    onGameEvent('stabilize', { angleError: err });
    return true;
  }

  function land(road) {
    const s = sled;
    const error = wrap(s.angle - road.angle);
    if (Math.abs(error) > 1.66) {
      finish('crash');
      return;
    }
    const turn = s.angle - s.launchAngle;
    const count = Math.floor(Math.abs(turn) / TAU);
    if (count && s.flight > 0.35) {
      const trick = turn > 0 ? 'Frontflip' : 'Backflip';
      const reward = 250 * count;
      flips += count;
      points += reward;
      turboCharge = Math.min(100, turboCharge + 50 * count);
      popup(trick + (count > 1 ? ' \xD7' + count : '') + '  +' + reward, s.x + 90, s.y - 125, '#ffe477');
      onGameEvent('flip', { trick, count, points: reward });
    }
    if (s.flight >= 0.75) {
      points += 50;
      turboCharge = Math.min(100, turboCharge + 15);
      popup('AIRTIME +50', s.x - 10, count ? s.y - 156 : s.y - 116, '#8ef9ff');
    }
    s.angle = road.angle + clamp(error, -0.32, 0.32);
    s.spin *= 0.16;
    s.grounded = true;
    const normalSpeed = s.vy * Math.cos(road.angle) - s.vx * Math.sin(road.angle);
    const hit = clamp((normalSpeed - 80) / 520, 0, 1);
    s.bounce = hit;
    if (hit > 0 && s.flight > 0.09) {
      impact = Math.max(impact, hit);
      if (hit > 0.35) spawnRing(s.x, height(s.x) - 2, '#6fe3ff', 78 * hit);
      for (const side of [-1, 1]) {
        const x = s.x + side * HALF_RUNNER * Math.cos(road.angle);
        spray(x, height(x) - 2, hit);
      }
    }
    onGameEvent('land', { seconds: s.flight });
    s.flight = 0;
  }

  function inFlight(input, gas, brake) {
    const s = sled;
    const sens = Settings.data.sensitivity / 100;
    s.flight += DT;
    if (!gas) s.gasHeld = false;
    const pitch = input.pitch == null
      ? brake - gas * (s.gasHeld ? 0.06 : 1)
      : clamp(Number(input.pitch) || 0, -1, 1);
    if (Math.abs(pitch) > 0.1) {
      s.spin = clamp(s.spin + pitch * 24 * sens * DT, -8.8, 8.8);
    } else {
      s.spin += (-13 * wrap(s.angle) - 5 * s.spin + pitch * 14 * sens) * DT;
    }
    s.angle += s.spin * DT;
    s.vy += GRAVITY * DT;
    s.y += s.vy * DT;
  }

  function ride(road, gas) {
    const s = sled;
    const gap = road.y - s.y;
    const tilt = HALF_RUNNER * Math.sin(s.angle - road.angle);
    const fall = s.vy - s.vx * Math.tan(road.angle);
    const rear = REST - gap - tilt;
    const front = REST - gap + tilt;
    const forceRear = Math.max(0, SPRING * rear + DAMPING * (fall - HALF_RUNNER * s.spin));
    const forceFront = Math.max(0, SPRING * front + DAMPING * (fall + HALF_RUNNER * s.spin));
    const lift = Math.min(6000, forceRear + forceFront);
    s.vy += (GRAVITY - lift) * DT;
    s.y += s.vy * DT;
    const torque = clamp((forceRear - forceFront) / HALF_RUNNER, -80, 80);
    s.spin += (torque + 65 * (road.angle - s.angle) - 7 * s.spin) * DT;
    s.angle += s.spin * DT;
    if (gap > REST + 3 && fall < -24 && !lift) {
      s.grounded = false;
      s.launchAngle = s.angle;
      s.gasHeld = gas > 0;
      s.spin = clamp(s.spin, -1.5, 1.5);
    }
  }

  function stepIntro() {
    const s = sled;
    intro.t += DT;
    const p = clamp(intro.t / INTRO_DURATION, 0, 1);
    intro.lidOpen = clamp(intro.t / 0.18, 0, 1);
    if (!intro.popped && intro.t >= 0.08) {
      intro.popped = true;
      for (let j = 0; j < 20; j++) spark(0, intro.portalY + 12, 'gold');
      onGameEvent('gift', { points: 0, streak: 2 });
    }
    const dropT = clamp((intro.t - 0.1) / (INTRO_DURATION - 0.1), 0, 1);
    s.x = 0;
    s.y = mix(-235, -RIDE + 10, dropT * dropT);
    s.angle = mix(-0.14, 0, dropT);
    s.rear = mix(REST, 24, dropT);
    s.front = mix(REST, 24, dropT);
    cameraY = mix(cameraY, -RIDE - 45 * (1 - dropT), 1 - Math.exp(-8 * DT));
    if (p >= 1) {
      intro.active = false;
      s.x = 0;
      s.y = -RIDE + 8;
      s.vy = 210;
      s.vx = 0;
      s.angle = 0;
      s.spin = 0;
      s.grounded = true;
      s.flight = 0;
      s.bounce = 0.9;
      capturePose();
      for (let j = 0; j < 14; j++) spark(0, 0, j % 2 ? 'snow' : 'gold');
      onGameEvent('land', { seconds: 0.45 });
    }
  }

  function updateVelocity(input, gas, brake) {
    const s = sled;
    const wantsTurbo = !!input.turbo && !brake && turboCharge > 0;
    const turbo = wantsTurbo && (boost || turboCharge >= 20);
    if (turbo && !boost) onGameEvent('turbo', { active: true });
    else if (!turbo && boost) onGameEvent('turbo', { active: false });
    boost = turbo;
    if (boost) turboCharge = Math.max(0, turboCharge - TURBO_DRAIN * DT);

    const road = surface(s.x);
    const drive = boost ? 790 : 365 * gas;
    const ice = iceAt(s.x);
    onIce = s.grounded && ice > 0.5;
    const drag = Math.abs(s.vx) > 2
      ? Math.sign(s.vx) * 32 + 0.00092 * s.vx * Math.abs(s.vx)
      : 0;
    const brakeForce = s.vx > 15 ? 590 * brake : 390 * brake;
    const ax = s.grounded
      ? drive + 245 * Math.sin(road.angle)
        - drag * mix(1.08, 0.52, ice) - brakeForce * mix(1, 0.65, ice)
      : (boost ? 225 : 0) - 0.00012 * s.vx * Math.abs(s.vx);
    const minVx = s.grounded && (brake > 0 || s.vx < 0) ? -180 : 0;
    s.vx = clamp(s.vx + ax * DT, minVx, 940);
    if (s.grounded) ride(road, gas);
    else inFlight(input, gas, brake);
  }

  function moveSleigh() {
    const s = sled;
    const prevX = s.x;
    s.x += s.vx * DT;
    if (s.x > prevX && magnetTimer <= 0) {
      magnetCharge = Math.min(1, magnetCharge + (s.x - prevX) / MAGNET_DISTANCE_CHARGE);
    }
    if (s.x < 0) {
      s.x = 0;
      if (s.vx < 0) s.vx = 0;
    }
    if (s.x >= FINISH_X) {
      finish('win');
    }
  }

  function checkLanding(next) {
    const s = sled;
    const clearance = next.y - s.y;
    if (!s.grounded && clearance <= REST) {
      land(next);
      if (phase === 'over') return;
    }
    if (s.grounded) {
      if (clearance < 21) {
        s.y = next.y - 21;
        s.vy = Math.min(s.vy, s.vx * Math.tan(next.angle));
      }
      const tilt = HALF_RUNNER * Math.sin(s.angle - next.angle);
      const normalGap = (next.y - s.y) * Math.cos(next.angle);
      s.rear = clamp(normalGap + tilt, 12, 38);
      s.front = clamp(normalGap - tilt, 12, 38);
    } else {
      s.rear = mix(s.rear, REST, 0.14);
      s.front = mix(s.front, REST, 0.14);
    }
    s.bounce *= 0.96;
    stride += s.vx * DT * TAU / 141;
  }

  function followSleigh(next) {
    const s = sled;
    const speed = clamp(Math.abs(s.vx) / 850, 0, 1);
    const air = clamp((next.y - s.y - RIDE) / 180, 0, 1);
    const desired = reduced() ? 1 : clamp(1.055 - speed * 0.17 - air * 0.105, 0.82, 1.055);
    zoom = mix(zoom, desired, 1 - Math.exp(-(zoom > desired ? 5 : 2.6) * DT));
    const target = mix(s.y, height(s.x + 155 + speed * 142) - RIDE, 0.32);
    cameraY = mix(cameraY, target, 1 - Math.exp(-6 * DT));
    if (s.grounded && Math.random() < Math.abs(s.vx) * DT / 8) {
      const x = s.x - 43 * Math.cos(s.angle);
      spark(x, height(x) - 2, iceAt(x) > 0.5 ? 'shard' : 'snow');
    }
    if (boost) spark(s.x - 54, s.y + 6, 'star');
  }

  function simulate(input) {
    if (intro && intro.active) {
      stepIntro();
      return;
    }
    const s = sled;
    if (ticks && ticks % SAMPLE === 0) capturePose();
    ticks++;
    magnetTimer = Math.max(0, magnetTimer - DT);
    stabilizeCooldown = Math.max(0, stabilizeCooldown - DT);
    if (stabilizeAssistTimer > 0) {
      stabilizeAssistTimer = Math.max(0, stabilizeAssistTimer - DT);
      const targetAng = clamp(surface(s.x).angle, -0.32, 0.32);
      s.angle -= wrap(s.angle - targetAng) * Math.min(1, 12 * DT);
      s.spin *= 0.85;
    }
    const gas = pedal(input.gas);
    const brake = pedal(input.brake);
    updateVelocity(input, gas, brake);
    moveSleigh();
    if (phase !== 'running') return;

    const milestone = Math.floor(s.x / UNITS_PER_METRE / 100) * 100;
    if (milestone >= 100 && milestone < FINISH_M && milestone > lastMilestone) {
      lastMilestone = milestone;
      api.announce(`${milestone} metres reached!`);
    }

    const next = surface(s.x);
    checkLanding(next);
    if (phase !== 'running') return;

    fuel = Math.max(0, fuel - DT * (0.8 + gas * 2.9 + (boost ? 2.5 : 0)));
    collect();
    if (fuel <= 0) {
      finish('empty');
      return;
    }

    followSleigh(next);
  }

  function animateEffects() {
    impact *= Math.exp(-13 * DT);
    if (intro && !intro.active && intro.portalAlpha > 0) {
      intro.portalAlpha = Math.max(0, intro.portalAlpha - DT * 1.9);
    }
    if (phase === 'over' && outcome === 'win' && winCelebrationTimer > 0) {
      winCelebrationTimer = Math.max(0, winCelebrationTimer - DT);
      nextFireworkIn -= DT;
      if (nextFireworkIn <= 0) {
        nextFireworkIn = 0.34 + Math.random() * 0.26;
        const base = height(FINISH_X);
        spawnFirework(FINISH_X - 110 + Math.random() * 280, base - 160 - Math.random() * 150);
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= DT;
      if (p.life <= 0) { particles[i] = particles[particles.length - 1]; particles.pop(); continue; }
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      if (p.kind === 'firework') {
        p.vx *= 0.985;
        p.vy += 170 * DT;
      } else if (p.kind !== 'star') {
        p.vy += 430 * DT;
      }
    }
    if (particles.length > 220) particles.splice(0, particles.length - 220);
    for (let i = labels.length - 1; i >= 0; i--) {
      const label = labels[i];
      label.life -= DT;
      label.x += Math.max(0, sled.vx) * DT * 0.9;
      label.y = Math.min(label.y - 52 * DT, sled.y - 96);
      if (label.life <= 0) { labels[i] = labels[labels.length - 1]; labels.pop(); }
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      rings[i].life -= DT;
      if (rings[i].life <= 0) { rings[i] = rings[rings.length - 1]; rings.pop(); }
    }
  }

  // Drawing helpers
  function shape(data, fill, edge, size = 1) {
    if (!climberPaths.has(data)) climberPaths.set(data, new Path2D(data));
    const p = climberPaths.get(data);
    if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = size; ctx.stroke(p); }
  }

  function oval(x, y, rx, ry, color, tilt = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, tilt, 0, TAU);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function line(x, y, endX, endY, color, size) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.lineWidth = size;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function glow(x, y, radius, color) {
    const k = 'g:' + color;
    if (!climberLamps.has(k)) {
      const s = document.createElement('canvas');
      s.width = s.height = 96;
      const g = s.getContext('2d');
      const light = g.createRadialGradient(48, 48, 0, 48, 48, 48);
      light.addColorStop(0, color);
      light.addColorStop(1, color.slice(0, 7) + '00');
      g.fillStyle = light;
      g.fillRect(0, 0, 96, 96);
      climberLamps.set(k, s);
    }
    ctx.drawImage(climberLamps.get(k), x - radius, y - radius, radius * 2, radius * 2);
  }

  function star(x, y, r, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(r, r);
    shape('M0 -1 Q.09 -.09 .78 0 Q.09 .09 0 1 Q-.09 .09 -.78 0 Q-.09 -.09 0 -1', color);
    ctx.restore();
  }

  function pine(c, x, base, h, green, snowCol, festive) {
    c.save();
    c.translate(x, base);
    c.scale(h / 100, h / 100);
    c.fillStyle = green;
    c.fillRect(-3, -44, 6, 46);
    for (let k = 0; k < 4; k++) {
      const y = -100 + 16 * k;
      const w = 11 + 5 * k;
      c.fillStyle = green;
      c.beginPath();
      c.moveTo(0, y);
      c.quadraticCurveTo(w * 0.55, y + 27, w, y + 40);
      c.quadraticCurveTo(0, y + 46, -w, y + 40);
      c.closePath();
      c.fill();
      c.fillStyle = snowCol;
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w * 0.79, y + 31);
      c.lineTo(0, y + 26);
      c.lineTo(-w * 0.8, y + 32);
      c.closePath();
      c.fill();
      if (festive && k > 0) {
        c.fillStyle = k % 2 ? '#ffd966' : '#ff4f6d';
        c.beginPath();
        c.arc((k % 2 ? 0.42 : -0.42) * w, y + 34, 2.6, 0, TAU);
        c.fill();
      }
    }
    c.restore();
  }

  function makeLayer(index, density) {
    const strip = document.createElement('canvas');
    strip.width = Math.ceil(TILE * density);
    strip.height = Math.ceil(440 * density);
    const c = strip.getContext('2d');
    c.scale(strip.width / TILE, strip.height / 440);
    const base = ['#3d4a7d', '#24315e', '#141d42'][index];
    const lit = ['#92a6d4', '#586fa6', '#2b3e6e'][index];
    const ridge = x => 273 + 28 * Math.sin(x * TAU / TILE * 3)
      + 15 * Math.sin(x * TAU / TILE * 5 + index);

    if (index === 0) {
      for (let i = -1; i <= 8; i++) {
        const x = i * 192;
        const y = 42 + 100 * noise(mod(i, 8));
        c.save();
        c.translate(x, y);
        c.scale(1, (340 - y) / 250);
        c.fillStyle = base;
        c.fill(new Path2D('M-262 250 L-139 130 -98 110 -52 52 -36 50 0 0 37 43 52 48 99 121 124 131 227 250 Z'));
        c.fillStyle = '#202b54';
        c.fill(new Path2D('M0 0 L37 43 52 48 99 121 124 131 227 250 45 250 -13 126 13 89 -6 54Z'));
        c.fillStyle = '#eba168';
        c.fill(new Path2D('M-98 110 L-52 52 -36 50 0 0 37 43 52 48 99 121 40 75 51 110 12 69 -8 80 -20 59 -63 109 -57 85Z'));
        c.fillStyle = '#ffe0b0';
        c.fill(new Path2D('M-74 81 L-52 52 -36 50 0 0 -17 47 -26 43 -43 71 -40 59Z'));
        c.restore();
      }
    }
    c.fillStyle = base;
    c.beginPath();
    c.moveTo(0, 440);
    for (let x = 0; x <= TILE; x += 8) c.lineTo(x, ridge(x));
    c.lineTo(TILE, 440);
    c.fill();
    const count = [128, 88, 52][index];
    for (let i = -2; i < count + 2; i++) {
      const seed = mod(i, count) + 145 * index;
      const x = (i + noise(seed) * 0.64) * TILE / count;
      const h = (32 + 41 * index) * (0.55 + noise(seed + 100));
      pine(c, x, ridge(x) + 10, h, base, lit, index === 2 && i % 4 === 0);
    }
    return strip;
  }

  function ensureLayers() {
    const density = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
    if (climberCachedLayers && climberCachedLayerDpr === density) return climberCachedLayers;
    climberCachedLayerDpr = density;
    climberCachedLayers = [0, 1, 2].map(i => makeLayer(i, density));
    return climberCachedLayers;
  }

  const dyes = [
    [0x121735, 0x353463, 0x7b5b7a, 0xeba168, 0xffcf70, 0x8f9eff],
    [0x101d45, 0x204578, 0x3a7099, 0x99d6ff, 0x5ccfff, 0x99ffff],
    [0x120d36, 0x352566, 0x75529e, 0xfa94b8, 0xf185ff, 0x4dffcc]
  ];

  let cachedAtmoKey = '', cachedAtmo = null;
  const cachedBands = new Map();

  function atmosphere() {
    const m = sled.x / UNITS_PER_METRE;
    const index = m < 520 ? 0 : 1;
    const f = ease((m - (index === 0 ? 260 : 560)) / 120);
    const key = `${index}:${Math.round(f * 24)}:${Math.round(heightView)}`;
    if (key === cachedAtmoKey && cachedAtmo) return cachedAtmo;
    const colors = dyes[index].map((a, i) => {
      const b = dyes[index + 1][i];
      const channel = n => Math.round(mix((a >> n) & 255, (b >> n) & 255, f));
      return '#' + ((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0');
    });
    const sky = ctx.createLinearGradient(0, 0, 0, heightView * 0.82);
    [0, 0.36, 0.65, 1].forEach((stop, i) => sky.addColorStop(stop, colors[i]));
    cachedAtmoKey = key;
    cachedAtmo = { sky, colors, light: 0.55 + (index + f) * 0.32 };
    return cachedAtmo;
  }

  function aurora(palette) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const t = clock * 0.44;
    for (let k = 0; k < 2; k++) {
      const color = palette.colors[4 + k];
      if (!cachedBands.has(color)) {
        const band = ctx.createLinearGradient(0, -150, 0, 10);
        band.addColorStop(0, color + '00');
        band.addColorStop(0.72, color + '38');
        band.addColorStop(0.91, color + '60');
        band.addColorStop(1, color + '00');
        cachedBands.set(color, band);
      }
      ctx.fillStyle = cachedBands.get(color);
      for (let x = -40; x < width + 12; x += 12) {
        const u = x / 160 + t + k * 2;
        const y = heightView * (0.22 + 0.075 * k)
          + 40 * Math.sin(u) + 18 * Math.sin(2.4 * u - 1.7 * t);
        ctx.globalAlpha = Math.min(1, palette.light * (0.48 + 0.2 * Math.sin(u * 2) + noise(Math.floor(x / 5)) * 0.2));
        ctx.save();
        ctx.translate(x, y);
        ctx.transform(1, 0, -0.24, 1, 0, 0);
        ctx.fillRect(0, -150, 12.6, 160);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function backdrop() {
    const layers = ensureLayers();
    const palette = atmosphere();
    ctx.fillStyle = palette.sky;
    ctx.fillRect(0, 0, width, heightView);
    ctx.fillStyle = '#fdfcff';
    for (let i = 0; i < 160; i++) {
      const x = mod(noise(i) * width - sled.x * 0.012, width);
      const y = noise(i + 750) * heightView * 0.58;
      ctx.globalAlpha = 0.64 + 0.32 * Math.sin(clock * 2 + i * 17);
      if (i % 11 === 0) { star(x, y, 3.5, '#fffde9'); ctx.fillStyle = '#fdfcff'; }
      else ctx.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
    }
    ctx.globalAlpha = 1;
    aurora(palette);
    const mx = width * 0.78;
    const my = heightView * 0.18;
    glow(mx, my, 103, '#fff8cb55');
    oval(mx, my, 32, 32, '#fffbd9');
    oval(mx - 11, my + 7, 10, 8, '#f6ecc6');
    oval(mx + 10, my - 16, 6, 6, '#f6ecc6');

    for (let i = 0; i < 3; i++) {
      const y = heightView * (0.66 + 0.085 * i) - 270 - cameraY * depths[i] * 0.48;
      for (let x = -mod(sled.x * depths[i], TILE); x < width; x += TILE) {
        ctx.drawImage(layers[i], x, y, TILE + 0.35, 440);
      }
      ctx.fillStyle = ['#3d4a7d', '#24315e', '#141d42'][i];
      ctx.fillRect(0, y + 439, width, heightView);
    }
  }

  function glaze(start, end) {
    ctx.save();
    const path = new Path2D();
    let tracing = false;
    for (let x = start; x <= end; x += 8) {
      if (iceAt(x) < 0.08) { tracing = false; continue; }
      if (tracing) path.lineTo(x, height(x));
      else path.moveTo(x, height(x));
      tracing = true;
    }
    for (const [color, thickness] of [['#3498cf', 43], ['#60cbe7', 29],
      ['#93f4ff', 17], ['#e7ffff', 5]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = thickness;
      ctx.stroke(path);
    }
    for (let x = start; x < end; x += 8) {
      if (noise(x) < 0.79 || iceAt(x) < 0.5) continue;
      const y = height(x);
      line(x, y + 4, x - 7, y + 15, '#e5ffff8c', 2);
      const glint = reduced() ? 0.4 : Math.max(0, Math.sin(clock * 4 - x / 46));
      star(x, y + 5, 2 + 5 * glint ** 5, '#ffffff');
    }
    ctx.restore();
  }

  function drawCandyMilestone(x) {
    const y = height(x);
    const meters = Math.round(x / UNITS_PER_METRE);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(clamp(Math.atan(slope(x)) * 0.35, -0.25, 0.25));
    line(0, 4, 0, -52, '#ffffff', 7);
    for (let s = -46; s < 0; s += 12) {
      line(-1, s, 2, s + 5, '#e62646', 4);
    }
    glow(0, -56, 20 + 4 * Math.sin(clock * 5), '#ffd966aa');
    oval(0, -56, 6, 6, '#fff5b8');
    ctx.font = '800 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText(meters + 'm', 0, -68);
    ctx.restore();
  }

  function ground(left, bottom, span) {
    const start = Math.floor(left / 8) * 8 - 48;
    const end = start + span + 112;
    const firstMark = Math.max(2500, Math.ceil(start / 2500) * 2500);
    for (let mx = firstMark; mx <= end; mx += 2500) {
      if (mx < FINISH_X) drawCandyMilestone(mx);
    }

    ctx.beginPath();
    ctx.moveTo(start, bottom + 50);
    for (let x = start; x <= end; x += 8) ctx.lineTo(x, height(x));
    ctx.lineTo(end, bottom + 50);
    ctx.closePath();
    const ice = ctx.createLinearGradient(0, cameraY - 80, 0, bottom);
    ice.addColorStop(0, '#3487b7');
    ice.addColorStop(0.55, '#1a5488');
    ice.addColorStop(1, '#0d274e');
    ctx.fillStyle = ice;
    ctx.fill();
    ctx.save();
    ctx.clip();
    for (const [color, thickness] of [['#123861', 68], ['#63bfdd', 54],
      ['#afebfb', 43], ['#f4fcff', 29], ['#ffffff', 9]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = thickness;
      ctx.stroke();
    }
    for (let i = Math.floor(left / 24); i < end / 24; i++) {
      const x = i * 24;
      const y = height(x);
      const n = noise(i);
      line(x, y + 52, x - 11, y + 59 + 34 * n, '#91daff28', 3 + 8 * n);
      oval(x + 7, y + 74 + 104 * noise(i + 60), 2, 2, '#93dbf886');
      if (n > 0.58) oval(x, y + 9, 4, 1.3, '#b0ddeb', Math.atan(slope(x)));
    }
    glaze(start, end);
    ctx.restore();
  }

  const ink = '#451f35';
  const snowCol = '#fff9ec';
  const goldCol = '#ffcf58';

  function giftArt(x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    shape('M-10 -6 H10 V10 H-10Z', color, ink, 1.3);
    shape('M-12 -8 H12 V-3 H-12Z', color, ink, 1);
    shape('M-2 -8 H2 V10 H-2Z', '#ffe48a');
    shape('M0 -8 C-14 -8 -7 -20 0 -8 C8 -20 14 -8 0 -8', null, '#ffe48a', 2.6);
    ctx.restore();
  }

  function drawPickup(item) {
    const t = clock * 3 + item.x;
    ctx.save();
    ctx.translate(item.x, item.y + 4 * Math.sin(t));
    if (item.magic) {
      glow(0, 0, 46, '#5bffe4bc');
      ctx.rotate(Math.sin(t) * 0.12);
      shape('M-6 -17 H6 V-10 Q24 8 9 17 Q0 21 -9 17 Q-24 8 -6 -10Z', '#083c65', '#dcffff', 2.5);
      shape('M-12 2 Q-4 -5 12 1 Q16 16 0 16 Q-16 16 -12 2Z', '#18e2c4');
      shape('M-8 -21 H8 V-15 H-8Z', goldCol, ink, 1.6);
      star(1, 3, 10, 'white');
      oval(-7, -4, 2, 3, 'white');
    } else {
      glow(0, 0, 28, '#ffc43088');
      ctx.scale(0.82 + 0.18 * Math.cos(t), 1);
      oval(0, 0, 17, 18, '#a85722');
      oval(0, -2, 17, 17, '#ffe78a');
      oval(0, -2, 14, 14, '#eb9423');
      giftArt(0, -1, 0.8, '#d32545');
      star(-10, -13, 3 + Math.sin(t) * 2, snowCol);
    }
    ctx.restore();
  }

  function spring(x, foot) {
    const side = Math.sign(x);
    const anchor = x * 0.80;
    const span = foot - 16;
    line(anchor, 14, x, foot, '#602c26', 5);
    line(anchor, 14, x, foot, '#ffbf79', 2);
    if (span < 3) return;
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4;
      const cx = mix(anchor, x, t), y = 16 + span * t;
      line(cx - 4, y + side, cx + 4, y - side, '#843219', 3.6);
      line(cx - 4, y + side - 0.6, cx + 4, y - side - 0.6, '#f79849', 2);
      line(cx - 2, y + side * 0.5 - 0.8, cx + 1, y - side * 0.25 - 0.8, '#ffe6ae', 1);
    }
  }

  function socket(p, x, y, tilt = 0) {
    const c = Math.cos(p.angle), s = Math.sin(p.angle);
    return { x: p.x + c * x - s * y, y: p.y + s * x + c * y, angle: p.angle + tilt };
  }

  function lampTexture(tint) {
    if (climberLamps.has(tint)) return climberLamps.get(tint);
    const tile = document.createElement('canvas');
    tile.width = 384;
    tile.height = 256;
    const c = tile.getContext('2d');
    const pixels = c.createImageData(tile.width, tile.height);
    const color = parseInt(tint.slice(1), 16);
    for (let y = 0; y < tile.height; y++) {
      for (let x = 0; x < tile.width; x++) {
        const j = 4 * (x + y * tile.width);
        const range = x / tile.width;
        const edge = Math.abs((y + 0.5) / 128 - 1) / (range + 0.012);
        pixels.data[j] = 255;
        pixels.data[j + 1] = mix((color >> 8) & 255, 205, ease(range * 3.5));
        pixels.data[j + 2] = mix(color & 255, 112, ease(range * 3.5));
        pixels.data[j + 3] = 206 * (1 - ease(edge)) * (1 - range) ** 1.55;
      }
    }
    c.putImageData(pixels, 0, 0);
    climberLamps.set(tint, tile);
    return tile;
  }

  function beam(p, reach, spread, tint) {
    if (p.y >= height(p.x)) return;
    const rays = [];
    const n = 24;
    for (let i = -n / 2; i <= n / 2; i++) {
      const a = p.angle + spread * i * 2 / n;
      const dx = Math.cos(a), dy = Math.sin(a);
      let d = 0;
      while (d < reach && p.y + dy * d < height(p.x + dx * d)) d += 12;
      if (d < reach) {
        let lo = d - 12;
        for (let k = 0; k < 4; k++) {
          const mid = (lo + d) / 2;
          if (p.y + dy * mid < height(p.x + dx * mid)) lo = mid;
          else d = mid;
        }
      }
      d = Math.min(d, reach);
      rays.push({ x: p.x + dx * d, y: p.y + dy * d, d });
    }
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    for (const ray of rays) ctx.lineTo(ray.x, ray.y);
    ctx.closePath();
    ctx.clip();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    const half = Math.tan(spread) * reach;
    ctx.drawImage(lampTexture(tint), 0, -half, reach, 2 * half);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 1; i <= n; i++) {
      const a = rays[i - 1], b = rays[i];
      if (a.d >= reach || b.d >= reach || Math.abs(b.d - a.d) > 45) continue;
      ctx.globalAlpha = 0.62 * (1 - b.d / reach) * Math.sin(Math.PI * (i - 0.5) / n);
      line(a.x, a.y + 2, b.x, b.y + 2, '#ffb75b', 9);
      line(a.x, a.y, b.x, b.y, '#fff4b5', 3);
    }
    ctx.restore();
  }

  function drawSanta() {
    const motion = Math.max(0, sled.vx) / 600;
    const wave = clock * 7;
    ctx.save();
    ctx.translate(-4, -34);
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const x = -i * (3 + motion);
      const y = 6 * Math.sin(wave - i * 0.45) * i / 16 - i * (0.4 + motion);
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#19d6bd';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.restore();

    shape('M-21 -5 Q-21 -46 0 -42 Q17 -40 23 -3Z', '#df253b', ink, 2.5);
    shape('M4 -35 L12 -5', null, snowCol, 6);
    oval(2, -47, 16, 16, '#ffc29a');
    shape('M-16 -46 Q-10 -36 0 -42 Q10 -37 16 -44 Q25 -34 10 -22 Q4 -17 -4 -24 Q-18 -24 -16 -46Z',
      snowCol, '#dfebf1', 1.7);
    shape('M-16 -57 Q-12 -82 -36 -67 Q-22 -81 -13 -79 Q8 -82 17 -56Z', '#fa3345', ink, 2);
    oval(-34, -66, 6.5, 6.5, snowCol);
    shape('M-15 -55 Q-4 -61 16 -55', null, snowCol, 9);
    shape('M-1 -51 Q3 -54 6 -51', null, 'white', 2.3);
    oval(5, -48, 2, 2.5, ink);
    oval(15, -48, 1.6, 2.2, ink);
    oval(10, -40, 4.2, 3, '#8e3342');
    shape('M10 -44 Q3 -48 -2 -40 Q4 -37 10 -42 Q18 -38 21 -41 Q18 -46 10 -44', 'white');
    oval(11, -45, 5.2, 3.9, '#ee855f');
    line(-8, -27, 7, -15, '#a91433', 13);
    line(7, -15, 25, -22, '#ee3341', 12);
    line(20, -24, 23, -17, snowCol, 6);
    oval(29, -23, 8, 7, '#177765');
    oval(26, -28, 3, 4, '#32a28c');
  }

  function drawSleigh() {
    const s = sled;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    if (boost) glow(0, 0, 76, '#ffd96644');
    if (magnetTimer > 0) {
      const pulse = 104 + 14 * Math.sin(clock * 14);
      glow(0, -10, pulse, '#ffd9665c');
      ctx.save();
      ctx.rotate(clock * 2.6);
      ctx.strokeStyle = 'rgba(255, 224, 112, 0.78)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.ellipse(0, -10, 86, 52, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (stabilizeAssistTimer > 0) {
      glow(0, -8, 92, '#6fffd266');
      ctx.save();
      ctx.strokeStyle = 'rgba(123, 231, 255, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, -8, 78, 36, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    for (const side of [-1, 1]) {
      const x = side * HALF_RUNNER;
      const foot = side < 0 ? s.rear : s.front;
      spring(x, foot);
    }
    ctx.save();
    ctx.translate(0, (s.front + s.rear) / 2 - 2);
    ctx.rotate(Math.atan2(s.front - s.rear, 2 * HALF_RUNNER));
    shape('M-61 -4 Q-56 0 -43 0 H43 Q72 0 68 -15 Q66 -21 60 -17', null, ink, 7);
    shape('M-61 -5 Q-56 -1 -43 -1 H43 Q72 -1 68 -16 Q66 -22 60 -18', null, goldCol, 4);
    ctx.restore();

    ctx.save();
    ctx.translate(-38, -5 - Math.sin(stride * 2) * 2 - s.bounce * 9);
    ctx.rotate(-0.12 + Math.sin(clock * 5) * 0.06);
    giftArt(-9, -33, 1.15, '#2aa999');
    giftArt(9, -38, 0.95, '#c54b86');
    shape('M-17 -32 Q-39 -17 -25 8 H16 Q29 -12 10 -31 L14 -37 Q-5 -30 -21 -39Z', '#8b2446', ink, 2);
    shape('M-17 -32 Q-3 -26 10 -31', null, goldCol, 3);
    shape('M-17 -24 Q-24 -14 -22 -7', null, '#cd5662', 5);
    ctx.restore();

    ctx.save();
    ctx.translate(0, s.bounce * 7);
    drawSanta();
    ctx.restore();

    const paint = ctx.createLinearGradient(0, -14, 0, 19);
    paint.addColorStop(0, '#ff5355');
    paint.addColorStop(0.54, '#d51838');
    paint.addColorStop(1, '#801538');
    shape('M-65 -20 Q-37 0 25 -8 Q44 -9 53 -25 Q65 -36 69 -22 Q71 -13 60 -12 L52 8 Q48 17 30 17 H-35 Q-58 16 -65 -20Z',
      paint, ink, 3);
    shape('M-65 -20 Q-37 0 25 -8 Q44 -9 53 -25 Q65 -36 69 -22 Q71 -13 60 -16', null, goldCol, 4);
    shape('M-50 5 Q-45 13 -31 13 H32 Q45 13 49 5', null, '#fda544', 3);
    shape('M-8 4 Q-29 -6 -35 2 Q-35 8 -29 5 M8 4 Q29 -6 35 2 Q35 8 29 5', null, '#ffcf77', 1.8);
    oval(0, 4, 10, 10, '#a22639');
    star(0, 4, 10, '#ffdf68');
    glow(63, -21, 23, '#ffb844bc');
    oval(63, -21, 6, 7, ink);
    oval(63, -21, 5, 6, '#ffa332');
    oval(64, -22, 3, 4, '#fff7c5');
    ctx.restore();
  }

  function leg(hip, cycle, far, leap, run) {
    const direction = hip < 0 ? -1 : 1;
    const sweep = Math.sin(cycle) * run;
    const lift = Math.max(0, Math.cos(cycle)) * run;
    const knee = hip + direction * (3 + lift * 5) + sweep * 9;
    const stance = (far ? -5 : 4) * (1 - run);
    const foot = hip + mix(sweep * 19 + stance, direction * 21, leap);
    const footY = 36 - 13 * lift - 10 * leap;
    const kneeY = 20 - 7 * lift - 6 * leap;
    line(hip, 3, knee, kneeY, far ? '#633240' : '#a65332', 7.5);
    line(knee, kneeY, foot, footY, far ? '#512f3a' : '#d37b43', 5.1);
    line(foot, footY - 2, foot + 2, footY + 2, '#341f30', 5);
  }

  function deerPose(lead) {
    const x = sled.x + (lead ? 236 : 124);
    const cycle = stride + (lead ? 0 : 1.56);
    const run = Math.min(1, Math.abs(sled.vx) / 180);
    const lift = Math.max(0, height(sled.x) - sled.y - RIDE);
    const leap = clamp(lift / 46, 0, 1);
    const angle = Math.atan(slope(x)) * (0.88 - 0.72 * leap) - leap * 0.11;
    const y = height(x) - 38 - 3 * run * Math.sin(cycle * 2) - 1.1 * Math.sin(clock * 3) - lift * 0.52;
    const bodyY = Math.min(y, sled.y + 58 + (lead ? 36 : 0));
    const nod = run * 0.08 * Math.sin(cycle * 2) - leap * 0.16;
    return { x, y: bodyY, angle, nod, cycle, run, leap };
  }

  function drawDeer(lead, pose) {
    const { x, y: bodyY, angle, nod, cycle, run, leap } = pose;
    const coat = lead ? '#bd6236' : '#945235';

    if (phase === 'running' && run > 0.55 && leap < 0.18 && Math.random() < 0.35) {
      spark(x - 18, height(x) - 2, boost ? 'star' : 'snow');
    }

    ctx.save();
    ctx.translate(x, bodyY);
    ctx.rotate(angle);
    leg(-19, cycle + Math.PI, true, leap, run);
    leg(17, cycle, true, leap, run);
    shape('M-23 -6 Q-43 -20 -36 -4 Q-30 3 -21 1', snowCol, ink, 1.6);
    oval(0, 0, 30, 15, coat);
    leg(-19, cycle, false, leap, run);
    leg(17, cycle + Math.PI, false, leap, run);
    shape('M0 -9 Q17 -12 22 -32 L35 -25 Q36 -1 22 8 L12 11Z', coat);
    shape('M34 -24 Q41 -9 25 6 L26 1 L19 5 L23 -2 Q32 -8 28 -22Z', '#ffe1ad');
    oval(-10, -4, 2, 1.6, '#ffe0b5');
    oval(-16, -8, 1.8, 1.5, '#ffe0b5');
    oval(-20, -3, 1.6, 1.4, '#ffe0b5');
    shape('M16 -20 Q23 -10 36 -13', null, '#ba163a', 6);
    shape('M16 -22 Q23 -12 36 -15', null, '#ffbf55', 1.8);
    oval(31, -9, 4, 4, goldCol);
    oval(32, -8, 1.3, 1.3, ink);
    ctx.translate(27, -30);
    ctx.rotate(nod);
    shape('M7 -4 Q12 -16 4 -25 M10 -14 Q19 -13 20 -22 M8 -19 L14 -24', null, '#845239', 3.7);
    shape('M-2 -5 Q-12 -12 -12 -31 M-11 -19 Q-23 -20 -23 -29 M-12 -24 L-5 -31 M-19 -21 L-16 -27', null, '#ffda98', 3.8);
    shape('M-2 -6 Q-23 -18 -18 -7 Q-14 2 -3 1', coat, ink, 1.4);
    shape('M-8 -3 Q-3 -17 12 -9 L18 -3 Q33 -4 27 7 Q20 16 1 10 Q-8 8 -8 -3Z', coat, ink, 1.5);
    oval(19, 6, 9.5, 5.5, '#ffe0b5');
    oval(9, -2, 3.4, 4.5, '#311b27');
    oval(10, -3, 1.4, 1.4, 'white');
    shape('M13 6 Q16 9 20 7', null, ink, 1.1);
    if (lead) glow(27, 1, 24 + 4 * Math.sin(clock * 6), '#ff2724dc');
    oval(27, 1, lead ? 6.7 : 5, lead ? 6 : 4, lead ? '#ff293a' : '#311f2c');
    oval(25, -1, 1.9, 1.3, '#fff1dc');
    ctx.restore();
    return {
      x: x + 22 * Math.cos(angle) + 15 * Math.sin(angle),
      y: bodyY + 22 * Math.sin(angle) - 15 * Math.cos(angle)
    };
  }

  function reins(a, b) {
    const middle = (a.x + b.x) / 2;
    const droop = (a.y + b.y) / 2 + 17 + 4 * Math.sin(clock * 5);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(middle, droop, b.x, b.y);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffa62d44';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffdf73';
    ctx.stroke();
    star(middle, (a.y + b.y + 2 * droop) / 4, 4, '#ffffdc');
  }

  function team() {
    const s = sled;
    for (const offset of [0, 124, 236]) {
      const x = s.x + offset;
      oval(x, height(x) + 6, offset ? 31 : 54, 4, '#243e7136', Math.atan(slope(x)));
    }
    const hand = {
      x: s.x + 29 * Math.cos(s.angle) + 23 * Math.sin(s.angle),
      y: s.y + 29 * Math.sin(s.angle) - 23 * Math.cos(s.angle)
    };
    const lead = deerPose(true);
    if (!intro.active) {
      beam(socket(s, 63, -21, 0.21), 216, 0.35, '#ffbb4f');
      const head = socket(lead, 27, -30, lead.nod);
      beam(socket(head, 27, 1, 0.24), 396, 0.32, '#ff6247');
    }
    const rudolph = drawDeer(true, lead);
    const partner = drawDeer(false, deerPose(false));
    reins(partner, rudolph);
    reins(hand, partner);
    drawSleigh();
  }

  function drawGhost(left, right) {
    if (!record || intro.active || ticks >= record.ticks || phase === 'over') return;
    const i = Math.floor(ticks / SAMPLE);
    const a = record.frames[i], b = record.frames[i + 1];
    const t = (ticks - i * SAMPLE) / Math.min(SAMPLE, record.ticks - i * SAMPLE);
    const x = mix(a[0], b[0], t) / 4, y = mix(a[1], b[1], t) / 4;
    if (x < left - 80 || x > right + 80) return;
    const angle = a[2] / 1000 + wrap((b[2] - a[2]) / 1000) * t;
    const separation = Math.hypot(x - sled.x, y - sled.y);
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = 0.18 + 0.55 * clamp(separation / 105, 0, 1);
    ctx.rotate(angle);
    glow(0, -6, 87, '#63efff66');
    const edge = '#b7ffff';
    shape('M-65 -20 Q-37 0 25 -8 Q44 -9 53 -25 Q65 -36 69 -22 Q71 -13 60 -12 L52 8 Q48 17 30 17 H-35 Q-58 16 -65 -20Z',
      '#52daff88', edge, 2.5);
    shape('M-47 -13 Q-51 -51 -22 -39 Q-15 -58 -2 -49 L-14 -70 Q7 -69 15 -52 Q28 -48 17 -35 L28 -21 L16 -10 Z',
      '#80eaff66', edge, 2);
    star(0, 4, 9, edge);
    line(-32, 17, -39, 27, edge, 3);
    line(32, 17, 39, 27, edge, 3);
    ctx.translate(0, 27);
    shape('M-61 -4 Q-56 0 -43 0 H43 Q72 0 68 -15 Q66 -21 60 -17', null, edge, 4);
    ctx.restore();
  }

  function drawGiftBoxPortal() {
    const alpha = intro.portalAlpha;
    const boxY = intro.portalY;
    const open = intro.lidOpen;
    const shake = intro.active && intro.t < 0.14 ? Math.sin(clock * 55) * 0.06 : 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(0, boxY);
    ctx.rotate(shake);

    glow(0, 0, 115, '#ffd96688');
    glow(0, 26, 75, '#6fffd255');

    ctx.fillStyle = '#d92142';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-64, -22, 128, 72, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffe074';
    ctx.fillRect(-13, -22, 26, 72);
    ctx.fillRect(-64, 6, 128, 16);

    ctx.save();
    ctx.translate(-66, -22);
    ctx.rotate(-open * 1.45);
    ctx.fillStyle = '#ff4564';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-4, -22, 140, 24, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe074';
    ctx.fillRect(52, -22, 28, 24);
    shape('M66 -22 C36 -22 48 -52 66 -22 C84 -52 96 -22 66 -22', null, '#ffe074', 5.5);
    ctx.restore();

    ctx.restore();
  }

  function drawCottage(x, y, w, h, wallColor) {
    ctx.save();
    ctx.translate(x, y);
    glow(0, -h * 0.25, w * 1.15, '#ffaf5044');
    ctx.fillStyle = wallColor;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.fillRect(-w / 2, -h, w, h);
    ctx.strokeRect(-w / 2, -h, w, h);

    ctx.fillStyle = '#1d2240';
    ctx.beginPath();
    ctx.moveTo(-w * 0.64, -h + 4);
    ctx.lineTo(0, -h - h * 0.56);
    ctx.lineTo(w * 0.64, -h + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#dde6fa';
    ctx.beginPath();
    ctx.moveTo(-w * 0.66, -h + 2);
    ctx.lineTo(0, -h - h * 0.58);
    ctx.lineTo(w * 0.66, -h + 2);
    ctx.quadraticCurveTo(w * 0.3, -h + 9, 0, -h - h * 0.38);
    ctx.quadraticCurveTo(-w * 0.3, -h + 9, -w * 0.66, -h + 2);
    ctx.closePath();
    ctx.fill();

    // Warm eave fairy lights
    for (let i = -3; i <= 3; i++) {
      const t = i / 3;
      const lx = t * w * 0.56;
      const ly = -h + 3 - (1 - Math.abs(t)) * h * 0.52;
      oval(lx, ly, 2.3, 2.3, '#ffd97a');
    }

    glow(-w * 0.2, -h * 0.48, 28, '#ffcf7066');
    glow(w * 0.2, -h * 0.48, 28, '#ffcf7066');
    ctx.fillStyle = '#ffcf70';
    ctx.fillRect(-w * 0.28, -h * 0.62, w * 0.18, h * 0.24);
    ctx.fillRect(w * 0.1, -h * 0.62, w * 0.18, h * 0.24);
    ctx.fillStyle = '#38222a';
    ctx.fillRect(-7, -h * 0.42, 14, h * 0.42);
    ctx.restore();
  }

  function drawNorthPoleFinish() {
    const base = height(FINISH_X);
    drawCottage(FINISH_X + 125, height(FINISH_X + 125) + 4, 84, 58, '#4a3242');
    drawCottage(FINISH_X + 255, height(FINISH_X + 255) + 4, 98, 66, '#362b47');

    const tx = FINISH_X + 190;
    const ty = height(tx) + 4;
    pine(ctx, tx, ty, 195, '#1c274d', '#cad5ee', true);
    glow(tx, ty - 196, 46 + 8 * Math.sin(clock * 4), '#ffe57f99');
    star(tx, ty - 196, 17, '#fff29b');

    ctx.save();
    ctx.translate(FINISH_X - 78, height(FINISH_X - 78) + 2);
    line(0, 0, 0, -64, '#793622', 6);
    ctx.fillStyle = '#d92142';
    ctx.strokeStyle = '#ffe074';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-42, -76, 84, 24, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '900 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NORTH POLE', 0, -60);
    ctx.restore();

    ctx.save();
    ctx.translate(FINISH_X, base + 2);
    glow(0, -108, 120, '#ffd96655');
    for (const side of [-34, 34]) {
      line(side, 2, side, -138, '#ffffff', 11);
      for (let y = -132; y < -6; y += 16) line(side - 2, y, side + 2, y + 7, '#e62646', 5);
      glow(side, -144, 18, '#ffd966bb');
      oval(side, -144, 7, 7, '#ffe57f');
    }
    ctx.fillStyle = '#b81d3d';
    ctx.strokeStyle = '#ffe074';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-62, -136, 124, 32, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff7cc';
    ctx.font = '900 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`FINISH \xB7 ${FINISH_M}m`, 0, -115, 116);
    ctx.restore();
  }

  function effects() {
    for (const ring of rings) {
      const p = 1 - ring.life / ring.total;
      const r = 10 + (ring.maxR - 10) * (1 - (1 - p) ** 2);
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.72;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = Math.max(0.8, 3.4 * (1 - p));
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, r, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    for (const p of particles) {
      ctx.globalAlpha = p.life / p.total;
      if (p.kind === 'shard') {
        line(p.x, p.y, p.x - p.vx * 0.025, p.y - p.vy * 0.025, '#81ecff', 1.7);
        star(p.x, p.y, p.radius * 1.55, '#eaffff');
      } else if (p.kind === 'clump') {
        oval(p.x, p.y, p.radius, p.radius * 0.65, '#b5def3', p.life * 18);
        oval(p.x, p.y - 1, p.radius * 0.85, p.radius * 0.5, '#fff', p.life * 18);
      } else if (p.kind === 'snow') oval(p.x, p.y, p.radius, p.radius, 'white');
      else if (p.kind === 'firework') star(p.x, p.y, p.radius * 1.9, p.color);
      else star(p.x, p.y, p.radius * 1.7, p.kind === 'gold' || p.radius > 4 ? '#ffdf68' : '#a0fff4');
    }
    ctx.font = '800 19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    for (const label of labels) {
      const pop = 1 + 0.28 * Math.max(0, 1 - (1 - label.life) * 5);
      ctx.save();
      ctx.translate(label.x, label.y);
      ctx.scale(pop, pop);
      ctx.globalAlpha = Math.min(1, 2 * label.life);
      ctx.strokeStyle = '#0b162c';
      ctx.strokeText(label.text, 0, 0);
      ctx.fillStyle = label.color;
      ctx.fillText(label.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawCanvasHud(c, W, H) {
    if (intro && intro.active) {
      c.fillStyle = 'rgba(255,255,255,.85)';
      c.font = '600 13px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('Tap or press any key to skip', W / 2, 26);
      badgeRects.magnet = null;
      badgeRects.stabilize = null;
      return;
    }

    // Top-left: Fuel & Turbo bars
    Draw.rrect(c, 14, 14, 134, 16, 8, 'rgba(12,26,23,.78)');
    if (fuel > 0) Draw.rrect(c, 17, 17, Math.max(5, 128 * fuel / 100), 10, 5, fuel <= 25 ? '#ff6b81' : '#2fc48d');
    c.fillStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.font = '700 11px system-ui, sans-serif';
    c.fillText(fuel <= 25 ? 'FUEL LOW' : 'FUEL', 16, 42);

    Draw.rrect(c, 14, 48, 108, 10, 5, 'rgba(12,26,23,.72)');
    if (turboCharge > 0) Draw.rrect(c, 16, 50, Math.max(4, 104 * turboCharge / 100), 6, 3, boost ? '#7be7ff' : '#f6c667');
    c.fillStyle = 'rgba(255,255,255,.82)'; c.font = '700 10px system-ui, sans-serif';
    c.fillText(boost ? 'TURBO ON' : 'TURBO', 16, 70);

    // Top-right: Speedometer dial
    const r = 34, sx = W - 48, sy = 50;
    const sp = clamp(Math.abs(sled.vx) / 940, 0, 1);
    const speedKmh = Math.round(Math.abs(sled.vx) / UNITS_PER_METRE * 3.6);
    Draw.circle(c, sx, sy, r + 6, 'rgba(12,26,23,.78)');
    c.lineWidth = 6; c.lineCap = 'round';
    c.strokeStyle = 'rgba(255,255,255,.18)';
    c.beginPath(); c.arc(sx, sy, r - 4, Math.PI * 0.75, Math.PI * 2.25); c.stroke();
    c.strokeStyle = boost ? '#7be7ff' : sp > 0.72 ? '#ff6b81' : '#2fc48d';
    c.beginPath(); c.arc(sx, sy, r - 4, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * sp) + 0.01); c.stroke();
    c.fillStyle = '#fff'; c.font = '800 17px system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(speedKmh, sx, sy - 2);
    c.font = '10px system-ui, sans-serif';
    c.fillText('km/h', sx, sy + 14);

    // Magnet & Stabilize status badges (top-center on wide screens, below bars on narrow portrait phones)
    const compact = W < 620;
    const narrow = W < 540;
    const gap = narrow ? 6 : 8;
    const bw = narrow ? Math.min(132, Math.floor((W - 28 - gap) / 2)) : (compact ? 116 : 148);
    const bh = 26;
    const by = narrow ? 80 : 14;
    const mx = W / 2 - bw - gap / 2, stx = W / 2 + gap / 2;

    const magReady = magnetCharge >= 0.999 && magnetTimer <= 0;
    const magOn = magnetTimer > 0;
    badgeRects.magnet = { x: mx, y: by, w: bw, h: bh };
    c.save();
    Draw.rrect(c, mx, by, bw, bh, 14, magOn ? 'rgba(245,196,81,.26)' : magReady ? 'rgba(245,196,81,.22)' : 'rgba(12,26,23,.74)');
    c.strokeStyle = magOn || magReady ? '#ffd966' : 'rgba(255,255,255,.2)';
    c.lineWidth = magOn || magReady ? 1.8 : 1;
    c.beginPath(); c.roundRect(mx, by, bw, bh, 14); c.stroke();
    c.fillStyle = magOn || magReady ? '#ffe78a' : 'rgba(255,255,255,.78)';
    c.font = '700 11px system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const magLabel = magOn
      ? `Magnet ${magnetTimer.toFixed(1)}s`
      : magReady
        ? 'E / Tap: Magnet READY'
        : `Magnet ${Math.round(magnetCharge * 100)}%`;
    c.fillText(magLabel, mx + bw / 2, by + bh / 2);

    const stabReady = !sled.grounded && stabilizeCooldown <= 0.05;
    badgeRects.stabilize = { x: stx, y: by, w: bw, h: bh };
    Draw.rrect(c, stx, by, bw, bh, 14, stabReady ? 'rgba(66,240,194,.24)' : 'rgba(12,26,23,.74)');
    c.strokeStyle = stabReady ? '#7bf7ff' : 'rgba(255,255,255,.2)';
    c.lineWidth = stabReady ? 1.8 : 1;
    c.beginPath(); c.roundRect(stx, by, bw, bh, 14); c.stroke();
    c.fillStyle = stabReady ? '#9effec' : 'rgba(255,255,255,.72)';
    const stabLabel = stabReady
      ? 'Q / Tap: Stabilize'
      : stabilizeCooldown > 0.05
        ? `Stabilize ${Math.ceil(stabilizeCooldown)}s`
        : 'Stabilize (Air)';
    c.fillText(stabLabel, stx + bw / 2, by + bh / 2);
    c.restore();
  }

  reset();

  return {
    score,
    skipIntro() {
      if (intro && intro.active) {
        intro.t = INTRO_DURATION;
        intro.portalAlpha = 0;
        stepIntro();
      }
    },
    telemetry() {
      return {
        score: score(),
        speed: Math.round(Math.abs(sled.vx) / UNITS_PER_METRE * 3.6),
        fuel: Math.round(fuel),
        gifts: giftsCount
      };
    },
    hud() {
      const distM = outcome === 'win' ? FINISH_M : Math.min(FINISH_M, Math.floor(sled.x / UNITS_PER_METRE));
      return [
        ['Score', fmt(score())],
        ['Fuel', `${Math.ceil(fuel)}%`, fuel <= 25],
        ['Gifts', giftsCount],
        ['Distance', `${distM} / ${FINISH_M} m`],
        ['Speed', `${Math.round(Math.abs(sled.vx) / UNITS_PER_METRE * 3.6)} km/h`]
      ];
    },
    key(cmd) {
      if (cmd === 'magnet') triggerMagnet();
      else if (cmd === 'stabilize') triggerStabilize();
    },
    pointer(kind, x, y) {
      if (kind !== 'down' || x == null || y == null) return;
      const hit = r => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
      if (hit(badgeRects.magnet)) triggerMagnet();
      else if (hit(badgeRects.stabilize)) triggerStabilize();
    },
    update(dt, running) {
      const inp = Input.state;
      const simInput = { gas: inp.right ? 1 : 0, brake: inp.left ? 1 : 0, turbo: inp.turbo };
      accumulator += clamp(Number(dt) || 0, 0, 0.1);
      while (accumulator >= DT) {
        accumulator -= DT;
        clock += DT;
        if (running && phase === 'running') simulate(simInput);
        animateEffects();
      }
      if (running && phase === 'running' && !intro.active) {
        const speedKmh = Math.abs(sled.vx) / UNITS_PER_METRE * 3.6;
        const nowMs = performance.now();
        if (speedKmh >= 8 && nowMs >= nextBellAt) {
          const ratio = clamp(speedKmh / 125, 0, 1);
          Sfx.bell(ratio);
          nextBellAt = nowMs + (680 - ratio * 485) * (0.9 + Math.random() * 0.2);
        }
      }
    },
    render(c, W, H, t) {
      if (W <= 0 || H <= 0) return;
      ctx = c;
      scale = Math.min(W / 620, H / 535);
      width = W / scale;
      heightView = H / scale;

      c.save();
      c.scale(scale, scale);
      c.lineJoin = c.lineCap = 'round';

      backdrop();
      const w = width / zoom, h = heightView / zoom;
      const hit = reduced() ? 0 : impact;
      const left = sled.x - w * 0.28 + 2 * hit * Math.sin(clock * 97);
      const top = clamp(cameraY - h * 0.63, sled.y - h * 0.76, sled.y - h * 0.29)
        + hit * (5 + 3 * Math.sin(clock * 83));

      c.save();
      c.scale(zoom, zoom);
      c.translate(-left, -top);
      ground(left, top + h, w);
      if (FINISH_X > left - 360 && FINISH_X < left + w + 360) drawNorthPoleFinish();
      if (intro && intro.portalAlpha > 0) drawGiftBoxPortal();
      for (const item of pickups) {
        if (item.x < left + w + 44) {
          if (item.magnetized && magnetTimer > 0) {
            c.save();
            c.strokeStyle = item.magic ? 'rgba(66, 240, 194, 0.45)' : 'rgba(245, 196, 81, 0.48)';
            c.lineWidth = 2;
            c.setLineDash([6, 6]);
            c.beginPath();
            c.moveTo(sled.x + 12, sled.y - 22);
            c.lineTo(item.x, item.y);
            c.stroke();
            c.restore();
          }
          drawPickup(item);
        }
      }
      drawGhost(left, left + w);
      if (intro && intro.active && intro.t < 0.26) {
        const emerge = clamp((intro.t - 0.05) / 0.21, 0, 1);
        if (emerge > 0) {
          c.save();
          c.translate(sled.x, sled.y);
          c.scale(mix(0.35, 1, emerge), mix(0.35, 1, emerge));
          c.translate(-sled.x, -sled.y);
          team();
          c.restore();
        }
      } else {
        team();
      }
      effects();
      c.restore();

      // Kinetic speed streaks when surging downhill or firing Reindeer Turbo.
      const speedAbs = Math.abs(sled.vx);
      if (!reduced() && (speedAbs > 430 || boost)) {
        const intensity = clamp((speedAbs - 410) / 480 + (boost ? 0.35 : 0), 0.12, 1);
        const streakCount = boost ? 12 : 8;
        c.save();
        c.strokeStyle = boost ? `rgba(111, 227, 255, ${(0.22 * intensity).toFixed(2)})` : `rgba(244, 247, 251, ${(0.16 * intensity).toFixed(2)})`;
        c.lineWidth = boost ? 1.8 : 1.2;
        for (let i = 0; i < streakCount; i++) {
          const sx = mod(noise(i * 13) * width - clock * (720 + 260 * (i % 3)), width);
          const sy = (0.12 + 0.76 * noise(i + 41)) * heightView;
          const len = (36 + 74 * intensity) * (0.6 + 0.4 * noise(i + 9));
          c.beginPath();
          c.moveTo(sx, sy);
          c.lineTo(sx + len, sy);
          c.stroke();
        }
        c.restore();
      }

      // Snow gusts rise and fall across the mountain without altering physics (single batched draw call).
      const gust = reduced() ? 0 : (1 - Math.cos(clock * 0.55)) / 2;
      const flakes = reduced() ? 0 : 40 + Math.floor(42 * gust);
      if (flakes > 0) {
        ctx.beginPath();
        for (let i = 1; i <= flakes; i++) {
          const depth = noise(i + 325);
          const x = mod(noise(i + 28) * width - sled.x * (0.4 + depth) - clock * 14 - gust * (90 + 80 * depth), width);
          const y = mod(noise(i) * heightView + clock * (19 + 42 * depth) - cameraY * 0.4, heightView);
          const r = 0.65 + depth * 1.35;
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, TAU);
        }
        ctx.fillStyle = '#ffffff9c';
        ctx.fill();
      }

      // Peripheral hazard edge vignette for low fuel or dangerous mid-air pitch.
      const lowFuel = fuel <= 22;
      const pitchWarn = !sled.grounded && Math.abs(wrap(sled.angle)) > 0.95;
      if (phase === 'running' && (lowFuel || pitchWarn)) {
        const pulse = reduced() ? 0.24 : 0.16 + 0.14 * (0.5 + 0.5 * Math.sin(clock * 9));
        const vig = c.createRadialGradient(
          width * 0.5, heightView * 0.5, Math.min(width, heightView) * 0.34,
          width * 0.5, heightView * 0.5, Math.max(width, heightView) * 0.72
        );
        vig.addColorStop(0, 'rgba(232, 49, 75, 0)');
        vig.addColorStop(1, `rgba(232, 49, 75, ${pulse.toFixed(2)})`);
        c.fillStyle = vig;
        c.fillRect(0, 0, width, heightView);
      }

      c.restore();

      drawCanvasHud(c, W, H);
    },
    destroy() { Sfx.engine(null); }
  };
}

const FACTORIES = { climber: createClimber };

/* ==========================================================================
   7. PERSONAL BESTS
   ========================================================================== */
const Records = {
  /** Apply one finished run, updating personal bests. */
  apply(game, result) {
    const p = Profile.data;
    const score = Math.max(0, Math.round(result.score || 0));
    const record = score > (p.best[game] || 0) && score > 0;
    if (record) p.best[game] = score;
    p.bestDist = Math.max(p.bestDist || 0, Math.round(result.distance || 0));
    Profile.save();
    return { record };
  }
};

/* ==========================================================================
   12. HUB UI, GAME HOST AND HIGH SCORES
   ========================================================================== */

/** Size a canvas for the device pixel ratio and return CSS-pixel dimensions. */
function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

/* ---------- Game host: owns the ONE animation loop for whichever game is open ---------- */
const Host = (() => {
  const canvas = $('#gameCanvas'), stage = $('#stage'), overlay = $('#overlay'), hud = $('#hud'), touch = $('#touch');
  let game = null, id = null, state = 'idle', raf = 0, last = 0, clock = 0, shakeAmount = 0,
    view = { ctx: canvas.getContext('2d'), w: 800, h: 500 }, runId = '', resultTimer = 0, teleAt = 0;

  const resize = () => { if (canvas.offsetParent) view = fitCanvas(canvas); };
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);
  window.addEventListener('resize', resize);

  const hudCache = [];
  function renderHud() {
    const items = game.hud();
    const conn = Pair.connected();
    items.push(['Controller', conn ? 'Connected' : 'Not paired']);
    if (hud.childElementCount !== items.length) {
      hud.textContent = '';
      hudCache.length = 0;
      items.forEach(() => { const box = el('div', 'hud-item'); box.append(el('small'), el('b')); hud.append(box); });
    }
    for (let i = 0; i < items.length; i++) {
      const [label, value, warn] = items[i], text = String(value), w = !!warn, prev = hudCache[i];
      if (prev && prev[0] === label && prev[1] === text && prev[2] === w) continue;
      const box = hud.children[i], k = box.firstChild, v = box.lastChild;
      if (!prev || prev[0] !== label) k.textContent = label;
      if (!prev || prev[1] !== text) {
        v.textContent = text;
        if (prev && label === 'Gifts') { box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump'); }
      }
      if (!prev || prev[2] !== w) box.classList.toggle('warn', w);
      hudCache[i] = [label, text, w];
    }
  }

  function frame(t) {
    const dt = Math.min(MAX_DT, Math.max(0, (t - last) / 1000));
    last = t; clock += dt;
    Input.watchdog();
    const running = state === 'running';
    if (state !== 'paused') game.update(dt, running);
    const { ctx, w, h } = view;
    ctx.save();
    if (shakeAmount > 0.3 && !Settings.data.reduced && state !== 'paused') {
      ctx.translate(rand(-shakeAmount, shakeAmount), rand(-shakeAmount, shakeAmount));
      shakeAmount *= Math.pow(0.002, dt);
    }
    game.render(ctx, w, h, clock);
    ctx.restore();
    renderHud();
    if (t - teleAt > (Sync.usingFallback() ? 500 : 120)) { teleAt = t; Pair.telemetry(); }
    raf = requestAnimationFrame(frame);
  }
  function startLoop() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function stopLoop() { cancelAnimationFrame(raf); raf = 0; }

  function showOverlay(title, list, actions) {
    overlay.textContent = '';
    const box = el('div', 'overlay-box glass');
    box.append(el('h2', '', title));
    if (list) { const ul = el('ul'); list.forEach(line => ul.append(el('li', '', line))); box.append(ul); }
    actions.forEach(([label, cls, run]) => {
      const b = el('button', 'btn ' + cls, label);
      b.addEventListener('click', run);
      box.append(b);
    });
    overlay.append(box); overlay.hidden = false;
    const first = box.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  function destroy() {
    stopLoop(); clearTimeout(resultTimer);
    if (game) game.destroy();
    game = null; id = null; state = 'idle'; shakeAmount = 0;
    overlay.hidden = true; hud.textContent = '';
    Input.release(); Sfx.engine(null);
  }

  /** Create a fresh instance of a game inside the stage. */
  function build(gameId) {
    destroy();
    id = gameId; runId = uid();
    canvas.hidden = false;
    const coarse = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
    touch.hidden = !coarse;
    $('.pad[data-touch="left"] span').textContent = 'Brake';
    $('.pad[data-touch="right"] span').textContent = 'Gas';
    $('#playTitle').textContent = GAMES[gameId].title;
    $('#pauseBtn').textContent = 'Pause';
    $('#pairUnder').hidden = false;
    const run = runId;
    game = FACTORIES[gameId]({
      running: () => state === 'running',
      shake: n => { shakeAmount = Math.max(shakeAmount, n); },
      announce: text => { $('#announce').textContent = text; },
      finish: result => finish(run, result)
    });
    resize();
  }

  function open(gameId) {
    build(gameId);
    state = 'ready';
    showOverlay(GAMES[gameId].title, GAMES[gameId].how, [['Start Climb', 'btn-primary btn-lg', start]]);
    startLoop();
  }
  function start() {
    if (!game || state !== 'ready') return;
    Sfx.init(); Sfx.play('start');
    overlay.hidden = true; state = 'running';
    Input.release('keys');
    if (game.focus) game.focus(); else if (document.activeElement) document.activeElement.blur();
  }
  function restart() {
    if (!id) return;
    UI.close(true);
    build(id); state = 'ready'; startLoop(); start();
  }
  function pause(on) {
    if (!game || (state !== 'running' && state !== 'paused')) return;
    if (on === undefined) on = state === 'running';
    if (on === (state === 'paused')) return;
    state = on ? 'paused' : 'running';
    $('#pauseBtn').textContent = on ? 'Resume' : 'Pause';
    Input.release(); Sfx.engine(null);
    if (on) showOverlay('Paused', null, [['Resume', 'btn-primary', () => pause(false)], ['Restart', 'btn-ghost', restart], ['Home', 'btn-ghost', () => App.go('home', { quit: true })]]);
    else overlay.hidden = true;
  }

  function finish(run, result) {
    if (run !== runId || state === 'over') return;
    state = 'over';
    Input.release();
    const gameId = id;
    const reward = Records.apply(gameId, result);   // recorded immediately, shown after the action
    Pair.telemetry();
    resultTimer = setTimeout(() => showResults(gameId, result, reward), 1100);
    Hub.refresh();
  }

  function showResults(gameId, result, reward) {
    const nodes = [];
    const crest = el('div', 'result-crest');
    crest.setAttribute('aria-hidden', 'true');
    crest.innerHTML = result.win
      ? '<svg width="58" height="58" viewBox="0 0 64 64" fill="none"><circle cx="32" cy="32" r="28" fill="rgba(255,207,112,.14)" stroke="#ffcf70" stroke-width="2"/><path d="M14 42L18 22L28 31L32 16L36 31L46 22L50 42H14Z" fill="#ffcf70" stroke="#fff3cf" stroke-width="2" stroke-linejoin="round"/><rect x="14" y="45" width="36" height="5" rx="2.5" fill="#ff9438"/></svg>'
      : '<svg width="58" height="58" viewBox="0 0 64 64" fill="none"><circle cx="32" cy="32" r="28" fill="rgba(144,213,255,.12)" stroke="#7d8cc4" stroke-width="2"/><path d="M24 22H40L44 42H20L24 22Z" fill="#202b54" stroke="#cad5ee" stroke-width="2" stroke-linejoin="round"/><rect x="27" y="27" width="10" height="11" rx="2" fill="#ffd97a"/><path d="M27 18C27 14 37 14 37 18" stroke="#cad5ee" stroke-width="2.5" stroke-linecap="round"/><rect x="18" y="43" width="28" height="4" rx="2" fill="#7d8cc4"/></svg>';
    nodes.push(crest);
    if (reward.record) nodes.push(el('div', 'banner', 'New personal record!'));
    const big = el('span', 'big-score', '0');
    nodes.push(big);
    if (reward.record) nodes.push(el('p', 'personal-best', 'New personal best on this device!'));
    const stats = el('dl', 'result-stats');
    result.stats.forEach(([k, v]) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); stats.append(d); });
    nodes.push(stats);
    UI.modal({
      title: result.title, nodes, cls: result.win ? 'win' : 'lose',
      actions: [
        { label: 'Play again', cls: 'btn-primary', run: restart },
        { label: 'Home', run: () => App.go('home', { quit: true }) }
      ],
      onClose: () => showOverlay('Run complete', null, [['Play again', 'btn-primary', restart], ['Home', 'btn-ghost', () => App.go('home', { quit: true })]])
    });
    // Score count-up
    const t0 = performance.now(), dur = Settings.data.reduced ? 1 : 900;
    const tick = now => {
      const k = clamp((now - t0) / dur, 0, 1);
      big.textContent = fmt(result.score * (1 - Math.pow(1 - k, 3)));
      if (k < 1 && big.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    if (result.win || reward.record) { FX.confetti(); Sfx.play('victory'); } else { Sfx.play('gameover'); FX.snowBurst(innerWidth / 2, innerHeight * 0.3, 40); }
  }

  // Pointer input on the canvas (ability badges, intro skip)
  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => {
    if (!game || state !== 'running') return;
    if (game.skipIntro) game.skipIntro();
    if (game.pointer) { try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ } game.pointer('down', ...local(e)); }
  });
  canvas.addEventListener('pointermove', e => {
    if (game && state === 'running' && game.pointer && (e.buttons || e.pointerType === 'mouse')) game.pointer('move', ...local(e));
  });
  canvas.addEventListener('pointerup', e => { if (game && game.pointer) game.pointer('up', null); });

  return {
    open, start, restart, pause, destroy,
    get id() { return id; },
    get state() { return state; },
    get game() { return game; },
    /** Leaving the play view keeps the run paused so it can be resumed. */
    suspend() {
      if (state === 'running') pause(true);
      if (state === 'paused') { stopLoop(); Sfx.engine(null); Input.release(); return; }
      destroy();
    },
    resume(gameId) {
      if (game && id === gameId && state === 'paused') { startLoop(); requestAnimationFrame(resize); return true; }
      return false;
    }
  };
})();

/* ---------- Two-screen pairing: GAME side and CONTROLLER side ---------- */
const Pair = (() => {
  const isController = new URLSearchParams(location.search).get('mode') === 'controller';
  let peer = '', lastSeen = 0, online = false;
  const connected = () => online;

  function statusText() {
    if (!Sync.supported()) return 'Pairing unavailable in this browser';
    if (online) return isController ? 'Connected to game' : 'Controller connected';
    return isController ? 'Disconnected, retrying' : 'Waiting for controller';
  }
  function paint() {
    $$('.status').forEach(node => { node.textContent = statusText(); node.classList.toggle('on', online); });
    document.body.classList.toggle('offline', isController && !online);
    const startBtn = $('#modalRoot .pair-start-btn');
    if (startBtn) startBtn.textContent = online ? 'Start Climb' : 'Play solo';
  }
  function setOnline(value) {
    if (online === value) return;
    online = value;
    if (!value) { peer = ''; Input.release('remote'); }
    paint();
    if (!isController) UI.toast(value ? 'Controller connected' : 'Controller disconnected', value ? 'Pedals are live.' : 'All pedals released.', value ? '\uD83C\uDFAE' : '\u26A0\uFE0F');
    else vibrate(value ? 40 : [40, 60, 40]);
  }

  /* ----- Game side ----- */
  function controllerUrl() {
    return location.href.split(/[?#]/)[0] + `?mode=controller&room=${Sync.room}`;
  }
  function copy(text) {
    const fallback = () => {
      const t = el('textarea'); t.value = text; document.body.append(t); t.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { console.warn('Copy blocked', e); }
      t.remove();
      UI.toast(ok ? 'Copied' : 'Copy blocked', ok ? text : `Type it by hand: ${text}`);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => UI.toast('Copied', text), fallback);
    else fallback();
  }
  function newRoom() {
    const code = Sync.makeCode();
    try { sessionStorage.setItem('npa.room', code); } catch (e) { /* private mode */ }
    if (online) Sync.send('bye');
    setOnline(false);
    Sync.join(code);
    $$('.code').forEach(n => { n.textContent = code; });
  }
  function openPopup() {
    // A separate window keeps the game visible (hidden tabs are paused by browsers)
    const win = window.open(controllerUrl(), 'npa-controller', 'popup=yes,width=420,height=760');
    if (!win) UI.toast('Pop-up blocked', 'Use Copy link and paste it into a new window.', '\u26A0\uFE0F');
  }
  function buildPanels() {
    const panels = $$('[data-pair]');
    if (!panels.length) return;
    panels.forEach(panel => {
      panel.textContent = '';
      const row = el('div', 'code-row');
      const code = el('span', 'code', Sync.room);
      const copyBtn = el('button', 'btn btn-ghost btn-small', 'Copy code');
      const openBtn = el('button', 'btn btn-gold btn-small', 'Open controller');
      const linkBtn = el('button', 'btn btn-ghost btn-small', 'Copy link');
      const newBtn = el('button', 'btn btn-ghost btn-small', 'New code');
      copyBtn.addEventListener('click', () => copy(Sync.room));
      linkBtn.addEventListener('click', () => copy(controllerUrl()));
      newBtn.addEventListener('click', newRoom);
      openBtn.addEventListener('click', openPopup);
      row.append(code, copyBtn, openBtn, linkBtn, newBtn);
      panel.append(el('h2', '', 'Two-screen controller'),
        el('p', '', 'Step 1: Connect a second window as a gamepad & telemetry screen, or play solo right here.'),
        row, el('p', 'status'));
    });
    paint();
  }

  function onGameMessage(msg) {
    const { type, payload = {}, from } = msg;
    if (type === 'hello') {
      if (peer && peer !== from && online) { Sync.send('busy', { to: from }); return; }
      peer = from; lastSeen = performance.now();
      Sync.send('welcome', { to: from });
      setOnline(true); telemetry();
      return;
    }
    if (from !== peer) return;                   // ignore anyone who has not paired
    lastSeen = performance.now();
    if (type === 'input') Input.remote(payload);
    else if (type === 'bye') setOnline(false);
    else if (type === 'command') command(payload.name);
  }
  function command(name) {
    const playing = App.view === 'play' && Host.id;
    if (!playing) { if (name === 'start' || name === 'restart') App.play('climber'); return; }
    if (name === 'restart') { UI.close(true); Host.restart(); }
    else if (name === 'pause') Host.pause();
    else if (name === 'start') {
      if (Host.state === 'ready') Host.start();
      else if (Host.state === 'paused') Host.pause(false);
      else if (Host.state === 'over') Host.restart();
    }
  }
  function telemetry() {
    if (isController || !online) return;
    const labels = { idle: 'At the arcade hub', ready: 'Ready: press Start', running: 'Racing', paused: 'Paused', over: 'Run over: press Restart' };
    const data = Host.game && App.view === 'play' ? Host.game.telemetry() : { score: 0, speed: 0, fuel: 0, gifts: 0 };
    const name = Host.id && App.view === 'play' ? GAMES[Host.id].title : '';
    Sync.send('telemetry', { ...data, status: name ? `${name}: ${labels[Host.state]}` : labels.idle });
  }

  /* ----- Controller side ----- */
  const held = { left: false, right: false, turbo: false };
  let tried = 0, inputTimer = 0;

  const sendInput = () => Sync.send('input', held);
  function press(key, down) {
    if (held[key] === down) return;
    held[key] = down;
    $(`.pedal[data-ctl="${key}"]`).classList.toggle('down', down);
    if (down) vibrate(18);
    sendInput();
    // While anything is held, repeat it so the game's watchdog stays satisfied
    clearInterval(inputTimer); inputTimer = 0;
    if (held.left || held.right || held.turbo) inputTimer = setInterval(sendInput, 200);
  }
  const releaseAll = () => Object.keys(held).forEach(k => press(k, false));

  function connect(code) {
    releaseAll();
    if (online) Sync.send('bye');
    setOnline(false);
    Sync.join(code); tried = performance.now();
    Store.set('npa.lastRoom', code);
    $('#ctlHelp').textContent = `Looking for room ${code}...`;
    Sync.send('hello');
  }
  function onControllerMessage(msg) {
    const { type, payload = {} } = msg;
    if ((type === 'welcome' || type === 'busy') && payload.to !== Sync.id) return;
    if (type === 'busy') { $('#ctlHelp').textContent = 'That room already has a controller.'; return; }
    if (type === 'bye') { setOnline(false); return; }
    if (type === 'welcome') { lastSeen = performance.now(); setOnline(true); $('#ctlHelp').textContent = ''; }
    if (type === 'telemetry' && online) {
      lastSeen = performance.now();
      $('#tScore').textContent = fmt(num(payload.score));
      $('#tSpeed').textContent = num(payload.speed);
      $('#tFuel').textContent = num(payload.fuel) + '%';
      $('#tFuelBar').style.width = clamp(num(payload.fuel), 0, 100) + '%';
      $('#tGifts').textContent = num(payload.gifts);
      $('#tStatus').textContent = String(payload.status || '').slice(0, 60);
    }
  }
  function initController() {
    document.body.classList.add('controller-mode', 'offline');
    Sync.on(onControllerMessage);
    const input = $('#ctlCode');
    input.addEventListener('input', () => { input.value = Sync.cleanCode(input.value); });
    $('#ctlForm').addEventListener('submit', e => {
      e.preventDefault(); Sfx.init();
      const code = Sync.cleanCode(input.value);
      if (code.length !== 4) { $('#ctlHelp').textContent = 'Enter the 4-character code shown on the game screen.'; return; }
      connect(code);
    });
    $$('.pedal').forEach(b => {
      const key = b.dataset.ctl;
      b.addEventListener('pointerdown', e => {
        e.preventDefault(); Sfx.init();
        try { b.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
        press(key, true);
      });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => b.addEventListener(n, () => press(key, false)));
      b.addEventListener('contextmenu', e => e.preventDefault());
    });
    $$('[data-cmd]').forEach(b => b.addEventListener('click', () => { vibrate(25); Sync.send('command', { name: b.dataset.cmd }); }));
    const keymap = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ' ': 'turbo', ArrowUp: 'turbo' };
    document.addEventListener('keydown', e => {
      if (e.target === input) return;
      const key = keymap[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (key) { e.preventDefault(); press(key, true); }
      else if (e.key.toLowerCase() === 'r') Sync.send('command', { name: 'restart' });
    });
    document.addEventListener('keyup', e => {
      const key = keymap[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (key) press(key, false);
    });
    // Never leave a pedal stuck
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
    window.addEventListener('pagehide', () => { releaseAll(); Sync.send('bye'); });

    const fromUrl = Sync.cleanCode(new URLSearchParams(location.search).get('room'));
    const code = fromUrl.length === 4 ? fromUrl : Sync.cleanCode(Store.get('npa.lastRoom', ''));
    if (code.length === 4) { input.value = code; connect(code); }
    else $('#ctlHelp').textContent = 'Enter the room code from the game screen.';
    if (!Sync.supported()) $('#ctlHelp').textContent = 'This browser blocks tab-to-tab messaging. Use the on-screen or keyboard controls in the game.';

    // Heartbeat and automatic reconnection
    setInterval(() => {
      if (!Sync.room) return;
      if (online && performance.now() - lastSeen > 3500) { releaseAll(); setOnline(false); tried = performance.now(); }
      Sync.send('hello');
      if (!online && performance.now() - tried > 5000) {
        $('#ctlHelp').textContent = location.protocol === 'file:'
          ? 'No reply yet. Check the code, and open both screens in the same browser. If this browser isolates file:// pages, try Chrome or Edge, or serve the folder with a local web server.'
          : 'No reply yet. Check the code and keep the game open in another window of this same browser.';
      }
    }, 1000);
    paint();
  }

  function initGame() {
    let code = '';
    try { code = Sync.cleanCode(sessionStorage.getItem('npa.room')); } catch (e) { /* private mode */ }
    if (code.length !== 4) code = Sync.makeCode();
    try { sessionStorage.setItem('npa.room', code); } catch (e) { /* private mode */ }
    Sync.join(code);
    Sync.on(onGameMessage);
    buildPanels();
    setInterval(() => {
      if (online && performance.now() - lastSeen > 3500) setOnline(false);
      telemetry();             // keeps the link alive while no game is animating
    }, 1000);
    window.addEventListener('pagehide', () => Sync.send('bye'));
  }

  return { isController, connected, telemetry, openPopup, copyLink: () => copy(controllerUrl()), paint, init: () => (isController ? initController() : initGame()) };
})();

/* ---------- Snow globe hero: the signature piece of the hub ---------- */
const Globe = (() => {
  const canvas = $('#globe');
  const flakes = Array.from({ length: 140 }, () => ({ x: rand(-1, 1), y: rand(-1, 1), vx: 0, vy: 0, r: rand(0.8, 2.6), s: rand(0.04, 0.12) }));
  let raf = 0, last = 0, t = 0, wobble = 0;

  function shake() {
    Sfx.init(); Sfx.play('shake'); vibrate(40);
    wobble = 1;
    flakes.forEach(f => { f.vx = rand(-1.4, 1.4); f.vy = rand(-1.8, 0.6); });
  }
  canvas.addEventListener('click', shake);
  canvas.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); shake(); } });

  function draw(dt) {
    const { ctx: c, w, h } = fitCanvas(canvas);
    c.clearRect(0, 0, w, h);
    const R = Math.min(w * 0.46, h * 0.42), cx = w / 2, cy = R + 12;
    c.save();
    c.translate(cx, cy + R); c.rotate(Math.sin(t * 22) * 0.035 * wobble); c.translate(-cx, -(cy + R));
    wobble = Math.max(0, wobble - dt * 1.4);

    Draw.circle(c, cx, cy, R + 14, 'rgba(143,211,255,.08)');
    c.save();
    c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.clip();
    c.translate(cx - R, cy - R);
    const d = R * 2;
    Draw.sky(c, d, d, t);
    const look = Backdrop.look();
    const snow = (front) => flakes.forEach(f => { if ((f.r > 1.6) === front) Draw.circle(c, R + f.x * R - look.x * (front ? 18 : 4), R + f.y * R, f.r * u * (front ? 1 : 0.6), `rgba(255,255,255,${front ? 0.95 : 0.55})`); });
    const u = R / 100;
    c.save(); c.translate(look.x * 8, look.y * 4);
    Draw.circle(c, d * 0.73, d * 0.23, R * 0.1, '#fff3cf');
    Draw.mountains(c, d, d * 0.76, d * 0.34, d * 0.5, d * 0.08, '#283666', '#8c9cc4');
    c.restore();
    snow(false);                                         // far flakes fall behind the village
    c.save(); c.translate(-look.x * 7, 0);
    Draw.circle(c, d * 0.25, d * 1.18, R * 0.86, '#a9bbe0');
    Draw.circle(c, d * 0.76, d * 1.2, R * 0.9, '#d4dff5');
    // Workshop with glowing windows
    const hx = d * 0.5, hy = d * 0.79;
    Draw.rrect(c, hx - 30 * u, hy - 34 * u, 60 * u, 40 * u, 3 * u, '#4a3242');
    Draw.poly(c, [[hx - 40 * u, hy - 31 * u], [hx, hy - 66 * u], [hx + 40 * u, hy - 31 * u]], '#dde6fa');
    Draw.rrect(c, hx + 14 * u, hy - 66 * u, 9 * u, 18 * u, u, '#2b1e30');
    Draw.rrect(c, hx - 7 * u, hy - 16 * u, 14 * u, 22 * u, 6 * u, '#251722');
    const glow = 0.75 + Math.sin(t * 3) * 0.25;
    c.globalAlpha = glow;
    [-23, 12].forEach(dx => Draw.rrect(c, hx + dx * u, hy - 24 * u, 11 * u, 11 * u, 2 * u, '#ffcf70'));
    c.globalAlpha = 1;
    for (let i = 0; i < 3; i++) Draw.circle(c, hx + 19 * u + Math.sin(t + i * 2) * 4 * u, hy - 74 * u - ((t * 9 + i * 12) % 34) * u, (3 + i) * u, 'rgba(230,238,255,.28)');
    Draw.pine(c, d * 0.19, d * 0.83, 58 * u, true);
    Draw.pine(c, d * 0.3, d * 0.79, 36 * u, true);
    Draw.pine(c, d * 0.82, d * 0.84, 64 * u, true);
    Draw.snowman(c, d * 0.69, d * 0.82, 13 * u);
    Draw.gift(c, d * 0.4, d * 0.855, 13 * u, '#2fc48d');
    c.restore();
    // Santa's sleigh circles: smaller and fainter on the far side of the globe
    const a = t * 0.45, sx = d * 0.5 + Math.cos(a) * R * 0.6, sy = d * 0.3 + Math.sin(a * 2) * R * 0.09;
    const depth = 0.8 + Math.sin(a) * 0.3;
    c.save(); c.translate(sx, sy); c.scale((Math.sin(a) > 0 ? -1 : 1) * R / 420 * depth, R / 420 * depth);
    c.translate(-55, 0); Draw.team(c, t, 2, t * 9, 0.8); Draw.sleigh(c, t);
    c.restore();
    // Snow: gravity pulls flakes back down after a shake
    for (const f of flakes) {
      f.vx *= 1 - 1.3 * dt; f.vy += (f.s * 3 - f.vy * 1.6) * dt;
      f.x += (f.vx + Math.sin(t + f.r * 7) * 0.02) * dt; f.y += (f.vy + f.s) * dt;
      if (f.y > 1) { f.y = -1; f.x = rand(-1, 1); f.vy = 0; }
      if (f.x > 1) f.x = -1; if (f.x < -1) f.x = 1;
    }
    snow(true);
    // Curved glass: darker rim and a soft reflection give the sphere volume
    const glass = c.createRadialGradient(R * 0.7, R * 0.6, R * 0.2, R, R, R);
    glass.addColorStop(0, 'rgba(255,255,255,.08)'); glass.addColorStop(0.72, 'rgba(120,170,255,0)'); glass.addColorStop(1, 'rgba(18, 23, 53, .55)');
    c.fillStyle = glass; c.fillRect(0, 0, d, d);
    c.restore();
    // Glass: bright rim and two soft highlights
    const rim = c.createRadialGradient(cx, cy, R * 0.8, cx, cy, R);
    rim.addColorStop(0, 'rgba(255,255,255,0)'); rim.addColorStop(1, 'rgba(210,245,235,.28)');
    Draw.circle(c, cx, cy, R, rim);
    c.strokeStyle = 'rgba(230,255,248,.65)'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.stroke();
    Draw.oval(c, cx - R * 0.55, cy - R * 0.45, R * 0.11, R * 0.24, 0.75, 'rgba(255,255,255,.5)');
    Draw.oval(c, cx - R * 0.33, cy - R * 0.72, R * 0.1, R * 0.055, -0.5, 'rgba(255,255,255,.75)');
    // Candy-striped base
    const by = cy + R * 0.84;
    const foot = () => { c.beginPath(); c.moveTo(cx - R * 0.68, by); c.quadraticCurveTo(cx, by + R * 0.12, cx + R * 0.68, by); c.lineTo(cx + R * 0.84, by + R * 0.38); c.quadraticCurveTo(cx, by + R * 0.56, cx - R * 0.84, by + R * 0.38); c.closePath(); };
    c.save(); foot(); c.clip();
    c.fillStyle = '#f7f3ea'; c.fillRect(cx - R, by - 10, R * 2, R * 0.7);
    for (let i = -8; i < 9; i++) Draw.poly(c, [[cx + i * R * 0.2, by - 10], [cx + i * R * 0.2 + R * 0.1, by - 10], [cx + i * R * 0.2 - R * 0.14, by + R * 0.62], [cx + i * R * 0.2 - R * 0.24, by + R * 0.62]], '#c8322f');
    const side = c.createLinearGradient(cx - R * 0.84, 0, cx + R * 0.84, 0);
    side.addColorStop(0, 'rgba(40,0,0,.45)'); side.addColorStop(0.35, 'rgba(255,255,255,.12)'); side.addColorStop(1, 'rgba(40,0,0,.5)');
    c.fillStyle = side; c.fillRect(cx - R, by - 10, R * 2, R * 0.7);
    c.restore();
    c.lineCap = 'round'; c.strokeStyle = '#b92c2a'; c.lineWidth = R * 0.07;
    c.beginPath(); c.moveTo(cx - R * 0.68, by); c.quadraticCurveTo(cx, by + R * 0.12, cx + R * 0.68, by); c.stroke();
    c.beginPath(); c.moveTo(cx - R * 0.84, by + R * 0.38); c.quadraticCurveTo(cx, by + R * 0.56, cx + R * 0.84, by + R * 0.38); c.stroke();
    Draw.rrect(c, cx - R * 0.34, by + R * 0.13, R * 0.68, R * 0.18, 5, '#f6c667');
    c.fillStyle = '#3a2000'; c.font = `700 ${R * 0.1}px Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('North Pole', cx, by + R * 0.215);
    c.restore();
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(MAX_DT, (now - last) / 1000);
    last = now; t += Settings.data.reduced ? dt * 0.15 : dt;
    draw(dt);
  }
  return {
    start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; }
  };
})();

/* ---------- Hub UI: cards and profile ---------- */
const Hub = (() => {
  /** Card artwork, drawn once on a canvas. */
  function art(canvas, id) {
    if (!canvas.offsetParent) return;
    const { ctx: c, w, h } = fitCanvas(canvas);
    Draw.world(c, w, h, 2, id.length * 70, 0.94);
    const s = Math.min(w / 320, h / 160);
    c.beginPath(); c.moveTo(0, h); c.lineTo(0, h * 0.78);
    c.bezierCurveTo(w * 0.25, h * 0.62, w * 0.4, h * 0.96, w * 0.62, h * 0.74);
    c.bezierCurveTo(w * 0.8, h * 0.56, w * 0.9, h * 0.7, w, h * 0.6); c.lineTo(w, h); c.closePath();
    c.fillStyle = Draw.shade(c, 0, h * 0.6, 0, h, ['#dce7fc', '#8fa2cc']); c.fill();
    Draw.pine(c, w * 0.12, h * 0.76, 62 * s, true); Draw.pine(c, w * 0.88, h * 0.68, 80 * s, true);
    const k = Math.min(1.4 * s, w / 340);
    c.save(); c.translate(w * 0.22, h * 0.64); c.rotate(-0.1); c.scale(k, k);
    Draw.team(c, 1.4, 4, 2.1, 0.3); Draw.sleigh(c, 1.4); c.restore();
    Draw.snowfall(c, w, h, 3);
  }

  function buildCards() {
    $$('[data-cards]').forEach(grid => {
      GAME_IDS.forEach((id, i) => {
        const g = GAMES[id];
        const card = el('article', 'game-card' + (g.featured ? ' featured' : ''));
        card.style.setProperty('--i', i);
        const wrap = el('div', 'card-art');
        const canvas = el('canvas'); canvas.dataset.art = id; canvas.setAttribute('aria-hidden', 'true');
        wrap.append(canvas);
        const body = el('div', 'card-body');
        const meta = el('div', 'meta');
        const diff = el('span', '', `${['Easy', 'Medium', 'Hard'][g.difficulty - 1]} `);
        const dots = el('span', 'diff', '\u25CF'.repeat(g.difficulty) + '\u25CB'.repeat(3 - g.difficulty));
        dots.setAttribute('aria-hidden', 'true'); diff.append(dots);
        const best = el('span', '', 'Best score '); const value = el('b', '', '0'); value.dataset.best = id; best.append(value);
        meta.append(diff, best);
        const play = el('button', 'btn ' + (g.featured ? 'btn-primary btn-lg' : 'btn-ghost'), 'Play');
        play.dataset.play = id; play.setAttribute('aria-label', `Play ${g.title}`);
        body.append(el('span', 'badge', g.featured ? `Featured: ${g.badge.toLowerCase()}` : g.badge), el('h3', '', g.title), el('p', '', g.desc), meta, play);
        const icon = el('canvas', 'card-icon'); icon.width = icon.height = 160; icon.setAttribute('aria-hidden', 'true');
        const ic = icon.getContext('2d'); ic.scale(1.6, 1.6); Draw.star(ic, 50, 50, 42, '#f6c667');
        const gloss = el('span', 'gloss'); gloss.setAttribute('aria-hidden', 'true'); gloss.append(el('i', 'shine'));
        card.append(wrap, body, icon, gloss);
        grid.append(card);
      });
    });
    let timer = 0;
    window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(drawArt, 150); });
  }
  function drawArt() { $$('canvas[data-art]').forEach(c => art(c, c.dataset.art)); }

  /** Update text in place; nothing is rebuilt. */
  function refresh() {
    const p = Profile.data;
    $$('[data-best]').forEach(n => { n.textContent = fmt(p.best[n.dataset.best] || 0); });

    const resume = $('#resumePill');
    if (resume) {
      resume.hidden = !(Host.id && Host.state === 'paused');
      if (!resume.hidden) resume.textContent = `Resume your ${GAMES[Host.id].title} run`;
    }
  }

  return { buildCards, drawArt, refresh };
})();

/* ---------- App router ---------- */
/* ---------- 3D backdrop: mountain layers that shift with pointer and scroll ---------- */
/* ---------- Diorama pieces: clay-like houses, canes and baubles ---------- */
const Scene = {
  glow(c, x, y, r, colour) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colour); g.addColorStop(1, 'rgba(255,190,90,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  },
  bauble(c, x, y, r, colour) {
    Draw.oval(c, x + r * 0.2, y + r * 0.95, r, r * 0.26, 0, 'rgba(20,60,50,.25)');
    Draw.circle(c, x, y, r, colour);
    const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(0.35, 'rgba(255,255,255,.08)'); g.addColorStop(1, 'rgba(30,10,0,.45)');
    Draw.circle(c, x, y, r, g);
  },
  cane(c, x, y, s) {
    const path = () => { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - s); c.arc(x + s * 0.2, y - s, s * 0.2, Math.PI, 0); };
    c.lineCap = 'round'; c.lineWidth = s * 0.12; c.strokeStyle = '#f4f1e8'; path(); c.stroke();
    c.lineCap = 'butt'; c.strokeStyle = '#c8322f'; c.setLineDash([s * 0.12, s * 0.12]); path(); c.stroke(); c.setLineDash([]);
  },
  lantern(c, x, y, s) {
    Scene.glow(c, x, y - s * 0.92, s * 0.95, 'rgba(255, 175, 80, .38)');
    Scene.glow(c, x, y + s * 0.04, s * 0.9, 'rgba(255, 175, 80, .32)');
    Draw.oval(c, x, y + s * 0.04, s * 0.55, s * 0.11, 0, 'rgba(255, 207, 112, .28)');
    c.fillStyle = '#1d2240';
    c.fillRect(x - s * 0.04, y - s * 0.85, s * 0.08, s * 0.85);
    Draw.rrect(c, x - s * 0.13, y - s * 1.02, s * 0.26, s * 0.2, 3, '#1d2240');
    Draw.rrect(c, x - s * 0.08, y - s * 0.98, s * 0.16, s * 0.13, 2, '#ffcf70');
  },
  /** Alpine twilight lodge with dark timber, curved snow blanket, eave fairy lights, chimney smoke and warm windows. */
  house(c, x, y, s, wall, roof) {
    const half = s * 0.56, eave = y - s * 0.68, peak = y - s * 1.34;
    Scene.glow(c, x, y - s * 0.12, s * 1.45, 'rgba(255, 175, 80, .38)');
    // Subtle chimney smoke wisps
    for (let i = 0; i < 3; i++) {
      Draw.circle(c, x + half * 0.5 + i * s * 0.07, peak - s * (0.04 + i * 0.14), s * (0.06 + i * 0.035), `rgba(210, 222, 248, ${0.24 - i * 0.06})`);
    }
    Draw.rrect(c, x + half * 0.38, peak + s * 0.08, s * 0.18, s * 0.34, 3, roof);
    Draw.oval(c, x + half * 0.38 + s * 0.09, peak + s * 0.07, s * 0.14, s * 0.08, 0, '#d7e2f8');
    Draw.rrect(c, x - half, eave, half * 2, y - eave, 3, wall);
    c.fillStyle = 'rgba(15, 18, 42, .32)'; c.fillRect(x + half * 0.5, eave, half * 0.5, y - eave);
    Draw.poly(c, [[x - half, eave + 1], [x, peak + s * 0.08], [x + half, eave + 1]], wall);
    c.lineJoin = 'round'; c.lineCap = 'round';
    Draw.line(c, [[x - half - s * 0.12, eave + s * 0.07], [x, peak], [x + half + s * 0.12, eave + s * 0.07]], roof, s * 0.16);
    // Thick curved snow blanket over steeply pitched roof
    c.beginPath();
    c.moveTo(x - half - s * 0.15, eave + s * 0.03);
    c.quadraticCurveTo(x - half * 0.45, peak + s * 0.18, x, peak - s * 0.11);
    c.quadraticCurveTo(x + half * 0.45, peak + s * 0.18, x + half + s * 0.15, eave + s * 0.03);
    c.quadraticCurveTo(x + half * 0.35, eave - s * 0.06, x, peak + s * 0.06);
    c.quadraticCurveTo(x - half * 0.35, eave - s * 0.06, x - half - s * 0.15, eave + s * 0.03);
    c.closePath();
    c.fillStyle = '#dfe8fa'; c.fill();
    // Row of tiny glowing golden eave fairy lights along roofline
    for (let i = -4; i <= 4; i++) {
      const t = i / 4;
      const lx = x + t * (half + s * 0.08);
      const ly = eave + s * 0.06 - (1 - Math.abs(t)) * (eave - peak);
      Scene.glow(c, lx, ly, s * 0.08, 'rgba(255, 217, 122, .45)');
      Draw.circle(c, lx, ly, Math.max(1.4, s * 0.025), '#ffd97a');
    }
    const win = (wx, wy, ww, wh) => {
      Scene.glow(c, wx + ww / 2, wy + wh / 2, ww * 1.9, 'rgba(255, 195, 95, .52)');
      Draw.rrect(c, wx, wy, ww, wh, ww * 0.16, '#ffcf70');
      c.fillStyle = wall; c.fillRect(wx + ww / 2 - 1, wy, 2, wh); c.fillRect(wx, wy + wh / 2 - 1, ww, 2);
    };
    win(x - half * 0.72, eave + s * 0.14, s * 0.22, s * 0.22); win(x + half * 0.32, eave + s * 0.14, s * 0.22, s * 0.22);
    win(x - s * 0.1, eave - s * 0.24, s * 0.2, s * 0.2);
    Draw.rrect(c, x - s * 0.11, y - s * 0.34, s * 0.22, s * 0.34, s * 0.1, '#261822');
    Draw.circle(c, x + s * 0.05, y - s * 0.16, s * 0.018, '#ffd97a');
    Draw.oval(c, x, y, half * 1.35, s * 0.1, 0, '#d7e2f8');
  }
};

const Backdrop = (() => {
  const sky = $('.sky');
  if (!sky) return { start() {}, sync() {}, look: () => ({ x: 0, y: 0 }) };
  const root = el('div'); root.id = 'bg3d'; root.setAttribute('aria-hidden', 'true');
  sky.append(root);
  let px = 0, py = 0, tx = 0, ty = 0, last = 0, raf = 0, layers = [], key = '';
  const PAD = 80;

  /** Each depth layer is painted once per screen size, then only moved.
      Canvases cover just the strip they draw on (from `top` down), which keeps compositing cheap. */
  function build(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const make = (depth, from, paint) => {
      const top = Math.round(h * from), height = h - top + PAD;
      const off = el('canvas'); off.width = (w + PAD * 2) * dpr; off.height = height * dpr;
      const c = off.getContext('2d'); c.scale(dpr, dpr); c.translate(PAD, -top); paint(c);
      off.style.cssText = `position:absolute;left:${-PAD}px;top:${top}px;width:${w + PAD * 2}px;height:${height}px`;
      root.append(off);
      return { depth, off };
    };
    const W = w + PAD, k = clamp(w / 1280, 0.55, 1.25);
    const snowBank = (c, base, amp, phase, top, bottom) => {
      const y = x => h * base + Math.sin(x * 0.006 + phase) * amp;
      c.beginPath(); c.moveTo(-PAD, h + PAD);
      for (let x = -PAD; x <= W; x += 12) c.lineTo(x, y(x));
      c.lineTo(W, h + PAD); c.closePath();
      c.fillStyle = Draw.shade(c, 0, h * base - amp, 0, h, [top, bottom]); c.fill();
      return y;
    };
    root.textContent = '';
    layers = [
      make(12, 0.28, c => {                                 // towering craggy alpine peaks + valley haze
        const peaks = [[-0.02, 0.46, 0.34], [0.16, 0.56, 0.28], [0.38, 0.62, 0.22], [0.62, 0.48, 0.24], [0.84, 0.34, 0.32], [1.03, 0.28, 0.35]];
        peaks.forEach(([fx, fy, sw]) => {
          const px = w * fx, py = h * fy, hw = w * sw;
          Draw.poly(c, [[px - hw, h * 0.92], [px, py], [px + hw * 0.15, h * 0.92]], '#354073');
          Draw.poly(c, [[px, py], [px + hw, h * 0.92], [px + hw * 0.12, h * 0.92]], '#202b54');
          Draw.poly(c, [[px - hw * 0.34, py + (h * 0.92 - py) * 0.32], [px, py], [px + hw * 0.08, py + (h * 0.92 - py) * 0.28], [px - hw * 0.12, py + (h * 0.92 - py) * 0.26]], '#f2b379');
          Draw.poly(c, [[px - hw * 0.22, py + (h * 0.92 - py) * 0.2], [px, py], [px - hw * 0.05, py + (h * 0.92 - py) * 0.16]], '#ffe0b0');
          Draw.poly(c, [[px, py], [px + hw * 0.34, py + (h * 0.92 - py) * 0.32], [px + hw * 0.08, py + (h * 0.92 - py) * 0.28]], '#2c3a6e');
        });
        c.fillStyle = Draw.shade(c, 0, h * 0.58, 0, h * 0.92, ['rgba(70,74,120,0)', 'rgba(38,48,88,.85)']);
        c.fillRect(-PAD, h * 0.58, W + PAD, h * 0.38);
        snowBank(c, 0.89, 10, 1, '#586796', '#263058');
      }),
      make(28, 0.44, c => {                                  // mid alpine village & cobalt snowdrifts
        const y = snowBank(c, 0.9, 12, 3, '#6e7fa8', '#293763');
        const spot = f => w * f;
        [[0.04, 155], [0.11, 105], [0.24, 128], [0.36, 94], [0.45, 118], [0.61, 98], [0.73, 138], [0.86, 105], [0.96, 162]]
          .forEach(([f, s]) => Draw.pine(c, spot(f), y(spot(f)) + 8, s * k, false));
        Scene.house(c, spot(0.17), y(spot(0.17)) + 6, 86 * k, '#3a2b3d', '#1d2240');
        Scene.house(c, spot(0.51), y(spot(0.51)) + 8, 68 * k, '#483244', '#1d2240');
        Scene.house(c, spot(0.79), y(spot(0.79)) + 6, 98 * k, '#2e263d', '#1d2240');
        [0.29, 0.65].forEach(f => Scene.lantern(c, spot(f), y(spot(f)) + 4, 54 * k));
      }),
      make(56, 0.32, c => {                                 // foreground: tall cobalt spruces & warm lantern post
        const y = snowBank(c, 0.965, 8, 5, '#d4dff5', '#43568a');
        [[-0.01, 320], [0.06, 220], [0.93, 230], [1.01, 340]].forEach(([f, s]) => Draw.pine(c, w * f, y(w * f) + 14, s * k, true));
        Scene.lantern(c, w * 0.24, y(w * 0.24) + 6, 68 * k);
        [[0.12, 16, '#e85a6f'], [0.145, 11, '#ffcf70'], [0.885, 17, '#ffcf70'], [0.91, 11, '#e85a6f']]
          .forEach(([f, r, col]) => Scene.bauble(c, w * f, y(w * f) + 2, r * k, col));
        Draw.gift(c, w * 0.355, y(w * 0.355) - 8 * k, 26 * k, '#b23a36', '#ffcf70');
        Draw.snowman(c, w * 0.655, y(w * 0.655) - 14 * k, 22 * k);
      })
    ];
  }
  /** Layers are separate canvases, so depth costs only a CSS transform: no repainting. */
  let placed = '';
  const snowEl = $('#snow');
  const coarseHover = matchMedia('(hover: none)');
  function move() {
    const w = innerWidth, h = innerHeight;
    if (key !== `${w}x${h}`) { key = `${w}x${h}`; build(w, h); placed = ''; }
    const sc = Math.min(window.scrollY, 600) / 600;
    const now = `${px.toFixed(3)},${py.toFixed(3)},${sc.toFixed(3)}`;
    if (now === placed) return;
    placed = now;
    if (snowEl) snowEl.style.transform = `translate3d(${Math.round(px * 90)}px, 0, 0)`;
    for (const l of layers) l.off.style.transform = `translate3d(${Math.round(-px * l.depth)}px, ${Math.round(-py * l.depth * 0.35 - sc * l.depth * 0.4)}px, 0)`;
  }
  function frame(now) {
    if (document.hidden || document.body.classList.contains('playing')) { raf = 0; last = 0; return; }
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(MAX_DT, (now - last) / 1000) : 0.016;
    last = now;
    const still = Settings.data.reduced;
    if (coarseHover.matches) { tx = Math.sin(now / 3800) * 0.35; ty = Math.cos(now / 5200) * 0.2; }
    const k = 1 - Math.exp(-4.8 * dt);
    px += ((still ? 0 : tx) - px) * k; py += ((still ? 0 : ty) - py) * k;
    move();
  }
  addEventListener('pointermove', e => { tx = e.clientX / innerWidth - 0.5; ty = e.clientY / innerHeight - 0.5; }, { passive: true });

  // Tapping open sky or snow releases a little flurry
  addEventListener('pointerdown', e => {
    if (document.body.classList.contains('playing') || e.target.closest('button, a, input, label, canvas, .glass, .game-card, .modal, header')) return;
    FX.snowBurst(e.clientX, e.clientY, 34);
  });

  // Cards lean toward the pointer in 3D
  let tilted = null;
  document.addEventListener('pointermove', e => {
    const card = e.pointerType === 'mouse' && !Settings.data.reduced && e.target.closest ? e.target.closest('.game-card') : null;
    if (tilted && tilted !== card) tilted.style.transform = '';
    tilted = card;
    if (!card) return;
    const r = card.getBoundingClientRect(), max = card.classList.contains('featured') ? 5 : 9;
    const shine = card.querySelector('.shine');
    if (shine) shine.style.transform = `translate3d(${e.clientX - r.left}px, ${e.clientY - r.top}px, 1px)`;
    const rx = (0.5 - (e.clientY - r.top) / r.height) * max, ry = ((e.clientX - r.left) / r.width - 0.5) * max;
    card.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-6px)`;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { if (tilted) tilted.style.transform = ''; });

  function sync() {
    if (!raf && !document.hidden && !document.body.classList.contains('playing')) {
      raf = requestAnimationFrame(frame);
    }
  }
  return { start: sync, sync, look: () => ({ x: px, y: py }) };
})();

/* ---------- Hero: title tilt and a sleigh that flies from the distance ---------- */
const Hero = (() => {
  const hero = $('.hero'), title = $('#heroTitle');
  if (!hero || !title) return { start() {}, sync() {} };
  const canvas = el('canvas'); canvas.id = 'heroFly'; canvas.setAttribute('aria-hidden', 'true');
  canvas.style.opacity = 0;
  hero.prepend(canvas);
  // A small canvas is painted and then moved and scaled with CSS, which is far cheaper than a full-size one
  const CW = 560, CH = 200;
  canvas.width = CW; canvas.height = CH;
  const c = canvas.getContext('2d');
  let start = 0, raf = 0, tilt = '', visible = false;
  function frame(now) {
    if (document.hidden || document.body.classList.contains('playing')) { raf = 0; return; }
    raf = requestAnimationFrame(frame);
    if (!hero.offsetParent) return;
    const still = Settings.data.reduced, look = Backdrop.look();
    const next = still ? '' : `perspective(700px) rotateY(${(look.x * 12).toFixed(1)}deg) rotateX(${(-look.y * 10).toFixed(1)}deg)`;
    if (next !== tilt) { tilt = next; title.style.transform = next; }
    if (!start) start = now;
    const p = ((now - start) / 1000 % 10) / 5.5;       // 5.5 s flight, then a rest
    if (still || p > 1) { if (visible) { canvas.style.opacity = 0; visible = false; } return; }
    const w = hero.clientWidth, h = hero.clientHeight, t = now / 1000, near = p * p;
    const x = lerp(w * 0.82, -w * 0.16, p), y = lerp(h * 0.12, h * 0.8, near) - Math.sin(p * Math.PI) * h * 0.12;
    const k = (0.14 + near * 0.95) * clamp(w / 1000, 0.55, 1);
    c.clearRect(0, 0, CW, CH);
    c.save(); c.translate(330, 130);
    for (let i = 1; i < 16; i++) Draw.circle(c, 60 + i * 11 + Math.sin(t * 7 + i) * 4, -i * 4 + Math.cos(t * 9 + i) * 3, 4 - i * 0.22, `rgba(255,224,150,${0.75 - i * 0.045})`);
    c.scale(-1, 1);                                      // mirrored: flying toward the left
    Draw.team(c, t, 4, t * 9, 0.95); Draw.sleigh(c, t);
    c.restore();
    canvas.style.opacity = Math.min(1, p * 6, (1 - p) * 5);
    visible = true;
    canvas.style.transform = `translate3d(${x - 330}px, ${y - 130}px, 0) rotate(-9deg) scale(${k})`;
  }
  function sync() {
    if (!raf && !document.hidden && !document.body.classList.contains('playing')) {
      raf = requestAnimationFrame(frame);
    }
  }
  return { start: sync, sync };
})();

/* ---------- "Merry Christmas" written in fairy lights across the sky ---------- */
const Words = (() => {
  const sky = $('.sky');
  if (!sky) return { start() {}, sync() {} };
  const canvas = el('canvas'); canvas.id = 'merry'; canvas.setAttribute('aria-hidden', 'true');
  sky.append(canvas);
  const c = canvas.getContext('2d');
  const COLOURS = ['#fff4dc', '#ffcf70', '#ff944d', '#e85a6f'];
  const sprites = COLOURS.map(colour => {          // glowing bulb, painted once
    const s = el('canvas'); s.width = s.height = 32; const g = s.getContext('2d');
    const halo = g.createRadialGradient(16, 16, 2, 16, 16, 16);
    halo.addColorStop(0, colour + 'aa'); halo.addColorStop(1, colour + '00');
    g.fillStyle = halo; g.fillRect(0, 0, 32, 32);
    Draw.circle(g, 16, 16, 6, colour); Draw.circle(g, 14, 14, 2, '#fff');
    return s;
  });
  let dots = [], W = 0, H = 0, step = 6, key = '', top = 0, last = 0, raf = 0, wave = null, lastOp = '', lastLift = -1, drawnStatic = false;
  const mouse = { x: -999, y: -999 };

  function build() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5), narrow = innerWidth < 600;
    W = innerWidth; H = narrow ? 108 : 135;
    const topbar = $('.topbar');
    top = (topbar ? topbar.offsetHeight : 0) + 8;
    canvas.width = W * dpr; canvas.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    canvas.style.cssText = `position:absolute;left:0;top:${top}px;width:${W}px;height:${H}px`;
    const size = narrow ? Math.min(46, W * 0.13) : Math.min(104, W * 0.084);
    const lines = narrow ? ['Merry', 'Christmas'] : ['Merry Christmas'];
    const off = el('canvas'); off.width = W; off.height = H;
    const o = off.getContext('2d');
    o.font = `italic 700 ${size}px Georgia, "Times New Roman", serif`;
    o.textAlign = 'center'; o.textBaseline = 'middle'; o.fillStyle = '#000';
    lines.forEach((line, i) => o.fillText(line, W / 2, H / 2 + (i - (lines.length - 1) / 2) * size * 1.02));
    const data = o.getImageData(0, 0, W, H).data;
    step = Math.max(4.4, size / 17);
    dots = [];
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
      if (data[((y | 0) * W + (x | 0)) * 4 + 3] < 128) continue;
      const n = Math.random();
      dots.push({ hx: x, hy: y, x: rand(0, W), y: rand(-40, H + 40), vx: 0, vy: 0, seed: rand(0, TAU), k: n < 0.66 ? 0 : n < 0.82 ? 1 : n < 0.91 ? 2 : 3 });
    }
    drawnStatic = false;
  }

  function frame(now) {
    if (document.hidden || document.body.classList.contains('playing')) { raf = 0; return; }
    raf = requestAnimationFrame(frame);
    if (now - last < 33) return;
    last = now;
    if (key !== `${innerWidth}`) { key = `${innerWidth}`; build(); }
    const home = App.view === 'home';
    const op = home ? '1' : '0.2';
    if (op !== lastOp) { lastOp = op; canvas.style.opacity = op; }
    const lift = home ? Math.min(window.scrollY, 400) : 0;
    if (lift !== lastLift) { lastLift = lift; canvas.style.transform = `translateY(${-lift}px)`; }
    if (lift > top + H) return;
    const still = Settings.data.reduced;
    if (still && drawnStatic) return;
    if (!still) drawnStatic = false;
    const t = now / 1000;
    const mx = mouse.x, my = mouse.y - top + lift;
    const age = wave ? (now - wave.at) / 1000 : 9;
    c.clearRect(0, 0, W, H);
    for (const d of dots) {
      let size = step * 2.9;
      if (still) { d.x = d.hx; d.y = d.hy; }
      else {
        d.vx += (d.hx - d.x) * 0.055; d.vy += (d.hy - d.y) * 0.055;
        const dx = d.x - mx, dy = d.y - my, dist = Math.hypot(dx, dy);
        if (dist < 70 && dist > 0.1) { const push = (70 - dist) / 70 * 7; d.vx += dx / dist * push; d.vy += dy / dist * push; }
        d.vx *= 0.8; d.vy *= 0.8; d.x += d.vx; d.y += d.vy;
        if (age < 1.2) {                            // a ring of light runs through the letters
          const off = Math.abs(Math.hypot(d.hx - wave.x, d.hy - wave.y) - age * 900);
          if (off < 60) { size *= 1 + (60 - off) / 60 * 1.1; d.vy -= (60 - off) / 60 * 1.6; }
        }
        size *= 0.88 + 0.12 * Math.sin(t * 3 + d.seed);
      }
      c.drawImage(sprites[d.k], d.x - size / 2, d.y - size / 2, size, size);
    }
    if (still) drawnStatic = true;
  }

  // Sparkle trail that follows the pointer over open sky, and a ripple on every tap
  let trail = 0;
  addEventListener('pointermove', e => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (performance.now() - trail < 70 || document.body.classList.contains('playing') || Settings.data.reduced || !e.target.closest) return;
    if (e.target.closest('button, a, input, label, canvas, .glass, .game-card, .modal, header')) return;
    trail = performance.now(); FX.sparkle(e.clientX, e.clientY);
  }, { passive: true });
  addEventListener('pointerdown', e => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    wave = { x: e.clientX, y: e.clientY - top, at: performance.now() };
    if (document.body.classList.contains('playing') || e.target.closest('button, a, input, label, canvas, .glass, .game-card, .modal, header')) return;
    // The village answers too: tap a house and presents pop out of it
    const house = [0.17, 0.52, 0.79].find(f => Math.abs(e.clientX - innerWidth * f) < 60 && e.clientY > innerHeight - 200);
    if (house !== undefined) { FX.presents(e.clientX, e.clientY - 40); Sfx.play('gold'); }
    else Sfx.play('pop');
  });
  addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') mouse.x = mouse.y = -999; });
  document.addEventListener('pointerleave', () => { mouse.x = mouse.y = -999; });
  function sync() {
    if (!raf && !document.hidden && !document.body.classList.contains('playing')) {
      raf = requestAnimationFrame(frame);
    }
  }
  return { start: sync, sync };
})();

const App = (() => {
  let view = 'home';
  const NAV = ['home', 'settings'];

  function show(name, opts) {
    if (view === 'play' && name !== 'play') { if (opts.quit) Host.destroy(); else Host.suspend(); }
    view = name;
    $$('.view').forEach(v => {
      const on = v.dataset.view === name;
      v.classList.toggle('is-active', on);
      v.classList.remove('entering');
      if (on) {
        $$('.stagger', v).forEach((n, i) => n.style.setProperty('--i', i));
        void v.offsetWidth;
        v.classList.add('entering');
        setTimeout(() => v.classList.remove('entering'), 1000);
      }
    });
    $$('.nav button').forEach(b => {
      if (b.dataset.nav === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    document.body.classList.toggle('playing', name === 'play');
    if (name !== 'play') { Backdrop.sync(); Hero.sync(); Words.sync(); }
    window.scrollTo(0, 0);
    if (name === 'home') Globe.start(); else Globe.stop();
    Hub.refresh();
    if (name === 'home') Hub.drawArt();
    Pair.telemetry();
  }

  function go(name, opts = {}) {
    UI.close(true);
    if (name === view && name !== 'play') { window.scrollTo({ top: 0, behavior: Settings.data.reduced ? 'auto' : 'smooth' }); return; }
    if (view === 'play' && Host.state === 'running') Host.pause(true);
    Transition.run(() => {
      show(name, opts);
      const h = $(`.view[data-view="${name}"] h1`);
      if (h && name !== 'play') { h.tabIndex = -1; h.focus({ preventScroll: true }); }
      if (opts.after) opts.after();
    });
  }

  let soloChosen = false;
  function play(gameId, opts = {}) {
    if (!FACTORIES[gameId]) return;
    if (!opts.direct && !Pair.connected() && !soloChosen && !(Host.id === gameId && Host.state === 'paused')) {
      const msg = el('p', '', 'Pair a second window as your wireless gamepad + live telemetry screen before you climb, or jump straight into solo play.');
      const meta = el('div', 'pair-modal-meta');
      const code = el('span', 'code', Sync.room);
      const status = el('p', 'status');
      meta.append(code, status);
      UI.modal({
        title: 'Connect controller first?',
        nodes: [msg, meta],
        actions: [
          { label: 'Open controller', cls: 'btn-gold', keepOpen: true, run: () => Pair.openPopup() },
          { label: 'Play solo', cls: 'btn-primary pair-start-btn', run: () => {
            if (!Pair.connected()) soloChosen = true;
            play(gameId, { direct: true });
          } },
          { label: 'Cancel', cls: 'btn-ghost' }
        ]
      });
      Pair.paint();
      return;
    }
    UI.close(true);
    Transition.run(() => {
      show('play', {});
      if (!Host.resume(gameId)) Host.open(gameId);
    });
  }
  return { go, play, show, NAV, get view() { return view; } };
})();

/* ==========================================================================
   13. SETTINGS AND ACCESSIBILITY
   ========================================================================== */
const SettingsUI = (() => {
  function apply() {
    const s = Settings.data;
    document.documentElement.classList.toggle('reduced', s.reduced);
    $$('[data-setting]').forEach(input => {
      const key = input.dataset.setting;
      if (input.type === 'checkbox') input.checked = !!s[key]; else input.value = s[key];
    });
    $$('[data-out]').forEach(n => { n.textContent = `${s[n.dataset.out]}%`; });
    const any = s.sound || s.music;
    const toggle = $('#soundToggle');
    toggle.textContent = any ? (s.music ? 'Music on' : 'Sound on') : 'Muted';
    toggle.setAttribute('aria-pressed', String(any));
    Sfx.apply();
  }
  function init() {
    $$('[data-setting]').forEach(input => {
      input.addEventListener('input', () => {
        Settings.data[input.dataset.setting] = input.type === 'checkbox' ? input.checked : Number(input.value);
        Settings.save(); Sfx.init(); apply();
      });
      input.addEventListener('change', () => { Sfx.play('click'); vibrate(20); });
    });
    // Header toggle cycles: sound effects, effects + music, muted
    $('#soundToggle').addEventListener('click', () => {
      const s = Settings.data;
      if (s.sound && !s.music) s.music = true;
      else if (s.sound || s.music) { s.sound = false; s.music = false; }
      else s.sound = true;
      Settings.save(); Sfx.init(); apply(); Sfx.play('click');
    });
    $('#resetAll').addEventListener('click', () => UI.modal({
      title: 'Reset all progress?',
      nodes: [el('p', '', 'This erases your personal best and ghost run on this device. It cannot be undone.')],
      actions: [
        { label: 'Keep my progress' },
        { label: 'Erase everything', cls: 'btn-danger', run: () => {
          Host.destroy();
          Profile.reset();
          climberSessionGhost = null;
          try { localStorage.removeItem(CLIMBER_GHOST_KEY); } catch {}
          Hub.refresh();
          UI.toast('Progress reset', 'A fresh sleigh awaits.');
        } }
      ]
    }));
    apply();
  }
  return { init, apply };
})();

/* ==========================================================================
   BOOTSTRAP
   ========================================================================== */
function decorate() {
  const lights = $('#lights'), colors = ['#ff5a72', '#f6c667', '#2fc48d', '#8fd3ff'];
  const count = clamp(Math.floor(innerWidth / 46), 8, 36);
  for (let i = 0; i < count; i++) {
    const bulb = el('i');
    bulb.style.setProperty('--c', colors[i % 4]);
    bulb.style.setProperty('--d', `${(i % 6) * -0.4}s`);
    lights.append(bulb);
  }
  const snow = $('#snow');
  for (let i = 0; i < (innerWidth < 700 ? 24 : 48); i++) {
    const f = el('i', 'flake'), size = rand(2, 5);
    Object.assign(f.style, { left: rand(0, 100) + '%', width: size + 'px', height: size + 'px', opacity: rand(0.25, 0.8), animationDuration: rand(9, 22) + 's', animationDelay: -rand(0, 22) + 's' });
    f.style.setProperty('--drift', rand(-60, 60) + 'px');
    snow.append(f);
  }
}

function bindGlobal() {
  // Unlock background music & SFX on the very first gesture anywhere
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => Sfx.init(), { once: true, capture: true }));
  // One delegated listener covers every navigation and play button
  document.addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]'), play = e.target.closest('[data-play]');
    if (e.target.closest('button')) { Sfx.init(); if (!e.target.closest('.pedal, .pad')) Sfx.play('click'); }
    if (play) App.play(play.dataset.play);
    else if (nav) App.go(nav.dataset.nav);
  });
  $('#exploreBtn').addEventListener('click', () => $('#homeGames').scrollIntoView({ behavior: Settings.data.reduced ? 'auto' : 'smooth' }));
  $('#resumePill').addEventListener('click', () => App.play(Host.id));
  $('#pauseBtn').addEventListener('click', () => Host.pause());
  $('#restartBtn').addEventListener('click', () => Host.restart());
  $('#howBtn').addEventListener('click', () => {
    if (!Host.id) return;
    const wasRunning = Host.state === 'running';
    if (wasRunning) Host.pause(true);
    const ul = el('ul');
    GAMES[Host.id].how.forEach(line => ul.append(el('li', '', line)));
    UI.modal({ title: 'How to play', nodes: [ul], actions: [{ label: 'Got it', cls: 'btn-primary', run: () => wasRunning && Host.pause(false) }], onClose: () => wasRunning && Host.pause(false) });
  });

  // Touch pads
  $$('.pad').forEach(pad => {
    const key = pad.dataset.touch;
    const set = down => { Input.set('touch', key, down); pad.classList.toggle('down', down); };
    pad.addEventListener('pointerdown', e => {
      e.preventDefault(); Sfx.init();
      try { pad.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
      if (Host.game && Host.game.skipIntro && Host.state === 'running') Host.game.skipIntro();
      set(true); vibrate(12);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => pad.addEventListener(n, () => set(false)));
    pad.addEventListener('contextmenu', e => e.preventDefault());
  });

  // Keyboard
  const keymap = { arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', ' ': 'turbo', arrowup: 'turbo', w: 'turbo' };
  document.addEventListener('keydown', e => {
    if (App.view !== 'play' || UI.isOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.matches('input, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'r') { Host.restart(); return; }
    if (k === 'p' || k === 'escape') { Host.pause(); return; }
    if (Host.state !== 'running') return;
    if ((k === ' ' || k === 'enter') && e.target.matches('button') && e.target.closest('.play-bar')) return;
    if (Host.game.skipIntro) Host.game.skipIntro();
    if (k === 'e' || k === 'm' || k === 'q' || k === 'shift') {
      e.preventDefault();
      if (!e.repeat && Host.game.key) Host.game.key(k === 'e' || k === 'm' ? 'magnet' : 'stabilize');
      return;
    }
    if (keymap[k]) { e.preventDefault(); Input.set('keys', keymap[k], true); }
  });
  document.addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    if (keymap[k]) Input.set('keys', keymap[k], false);
  });

  // Releasing controls when focus or visibility changes prevents stuck pedals
  window.addEventListener('blur', () => { Input.release('keys'); Input.release('touch'); });
  document.addEventListener('visibilitychange', () => {
    Sfx.pauseBg(document.hidden);
    if (document.hidden) {
      if (App.view === 'play') Host.pause(true);
    } else {
      Backdrop.sync(); Hero.sync(); Words.sync();
    }
  });

  // Another tab changed the saved profile: stay in step
  window.addEventListener('storage', e => { if (e.key === 'npa.profile.v1') { Profile.reload(); Hub.refresh(); } });
}

/* Opening screen: drifting 3D ice rocks with warp transition */
function runIntro(onDone) {
  const elNode = document.createElement('div');
  elNode.id = 'intro';
  elNode.innerHTML = '<canvas aria-hidden="true"></canvas><svg class="intro-crest" aria-hidden="true" width="76" height="44" viewBox="0 0 76 44" fill="none"><path d="M6 38L24 12L35 26L46 6L70 38H6Z" fill="#202b54" stroke="#ffcf70" stroke-width="2" stroke-linejoin="round"/><path d="M24 12L31 21L21 23L16 30L24 12Z" fill="#f2b379"/><path d="M46 6L55 21L47 19L41 25L39 18L46 6Z" fill="#ffe7b8"/><circle cx="38" cy="4" r="2.2" fill="#ffcf70"/></svg><h2><span>North Pole</span><span>Climber</span></h2><p>Two screens, one sleigh under one twilight alpine sky.</p><button type="button" id="introStart">Start game</button><button type="button" class="intro-skip" id="introSkip">Skip intro</button><small>Turn your sound on for the best experience</small>';
  document.body.appendChild(elNode);
  const c = elNode.querySelector('canvas'), g = c.getContext('2d');
  const calm = Settings.data.reduced || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const R = (a, b) => a + Math.random() * (b - a);
  const make = star => ({
    x: R(-1, 1), y: R(-1, 1), z: R(0.1, 1), star, a: R(0, 7), s: R(-0.6, 0.6),
    p: Array.from({ length: 6 }, (_, i) => [i + R(-0.3, 0.3), R(0.5, 1)])
  });
  const items = Array.from({ length: 220 }, (_, i) => make(i > 65));
  const facets = ['#ffcf70', '#eba168', '#7d8cc4', '#3f4f88', '#25315e', '#4d5d99'];
  let w = 0, h = 0, mx = 0, my = 0, warp = 0, last = 0, done = false, entering = false;
  const finishIntro = () => {
    if (done) return;
    done = true;
    elNode.remove();
    onDone();
  };
  elNode.addEventListener('pointermove', e => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });
  function frame(ms) {
    if (done) return;
    requestAnimationFrame(frame);
    if (document.hidden) { last = ms; return; }
    const dt = last ? Math.min(0.05, (ms - last) / 1000) : 0.016;
    last = ms;
    if (w !== innerWidth || h !== innerHeight) { w = c.width = innerWidth; h = c.height = innerHeight; }
    else g.clearRect(0, 0, w, h);
    const speed = calm ? 0 : 0.04 + warp;
    for (const it of items) {
      it.z -= speed * dt;
      it.a += it.s * dt * (calm ? 0 : 1);
      if (it.z < 0.08) Object.assign(it, make(it.star), { z: 1 });
      const x = w / 2 + (it.x - mx * 0.15) * w * 0.45 / it.z;
      const y = h / 2 + (it.y - my * 0.15) * h * 0.45 / it.z;
      g.globalAlpha = Math.min(1, (1 - it.z) * 2.2);
      if (it.star) {
        g.strokeStyle = '#ffe7b8'; g.lineWidth = 1.6; g.lineCap = 'round';
        g.beginPath(); g.moveTo(x, y);
        g.lineTo(x + (x - w / 2) * warp * 0.12, y + (y - h / 2) * warp * 0.12 + 0.1);
        g.stroke();
        continue;
      }
      const r = 10 / it.z;
      const pts = it.p.map(([a, k]) => [x + Math.cos(a + it.a) * r * k, y + Math.sin(a + it.a) * r * k]);
      for (let i = 0; i < 6; i++) {
        const p = pts[i], q = pts[(i + 1) % 6];
        g.fillStyle = facets[i];
        g.beginPath(); g.moveTo(x, y); g.lineTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.fill();
      }
    }
    g.globalAlpha = 1;
  }
  requestAnimationFrame(frame);
  elNode.querySelector('#introStart').addEventListener('click', () => {
    if (entering) return;
    entering = true;
    Sfx.init(); Sfx.play('start');
    warp = calm ? 0 : 2.5;
    elNode.classList.add('gone');
    setTimeout(finishIntro, calm ? 150 : 1050);
  });
  elNode.querySelector('#introSkip').addEventListener('click', () => { Sfx.init(); Sfx.play('click'); finishIntro(); });
}

function init() {
  decorate();
  if (Pair.isController) {
    document.documentElement.classList.toggle('reduced', Settings.data.reduced);
    App.show('controller', {});
    Pair.init();
    return;
  }
  Hub.buildCards();
  SettingsUI.init();
  bindGlobal();
  Pair.init();
  App.show('home', {});
  if (!Store.available()) UI.toast('Saving is blocked', 'Progress will last only until you close this tab.', '\u26A0\uFE0F');
  // ?mode=game jumps straight to the two-screen climber
  const startHomeMotion = () => { Backdrop.start(); Hero.start(); Words.start(); Globe.start(); };
  if (new URLSearchParams(location.search).get('mode') === 'game') {
    startHomeMotion();
    App.play('climber', { direct: true });
  } else {
    Globe.stop();
    runIntro(startHomeMotion);
  }
}

init();
})();
