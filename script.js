(() => {
  "use strict";

  /* ==========================================================================
   * 1. PROCEDURAL WEB AUDIO SFX (Zero external audio files)
   * ========================================================================== */
  const SleighAudio = (() => {
    let ctx = null;
    let noiseBuffer = null;
    let muted = false;
    let lastLowFuelAt = 0;

    function ensureContext() {
      if (muted) return null;
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      if (!noiseBuffer && ctx) {
        const length = Math.floor(ctx.sampleRate * 0.6);
        noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      }
      return ctx;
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
      gain.connect(c.destination);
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
      gain.connect(c.destination);
      src.start(t0);
      src.stop(t0 + dur + 0.01);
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
        case "pair": {
          tone(587.33, 0.09, "triangle", 0, 0.09);
          tone(880.0, 0.16, "triangle", 0.07, 0.09);
          break;
        }
      }
    }

    return {
      play,
      setMuted(next) { muted = Boolean(next); return muted; },
      isMuted: () => muted,
      unlock: ensureContext
    };
  })();

  /* ==========================================================================
   * 2. INPUT, PAIRING & TWO-SCREEN BROADCASTCHANNEL SYNC (PS 6)
   * ========================================================================== */
  const SleighSync = (() => {
    const isController = new URLSearchParams(location.search).get("mode") === "controller";
    const role = isController ? "controller" : "game";
    const roomCode = isController ? "" : String(Math.floor(1000 + Math.random() * 9000));

    const held = { brake: new Set(), gas: new Set(), turbo: new Set() };
    const remoteInput = { brake: false, gas: false, turbo: false };

    let channel = null;
    let targetCode = "";
    let paired = false;
    let pairTimer = 0;
    let lastSeen = 0;
    let lastTelemetrySentAt = 0;

    let latestTelemetry = {
      phase: "landing",
      reason: "",
      speedKmh: 0,
      fuelPct: 100,
      turboPct: 100,
      turboActive: false,
      distanceM: 0,
      bestM: 0,
      coins: 0,
      flips: 0,
      alertTone: "clear",
      alertText: "Trail clear — ready to climb"
    };

    let onStartRequested = () => {};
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
      if (!statusEl) return;
      statusEl.classList.toggle("connected", connected);
      if (connected) statusEl.textContent = isController ? "Game linked" : "Controller linked";
      else if (!isController) statusEl.textContent = "Solo mode";
      else if (!channel || location.protocol === "file:") statusEl.textContent = "Try hosted game";
      else statusEl.textContent = "Enter room code";
    }

    function sendControllerInput(type = "input") {
      if (!channel || !isController || !paired || !targetCode) return;
      channel.postMessage({
        role,
        type,
        code: targetCode,
        input: getLocalInput(),
        pingAt: Date.now()
      });
    }

    function sendGameState(type = "state", echoAt = 0, force = false) {
      if (!channel || isController) return;
      const now = performance.now();
      if (!force && type === "state" && !echoAt && now - lastTelemetrySentAt < 65) return;
      lastTelemetrySentAt = now;
      channel.postMessage({ role, type, code: roomCode, ...latestTelemetry, echoAt });
    }

    function renderGameHud(t) {
      const set = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
      };
      set("hud-distance", `${Math.floor(t.distanceM)} m`);
      set("hud-best", `${Math.floor(t.bestM)} m`);
      set("hud-coins", String(t.coins));
      set("hud-flips", String(t.flips));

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
      document.getElementById("pad-coins").textContent = String(data.coins || 0);
      document.getElementById("pad-flips").textContent = String(data.flips || 0);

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

      const stateEl = document.getElementById("pad-state");
      const actionBtn = document.getElementById("pad-action");
      if (data.phase === "running" || data.phase === "playing") {
        stateEl.textContent = "Live · Driving Sleigh";
        actionBtn.hidden = true;
      } else if (data.phase === "over") {
        stateEl.textContent = data.reason || "Run Complete";
        actionBtn.textContent = "Play Again";
        actionBtn.hidden = false;
      } else {
        stateEl.textContent = "Connected · Ready";
        actionBtn.textContent = "Start Climb";
        actionBtn.hidden = false;
      }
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
      remoteInput.brake = false;
      remoteInput.gas = false;
      remoteInput.turbo = false;
      refreshPedalVisuals();
      if (isController) {
        targetCode = "";
        setPadPaired(false, reason);
      } else {
        showConnection(false);
      }
    }

    function bindControls() {
      const keyMap = { arrowleft: "brake", a: "brake", arrowright: "gas", d: "gas", " ": "turbo" };
      const onKey = event => {
        if (event.target && event.target.tagName === "INPUT") return;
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

      window.addEventListener("blur", clearAllLocalInputs);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) clearAllLocalInputs();
      });
    }

    function initChannel() {
      try {
        channel = new BroadcastChannel("sleighsync-v1");
      } catch {
        channel = null;
      }
      showConnection(false);

      if (isController && !channel) {
        document.getElementById("pair-msg").textContent =
          "Cross-tab messaging is blocked on local files in this browser. Open via HTTP/HTTPS.";
      }
      if (!channel) return;

      channel.onmessage = ({ data }) => {
        if (!data || data.role === role) return;
        const expected = isController ? targetCode : roomCode;
        if (!expected || data.code !== expected) return;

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
        } else if (data.input) {
          remoteInput.brake = Boolean(data.input.brake);
          remoteInput.gas = Boolean(data.input.gas);
          remoteInput.turbo = Boolean(data.input.turbo);
          refreshPedalVisuals();
        }
      };

      setInterval(() => {
        if (lastSeen && Date.now() - lastSeen > 3000) {
          disconnect("Connection timed out. Re-enter code to reconnect.");
        }
        if (isController) sendControllerInput("heartbeat");
        else sendGameState("state", 0, true);
      }, 750);

      window.addEventListener("pagehide", () => {
        const code = isController ? targetCode : roomCode;
        if (code) channel.postMessage({ role, type: "closed", code });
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
        channel.postMessage({ role, type: "pair", code: entered, pingAt: Date.now() });
        pairTimer = setTimeout(() => {
          if (paired) return;
          targetCode = "";
          pairMsg.textContent = `No game found for code ${entered}. Check the Game tab.`;
        }, 1200);
      });

      document.getElementById("pad-action").addEventListener("click", () => {
        SleighAudio.unlock();
        if (channel && paired) {
          channel.postMessage({ role, type: "command", code: targetCode, action: "start", pingAt: Date.now() });
        }
      });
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
      const padWindow = window.open(event.currentTarget.href, "sleighsync-controller", features);
      if (padWindow) {
        event.preventDefault();
        padWindow.focus();
      }
    }

    function init({ onStart } = {}) {
      if (onStart) onStartRequested = onStart;
      if (isController) {
        document.getElementById("landing").hidden = true;
        document.getElementById("controller").hidden = false;
        initControllerForm();
      } else {
        document.getElementById("room-code").textContent = roomCode;
        document.getElementById("game-code").textContent = roomCode;
        const openLink = document.getElementById("open-controller");
        if (openLink) openLink.addEventListener("click", openControllerWindow);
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
      initChannel();
    }

    function publishTelemetry(patch, force = false) {
      Object.assign(latestTelemetry, patch);
      if (!isController) {
        renderGameHud(latestTelemetry);
        sendGameState("state", 0, force);
      }
    }

    return { init, isController, getInput, publishTelemetry };
  })();

  /* ==========================================================================
   * 3. REINDEER HILL CLIMB ENGINE (120 Hz Physics + HD Procedural Art)
   * ========================================================================== */
  const SleighEngine = (() => {
    const TAU = 2 * Math.PI;
    const DT = 1 / 120;
    const UNITS_PER_METRE = 25;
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

    function height(x) {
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
    let sled, phase, reason, fuel, turboCharge, points, flips, best, bestDist, streak;
    let clock, accumulator, cameraY, stride, boost, nextGroup;
    let pickups, particles, labels;
    let width, heightView, scale, dpr, sky;
    const layers = [];
    const paths = new Map();

    function score() {
      return points + Math.floor(sled.x / UNITS_PER_METRE);
    }

    function snapshot() {
      const distanceM = Math.floor(sled.x / UNITS_PER_METRE);
      const airborne = !sled.grounded;
      let alertTone = "clear";
      let alertText = "Trail clear — keep climbing!";
      if (fuel <= 25) {
        alertTone = "danger";
        alertText = "Low Magic Fuel — grab a glowing flask!";
      } else if (boost) {
        alertTone = "turbo";
        alertText = "REINDEER TURBO ACTIVE!";
      } else if (airborne && Math.abs(wrap(sled.angle)) > 1.15) {
        alertTone = "danger";
        alertText = "Level out before landing!";
      } else if (turboCharge >= 100) {
        alertTone = "turbo";
        alertText = "Reindeer Turbo READY — hit Space!";
      }
      return {
        score: score(),
        best: Math.max(best, score()),
        distanceM,
        bestM: Math.max(bestDist, distanceM),
        speedKmh: Math.round(3.6 * sled.vx / UNITS_PER_METRE),
        fuelPct: Math.ceil(fuel),
        turboPct: Math.round(turboCharge),
        turboActive: boost,
        phase,
        reason,
        flips,
        airborne,
        angle: sled.angle,
        alertTone,
        alertText
      };
    }

    function emit(type, details = {}) {
      if (onEvent) onEvent({ type, ...details });
    }

    function reset(status) {
      sled = {
        x: 0, y: -RIDE, vx: 0, vy: 0, angle: 0, spin: 0,
        grounded: true, flight: 0, launchAngle: 0, gasHeld: false,
        rear: RIDE, front: RIDE, bounce: 0
      };
      phase = status;
      reason = "";
      fuel = 100;
      turboCharge = 100;
      flips = points = nextGroup = streak = 0;
      clock = accumulator = stride = 0;
      cameraY = -RIDE;
      boost = false;
      pickups = [];
      particles = [];
      labels = [];
      populate();
    }

    function finish(why) {
      best = Math.max(best, score());
      bestDist = Math.max(bestDist, Math.floor(sled.x / UNITS_PER_METRE));
      phase = "over";
      reason = why === "empty" ? "Out of Magic Fuel" : "Sleigh Crashed!";
      boost = false;
      emit("over", snapshot());
    }

    function populate() {
      while (470 + nextGroup * 740 < sled.x + Math.max(width || 0, 1800) + 400) {
        const x = 470 + nextGroup * 740;
        if (nextGroup % 5 === 4) {
          pickups.push({ x, y: height(x) - 66, magic: true });
        } else {
          for (let i = 0; i < 4; i++) {
            const px = x + i * 60;
            const arch = 27 * Math.sin(i * Math.PI / 3);
            pickups.push({ x: px, y: height(px) - 57 - arch, magic: false });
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
        const dx = item.x - sled.x;
        if (dx > 87) continue;
        if (dx < -87) {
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
          points += 25;
          turboCharge = Math.min(100, turboCharge + 15);
          popup("+25", sled.x, sled.y - 100, "#fff1a5", Math.floor((item.x - 470) / 740));
          emit("gift", { points: 25, streak });
        }
        for (let j = 0; j < 9; j++) spark(item.x, item.y, "gold");
      }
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
      s.angle = road.angle + clamp(error, -0.32, 0.32);
      s.spin *= 0.16;
      s.grounded = true;
      s.bounce = Math.min(1, s.flight * 2);
      if (s.flight > 0.14) {
        for (let j = 0; j < 14; j++) spark(s.x - 28, s.y + 20, "snow");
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

    function simulate(input) {
      const s = sled;
      const gas = pedal(input.gas);
      const brake = pedal(input.brake);
      const wantsTurbo = !!input.turbo && !brake && turboCharge > 0;
      const turbo = wantsTurbo && (boost || turboCharge >= 20);
      if (turbo && !boost) emit("turbo", { active: true });
      else if (!turbo && boost) emit("turbo", { active: false });
      boost = turbo;
      if (boost) turboCharge = Math.max(0, turboCharge - 30 * DT);

      const road = surface(s.x);
      const drive = boost ? 790 : 365 * gas;
      const resistance = 32 + 0.00092 * s.vx * s.vx;
      const ax = s.grounded
        ? drive + 245 * Math.sin(road.angle) - resistance - 590 * brake
        : (boost ? 225 : 0) - 0.00012 * s.vx * s.vx;
      s.vx = clamp(s.vx + ax * DT, 0, 940);
      if (s.grounded) ride(road, gas);
      else inFlight(input, gas, brake);
      s.x += s.vx * DT;
      const next = surface(s.x);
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
      fuel = Math.max(0, fuel - DT * (0.8 + gas * 2.9 + (boost ? 2.5 : 0)));
      if (fuel <= 20) emit("lowFuel");
      collect();
      best = Math.max(best, score());
      bestDist = Math.max(bestDist, Math.floor(s.x / UNITS_PER_METRE));
      if (fuel <= 0) finish("empty");

      const target = mix(s.y, height(s.x + 215) - RIDE, 0.32);
      cameraY = mix(cameraY, target, 1 - Math.exp(-6 * DT));
      if (s.grounded && Math.random() < s.vx * DT / 8) spark(s.x - 44, s.y + s.rear, "snow");
      if (boost) spark(s.x - 54, s.y + 6, "star");
    }

    function spark(x, y, kind) {
      const snow = kind === "snow";
      const burst = kind === "gold";
      const life = 0.3 + Math.random() * (snow ? 0.2 : 0.46);
      particles.push({
        x, y, life, total: life, kind, radius: 1 + Math.random() * (snow ? 3 : 6),
        vx: burst ? Math.random() * 240 - 120 : -50 - Math.random() * 180,
        vy: burst || snow ? -40 - Math.random() * 140 : Math.random() * 120 - 60
      });
    }

    function animateEffects() {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= DT;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        p.x += p.vx * DT;
        p.y += p.vy * DT;
        if (p.kind !== "star") p.vy += 430 * DT;
      }
      for (let i = labels.length - 1; i >= 0; i--) {
        const label = labels[i];
        label.life -= DT;
        label.x += sled.vx * DT * 0.9;
        label.y = Math.min(label.y - 52 * DT, sled.y - 96);
        if (label.life <= 0) labels.splice(i, 1);
      }
    }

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

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const cssW = rect.width || 960;
      const cssH = rect.height || 540;
      const ratio = Math.min(3, globalThis.devicePixelRatio || 1);
      const w = Math.round(cssW * ratio);
      const h = Math.round(cssH * ratio);
      if (sky && canvas.width === w && canvas.height === h && dpr === ratio) return;
      canvas.width = w;
      canvas.height = h;
      dpr = ratio;
      scale = Math.min(w / 620, h / 535);
      width = w / scale;
      heightView = h / scale;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.lineJoin = ctx.lineCap = "round";
      sky = ctx.createLinearGradient(0, 0, 0, heightView * 0.85);
      sky.addColorStop(0, "#060f30");
      sky.addColorStop(0.43, "#163568");
      sky.addColorStop(0.72, "#4679a7");
      sky.addColorStop(1, "#ffa8a1");
      for (let i = 0; i < 3; i++) layers[i] = makeLayer(i);
    }

    function aurora() {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const t = clock * 0.44;
      for (let k = 0; k < 2; k++) {
        const color = k ? "#76ffcd" : "#a785ff";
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
          ctx.globalAlpha = 0.48 + 0.2 * Math.sin(u * 2) + noise(Math.floor(x / 5)) * 0.2;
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
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, heightView);
      for (let i = 0; i < 160; i++) {
        const x = mod(noise(i) * width - sled.x * 0.012, width);
        const y = noise(i + 750) * heightView * 0.58;
        ctx.globalAlpha = 0.64 + 0.32 * Math.sin(clock * 2 + i * 17);
        if (i % 11 === 0) star(x, y, 3.5, "#fffde9");
        else oval(x, y, 0.9, 0.9, "#fdfcff");
      }
      ctx.globalAlpha = 1;
      aurora();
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

    function ground(left, bottom) {
      const start = Math.floor(left / 8) * 8 - 48;
      const end = start + width + 112;
      const firstMark = Math.max(2500, Math.ceil(start / 2500) * 2500);
      for (let mx = firstMark; mx <= end; mx += 2500) drawCandyMilestone(mx);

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
      const motion = sled.vx / 600;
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
      for (const side of [-1, 1]) {
        const x = side * HALF_RUNNER;
        const foot = side < 0 ? s.rear : s.front;
        line(x * 0.65, 8, x, foot, "#793622", 7);
        line(x * 0.65, 8, x, foot, "#ffcc64", 3.7);
        line(x, 9, x * 0.5, foot, "#d5832f", 3);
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
      ctx.translate(0, -s.bounce * 5);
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

    function drawDeer(lead) {
      const x = sled.x + (lead ? 236 : 124);
      const cycle = stride + (lead ? 0 : 1.56);
      const run = Math.min(1, sled.vx / 180);
      const lift = Math.max(0, height(sled.x) - sled.y - RIDE);
      const leap = clamp(lift / 46, 0, 1);
      const angle = Math.atan(slope(x)) * (0.88 - 0.72 * leap) - leap * 0.11;
      const y = height(x) - 38 - 3 * run * Math.sin(cycle * 2) - 1.1 * Math.sin(clock * 3) - lift * 0.52;
      const bodyY = Math.min(y, sled.y + 58 + (lead ? 36 : 0));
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
      ctx.rotate(run * 0.08 * Math.sin(cycle * 2) - leap * 0.16);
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
      const rudolph = drawDeer(true);
      const partner = drawDeer(false);
      reins(partner, rudolph);
      reins(hand, partner);
      drawSleigh();
    }

    function effects() {
      for (const p of particles) {
        ctx.globalAlpha = p.life / p.total;
        if (p.kind === "snow") oval(p.x, p.y, p.radius, p.radius, "white");
        else star(p.x, p.y, p.radius * 1.7, p.kind === "gold" || p.radius > 4 ? "#ffdf68" : "#a0fff4");
      }
      ctx.font = "800 19px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      for (const label of labels) {
        ctx.globalAlpha = Math.min(1, 2 * label.life);
        ctx.strokeStyle = "#12264a";
        ctx.strokeText(label.text, label.x, label.y);
        ctx.fillStyle = label.color;
        ctx.fillText(label.text, label.x, label.y);
      }
      ctx.globalAlpha = 1;
    }

    function render() {
      resize();
      backdrop();
      const left = sled.x - width * 0.28;
      const top = clamp(cameraY - heightView * 0.63, sled.y - heightView * 0.76, sled.y - heightView * 0.29);
      ctx.save();
      ctx.translate(-left, -top);
      ground(left, top + heightView);
      for (const item of pickups) {
        if (item.x < left + width + 44) drawPickup(item);
      }
      team();
      effects();
      ctx.restore();

      for (let i = 1; i <= 68; i++) {
        const depth = noise(i + 325);
        const x = mod(noise(i + 28) * width - sled.x * (0.4 + depth) - clock * 14, width);
        const y = mod(noise(i) * heightView + clock * (19 + 42 * depth) - cameraY * 0.4, heightView);
        const r = 0.65 + depth * 1.35;
        oval(x, y, r, r, "#ffffff9c");
      }
    }

    function init(target, options = {}) {
      destroy();
      canvas = target;
      ctx = canvas.getContext("2d", { alpha: false });
      onEvent = typeof options.onEvent === "function" ? options.onEvent : null;
      best = Math.max(0, Math.floor(Number(options.best) || 0));
      bestDist = Math.max(0, Math.floor(Number(options.bestDist) || 0));
      reset("ready");
      render();
      return api;
    }

    function start() {
      reset("running");
      render();
      emit("start");
      return snapshot();
    }

    function step(seconds, input = {}) {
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

    function destroy() {
      canvas = ctx = onEvent = sky = sled = null;
      pickups = particles = labels = null;
      layers.length = 0;
      paths.clear();
    }

    const api = {
      init, start, step, destroy, height, slope,
      get state() { return sled ? snapshot() : null; }
    };
    return api;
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

  // Ambient falling snow + aurora curtain on the page background (#scenery).
  const scenery = document.getElementById("scenery");
  const sCtx = scenery.getContext("2d");
  const flakes = Array.from({ length: 70 }, (_, i) => ({
    x: (i * 97) % 1000 / 1000,
    y: (i * 151) % 1000 / 1000,
    r: 1 + (i % 3) * 0.8,
    speed: 0.03 + (i % 5) * 0.014
  }));

  function renderAmbient(now) {
    const t = now / 1000;
    const w = scenery.width = Math.max(320, Math.floor(innerWidth / 2));
    const h = scenery.height = Math.max(240, Math.floor(innerHeight / 2));
    const sky = sCtx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#050d28");
    sky.addColorStop(0.55, "#112653");
    sky.addColorStop(1, "#1e4575");
    sCtx.fillStyle = sky;
    sCtx.fillRect(0, 0, w, h);

    sCtx.save();
    sCtx.globalCompositeOperation = "screen";
    for (let b = 0; b < 2; b++) {
      sCtx.beginPath();
      const base = h * (0.24 + b * 0.1);
      sCtx.moveTo(0, base);
      for (let x = 0; x <= w; x += 24) {
        sCtx.lineTo(x, base + Math.sin(x * 0.01 + t * 0.6 + b) * 26);
      }
      sCtx.lineTo(w, 0);
      sCtx.lineTo(0, 0);
      sCtx.closePath();
      const grad = sCtx.createLinearGradient(0, 0, 0, base + 30);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(0.8, b ? "rgba(140, 120, 255, 0.14)" : "rgba(95, 255, 205, 0.16)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      sCtx.fillStyle = grad;
      sCtx.fill();
    }
    sCtx.restore();

    sCtx.fillStyle = "rgba(255, 255, 255, 0.72)";
    for (const f of flakes) {
      f.y = (f.y + f.speed * 0.016) % 1;
      const x = ((f.x * w + Math.sin(t + f.y * 8) * 14) % w + w) % w;
      sCtx.beginPath();
      sCtx.arc(x, f.y * h, f.r, 0, Math.PI * 2);
      sCtx.fill();
    }

    // Animate landing hero preview until Start Climb is clicked.
    if (heroRunning) {
      const hero = document.getElementById("hero");
      if (hero && !document.getElementById("landing").hidden) {
        drawHeroPreview(hero.getContext("2d"), hero.width, hero.height, t);
      }
    }
    requestAnimationFrame(renderAmbient);
  }

  function drawHeroPreview(ctx, w, h, t) {
    ctx.clearRect(0, 0, w, h);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#0b1e48");
    sky.addColorStop(1, "#1c4b7a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Stars + glowing moon
    for (let i = 0; i < 24; i++) {
      ctx.globalAlpha = 0.4 + 0.5 * Math.sin(t * 2 + i);
      ctx.fillStyle = "#fffde2";
      ctx.fillRect((i * 53) % w, (i * 29) % (h * 0.65), 2, 2);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff9cc";
    ctx.beginPath();
    ctx.arc(w - 54, 34, 15, 0, Math.PI * 2);
    ctx.fill();

    // Rolling snow ridge
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 12) {
      ctx.lineTo(x, h - 22 - Math.sin(x * 0.02 + t * 2.4) * 8);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = "#eefaff";
    ctx.fill();

    // Mini animated sleigh + Rudolph silhouette gliding on ridge
    const sx = w * 0.34;
    const sy = h - 34 - Math.sin(sx * 0.02 + t * 2.4) * 8;
    const tilt = Math.cos(sx * 0.02 + t * 2.4) * -0.14;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(tilt);
    ctx.strokeStyle = "#ffd966";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-26, 6);
    ctx.lineTo(24, 6);
    ctx.quadraticCurveTo(32, 6, 33, -1);
    ctx.stroke();
    ctx.fillStyle = "#e02440";
    ctx.beginPath();
    ctx.roundRect(-22, -8, 42, 13, 5);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(-2, -14, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ff4564";
    ctx.beginPath();
    ctx.arc(-5, -21, 5, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Golden reins + leaping Rudolph
    const rx = sx + 88;
    const ry = h - 36 - Math.sin(rx * 0.02 + t * 2.4) * 8 - Math.abs(Math.sin(t * 7)) * 6;
    ctx.strokeStyle = "#ffd966";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx + 16, sy - 6);
    ctx.quadraticCurveTo((sx + rx) / 2, (sy + ry) / 2 + 8, rx - 8, ry - 4);
    ctx.stroke();

    ctx.save();
    ctx.translate(rx, ry);
    ctx.fillStyle = "#bd6236";
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 7, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(13, -10, 6, 0, Math.PI * 2);
    ctx.fill();
    // Galloping legs
    const stride = Math.sin(t * 14) * 7;
    ctx.strokeStyle = "#945235";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-8, 4); ctx.lineTo(-10 - stride, 13);
    ctx.moveTo(8, 4); ctx.lineTo(10 + stride, 13);
    ctx.stroke();
    // Glowing red nose
    ctx.fillStyle = "rgba(255, 50, 70, 0.45)";
    ctx.beginPath();
    ctx.arc(20, -10, 8 + Math.sin(t * 8) * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ff293a";
    ctx.beginPath();
    ctx.arc(19, -10, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function handleEngineEvent({ type, ...details }) {
    if (type === "gift") SleighAudio.play("gift", { streak: details.streak });
    else if (type === "refill") SleighAudio.play("fuel");
    else if (type === "flip") SleighAudio.play("flip");
    else if (type === "turbo" && details.active) SleighAudio.play("turbo");
    else if (type === "lowFuel") SleighAudio.play("lowFuel");
    else if (type === "over") {
      isPlaying = false;
      SleighAudio.play("crash");
      if (details.score > bestScore) {
        bestScore = details.score;
        writeStored("sleighsync-best-score", bestScore);
      }
      if (details.distanceM > bestDist) {
        bestDist = details.distanceM;
        writeStored("sleighsync-best-m", bestDist);
      }
      document.getElementById("over-reason").textContent = details.reason || "Run Complete";
      document.getElementById("over-distance").textContent = `${details.distanceM} m`;
      document.getElementById("over-best").textContent = `${Math.max(bestDist, details.bestM)} m`;
      document.getElementById("over-coins").textContent = String(details.score);
      document.getElementById("over-flips").textContent = String(details.flips);
      document.getElementById("over").hidden = false;
      SleighSync.publishTelemetry(details, true);
    }
  }

  function startGame() {
    if (isPlaying || SleighSync.isController) return;
    SleighAudio.unlock();
    heroRunning = false;
    isPlaying = true;
    document.getElementById("landing").hidden = true;
    document.getElementById("game").hidden = false;
    document.getElementById("controls").hidden = false;
    document.getElementById("over").hidden = true;

    const board = document.getElementById("board");
    SleighEngine.init(board, { best: bestScore, bestDist, onEvent: handleEngineEvent });
    const initial = SleighEngine.start();
    SleighSync.publishTelemetry(initial, true);

    cancelAnimationFrame(rafGame);
    let last = performance.now();
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const snap = SleighEngine.step(dt, SleighSync.getInput());
      SleighSync.publishTelemetry(snap, snap.phase !== "running");
      if (isPlaying && snap.phase === "running") {
        rafGame = requestAnimationFrame(frame);
      }
    }
    rafGame = requestAnimationFrame(frame);
  }

  SleighSync.init({ onStart: startGame });
  if (!SleighSync.isController) {
    document.getElementById("start").onclick = startGame;
    document.getElementById("restart").onclick = startGame;
  }
  requestAnimationFrame(renderAmbient);
})();
