(() => {
  "use strict";

  /*
   * Reading guide: start at startGame() near the end of this file.
   *   SleighSync.getInput() combines keyboard, touch and co-pilot pedals.
   *   SleighEngine.step() advances the race in small, fixed time steps.
   *   simulate() runs the rules. render() draws them. snapshot() reports them.
   *   SleighSync.publishTelemetry() updates the dashboard and remote.
   * All game code lives here so index.html also works directly from disk.
   */

  // Race settings. Distances are metres and durations are seconds.
  const peaks = [500, 1000, 1500];
  const GIFT_POINTS = 25;
  const TURBO_DRAIN = 30;     // Percentage points per second of boost
  const MAGNET_DURATION = 4.5;
  const STABILIZE_COOLDOWN = 7;
  const UNITS_PER_METRE = 25;
  const FIRST_GIFT_X = 470;   // Pickup positions use world units
  const GIFT_SPACING = 740;

  /* ==========================================================================
   * 1. PROCEDURAL WEB AUDIO SFX (Zero external audio files)
   * ========================================================================== */
  const SleighAudio = (() => {
    let ctx = null;
    let noiseBuffer = null;
    let loopNoiseBuffer = null;
    let masterGain = null;
    let ambienceGain = null;
    let windFilter = null;
    let windGain = null;
    let glideOsc = null;
    let glideFilter = null;
    let glideGain = null;
    let iceFilter = null;
    let iceGain = null;
    let muted = false;
    let loopActive = false;
    let lastLowFuelAt = 0;
    let lastIceSfxAt = 0;
    let nextBellAt = 0;

    function ensureContext() {
      if (muted) return null;
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        masterGain = ctx.createGain();
        masterGain.gain.value = muted ? 0 : 1;
        masterGain.connect(ctx.destination);
      }
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      if (!noiseBuffer && ctx) {
        const length = Math.floor(ctx.sampleRate * 0.6);
        noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      }
      if (!loopNoiseBuffer && ctx) {
        const length = Math.floor(ctx.sampleRate * 2.0);
        loopNoiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = loopNoiseBuffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.950 * b2 + white * 0.048;
          data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.06) * 1.4));
        }
      }
      return ctx;
    }

    function ensureAmbienceGraph() {
      const c = ensureContext();
      if (!c || ambienceGain) return c;

      ambienceGain = c.createGain();
      ambienceGain.gain.value = 0.0001;
      ambienceGain.connect(masterGain);

      const windSrc = c.createBufferSource();
      windSrc.buffer = loopNoiseBuffer;
      windSrc.loop = true;
      windFilter = c.createBiquadFilter();
      windFilter.type = "bandpass";
      windFilter.frequency.value = 280;
      windFilter.Q.value = 1.3;
      windGain = c.createGain();
      windGain.gain.value = 0.015;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(ambienceGain);
      windSrc.start();

      glideOsc = c.createOscillator();
      glideOsc.type = "triangle";
      glideOsc.frequency.value = 72;
      glideFilter = c.createBiquadFilter();
      glideFilter.type = "lowpass";
      glideFilter.frequency.value = 210;
      glideGain = c.createGain();
      glideGain.gain.value = 0.0001;
      glideOsc.connect(glideFilter);
      glideFilter.connect(glideGain);
      glideGain.connect(ambienceGain);
      glideOsc.start();

      const iceSrc = c.createBufferSource();
      iceSrc.buffer = loopNoiseBuffer;
      iceSrc.loop = true;
      iceFilter = c.createBiquadFilter();
      iceFilter.type = "bandpass";
      iceFilter.frequency.value = 1900;
      iceFilter.Q.value = 4.5;
      iceGain = c.createGain();
      iceGain.gain.value = 0.0001;
      iceSrc.connect(iceFilter);
      iceFilter.connect(iceGain);
      iceGain.connect(ambienceGain);
      iceSrc.start();

      return c;
    }

    function dest() {
      return masterGain || ctx.destination;
    }

    function tone(freq, dur, type, delay, vol, endFreq = null) {
      const c = ensureContext();
      if (!c) return;
      const t0 = c.currentTime + delay;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(dest());
      osc.start(t0);
      osc.stop(t0 + dur + 0.01);
    }

    function filteredNoise(dur, delay, filterType, startHz, endHz, q, vol) {
      const c = ensureContext();
      if (!c || !noiseBuffer) return;
      const t0 = c.currentTime + delay;
      const src = c.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = c.createBiquadFilter();
      filter.type = filterType;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(startHz, t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, endHz), t0 + dur);
      const gain = c.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest());
      src.start(t0);
      src.stop(t0 + dur + 0.01);
    }

    function playBellChime(speedRatio) {
      const c = ensureContext();
      if (!c) return;
      const jitter = 0.985 + Math.random() * 0.03;
      const base = 2093 * jitter;
      const vol = 0.013 + speedRatio * 0.013;
      tone(base, 0.085, "sine", 0, vol);
      tone(base * 1.26, 0.07, "sine", 0.004, vol * 0.65);
      filteredNoise(0.022, 0, "highpass", 5200, 6800, 1.5, vol * 0.55);
    }

    function setActiveLoop(active) {
      loopActive = Boolean(active) && !muted && !document.hidden;
      if (!ctx || !ambienceGain) return;
      const now = ctx.currentTime;
      ambienceGain.gain.setTargetAtTime(loopActive ? 1.0 : 0.0001, now, loopActive ? 0.08 : 0.05);
    }

    function updateMotion(snap, nowMs = performance.now()) {
      const shouldPlay = !muted && !document.hidden && snap && snap.phase === "running";
      if (!shouldPlay) {
        setActiveLoop(false);
        return;
      }
      const c = ensureAmbienceGraph();
      if (!c) return;
      setActiveLoop(true);

      const now = c.currentTime;
      const speedKmh = Math.max(0, Math.abs(Number(snap.speedKmh) || 0));
      const ratio = Math.min(1, speedKmh / 125);
      const grounded = !snap.airborne;
      const boostBoost = snap.turboActive ? 1 : 0;

      windFilter.frequency.setTargetAtTime(260 + ratio * 920 + boostBoost * 320, now, 0.08);
      windGain.gain.setTargetAtTime(0.014 + ratio * 0.03 + boostBoost * 0.014, now, 0.08);

      const snowGlideVol = grounded && !snap.onIce && speedKmh > 4 ? 0.006 + ratio * 0.015 : 0.0001;
      glideOsc.frequency.setTargetAtTime(68 + ratio * 74, now, 0.07);
      glideFilter.frequency.setTargetAtTime(170 + ratio * 150, now, 0.07);
      glideGain.gain.setTargetAtTime(snowGlideVol, now, 0.06);

      const iceVol = grounded && snap.onIce && speedKmh > 6 ? 0.018 + ratio * 0.025 : 0.0001;
      iceFilter.frequency.setTargetAtTime(1700 + ratio * 1800, now, 0.06);
      iceGain.gain.setTargetAtTime(iceVol, now, 0.05);

      if (speedKmh >= 8 && nowMs >= nextBellAt) {
        playBellChime(ratio);
        const intervalMs = 680 - ratio * 485;
        nextBellAt = nowMs + intervalMs * (0.9 + Math.random() * 0.2);
      }
    }

    function play(kind, opts = {}) {
      if (muted) return;
      const streak = Math.min(opts.streak || 1, 8);
      switch (kind) {
        case "coin":
        case "gift": {
          const base = 783.99 * Math.pow(1.04, streak - 1);
          tone(base, 0.11, "triangle", 0, 0.11);
          tone(base * 1.5, 0.16, "sine", 0.035, 0.09);
          tone(base * 2.0, 0.22, "sine", 0.07, 0.07);
          filteredNoise(0.11, 0, "bandpass", 3400, 4800, 5.5, 0.04);
          break;
        }
        case "turbo": {
          filteredNoise(0.5, 0, "bandpass", 260, 2400, 2.2, 0.15);
          filteredNoise(0.3, 0.16, "highpass", 1800, 4200, 1.2, 0.06);
          [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            tone(f, 0.22, "triangle", idx * 0.045, 0.08, f * 1.03);
          });
          break;
        }
        case "magnet": {
          filteredNoise(0.42, 0, "bandpass", 380, 2600, 3.2, 0.09);
          [523.25, 659.25, 783.99, 987.77, 1174.66].forEach((f, idx) => {
            tone(f, 0.24, "sine", idx * 0.038, 0.085, f * 1.015);
          });
          break;
        }
        case "stabilize": {
          tone(210, 0.18, "sine", 0, 0.13, 620);
          filteredNoise(0.22, 0, "highpass", 1200, 4400, 1.8, 0.1);
          tone(880, 0.12, "triangle", 0.03, 0.09);
          tone(1318.5, 0.2, "sine", 0.07, 0.095);
          break;
        }
        case "ice": {
          const now = performance.now();
          if (now - lastIceSfxAt < 480) return;
          lastIceSfxAt = now;
          filteredNoise(0.22, 0, "bandpass", 2200, 5200, 4.2, 0.07);
          tone(2489, 0.09, "sine", 0.01, 0.035, 2217);
          tone(3136, 0.11, "sine", 0.04, 0.025, 2793);
          break;
        }
        case "fuel": {
          tone(175, 0.075, "sine", 0.0, 0.12, 340);
          tone(215, 0.075, "sine", 0.07, 0.12, 410);
          tone(265, 0.085, "sine", 0.14, 0.12, 500);
          tone(659.25, 0.14, "triangle", 0.22, 0.1);
          tone(880.0, 0.22, "sine", 0.29, 0.1);
          break;
        }
        case "flip": {
          [523.25, 659.25, 783.99, 987.77, 1174.66].forEach((f, idx) => {
            tone(f, 0.18, idx % 2 ? "sine" : "triangle", idx * 0.045, 0.095);
          });
          filteredNoise(0.14, 0.08, "bandpass", 3200, 5200, 4.0, 0.04);
          break;
        }
        case "crash": {
          setActiveLoop(false);
          tone(138, 0.24, "sine", 0, 0.18, 36);
          filteredNoise(0.32, 0, "lowpass", 680, 140, 1.0, 0.18);
          tone(1480, 0.07, "triangle", 0.05, 0.04, 1120);
          tone(1240, 0.09, "triangle", 0.11, 0.03, 940);
          break;
        }
        case "lowFuel": {
          const now = performance.now();
          if (now - lastLowFuelAt < 1400) return;
          lastLowFuelAt = now;
          tone(440, 0.09, "sine", 0, 0.07, 390);
          break;
        }
        case "airtime": {
          tone(659.25, 0.11, "triangle", 0, 0.08);
          tone(987.77, 0.16, "sine", 0.055, 0.085);
          break;
        }
        case "stageClear":
        case "win": {
          setActiveLoop(false);
          const fanfare = [
            [523.25, 0, 0.14],
            [659.25, 0.09, 0.14],
            [783.99, 0.18, 0.14],
            [1046.5, 0.28, 0.28],
            [783.99, 0.44, 0.14],
            [1046.5, 0.56, 0.48]
          ];
          fanfare.forEach(([f, delay, dur]) => {
            tone(f, dur, "triangle", delay, 0.11);
            tone(f * 2, dur * 0.85, "sine", delay + 0.015, 0.045);
          });
          filteredNoise(0.28, 0.26, "bandpass", 2800, 5600, 3.5, 0.055);
          break;
        }
        case "pair": {
          tone(587.33, 0.09, "triangle", 0, 0.09);
          tone(880.0, 0.16, "triangle", 0.07, 0.09);
          break;
        }
      }
    }

    return {
      play,
      updateMotion,
      setActiveLoop,
      setMuted(next) {
        muted = Boolean(next);
        if (ctx && masterGain) {
          masterGain.gain.setTargetAtTime(muted ? 0.0001 : 1.0, ctx.currentTime, 0.03);
        }
        if (muted) setActiveLoop(false);
        return muted;
      },
      isMuted: () => muted,
      unlock: ensureContext
    };
  })();

  /* ==========================================================================
   * 2. INPUT, PAIRING & TWO-SCREEN BROADCASTCHANNEL SYNC (PS 6)
   * ========================================================================== */
  const timeLabel = seconds => seconds == null ? "—" : seconds.toFixed(1) + "s";
  const nextLabel = metres => `Next Peak (${metres} m)`;

  const SleighSync = (() => {
    // Phone Chrome hides the race when a new tab opens. Keep both roles together.
    const phoneLayout = matchMedia("(pointer: coarse)");
    const touchDevice = phoneLayout.matches;
    const isController = !touchDevice && new URLSearchParams(location.search).get("mode") === "controller";
    const phoneRadar = document.getElementById("mobile-radar");
    const phoneAlert = document.getElementById("mobile-alert");
    let integrated = false;
    let lastPhoneDraw = 0;
    const role = isController ? "controller" : "game";
    const roomCode = isController ? "" : String(Math.floor(1000 + Math.random() * 9000));

    const held = { brake: new Set(), gas: new Set(), turbo: new Set() };
    const remoteInput = { brake: false, gas: false, turbo: false };

    // Only the controller that completed the handshake can send driving commands.
    const padId = isController ? Math.random().toString(36).slice(2) : "";
    let activePad = "";
    let channel = null;
    let targetCode = "";
    let paired = false;
    let pairTimer = 0;
    let lastSeen = 0;
    let lastTelemetrySentAt = 0;
    let lastRadarSentAt = 0;
    let lastControllerRadar = null;

    let latestTelemetry = {
      phase: "landing",
      outcome: "",
      won: false,
      reason: "",
      speedKmh: 0,
      fuelPct: 100,
      turboPct: 100,
      turboActive: false,
      distanceM: 0,
      bestM: 0,
      elapsed: 0,
      bestTime: null,
      score: 0,
      flips: 0,
      onIce: false,
      magnetCharge: 0,
      magnetActive: false,
      magnetRemaining: 0,
      stabilizeCooldown: 0,
      stabilizeReady: false,
      tiltDanger: false,
      alertTone: "clear",
      alertText: "Trail clear — ready to climb",
      radar: null
    };

    let onStartRequested = () => {};
    let onAction = () => {};
    let padPhase = "landing";

    function formatStageTime(sec) {
      const s = Math.max(0, Number(sec) || 0);
      const mins = Math.floor(s / 60);
      const rem = s - mins * 60;
      const whole = Math.floor(rem);
      const tenths = Math.floor((rem - whole) * 10);
      return `${mins}:${String(whole).padStart(2, "0")}.${tenths}`;
    }

    function requestAction(action) {
      if (!isController) {
        if (activePad && (action === "magnet" || action === "stabilize")) return;
        return onAction(action);
      }
      if (paired && channel) {
        sendMessage({ role, type: "command", action, code: targetCode, pingAt: Date.now() });
      }
    }

    function releasePedals() {
      remoteInput.gas = remoteInput.brake = remoteInput.turbo = false;
      clearAllLocalInputs();
    }
    const statusEl = document.getElementById("status");
    const pedalEls = {
      brake: document.getElementById("pedal-brake"),
      gas: document.getElementById("pedal-gas"),
      turbo: document.getElementById("pedal-turbo")
    };

    function getLocalInput() {
      return {
        brake: held.brake.size > 0,
        gas: held.gas.size > 0,
        turbo: held.turbo.size > 0
      };
    }

    function getInput() {
      const local = getLocalInput();
      return {
        brake: local.brake || remoteInput.brake,
        gas: local.gas || remoteInput.gas,
        turbo: local.turbo || remoteInput.turbo
      };
    }

    function refreshPedalVisuals() {
      const active = isController ? getLocalInput() : getInput();
      if (pedalEls.brake) pedalEls.brake.classList.toggle("pressed", active.brake);
      if (pedalEls.gas) pedalEls.gas.classList.toggle("pressed", active.gas);
      if (pedalEls.turbo) pedalEls.turbo.classList.toggle("pressed", active.turbo);
    }

    function setInputSource(action, sourceId, isDown) {
      if (isDown && (isController ? padPhase : latestTelemetry.phase) === "paused") return;
      const bucket = held[action];
      if (!bucket) return;
      const prev = bucket.size > 0;
      if (isDown) bucket.add(sourceId);
      else bucket.delete(sourceId);
      if (prev !== (bucket.size > 0)) {
        refreshPedalVisuals();
        if (isController) sendControllerInput();
      }
    }

    function clearAllLocalInputs() {
      held.brake.clear();
      held.gas.clear();
      held.turbo.clear();
      refreshPedalVisuals();
      if (isController) sendControllerInput();
    }

    function showConnection(connected) {
      if (!isController) document.getElementById("solo-abilities").hidden = connected;
      if (!statusEl) return;
      statusEl.classList.toggle("connected", connected);
      if (connected) statusEl.textContent = isController ? "Game linked" : "Co-pilot linked";
      else if (!isController) statusEl.textContent = integrated ? "Touch controls" : "Solo mode";
      else if (!channel || location.protocol === "file:") statusEl.textContent = "Try hosted game";
      else statusEl.textContent = "Enter room code";
    }

    function sendControllerInput(type = "input") {
      if (!channel || !isController || !paired || !targetCode) return;
      sendMessage({
        role,
        type,
        code: targetCode,
        input: getLocalInput(),
        pingAt: Date.now()
      });
    }

    function sendGameState(type = "state", echoAt = 0, force = false) {
      if (!channel || isController || !activePad) return;
      const now = performance.now();
      if (!force && type === "state" && !echoAt && now - lastTelemetrySentAt < 65) return;
      lastTelemetrySentAt = now;
      const includeRadar = force || (now - lastRadarSentAt >= 85);
      if (includeRadar) lastRadarSentAt = now;
      const payload = includeRadar
        ? latestTelemetry
        : { ...latestTelemetry, radar: undefined };
      sendMessage({ role, type, code: roomCode, ...payload, echoAt });
    }

    function drawPadRadar(radar, canvas = document.getElementById("pad-radar")) {
      if (!canvas || !radar || !Array.isArray(radar.samples) || radar.samples.length < 2) return;

      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const cssW = canvas.clientWidth || 360;
      const cssH = canvas.clientHeight || 66;
      const targetW = Math.round(cssW * ratio);
      const targetH = Math.round(cssH * ratio);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const c = canvas.getContext("2d");
      c.save();
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, cssW, cssH);

      const samples = radar.samples;
      const span = radar.span || 700;
      const padX = 14;
      const padTop = 19;
      const padBot = 7;
      const plotW = cssW - padX * 2;
      const plotH = cssH - padTop - padBot;

      let minY = Math.min(0, ...samples);
      let maxY = Math.max(0, ...samples);
      if (radar.sledElev != null) { minY = Math.min(minY, radar.sledElev); maxY = Math.max(maxY, radar.sledElev); }
      if (radar.nearest) { minY = Math.min(minY, radar.nearest.dy); maxY = Math.max(maxY, radar.nearest.dy); }
      const range = Math.max(130, maxY - minY);
      const midY = (minY + maxY) / 2;
      const toX = dx => padX + (Math.max(0, Math.min(span, dx)) / span) * plotW;
      const toY = elev => padTop + plotH * 0.5 - ((elev - midY) / range) * (plotH * 0.78);
      const elevAt = dx => {
        const exact = (Math.max(0, Math.min(span, dx)) / span) * (samples.length - 1);
        const i0 = Math.min(samples.length - 2, Math.max(0, Math.floor(exact)));
        return samples[i0] + (samples[i0 + 1] - samples[i0]) * (exact - i0);
      };

      c.beginPath();
      c.moveTo(toX(0), cssH);
      for (let i = 0; i < samples.length; i++) c.lineTo(toX((i / (samples.length - 1)) * span), toY(samples[i]));
      c.lineTo(toX(span), cssH);
      c.closePath();
      const fill = c.createLinearGradient(0, padTop, 0, cssH);
      fill.addColorStop(0, "rgba(111, 255, 210, 0.25)");
      fill.addColorStop(1, "rgba(25, 76, 132, 0.06)");
      c.fillStyle = fill;
      c.fill();

      const stepDx = span / (samples.length - 1);
      c.lineWidth = 2.2;
      c.lineCap = "round";
      for (let i = 0; i < samples.length - 1; i++) {
        const slopeRatio = (samples[i + 1] - samples[i]) / stepDx;
        c.strokeStyle = slopeRatio > 0.36 ? "#ff7a8a" : slopeRatio > 0.2 ? "#ffd966" : "#7be7ff";
        c.beginPath();
        c.moveTo(toX(i * stepDx), toY(samples[i]));
        c.lineTo(toX((i + 1) * stepDx), toY(samples[i + 1]));
        c.stroke();
      }

      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
      if (Array.isArray(radar.ice)) {
        for (let k = 0; k < radar.ice.length; k++) {
          const patch = radar.ice[k];
          const segs = 6;
          c.save();
          c.lineWidth = 4.6;
          c.strokeStyle = `rgba(130, 245, 255, ${(0.48 + 0.32 * pulse).toFixed(2)})`;
          c.beginPath();
          for (let s = 0; s <= segs; s++) {
            const dx = patch.dx0 + ((patch.dx1 - patch.dx0) * s) / segs;
            const px = toX(dx);
            const py = toY(elevAt(dx));
            if (s === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
          c.stroke();
          c.lineWidth = 1.8;
          c.strokeStyle = "#ffffff";
          c.stroke();
          const midDx = (patch.dx0 + patch.dx1) * 0.5;
          const mx = toX(midDx);
          const my = toY(elevAt(midDx)) - 5;
          c.fillStyle = "#e6ffff";
          c.beginPath();
          c.moveTo(mx, my - 3); c.lineTo(mx + 2.5, my);
          c.lineTo(mx, my + 3); c.lineTo(mx - 2.5, my);
          c.closePath();
          c.fill();
          c.restore();
        }
      }

      if (radar.peakDx != null && radar.peakDx >= 0 && radar.peakDx <= span) {
        const pkx = toX(radar.peakDx);
        const pky = toY(elevAt(radar.peakDx));
        c.fillStyle = "#ffd966";
        c.beginPath();
        c.moveTo(pkx, pky - 9);
        c.lineTo(pkx + 3.5, pky - 3);
        c.lineTo(pkx - 3.5, pky - 3);
        c.closePath();
        c.fill();
      }

      if (radar.finishDx != null) {
        const fx = toX(radar.finishDx);
        const fy = toY(elevAt(radar.finishDx));
        c.strokeStyle = "#ffd966";
        c.lineWidth = 2;
        c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx, fy - 14); c.stroke();
        c.fillStyle = "#ff4564";
        c.fillRect(fx, fy - 14, 9, 6);
      }

      if (radar.nearest) {
        const px = toX(radar.nearest.dx);
        const py = toY(radar.nearest.dy);
        c.fillStyle = radar.nearest.magic ? "#6fffd2" : "#ffd966";
        c.beginPath();
        c.arc(px, py, radar.nearest.magic ? 4 : 3, 0, Math.PI * 2);
        c.fill();
      }

      if (radar.ghostDx != null) {
        const clampedDx = Math.max(0, Math.min(span, radar.ghostDx));
        const gx = toX(clampedDx);
        const gy = toY(elevAt(clampedDx)) - 4;
        const onRadar = radar.ghostDx >= 0 && radar.ghostDx <= span;
        c.save();
        c.fillStyle = onRadar ? "rgba(182, 240, 255, 0.36)" : "rgba(182, 240, 255, 0.22)";
        c.beginPath();
        c.arc(gx, gy, 6.5, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#9ef5ff";
        c.strokeStyle = "#ffffff";
        c.lineWidth = 1.2;
        c.beginPath();
        c.arc(gx, gy, 3.2, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.restore();
      }

      const sx = toX(0);
      const sy = toY(radar.sledElev ?? samples[0]);
      c.save();
      c.translate(sx, sy);
      c.rotate(radar.angle || 0);
      c.fillStyle = "#ff4564";
      c.strokeStyle = "#ffd966";
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(6, 0); c.lineTo(-5, -4); c.lineTo(-3, 0); c.lineTo(-5, 4); c.closePath();
      c.fill();
      c.stroke();
      c.restore();

      c.font = "700 9.5px ui-monospace, monospace";
      c.textAlign = "left";
      c.fillStyle = "rgba(158, 197, 235, 0.9)";
      let header = "RADAR +28m";
      if (radar.nextPeakDistM != null) {
        header += ` · PEAK ${radar.nextPeakDistM}m`;
      } else if (radar.finishDistM != null) {
        header += ` · FINISH ${radar.finishDistM}m`;
      }
      c.fillText(cssW < 275 ? "RADAR +28m" : header, 8, 12);

      let rightText = "";
      let rightColor = "#ffd966";
      if (radar.iceAheadM != null) {
        rightText = `ICE ${radar.iceAheadM}m`;
        rightColor = "#9bf8ff";
      } else if (radar.nearest) {
        rightText = (radar.nearest.magic ? "FUEL " : "GIFT ") + Math.max(1, Math.round(radar.nearest.dx / 25)) + "m";
        rightColor = radar.nearest.magic ? "#6fffd2" : "#ffd966";
      }
      if (radar.ghostDeltaM != null && cssW >= 300) {
        const gLabel = radar.ghostDeltaM >= 0 ? `GHOST +${radar.ghostDeltaM}m` : `GHOST ${radar.ghostDeltaM}m`;
        c.textAlign = "right";
        c.fillStyle = "#b8f6ff";
        c.fillText(rightText ? `${gLabel} · ${rightText}` : gLabel, cssW - 8, 12);
      } else if (rightText) {
        c.textAlign = "right";
        c.fillStyle = rightColor;
        c.fillText(rightText, cssW - 8, 12);
      }
      c.restore();
    }

    function renderAbilityState(t, prefix) {
      const magBtn = document.getElementById(`${prefix}-magnet`);
      const magState = document.getElementById(`${prefix}-magnet-state`);
      const magSub = document.getElementById(`${prefix}-magnet-sub`);
      const magCharge = Math.max(0, Math.min(1, Number(t.magnetCharge) || 0));
      const magActive = Boolean(t.magnetActive);
      const magReady = !magActive && magCharge >= 0.999;

      if (magBtn) {
        magBtn.style.setProperty("--charge", String(magActive ? Math.min(1, (t.magnetRemaining || 0) / MAGNET_DURATION) : magCharge));
        magBtn.dataset.ready = String(magReady);
        magBtn.dataset.active = String(magActive);
      }
      if (magState) {
        magState.textContent = magActive
          ? `${(t.magnetRemaining || 0).toFixed(1)}s`
          : magReady ? "READY!" : `${Math.round(magCharge * 100)}%`;
      }
      if (magSub) {
        magSub.textContent = magActive
          ? "Pulling gifts & fuel!"
          : magReady ? "Tap to activate aura!" : "3 gifts or 150m to charge";
      }

      const stabBtn = document.getElementById(`${prefix}-stabilize`);
      const stabState = document.getElementById(`${prefix}-stabilize-state`);
      const stabTitle = document.getElementById(`${prefix}-stabilize-title`);
      const stabSub = document.getElementById(`${prefix}-stabilize-sub`);
      const cd = Math.max(0, Number(t.stabilizeCooldown) || 0);
      const stabReady = t.stabilizeReady && t.phase === "running";
      const tiltDanger = Boolean(t.tiltDanger) && (t.phase === "running" || t.phase === "playing");

      if (stabBtn) {
        stabBtn.style.setProperty("--charge", String(stabReady ? 1 : Math.max(0, 1 - cd / STABILIZE_COOLDOWN)));
        stabBtn.dataset.ready = String(stabReady);
        stabBtn.dataset.alert = String(tiltDanger && stabReady);
      }
      if (stabState) {
        stabState.textContent = tiltDanger && stabReady
          ? "NOW!"
          : stabReady ? "READY" : cd > 0.05 ? `${cd.toFixed(1)}s` : "IN AIR";
      }
      if (stabTitle) {
        stabTitle.textContent = tiltDanger && stabReady ? "STABILIZE NOW!" : "Gyro-Stabilizer";
      }
      if (stabSub) {
        stabSub.textContent = tiltDanger && stabReady
          ? "Dangerous tilt — tap to level!"
          : stabReady ? "Tap to level the sleigh" : cd > 0.05 ? `Recharging (${cd.toFixed(1)}s)` : "Available during jumps";
      }
    }

    function renderGameHud(t) {
      const set = (id, val) => {
        const el = document.getElementById(id);
        if (el && el.textContent !== val) el.textContent = val;
      };
      set("hud-distance", `${Math.floor(t.distanceM)} m`);
      set("hud-best", `${Math.floor(t.bestM)} m`);
      set("hud-time", formatStageTime(t.elapsed));
      set("hud-best-time", t.bestTime != null ? formatStageTime(t.bestTime) : "--:--.-");
      set("hud-score", String(t.score));
      set("hud-flips", String(t.flips));
      const suggestMagnet = !activePad && !integrated && t.highGiftsAhead;
      set("stage-name", suggestMagnet ? "High gifts · Tap Magnet" : `${t.biome} · ${t.goalM} m`);
      set("race-time", timeLabel(t.elapsed));
      document.getElementById("pause").hidden = t.phase !== "running";
      if (!activePad) renderAbilityState(t, "solo");
      document.getElementById("solo-abilities").inert = t.phase !== "running";

      const speed = Math.max(0, Math.round(t.speedKmh));
      set("speed-value", String(speed));
      const speedRatio = Math.min(1, speed / 130);
      const arc = document.getElementById("speed-arc");
      const needle = document.getElementById("speed-needle");
      if (arc) arc.style.strokeDashoffset = String(145 * (1 - speedRatio));
      if (needle) needle.style.transform = `rotate(${-90 + speedRatio * 180}deg)`;

      const fuel = Math.max(0, Math.min(100, Math.round(t.fuelPct)));
      set("fuel-pct", `${fuel}%`);
      const fuelFill = document.getElementById("fuel-fill");
      const fuelCard = document.getElementById("fuel-card");
      if (fuelFill) fuelFill.style.width = `${fuel}%`;
      if (fuelCard) fuelCard.dataset.low = String((t.phase === "running" || t.phase === "playing") && fuel <= 25);

      const progFill = document.getElementById("stage-progress-fill");
      const progGhost = document.getElementById("stage-progress-ghost");
      if (progFill && t.goalM) {
        progFill.style.width = `${Math.min(100, (t.distanceM / t.goalM) * 100).toFixed(2)}%`;
      }
      if (progGhost && t.goalM) {
        const delta = t.radar && t.radar.ghostDeltaM;
        if (delta == null) {
          progGhost.hidden = true;
        } else {
          const ghostM = Math.max(0, Math.min(t.goalM, t.distanceM - delta));
          progGhost.hidden = false;
          progGhost.style.left = `${((ghostM / t.goalM) * 100).toFixed(2)}%`;
        }
      }

      const turbo = Math.max(0, Math.min(100, Math.round(t.turboPct)));
      set("turbo-pct", `${turbo}%`);
      set("pedal-turbo-pct", t.turboActive ? "BOOST!" : `${turbo}%`);
      const turboFill = document.getElementById("turbo-fill");
      const turboCard = document.getElementById("turbo-card");
      if (turboFill) turboFill.style.width = `${turbo}%`;
      const ready = turbo >= 20 && !t.turboActive;
      if (turboCard) {
        turboCard.dataset.ready = String(ready);
        turboCard.dataset.active = String(Boolean(t.turboActive));
      }
      if (pedalEls.turbo) {
        pedalEls.turbo.style.setProperty("--turbo-fill", String(turbo / 100));
        pedalEls.turbo.dataset.ready = String(ready);
        pedalEls.turbo.dataset.active = String(Boolean(t.turboActive));
      }
    }

    function renderControllerHud(data) {
      const speed = Math.max(0, Math.round(data.speedKmh || 0));
      const fuel = Math.max(0, Math.min(100, Math.round(data.fuelPct ?? 100)));
      const turbo = Math.max(0, Math.min(100, Math.round(data.turboPct ?? 100)));

      document.getElementById("pad-speed").textContent = `${speed} km/h`;
      document.getElementById("pad-speed-bar").style.width = `${Math.min(100, (speed / 130) * 100)}%`;

      document.getElementById("pad-fuel").textContent = `${fuel}%`;
      document.getElementById("pad-fuel-bar").style.width = `${fuel}%`;
      document.getElementById("pad-fuel-card").dataset.low = String((data.phase === "running" || data.phase === "playing") && fuel <= 25);

      document.getElementById("pad-distance").textContent = `${Math.floor(data.distanceM || 0)} m`;
      document.getElementById("pad-best").textContent = `${Math.floor(data.bestM || 0)} m`;
      document.getElementById("pad-time").textContent = formatStageTime(data.elapsed);
      document.getElementById("pad-score").textContent = String(data.score || 0);
      document.getElementById("pad-flips").textContent = String(data.flips || 0);
      renderAbilityState(data, "pad");

      if (data.echoAt) {
        document.getElementById("pad-ping").textContent = `${Math.max(1, Date.now() - data.echoAt)} ms`;
      }

      if (pedalEls.turbo) {
        const ready = turbo >= 20 && !data.turboActive;
        pedalEls.turbo.style.setProperty("--turbo-fill", String(turbo / 100));
        pedalEls.turbo.dataset.ready = String(ready);
        pedalEls.turbo.dataset.active = String(Boolean(data.turboActive));
        document.getElementById("pedal-turbo-pct").textContent = data.turboActive ? "BOOST!" : `${turbo}%`;
      }

      const alertEl = document.getElementById("pad-alert");
      alertEl.dataset.tone = data.alertTone || "clear";
      alertEl.textContent = data.alertText || "Trail clear";

      if (data.radar) lastControllerRadar = data.radar;
      if (lastControllerRadar) drawPadRadar(lastControllerRadar);

      const stateEl = document.getElementById("pad-state");
      const actionBtn = document.getElementById("pad-action");
      if (padPhase !== data.phase) {
        padPhase = data.phase;
        if (padPhase === "paused" || padPhase === "over") releasePedals();
      }
      const next = document.getElementById("pad-next");
      next.hidden = !data.nextM;
      if (data.nextM) next.textContent = nextLabel(data.nextM);
      const live = padPhase === "running";
      const paused = padPhase === "paused";
      const ended = padPhase === "over";
      stateEl.textContent = live ? "Live · Driving Sleigh"
        : paused ? "Paused" : ended ? data.reason : "Connected · Ready";
      const clock = document.getElementById("pad-clock");
      clock.hidden = !data.goalM;
      if (data.goalM) clock.textContent = `${data.goalM} m · ${timeLabel(data.elapsed)} · Best ${timeLabel(data.bestTime)}`;
      const padPause = document.getElementById("pad-pause");
      padPause.hidden = !live && !paused;
      padPause.textContent = paused ? "Resume" : "Pause";
      actionBtn.hidden = live || paused;
      actionBtn.textContent = ended ? "Replay Stage" : "Start Climb";
      actionBtn.classList.toggle("btn-secondary", !!data.nextM);
      actionBtn.classList.toggle("btn-primary", !data.nextM);
    }

    function setPadPaired(active, reason = "") {
      paired = active;
      document.getElementById("pair-form").hidden = active;
      document.getElementById("pad-hud").hidden = !active;
      document.getElementById("controls").hidden = !active;
      if (!active) {
        clearAllLocalInputs();
        document.getElementById("pair-msg").textContent = reason;
      } else {
        SleighAudio.play("pair");
      }
      showConnection(active);
    }

    function disconnect(reason = "") {
      clearTimeout(pairTimer);
      lastSeen = 0;
      activePad = "";
      remoteInput.brake = false;
      remoteInput.gas = false;
      remoteInput.turbo = false;
      refreshPedalVisuals();
      if (isController) {
        targetCode = "";
        setPadPaired(false, reason);
      } else {
        updateLayout();
      }
    }

    function bindControls() {
      const keyMap = { arrowleft: "brake", a: "brake", arrowright: "gas", d: "gas", " ": "turbo" };
      const onKey = event => {
        if (event.target?.matches("input, summary")) return;
        if (event.type === "keydown" && !event.altKey && !event.metaKey && !event.ctrlKey &&
            (event.key.toLowerCase() === "p" || event.key === "Escape")) {
          const state = isController ? padPhase : latestTelemetry.phase;
          if (state === "running" || state === "paused") {
            event.preventDefault();
            if (!event.repeat) requestAction(state === "paused" ? "resume" : "pause");
          }
          return;
        }
        if (event.type === "keydown" && !event.altKey && !event.metaKey && !event.ctrlKey && !event.repeat) {
          const lower = event.key.toLowerCase();
          const state = isController ? padPhase : latestTelemetry.phase;
          if (state === "running" && lower === "m") {
            event.preventDefault();
            SleighAudio.unlock();
            requestAction("magnet");
            return;
          }
          if (state === "running" && (lower === "w" || event.key === "ArrowUp")) {
            event.preventDefault();
            SleighAudio.unlock();
            requestAction("stabilize");
            return;
          }
        }
        if (event.key === " " && event.target && event.target.closest && event.target.closest("button:not(.pedal), a") &&
            (!document.getElementById("landing").hidden ||
             !document.getElementById("over").hidden || event.target.id === "mute" ||
             event.target.id === "connect" || event.target.id === "pad-action" ||
             event.target.id === "pad-next" || event.target.id === "pad-pause" ||
             event.target.id === "resume" || event.target.id === "pause")) return;
        if (event.type === "keydown" && (event.altKey || event.metaKey || event.ctrlKey)) return;
        const action = keyMap[event.key.toLowerCase()];
        if (!action) return;
        event.preventDefault();
        if (event.repeat) return;
        if (event.type === "keydown") SleighAudio.unlock();
        setInputSource(action, `key:${action}`, event.type === "keydown");
      };
      window.addEventListener("keydown", onKey);
      window.addEventListener("keyup", onKey);

      const bindPedal = (el, action) => {
        if (!el) return;
        el.addEventListener("pointerdown", e => {
          e.preventDefault();
          SleighAudio.unlock();
          el.setPointerCapture(e.pointerId);
          setInputSource(action, `ptr:${e.pointerId}`, true);
        });
        el.addEventListener("lostpointercapture", e => {
          setInputSource(action, `ptr:${e.pointerId}`, false);
        });
      };
      bindPedal(pedalEls.brake, "brake");
      bindPedal(pedalEls.gas, "gas");
      bindPedal(pedalEls.turbo, "turbo");

      const bindAbilityBtn = (id, action) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("pointerdown", e => {
          e.preventDefault();
          SleighAudio.unlock();
          requestAction(action);
        });
        el.addEventListener("click", e => {
          if (e.detail === 0) {
            SleighAudio.unlock();
            requestAction(action);
          }
        });
      };
      bindAbilityBtn("pad-magnet", "magnet");
      bindAbilityBtn("pad-stabilize", "stabilize");
      bindAbilityBtn("solo-magnet", "magnet");
      bindAbilityBtn("solo-stabilize", "stabilize");

      window.addEventListener("blur", clearAllLocalInputs);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          clearAllLocalInputs();
          SleighAudio.setActiveLoop(false);
        }
      });
    }

    function sendMessage(message) {
      channel.postMessage({ pad: padId || activePad, ...message });
    }

    // Accept messages only from the other role in the same room.
    function receiveMessage({ data }) {
      if (!data || data.role === role) return;
      const expected = isController ? targetCode : roomCode;
      if (!expected || data.code !== expected) return;

      if (isController) {
        if (data.pad !== padId) return;
        if (data.type === "busy") return disconnect("Room in use. Close the other controller first.");
      } else {
        if (!data.pad) return;
        if (data.type === "pair") {
          if (activePad && data.pad !== activePad) {
            sendMessage({ role, type: "busy", code: roomCode, pad: data.pad });
            return;
          }
          activePad = data.pad;
          if (integrated) updateLayout();
        }
        if (data.pad !== activePad) return;
      }

      if (data.type === "closed") {
        return disconnect("Other window closed. Enter a new code to reconnect.");
      }

      if (isController) {
        if (!paired && (data.type === "ack" || data.type === "state")) {
          clearTimeout(pairTimer);
          setPadPaired(true);
        }
        if (paired) {
          lastSeen = Date.now();
          renderControllerHud(data);
        }
        return;
      }

      if (!lastSeen || data.type === "pair" || data.pingAt) {
        showConnection(true);
        sendGameState(data.type === "pair" ? "ack" : "state", data.pingAt || 0, true);
      }
      lastSeen = Date.now();

      if (data.type === "command" && data.action === "start") {
        onStartRequested();
      } else if (data.type === "command") {
        onAction(data.action);
      } else if (data.input && latestTelemetry.phase !== "paused") {
        remoteInput.brake = Boolean(data.input.brake);
        remoteInput.gas = Boolean(data.input.gas);
        remoteInput.turbo = Boolean(data.input.turbo);
        refreshPedalVisuals();
      }
    }

    function initChannel() {
      try {
        channel = new BroadcastChannel("sleighsync-v1");
      } catch {
        channel = null;
      }
      showConnection(false);

      // Browser storage events provide a second transport on older browsers.
      if (!channel) {
        try {
          const key = "sleighsync-message";
          localStorage.getItem(key);
          channel = { postMessage(data) {
            try { localStorage.setItem(key, JSON.stringify({ ...data, sent: Math.random() })); }
            catch { disconnect("Storage blocked. Use solo mode."); }
          }};
          window.addEventListener("storage", event => {
            if (event.key !== key || !event.newValue) return;
            let data;
            try { data = JSON.parse(event.newValue); } catch { return; }
            channel.onmessage({ data });
          });
        } catch { channel = null; }
        showConnection(false);
      }
      if (isController && !channel) {
        document.getElementById("pair-msg").textContent =
          "Cross-tab messaging is blocked on local files in this browser. Open via HTTP/HTTPS.";
      }
      if (!channel) return;

      channel.onmessage = receiveMessage;

      setInterval(() => {
        if (lastSeen && Date.now() - lastSeen > 3000) {
          disconnect("Connection timed out. Re-enter code to reconnect.");
        }
        if (isController) sendControllerInput("heartbeat");
        else sendGameState("state", 0, true);
      }, 750);

      window.addEventListener("pagehide", () => {
        const code = isController ? targetCode : roomCode;
        if (code && (paired || activePad)) sendMessage({ role, type: "closed", code });
      });
    }

    function initControllerForm() {
      const pairForm = document.getElementById("pair-form");
      const codeInput = document.getElementById("code-input");
      const pairMsg = document.getElementById("pair-msg");

      pairForm.addEventListener("submit", event => {
        event.preventDefault();
        SleighAudio.unlock();
        const entered = codeInput.value.trim();
        if (!/^\d{4}$/.test(entered)) {
          pairMsg.textContent = "Please enter the 4-digit code shown on the Game tab.";
          return;
        }
        if (!channel) {
          pairMsg.textContent = "BroadcastChannel unavailable on file://. Serve over HTTP/HTTPS.";
          return;
        }
        clearTimeout(pairTimer);
        targetCode = entered;
        paired = false;
        pairMsg.textContent = `Connecting to room ${entered}...`;
        sendMessage({ role, type: "pair", code: entered, pingAt: Date.now() });
        pairTimer = setTimeout(() => {
          if (paired) return;
          targetCode = "";
          pairMsg.textContent = `No game found for code ${entered}. Check the Game tab.`;
        }, 1200);
      });

      document.getElementById("pad-action").addEventListener("click", event => {
        SleighAudio.unlock();
        requestAction("start");
        event.currentTarget.blur();
      });
      document.getElementById("pad-pause").addEventListener("click", event => {
        requestAction(padPhase === "paused" ? "resume" : "pause");
        event.currentTarget.blur();
      });
      document.getElementById("pad-next").onclick = () => requestAction("next");
    }

    function updateLayout() {
      integrated = phoneLayout.matches && !activePad;
      document.body.classList.toggle("integrated", integrated);
      // Move the original buttons so charge, shortcuts and touch handlers stay in sync.
      const abilities = document.getElementById("solo-abilities");
      const parent = integrated ? document.getElementById("phone-deck") : document.querySelector(".stage-wrap");
      if (abilities.parentElement !== parent) parent.append(abilities);
      document.querySelector("#start span:last-child").textContent = integrated ? "Play on this phone" : "Start Climb";
      showConnection(Boolean(activePad));
      if (integrated && latestTelemetry.radar) drawPhoneDeck(latestTelemetry);
    }

    function drawPhoneDeck(race) {
      phoneAlert.dataset.tone = race.alertTone;
      phoneAlert.textContent = race.alertText;
      drawPadRadar(race.radar, phoneRadar);
      lastPhoneDraw = performance.now();
    }

    function openControllerWindow(event) {
      if (!window.matchMedia("(min-width: 760px) and (any-pointer: fine)").matches) return;
      const availLeft = screen.availLeft || 0;
      const availTop = screen.availTop || 0;
      const padWidth = Math.min(400, Math.max(330, Math.floor(screen.availWidth * 0.28)));
      const padHeight = Math.min(760, Math.max(540, screen.availHeight - 60));
      const padLeft = availLeft + Math.max(0, screen.availWidth - padWidth - 16);
      const padTop = availTop + Math.max(0, Math.round((screen.availHeight - padHeight) / 2));
      const features = `popup=yes,width=${padWidth},height=${padHeight},left=${padLeft},top=${padTop}`;
      const padWindow = window.open(event.currentTarget.href, "sleighsync-" + roomCode, features);
      if (padWindow) {
        event.preventDefault();
        padWindow.focus();
      }
    }

    function init({ onStart, onCommand } = {}) {
      if (onCommand) onAction = onCommand;
      if (onStart) onStartRequested = onStart;
      if (isController) {
        document.getElementById("landing").hidden = true;
        document.getElementById("controller").hidden = false;
        initControllerForm();
      } else {
        document.getElementById("room-code").textContent = roomCode;
        document.getElementById("game-code").textContent = roomCode;
        updateLayout();
        phoneLayout.addEventListener("change", updateLayout);
        window.addEventListener("resize", () => {
          if (integrated && latestTelemetry.radar && !document.getElementById("game").hidden) {
            drawPhoneDeck(latestTelemetry);
          }
        });
        const openLink = document.getElementById("open-controller");
        if (openLink) {
          openLink.href = "?mode=controller&room=" + roomCode;
          openLink.addEventListener("click", openControllerWindow);
        }
      }

      const muteBtn = document.getElementById("mute");
      const muteLabel = document.getElementById("mute-label");
      if (muteBtn) {
        muteBtn.addEventListener("click", () => {
          const nextMuted = !SleighAudio.isMuted();
          SleighAudio.setMuted(nextMuted);
          muteBtn.setAttribute("aria-pressed", String(nextMuted));
          if (muteLabel) muteLabel.textContent = nextMuted ? "Sound Off" : "Sound On";
          if (!nextMuted) SleighAudio.play("coin");
        });
      }

      bindControls();
      if (touchDevice) return;
      initChannel();
      const room = new URLSearchParams(location.search).get("room");
      if (isController && channel && /^\d{4}$/.test(room)) {
        document.getElementById("code-input").value = room;
        document.getElementById("pair-form").requestSubmit();
      }
    }

    function publishTelemetry(patch, force = false) {
      Object.assign(latestTelemetry, patch);
      if (!isController) {
        renderGameHud(latestTelemetry);
        if (integrated && (force || performance.now() - lastPhoneDraw >= 80)) {
          drawPhoneDeck(latestTelemetry);
        }
        sendGameState("state", 0, force);
      }
    }

    return { init, isController, getInput, publishTelemetry, clearInputs: releasePedals };
  })();

  /* ==========================================================================
   * 3. REINDEER HILL CLIMB ENGINE (120 Hz Physics + HD Procedural Art)
   * ========================================================================== */
  const SleighEngine = (() => {
    const TAU = 2 * Math.PI;
    const DT = 1 / 120;
    let stage = 0;
    let FINISH_METRES = peaks[0];
    let FINISH_X = FINISH_METRES * UNITS_PER_METRE;
    const INTRO_DURATION = 0.65;
    const RADAR_SPAN = 700;
    const RADAR_SAMPLES = 14;
    const GRAVITY = 1050;
    const HALF_RUNNER = 43;
    const REST = 32;
    const SPRING = 240;
    const DAMPING = 21;
    const RIDE = REST - GRAVITY / (2 * SPRING);
    const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
    const mix = (a, b, t) => a + (b - a) * t;
    const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
    const mod = (a, b) => ((a % b) + b) % b;
    const pedal = value => clamp(Number(value) || 0, 0, 1);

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

    let FINISH_PLATEAU_Y = rawHillHeight(FINISH_X - 280);
    let stagePeaks = [];

    const MAGNET_DISTANCE_CHARGE = 150 * UNITS_PER_METRE;

    function selectPeak(index) {
      stage = Number.isInteger(index) && peaks[index] ? index : 0;
      FINISH_METRES = peaks[stage];
      FINISH_X = FINISH_METRES * UNITS_PER_METRE;
      FINISH_PLATEAU_Y = rawHillHeight(FINISH_X - 280);
      stagePeaks = [];
      let prevSlope = slope(400);
      for (let x = 425; x < FINISH_X - 320; x += 25) {
        const curSlope = slope(x);
        if (prevSlope < -0.06 && curSlope >= 0) stagePeaks.push({ x, y: height(x) });
        prevSlope = curSlope;
      }
    }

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

    let canvas, ctx, onEvent;
    let sled, phase, outcome, reason, fuel, turboCharge, points, flips, best, bestDist, streak, onIce;
    let magnetCharge, magnetTimer, stabilizeCooldown, stabilizeAssistTimer;
    let clock, accumulator, cameraY, stride, boost, nextGroup, intro;
    let winCelebrationTimer, nextFireworkIn, cachedRadar, lastRadarAt, lastRadarX;
    let pickups, particles, labels, rings;
    let width, heightView, scale, dpr;
    const layers = [];
    const paths = new Map();

    // Timestamps are implicit except for the final, possibly shorter interval.
    const SAMPLE = 22;
    const memory = new Map();
    const recordKey = () => "sleighsync:race:v1:" + FINISH_METRES;
    let ticks, frames, record = null;

    function capturePose() {
      frames.push([Math.round(sled.x * 4), Math.round(sled.y * 4), Math.round(sled.angle * 1000)]);
    }

    function loadRecord() {
      const cached = memory.get(FINISH_METRES) || null;
      try {
        const r = JSON.parse(localStorage.getItem(recordKey()));
        if (!r || !Number.isSafeInteger(r.ticks) || r.ticks < FINISH_X / (940 * DT)
            || r.ticks > 900 / DT || !Array.isArray(r.frames)
            || r.frames.length !== Math.ceil(r.ticks / SAMPLE) + 1
            || !r.frames.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isSafeInteger))
            || r.frames[0][0] !== 0 || r.frames[r.frames.length - 1][0] !== 4 * FINISH_X) return cached;
        if (!cached || r.ticks < cached.ticks) {
          memory.set(FINISH_METRES, r);
          return r;
        }
      } catch { /* File origins can deny storage. Keep the in-session PB. */ }
      return cached;
    }

    function drawGhost(left, right) {
      if (!record || intro.active || ticks >= record.ticks || phase === "over") return;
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
      glow(0, -6, 87, "#63efff66");
      const edge = "#b7ffff";
      shape("M-65 -20 Q-37 0 25 -8 Q44 -9 53 -25 Q65 -36 69 -22 Q71 -13 60 -12 L52 8 Q48 17 30 17 H-35 Q-58 16 -65 -20Z",
        "#52daff88", edge, 2.5);
      shape("M-47 -13 Q-51 -51 -22 -39 Q-15 -58 -2 -49 L-14 -70 Q7 -69 15 -52 Q28 -48 17 -35 L28 -21 L16 -10 Z",
        "#80eaff66", edge, 2);
      star(0, 4, 9, edge);
      line(-32, 17, -39, 27, edge, 3);
      line(32, 17, 39, 27, edge, 3);
      ctx.translate(0, 27);
      shape("M-61 -4 Q-56 0 -43 0 H43 Q72 0 68 -15 Q66 -21 60 -17", null, edge, 4);
      ctx.restore();
    }

    const biomeNames = ["Frostpine Valley", "Glacial Ice Ridge", "Aurora Summit"];
    // Zenith, mid-sky, low sky, horizon, two aurora dyes.
    const dyes = [
      [0x0a173d, 0x213c70, 0x707eba, 0xffb391, 0xab94ff, 0x72efc5],
      [0x03122e, 0x0a3866, 0x328dad, 0xa1e9ff, 0x4dcfff, 0x90ffff],
      [0x100a32, 0x332564, 0x7254a1, 0xfa94b8, 0xf185ff, 0x3bffbb]
    ];
    let zoom, impact;
    function atmosphere() {
      const m = sled.x / UNITS_PER_METRE;
      const index = m < 750 ? 0 : 1;
      const f = ease((m - (index + 1) * 500 + 65) / 130);
      const colors = dyes[index].map((a, i) => {
        const b = dyes[index + 1][i];
        const channel = n => Math.round(mix((a >> n) & 255, (b >> n) & 255, f));
        return "#" + ((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, "0");
      });
      const sky = ctx.createLinearGradient(0, 0, 0, heightView * 0.82);
      [0, 0.36, 0.65, 1].forEach((stop, i) => sky.addColorStop(stop, colors[i]));
      return { sky, colors, light: 0.55 + (index + f) * 0.32 };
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
      for (const [color, thickness] of [["#3498cf", 43], ["#60cbe7", 29],
        ["#93f4ff", 17], ["#e7ffff", 5]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = thickness;
        ctx.stroke(path);
      }
      for (let x = start; x < end; x += 8) {
        if (noise(x) < 0.79 || iceAt(x) < 0.5) continue;
        const y = height(x);
        line(x, y + 4, x - 7, y + 15, "#e5ffff8c", 2);
        const glint = still.matches ? 0.4 : Math.max(0, Math.sin(clock * 4 - x / 46));
        star(x, y + 5, 2 + 5 * glint ** 5, "#ffffff");
      }
      ctx.restore();
    }

    function spray(x, y, strength) {
      const frozen = iceAt(x) > 0.5;
      const count = Math.round(4 + 13 * strength);
      for (let i = 0; i < count; i++) {
        const life = 0.24 + Math.random() * 0.3;
        particles.push({
          x, y, life, total: life, kind: frozen ? "shard" : "clump",
          vx: sled.vx * 0.26 + (Math.random() - 0.55) * 330,
          vy: -(85 + Math.random() * 205) * (0.55 + strength * 0.55),
          radius: 1.8 + 4 * Math.random() * strength
        });
      }
    }

    function spring(x, foot) {
      const side = Math.sign(x);
      const anchor = x * 0.80;
      const span = foot - 16;
      line(anchor, 14, x, foot, "#602c26", 5);
      line(anchor, 14, x, foot, "#ffbf79", 2);
      if (span < 3) return;
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.5) / 4;
        const cx = mix(anchor, x, t), y = 16 + span * t;
        line(cx - 4, y + side, cx + 4, y - side, "#843219", 3.6);
        line(cx - 4, y + side - 0.6, cx + 4, y - side - 0.6, "#f79849", 2);
        line(cx - 2, y + side * 0.5 - 0.8, cx + 1, y - side * 0.25 - 0.8, "#ffe6ae", 1);
      }
    }

    // Transform an attachment point into the same world coordinates as height().
    function socket(p, x, y, tilt = 0) {
      const c = Math.cos(p.angle), s = Math.sin(p.angle);
      return { x: p.x + c * x - s * y, y: p.y + s * x + c * y, angle: p.angle + tilt };
    }

    // Bake the angular and distance falloffs once per lamp, in lamp space.
    const lamps = new Map();
    function lampTexture(tint) {
      if (lamps.has(tint)) return lamps.get(tint);
      const tile = canvas.ownerDocument.createElement("canvas");
      tile.width = 384;
      tile.height = 256;
      const c = tile.getContext("2d");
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
      lamps.set(tint, tile);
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
      ctx.globalCompositeOperation = "screen";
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
      ctx.globalCompositeOperation = "source-over";
      for (let i = 1; i <= n; i++) {
        const a = rays[i - 1], b = rays[i];
        if (a.d >= reach || b.d >= reach || Math.abs(b.d - a.d) > 45) continue;
        ctx.globalAlpha = 0.62 * (1 - b.d / reach) * Math.sin(Math.PI * (i - 0.5) / n);
        line(a.x, a.y + 2, b.x, b.y + 2, "#ffb75b", 9);
        line(a.x, a.y, b.x, b.y, "#fff4b5", 3);
      }
      ctx.restore();
    }

    function score() {
      return points + Math.floor(sled.x / UNITS_PER_METRE);
    }

    function sampleRadar(force = false) {
      const now = performance.now();
      if (!force && cachedRadar && now - lastRadarAt < 90 && Math.abs(sled.x - lastRadarX) < 12) {
        return cachedRadar;
      }
      lastRadarAt = now;
      lastRadarX = sled.x;
      const baseY = height(sled.x);
      const samples = new Array(RADAR_SAMPLES);
      for (let i = 0; i < RADAR_SAMPLES; i++) {
        const sx = sled.x + (i / (RADAR_SAMPLES - 1)) * RADAR_SPAN;
        samples[i] = Math.round(baseY - height(sx));
      }
      let nearest = null;
      let bestDx = Infinity;
      for (let i = 0; i < pickups.length; i++) {
        const p = pickups[i];
        const dx = p.x - sled.x;
        if (dx >= -20 && dx <= RADAR_SPAN && dx < bestDx) {
          bestDx = dx;
          nearest = { dx: Math.round(dx), dy: Math.round(baseY - p.y), magic: Boolean(p.magic) };
        }
      }
      const finishDx = FINISH_X >= sled.x && FINISH_X - sled.x <= RADAR_SPAN ? Math.round(FINISH_X - sled.x) : null;
      const finishDistM = Math.max(0, Math.round((FINISH_X - sled.x) / UNITS_PER_METRE));

      const ice = [];
      let iceAheadM = null;
      let patchStart = null;
      for (let i = 0; i <= 24; i++) {
        const dx = (i / 24) * RADAR_SPAN;
        const icy = i < 24 && iceAt(sled.x + dx) > 0.38;
        if (icy && patchStart === null) patchStart = Math.round(dx);
        else if (!icy && patchStart !== null) {
          const dx1 = Math.round(dx);
          ice.push({ dx0: patchStart, dx1 });
          if (iceAheadM === null) iceAheadM = Math.max(0, Math.round(patchStart / UNITS_PER_METRE));
          patchStart = null;
        }
      }

      const nextPeak = stagePeaks.find(pk => pk.x > sled.x + 40) || null;
      const peakDx = nextPeak && nextPeak.x - sled.x <= RADAR_SPAN ? Math.round(nextPeak.x - sled.x) : null;
      const nextPeakDistM = nextPeak ? Math.max(1, Math.round((nextPeak.x - sled.x) / UNITS_PER_METRE)) : null;

      let ghostX;
      if (record && ticks > 0) {
        if (ticks >= record.ticks) ghostX = FINISH_X;
        else {
          const idx = Math.floor(ticks / SAMPLE);
          const a = record.frames[idx], b = record.frames[idx + 1];
          const frac = (ticks - idx * SAMPLE) / Math.min(SAMPLE, record.ticks - idx * SAMPLE);
          ghostX = mix(a[0], b[0], frac) / 4;
        }
      } else {
        ghostX = null;
      }
      const ghostDx = ghostX == null ? null : Math.round(ghostX - sled.x);
      const ghostDeltaM = ghostX == null ? null : Math.round((sled.x - ghostX) / UNITS_PER_METRE);

      cachedRadar = {
        span: RADAR_SPAN,
        samples,
        nearest,
        ice,
        iceAheadM,
        peakDx,
        nextPeakDistM,
        ghostDx,
        ghostDeltaM,
        finishDx,
        finishDistM,
        sledElev: Math.round(baseY - (sled.y + RIDE)),
        angle: Number(sled.angle.toFixed(2))
      };
      return cachedRadar;
    }

    // The remote prioritizes hazards over optional scoring opportunities.
    function raceAlert(airborne, tiltDanger, highGiftsAhead) {
      if (phase === "paused") return ["clear", "Paused · Resume when ready"];
      if (phase === "over") return ["clear", reason];
      if (intro.active) return ["turbo", "Collect three gifts to charge the magnet"];
      if (tiltDanger && stabilizeCooldown <= 0.05) return ["danger", "Steady the landing · Stabilize now!"];
      if (airborne && Math.abs(wrap(sled.angle)) > 1.15) return ["danger", "Level out before landing!"];
      if (fuel <= 25) return ["danger", "Low fuel · Look for a glowing flask"];
      if (FINISH_X - sled.x <= 750) return ["turbo", "Finish arch ahead!"];
      if (magnetTimer > 0) return ["magnet", "Magnet active · Pulling gifts and fuel"];
      if (highGiftsAhead) return ["magnet", "High gifts ahead · Tap Magnet now!"];
      if (onIce) return ["ice", "Glacier ice · Low traction"];
      if (iceAt(sled.x + 100) > 0.5) return ["ice", "Ice ahead · Brake early"];
      if (sled.x < FIRST_GIFT_X) return ["clear", "Hold Gas · Collect three gifts"];
      if (boost) return ["turbo", "Reindeer Turbo active!"];
      if (turboCharge >= 100) return ["turbo", "Turbo ready · Tap Turbo or press Space"];
      return ["clear", "Trail clear · Keep climbing!"];
    }

    function snapshot() {
      const rawDist = Math.floor(sled.x / UNITS_PER_METRE);
      const distanceM = outcome === "win" ? FINISH_METRES : Math.min(FINISH_METRES, rawDist);
      const airborne = !sled.grounded;
      const tiltDanger = airborne && Math.abs(wrap(sled.angle)) > 0.95;
      const highGiftsAhead = magnetCharge >= 0.999 &&
        pickups.some(item => item.high && item.x >= sled.x && item.x - sled.x <= RADAR_SPAN);
      const [alertTone, alertText] = raceAlert(airborne, tiltDanger, highGiftsAhead);
      return {
        stage, goalM: FINISH_METRES,
        nextM: outcome === "win" ? peaks[stage + 1] || null : null,
        biome: biomeNames[distanceM >= 1000 ? 2 : distanceM >= 500 ? 1 : 0],
        elapsed: ticks * DT,
        bestTime: record ? record.ticks * DT : null,
        score: score(),
        best: Math.max(best, score()),
        distanceM,
        bestM: Math.max(bestDist, distanceM),
        speedKmh: Math.round(3.6 * sled.vx / UNITS_PER_METRE),
        fuelPct: Math.ceil(fuel),
        turboPct: Math.round(turboCharge),
        turboActive: boost,
        onIce,
        magnetCharge,
        magnetActive: magnetTimer > 0,
        magnetRemaining: magnetTimer,
        stabilizeCooldown,
        stabilizeReady: airborne && !intro.active && stabilizeCooldown <= 0.05,
        tiltDanger,
        phase,
        outcome,
        won: phase === "over" && outcome === "win",
        reason,
        flips,
        airborne,
        angle: sled.angle,
        highGiftsAhead,
        alertTone,
        alertText,
        radar: sampleRadar()
      };
    }

    function emit(type, details = {}) {
      if (onEvent) onEvent({ type, ...details });
    }

    function reset() {
      sled = {
        x: 0, y: -235, vx: 0, vy: 0, angle: -0.14, spin: 0,
        grounded: false, flight: 0, launchAngle: 0, gasHeld: false,
        rear: RIDE, front: RIDE, bounce: 0
      };
      phase = "running";
      outcome = "";
      reason = "";
      fuel = 100;
      turboCharge = 100;
      flips = points = nextGroup = streak = 0;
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
      cachedRadar = null;
      lastRadarAt = -Infinity;
      lastRadarX = -Infinity;
      intro = { active: true, t: 0, portalY: -255, lidOpen: 0, popped: false, portalAlpha: 1 };
      pickups = [];
      particles = [];
      labels = [];
      rings = [];
      populate();
      sampleRadar(true);
    }

    function finish(why) {
      if (phase === "over") return;
      if (why === "win") {
        sled.x = FINISH_X;
        if (!record || ticks < record.ticks) {
          capturePose();
          record = { ticks, frames };
          memory.set(FINISH_METRES, record);
          try { localStorage.setItem(recordKey(), JSON.stringify(record)); } catch {}
        }
      }
      best = Math.max(best, score());
      const distM = why === "win" ? FINISH_METRES : Math.floor(sled.x / UNITS_PER_METRE);
      bestDist = Math.max(bestDist, distM);
      phase = "over";
      outcome = why;
      reason = why === "win"
        ? "North Pole Finish Line"
        : why === "empty"
          ? "Out of Magic Fuel"
          : "Sleigh Crashed!";
      boost = false;
      if (why === "win") {
        winCelebrationTimer = 4.2;
        nextFireworkIn = 0.25;
        const base = height(FINISH_X);
        spawnFirework(FINISH_X - 70, base - 210);
        spawnFirework(FINISH_X + 60, base - 250);
        spawnFirework(FINISH_X + 140, base - 190);
      }
      emit("over", snapshot());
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
            // The first row charges the magnet. The next rewards using it early.
            const high = nextGroup === 1;
            const lift = high ? 175 : 57;
            pickups.push({ x: px, y: height(px) - lift - arch, high, magic: false });
          }
        }
        nextGroup++;
      }
    }

    function popup(text, x, y, color, group) {
      const previous = group == null ? null : labels.find(l => l.group === group);
      if (previous) {
        previous.value += 25;
        previous.text = "+" + previous.value;
        previous.life = 1;
      } else {
        labels.push({ text, x, y, color, group, value: 25, life: 1 });
      }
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
          popup("+" + Math.round(gain) + " MAGIC FUEL", sled.x, sled.y - 102, "#92ffec");
          emit("refill", { amount: gain });
        } else {
          streak += 1;
          points += GIFT_POINTS;
          turboCharge = Math.min(100, turboCharge + 15);
          if (magnetTimer <= 0) magnetCharge = Math.min(1, magnetCharge + 1 / 3);
          popup("+" + GIFT_POINTS, sled.x, sled.y - 100, "#fff1a5", Math.floor((item.x - FIRST_GIFT_X) / GIFT_SPACING));
          emit("gift", { points: GIFT_POINTS, streak });
        }
        for (let j = 0; j < 9; j++) spark(item.x, item.y, "gold");
        spawnRing(item.x, item.y, item.magic ? "#42f0c2" : "#f5c451", item.magic ? 64 : 42);
      }
    }

    function triggerMagnet() {
      if (phase !== "running" || (intro && intro.active)) return false;
      if (magnetTimer > 0 || magnetCharge < 0.999) return false;
      magnetCharge = 0;
      magnetTimer = MAGNET_DURATION;
      popup("ELF MAGNET!", sled.x + 15, sled.y - 122, "#ffe678");
      spawnRing(sled.x, sled.y - 12, "#f5c451", 150);
      for (let j = 0; j < 18; j++) spark(sled.x, sled.y - 15, "gold");
      emit("magnet", { duration: MAGNET_DURATION });
      return true;
    }

    function triggerStabilize() {
      if (phase !== "running" || (intro && intro.active)) return false;
      if (sled.grounded || stabilizeCooldown > 0.05) return false;
      const roadAngle = clamp(surface(sled.x).angle, -0.32, 0.32);
      const err = wrap(sled.angle - roadAngle);
      sled.angle -= err * 0.78;
      sled.spin *= 0.14;
      sled.vy = Math.min(sled.vy, 110);
      stabilizeCooldown = STABILIZE_COOLDOWN;
      stabilizeAssistTimer = 0.36;
      popup("GYRO LEVEL!", sled.x + 15, sled.y - 122, "#7bf7ff");
      spawnRing(sled.x, sled.y - 10, "#42f0c2", 120);
      for (let j = 0; j < 18; j++) spark(sled.x, sled.y - 10, j % 2 ? "star" : "shard");
      emit("stabilize", { angleError: err });
      return true;
    }

    function land(road) {
      const s = sled;
      const error = wrap(s.angle - road.angle);
      if (Math.abs(error) > 1.66) {
        finish("crash");
        return;
      }
      const turn = s.angle - s.launchAngle;
      const count = Math.floor(Math.abs(turn) / TAU);
      if (count && s.flight > 0.35) {
        const trick = turn > 0 ? "Frontflip" : "Backflip";
        const reward = 250 * count;
        flips += count;
        points += reward;
        turboCharge = Math.min(100, turboCharge + 50 * count);
        popup(trick + (count > 1 ? " ×" + count : "") + "  +" + reward, s.x + 90, s.y - 125, "#ffe477");
        emit("flip", { trick, count, points: reward });
      }
      if (s.flight >= 0.75) {
        points += 50;
        turboCharge = Math.min(100, turboCharge + 15);
        popup("AIRTIME +50", s.x - 10, count ? s.y - 156 : s.y - 116, "#8ef9ff");
        emit("airtime", { seconds: s.flight, points: 50 });
      }
      s.angle = road.angle + clamp(error, -0.32, 0.32);
      s.spin *= 0.16;
      s.grounded = true;
      const normalSpeed = s.vy * Math.cos(road.angle) - s.vx * Math.sin(road.angle);
      const hit = clamp((normalSpeed - 80) / 520, 0, 1);
      s.bounce = hit;
      if (hit > 0 && s.flight > 0.09) {
        impact = Math.max(impact, hit);
        if (hit > 0.35) spawnRing(s.x, height(s.x) - 2, "#6fe3ff", 78 * hit);
        for (const side of [-1, 1]) {
          const x = s.x + side * HALF_RUNNER * Math.cos(road.angle);
          spray(x, height(x) - 2, hit);
        }
      }
      emit("land", { seconds: s.flight });
      s.flight = 0;
    }

    function inFlight(input, gas, brake) {
      const s = sled;
      s.flight += DT;
      if (!gas) s.gasHeld = false;
      const pitch = input.pitch == null
        ? brake - gas * (s.gasHeld ? 0.06 : 1)
        : clamp(Number(input.pitch) || 0, -1, 1);
      if (Math.abs(pitch) > 0.1) {
        s.spin = clamp(s.spin + pitch * 24 * DT, -8.8, 8.8);
      } else {
        s.spin += (-13 * wrap(s.angle) - 5 * s.spin + pitch * 14) * DT;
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
        emit("jump");
      }
    }

    function stepIntro() {
      const s = sled;
      intro.t += DT;
      const p = clamp(intro.t / INTRO_DURATION, 0, 1);
      intro.lidOpen = clamp(intro.t / 0.18, 0, 1);
      if (!intro.popped && intro.t >= 0.08) {
        intro.popped = true;
        for (let j = 0; j < 20; j++) spark(0, intro.portalY + 12, "gold");
        emit("gift", { points: 0, streak: 2 });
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
        for (let j = 0; j < 14; j++) spark(0, 0, j % 2 ? "snow" : "gold");
        emit("land", { seconds: 0.45 });
      }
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
      if (phase !== "running") return;

      const next = surface(s.x);
      checkLanding(next);
      if (phase !== "running") return;

      fuel = Math.max(0, fuel - DT * (0.8 + gas * 2.9 + (boost ? 2.5 : 0)));
      if (fuel <= 20) emit("lowFuel");
      collect();
      best = Math.max(best, score());
      bestDist = Math.max(bestDist, Math.floor(s.x / UNITS_PER_METRE));
      if (fuel <= 0) {
        finish("empty");
        return;
      }

      followSleigh(next);
    }

    // Resolve gas, braking, turbo and ice before changing position.
    function updateVelocity(input, gas, brake) {
      const s = sled;
      const wantsTurbo = !!input.turbo && !brake && turboCharge > 0;
      const turbo = wantsTurbo && (boost || turboCharge >= 20);
      if (turbo && !boost) emit("turbo", { active: true });
      else if (!turbo && boost) emit("turbo", { active: false });
      boost = turbo;
      if (boost) turboCharge = Math.max(0, turboCharge - TURBO_DRAIN * DT);

      const road = surface(s.x);
      const drive = boost ? 790 : 365 * gas;
      const ice = iceAt(s.x);
      onIce = s.grounded && ice > 0.5;
      if (onIce && Math.abs(s.vx) > 95) emit("ice");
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
        finish("win");
        return;
      }
    }

    function checkLanding(next) {
      const s = sled;
      const clearance = next.y - s.y;
      if (!s.grounded && clearance <= REST) {
        land(next);
        if (phase === "over") return;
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
      const desired = still.matches ? 1 : clamp(1.055 - speed * 0.17 - air * 0.105, 0.82, 1.055);
      zoom = mix(zoom, desired, 1 - Math.exp(-(zoom > desired ? 5 : 2.6) * DT));
      const target = mix(s.y, height(s.x + 155 + speed * 142) - RIDE, 0.32);
      cameraY = mix(cameraY, target, 1 - Math.exp(-6 * DT));
      if (s.grounded && Math.random() < Math.abs(s.vx) * DT / 8) {
        const x = s.x - 43 * Math.cos(s.angle);
        spark(x, height(x) - 2, iceAt(x) > 0.5 ? "shard" : "snow");
      }
      if (boost) spark(s.x - 54, s.y + 6, "star");
    }

    const FIREWORK_COLORS = ["#ff4f6d", "#ffd966", "#6fffd2", "#7be7ff", "#ff8ef5"];

    function spawnFirework(x, y) {
      const palette = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * TAU + (Math.random() - 0.5) * 0.2;
        const spd = 95 + Math.random() * 190;
        const life = 0.7 + Math.random() * 0.45;
        particles.push({
          x, y, life, total: life, kind: "firework",
          color: i % 3 === 0 ? "#fff6c2" : palette,
          radius: 2.2 + Math.random() * 2.4,
          vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 40
        });
      }
    }

    function spawnRing(x, y, color, maxR = 72) {
      if (still.matches) return;
      rings.push({ x, y, color, maxR, life: 0.36, total: 0.36 });
    }

    function spark(x, y, kind) {
      const snow = kind === "snow" || kind === "shard";
      const burst = kind === "gold";
      const life = 0.3 + Math.random() * (snow ? 0.2 : 0.46);
      particles.push({
        x, y, life, total: life, kind, radius: 1 + Math.random() * (snow ? 3 : 6),
        vx: burst ? Math.random() * 240 - 120 : -50 - Math.random() * 180,
        vy: burst || snow ? -40 - Math.random() * 140 : Math.random() * 120 - 60
      });
    }

    function animateEffects() {
      impact *= Math.exp(-13 * DT);
      if (intro && !intro.active && intro.portalAlpha > 0) {
        intro.portalAlpha = Math.max(0, intro.portalAlpha - DT * 1.9);
      }
      if (phase === "over" && outcome === "win" && winCelebrationTimer > 0) {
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
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        p.x += p.vx * DT;
        p.y += p.vy * DT;
        if (p.kind === "firework") {
          p.vx *= 0.985;
          p.vy += 170 * DT;
        } else if (p.kind !== "star") {
          p.vy += 430 * DT;
        }
      }
      for (let i = labels.length - 1; i >= 0; i--) {
        const label = labels[i];
        label.life -= DT;
        label.x += Math.max(0, sled.vx) * DT * 0.9;
        label.y = Math.min(label.y - 52 * DT, sled.y - 96);
        if (label.life <= 0) labels.splice(i, 1);
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        rings[i].life -= DT;
        if (rings[i].life <= 0) rings.splice(i, 1);
      }
    }

    // 3B. Canvas drawing helpers, scenery, characters and the race renderer.
    function shape(data, fill, edge, size = 1) {
      if (!paths.has(data)) paths.set(data, new Path2D(data));
      const p = paths.get(data);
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
      const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
      light.addColorStop(0, color);
      light.addColorStop(1, color.slice(0, 7) + "00");
      ctx.fillStyle = light;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    function star(x, y, r, color) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(r, r);
      shape("M0 -1 Q.09 -.09 .78 0 Q.09 .09 0 1 Q-.09 .09 -.78 0 Q-.09 -.09 0 -1", color);
      ctx.restore();
    }

    const TILE = 1536;
    const depths = [0.08, 0.21, 0.43];
    function pine(c, x, base, h, green, snow, festive) {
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
        c.fillStyle = snow;
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(w * 0.79, y + 31);
        c.lineTo(0, y + 26);
        c.lineTo(-w * 0.8, y + 32);
        c.closePath();
        c.fill();
        if (festive && k > 0) {
          c.fillStyle = k % 2 ? "#ffd966" : "#ff4f6d";
          c.beginPath();
          c.arc((k % 2 ? 0.42 : -0.42) * w, y + 34, 2.6, 0, TAU);
          c.fill();
        }
      }
      c.restore();
    }

    function makeLayer(index) {
      const strip = canvas.ownerDocument.createElement("canvas");
      const density = Math.min(2, Math.max(1, scale));
      strip.width = Math.ceil(TILE * density);
      strip.height = Math.ceil(440 * density);
      const c = strip.getContext("2d");
      c.scale(strip.width / TILE, strip.height / 440);
      const base = ["#4569a0", "#274878", "#102e51"][index];
      const lit = ["#91badd", "#527ead", "#286085"][index];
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
          c.fill(new Path2D("M-262 250 L-139 130 -98 110 -52 52 -36 50 0 0 37 43 52 48 99 121 124 131 227 250 Z"));
          c.fillStyle = "#314e86";
          c.fill(new Path2D("M0 0 L37 43 52 48 99 121 124 131 227 250 45 250 -13 126 13 89 -6 54Z"));
          c.fillStyle = lit;
          c.fill(new Path2D("M-98 110 L-52 52 -36 50 0 0 37 43 52 48 99 121 40 75 51 110 12 69 -8 80 -20 59 -63 109 -57 85Z"));
          c.fillStyle = "#dcf6ff";
          c.fill(new Path2D("M-74 81 L-52 52 -36 50 0 0 -17 47 -26 43 -43 71 -40 59Z"));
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

    // Reuse the mountain and forest layers across retries at the same size.
    let needsResize = true;
    window.addEventListener("resize", () => { needsResize = true; });
    function resize() {
      if (!needsResize) return;
      needsResize = false;
      const rect = canvas.getBoundingClientRect();
      const cssW = rect.width || 960;
      const cssH = rect.height || 540;
      const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
      const w = Math.round(cssW * ratio);
      const h = Math.round(cssH * ratio);
      if (layers.length && canvas.width === w && canvas.height === h && dpr === ratio) return;
      canvas.width = w;
      canvas.height = h;
      dpr = ratio;
      scale = Math.min(w / 620, h / 535);
      width = w / scale;
      heightView = h / scale;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.lineJoin = ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) layers[i] = makeLayer(i);
    }

    function aurora(palette) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const t = clock * 0.44;
      for (let k = 0; k < 2; k++) {
        const color = palette.colors[4 + k];
        const band = ctx.createLinearGradient(0, -150, 0, 10);
        band.addColorStop(0, color + "00");
        band.addColorStop(0.72, color + "38");
        band.addColorStop(0.91, color + "60");
        band.addColorStop(1, color + "00");
        ctx.fillStyle = band;
        for (let x = -40; x < width + 5; x += 5) {
          const u = x / 160 + t + k * 2;
          const y = heightView * (0.22 + 0.075 * k)
            + 40 * Math.sin(u) + 18 * Math.sin(2.4 * u - 1.7 * t);
          ctx.globalAlpha = Math.min(1, palette.light * (0.48 + 0.2 * Math.sin(u * 2) + noise(Math.floor(x / 5)) * 0.2));
          ctx.save();
          ctx.translate(x, y);
          ctx.transform(1, 0, -0.24, 1, 0, 0);
          ctx.fillRect(0, -150, 5.2, 160);
          ctx.restore();
        }
      }
      ctx.restore();
    }

    function backdrop() {
      const palette = atmosphere();
      ctx.fillStyle = palette.sky;
      ctx.fillRect(0, 0, width, heightView);
      for (let i = 0; i < 160; i++) {
        const x = mod(noise(i) * width - sled.x * 0.012, width);
        const y = noise(i + 750) * heightView * 0.58;
        ctx.globalAlpha = 0.64 + 0.32 * Math.sin(clock * 2 + i * 17);
        if (i % 11 === 0) star(x, y, 3.5, "#fffde9");
        else oval(x, y, 0.9, 0.9, "#fdfcff");
      }
      ctx.globalAlpha = 1;
      aurora(palette);
      const mx = width * 0.78;
      const my = heightView * 0.18;
      glow(mx, my, 103, "#fff8cb55");
      oval(mx, my, 32, 32, "#fffbd9");
      oval(mx - 11, my + 7, 10, 8, "#f6ecc6");
      oval(mx + 10, my - 16, 6, 6, "#f6ecc6");

      for (let i = 0; i < 3; i++) {
        const y = heightView * (0.66 + 0.085 * i) - 270 - cameraY * depths[i] * 0.48;
        for (let x = -mod(sled.x * depths[i], TILE); x < width; x += TILE) {
          ctx.drawImage(layers[i], x, y, TILE + 0.35, 440);
        }
        ctx.fillStyle = ["#4569a0", "#274878", "#102e51"][i];
        ctx.fillRect(0, y + 439, width, heightView);
      }
    }

    function drawCandyMilestone(x) {
      const y = height(x);
      const meters = Math.round(x / UNITS_PER_METRE);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(clamp(Math.atan(slope(x)) * 0.35, -0.25, 0.25));
      line(0, 4, 0, -52, "#ffffff", 7);
      for (let s = -46; s < 0; s += 12) {
        line(-1, s, 2, s + 5, "#e62646", 4);
      }
      glow(0, -56, 20 + 4 * Math.sin(clock * 5), "#ffd966aa");
      oval(0, -56, 6, 6, "#fff5b8");
      ctx.font = "800 12px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff";
      ctx.fillText(meters + "m", 0, -68);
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
      ice.addColorStop(0, "#3487b7");
      ice.addColorStop(0.55, "#1a5488");
      ice.addColorStop(1, "#0d274e");
      ctx.fillStyle = ice;
      ctx.fill();
      ctx.save();
      ctx.clip();
      for (const [color, thickness] of [["#123861", 68], ["#63bfdd", 54],
        ["#afebfb", 43], ["#f4fcff", 29], ["#ffffff", 9]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = thickness;
        ctx.stroke();
      }
      for (let i = Math.floor(left / 24); i < end / 24; i++) {
        const x = i * 24;
        const y = height(x);
        const n = noise(i);
        line(x, y + 52, x - 11, y + 59 + 34 * n, "#91daff28", 3 + 8 * n);
        oval(x + 7, y + 74 + 104 * noise(i + 60), 2, 2, "#93dbf886");
        if (n > 0.58) oval(x, y + 9, 4, 1.3, "#b0ddeb", Math.atan(slope(x)));
      }
      glaze(start, end);
      ctx.restore();
    }

    const ink = "#451f35";
    const snow = "#fff9ec";
    const gold = "#ffcf58";

    function gift(x, y, size, color) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(size, size);
      shape("M-10 -6 H10 V10 H-10Z", color, ink, 1.3);
      shape("M-12 -8 H12 V-3 H-12Z", color, ink, 1);
      shape("M-2 -8 H2 V10 H-2Z", "#ffe48a");
      shape("M0 -8 C-14 -8 -7 -20 0 -8 C8 -20 14 -8 0 -8", null, "#ffe48a", 2.6);
      ctx.restore();
    }

    function drawPickup(item) {
      const t = clock * 3 + item.x;
      ctx.save();
      ctx.translate(item.x, item.y + 4 * Math.sin(t));
      if (item.magic) {
        glow(0, 0, 46, "#5bffe4bc");
        ctx.rotate(Math.sin(t) * 0.12);
        shape("M-6 -17 H6 V-10 Q24 8 9 17 Q0 21 -9 17 Q-24 8 -6 -10Z", "#083c65", "#dcffff", 2.5);
        shape("M-12 2 Q-4 -5 12 1 Q16 16 0 16 Q-16 16 -12 2Z", "#18e2c4");
        shape("M-8 -21 H8 V-15 H-8Z", gold, ink, 1.6);
        star(1, 3, 10, "white");
        oval(-7, -4, 2, 3, "white");
      } else {
        glow(0, 0, 28, "#ffc43088");
        ctx.scale(0.82 + 0.18 * Math.cos(t), 1);
        oval(0, 0, 17, 18, "#a85722");
        oval(0, -2, 17, 17, "#ffe78a");
        oval(0, -2, 14, 14, "#eb9423");
        gift(0, -1, 0.8, "#d32545");
        star(-10, -13, 3 + Math.sin(t) * 2, snow);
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
      ctx.strokeStyle = "#19d6bd";
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.restore();

      shape("M-21 -5 Q-21 -46 0 -42 Q17 -40 23 -3Z", "#df253b", ink, 2.5);
      shape("M4 -35 L12 -5", null, snow, 6);
      oval(2, -47, 16, 16, "#ffc29a");
      shape("M-16 -46 Q-10 -36 0 -42 Q10 -37 16 -44 Q25 -34 10 -22 Q4 -17 -4 -24 Q-18 -24 -16 -46Z",
        snow, "#dfebf1", 1.7);
      shape("M-16 -57 Q-12 -82 -36 -67 Q-22 -81 -13 -79 Q8 -82 17 -56Z", "#fa3345", ink, 2);
      oval(-34, -66, 6.5, 6.5, snow);
      shape("M-15 -55 Q-4 -61 16 -55", null, snow, 9);
      shape("M-1 -51 Q3 -54 6 -51", null, "white", 2.3);
      oval(5, -48, 2, 2.5, ink);
      oval(15, -48, 1.6, 2.2, ink);
      oval(10, -40, 4.2, 3, "#8e3342");
      shape("M10 -44 Q3 -48 -2 -40 Q4 -37 10 -42 Q18 -38 21 -41 Q18 -46 10 -44", "white");
      oval(11, -45, 5.2, 3.9, "#ee855f");
      line(-8, -27, 7, -15, "#a91433", 13);
      line(7, -15, 25, -22, "#ee3341", 12);
      line(20, -24, 23, -17, snow, 6);
      oval(29, -23, 8, 7, "#177765");
      oval(26, -28, 3, 4, "#32a28c");
    }

    function drawSleigh() {
      const s = sled;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      if (boost) glow(0, 0, 76, "#ffd96644");
      if (magnetTimer > 0) {
        const pulse = 104 + 14 * Math.sin(clock * 14);
        glow(0, -10, pulse, "#ffd9665c");
        ctx.save();
        ctx.rotate(clock * 2.6);
        ctx.strokeStyle = "rgba(255, 224, 112, 0.78)";
        ctx.lineWidth = 2.6;
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.ellipse(0, -10, 86, 52, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      if (stabilizeAssistTimer > 0) {
        glow(0, -8, 92, "#6fffd266");
        ctx.save();
        ctx.strokeStyle = "rgba(123, 231, 255, 0.85)";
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
      shape("M-61 -4 Q-56 0 -43 0 H43 Q72 0 68 -15 Q66 -21 60 -17", null, ink, 7);
      shape("M-61 -5 Q-56 -1 -43 -1 H43 Q72 -1 68 -16 Q66 -22 60 -18", null, gold, 4);
      ctx.restore();

      ctx.save();
      ctx.translate(-38, -5 - Math.sin(stride * 2) * 2 - s.bounce * 9);
      ctx.rotate(-0.12 + Math.sin(clock * 5) * 0.06);
      gift(-9, -33, 1.15, "#2aa999");
      gift(9, -38, 0.95, "#c54b86");
      shape("M-17 -32 Q-39 -17 -25 8 H16 Q29 -12 10 -31 L14 -37 Q-5 -30 -21 -39Z", "#8b2446", ink, 2);
      shape("M-17 -32 Q-3 -26 10 -31", null, gold, 3);
      shape("M-17 -24 Q-24 -14 -22 -7", null, "#cd5662", 5);
      ctx.restore();

      ctx.save();
      ctx.translate(0, s.bounce * 7);
      drawSanta();
      ctx.restore();

      const paint = ctx.createLinearGradient(0, -14, 0, 19);
      paint.addColorStop(0, "#ff5355");
      paint.addColorStop(0.54, "#d51838");
      paint.addColorStop(1, "#801538");
      shape("M-65 -20 Q-37 0 25 -8 Q44 -9 53 -25 Q65 -36 69 -22 Q71 -13 60 -12 L52 8 Q48 17 30 17 H-35 Q-58 16 -65 -20Z",
        paint, ink, 3);
      shape("M-65 -20 Q-37 0 25 -8 Q44 -9 53 -25 Q65 -36 69 -22 Q71 -13 60 -16", null, gold, 4);
      shape("M-50 5 Q-45 13 -31 13 H32 Q45 13 49 5", null, "#fda544", 3);
      shape("M-8 4 Q-29 -6 -35 2 Q-35 8 -29 5 M8 4 Q29 -6 35 2 Q35 8 29 5", null, "#ffcf77", 1.8);
      oval(0, 4, 10, 10, "#a22639");
      star(0, 4, 10, "#ffdf68");
      glow(63, -21, 23, "#ffb844bc");
      oval(63, -21, 6, 7, ink);
      oval(63, -21, 5, 6, "#ffa332");
      oval(64, -22, 3, 4, "#fff7c5");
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
      line(hip, 3, knee, kneeY, far ? "#633240" : "#a65332", 7.5);
      line(knee, kneeY, foot, footY, far ? "#512f3a" : "#d37b43", 5.1);
      line(foot, footY - 2, foot + 2, footY + 2, "#341f30", 5);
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
      const coat = lead ? "#bd6236" : "#945235";

      if (phase === "running" && run > 0.55 && leap < 0.18 && Math.random() < 0.35) {
        spark(x - 18, height(x) - 2, boost ? "star" : "snow");
      }

      ctx.save();
      ctx.translate(x, bodyY);
      ctx.rotate(angle);
      leg(-19, cycle + Math.PI, true, leap, run);
      leg(17, cycle, true, leap, run);
      shape("M-23 -6 Q-43 -20 -36 -4 Q-30 3 -21 1", snow, ink, 1.6);
      oval(0, 0, 30, 15, coat);
      leg(-19, cycle, false, leap, run);
      leg(17, cycle + Math.PI, false, leap, run);
      shape("M0 -9 Q17 -12 22 -32 L35 -25 Q36 -1 22 8 L12 11Z", coat);
      shape("M34 -24 Q41 -9 25 6 L26 1 L19 5 L23 -2 Q32 -8 28 -22Z", "#ffe1ad");
      oval(-10, -4, 2, 1.6, "#ffe0b5");
      oval(-16, -8, 1.8, 1.5, "#ffe0b5");
      oval(-20, -3, 1.6, 1.4, "#ffe0b5");
      shape("M16 -20 Q23 -10 36 -13", null, "#ba163a", 6);
      shape("M16 -22 Q23 -12 36 -15", null, "#ffbf55", 1.8);
      oval(31, -9, 4, 4, gold);
      oval(32, -8, 1.3, 1.3, ink);
      ctx.translate(27, -30);
      ctx.rotate(nod);
      shape("M7 -4 Q12 -16 4 -25 M10 -14 Q19 -13 20 -22 M8 -19 L14 -24", null, "#845239", 3.7);
      shape("M-2 -5 Q-12 -12 -12 -31 M-11 -19 Q-23 -20 -23 -29 M-12 -24 L-5 -31 M-19 -21 L-16 -27", null, "#ffda98", 3.8);
      shape("M-2 -6 Q-23 -18 -18 -7 Q-14 2 -3 1", coat, ink, 1.4);
      shape("M-8 -3 Q-3 -17 12 -9 L18 -3 Q33 -4 27 7 Q20 16 1 10 Q-8 8 -8 -3Z", coat, ink, 1.5);
      oval(19, 6, 9.5, 5.5, "#ffe0b5");
      oval(9, -2, 3.4, 4.5, "#311b27");
      oval(10, -3, 1.4, 1.4, "white");
      shape("M13 6 Q16 9 20 7", null, ink, 1.1);
      if (lead) glow(27, 1, 24 + 4 * Math.sin(clock * 6), "#ff2724dc");
      oval(27, 1, lead ? 6.7 : 5, lead ? 6 : 4, lead ? "#ff293a" : "#311f2c");
      oval(25, -1, 1.9, 1.3, "#fff1dc");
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
      ctx.strokeStyle = "#ffa62d44";
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffdf73";
      ctx.stroke();
      star(middle, (a.y + b.y + 2 * droop) / 4, 4, "#ffffdc");
    }

    function team() {
      const s = sled;
      for (const offset of [0, 124, 236]) {
        const x = s.x + offset;
        oval(x, height(x) + 6, offset ? 31 : 54, 4, "#243e7136", Math.atan(slope(x)));
      }
      const hand = {
        x: s.x + 29 * Math.cos(s.angle) + 23 * Math.sin(s.angle),
        y: s.y + 29 * Math.sin(s.angle) - 23 * Math.cos(s.angle)
      };
      const lead = deerPose(true);
      if (!intro.active) {
        beam(socket(s, 63, -21, 0.21), 216, 0.35, "#ffbb4f");
        const head = socket(lead, 27, -30, lead.nod);
        beam(socket(head, 27, 1, 0.24), 396, 0.32, "#ff6247");
      }
      const rudolph = drawDeer(true, lead);
      const partner = drawDeer(false, deerPose(false));
      reins(partner, rudolph);
      reins(hand, partner);
      drawSleigh();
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

      glow(0, 0, 115, "#ffd96688");
      glow(0, 26, 75, "#6fffd255");

      ctx.fillStyle = "#d92142";
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-64, -22, 128, 72, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffe074";
      ctx.fillRect(-13, -22, 26, 72);
      ctx.fillRect(-64, 6, 128, 16);

      ctx.save();
      ctx.translate(-66, -22);
      ctx.rotate(-open * 1.45);
      ctx.fillStyle = "#ff4564";
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-4, -22, 140, 24, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffe074";
      ctx.fillRect(52, -22, 28, 24);
      shape("M66 -22 C36 -22 48 -52 66 -22 C84 -52 96 -22 66 -22", null, "#ffe074", 5.5);
      ctx.restore();

      ctx.restore();
    }

    function drawCottage(x, y, w, h, wallColor) {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = wallColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.fillRect(-w / 2, -h, w, h);
      ctx.strokeRect(-w / 2, -h, w, h);

      ctx.fillStyle = "#b82341";
      ctx.beginPath();
      ctx.moveTo(-w * 0.64, -h + 4);
      ctx.lineTo(0, -h - h * 0.56);
      ctx.lineTo(w * 0.64, -h + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#f4fcff";
      ctx.beginPath();
      ctx.moveTo(-w * 0.66, -h + 2);
      ctx.lineTo(0, -h - h * 0.58);
      ctx.lineTo(w * 0.66, -h + 2);
      ctx.lineTo(w * 0.45, -h + 7);
      ctx.lineTo(0, -h - h * 0.42);
      ctx.lineTo(-w * 0.45, -h + 7);
      ctx.closePath();
      ctx.fill();

      glow(-w * 0.2, -h * 0.48, 24, "#ffd96655");
      glow(w * 0.2, -h * 0.48, 24, "#ffd96655");
      ctx.fillStyle = "#ffe588";
      ctx.fillRect(-w * 0.28, -h * 0.62, w * 0.18, h * 0.24);
      ctx.fillRect(w * 0.1, -h * 0.62, w * 0.18, h * 0.24);
      ctx.fillStyle = "#6c2c28";
      ctx.fillRect(-7, -h * 0.42, 14, h * 0.42);
      ctx.restore();
    }

    function drawNorthPoleFinish() {
      const base = height(FINISH_X);
      drawCottage(FINISH_X + 125, height(FINISH_X + 125) + 4, 84, 58, "#7e3d4c");
      drawCottage(FINISH_X + 255, height(FINISH_X + 255) + 4, 98, 66, "#375b8c");

      const tx = FINISH_X + 190;
      const ty = height(tx) + 4;
      pine(ctx, tx, ty, 195, "#156352", "#e9fbff", true);
      glow(tx, ty - 196, 46 + 8 * Math.sin(clock * 4), "#ffe57f99");
      star(tx, ty - 196, 17, "#fff29b");

      ctx.save();
      ctx.translate(FINISH_X - 78, height(FINISH_X - 78) + 2);
      line(0, 0, 0, -64, "#793622", 6);
      ctx.fillStyle = "#d92142";
      ctx.strokeStyle = "#ffe074";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-42, -76, 84, 24, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = "900 10px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText("NORTH POLE", 0, -60);
      ctx.restore();

      ctx.save();
      ctx.translate(FINISH_X, base + 2);
      glow(0, -108, 120, "#ffd96655");
      for (const side of [-34, 34]) {
        line(side, 2, side, -138, "#ffffff", 11);
        for (let y = -132; y < -6; y += 16) line(side - 2, y, side + 2, y + 7, "#e62646", 5);
        glow(side, -144, 18, "#ffd966bb");
        oval(side, -144, 7, 7, "#ffe57f");
      }
      ctx.fillStyle = "#b81d3d";
      ctx.strokeStyle = "#ffe074";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-62, -136, 124, 32, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fff7cc";
      ctx.font = "900 13px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText(`FINISH · ${FINISH_METRES}m`, 0, -115, 116);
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
        if (p.kind === "shard") {
          line(p.x, p.y, p.x - p.vx * 0.025, p.y - p.vy * 0.025, "#81ecff", 1.7);
          star(p.x, p.y, p.radius * 1.55, "#eaffff");
        } else if (p.kind === "clump") {
          oval(p.x, p.y, p.radius, p.radius * 0.65, "#b5def3", p.life * 18);
          oval(p.x, p.y - 1, p.radius * 0.85, p.radius * 0.5, "#fff", p.life * 18);
        } else if (p.kind === "snow") oval(p.x, p.y, p.radius, p.radius, "white");
        else if (p.kind === "firework") star(p.x, p.y, p.radius * 1.9, p.color);
        else star(p.x, p.y, p.radius * 1.7, p.kind === "gold" || p.radius > 4 ? "#ffdf68" : "#a0fff4");
      }
      ctx.font = "800 19px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      for (const label of labels) {
        const pop = 1 + 0.28 * Math.max(0, 1 - (1 - label.life) * 5);
        ctx.save();
        ctx.translate(label.x, label.y);
        ctx.scale(pop, pop);
        ctx.globalAlpha = Math.min(1, 2 * label.life);
        ctx.strokeStyle = "#0b162c";
        ctx.strokeText(label.text, 0, 0);
        ctx.fillStyle = label.color;
        ctx.fillText(label.text, 0, 0);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }

    function render() {
      resize();
      backdrop();
      const w = width / zoom, h = heightView / zoom;
      const hit = still.matches ? 0 : impact;
      const left = sled.x - w * 0.28 + 2 * hit * Math.sin(clock * 97);
      const top = clamp(cameraY - h * 0.63, sled.y - h * 0.76, sled.y - h * 0.29)
        + hit * (5 + 3 * Math.sin(clock * 83));
      ctx.save();
      ctx.scale(zoom, zoom);
      ctx.translate(-left, -top);
      ground(left, top + h, w);
      if (FINISH_X > left - 360 && FINISH_X < left + w + 360) drawNorthPoleFinish();
      if (intro && intro.portalAlpha > 0) drawGiftBoxPortal();
      for (const item of pickups) {
        if (item.x < left + w + 44) {
          if (item.magnetized && magnetTimer > 0) {
            ctx.save();
            ctx.strokeStyle = item.magic ? "rgba(66, 240, 194, 0.45)" : "rgba(245, 196, 81, 0.48)";
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.moveTo(sled.x + 12, sled.y - 22);
            ctx.lineTo(item.x, item.y);
            ctx.stroke();
            ctx.restore();
          }
          drawPickup(item);
        }
      }
      drawGhost(left, left + w);
      if (intro && intro.active && intro.t < 0.26) {
        const emerge = clamp((intro.t - 0.05) / 0.21, 0, 1);
        if (emerge > 0) {
          ctx.save();
          ctx.translate(sled.x, sled.y);
          ctx.scale(mix(0.35, 1, emerge), mix(0.35, 1, emerge));
          ctx.translate(-sled.x, -sled.y);
          team();
          ctx.restore();
        }
      } else {
        team();
      }
      effects();
      ctx.restore();

      // Kinetic speed streaks when surging downhill or firing Reindeer Turbo.
      const speedAbs = Math.abs(sled.vx);
      if (!still.matches && (speedAbs > 430 || boost)) {
        const intensity = clamp((speedAbs - 410) / 480 + (boost ? 0.35 : 0), 0.12, 1);
        const streakCount = boost ? 12 : 8;
        ctx.save();
        ctx.strokeStyle = boost ? `rgba(111, 227, 255, ${(0.22 * intensity).toFixed(2)})` : `rgba(244, 247, 251, ${(0.16 * intensity).toFixed(2)})`;
        ctx.lineWidth = boost ? 1.8 : 1.2;
        for (let i = 0; i < streakCount; i++) {
          const sx = mod(noise(i * 13) * width - clock * (720 + 260 * (i % 3)), width);
          const sy = (0.12 + 0.76 * noise(i + 41)) * heightView;
          const len = (36 + 74 * intensity) * (0.6 + 0.4 * noise(i + 9));
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + len, sy);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Snow gusts rise and fall across the mountain without altering the race physics.
      const gust = still.matches ? 0 : (1 - Math.cos(clock * 0.55)) / 2;
      const flakes = still.matches ? 0 : 40 + Math.floor(42 * gust);
      for (let i = 1; i <= flakes; i++) {
        const depth = noise(i + 325);
        const x = mod(noise(i + 28) * width - sled.x * (0.4 + depth) - clock * 14 - gust * (90 + 80 * depth), width);
        const y = mod(noise(i) * heightView + clock * (19 + 42 * depth) - cameraY * 0.4, heightView);
        const r = 0.65 + depth * 1.35;
        oval(x, y, r, r, "#ffffff9c");
      }

      // Peripheral telemetry hazard edge vignette for low fuel or dangerous mid-air pitch.
      const lowFuel = fuel <= 22;
      const pitchWarn = !sled.grounded && Math.abs(wrap(sled.angle)) > 0.95;
      if (phase === "running" && (lowFuel || pitchWarn)) {
        const pulse = still.matches ? 0.24 : 0.16 + 0.14 * (0.5 + 0.5 * Math.sin(clock * 9));
        const vig = ctx.createRadialGradient(
          width * 0.5, heightView * 0.5, Math.min(width, heightView) * 0.34,
          width * 0.5, heightView * 0.5, Math.max(width, heightView) * 0.72
        );
        vig.addColorStop(0, "rgba(232, 49, 75, 0)");
        vig.addColorStop(1, `rgba(232, 49, 75, ${pulse.toFixed(2)})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, width, heightView);
      }
    }

    function start(target, options) {
      canvas = target;
      needsResize = true;
      ctx = canvas.getContext("2d", { alpha: false });
      onEvent = typeof options.onEvent === "function" ? options.onEvent : null;
      best = Math.max(0, Math.floor(Number(options.best) || 0));
      bestDist = Math.max(0, Math.floor(Number(options.bestDist) || 0));
      selectPeak(options.stage);
      reset();
      render();
      emit("start");
      return snapshot();
    }

    function pause(active) {
      if (phase === (active ? "running" : "paused")) phase = active ? "paused" : "running";
      return snapshot();
    }

    function step(seconds, input = {}) {
      if (phase === "paused") return snapshot();
      accumulator += clamp(Number(seconds) || 0, 0, 0.1);
      while (accumulator >= DT) {
        accumulator -= DT;
        clock += DT;
        if (phase === "running") simulate(input);
        animateEffects();
      }
      render();
      return snapshot();
    }

    return {
      start, step, pause,
      triggerMagnet, triggerStabilize,
      isCelebrating: () => winCelebrationTimer > 0,
      get state() { return sled ? snapshot() : null; }
    };
  })();

  /* ==========================================================================
   * 4. AMBIENT AURORA / SNOW SCENERY + LANDING HERO + MAIN GAME LOOP
   * ========================================================================== */
  function readStored(key) {
    try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
  }
  function writeStored(key, val) {
    try { localStorage.setItem(key, String(val)); } catch {}
  }

  let bestScore = readStored("sleighsync-best-score");
  let bestDist = readStored("sleighsync-best-m");
  let isPlaying = false;
  let rafGame = 0;
  let heroRunning = !SleighSync.isController;

  const scenery = document.getElementById("scenery");
  const sCtx = scenery.getContext("2d");
  const hero = document.getElementById("hero");
  const preview = hero.getContext("2d");
  const introToggle = document.getElementById("intro-toggle");
  const resultPanel = document.getElementById("over");
  const sparks = document.getElementById("delivery-sparks");
  const fire = sparks.getContext("2d");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const circle = Math.PI * 2;
  const unit = n => Math.max(0, Math.min(1, n));
  const ease = n => (n = unit(n), n * n * (3 - 2 * n));
  const blend = (a, b, n) => a + (b - a) * n;
  const frac = n => n - Math.floor(n);
  const seed = i => frac(Math.sin(i * 52.47 + 17) * 3821.37);
  const settleAt = 3.12;
  let startAt = null, dissolve = null, fireworksAt = null;
  let ambientFrame = 0, skyDirty = true;
  const previous = document.createElement("canvas");
  const oldFrame = previous.getContext("2d");

  function hangLights() {
    for (const strand of document.querySelectorAll(".fairy-wire")) {
      const swags = strand.classList.contains("sky-wire")
        ? Math.max(2, Math.round(innerWidth / 172)) : 3;
      if (strand.childElementCount === 6 * swags) continue;
      strand.style.setProperty("--swags", swags);
      strand.replaceChildren();
      for (let i = 0; i < 6 * swags; i++) {
        const bulb = document.createElement("i");
        bulb.style.setProperty("--delay", (-5.6 * seed(i)).toFixed(2) + "s");
        strand.append(bulb);
      }
    }
  }
  hangLights();

  function sizeSurface(canvas, w, h) {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }
  function wash(c, y0, y1, ...colors) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function orb(c, x, y, r, color, ry = r) {
    c.beginPath();
    c.ellipse(x, y, r, ry, 0, 0, circle);
    c.fillStyle = color;
    c.fill();
  }
  function glow(c, x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + "00");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  function strokePath(c, d, color, width = 2) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke(new Path2D(d));
  }
  function shape(c, d, color) {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  }
  function box(c, x, y, w, h, radius, color) {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, radius);
    c.fill();
  }
  function star(c, x, y, r, color, angle = 0, points = 4) {
    c.beginPath();
    for (let j = 0; j < 2 * points; j++) {
      const a = j * Math.PI / points + angle;
      const size = j % 2 ? r * 0.32 : r;
      c.lineTo(x + size * Math.cos(a), y + size * Math.sin(a));
    }
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  function skyCurtain(c, w, h, t) {
    c.fillStyle = wash(c, 0, h, "#040d27", "#113665", "#2c7194");
    c.fillRect(0, 0, w, h);
    for (let b = 0; b < 3; b++) {
      c.beginPath();
      c.moveTo(0, 0);
      for (let x = 0; x <= w + 8; x += 8) {
        const y = 0.36 + 0.09 * b + 0.12 * Math.sin(x / w * 7 + t * 0.39 + b)
                  + 0.05 * Math.cos(x / w * 13 - t * 0.35);
        c.lineTo(x, h * y);
      }
      c.lineTo(w, 0);
      c.closePath();
      c.fillStyle = wash(c, 0, h * 0.75, "#17326500",
        ["#52ffbf40", "#ab89ff3d", "#4fedfc40"][b], "#5cdadd00");
      c.fill();
    }
  }
  function snow(c, w, h, t, count) {
    for (let i = 1; i <= count; i++) {
      const speed = 1 + i % 3;
      const x = frac(seed(i) + 0.025 * Math.sin(t * 0.72 + i) - t * 0.014 * speed) * w;
      const y = frac(seed(i + 92) + 0.037 * speed * t) * h;
      orb(c, x, y, 0.55 * speed, "#e7faffb8");
    }
  }

  function valley(c, t, run) {
    skyCurtain(c, 640, 256, t);
    for (let i = 0; i < 55; i++) {
      const x = seed(i) * 640, y = seed(i + 32) * 139;
      const r = 1.7 + 1.15 * Math.sin(i + t * 2);
      if (i % 5) orb(c, x, y, r * 0.45, "#f4fcffcd");
      else star(c, x, y, r * 1.7, "#fff4ca");
    }
    glow(c, 538, 54, 64, "#ffffb779");
    orb(c, 538, 54, 24, "#fff6cf");
    orb(c, 530, 46, 5, "#f8eabc");
    orb(c, 549, 60, 3, "#f8eabc");
    for (let k = 0; k < 2; k++) {
      c.beginPath();
      c.moveTo(0, 256);
      for (let x = 0; x <= 640; x += 4) {
        const u = x + run * (9 + k * 7);
        c.lineTo(x, 128 + 32 * k + 18 * Math.sin(u / 52 + k)
          + 11 * Math.cos(u / 21 + k) + 4 * Math.sin(u / 10));
      }
      c.lineTo(640, 256);
      c.fillStyle = k ? "#25527c" : "#4070a1";
      c.fill();
    }
    for (let i = 0; i < 8; i++) {
      const x = frac(i / 8 - run * 0.03125) * 768 - 62;
      c.save();
      c.translate(x, 177 + 7 * Math.sin(i * 7));
      box(c, -16, -12, 32, 21, 1, "#122950");
      shape(c, "M-21 -12 L-1 -26 L21 -12Z", "#d4f6ff");
      for (const dx of [-10, 0, 10]) {
        glow(c, dx, -5, 9, "#ffb14477");
        box(c, dx - 2, -8, 4, 6, 1, "#ffe395");
      }
      c.restore();
    }
    for (let i = 0; i < 32; i++) {
      const x = frac(i / 32 - run * 0.056) * 768 - 64;
      const size = 0.35 + seed(i) * 0.75;
      c.save();
      c.translate(x, 207 + seed(i + 5) * 11);
      c.scale(size, size);
      for (let j = 0; j < 3; j++) {
        const y = -66 + j * 18, r = 11 + j * 5;
        c.beginPath();
        c.moveTo(0, y); c.lineTo(r, y + 33); c.lineTo(-r, y + 33);
        c.fillStyle = j === 0 ? "#184369" : "#112e52";
        c.fill();
        shape(c, "M0 " + y + "l-6 15 6 -4 5 3Z", "#bcdeef");
      }
      c.restore();
    }
  }

  function ridge(x, run) {
    const u = x + run * 128;
    return 212 + 7 * Math.sin(u / 90) + 4 * Math.cos(u / 51);
  }
  function drawRidge(c, run) {
    c.beginPath();
    c.moveTo(0, 256);
    for (let x = 0; x <= 640; x += 4) c.lineTo(x, ridge(x, run));
    c.lineTo(640, 256);
    c.fillStyle = wash(c, 198, 256, "#ffffff", "#d4f4ff", "#75b7ec");
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 3;
    c.stroke();
    for (let i = 0; i < 26; i++) {
      const x = frac(seed(i) - run * 0.2) * 640;
      orb(c, x, ridge(x, run) + 10 + seed(i + 8) * 28, 3 + i % 9, "#ffffffaa", 1.2);
    }
  }

  function present(c, t) {
    const loose = ease((t - 0.67) / 0.57);
    const pop = unit((t - 1.18) / 0.83);
    const fade = ease((t - 1.56) / 0.49);
    if (fade >= 1) return;
    const shake = Math.sin(t * 39) * Math.sin(Math.PI * unit(t / 1.16));
    const gold = wash(c, -30, 82, "#fff4b4", "#f7b22b", "#fff49a", "#df8719");
    c.save();
    c.globalAlpha = 1 - fade;
    c.translate(320 + shake * 3, 126 + 85 * fade);
    c.rotate(0.042 * shake);
    glow(c, 0, 18, 139 + 8 * Math.sin(t * 8), "#ffba3899");
    box(c, -64, 0, 128, 82, 8, wash(c, 0, 82, "#ff4562", "#b50f41", "#790d37"));
    box(c, -59, 5, 118, 71, 5, "#ffae5a");
    box(c, -57, 7, 114, 67, 4, "#bb123c");
    for (const side of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        star(c, side * 35, 19 + 21 * j, j === 1 ? 11 : 5, "#ffdc75", 0, j === 1 ? 8 : 4);
      }
      star(c, side * 48, 40, 3, "#fff2bb");
    }
    box(c, -11, 1, 22, 81, 1, gold);
    box(c, -7, 1, 3, 81, 0, "#fff3a9");
    orb(c, 0, 1, 63, "#72152d", 7);
    if (pop > 0) {
      glow(c, 0, 0, 121, "#fff09cd9");
      orb(c, 0, 0, 61, "#fff4ac", 5);
    }
    c.save();
    c.translate(-167 * pop, -9 - 111 * Math.sin(Math.PI * pop) + 21 * pop);
    c.rotate(-1.5 * pop);
    c.globalAlpha *= 1 - ease((pop - 0.55) / 0.45);
    box(c, -70, -15, 140, 28, 6, wash(c, -15, 13, "#ff8791", "#ed163f", "#940d32"));
    box(c, -70, 7, 140, 4, 2, "#ffd773");
    box(c, -13, -15, 26, 27, 2, gold);
    c.save();
    c.globalAlpha *= 1 - ease((loose - 0.65) / 0.35);
    for (const s of [-1, 1]) {
      c.save();
      c.scale(s, 1);
      c.translate(loose * 23, -15);
      c.beginPath();
      c.moveTo(0, 1);
      c.bezierCurveTo(24, -47 + 26 * loose, 72, -37 - 8 * loose, 43 + 35 * loose, -10);
      c.bezierCurveTo(30 + 75 * loose, 2, 6 + 112 * loose, 0, 0 + 132 * loose, -47 * loose);
      c.lineWidth = 10 - 6 * loose;
      c.strokeStyle = "#ffc244";
      c.stroke();
      c.lineWidth = 2;
      c.strokeStyle = "#fff6ad";
      c.stroke();
      c.restore();
    }
    orb(c, 0, -15, 12, "#ffe08a", 10);
    c.restore();
    c.restore();
    for (let i = 0; i < 12; i++) {
      const a = circle * i / 12;
      star(c, 88 * Math.cos(a), 15 + 78 * Math.sin(a),
        4 + 3.8 * Math.sin(8 * t + i * 4), "#fff5af", 0.4 * t);
    }
    c.restore();
  }

  function giftShower(c, t) {
    const age = t - 1.18;
    if (age < 0 || age > 1.86) return;
    c.save();
    for (let i = 0; i < 94; i++) {
      const dt = age - seed(i) * 0.14;
      if (dt < 0) continue;
      const x = 320 + (seed(i + 25) - 0.5) * 493 * dt;
      const y = 123 - (65 + 231 * seed(i + 58)) * dt + 175 * dt * dt;
      c.globalAlpha = 1 - ease((dt - 0.65) / 1.04);
      if (i % 3 === 0) star(c, x, y, 5 + i % 6, "#ffde60", i + dt * 4, 5);
      else if (i % 3 === 1) orb(c, x, y, 1.5 + seed(i) * 2, "#fff");
      else star(c, x, y, 4, "#ccfaff", dt * 3, 6);
    }
    c.restore();
  }

  function santa(c) {
    c.save();
    strokePath(c, "M-51 -1 H36 Q59 -1 57 -18 Q55 -26 49 -20", "#ffd976", 4);
    strokePath(c, "M-30 -3 L-25 -14 M24 -3 L20 -14", "#ffc84d", 4);
    orb(c, -27, -34, 20, "#8c2356", 18);
    shape(c, "M-30 -48 L-41 -59 L-18 -56 L-24 -48Z", "#d35160");
    strokePath(c, "M-34 -49 L-23 -50", "#ffe193", 3);
    orb(c, 5, -35, 19, "#e5193d", 22);
    strokePath(c, "M9 -45 Q20 -37 32 -42", "#e5213e", 10);
    orb(c, 32, -42, 5, "#23745f");
    orb(c, 4, -56, 14, "#fff9e9");
    orb(c, 10, -59, 11, "#ffbf8d", 10);
    orb(c, 21, -57, 3.5, "#ff8b74");
    orb(c, 14, -61, 1.8, "#172243");
    shape(c, "M0 -58 Q8 -51 22 -54 Q21 -42 10 -39 Q-4 -45 0 -58", "#fff");
    shape(c, "M-8 -66 Q-1 -89 -25 -72 Q-10 -99 19 -66Z", "#f51f41");
    orb(c, -24, -71, 5, "white");
    box(c, -9, -69, 30, 7, 3, "white");
    shape(c, "M-51 -43 Q-28 -42 -20 -32 Q12 -20 43 -33 Q36 -10 21 -10 H-31 Q-45 -12 -51 -43", "#d6163c");
    strokePath(c, "M-51 -43 Q-28 -42 -20 -32 Q12 -20 43 -33 Q36 -10 21 -10 H-31", "#ffc849", 3);
    star(c, -9, -20, 7, "#ffec9c");
    c.restore();
  }

  function rudolph(c, stride) {
    c.save();
    c.translate(0, -26);
    for (const side of [-1, 1]) {
      for (const layer of [-1, 1]) {
        const x = side * 13, k = side * layer * stride;
        c.beginPath();
        c.moveTo(x, 4);
        c.lineTo(x + k * 7 + side * 4, 15);
        c.lineTo(x + k * 14 + side * 6, 24 - Math.abs(k) * 4);
        c.strokeStyle = layer < 0 ? "#763928" : "#bb6533";
        c.lineWidth = 5;
        c.stroke();
        orb(c, x + k * 14 + side * 6, 24 - Math.abs(k) * 4, 3.4, "#342035", 2);
      }
    }
    orb(c, -25, -5, 7, "#ffe0bc", 4);
    orb(c, 0, 0, 25, "#c36b36", 12);
    orb(c, 0, 5, 15, "#f8c385", 5);
    strokePath(c, "M15 0 L26 -21", "#cb753c", 15);
    strokePath(c, "M14 -13 L29 -6", "#e61942", 5);
    orb(c, 28, -5, 4, "#ffde66");
    strokePath(c, "M23 -28 Q9 -36 10 -53 M12 -43 L3 -46 M15 -37 L19 -49 M28 -31 Q35 -38 33 -51 M33 -41 L42 -47", "#f4bf78", 3);
    shape(c, "M24 -29 Q15 -40 9 -34 Q12 -22 24 -23", "#c7713b");
    orb(c, 29, -24, 14, "#da8543", 11);
    orb(c, 39, -20, 9, "#ffe4bf", 6);
    orb(c, 33, -27, 2.6, "#201a2a");
    orb(c, 34, -28, 0.9, "#fff");
    glow(c, 48, -23, 20 + 3 * stride, "#ff253cab");
    orb(c, 48, -23, 5.8, "#ff183c");
    orb(c, 49, -25, 1.9, "white");
    c.restore();
  }

  function team(c, t, run) {
    if (t < 1.27) return;
    const rise = ease((t - 1.27) / 0.54);
    const fall = unit((t - 1.81) / 0.59);
    const impact = Math.max(0, t - 2.4);
    const rebound = 27 * Math.exp(-5.7 * impact) * Math.abs(Math.sin(10 * impact));
    const x = 320 + 43 * Math.sin(run * 0.78);
    const sy = ridge(x - 66, run), ry = ridge(x + 65, run);
    const base = blend(blend(145, 95, rise), sy, fall * fall) - rebound;
    const stride = Math.sin(run * 15);
    const hop = 8 * Math.abs(stride);
    const dy = (ry - sy) * fall * fall - hop - 9 * Math.sin(fall * Math.PI);
    const scale = 0.21 + 0.79 * rise;
    if (fall > 0.4) {
      c.save();
      c.globalAlpha = ease((fall - 0.4) / 0.6) * 0.28;
      orb(c, x - 66, sy + 3, 62, "#255d94", 5);
      orb(c, x + 65, ry + 2, 30, "#255d94", 4);
      c.restore();
    }
    c.save();
    if (t < 1.81) {
      c.beginPath();
      c.rect(0, 0, 640, 126);
      c.clip();
    }
    c.translate(x, base);
    c.scale(scale, scale);
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(-34, -42);
    c.quadraticCurveTo(26, -16 + dy * 0.5, 86, dy - 36);
    c.strokeStyle = "#ffdc77";
    c.lineWidth = 2.6;
    c.stroke();
    c.save();
    c.translate(-66, 0);
    const pitch = Math.atan2(ridge(x - 42, run) - ridge(x - 90, run), 48);
    c.rotate(pitch * fall - 0.14 * (1 - fall) + rebound * 0.004);
    santa(c);
    c.restore();
    c.translate(65, dy);
    rudolph(c, stride);
    c.restore();
    for (let i = 0; i < 22 && run > 0; i++) {
      const age = frac(run * 1.9 + seed(i));
      const px = x - 105 - age * (38 + seed(i) * 79);
      const py = ridge(px, run) - 1 - Math.sin(Math.PI * age) * (8 + i % 14);
      orb(c, px, py, (1 - age) * 2.7 * ease(run * 4), "#fff");
    }
  }

  function drawHeroPreview(c, w, h, t) {
    const run = Math.max(0, t - 2.4);
    c.save();
    c.scale(w / 640, h / 256);
    valley(c, t, run);
    drawRidge(c, run);
    present(c, t);
    team(c, t, run);
    giftShower(c, t);
    snow(c, 640, 256, t, 44);
    c.restore();
  }

  const stageCallout = document.getElementById("stage-callout");
  const landingEl = document.getElementById("landing");
  if (SleighSync.isController || still.matches) {
    document.body.classList.remove("intro-active");
    document.body.classList.add("intro-settled");
  }
  if (landingEl && !SleighSync.isController && window.matchMedia("(pointer: fine)").matches) {
    landingEl.addEventListener("pointermove", e => {
      if (still.matches) return;
      const rect = landingEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      landingEl.style.setProperty("--mx", ((e.clientX - rect.left) / rect.width).toFixed(3));
      landingEl.style.setProperty("--my", ((e.clientY - rect.top) / rect.height).toFixed(3));
    });
  }
  if (stageCallout) {
    stageCallout.addEventListener("animationend", () => {
      stageCallout.hidden = true;
      stageCallout.dataset.show = "false";
    });
  }
  function showStageCallout(stageIdx, biome) {
    if (!stageCallout || still.matches) return;
    document.getElementById("callout-kicker").textContent = `STAGE 0${stageIdx + 1}`;
    document.getElementById("callout-title").textContent = String(biome || "").toUpperCase();
    document.getElementById("callout-goal").textContent = `TARGET ${peaks[stageIdx]} M`;
    stageCallout.hidden = false;
    stageCallout.dataset.show = "false";
    void stageCallout.offsetWidth;
    stageCallout.dataset.show = "true";
  }

  function setIntroLabel(done) {
    const label = done ? "Replay intro" : "Skip intro";
    if (introToggle.textContent !== label) introToggle.textContent = label;
  }
  introToggle.hidden = still.matches || !heroRunning;
  introToggle.addEventListener("click", () => {
    if (!heroRunning || still.matches) return;
    const now = performance.now();
    const replay = startAt !== null && now - startAt >= settleAt * 1000;
    sizeSurface(previous, hero.width, hero.height);
    oldFrame.drawImage(hero, 0, 0);
    dissolve = now;
    startAt = replay ? now : now - settleAt * 1000;
    document.body.classList.toggle("intro-settled", !replay);
    setIntroLabel(!replay);
  });

  function stopFireworks() {
    fireworksAt = null;
    sparks.hidden = true;
    fire.clearRect(0, 0, sparks.width, sparks.height);
  }
  function paintFireworks(now) {
    const t = Math.max(0, (now - fireworksAt) * 0.001);
    if (resultPanel.hidden || t >= 4.6 || still.matches) {
      stopFireworks();
      return;
    }
    const w = sparks.clientWidth, h = sparks.clientHeight;
    if (!w || !h) return;
    const dp = Math.min(2, window.devicePixelRatio || 1);
    sizeSurface(sparks, Math.round(w * dp), Math.round(h * dp));
    fire.save();
    fire.scale(dp, dp);
    fire.clearRect(0, 0, w, h);
    const colors = ["#ffd86a", "#62ffca", "#ff7799", "#c4afff", "#fff"];
    const radius = Math.min(w, h) * 0.235;
    for (let i = 0; i < 7; i++) {
      const age = (t - i * 0.43) / 1.18;
      if (age < 0 || age > 1) continue;
      const cx = w * [0.16, 0.84, 0.27, 0.72, 0.12, 0.88, 0.5][i];
      const cy = h * [0.24, 0.37, 0.1, 0.15, 0.64, 0.59, 0.12][i];
      const color = colors[i % colors.length];
      fire.globalAlpha = (1 - age) ** 1.25;
      glow(fire, cx, cy, radius * 0.57, color + "77");
      for (let j = 0; j < 32; j++) {
        const a = j * circle / 32 + i;
        const r = (1 - (1 - age) ** 3) * radius * (j % 2 ? 0.68 : 1);
        const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
        const y = cy + age * age * 56;
        fire.beginPath();
        fire.moveTo(cx + dx * 0.85, y + dy * 0.85);
        fire.lineTo(cx + dx, y + dy);
        fire.strokeStyle = color;
        fire.lineWidth = 2;
        fire.stroke();
        star(fire, cx + dx, y + dy, 3.6, color, a);
      }
    }
    fire.globalAlpha = 1 - ease((t - 3.4) / 1.2);
    for (let i = 0; i < 125; i++) {
      const dt = t - seed(i) * 1.65;
      if (dt < 0) continue;
      const y = -12 + h * dt * (0.31 + 0.23 * seed(i + 6));
      if (y > h + 12) continue;
      fire.save();
      fire.translate(seed(i + 19) * w + Math.sin(dt * 4 + i) * 30, y);
      fire.rotate(dt * 4 + i);
      fire.fillStyle = colors[i % colors.length];
      fire.fillRect(-2, -5, 4, 10 * Math.cos(dt * 6 + i));
      fire.restore();
    }
    fire.restore();
  }

  function renderAmbient(now) {
    ambientFrame = 0;
    if (isPlaying && fireworksAt === null) return;
    const quiet = still.matches;
    const t = quiet ? 0 : now * 0.001;
    if (!isPlaying && (!quiet || skyDirty)) {
      const w = Math.max(320, Math.floor(innerWidth / 2));
      const h = Math.max(240, Math.floor(innerHeight / 2));
      sizeSurface(scenery, w, h);
      skyCurtain(sCtx, w, h, t);
      snow(sCtx, w, h, t, 70);
      skyDirty = false;
    }
    if (heroRunning && !document.getElementById("landing").hidden) {
      if (startAt === null) startAt = now;
      const age = quiet ? settleAt : Math.max(0, (now - startAt) * 0.001);
      if (age >= 1.45 && !document.body.classList.contains("intro-settled")) {
        document.body.classList.add("intro-settled");
      }
      setIntroLabel(age >= settleAt);
      drawHeroPreview(preview, hero.width, hero.height, age);
      if (dissolve !== null) {
        preview.save();
        preview.globalAlpha = 1 - ease((now - dissolve) / 195);
        preview.drawImage(previous, 0, 0);
        preview.restore();
        if (now - dissolve >= 195) dissolve = null;
      }
    }
    if (fireworksAt !== null) paintFireworks(now);
    if (!quiet && (!isPlaying || fireworksAt !== null)) {
      ambientFrame = requestAnimationFrame(renderAmbient);
    }
  }

  function refreshWinterScene() {
    skyDirty = true;
    hangLights();
    if (!ambientFrame && (!isPlaying || fireworksAt !== null)) {
      ambientFrame = requestAnimationFrame(renderAmbient);
    }
  }
  window.addEventListener("resize", refreshWinterScene);
  still.addEventListener("change", () => {
    introToggle.hidden = still.matches || !heroRunning;
    dissolve = null;
    startAt = performance.now() - settleAt * 1000;
    if (still.matches) stopFireworks();
    refreshWinterScene();
  });

  // 5. Race lifecycle: results, pause, restart and the main animation loop.
  function delivered(details) {
    return details.won === true || details.outcome === "win" || details.outcome === "victory" ||
      /^(?:North Pole Finish Line|Delivery Complete)[!.]?$/i.test(String(details.reason || "").trim());
  }

  function showResult(details, won) {
    stopFireworks();
    resultPanel.dataset.result = won ? "won" : "down";
    document.getElementById("over-title").textContent = won ? "Delivery Complete!" : "Sleigh Down!";
    document.getElementById("over-reason").textContent = won
      ? "North Pole Finish Line"
      : details.reason || "Run Complete";
    resultPanel.hidden = false;
    resultPanel.scrollTop = 0;
    document.getElementById("over-time").textContent = timeLabel(details.elapsed);
    document.getElementById("over-pb").textContent = timeLabel(details.bestTime);
    const next = document.getElementById("next");
    next.hidden = !details.nextM;
    if (details.nextM) next.textContent = nextLabel(details.nextM);
    (next.hidden ? document.getElementById("restart") : next).focus({ preventScroll: true });
    if (won && !still.matches) {
      sparks.hidden = false;
      fireworksAt = performance.now();
    }
    refreshWinterScene();
  }

  function handleEngineEvent({ type, ...details }) {
    if (type === "gift") SleighAudio.play("gift", { streak: details.streak });
    else if (type === "refill") SleighAudio.play("fuel");
    else if (type === "flip") SleighAudio.play("flip");
    else if (type === "airtime") SleighAudio.play("airtime");
    else if (type === "turbo" && details.active) SleighAudio.play("turbo");
    else if (type === "magnet") SleighAudio.play("magnet");
    else if (type === "stabilize") SleighAudio.play("stabilize");
    else if (type === "ice") SleighAudio.play("ice");
    else if (type === "lowFuel") SleighAudio.play("lowFuel");
    else if (type === "over") {
      isPlaying = false;
      if (stageCallout) stageCallout.hidden = true;
      SleighAudio.setActiveLoop(false);
      SleighSync.clearInputs();
      const won = delivered(details);
      SleighAudio.play(won ? "stageClear" : "crash");
      if (details.score > bestScore) {
        bestScore = details.score;
        writeStored("sleighsync-best-score", bestScore);
      }
      if (details.distanceM > bestDist) {
        bestDist = details.distanceM;
        writeStored("sleighsync-best-m", bestDist);
      }
      document.getElementById("over-distance").textContent = `${details.distanceM} m`;
      document.getElementById("over-best").textContent = `${Math.max(bestDist, details.bestM)} m`;
      document.getElementById("over-score").textContent = String(details.score);
      document.getElementById("over-flips").textContent = String(details.flips);
      showResult(details, won);
      SleighSync.publishTelemetry(details, true);
    }
  }

  let selectedStage = 0;
  let lastFrame = 0;

  function command(action) {
    if (SleighSync.isController) return;
    if (action === "next" && !isPlaying && SleighEngine.state?.nextM) {
      selectedStage++;
      startGame();
      return;
    }
    if ((action === "magnet" || action === "stabilize") && isPlaying && SleighEngine.state?.phase === "running") {
      const ok = action === "magnet" ? SleighEngine.triggerMagnet() : SleighEngine.triggerStabilize();
      if (ok) SleighSync.publishTelemetry(SleighEngine.state, true);
      return;
    }
    if (!isPlaying || (action !== "pause" && action !== "resume")) return;
    const frozen = action === "pause";
    if (SleighEngine.state.phase !== (frozen ? "running" : "paused")) return;
    SleighSync.clearInputs();
    // The separate pairing heartbeat stays active while the race clock is stopped.
    if (frozen) {
      cancelAnimationFrame(rafGame);
      SleighAudio.setActiveLoop(false);
    } else {
      rafGame = requestAnimationFrame(frame);
    }
    const snap = SleighEngine.pause(frozen);
    if (frozen && stageCallout) stageCallout.hidden = true;
    document.getElementById("paused").hidden = !frozen;
    document.getElementById("controls").inert = frozen;
    lastFrame = performance.now();
    SleighSync.publishTelemetry(snap, true);
    if (frozen) document.getElementById("resume").focus({ preventScroll: true });
    else document.getElementById("resume").blur();
  }

  function startGame() {
    if (isPlaying || SleighSync.isController) return;
    SleighAudio.unlock();
    SleighSync.clearInputs();
    heroRunning = false;
    dissolve = null;
    stopFireworks();
    previous.width = previous.height = 1;
    if (ambientFrame) {
      cancelAnimationFrame(ambientFrame);
      ambientFrame = 0;
    }
    isPlaying = true;
    document.getElementById("landing").hidden = true;
    document.getElementById("game").hidden = false;
    window.scrollTo(0, 0);
    document.getElementById("controls").hidden = false;
    document.getElementById("over").hidden = true;
    document.getElementById("paused").hidden = true;
    document.getElementById("controls").inert = false;

    const board = document.getElementById("board");
    const initial = SleighEngine.start(board, {
      stage: selectedStage, best: bestScore, bestDist, onEvent: handleEngineEvent
    });
    showStageCallout(selectedStage, initial.biome);
    SleighSync.publishTelemetry(initial, true);

    cancelAnimationFrame(rafGame);
    lastFrame = performance.now();
    rafGame = requestAnimationFrame(frame);
  }

  // Browser time is in milliseconds. Physics expects seconds, capped after a stall.
  function frame(now) {
    const seconds = Math.max(0, Math.min(0.05, (now - lastFrame) / 1000));
    lastFrame = now;
    const input = SleighSync.getInput();
    const race = SleighEngine.step(seconds, input);
    SleighAudio.updateMotion(race, now);
    if (isPlaying) SleighSync.publishTelemetry(race);

    // A win keeps drawing the fireworks after the final score is locked.
    if (isPlaying || SleighEngine.isCelebrating()) {
      rafGame = requestAnimationFrame(frame);
    }
  }

  SleighSync.init({ onStart: startGame, onCommand: command });
  if (!SleighSync.isController) {
    document.getElementById("next").onclick = () => command("next");
    document.getElementById("pause").onclick = () => command("pause");
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && isPlaying) command("pause");
    });
    document.getElementById("retry").onclick = () => {
      if (SleighEngine.state?.phase !== "paused") return;
      isPlaying = false;
      startGame();
    };
    document.getElementById("resume").onclick = () => command("resume");
    document.getElementById("first-goal").textContent = peaks[0];
    document.getElementById("start").onclick = startGame;
    document.getElementById("restart").onclick = startGame;
    window.addEventListener("keydown", event => {
      if (event.repeat || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.target && event.target.tagName === "INPUT") return;
      if (!isPlaying && !resultPanel.hidden && event.target === document.body && (event.key === " " || event.key === "Enter")) {
        event.preventDefault();
        startGame();
      }
    });
  }
  ambientFrame = requestAnimationFrame(renderAmbient);
})();
