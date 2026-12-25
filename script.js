/* ==========================================================================
   NORTH POLE ARCADE: THE CHRISTMAS GAMEVERSE
   Vanilla ES6+. One classic script so it runs straight from file://.

   Modules:
    1. Configuration and utilities      8. Snowball Pop
    2. Storage and player profile       9. Ornament Memory
    3. Two-screen sync                 10. XP, achievements, rewards
    4. Page transitions                11. Leaderboard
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
    how: ['Right arrow or D: gas. Left arrow or A: brake and reverse.', 'Space, W or Up: turbo (burns fuel faster).', 'In the air, gas tips the nose up and brake tips it down. Land on your runners for a flip bonus.', 'Grab gifts and fuel cans. Smash pine trees for points.', 'Reach the workshop at 800 m. R restarts, P pauses.']
  },
  catcher: {
    title: 'Gift Catcher', badge: 'Arcade catch', difficulty: 2,
    desc: 'Slide the sleigh, catch the falling gifts and dodge the coal. Chains build your combo.',
    how: ['Move with arrows, A and D, mouse or finger. Space gives a speed boost.', 'Gift: 10 points. Golden gift: 50. Coal: minus 30.', 'Every 5 catches in a row raises the multiplier, up to x5.', 'A missed gift chips away at your streak. You have 60 seconds.']
  },
  snowball: {
    title: 'Snowball Pop', badge: 'Reflex', difficulty: 2,
    desc: 'Hit the snowmen and ornaments before they melt away. Never hit the coal.',
    how: ['Tap or click targets. Keyboard: arrows move the aim, Space throws.', 'Snowman: 10. Ornament: 15. Golden star: 50.', 'Coal (marked with an X) costs 30 points and breaks your streak.', 'Every 5 hits in a row raises the multiplier. 60 seconds on the clock.']
  },
  memory: {
    title: 'Ornament Memory', badge: 'Puzzle', difficulty: 1,
    desc: 'Flip the cards and pair up eight festive ornaments in as few moves as you can.',
    how: ['Flip two cards. Matching pairs stay open.', 'Keyboard: arrows move between cards, Enter or Space flips.', 'Fewer moves and a faster time give a higher score.']
  }
};
const GAME_IDS = Object.keys(GAMES);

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

const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
const num = (v, d = 0) => (Number.isFinite(v) && v >= 0 ? v : d);

const Profile = (() => {
  const KEY = 'npa.profile.v1';
  const blank = () => ({
    name: 'Elf ' + Math.floor(rand(100, 999)), xp: 0, coins: 0, played: 0,
    games: {}, best: { climber: 0, catcher: 0, snowball: 0, memory: 0 }, bestTime: 0,
    totalGifts: 0, achievements: {}, daily: { date: '', progress: 0, done: false }, rewarded: []
  });
  /** Merge saved data over defaults and reject bad types. */
  const load = () => {
    const base = blank();
    const saved = Store.get(KEY, null);
    if (!saved || typeof saved !== 'object') { Store.set(KEY, base); return base; }
    const p = Object.assign(base, saved);
    p.name = cleanName(p.name) || 'Elf';
    ['xp', 'coins', 'played', 'totalGifts', 'bestTime'].forEach(k => { p[k] = num(p[k]); });
    p.best = Object.assign({ climber: 0, catcher: 0, snowball: 0, memory: 0 }, p.best);
    p.games = p.games || {}; p.achievements = p.achievements || {};
    p.rewarded = Array.isArray(p.rewarded) ? p.rewarded : [];
    p.daily = p.daily || { date: '', progress: 0, done: false };
    return p;
  };
  let data = load();
  return {
    get data() { return data; },
    save() { Store.set(KEY, data); },
    reload() { data = load(); },
    reset() { const name = data.name; data = blank(); data.name = name; this.save(); },
    level(xp = data.xp) { return 1 + Math.floor(Math.sqrt(xp / 120)); },
    levelFloor(level) { return 120 * (level - 1) * (level - 1); }
  };
})();

const Settings = (() => {
  const KEY = 'npa.settings.v1';
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const data = Object.assign(
    { sound: true, music: false, volume: 70, sfx: 80, reduced: !!prefersReduced, vibration: true, sensitivity: 100 },
    Store.get(KEY, {})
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
  let ac = null, master, fxGain, musicGain, musicTimer = null, step = 0, nextTime = 0, engine = null;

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
    musicGain.gain.value = s.music ? 0.35 : 0;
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

  /* An original 32-step loop (bell melody over a soft bass). 0 = rest. */
  const MELODY = [784,0,988,880,784,0,587,0, 659,0,784,0,880,784,659,0, 698,0,880,0,1047,988,880,0, 784,659,587,0,659,0,523,0];
  const BASS = [131,110,87,98];
  function startMusic() {
    nextTime = ac.currentTime + 0.1; step = 0;
    musicTimer = setInterval(() => {                       // look-ahead scheduler
      while (nextTime < ac.currentTime + 0.3) {
        const when = nextTime - ac.currentTime;
        const n = MELODY[step % 32];
        if (n) tone(n, 0.45, 'sine', 0.22, when, 0, musicGain);
        if (step % 4 === 0) tone(BASS[Math.floor(step / 8) % 4] * (step % 8 ? 1.5 : 1), 0.5, 'triangle', 0.25, when, 0, musicGain);
        nextTime += 0.23; step++;
      }
    }, 100);
  }
  function stopMusic() { clearInterval(musicTimer); musicTimer = null; }

  return {
    init, apply,
    play(name) { if (ac && Settings.data.sound && sounds[name]) sounds[name](); },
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
   Snow curtain: rise (250ms), swap views while covered, leave (250ms).
   ========================================================================== */
const Transition = (() => {
  const curtain = $('#curtain');
  const main = $('#main');
  let busy = false, queued = null;
  const wait = ms => new Promise(r => setTimeout(r, ms));

  async function run(swap) {
    if (busy) { queued = swap; return; }          // latest click wins
    busy = true;
    if (Settings.data.reduced) {                  // reduced motion: quick fade
      main.classList.add('fading'); await wait(120);
      swap(); main.classList.remove('fading');
    } else {
      curtain.classList.remove('run');
      curtain.style.transform = 'translateY(105%)';
      void curtain.offsetWidth;                   // force the start position
      curtain.classList.add('run');
      curtain.style.transform = 'translateY(0)';
      await wait(260);
      swap();
      curtain.style.transform = 'translateY(-110%)';
      await wait(260);
      curtain.classList.remove('run');
    }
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
    parts = parts.filter(p => (p.life -= dt) > 0 && p.y < innerHeight + 20);
    for (const p of parts) {
      p.vy += p.g * dt; p.vx *= 1 - 0.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.spin * dt;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.globalAlpha = Math.min(1, p.life); ctx.fillStyle = p.c;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, TAU); ctx.fill(); }
      else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    raf = parts.length ? requestAnimationFrame(frame) : 0;   // loop stops when idle
    if (!raf) ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
  function add(list) {
    parts = parts.concat(list).slice(-400);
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
      b.addEventListener('click', () => { close(true); if (a.run) a.run(); });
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
    g.addColorStop(0, '#070d26'); g.addColorStop(0.6, '#14275a'); g.addColorStop(1, '#2b4a86');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    // Twinkling stars at pseudo-random but stable positions
    for (let i = 0; i < 60; i++) {
      c.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(t * 0.9 + i));
      c.fillStyle = '#fff';
      c.fillRect((i * 137.5) % w, (i * 71.3) % (h * 0.6), 2, 2);
    }
    // Aurora ribbons: two sine waves stroked with a soft wide line
    c.lineCap = 'round';
    [['#2fe0a5', 0.18, 0], ['#6b8dff', 0.14, 2]].forEach(([col, y, off]) => {
      c.strokeStyle = col;
      [46, 24, 9].forEach(lw => {
        c.globalAlpha = 0.07; c.lineWidth = lw; c.beginPath();
        for (let x = -20; x <= w + 20; x += 24) {
          const yy = h * y + Math.sin(x * 0.008 + t * 0.35 + off) * 26 + Math.sin(x * 0.021 - t * 0.2) * 10;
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
  pine(c, x, y, s, lit) {
    c.fillStyle = '#5a3a26'; c.fillRect(x - s * 0.08, y - s * 0.22, s * 0.16, s * 0.24);
    for (let i = 0; i < 3; i++) {
      const by = y - s * (0.18 + i * 0.25), hw = s * (0.42 - i * 0.09);
      Draw.poly(c, [[x - hw, by], [x, by - s * 0.42], [x + hw, by]], ['#146b52', '#178262', '#1c9670'][i]);
      Draw.poly(c, [[x, by - s * 0.42], [x + hw, by], [x, by]], 'rgba(3,30,35,.32)');
      Draw.poly(c, [[x - hw * 0.34, by - s * 0.28], [x, by - s * 0.42], [x + hw * 0.34, by - s * 0.28]], '#eaf4ff');
      if (lit) Draw.circle(c, x + (i % 2 ? -1 : 1) * hw * 0.35, by - s * 0.08, s * 0.035, ['#f6c667', '#ff6b81', '#8fd3ff'][i]);
    }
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
    Draw.rrect(c, x - r * 0.44, y - r * 1.0, r * 0.88, r * 0.14, r * 0.05, '#1c2447');
    Draw.rrect(c, x - r * 0.28, y - r * 1.34, r * 0.56, r * 0.38, r * 0.05, '#1c2447');
    Draw.circle(c, x - r * 0.15, y - r * 0.48, r * 0.055, '#1c2447');
    Draw.circle(c, x + r * 0.15, y - r * 0.48, r * 0.055, '#1c2447');
    Draw.poly(c, [[x, y - r * 0.4], [x + r * 0.36, y - r * 0.31], [x, y - r * 0.27]], '#f08a2c');
    Draw.rrect(c, x - r * 0.42, y - r * 0.08, r * 0.84, r * 0.17, r * 0.08, '#d13b57');
    Draw.circle(c, x, y + r * 0.3, r * 0.06, '#1c2447');
    Draw.circle(c, x, y + r * 0.54, r * 0.06, '#1c2447');
  },
  ornament(c, x, y, r, color) {
    Draw.rrect(c, x - r * 0.22, y - r * 1.16, r * 0.44, r * 0.3, r * 0.06, '#f6c667');
    Draw.circle(c, x, y, r, color);
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = r * 0.12;
    c.beginPath(); c.moveTo(x - r * 0.95, y); c.quadraticCurveTo(x, y + r * 0.42, x + r * 0.95, y); c.stroke();
    Draw.circle(c, x - r * 0.36, y - r * 0.4, r * 0.2, 'rgba(255,255,255,.65)');
  },
  coal(c, x, y, r) {
    Draw.poly(c, [[x - r, y], [x - r * 0.55, y - r * 0.8], [x + r * 0.35, y - r], [x + r, y - r * 0.2], [x + r * 0.7, y + r * 0.8], [x - r * 0.5, y + r * 0.9]], '#20242f');
    c.strokeStyle = '#ff5a72'; c.lineWidth = r * 0.2; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - r * 0.35, y - r * 0.35); c.lineTo(x + r * 0.35, y + r * 0.35);
    c.moveTo(x + r * 0.35, y - r * 0.35); c.lineTo(x - r * 0.35, y + r * 0.35); c.stroke();
  },
  fuel(c, x, y, s) {
    Draw.rrect(c, x - s * 0.38, y - s * 0.45, s * 0.76, s * 0.9, s * 0.12, '#2fc48d');
    Draw.rrect(c, x - s * 0.2, y - s * 0.62, s * 0.4, s * 0.18, s * 0.05, '#f6c667');
    c.fillStyle = '#06301f'; c.font = `800 ${s * 0.3}px system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('FUEL', x, y + s * 0.02);
  },
  /** Santa's head, facing right. */
  santa(c, x, y, s) {
    Draw.circle(c, x, y, s * 0.42, '#f3c4a0');
    Draw.circle(c, x + s * 0.12, y + s * 0.3, s * 0.36, '#fff');
    Draw.circle(c, x - s * 0.14, y + s * 0.26, s * 0.26, '#fff');
    Draw.circle(c, x + s * 0.2, y - s * 0.06, s * 0.05, '#1c2447');
    Draw.circle(c, x + s * 0.4, y + s * 0.06, s * 0.1, '#e89b7d');
    Draw.poly(c, [[x - s * 0.46, y - s * 0.24], [x - s * 0.62, y - s * 0.82], [x + s * 0.4, y - s * 0.26]], '#d13b57');
    Draw.rrect(c, x - s * 0.5, y - s * 0.36, s * 0.96, s * 0.18, s * 0.09, '#fff');
    Draw.circle(c, x - s * 0.63, y - s * 0.82, s * 0.13, '#fff');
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

  /** Level team used where there is no terrain (catcher and snow globe). Leader is drawn first. */
  team(c, t, count, gait, fly) {
    for (let i = count - 1; i >= 0; i--) {
      const x = 84 + i * 46, y = 31 - i * 3 + Math.sin(t * 5 + i) * 1.5 * fly;
      Draw.line(c, [[27, -12], [x * 0.55, -3], [x + 16, y - 36]], '#c4213d', 1.6);
      c.save(); c.translate(x, y); Draw.reindeer(c, gait + i * 1.3, t, fly, i % 2 === 1); c.restore();
    }
  },

  /** Sky with aurora curtains and a shaded moon. */
  night(c, w, h, t) {
    Draw.sky(c, w, h, t);
    c.save(); c.globalCompositeOperation = 'lighter';
    for (let x = 0; x < w; x += 14) {
      const k = Math.sin(x * 0.011 + t * 0.5) + Math.sin(x * 0.027 - t * 0.33);
      const y = h * 0.12 + Math.sin(x * 0.006 + t * 0.25) * h * 0.06;
      c.fillStyle = `rgba(${k > 0 ? '50,230,165' : '105,135,255'},${0.018 + Math.abs(k) * 0.016})`;
      c.fillRect(x, y, 9, h * (0.14 + 0.07 * k));
    }
    c.restore();
    const mx = w * 0.82, my = h * 0.17, r = clamp(h * 0.06, 16, 34);
    const halo = c.createRadialGradient(mx, my, r, mx, my, r * 4);
    halo.addColorStop(0, 'rgba(255,240,200,.3)'); halo.addColorStop(1, 'rgba(255,240,200,0)');
    c.fillStyle = halo; c.fillRect(mx - r * 4, my - r * 4, r * 8, r * 8);
    const ball = c.createRadialGradient(mx - r * 0.35, my - r * 0.35, r * 0.1, mx, my, r);
    ball.addColorStop(0, '#fffdf0'); ball.addColorStop(1, '#d9ca9c');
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
    Draw.oval(c, x + s * 0.6, y + 2, s, s * 0.14, 0, 'rgba(10,20,55,.3)');
    Draw.poly(c, [[x, y], [x + s, y], [x + s, y - s * 0.6], [x + s / 2, y - s], [x, y - s * 0.6]], '#8d3b40');
    Draw.poly(c, [[x + s, y], [x + s + d, y - lift], [x + s + d, y - s * 0.6 - lift], [x + s, y - s * 0.6]], '#5c252d');
    Draw.poly(c, [[x + s / 2, y - s - 3], [x + s / 2 + d, y - s - lift - 3], [x + s + d + 6, y - s * 0.58 - lift], [x + s + 6, y - s * 0.56]], '#cfdcf7');
    Draw.line(c, [[x - 5, y - s * 0.57], [x + s / 2, y - s - 3], [x + s + 6, y - s * 0.56]], '#f4f8ff', s * 0.11);
    c.globalAlpha = 0.8 + Math.sin(t * 2 + x) * 0.2;
    c.fillStyle = '#ffd47a'; c.fillRect(x + s * 0.14, y - s * 0.45, s * 0.22, s * 0.22); c.fillRect(x + s * 0.64, y - s * 0.45, s * 0.22, s * 0.22);
    c.globalAlpha = 1;
    c.fillStyle = '#3d1d1a'; c.fillRect(x + s * 0.41, y - s * 0.36, s * 0.18, s * 0.36);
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

  /** Full backdrop: sky, two shaded ranges, haze, village and pine row, all at different depths. */
  world(c, w, h, t, cam = 0, ground = 0.86) {
    Draw.night(c, w, h, t);
    Draw.ridge(c, w, h * (ground - 0.14), h * 0.3, 300, cam * 0.06, '#35508f', '#1f3169', '#c3d3f6', '#8098cf');
    c.fillStyle = 'rgba(100,140,215,.16)'; c.fillRect(0, h * (ground - 0.22), w, h * 0.1);
    Draw.ridge(c, w, h * (ground - 0.02), h * 0.24, 230, cam * 0.15, '#2b447f', '#16265a', '#dbe7ff', '#96abdc');
    const hill = x => h * (ground - 0.04) + Math.sin((x + cam * 0.3) * 0.011) * 16;
    c.beginPath(); c.moveTo(0, h);
    for (let x = 0; x <= w + 16; x += 16) c.lineTo(x, hill(x));
    c.lineTo(w, h); c.closePath();
    c.fillStyle = Draw.shade(c, 0, h * (ground - 0.08), 0, h, ['#6d8ac6', '#263b73']); c.fill();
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
      c.lineWidth = 4; c.strokeStyle = 'rgba(5,10,30,.8)'; c.strokeText(t.str, t.x, t.y);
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
   6. NORTH POLE CLIMBER: PHYSICS AND ANIMATION
   Units: pixels and seconds. 24 px = 1 metre. +y points down.
   ========================================================================== */
const CAR = {
  gravity: 900,
  wheelX: 32, mountY: 6, rest: 14, radius: 14, travel: 14,
  spring: 170, damping: 15,       // suspension: F = k*x - c*v  (mass = 1)
  inertia: 1000,                  // resistance to rotation
  engine: 640, turboMul: 1.65, topSpeed: 500, turboSpeed: 700
};
const PX_PER_M = 24;
const FINISH_M = 800;

function createClimber(api) {
  const phase = [rand(0, TAU), rand(0, TAU), rand(0, TAU)];
  const parts = new Particles();
  const finishX = FINISH_M * PX_PER_M + 200;

  /** Terrain height (y) at x: three sine waves that fade in after a flat start. */
  function ground(x) {
    const ramp = clamp((x - 450) / 1400, 0, 1) * (0.8 + 0.3 * clamp(x / finishX, 0, 1));
    const flatEnd = clamp((finishX - x) / 500, 0, 1);      // level road at the workshop
    const hills = 68 * Math.sin(x * 0.0041 + phase[0]) + 34 * Math.sin(x * 0.0097 + phase[1]) + 9 * Math.sin(x * 0.027 + phase[2]);
    return 400 - hills * ramp * flatEnd;
  }
  /** Slope angle = atan(dy/dx), measured over a short span. */
  const slope = x => Math.atan2(ground(x + 4) - ground(x - 4), 8);

  // World objects
  const gifts = [], cans = [], trees = [];
  for (let x = 700; x < finishX - 300; x += rand(520, 900)) {
    const n = Math.random() < 0.3 ? 3 : 1;
    for (let i = 0; i < n; i++) gifts.push({ x: x + i * 46, lift: 38 + (i === 1 ? 26 : 0), color: pick(['#d13b57', '#2fc48d', '#6b8dff']), taken: false });
  }
  for (let m = 110; m < FINISH_M - 20; m += 115) cans.push({ x: m * PX_PER_M, taken: false });
  for (let x = 1100; x < finishX - 500; x += rand(420, 760)) trees.push({ x, size: rand(48, 72), dead: false });

  const car = { x: 180, y: 400 - 36, vx: 0, vy: 0, a: 0, w: 0, spin: 0, comp: [0, 0], grounded: 0, airTime: 0, airRot: 0 };
  const s = {
    fuel: 100, gifts: 0, dist: 0, bonus: 0, flips: 0, trees: 0, time: 0, stall: 0,
    over: false, won: false, crashed: false, intro: 0, camX: 0, camY: 300, shakeT: 0, wasTurbo: false
  };
  let accumulator = 0;

  const score = () => Math.floor(s.dist) * 2 + s.gifts * 50 + s.bonus;

  /** Convert a point in car space to world space (2D rotation). */
  const toWorld = (lx, ly) => {
    const c = Math.cos(car.a), n = Math.sin(car.a);
    return { x: car.x + lx * c - ly * n, y: car.y + lx * n + ly * c };
  };

  /** One fixed physics step. */
  function step(dt, inp) {
    const sens = Settings.data.sensitivity / 100;
    const hasFuel = s.fuel > 0 && !s.over && !s.won;
    const gas = inp.right && hasFuel, brake = inp.left && !s.over && !s.won, turbo = inp.turbo && hasFuel;

    let fx = 0, fy = CAR.gravity, torque = 0, grounded = 0;
    const downX = -Math.sin(car.a), downY = Math.cos(car.a);   // car's local "down"

    [-CAR.wheelX, CAR.wheelX].forEach((wx, i) => {
      const mount = toWorld(wx, CAR.mountY);
      const cx = mount.x + downX * CAR.rest, cy = mount.y + downY * CAR.rest;   // uncompressed wheel
      const ang = slope(cx);
      const nx = Math.sin(ang), ny = -Math.cos(ang);             // ground normal (points up)
      // Penetration depth of the wheel circle into the ground, along the normal
      let pen = (cy - ground(cx)) * Math.cos(ang) + CAR.radius;
      if (pen <= 0 || downY < 0.1) { car.comp[i] = 0; return; }  // airborne or upside down
      grounded++;
      const rx = cx - car.x, ry = cy - car.y;                    // lever arm
      const pvx = car.vx - car.w * ry, pvy = car.vy + car.w * rx; // velocity of contact point
      const vn = pvx * nx + pvy * ny;                            // speed along the normal
      if (pen > CAR.travel) {                                    // bottomed out: hard stop
        const push = pen - CAR.travel;
        car.x += nx * push * 0.5; car.y += ny * push * 0.5;
        const into = car.vx * nx + car.vy * ny;
        if (into < 0) {
          car.vx -= nx * into; car.vy -= ny * into;
          if (into < -380) { api.shake(6); Sfx.play('bump'); parts.burst(cx, ground(cx), '#fff', 16); }
        }
        pen = CAR.travel;
      }
      car.comp[i] = pen;
      const force = Math.max(0, CAR.spring * pen - CAR.damping * vn);   // Hooke's law + damping
      fx += nx * force; fy += ny * force;
      torque += rx * (ny * force) - ry * (nx * force);           // torque = r x F
    });

    const ang = slope(car.x);
    const tx = Math.cos(ang), ty = Math.sin(ang);                // ground tangent
    const vt = car.vx * tx + car.vy * ty;                        // speed along the ground

    if (grounded) {
      let drive = 0;
      const cap = turbo ? CAR.turboSpeed : CAR.topSpeed;
      if ((gas || turbo) && vt < cap) drive = CAR.engine * (turbo ? CAR.turboMul : 1);
      if (brake) drive = vt > 20 ? -820 : (vt > -190 ? -280 : 0);
      drive -= vt * (gas || turbo ? 0.12 : 0.5);                 // rolling resistance
      fx += tx * drive; fy += ty * drive;
      if (gas) torque -= 1100;                                   // slight wheelie
      // Stabiliser: nudge the chassis toward the slope it is driving on
      torque += angleDiff(ang, car.a) * 9000 - car.w * 1500;
    } else {
      if (gas) torque -= 7600 * sens;                            // air control: nose up
      if (brake) torque += 7600 * sens;                          // nose down
      torque -= car.w * 550;
      fx -= car.vx * 0.05;
    }

    // Semi-implicit Euler: update velocity first, then position
    car.vx += fx * dt; car.vy += fy * dt;
    car.w = clamp(car.w + (torque / CAR.inertia) * dt, -6.5, 6.5);
    car.x += car.vx * dt; car.y += car.vy * dt;
    car.a += car.w * dt;
    if (car.x < 40) { car.x = 40; car.vx = Math.max(0, car.vx); }

    // Flip detection: add up rotation while airborne, reward on landing
    if (!grounded) { car.airTime += dt; car.airRot += car.w * dt; }
    else {
      if (car.airTime > 0.35) {
        const flips = Math.floor((Math.abs(car.airRot) + 1.1) / TAU);
        if (flips >= 1 && Math.abs(angleDiff(car.a, ang)) < 1.2) {
          s.flips += flips; s.bonus += flips * 200;
          parts.text(car.x, car.y - 70, `${flips > 1 ? flips + 'x ' : ''}Flip +${flips * 200}`, '#f6c667', 26);
          Sfx.play('gold'); vibrate(40);
        }
        parts.burst(car.x, ground(car.x), '#eaf4ff', 14, 160);
      }
      car.airTime = 0; car.airRot = 0;
    }
    car.grounded = grounded;
    car.spin += (vt / CAR.radius) * dt;

    // Crash: Santa's head or the sleigh roof touches the snow
    if (!s.over && !s.won) {
      for (const [lx, ly] of [[-6, -38], [-42, -16], [44, -18]]) {
        const p = toWorld(lx, ly);
        if (p.y > ground(p.x) + 1) {
          s.crashed = true; api.shake(16); Sfx.play('crash'); vibrate([80, 40, 120]);
          parts.burst(p.x, p.y, '#fff', 40, 300);
          end(false, 'Santa took a tumble');
          break;
        }
      }
    }
    if (s.over) { car.vx *= 1 - 2.5 * dt; car.w *= 1 - 3 * dt; }

    if (hasFuel) {
      const burn = turbo ? 16 : gas ? 8 : 1;              // fuel per second
      s.fuel = Math.max(0, s.fuel - burn * dt);
    }
    if (turbo && !s.wasTurbo) Sfx.play('turbo');
    s.wasTurbo = turbo;
    if (turbo && Math.random() < 0.6) {
      const p = toWorld(-52, 2);
      parts.burst(p.x, p.y, pick(['#f6c667', '#ff7a45', '#8fd3ff']), 2, 70, 0);
    }
    if (grounded && Math.abs(vt) > 180 && Math.random() < 0.25) {
      const p = toWorld(-CAR.wheelX, CAR.mountY + CAR.rest + 8);
      parts.burst(p.x, p.y, '#eaf4ff', 1, 90);
    }
  }

  function end(won, title) {
    if (s.over || s.won) return;
    s.won = won; s.over = !won;
    Sfx.engine(null);
    let bonus = 0;
    if (won) { bonus = 1000 + Math.round(s.fuel) * 10; s.bonus += bonus; }
    api.finish({
      score: score(), win: won, title,
      gifts: s.gifts, distance: Math.floor(s.dist), flips: s.flips,
      stats: [['Distance', `${Math.floor(s.dist)} m`], ['Gifts', s.gifts], ['Flips', s.flips], ['Trees smashed', s.trees], won ? ['Finish bonus', `+${bonus}`] : ['Time', `${Math.round(s.time)} s`]]
    });
  }

  function collect() {
    const near = (x, y, r) => Math.abs(x - car.x) < r + 44 && Math.abs(y - car.y) < r + 34;
    for (const g of gifts) {
      if (g.taken || !near(g.x, ground(g.x) - g.lift, 14)) continue;
      g.taken = true; s.gifts++; g.fly = 0;
      parts.burst(g.x, ground(g.x) - g.lift, '#f6c667', 16);
      parts.text(g.x, ground(g.x) - g.lift - 24, '+50', '#f6c667');
      Sfx.play('gift'); vibrate(15);
    }
    for (const f of cans) {
      if (f.taken || !near(f.x, ground(f.x) - 34, 16)) continue;
      f.taken = true; s.fuel = Math.min(100, s.fuel + 36);
      parts.burst(f.x, ground(f.x) - 34, '#2fc48d', 16);
      parts.text(f.x, ground(f.x) - 66, 'Fuel +36', '#7dffc9');
      Sfx.play('fuel');
    }
    for (const t of trees) {
      if (t.dead || t.x - car.x < -40 || t.x - car.x > 290 || car.y < ground(t.x) - t.size - 10) continue;
      t.dead = true; s.trees++; s.bonus += 25; car.vx *= 0.9;
      parts.burst(t.x, ground(t.x) - t.size * 0.5, '#1c9670', 26, 260);
      parts.burst(t.x, ground(t.x) - t.size * 0.5, '#fff', 14, 220);
      parts.text(t.x, ground(t.x) - t.size - 12, '+25', '#7dffc9');
      api.shake(5); Sfx.play('bump');
    }
  }

  return {
    score,
    skipIntro() { if (s.intro < 2.6) s.intro = 2.6; },
    telemetry() { return { score: score(), speed: Math.round(Math.abs(car.vx) / PX_PER_M * 3.6), fuel: Math.round(s.fuel), gifts: s.gifts }; },
    hud() {
      return [['Score', fmt(score())], ['Fuel', `${Math.ceil(s.fuel)}%`, s.fuel < 25], ['Gifts', s.gifts], ['Distance', `${Math.floor(s.dist)} / ${FINISH_M} m`], ['Speed', `${Math.round(Math.abs(car.vx) / PX_PER_M * 3.6)} km/h`]];
    },
    update(dt, running) {
      parts.update(dt);
      if (!running) return;
      // Opening cinematic: gift drops, lid opens, sleigh rises out
      if (s.intro < 2.6) {
        const before = s.intro;
        s.intro += dt * (Settings.data.reduced ? 3 : 1);
        if (before < 0.7 && s.intro >= 0.7) { Sfx.play('bump'); api.shake(9); parts.burst(car.x, ground(car.x), '#fff', 30, 220); }
        if (before < 1.3 && s.intro >= 1.3) { Sfx.play('gold'); parts.burst(car.x, ground(car.x) - 110, '#f6c667', 60, 320, 200); }
        if (s.intro >= 2.6) { parts.text(car.x, car.y - 80, 'Go!', '#7dffc9', 38); Sfx.play('start'); }
        return;
      }
      const inp = Input.state;
      // Fixed 1/120 s sub-steps keep the springs stable at any frame rate
      accumulator += dt;
      while (accumulator >= 1 / 120) { step(1 / 120, inp); accumulator -= 1 / 120; }
      if (s.over || s.won) { Sfx.engine(null); return; }
      s.time += dt;
      s.dist = Math.max(s.dist, (car.x - 180) / PX_PER_M);
      collect();
      Sfx.engine(clamp(Math.abs(car.vx) / CAR.turboSpeed, 0, 1));
      if (car.x >= finishX) { Sfx.play('victory'); end(true, 'You reached the workshop'); }
      // Out of fuel and no longer rolling
      if (s.fuel <= 0 && Math.abs(car.vx) < 18) s.stall += dt; else s.stall = 0;
      if (s.stall > 1.2) end(false, 'Out of fuel');
    },
    render(c, W, H, t) {
      const zoom = clamp(Math.min(W / 700, H / 420), 0.6, 1.4);
      const vw = W / zoom, vh = H / zoom;
      const tx = car.x - vw * 0.2, ty = car.y - vh * 0.56;
      if (s.intro < 0.05) { s.camX = tx; s.camY = ty; }
      s.camX = lerp(s.camX, tx, 0.16); s.camY = lerp(s.camY, ty, 0.09);

      Draw.world(c, W, H, t, s.camX * zoom);

      c.save();
      c.scale(zoom, zoom);
      c.translate(-s.camX, -s.camY);
      const x0 = s.camX - 20, x1 = s.camX + vw + 40, bottom = s.camY + vh + 60;

      // Terrain
      c.beginPath(); c.moveTo(x0, bottom);
      for (let x = x0; x <= x1; x += 10) c.lineTo(x, ground(x));
      c.lineTo(x1, ground(x1)); c.lineTo(x1, bottom); c.closePath();
      const g = c.createLinearGradient(0, 300, 0, 640);
      g.addColorStop(0, '#f6faff'); g.addColorStop(0.35, '#bcd2f5'); g.addColorStop(1, '#4d6cab');
      c.fillStyle = g; c.fill();
      c.beginPath();
      for (let x = x0; x <= x1; x += 10) c.lineTo(x, ground(x));
      c.strokeStyle = '#fff'; c.lineWidth = 5; c.stroke();
      [[18, 'rgba(120,150,215,.28)'], [44, 'rgba(80,110,185,.22)']].forEach(([d, col]) => {
        c.beginPath();
        for (let x = x0; x <= x1; x += 20) c.lineTo(x, ground(x) + d + Math.sin(x * 0.02 + d) * 6);
        c.strokeStyle = col; c.lineWidth = 12; c.stroke();
      });

      // Metre posts every 100 m
      c.font = '700 14px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (let m = 100; m < FINISH_M; m += 100) {
        const x = m * PX_PER_M + 180;
        if (x < x0 || x > x1) continue;
        c.fillStyle = '#7a4b2b'; c.fillRect(x - 2, ground(x) - 46, 4, 46);
        Draw.rrect(c, x - 26, ground(x) - 66, 52, 22, 5, '#d13b57');
        c.fillStyle = '#fff'; c.fillText(`${m} m`, x, ground(x) - 55);
      }
      // Workshop at the finish
      if (finishX + 260 > x0 && finishX - 60 < x1) {
        const gy = ground(finishX + 120);
        Draw.rrect(c, finishX + 60, gy - 120, 150, 120, 6, '#8a3b32');
        Draw.poly(c, [[finishX + 40, gy - 115], [finishX + 135, gy - 195], [finishX + 230, gy - 115]], '#eef5ff');
        Draw.rrect(c, finishX + 115, gy - 60, 40, 60, 16, '#3d1d1a');
        Draw.rrect(c, finishX + 75, gy - 90, 30, 30, 4, '#ffd97a'); Draw.rrect(c, finishX + 165, gy - 90, 30, 30, 4, '#ffd97a');
        for (let i = 0; i < 8; i++) c.fillStyle = i % 2 ? '#d13b57' : '#fff', c.fillRect(finishX - 4, gy - 160 + i * 20, 9, 20);
        Draw.star(c, finishX, gy - 172, 16, '#f6c667');
      }
      for (const tr of trees) if (!tr.dead && tr.x > x0 - 60 && tr.x < x1 + 60) Draw.pine(c, tr.x, ground(tr.x) + 4, tr.size, true);
      for (const f of cans) if (!f.taken && f.x > x0 && f.x < x1) Draw.fuel(c, f.x, ground(f.x) - 34 + Math.sin(t * 3 + f.x) * 4, 28);
      for (const gift of gifts) {
        if (gift.x < x0 - 200 || gift.x > x1) continue;
        if (!gift.taken) Draw.gift(c, gift.x, ground(gift.x) - gift.lift + Math.sin(t * 3 + gift.x) * 4, 24, gift.color);
        else if (gift.fly < 1) {                         // collection animation: fly into the sack
          gift.fly += 0.06;
          c.globalAlpha = 1 - gift.fly;
          Draw.gift(c, lerp(gift.x, car.x - 30, gift.fly), lerp(ground(gift.x) - gift.lift, car.y - 30, gift.fly) - Math.sin(gift.fly * Math.PI) * 50, 24 * (1 - gift.fly * 0.6), gift.color);
          c.globalAlpha = 1;
        }
      }

      drawVehicle(c, t);
      drawIntroBox(c);
      parts.draw(c);
      c.restore();
      Draw.snowfall(c, W, H, t, s.camX);

      // Speedometer dial
      if (s.intro >= 2.6) {
        const r = 34, x = W - 48, y = 50, sp = clamp(Math.abs(car.vx) / CAR.turboSpeed, 0, 1);
        Draw.circle(c, x, y, r + 6, 'rgba(7,13,38,.75)');
        c.lineWidth = 6; c.lineCap = 'round';
        c.strokeStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.arc(x, y, r - 4, Math.PI * 0.75, Math.PI * 2.25); c.stroke();
        c.strokeStyle = sp > 0.72 ? '#ff6b81' : '#2fc48d'; c.beginPath(); c.arc(x, y, r - 4, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * sp) + 0.01); c.stroke();
        c.fillStyle = '#fff'; c.font = '800 17px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(Math.round(Math.abs(car.vx) / PX_PER_M * 3.6), x, y - 2);
        c.font = '10px system-ui'; c.fillText('km/h', x, y + 14);
        // Fuel bar
        Draw.rrect(c, 14, 14, 128, 16, 8, 'rgba(7,13,38,.75)');
        if (s.fuel > 0) Draw.rrect(c, 17, 17, Math.max(5, 122 * s.fuel / 100), 10, 5, s.fuel < 25 ? '#ff6b81' : '#2fc48d');
        c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = '700 11px system-ui';
        c.fillText(s.fuel < 25 ? 'Fuel low' : 'Fuel', 16, 41);
      } else {
        c.fillStyle = 'rgba(255,255,255,.8)'; c.font = '13px system-ui'; c.textAlign = 'center';
        c.fillText('Tap or press any key to skip', W / 2, 26);
      }
    },
    destroy() { Sfx.engine(null); }
  };

  function drawVehicle(c, t) {
    // During the intro the sleigh rises out of the box
    const rise = clamp((s.intro - 1.35) / 0.9, 0, 1);
    if (rise <= 0 && s.intro < 2.6) return;
    const ease = 1 - Math.pow(1 - rise, 3);
    const lift = s.intro < 2.6 ? Math.sin(ease * Math.PI) * 90 : 0;
    const scale = s.intro < 2.6 ? 0.3 + 0.7 * ease : 1;
    drawTeam(c, t, lift);
    c.save();
    c.translate(car.x, car.y - lift);
    c.rotate(car.a);
    c.scale(scale, scale);
    // Runners sit on the suspension, so the body dips and lifts over bumps
    c.translate(0, -(car.comp[0] + car.comp[1]) / 2 + 2);
    if (s.wasTurbo) {
      for (let i = 0; i < 3; i++) Draw.poly(c, [[-50, -4 + i * 10], [-84 - Math.random() * 26, 1 + i * 10], [-50, 6 + i * 10]], ['#ffd97a', '#ff9a3d', '#8fd3ff'][i]);
    }
    Draw.sleigh(c, t);
    c.restore();
  }

  /** Each reindeer stands on its own patch of snow, and flies in formation when the sleigh is airborne. */
  function drawTeam(c, t, lift) {
    const appear = s.intro < 2.6 ? clamp((s.intro - 1.7) / 0.8, 0, 1) : 1;
    if (appear <= 0) return;
    car.fly = lerp(car.fly || 0, car.grounded || s.intro < 2.6 ? 0 : 1, 0.14);
    const fly = car.fly, moving = clamp(Math.abs(car.vx) / 60, 0, 1);
    const hand = toWorld(27, -12);
    c.save(); c.globalAlpha = appear;
    for (let i = 3; i >= 0; i--) {
      const d = 94 + i * 56, gx = car.x + d * Math.max(0.35, Math.cos(car.a));
      const air = toWorld(d, 31);
      const x = lerp(gx, air.x, fly), y = lerp(ground(gx) + 1, air.y, fly) - i * 4 - lift;
      const ang = lerp(slope(gx), car.a, fly);
      const gait = (car.x / 17) * moving + (1 - moving) * Math.sin(t * 1.5 + i) * 0.12 + i * 1.3;
      Draw.line(c, [[hand.x, hand.y - lift], [(hand.x + x) / 2, (hand.y - lift + y - 34) / 2 + 9], [x + 19, y - 42]], '#c4213d', 1.8);
      c.save(); c.translate(x, y); c.rotate(ang); c.scale(1.18 - i * 0.025, 1.18 - i * 0.025);
      if (fly < 0.3) Draw.oval(c, 0, 1, 26, 4, 0, 'rgba(30,50,110,.22)');
      Draw.reindeer(c, gait, t, fly, i % 2 === 1);
      c.restore();
    }
    c.restore();
  }

  function drawIntroBox(c) {
    if (s.intro >= 2.6) return;
    const i = s.intro, gy = ground(car.x);
    // Drop with a small bounce at impact (t = 0.7)
    const fall = i < 0.7 ? -(1 - Math.pow(i / 0.7, 2)) * 420 : i < 1 ? -Math.sin((i - 0.7) / 0.3 * Math.PI) * 26 : 0;
    const open = clamp((i - 1.25) / 0.45, 0, 1), fade = 1 - clamp((i - 2) / 0.6, 0, 1);
    c.save();
    c.globalAlpha = fade;
    c.translate(car.x, gy + fall);
    if (i > 1 && i < 1.25) c.rotate(Math.sin(i * 70) * 0.05);      // rattle before opening
    if (open > 0) {                                                  // golden light from inside
      const g = c.createRadialGradient(0, -90, 5, 0, -90, 150);
      g.addColorStop(0, 'rgba(255,220,130,.85)'); g.addColorStop(1, 'rgba(255,220,130,0)');
      c.fillStyle = g; c.fillRect(-150, -240, 300, 240);
    }
    // Box front stays low so the sleigh appears to climb out of it
    const h = 96 - 46 * clamp((i - 1.6) / 0.6, 0, 1);
    Draw.rrect(c, -66, -h, 132, h, 8, '#c92b48');
    c.fillStyle = '#f6c667'; c.fillRect(-11, -h, 22, h);
    c.translate(-open * 130, -h - 12 - Math.sin(open * Math.PI) * 90);
    c.rotate(-open * 1.5);
    Draw.rrect(c, -74, -14, 148, 26, 6, '#e2506b');
    c.fillStyle = '#f6c667'; c.fillRect(-11, -14, 22, 26);
    c.strokeStyle = '#f6c667'; c.lineWidth = 8;
    c.beginPath(); c.ellipse(-20, -24, 20, 11, 0.45, 0, TAU); c.stroke();
    c.beginPath(); c.ellipse(20, -24, 20, 11, -0.45, 0, TAU); c.stroke();
    c.restore();
  }
}

/* ==========================================================================
   7. GIFT CATCHER
   ========================================================================== */
function createCatcher(api) {
  let facing = 1, turn = 1;
  const parts = new Particles();
  const DURATION = 60;
  let items = [], time = DURATION, spawn = 0.5, score = 0, shown = 0, streak = 0, bestStreak = 0,
    caught = 0, coalHit = 0, x = 0.5, vx = 0, target = null, W = 800, H = 500, over = false, flash = 0;

  const multiplier = () => Math.min(5, 1 + Math.floor(streak / 5));
  const sleighY = () => H - (matchMedia('(pointer: coarse)').matches ? 130 : 56);

  function drop() {
    const progress = 1 - time / DURATION;                 // 0 at start, 1 at the end
    const r = Math.random();
    const type = r < 0.16 + progress * 0.12 ? 'coal' : r > 0.93 ? 'gold' : 'gift';
    items.push({
      type, x: rand(30, W - 30), y: -30, rot: rand(-0.3, 0.3),
      speed: H * (rand(0.32, 0.42) + progress * 0.38) * (type === 'gold' ? 1.2 : 1),
      color: pick(['#d13b57', '#2fc48d', '#6b8dff', '#a564d3']), sway: rand(0, TAU)
    });
  }

  function catchItem(it) {
    if (it.type === 'coal') {
      score = Math.max(0, score - 30); streak = 0; coalHit++; flash = 0.3;
      parts.text(it.x, it.y - 24, 'Coal! -30', '#ff8095', 24);
      parts.burst(it.x, it.y, '#444b60', 18);
      api.shake(10); Sfx.play('wrong'); vibrate(90);
      return;
    }
    streak++; caught++; bestStreak = Math.max(bestStreak, streak);
    const points = (it.type === 'gold' ? 50 : 10) * multiplier();
    score += points;
    parts.burst(it.x, it.y, it.type === 'gold' ? '#ffd97a' : it.color, it.type === 'gold' ? 30 : 14, 220);
    parts.text(it.x, it.y - 24, `+${points}`, it.type === 'gold' ? '#ffd97a' : '#fff', it.type === 'gold' ? 30 : 22);
    if (streak % 5 === 0 && streak <= 20) parts.text(W / 2, H * 0.32, `Combo x${multiplier()}`, '#7dffc9', 34);
    Sfx.play(it.type === 'gold' ? 'gold' : 'gift'); vibrate(12);
  }

  return {
    score: () => score,
    telemetry: () => ({ score, speed: Math.round(Math.abs(vx) * 100), fuel: Math.round(time / DURATION * 100), gifts: caught }),
    hud: () => [['Score', fmt(shown)], ['Time', `${Math.ceil(time)} s`, time <= 10], ['Combo', `x${multiplier()}`], ['Streak', streak], ['Gifts', caught]],
    pointer(type, px) { if (type !== 'up' || matchMedia('(pointer: coarse)').matches) target = px; },
    update(dt, running) {
      parts.update(dt);
      shown += (score - shown) * Math.min(1, dt * 12);      // score count-up
      if (Math.abs(score - shown) < 1) shown = score;
      flash = Math.max(0, flash - dt);
      if (!running || over) return;
      time -= dt;

      // Movement: keys accelerate, pointer follows with easing
      const inp = Input.state, sens = Settings.data.sensitivity / 100;
      const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      const boost = inp.turbo ? 1.7 : 1;
      if (dir) target = null;
      if (target !== null) {
        const next = lerp(x, clamp(target / W, 0.06, 0.94), Math.min(1, dt * 14 * sens));
        vx = (next - x) / Math.max(dt, 0.001); x = next;
      } else {
        vx = lerp(vx, dir * 1.05 * sens * boost, Math.min(1, dt * 12));
        x = clamp(x + vx * dt, 0.06, 0.94);
      }

      spawn -= dt;
      if (spawn <= 0) { drop(); spawn = lerp(0.72, 0.3, 1 - time / DURATION) * rand(0.8, 1.2); }

      const sx = x * W, sy = sleighY();
      items = items.filter(it => {
        const prev = it.y;
        it.y += it.speed * dt; it.sway += dt * 2;
        // Catch test: item crosses the sack's mouth while over the sleigh
        if (prev < sy - 4 && it.y >= sy - 34 && Math.abs(it.x - sx) < 62) { catchItem(it); return false; }
        if (it.y > H + 30) {
          if (it.type !== 'coal' && streak > 0) {
            streak = Math.max(0, streak - 3);
            parts.text(it.x, H - 30, 'Missed', '#ffb3c0', 16);
          }
          return false;
        }
        return true;
      });

      if (time <= 0) {
        time = 0; over = true; shown = score;
        api.finish({
          score, win: score >= 250, title: score >= 250 ? 'Sleigh fully loaded' : 'The sack is looking light',
          gifts: caught, streak: bestStreak,
          stats: [['Gifts caught', caught], ['Best streak', bestStreak], ['Coal caught', coalHit]]
        });
      }
    },
    render(c, w, h, t) {
      W = w; H = h;
      Draw.world(c, w, h, t, x * 260, 0.9);
      Draw.rrect(c, -20, h - 24, w + 40, 50, 20, '#eaf3ff');
      Draw.snowfall(c, w, h, t, x * 120);

      for (const it of items) {
        c.save(); c.translate(it.x, it.y); c.rotate(it.rot + Math.sin(it.sway) * 0.15);
        if (it.type === 'coal') Draw.coal(c, 0, 0, 17);
        else if (it.type === 'gold') {
          Draw.circle(c, 0, 0, 30 + Math.sin(t * 9) * 3, 'rgba(255,215,110,.25)');
          Draw.gift(c, 0, 0, 34, '#e7a93f', '#fff6cf');
          Draw.star(c, 0, 4, 8, '#fff');
        } else Draw.gift(c, 0, 0, 32, it.color);
        c.restore();
      }

      // Santa's sleigh with open sack
      const sx = x * w, sy = sleighY();
      facing = x > 0.72 ? -1 : x < 0.28 ? 1 : Math.abs(vx) > 0.08 ? Math.sign(vx) : facing;
      turn = lerp(turn, facing, 0.18);                       // smooth turn-around
      const k = clamp(w / 800, 0.7, 1);
      c.save(); c.translate(sx, sy + Math.sin(t * 4) * 2); c.rotate(clamp(vx * 0.12, -0.14, 0.14));
      c.scale(Math.abs(turn) < 0.15 ? 0.15 * facing : turn, 1);
      c.save(); c.scale(k, k); Draw.team(c, t, 2, t * (4 + Math.abs(vx) * 14), 0.25); c.restore();
      c.scale(1.2, 1.2); Draw.sleigh(c, t);
      c.restore();

      // Combo meter: fills toward the next multiplier
      const fill = streak >= 20 ? 1 : (streak % 5) / 5;
      Draw.rrect(c, w / 2 - 90, 14, 180, 14, 7, 'rgba(7,13,38,.75)');
      if (fill > 0) Draw.rrect(c, w / 2 - 87, 17, Math.max(8, 174 * fill), 8, 4, '#f6c667');
      c.fillStyle = '#fff'; c.font = '700 12px system-ui'; c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillText(multiplier() === 5 ? 'Max combo x5' : `Combo x${multiplier()}`, w / 2, 33);
      parts.draw(c);
      if (flash > 0) { c.fillStyle = `rgba(209,59,87,${flash})`; c.fillRect(0, 0, w, h); }
    },
    destroy() { items = []; }
  };
}

/* ==========================================================================
   8. SNOWBALL POP
   ========================================================================== */
function createSnowball(api) {
  const parts = new Particles();
  const DURATION = 60;
  let targets = [], time = DURATION, spawn = 0.25, score = 0, shown = 0, streak = 0, bestStreak = 0,
    hits = 0, throws = 0, reactionSum = 0, elapsed = 0, over = false, W = 800, H = 500, balls = [];
  const aim = { x: 0.5, y: 0.5, visible: false };

  const multiplier = () => Math.min(5, 1 + Math.floor(streak / 5));
  const accuracy = () => (throws ? Math.round(hits / throws * 100) : 100);
  const radius = () => clamp(Math.min(W, H) * 0.075, 26, 44);

  /** Positions are stored as fractions so a resize keeps targets on screen. */
  function place() {
    const r = radius();
    for (let i = 0; i < 20; i++) {
      const fx = rand(r + 10, W - r - 10) / W, fy = rand(r + 50, H - r - 20) / H;
      if (targets.every(t => Math.hypot((t.fx - fx) * W, (t.fy - fy) * H) > r * 2.4)) return { fx, fy };
    }
    return null;
  }
  function spawnTarget() {
    const pos = place();
    if (!pos) return;
    const progress = 1 - time / DURATION, r = Math.random();
    const type = r < 0.18 ? 'coal' : r > 0.91 ? 'gold' : r > 0.55 ? 'ornament' : 'snowman';
    const life = lerp(1.9, 1.15, progress) * (type === 'gold' ? 0.7 : 1);
    targets.push({ ...pos, type, age: 0, life, color: pick(['#d13b57', '#2fc48d', '#6b8dff', '#a564d3']), popped: 0 });
  }

  function breakStreak() { streak = 0; }

  function shoot(x, y) {
    if (over) return;
    throws++;
    const r = radius();
    balls.push({ x, y, t: 0 });
    // Topmost live target under the throw
    const hit = [...targets].reverse().find(t => !t.popped && Math.hypot(t.fx * W - x, t.fy * H - y) < r * 1.15);
    if (!hit) {
      breakStreak(); parts.text(x, y - 16, 'Miss', '#b4c3ea', 18); parts.burst(x, y, '#fff', 8, 110); Sfx.play('bump');
      return;
    }
    hit.popped = 0.001;
    const tx = hit.fx * W, ty = hit.fy * H;
    if (hit.type === 'coal') {
      score = Math.max(0, score - 30); breakStreak();
      parts.text(tx, ty - r, 'Coal! -30', '#ff8095', 24); parts.burst(tx, ty, '#3a4055', 20);
      api.shake(10); Sfx.play('wrong'); vibrate(90);
      return;
    }
    hits++; streak++; bestStreak = Math.max(bestStreak, streak); reactionSum += hit.age;
    const points = { snowman: 10, ornament: 15, gold: 50 }[hit.type] * multiplier();
    score += points;
    const word = hit.age < 0.45 ? 'Lightning' : hit.age < 0.8 ? 'Quick' : 'Got it';
    parts.text(tx, ty - r - 4, `+${points}`, hit.type === 'gold' ? '#ffd97a' : '#fff', 26);
    parts.text(tx, ty + r + 6, `${word} ${hit.age.toFixed(2)}s`, '#7dffc9', 14);
    parts.burst(tx, ty, hit.type === 'gold' ? '#ffd97a' : hit.type === 'ornament' ? hit.color : '#eaf4ff', 26, 260);
    Sfx.play(hit.type === 'gold' ? 'gold' : 'pop'); vibrate(15);
  }

  return {
    score: () => score,
    telemetry: () => ({ score, speed: 0, fuel: Math.round(time / DURATION * 100), gifts: hits }),
    hud: () => [['Score', fmt(shown)], ['Time', `${Math.ceil(time)} s`, time <= 10], ['Streak', `${streak} (x${multiplier()})`], ['Accuracy', `${accuracy()}%`], ['Hits', hits]],
    pointer(type, x, y) { if (type === 'down') { aim.visible = false; shoot(x, y); } },
    key(k) {
      const step = 0.07 * Settings.data.sensitivity / 100;
      if (k === 'fire') { if (aim.visible) shoot(aim.x * W, aim.y * H); else aim.visible = true; return; }
      aim.visible = true;
      if (k === 'left') aim.x = clamp(aim.x - step, 0.04, 0.96);
      if (k === 'right') aim.x = clamp(aim.x + step, 0.04, 0.96);
      if (k === 'up') aim.y = clamp(aim.y - step * 1.4, 0.06, 0.94);
      if (k === 'down') aim.y = clamp(aim.y + step * 1.4, 0.06, 0.94);
    },
    update(dt, running) {
      parts.update(dt);
      shown += (score - shown) * Math.min(1, dt * 12);
      if (Math.abs(score - shown) < 1) shown = score;
      balls = balls.filter(b => (b.t += dt) < 0.2);
      if (!running || over) return;
      time -= dt; elapsed += dt; spawn -= dt;
      if (spawn <= 0) { spawnTarget(); spawn = lerp(0.75, 0.42, 1 - time / DURATION); }
      targets = targets.filter(t => {
        if (t.popped) { t.popped += dt; return t.popped < 0.28; }
        t.age += dt;
        if (t.age < t.life) return true;
        if (t.type !== 'coal') { breakStreak(); parts.text(t.fx * W, t.fy * H, 'Melted', '#b4c3ea', 15); }
        return false;
      });
      if (time <= 0) {
        time = 0; over = true; shown = score; targets = [];
        api.finish({
          score, win: score >= 300, title: score >= 300 ? 'Snowball champion' : 'The snowmen got away',
          streak: bestStreak, accuracy: accuracy(), hits,
          stats: [['Accuracy', `${accuracy()}%`], ['Hits', `${hits} / ${throws}`], ['Best streak', bestStreak], ['Avg reaction', hits ? `${(reactionSum / hits).toFixed(2)} s` : 'none']]
        });
      }
    },
    render(c, w, h, t) {
      W = w; H = h;
      Draw.world(c, w, h, t, Math.sin(t * 0.15) * 90, 0.82);
      Draw.snowfall(c, w, h, t);
      const r = radius();
      for (const tg of targets) {
        const x = tg.fx * w, y = tg.fy * h;
        const grow = Math.min(1, tg.age / 0.14);
        const p = tg.popped / 0.28;
        const scale = tg.popped ? 1 + p * 0.7 : grow * (1 + Math.sin(grow * Math.PI) * 0.2);
        c.save(); c.translate(x, y + (Settings.data.reduced ? 0 : Math.sin(t * 2.4 + tg.fx * 9) * 4));
        c.rotate(Math.sin(t * 1.8 + tg.fy * 11) * 0.08); c.scale(scale, scale);
        c.globalAlpha = tg.popped ? 1 - p : 1;
        Draw.circle(c, 0, 0, r * 1.18, tg.type === 'coal' ? 'rgba(255,90,114,.2)' : tg.type === 'gold' ? 'rgba(255,215,110,.3)' : 'rgba(255,255,255,.13)');
        if (tg.type === 'snowman') Draw.snowman(c, 0, 0, r * 0.82);
        else if (tg.type === 'ornament') Draw.ornament(c, 0, r * 0.08, r * 0.72, tg.color);
        else if (tg.type === 'coal') Draw.coal(c, 0, 0, r * 0.75);
        else Draw.star(c, 0, 0, r, '#ffd97a', 5, -Math.PI / 2 + Math.sin(t * 5) * 0.15);
        // Time-left ring
        if (!tg.popped) {
          c.strokeStyle = tg.type === 'coal' ? '#ff5a72' : '#fff'; c.lineWidth = 3;
          c.beginPath(); c.arc(0, 0, r * 1.18, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - tg.age / tg.life)); c.stroke();
        }
        c.restore();
      }
      for (const b of balls) { c.globalAlpha = 1 - b.t / 0.2; Draw.circle(c, b.x, b.y, 10 + b.t * 90, '#fff'); c.globalAlpha = 1; }
      if (aim.visible) {
        const x = aim.x * w, y = aim.y * h;
        c.strokeStyle = '#f6c667'; c.lineWidth = 3;
        c.beginPath(); c.arc(x, y, 22, 0, TAU); c.moveTo(x - 34, y); c.lineTo(x - 10, y); c.moveTo(x + 10, y); c.lineTo(x + 34, y);
        c.moveTo(x, y - 34); c.lineTo(x, y - 10); c.moveTo(x, y + 10); c.lineTo(x, y + 34); c.stroke();
      }
      parts.draw(c);
      Draw.rrect(c, 14, 14, w - 28, 8, 4, 'rgba(7,13,38,.75)');
      if (time > 0) Draw.rrect(c, 14, 14, Math.max(8, (w - 28) * time / DURATION), 8, 4, time <= 10 ? '#ff6b81' : '#f6c667');
    },
    destroy() { targets = []; }
  };
}

/* ==========================================================================
   9. ORNAMENT MEMORY
   ========================================================================== */
const SYMBOLS = ['tree', 'bell', 'star', 'wreath', 'stocking', 'candy cane', 'gift', 'snowman'];

/** Draw one of the eight symbols on a 100x100 canvas. */
function drawSymbol(c, name) {
  if (name === 'tree') { Draw.pine(c, 50, 92, 86, true); Draw.star(c, 50, 14, 11, '#f0a92e'); }
  else if (name === 'bell') {
    c.beginPath(); c.moveTo(20, 70); c.quadraticCurveTo(30, 62, 30, 46); c.bezierCurveTo(30, 12, 70, 12, 70, 46);
    c.quadraticCurveTo(70, 62, 80, 70); c.closePath(); c.fillStyle = '#e9a62c'; c.fill();
    Draw.rrect(c, 17, 68, 66, 10, 5, '#c98412'); Draw.circle(c, 50, 84, 8, '#c98412');
    Draw.circle(c, 42, 17, 9, '#d13b57'); Draw.circle(c, 58, 17, 9, '#d13b57'); Draw.circle(c, 50, 19, 6, '#a5203c');
    Draw.circle(c, 40, 40, 5, '#ffe6a3');
  } else if (name === 'star') { Draw.star(c, 50, 53, 44, '#f0a92e'); Draw.star(c, 50, 53, 24, '#ffd97a'); }
  else if (name === 'wreath') {
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU;
      Draw.circle(c, 50 + Math.cos(a) * 30, 52 + Math.sin(a) * 30, 13, i % 2 ? '#16805f' : '#22a67b');
    }
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + 0.6; Draw.circle(c, 50 + Math.cos(a) * 31, 52 + Math.sin(a) * 31, 4.5, '#d13b57'); }
    Draw.poly(c, [[50, 80], [28, 70], [30, 92]], '#d13b57'); Draw.poly(c, [[50, 80], [72, 70], [70, 92]], '#d13b57'); Draw.circle(c, 50, 80, 7, '#a5203c');
  } else if (name === 'stocking') {
    c.beginPath(); c.moveTo(32, 26); c.lineTo(66, 26); c.lineTo(66, 58); c.quadraticCurveTo(64, 70, 50, 80);
    c.quadraticCurveTo(30, 98, 18, 82); c.quadraticCurveTo(10, 68, 32, 56); c.closePath(); c.fillStyle = '#d13b57'; c.fill();
    Draw.rrect(c, 27, 10, 44, 20, 7, '#1c9670');
    c.fillStyle = '#fff'; [34, 46, 58].forEach(x => c.fillRect(x, 17, 6, 6));
    Draw.circle(c, 24, 80, 9, '#1c9670'); Draw.star(c, 49, 48, 9, '#ffd97a');
  } else if (name === 'candy cane') {
    const cane = () => { c.beginPath(); c.moveTo(62, 90); c.lineTo(62, 36); c.arc(46, 36, 16, 0, Math.PI, true); c.lineTo(30, 46); };
    c.lineCap = 'round'; c.lineWidth = 16; c.strokeStyle = '#d13b57'; cane(); c.stroke();
    c.lineCap = 'butt'; c.strokeStyle = '#fff'; c.setLineDash([9, 11]); cane(); c.stroke(); c.setLineDash([]);
  } else if (name === 'gift') Draw.gift(c, 50, 54, 62, '#4d6fe0', '#f0a92e');
  else { Draw.circle(c, 50, 55, 44, '#3d5bab'); Draw.snowman(c, 50, 58, 34); }
}

function symbolCanvas(name) {
  const canvas = el('canvas');
  canvas.width = canvas.height = 200;
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  drawSymbol(c, name);
  return canvas;
}

function createMemory(api) {
  const board = $('#memoryBoard');
  const ac = new AbortController();         // removes every listener on destroy
  const timers = [];
  const parts = new Particles();
  const deck = [...SYMBOLS, ...SYMBOLS];
  for (let i = deck.length - 1; i > 0; i--) {     // Fisher-Yates shuffle
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  let open = [], matches = 0, moves = 0, time = 0, timing = false, over = false, lock = false, score = 0;

  board.textContent = '';
  const cards = deck.map((name, i) => {
    const b = el('button', 'mcard');
    b.type = 'button';
    b.dataset.symbol = name;
    const inner = el('span', 'mcard-inner');
    const back = el('span', 'face face-back'), front = el('span', 'face face-front');
    front.append(symbolCanvas(name));
    inner.append(back, front); b.append(inner);
    b.setAttribute('aria-label', `Card ${i + 1}, face down`);
    b.addEventListener('click', () => flip(b, i), { signal: ac.signal });
    board.append(b);
    return b;
  });

  function flip(card, i) {
    if (!api.running() || lock || over || card.classList.contains('up')) return;
    timing = true;
    card.classList.add('up');
    card.setAttribute('aria-label', `Card ${i + 1}, ${card.dataset.symbol}`);
    Sfx.play('flip'); vibrate(10);
    open.push({ card, i });
    if (open.length < 2) return;
    moves++;
    const [a, b] = open;
    if (a.card.dataset.symbol === b.card.dataset.symbol) {
      matches++; open = [];
      [a, b].forEach(o => { o.card.classList.add('matched'); o.card.setAttribute('aria-label', `${o.card.dataset.symbol}, matched`); });
      Sfx.play('match'); vibrate(30);
      const r = b.card.getBoundingClientRect();
      FX.snowBurst(r.left + r.width / 2, r.top + r.height / 2, 20);
      api.announce(`Matched ${a.card.dataset.symbol}. ${matches} of 8.`);
      if (matches === 8) win();
    } else {
      lock = true;
      timers.push(setTimeout(() => { [a, b].forEach(o => o.card.classList.add('wrong')); }, 420));
      timers.push(setTimeout(() => {
        [a, b].forEach(o => { o.card.classList.remove('up', 'wrong'); o.card.setAttribute('aria-label', `Card ${o.i + 1}, face down`); });
        open = []; lock = false;
      }, 900));
    }
  }

  function win() {
    over = true; timing = false;
    const seconds = Math.round(time * 10) / 10;
    score = Math.max(100, Math.round(2000 - seconds * 10 - (moves - 8) * 45));
    timers.push(setTimeout(() => api.finish({
      score, win: true, title: 'Every ornament paired', matches, moves, time: seconds,
      stats: [['Time', `${seconds} s`], ['Moves', moves]]
    }), 650));
  }

  // Arrow keys move focus around the 4x4 grid
  board.addEventListener('keydown', e => {
    const i = cards.indexOf(document.activeElement);
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[e.key];
    if (i < 0 || !step) return;
    e.preventDefault();
    cards[(i + step + 16) % 16].focus();
  }, { signal: ac.signal });

  return {
    score: () => score,
    telemetry: () => ({ score, speed: 0, fuel: 100, gifts: matches }),
    hud: () => [['Moves', moves], ['Time', `${Math.floor(time)} s`], ['Pairs', `${matches} / 8`], ['Best time', Profile.data.bestTime ? `${Profile.data.bestTime} s` : 'none yet']],
    update(dt, running) { parts.update(dt); if (running && timing && !over) time += dt; },
    render() { /* the board is DOM + CSS 3D */ },
    focus() { cards[0].focus({ preventScroll: true }); },
    destroy() { ac.abort(); timers.forEach(clearTimeout); board.textContent = ''; }
  };
}

const FACTORIES = { climber: createClimber, catcher: createCatcher, snowball: createSnowball, memory: createMemory };

/* ==========================================================================
   10. XP, ACHIEVEMENTS AND REWARDS
   ========================================================================== */
const ACHIEVEMENTS = [
  { id: 'flight', icon: '\uD83D\uDEF7', name: 'First Flight', text: 'Reach the workshop in North Pole Climber.' },
  { id: 'gifts', icon: '\uD83C\uDF81', name: 'Gift Master', text: 'Collect 25 gifts across your runs.' },
  { id: 'reflex', icon: '\u26A1', name: 'Reflex Champion', text: 'Reach a 20-target streak in Snowball Pop.' },
  { id: 'memory', icon: '\uD83E\uDDE0', name: 'Memory Master', text: 'Complete Ornament Memory.' },
  { id: 'legend', icon: '\uD83C\uDFC6', name: 'Christmas Legend', text: 'Play all four games.' },
  { id: 'acrobat', icon: '\uD83C\uDF00', name: 'Sky Acrobat', text: 'Land a flip in North Pole Climber.' },
  { id: 'combo', icon: '\uD83D\uDD25', name: 'Combo Elf', text: 'Catch 20 gifts in a row.' },
  { id: 'sharp', icon: '\uD83C\uDFAF', name: 'Sharpshooter', text: '90% accuracy with 30 or more hits.' }
];

const DAILIES = [
  { game: 'catcher', text: 'Score 500 in Gift Catcher', goal: 500, mode: 'max', from: r => r.score },
  { game: 'memory', text: 'Make 10 matches in Ornament Memory', goal: 10, mode: 'sum', from: r => r.matches },
  { game: 'climber', text: 'Collect 15 gifts in North Pole Climber', goal: 15, mode: 'sum', from: r => r.gifts },
  { game: 'snowball', text: 'Reach a 10-target streak in Snowball Pop', goal: 10, mode: 'max', from: r => r.streak },
  { game: 'climber', text: 'Drive 400 m in one Climber run', goal: 400, mode: 'max', from: r => r.distance }
];

const Daily = {
  /** The same date always picks the same challenge, no server needed. */
  today() {
    const key = todayKey();
    const hash = [...key].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const p = Profile.data;
    if (p.daily.date !== key) { p.daily = { date: key, progress: 0, done: false }; Profile.save(); }
    return { ...DAILIES[hash % DAILIES.length], state: p.daily };
  }
};

const Rewards = {
  /** Apply one finished run. A run id can only be rewarded once. */
  apply(runId, game, result) {
    const p = Profile.data;
    if (p.rewarded.includes(runId)) return null;
    p.rewarded = [...p.rewarded, runId].slice(-40);

    const score = Math.max(0, Math.round(result.score || 0));
    const record = score > (p.best[game] || 0) && score > 0;
    const hadRecord = (p.best[game] || 0) > 0;
    let xp = 20 + Math.min(150, Math.floor(score / 20));
    let coins = Math.floor(score / 50) + (result.gifts || 0);
    if (record) { p.best[game] = score; if (hadRecord) xp += 50; }
    if (game === 'memory' && result.win && (!p.bestTime || result.time < p.bestTime)) p.bestTime = result.time;

    p.played++;
    p.games[game] = (p.games[game] || 0) + 1;
    p.totalGifts += (game === 'climber' || game === 'catcher') ? (result.gifts || 0) : 0;

    const checks = {
      flight: game === 'climber' && result.win,
      gifts: p.totalGifts >= 25,
      reflex: game === 'snowball' && result.streak >= 20,
      memory: game === 'memory' && result.win,
      legend: GAME_IDS.every(id => p.games[id]),
      acrobat: game === 'climber' && result.flips > 0,
      combo: game === 'catcher' && result.streak >= 20,
      sharp: game === 'snowball' && result.accuracy >= 90 && result.hits >= 30
    };
    const unlocked = ACHIEVEMENTS.filter(a => !p.achievements[a.id] && checks[a.id]);
    unlocked.forEach(a => { p.achievements[a.id] = todayKey(); xp += 75; coins += 20; });

    const daily = Daily.today();
    let dailyDone = false;
    if (daily.game === game && !p.daily.done) {
      const value = daily.from(result) || 0;
      p.daily.progress = daily.mode === 'sum' ? p.daily.progress + value : Math.max(p.daily.progress, value);
      if (p.daily.progress >= daily.goal) { p.daily.done = true; dailyDone = true; xp += 100; coins += 50; }
    }

    const before = Profile.level();
    p.xp += xp; p.coins += coins;
    Profile.save();
    Leaderboard.add(game, score);
    return { xp, coins, record: record && hadRecord, first: record && !hadRecord, unlocked, dailyDone, levelUp: Profile.level() > before ? Profile.level() : 0 };
  }
};

/* ==========================================================================
   11. LEADERBOARD (local to this browser)
   ========================================================================== */
const Leaderboard = (() => {
  const KEY = 'npa.board.v1';
  let filter = 'all';
  const read = () => {
    const list = Store.get(KEY, []);
    return Array.isArray(list) ? list.filter(e => e && GAMES[e.game] && Number.isFinite(e.score)) : [];
  };
  return {
    add(game, score) {
      if (score <= 0) return;
      const p = Profile.data;
      const list = read();
      list.push({ name: p.name, game, score, xp: p.xp, badges: Object.keys(p.achievements).length, at: Date.now() });
      // Keep the best 20 runs per game so storage stays small
      const trimmed = GAME_IDS.flatMap(id => list.filter(e => e.game === id).sort((a, b) => b.score - a.score).slice(0, 20));
      Store.set(KEY, trimmed);
    },
    clear() { Store.set(KEY, []); },
    render() {
      const tabs = $('#lbTabs');
      if (!tabs.childElementCount) {
        [['all', 'All games'], ...GAME_IDS.map(id => [id, GAMES[id].title])].forEach(([id, label]) => {
          const b = el('button', '', label);
          b.dataset.filter = id;
          b.addEventListener('click', () => { filter = id; this.render(); });
          tabs.append(b);
        });
      }
      $$('button', tabs).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
      const p = Profile.data;
      const rows = read().filter(e => filter === 'all' || e.game === filter).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, 10);
      const body = $('#lbBody');
      body.textContent = '';
      rows.forEach((e, i) => {
        const mine = e.name === p.name;
        const tr = el('tr', mine ? 'me' : '');
        tr.style.setProperty('--i', i);
        const rank = el('td'); rank.append(el('span', 'medal', i + 1));
        const who = el('td', '', e.name); if (mine) who.append(el('span', 'you', 'You'));
        tr.append(rank, who, el('td', '', GAMES[e.game].title), el('td', '', fmt(e.score)),
          el('td', '', fmt(mine ? p.xp : e.xp || 0)), el('td', '', `${mine ? Object.keys(p.achievements).length : e.badges || 0} / ${ACHIEVEMENTS.length}`));
        body.append(tr);
      });
      $('#lbEmpty').hidden = rows.length > 0;
    }
  };
})();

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

  function renderHud() {
    const items = game.hud();
    const conn = Pair.connected();
    items.push(['Controller', conn ? 'Connected' : 'Not paired']);
    if (hud.childElementCount !== items.length) {
      hud.textContent = '';
      items.forEach(() => { const box = el('div', 'hud-item'); box.append(el('small'), el('b')); hud.append(box); });
    }
    items.forEach(([label, value, warn], i) => {       // only touch the DOM when a value changes
      const box = hud.children[i], k = box.firstChild, v = box.lastChild, text = String(value);
      if (k.textContent !== label) k.textContent = label;
      if (v.textContent !== text) {
        v.textContent = text;
        if (label === 'Gifts' || label === 'Hits' || label === 'Pairs') { box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump'); }
      }
      box.classList.toggle('warn', !!warn);
    });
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
    const isMemory = gameId === 'memory';
    $('#memoryBoard').hidden = !isMemory;
    canvas.hidden = isMemory;
    const coarse = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
    touch.hidden = !(coarse && (gameId === 'climber' || gameId === 'catcher'));
    $('.pad[data-touch="left"] span').textContent = gameId === 'catcher' ? 'Left' : 'Brake';
    $('.pad[data-touch="right"] span').textContent = gameId === 'catcher' ? 'Right' : 'Gas';
    $('#playTitle').textContent = GAMES[gameId].title;
    $('#pauseBtn').textContent = 'Pause';
    $('#pairUnder').hidden = !(gameId === 'climber' || gameId === 'catcher');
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
    showOverlay(GAMES[gameId].title, GAMES[gameId].how, [['Start game', 'btn-primary btn-lg', start]]);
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
    if (on) showOverlay('Paused', null, [['Resume', 'btn-primary', () => pause(false)], ['Restart', 'btn-ghost', restart], ['Leave game', 'btn-ghost', () => App.go('games', { quit: true })]]);
    else overlay.hidden = true;
  }

  function finish(run, result) {
    if (run !== runId || state === 'over') return;
    state = 'over';
    Input.release();
    const gameId = id;
    const reward = Rewards.apply(run, gameId, result);   // rewarded immediately, shown after the action
    Pair.telemetry();
    resultTimer = setTimeout(() => showResults(gameId, result, reward), gameId === 'climber' ? 1100 : 500);
    Hub.refresh();
  }

  function showResults(gameId, result, reward) {
    const nodes = [];
    if (reward.record) nodes.push(el('div', 'banner', 'New personal record!'));
    const big = el('span', 'big-score', '0');
    nodes.push(big);
    const stats = el('dl', 'result-stats');
    result.stats.forEach(([k, v]) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); stats.append(d); });
    nodes.push(stats, el('p', 'rewards', `+${reward.xp} XP and +${reward.coins} coins`));
    if (reward.levelUp) nodes.push(el('p', 'gold', `Level up! You are now level ${reward.levelUp}.`));
    UI.modal({
      title: result.title, nodes, cls: result.win ? 'win' : 'lose',
      actions: [
        { label: 'Play again', cls: 'btn-primary', run: restart },
        { label: 'Leaderboard', run: () => App.go('leaderboard', { quit: true }) },
        { label: 'Arcade hub', run: () => App.go('home', { quit: true }) }
      ],
      onClose: () => showOverlay('Run complete', null, [['Play again', 'btn-primary', restart], ['Arcade hub', 'btn-ghost', () => App.go('home', { quit: true })]])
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
    reward.unlocked.forEach((a, i) => setTimeout(() => { UI.toast('Achievement unlocked', a.name, a.icon, 'ach-toast'); Sfx.play('unlock'); }, 700 + i * 600));
    if (reward.dailyDone) setTimeout(() => UI.toast('Daily challenge complete', '+100 XP and +50 coins', '\u2B50', 'ach-toast'), 500);
  }

  // Pointer input on the canvas (catcher drag, snowball throw, intro skip)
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
  function buildPanels() {
    $$('[data-pair]').forEach(panel => {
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
      openBtn.addEventListener('click', () => {
        // A separate window keeps the game visible (hidden tabs are paused by browsers)
        const win = window.open(controllerUrl(), 'npa-controller', 'popup=yes,width=420,height=760');
        if (!win) UI.toast('Pop-up blocked', 'Use Copy link and paste it into a new window.', '\u26A0\uFE0F');
      });
      row.append(code, copyBtn, openBtn, linkBtn, newBtn);
      panel.append(el('h2', '', 'Two-screen controller'),
        el('p', '', 'Turn a second window into a gamepad. Both screens must be in the same browser on this device; it does not pair over the internet.'),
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

  return { isController, connected, telemetry, init: () => (isController ? initController() : initGame()) };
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
    Draw.circle(c, d * 0.73, d * 0.23, R * 0.1, '#fdf3cf');
    Draw.mountains(c, d, d * 0.76, d * 0.34, d * 0.5, d * 0.08, '#223a78', '#a9c0ee');
    Draw.circle(c, d * 0.25, d * 1.18, R * 0.86, '#cfe0fb');
    Draw.circle(c, d * 0.76, d * 1.2, R * 0.9, '#eaf3ff');
    // Workshop with glowing windows
    const hx = d * 0.5, hy = d * 0.79, u = R / 100;
    Draw.rrect(c, hx - 30 * u, hy - 34 * u, 60 * u, 40 * u, 3 * u, '#a23c43');
    Draw.poly(c, [[hx - 40 * u, hy - 31 * u], [hx, hy - 66 * u], [hx + 40 * u, hy - 31 * u]], '#f4f8ff');
    Draw.rrect(c, hx + 14 * u, hy - 66 * u, 9 * u, 18 * u, u, '#7a2b33');
    Draw.rrect(c, hx - 7 * u, hy - 16 * u, 14 * u, 22 * u, 6 * u, '#46191d');
    const glow = 0.75 + Math.sin(t * 3) * 0.25;
    c.globalAlpha = glow;
    [-23, 12].forEach(dx => Draw.rrect(c, hx + dx * u, hy - 24 * u, 11 * u, 11 * u, 2 * u, '#ffd97a'));
    c.globalAlpha = 1;
    for (let i = 0; i < 3; i++) Draw.circle(c, hx + 19 * u + Math.sin(t + i * 2) * 4 * u, hy - 74 * u - ((t * 9 + i * 12) % 34) * u, (3 + i) * u, 'rgba(230,238,255,.28)');
    Draw.pine(c, d * 0.19, d * 0.83, 58 * u, true);
    Draw.pine(c, d * 0.3, d * 0.79, 36 * u, true);
    Draw.pine(c, d * 0.82, d * 0.84, 64 * u, true);
    Draw.snowman(c, d * 0.69, d * 0.82, 13 * u);
    Draw.gift(c, d * 0.4, d * 0.855, 13 * u, '#2fc48d');
    // Santa's sleigh circling the sky
    const a = t * 0.45, sx = d * 0.5 + Math.cos(a) * R * 0.6, sy = d * 0.3 + Math.sin(a * 2) * R * 0.09;
    c.save(); c.translate(sx, sy); c.scale((Math.sin(a) > 0 ? -1 : 1) * R / 420, R / 420);
    c.translate(-55, 0); Draw.team(c, t, 2, t * 9, 0.8); Draw.sleigh(c, t);
    c.restore();
    // Snow: gravity pulls flakes back down after a shake
    for (const f of flakes) {
      f.vx *= 1 - 1.3 * dt; f.vy += (f.s * 3 - f.vy * 1.6) * dt;
      f.x += (f.vx + Math.sin(t + f.r * 7) * 0.02) * dt; f.y += (f.vy + f.s) * dt;
      if (f.y > 1) { f.y = -1; f.x = rand(-1, 1); f.vy = 0; }
      if (f.x > 1) f.x = -1; if (f.x < -1) f.x = 1;
      Draw.circle(c, R + f.x * R, R + f.y * R, f.r * u * 0.9, 'rgba(255,255,255,.85)');
    }
    c.restore();
    // Glass shine
    c.strokeStyle = 'rgba(220,238,255,.55)'; c.lineWidth = 2.5; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = R * 0.045; c.lineCap = 'round';
    c.beginPath(); c.arc(cx, cy, R * 0.86, Math.PI * 1.08, Math.PI * 1.36); c.stroke();
    // Wooden base with a gold plaque
    const by = cy + R * 0.88;
    Draw.poly(c, [[cx - R * 0.66, by], [cx + R * 0.66, by], [cx + R * 0.82, by + R * 0.38], [cx - R * 0.82, by + R * 0.38]], '#6d2b36');
    Draw.rrect(c, cx - R * 0.68, by - 4, R * 1.36, R * 0.09, 6, '#f6c667');
    Draw.rrect(c, cx - R * 0.86, by + R * 0.34, R * 1.72, R * 0.11, 8, '#4c1c27');
    Draw.rrect(c, cx - R * 0.34, by + R * 0.12, R * 0.68, R * 0.18, 5, '#f6c667');
    c.fillStyle = '#3a2000'; c.font = `700 ${R * 0.1}px Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('North Pole', cx, by + R * 0.215);
    c.restore();
  }
  function frame(now) {
    const dt = Math.min(MAX_DT, (now - last) / 1000);
    last = now; t += Settings.data.reduced ? dt * 0.15 : dt;
    draw(dt);
    raf = requestAnimationFrame(frame);
  }
  return {
    start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; }
  };
})();

/* ---------- Hub UI: cards, profile and daily challenge ---------- */
const Hub = (() => {
  /** Card artwork, drawn once on a canvas. */
  function art(canvas, id) {
    if (!canvas.offsetParent) return;
    const { ctx: c, w, h } = fitCanvas(canvas);
    Draw.world(c, w, h, 2, id.length * 70, 0.94);
    const s = Math.min(w / 320, h / 160);
    if (id === 'climber') {
      c.beginPath(); c.moveTo(0, h); c.lineTo(0, h * 0.78);
      c.bezierCurveTo(w * 0.25, h * 0.62, w * 0.4, h * 0.96, w * 0.62, h * 0.74);
      c.bezierCurveTo(w * 0.8, h * 0.56, w * 0.9, h * 0.7, w, h * 0.6); c.lineTo(w, h); c.closePath();
      c.fillStyle = '#eaf3ff'; c.fill();
      Draw.pine(c, w * 0.12, h * 0.76, 62 * s, true); Draw.pine(c, w * 0.88, h * 0.68, 80 * s, true);
      const k = Math.min(1.4 * s, w / 340);
      c.save(); c.translate(w * 0.22, h * 0.64); c.rotate(-0.1); c.scale(k, k);
      Draw.team(c, 1.4, 4, 2.1, 0.3); Draw.sleigh(c, 1.4); c.restore();
      Draw.snowfall(c, w, h, 3);
    } else if (id === 'catcher') {
      Draw.gift(c, w * 0.25, h * 0.3, 34 * s); Draw.gift(c, w * 0.72, h * 0.24, 28 * s, '#2fc48d');
      Draw.gift(c, w * 0.52, h * 0.45, 36 * s, '#e7a93f', '#fff6cf'); Draw.coal(c, w * 0.83, h * 0.55, 13 * s);
      c.save(); c.translate(w * 0.5, h * 0.82); c.scale(1.2 * s, 1.2 * s); Draw.sleigh(c, 0.8); c.restore();
    } else if (id === 'snowball') {
      Draw.rrect(c, -10, h * 0.82, w + 20, h * 0.3, 20, '#eaf3ff');
      Draw.snowman(c, w * 0.3, h * 0.64, 40 * s); Draw.ornament(c, w * 0.62, h * 0.48, 26 * s, '#d13b57');
      Draw.ornament(c, w * 0.83, h * 0.66, 17 * s, '#2fc48d'); Draw.star(c, w * 0.79, h * 0.24, 17 * s, '#ffd97a');
      Draw.circle(c, w * 0.48, h * 0.24, 11 * s, '#fff'); Draw.circle(c, w * 0.43, h * 0.2, 5 * s, 'rgba(255,255,255,.6)');
    } else {
      ['bell', 'tree', 'star'].forEach((name, i) => {
        c.save(); c.translate(w * 0.5 + (i - 1) * 82 * s, h * 0.52 + (i === 1 ? -8 : 6)); c.rotate((i - 1) * 0.15);
        Draw.rrect(c, -36 * s, -48 * s, 72 * s, 96 * s, 10, '#f4f8ff');
        c.translate(-32 * s, -32 * s); c.scale(0.64 * s, 0.64 * s); drawSymbol(c, name); c.restore();
      });
    }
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
        card.append(wrap, body);
        grid.append(card);
      });
    });
    let timer = 0;
    window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(drawArt, 150); });
  }
  function drawArt() { $$('canvas[data-art]').forEach(c => art(c, c.dataset.art)); }

  /** Update text in place; nothing is rebuilt. */
  function refresh() {
    const p = Profile.data, level = Profile.level();
    const floor = Profile.levelFloor(level), next = Profile.levelFloor(level + 1);
    const badges = ACHIEVEMENTS.filter(a => p.achievements[a.id]).length;
    $('#chipName').textContent = p.name;
    $('#chipAvatar').textContent = p.name.charAt(0).toUpperCase();
    $('#chipLevel').textContent = `Level ${level}`;
    if (document.activeElement !== $('#nickname')) $('#nickname').value = p.name;
    $('#pLevel').textContent = `Level ${level}`;
    $('#pXpText').textContent = `${fmt(p.xp - floor)} / ${fmt(next - floor)} XP to level ${level + 1}`;
    const pct = Math.round((p.xp - floor) / (next - floor) * 100);
    $('#xpBar').style.width = pct + '%';
    $('#xpBarWrap').setAttribute('aria-valuenow', pct);
    $('#pXp').textContent = fmt(p.xp);
    $('#pCoins').textContent = fmt(p.coins);
    $('#pPlayed').textContent = fmt(p.played);
    $('#pBest').textContent = fmt(Math.max(0, ...GAME_IDS.map(id => p.best[id] || 0)));
    $('#pAch').textContent = `${badges} / ${ACHIEVEMENTS.length}`;
    $$('[data-best]').forEach(n => { n.textContent = fmt(p.best[n.dataset.best] || 0); });

    const daily = Daily.today();
    const progress = Math.min(daily.goal, daily.state.progress);
    $('#dailyText').textContent = daily.text;
    $('#dailyBar').style.width = progress / daily.goal * 100 + '%';
    $('#dailyProgress').textContent = daily.state.done ? 'Completed today' : `${progress} of ${daily.goal}, worth 100 XP and 50 coins`;
    $('#dailyPlay').dataset.play = daily.game;

    const resume = $('#resumePill');
    resume.hidden = !(Host.id && Host.state === 'paused');
    if (!resume.hidden) resume.textContent = `Resume your ${GAMES[Host.id].title} run`;

    const grid = $('#achGrid');
    if (!grid.childElementCount) {
      ACHIEVEMENTS.forEach((a, i) => {
        const li = el('li', 'ach'); li.dataset.ach = a.id; li.style.setProperty('--i', i);
        const icon = el('span', 'ach-icon', a.icon); icon.setAttribute('aria-hidden', 'true');
        const text = el('div'); text.append(el('h3', '', a.name), el('p', '', a.text), el('small'));
        li.append(icon, text); grid.append(li);
      });
    }
    ACHIEVEMENTS.forEach(a => {
      const li = $(`[data-ach="${a.id}"]`), when = p.achievements[a.id];
      li.classList.toggle('done', !!when);
      $('small', li).textContent = when ? `Unlocked ${when}` : 'Locked';
    });
    $('#achSummary').textContent = `${badges} of ${ACHIEVEMENTS.length} unlocked. Each one is worth 75 XP and 20 coins.`;
  }

  function saveNickname() {
    const name = cleanName($('#nickname').value);
    if (!name) { $('#nickname').value = Profile.data.name; UI.toast('Nickname needed', 'Use 1 to 14 characters.', '\u26A0\uFE0F'); return; }
    if (name === Profile.data.name) return;
    Profile.data.name = name; Profile.save();
    $('#nickname').value = name;
    refresh();
    UI.toast('Nickname saved', name);
  }

  return { buildCards, drawArt, refresh, saveNickname };
})();

/* ---------- App router ---------- */
/* ---------- 3D backdrop: mountain layers that shift with pointer and scroll ---------- */
const Backdrop = (() => {
  const canvas = el('canvas'); canvas.id = 'bg3d'; canvas.setAttribute('aria-hidden', 'true');
  $('.sky').append(canvas);
  let px = 0, py = 0, tx = 0, ty = 0, last = 0;

  function draw(t) {
    const { ctx: c, w, h } = fitCanvas(canvas);
    c.clearRect(0, 0, w, h);
    const sc = Math.min(window.scrollY, 600) * 0.05;
    const layer = (depth, base, height, span, colors) => {
      c.save(); c.translate(0, py * depth * 0.4 - sc * depth / 40);
      Draw.ridge(c, w, h * base, h * height, span, px * depth + t * depth * 0.08, ...colors);
      c.restore();
    };
    layer(14, 0.86, 0.3, 360, ['#1d3064', '#121f49', '#7d95cc', '#4f66a3']);
    layer(30, 0.95, 0.24, 280, ['#24407c', '#152656', '#a9bfea', '#6c85bd']);
    c.save(); c.translate(-px * 45, py * 18);
    const hill = x => h * 0.93 + Math.sin(x * 0.008) * 18;
    c.beginPath(); c.moveTo(-60, h + 40);
    for (let x = -60; x <= w + 60; x += 20) c.lineTo(x, hill(x));
    c.lineTo(w + 60, h + 40); c.closePath();
    c.fillStyle = Draw.shade(c, 0, h * 0.9, 0, h, ['#4a67a8', '#1b2c5e']); c.fill();
    for (let i = 0; i * 140 < w + 140; i++) Draw.pine(c, i * 140 + i * 53 % 60, hill(i * 140) + 14, 34 + i * 29 % 34, false);
    c.restore();
  }
  function frame(now) {
    requestAnimationFrame(frame);
    // 30 fps is plenty here, and games keep the whole frame budget
    if (now - last < 33 || document.body.classList.contains('playing')) return;
    last = now;
    const still = Settings.data.reduced;
    px += ((still ? 0 : tx) - px) * 0.08; py += ((still ? 0 : ty) - py) * 0.08;
    draw(still ? 0 : now / 1000);
  }
  addEventListener('pointermove', e => { tx = e.clientX / innerWidth - 0.5; ty = e.clientY / innerHeight - 0.5; }, { passive: true });

  // Cards lean toward the pointer in 3D
  let tilted = null;
  document.addEventListener('pointermove', e => {
    const card = e.pointerType === 'mouse' && !Settings.data.reduced && e.target.closest ? e.target.closest('.game-card') : null;
    if (tilted && tilted !== card) tilted.style.transform = '';
    tilted = card;
    if (!card) return;
    const r = card.getBoundingClientRect(), max = card.classList.contains('featured') ? 4 : 7;
    const rx = (0.5 - (e.clientY - r.top) / r.height) * max, ry = ((e.clientX - r.left) / r.width - 0.5) * max;
    card.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-6px)`;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { if (tilted) tilted.style.transform = ''; });

  return { start() { requestAnimationFrame(frame); } };
})();

const App = (() => {
  let view = 'home';
  const NAV = ['home', 'games', 'leaderboard', 'achievements', 'settings'];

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
    window.scrollTo(0, 0);
    if (name === 'home') Globe.start(); else Globe.stop();
    Hub.refresh();
    if (name === 'home' || name === 'games') Hub.drawArt();
    if (name === 'leaderboard') Leaderboard.render();
    Pair.telemetry();
  }

  function go(name, opts = {}) {
    UI.close(true);
    if (name === view && name !== 'play') { window.scrollTo({ top: 0, behavior: Settings.data.reduced ? 'auto' : 'smooth' }); return; }
    if (view === 'play' && Host.state === 'running') Host.pause(true);
    Transition.run(() => {
      show(name, opts);
      if (opts.after) opts.after();
      const h = $(`.view[data-view="${name}"] h1`);
      if (h && name !== 'play') { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    });
  }

  function play(gameId) {
    if (!FACTORIES[gameId]) return;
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
      nodes: [el('p', '', 'This erases XP, coins, records, achievements and the local leaderboard. It cannot be undone.')],
      actions: [
        { label: 'Keep my progress' },
        { label: 'Erase everything', cls: 'btn-danger', run: () => { Host.destroy(); Profile.reset(); Leaderboard.clear(); Hub.refresh(); UI.toast('Progress reset', 'A fresh sleigh awaits.'); } }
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
  // One delegated listener covers every navigation and play button
  document.addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]'), play = e.target.closest('[data-play]');
    if (e.target.closest('button')) { Sfx.init(); if (!e.target.closest('.pedal, .pad, .mcard')) Sfx.play('click'); }
    if (play) App.play(play.dataset.play);
    else if (nav) App.go(nav.dataset.nav);
  });
  $('#exploreBtn').addEventListener('click', () => $('#homeGames').scrollIntoView({ behavior: Settings.data.reduced ? 'auto' : 'smooth' }));
  $('#profileChip').addEventListener('click', () => {
    const focusProfile = () => { $('#dashboard').scrollIntoView({ block: 'center' }); $('#nickname').focus({ preventScroll: true }); };
    if (App.view === 'home') focusProfile(); else App.go('home', { after: focusProfile });
  });
  $('#saveNick').addEventListener('click', Hub.saveNickname);
  $('#nickname').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); Hub.saveNickname(); } });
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
  $('#lbReset').addEventListener('click', () => UI.modal({
    title: 'Reset the leaderboard?',
    nodes: [el('p', '', 'All saved runs in this browser are removed. Your XP and achievements stay.')],
    actions: [{ label: 'Cancel' }, { label: 'Reset leaderboard', cls: 'btn-danger', run: () => { Leaderboard.clear(); Leaderboard.render(); UI.toast('Leaderboard cleared', 'The board is yours to claim.'); } }]
  }));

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
  const aimKeys = { arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down', ' ': 'fire', enter: 'fire' };
  document.addEventListener('keydown', e => {
    if (App.view !== 'play' || UI.isOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.matches('input, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'r') { Host.restart(); return; }
    if (k === 'p' || k === 'escape') { Host.pause(); return; }
    if (Host.state !== 'running') return;
    if ((k === ' ' || k === 'enter') && e.target.matches('button')) {
      if (Host.id === 'memory' || e.target.closest('.play-bar')) return;   // let buttons work normally
    }
    if (Host.game.skipIntro) Host.game.skipIntro();
    if (Host.id === 'snowball' && aimKeys[k]) { e.preventDefault(); if (!(e.repeat && aimKeys[k] === 'fire')) Host.game.key(aimKeys[k]); return; }
    if (keymap[k] && Host.id !== 'memory') { e.preventDefault(); Input.set('keys', keymap[k], true); }
  });
  document.addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    if (keymap[k]) Input.set('keys', keymap[k], false);
  });

  // Releasing controls when focus or visibility changes prevents stuck pedals
  window.addEventListener('blur', () => { Input.release('keys'); Input.release('touch'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && App.view === 'play') Host.pause(true); });

  // Another tab changed the saved profile: stay in step
  window.addEventListener('storage', e => { if (e.key === 'npa.profile.v1') { Profile.reload(); Hub.refresh(); } });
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
  Backdrop.start();
  if (new URLSearchParams(location.search).get('mode') === 'game') App.play('climber');
}

init();
})();
