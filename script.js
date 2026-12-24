// Both pages read the same controls. Only the game runs the simulation.
const isController = new URLSearchParams(location.search).get("mode") === "controller";
const role = isController ? "controller" : "game";
const roomCode = isController ? "" : String(Math.floor(1000 + Math.random() * 9000));
const connection = document.getElementById("status");
const held = new Map();
let remoteDirection = 0;
let lastSeen = 0;
let channel = null;
let targetCode = "";
let paired = false;
let pairTimer = 0;
let gamePhase = "landing";
let currentScore = 0;
let bestScore = readBestScore();
let multiplier = 1;
let shieldCharge = 0;
let coalCount = 0;
let muted = false;
let audioCtx = null;
let triggerShield = null;

function readBestScore() {
  try {
    return Number(localStorage.getItem("sleighsync-best")) || 0;
  } catch {
    return 0;
  }
}

function saveBestScore(value) {
  if (value <= bestScore) return;
  bestScore = value;
  try {
    localStorage.setItem("sleighsync-best", String(bestScore));
  } catch {
    // Ignore storage limits in private browsing.
  }
}

function unlockAudio() {
  if (muted || audioCtx) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio) audioCtx = new Audio();
}

function playTone(freq, duration, wave, delay, volume) {
  if (muted) return;
  unlockAudio();
  if (!audioCtx) return;
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  const start = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(start);
  osc.stop(start + duration);
}

function playSound(kind, streak = 1) {
  if (kind === "catch") {
    const base = 523 + Math.min(streak - 1, 6) * 45;
    playTone(base, 0.09, "triangle", 0, 0.12);
    playTone(base * 1.25, 0.12, "triangle", 0.06, 0.12);
  } else if (kind === "gold") {
    playTone(659, 0.08, "triangle", 0, 0.14);
    playTone(784, 0.09, "triangle", 0.06, 0.14);
    playTone(1046, 0.16, "triangle", 0.12, 0.14);
  } else if (kind === "power") {
    [440, 554, 659, 880].forEach((freq, i) => playTone(freq, 0.1, "square", i * 0.055, 0.07));
  } else if (kind === "hit") {
    playTone(210, 0.14, "sawtooth", 0, 0.11);
    playTone(110, 0.24, "sawtooth", 0.1, 0.11);
  }
}

const muteButton = document.getElementById("mute");
muteButton.addEventListener("click", () => {
  muted = !muted;
  muteButton.setAttribute("aria-pressed", String(muted));
  muteButton.textContent = muted ? "Sound Off" : "Sound On";
  if (!muted) playSound("catch", 1);
});

if (isController) {
  document.getElementById("landing").hidden = true;
  document.getElementById("controller").hidden = false;
} else {
  document.getElementById("room-code").textContent = roomCode;
  document.getElementById("game-code").textContent = roomCode;
  document.getElementById("best-score").textContent = bestScore;
}

function localDirection() {
  // Count each key or finger separately so releasing one keeps the others active.
  let total = 0;
  for (const direction of held.values()) total += direction;
  return Math.sign(total);
}

function getDirection() {
  return localDirection() || remoteDirection;
}

function sendState(type = isController ? "input" : "state", echoAt = 0) {
  if (!channel) return;
  if (isController) {
    if (!paired || !targetCode) return;
    channel.postMessage({ role, type, code: targetCode, direction: localDirection(), pingAt: Date.now() });
    return;
  }
  channel.postMessage({
    role,
    type,
    code: roomCode,
    phase: gamePhase,
    score: currentScore,
    best: bestScore,
    multiplier,
    shieldCharge,
    coalCount,
    echoAt
  });
}

function setInput(source, direction) {
  if (direction) held.set(source, direction);
  else held.delete(source);
  if (isController) sendState();
}

function handleKey(event) {
  if (event.target && event.target.tagName === "INPUT") return;
  if (event.type === "keydown" && (event.altKey || event.metaKey || event.ctrlKey)) return;
  const key = event.key.toLowerCase();
  if (key === " " && event.type === "keydown" && !event.repeat) {
    event.preventDefault();
    if (isController && channel && paired) {
      channel.postMessage({ role, type: "command", code: targetCode, action: "shield", pingAt: Date.now() });
    } else if (!isController && triggerShield) {
      triggerShield();
    }
    return;
  }
  if (!["arrowleft", "arrowright", "a", "d"].includes(key)) return;
  event.preventDefault();
  if (event.repeat) return;
  const direction = key === "arrowleft" || key === "a" ? -1 : 1;
  setInput(key, event.type === "keydown" ? direction : 0);
}
window.addEventListener("keydown", handleKey);
window.addEventListener("keyup", handleKey);

function bindButton(id, direction) {
  const button = document.getElementById(id);
  button.addEventListener("pointerdown", event => {
    button.setPointerCapture(event.pointerId);
    setInput(event.pointerId, direction);
  });
  // Capture ends on release or cancellation, even outside the button.
  button.addEventListener("lostpointercapture", event => setInput(event.pointerId, 0));
}
bindButton("left", -1);
bindButton("right", 1);
window.addEventListener("blur", () => {
  held.clear();
  if (isController) sendState();
});

function showConnection(connected) {
  connection.classList.toggle("connected", connected);
  if (connected) connection.textContent = isController ? "Game linked" : "Controller linked";
  else if (!isController) connection.textContent = "Solo mode";
  else if (!channel || location.protocol === "file:") connection.textContent = "Try hosted game";
  else connection.textContent = "Enter room code";
}

function syncPadHud(data) {
  document.getElementById("pad-score").textContent = data.score ?? 0;
  document.getElementById("pad-best").textContent = data.best ?? 0;
  document.getElementById("pad-combo").textContent = "x" + (data.multiplier || 1);
  if (data.echoAt) {
    document.getElementById("pad-ping").textContent = Math.max(1, Date.now() - data.echoAt) + " ms";
  }

  const alertLabel = document.getElementById("pad-alert");
  const storm = data.phase === "playing" && (data.coalCount || 0) >= 3;
  alertLabel.classList.toggle("danger", storm);
  alertLabel.textContent = storm ? `Radar: Coal storm (${data.coalCount})!` : "Radar: Clear skies";

  const shieldButton = document.getElementById("pad-shield");
  const charge = data.shieldCharge || 0;
  const shieldReady = data.phase === "playing" && charge >= 3;
  shieldButton.disabled = !shieldReady;
  shieldButton.classList.toggle("ready", shieldReady);
  shieldButton.textContent = shieldReady ? "Blast Coal!" : `Shield ${charge}/3`;

  const stateLabel = document.getElementById("pad-state");
  const actionButton = document.getElementById("pad-action");
  if (data.phase === "playing") {
    stateLabel.textContent = "Game in progress — steer now!";
    actionButton.hidden = true;
  } else if (data.phase === "over") {
    stateLabel.textContent = "Game over!";
    actionButton.textContent = "Play again";
    actionButton.hidden = false;
  } else {
    stateLabel.textContent = "Connected! Ready to play.";
    actionButton.textContent = "Start game";
    actionButton.hidden = false;
  }
}

function setPadPaired(active, reason = "") {
  paired = active;
  document.getElementById("pair-form").hidden = active;
  document.getElementById("pad-hud").hidden = !active;
  document.getElementById("controls").hidden = !active;
  if (!active) {
    held.clear();
    document.getElementById("pair-msg").textContent = reason;
  }
  showConnection(active);
}

function disconnect(reason = "") {
  clearTimeout(pairTimer);
  lastSeen = 0;
  remoteDirection = 0;
  if (isController) {
    targetCode = "";
    setPadPaired(false, reason);
  } else {
    showConnection(false);
  }
}

try {
  channel = new BroadcastChannel("sleighsync-v1");
} catch {
  // The browser may block messaging on local files. Solo input still works.
}
showConnection(false);

if (isController && !channel) {
  document.getElementById("pair-msg").textContent =
    "Cross-tab messaging is blocked on local files in this browser. Open over HTTP or HTTPS.";
}

if (channel) {
  channel.onmessage = ({ data }) => {
    if (!data || data.role === role) return;
    const expectedCode = isController ? targetCode : roomCode;
    if (!expectedCode || data.code !== expectedCode) return;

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
        syncPadHud(data);
      }
      return;
    }

    if (!lastSeen || data.type === "pair" || data.pingAt) {
      showConnection(true);
      sendState(data.type === "pair" ? "ack" : "state", data.pingAt || 0);
    }
    lastSeen = Date.now();
    if (data.type === "command" && data.action === "start") startGame();
    else if (data.type === "command" && data.action === "shield" && triggerShield) triggerShield();
    else if (typeof data.direction === "number") remoteDirection = data.direction;
  };

  setInterval(() => {
    if (lastSeen && Date.now() - lastSeen > 3000) {
      disconnect("Connection timed out. Re-enter code to reconnect.");
    }
    sendState();
  }, 750);

  window.addEventListener("pagehide", () => {
    const code = isController ? targetCode : roomCode;
    if (code) channel.postMessage({ role, type: "closed", code });
  });
}

if (isController) {
  const pairForm = document.getElementById("pair-form");
  const codeInput = document.getElementById("code-input");
  const pairMsg = document.getElementById("pair-msg");
  pairForm.addEventListener("submit", event => {
    event.preventDefault();
    const entered = codeInput.value.trim();
    if (!/^\d{4}$/.test(entered)) {
      pairMsg.textContent = "Please enter the 4-digit code shown on the game screen.";
      return;
    }
    if (!channel) {
      pairMsg.textContent = "BroadcastChannel is unavailable here. Use HTTP or HTTPS.";
      return;
    }
    clearTimeout(pairTimer);
    targetCode = entered;
    paired = false;
    pairMsg.textContent = "Connecting to room " + entered + "...";
    channel.postMessage({ role, type: "pair", code: entered, pingAt: Date.now() });
    pairTimer = setTimeout(() => {
      if (paired) return;
      targetCode = "";
      pairMsg.textContent = "No game found for code " + entered + ". Check the Game tab.";
    }, 1200);
  });
  document.getElementById("pad-action").addEventListener("click", () => {
    unlockAudio();
    if (channel && paired) channel.postMessage({ role, type: "command", code: targetCode, action: "start", pingAt: Date.now() });
  });
  document.getElementById("pad-shield").addEventListener("click", () => {
    unlockAudio();
    if (channel && paired) channel.postMessage({ role, type: "command", code: targetCode, action: "shield", pingAt: Date.now() });
  });
}
// Each character is one 3 × 3 pixel block. Dots leave the sky visible.
const giftArt = [
  "...yy..yy...",
  "..y..yy..y..",
  "...yyyyyy...",
  "rrrrryyrrrrr",
  "rwwwryyrrrrr",
  "dddddooddddd",
  ".rrrryyrrrd.",
  ".rwrryyrrrd.",
  ".rwrryyrrrd.",
  ".rrrryyrrrd.",
  ".ddddoodddd."
];
const coalArt = [
  "....ssss....",
  "..ssggggss..",
  ".sggwwggggs.",
  ".sggggggbbs.",
  "sgbbbbbbbbbs",
  "sboobbbboobs",
  "sbyyobboyybs",
  "sbbbbbbbbbbs",
  ".sbbbggbbbs.",
  "..sbbbbbbs..",
  "...ssssss..."
];
const blockColors = {
  y: "#ffea71", o: "#ff852b", w: "#fffde2",
  r: "#ff405c", d: "#ae194c", // wrapping and shadow
  s: "#9cb2e2", g: "#445076", b: "#101021" // coal rim, highlight and core
};

function drawItem(ctx, item) {
  const art = item.coal ? coalArt : giftArt;
  const left = Math.round(item.x) - 18;
  const top = Math.round(item.y) - 16;
  const goldMap = { r: "y", d: "o", y: "m" };
  for (let row = 0; row < art.length; row++) {
    for (let col = 0; col < art[row].length; col++) {
      let block = art[row][col];
      if (block === ".") continue;
      if (item.gold && goldMap[block]) block = goldMap[block];
      ctx.fillStyle = blockColors[block];
      ctx.fillRect(left + col * 3, top + row * 3, 3, 3);
    }
  }
}

let isPlaying = false;

function startGame() {
  if (isPlaying) return;
  unlockAudio();
  isPlaying = true;
  gamePhase = "playing";
  currentScore = 0;
  multiplier = 1;
  shieldCharge = 0;
  coalCount = 0;
  document.getElementById("landing").hidden = true;
  document.getElementById("game").hidden = false;
  document.getElementById("controls").hidden = false;
  const over = document.getElementById("over");
  over.hidden = true;

  const board = document.getElementById("board");
  const ctx = board.getContext("2d");
  const scoreLabel = document.getElementById("score");
  const bestLabel = document.getElementById("best-score");
  const comboBadge = document.getElementById("combo-badge");
  scoreLabel.textContent = currentScore;
  bestLabel.textContent = bestScore;
  comboBadge.hidden = true;

  const sleighY = board.height - 50;
  let sleighX = board.width / 2;
  let sleighTilt = 0;
  let streak = 0;
  let shieldTimer = 0;
  const items = [{ x: sleighX, y: 18, coal: false, gold: false }];
  const particles = [];
  const popups = [];
  const flurries = Array.from({ length: 18 }, (_, i) => ({
    x: (i * 73) % board.width,
    y: (i * 131) % board.height,
    speed: 28 + (i % 5) * 9
  }));
  let untilDrop = 0.85;
  let trailTimer = 0;
  let lastTime = performance.now();

  function spawnBurst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 50 + Math.random() * 110;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        life: 0.45,
        color,
        size: 4
      });
    }
  }

  function addPopup(x, y, text, color) {
    popups.push({ x, y, text, life: 0.75, color });
  }

  function updateHud() {
    scoreLabel.textContent = currentScore;
    saveBestScore(currentScore);
    bestLabel.textContent = bestScore;
    comboBadge.hidden = multiplier <= 1;
    comboBadge.textContent = "x" + multiplier;
    sendState();
  }

  triggerShield = () => {
    if (!isPlaying || shieldCharge < 3) return;
    shieldCharge = 0;
    shieldTimer = 2.0;
    playSound("power");
    let blasted = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      if (!items[i].coal) continue;
      const bonus = 15 * multiplier;
      currentScore += bonus;
      blasted++;
      spawnBurst(items[i].x, items[i].y, "#76ffdb", 8);
      addPopup(items[i].x, items[i].y, "+" + bonus, "#76ffdb");
      items.splice(i, 1);
    }
    coalCount = 0;
    addPopup(sleighX, sleighY - 38, blasted ? "COAL BLAST!" : "SHIELD ON!", "#ffda7b");
    updateHud();
  };

  sendState();

  function frame(now) {
    // Convert milliseconds to seconds. Limit large jumps after switching tabs.
    const dt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
    lastTime = now;
    const dir = getDirection();
    sleighX += dir * 340 * dt;
    sleighX = Math.max(48, Math.min(board.width - 48, sleighX));
    sleighTilt += (dir * 0.09 - sleighTilt) * Math.min(1, dt * 12);
    if (shieldTimer > 0) shieldTimer = Math.max(0, shieldTimer - dt);

    trailTimer -= dt;
    if (dir !== 0 && trailTimer <= 0) {
      trailTimer = 0.05;
      particles.push({ x: sleighX - dir * 32, y: sleighY + 18, vx: -dir * 30, vy: 20, life: 0.3, color: "#dcfaff", size: 3 });
    }

    const fallSpeed = 205 + Math.min(currentScore * 0.16, 130);
    const dropGap = Math.max(0.48, 0.85 - currentScore * 0.0005);
    untilDrop -= dt;
    if (untilDrop <= 0) {
      const x = 24 + Math.random() * (board.width - 48);
      const roll = Math.random();
      const gold = roll < 0.1;
      const coal = !gold && roll < 0.48;
      items.push({ x, y: -18, coal, gold });
      untilDrop += dropGap;
    }

    ctx.clearRect(0, 0, board.width, board.height);

    // Lightweight background flurries inside the board.
    ctx.fillStyle = "#dcfaff55";
    for (const flake of flurries) {
      flake.y += (flake.speed + fallSpeed * 0.12) * dt;
      flake.x += Math.sin(now / 700 + flake.y * 0.03) * 14 * dt;
      if (flake.y > board.height) { flake.y = -4; flake.x = Math.random() * board.width; }
      ctx.fillRect(Math.round(flake.x), Math.round(flake.y), 2, 2);
    }

    let activeCoal = 0;
    // Walk backwards so removing an item never skips the next one.
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      item.y += fallSpeed * dt;
      if (item.y > board.height + 18) {
        if (!item.coal && streak > 0) {
          streak = 0;
          multiplier = 1;
          updateHud();
        }
        items.splice(i, 1);
        continue;
      }

      // Overlap on both axes. Inset the hitboxes to forgive transparent edges.
      const hit = Math.abs(item.x - sleighX) < 42 + 15 &&
                  Math.abs(item.y - sleighY) < 20 + 14;
      if (hit && !item.coal) {
        streak += 1;
        multiplier = Math.min(4, 1 + Math.floor((streak - 1) / 3));
        const pts = (item.gold ? 50 : 10) * multiplier;
        currentScore += pts;
        shieldCharge = Math.min(3, shieldCharge + (item.gold ? 2 : 1));
        playSound(item.gold ? "gold" : "catch", streak);
        spawnBurst(item.x, item.y, item.gold ? "#ffea71" : "#ff405c", item.gold ? 10 : 6);
        addPopup(item.x, item.y - 12, "+" + pts + (multiplier > 1 ? " x" + multiplier : ""), item.gold ? "#ffea71" : "#76ffdb");
        updateHud();
        items.splice(i, 1);
        continue;
      }
      if (hit && item.coal && shieldTimer > 0) {
        const bonus = 15 * multiplier;
        currentScore += bonus;
        playSound("catch", streak + 1);
        spawnBurst(item.x, item.y, "#76ffdb", 7);
        addPopup(item.x, item.y - 10, "+" + bonus, "#76ffdb");
        updateHud();
        items.splice(i, 1);
        continue;
      }
      if (item.coal) activeCoal++;
      drawItem(ctx, item);
      if (hit && item.coal) {
        isPlaying = false;
        triggerShield = null;
        gamePhase = "over";
        saveBestScore(currentScore);
        bestLabel.textContent = bestScore;
        document.getElementById("over-best").textContent = "Best score: " + bestScore;
        over.hidden = false;
        playSound("hit");
        spawnBurst(sleighX, sleighY, "#ff852b", 12);
        sendState();
      }
    }

    if (activeCoal !== coalCount) {
      coalCount = activeCoal;
      sendState();
    }

    ctx.save();
    ctx.translate(Math.round(sleighX), sleighY);
    ctx.rotate(sleighTilt);
    if (shieldTimer > 0) {
      ctx.strokeStyle = "#76ffdb";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 2, 54, 30, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawSleigh(ctx, 0, 0, 1);
    ctx.restore();

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }

    ctx.font = "bold 15px ui-monospace, monospace";
    ctx.textAlign = "center";
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.life -= dt;
      if (pop.life <= 0) { popups.splice(i, 1); continue; }
      pop.y -= 38 * dt;
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
    }

    if (isPlaying) requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

// One letter per pixel. Santa sits between the parcels and the curved prow.
const santa = [
  ".............rrrrr",
  "...........rrrrrrrr",
  "..........rrdrrrrrrr",
  ".........ww.wwwwwwwww",
  ".........ww.wppppbpw",
  "....yy.yy...wwppppppw",
  ".....yyy....wwwwwwwww",
  "...mmmymmm.rrwwwwwww",
  ".yy.mmymmm.rrrrwwwwrrbb....yy",
  "myymmmymmm.rrrrrrrbbbbb...yrry",
  "yyyyyyyyyyyyyyyyyyyy....yrrr",
  ".rrrrrrrrrrrrrrrrrrryyyyrrrd",
  "..drrrrrrrrrrrrrrrrrrrrrrrd",
  "...dddddddddddddddddddddd",
  "......yy............yy......yy",
  "......yy............yy.....yy",
  "..yyyyyyyyyyyyyyyyyyyyyyyyyy"
];
function drawSleigh(ctx, x, y, scale) {
  const size = 3 * scale;
  santa.forEach((line, row) => {
    for (let col = 0; col < line.length; col++) {
      const color = blockColors[line[col]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x + (col - 15) * size, y + (row - 8) * size, size, size);
    }
  });
}

// Redraw the landscape only when the viewport changes.
function drawWinter() {
  const sky = document.getElementById("scenery");
  const ctx = sky.getContext("2d");
  const w = sky.width = Math.ceil(innerWidth / 3);
  const h = sky.height = Math.ceil(innerHeight / 3);
  const night = ctx.createLinearGradient(0, 0, 0, h);
  night.addColorStop(0, "#090f2b");
  night.addColorStop(0.66, "#172958");
  night.addColorStop(1, "#417b99");
  ctx.fillStyle = night;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h / 310; i++) {
    const x = Math.floor(Math.random() * w);
    const y = Math.floor(Math.random() * h);
    ctx.fillStyle = i % 5 ? "#7496c5" : "#fff8ca";
    ctx.fillRect(x, y, 1, 1);
    if (i % 20 === 0) {
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillRect(x, y - 1, 1, 3);
    }
  }

  // Each layer has taller trees near the edges to frame the game.
  for (let layer = 0; layer < 3; layer++) {
    const step = 9 + layer * 8;
    for (let x = 0; x < w + step; x += step) {
      const edge = Math.pow(2 * x / w - 1, 4);
      const base = h - Math.floor(h * (0.13 - layer * 0.045 + edge * 0.09));
      const height = Math.floor(h * (0.04 + edge * 0.22 + Math.random() * 0.1));
      ctx.fillStyle = ["#274b78", "#152f56", "#091939"][layer];
      ctx.fillRect(x - step, base, step * 2, h);
      for (let j = 0; j < height; j++) {
        const width = Math.floor(j / 5 + (j % 9) / 2);
        ctx.fillRect(x - width, base - height + j, width * 2 + 1, 1);
      }
    }
  }
  for (let x = 0; x < w; x++) {
    const drift = Math.round(h * (0.045 + 0.014 * Math.cos(x / 21)));
    ctx.fillStyle = "#dcfaff";
    ctx.fillRect(x, h - drift, 1, drift);
    ctx.fillStyle = "#91bae9";
    ctx.fillRect(x, h - drift + 3, 1, drift);
  }
}

function openControllerWindow(event) {
  // Desktop browsers can dock a popup window on the right; mobile keeps a normal tab.
  if (!window.matchMedia("(min-width: 760px) and (pointer: fine)").matches) return;
  const availLeft = screen.availLeft || 0;
  const availTop = screen.availTop || 0;
  const padWidth = Math.min(390, Math.max(320, Math.floor(screen.availWidth * 0.28)));
  const padHeight = Math.min(720, Math.max(520, screen.availHeight - 60));
  const padLeft = availLeft + Math.max(0, screen.availWidth - padWidth - 16);
  const padTop = availTop + Math.max(0, Math.round((screen.availHeight - padHeight) / 2));
  const features = `popup=yes,width=${padWidth},height=${padHeight},left=${padLeft},top=${padTop}`;
  const padWindow = window.open(event.currentTarget.href, "sleighsync-controller", features);
  if (padWindow) {
    event.preventDefault();
    padWindow.focus();
  }
}

blockColors.p = "#ffb187";
blockColors.m = "#36e3b4";
drawWinter();
window.addEventListener("resize", drawWinter);
if (!isController) {
  drawSleigh(document.getElementById("hero").getContext("2d"), 160, 52, 2);
  document.getElementById("start").onclick = startGame;
  document.getElementById("restart").onclick = startGame;
  document.getElementById("open-controller").addEventListener("click", openControllerWindow);
}
