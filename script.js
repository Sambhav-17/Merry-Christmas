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

if (isController) {
  document.getElementById("landing").hidden = true;
  document.getElementById("controller").hidden = false;
} else {
  document.getElementById("room-code").textContent = roomCode;
  document.getElementById("game-code").textContent = roomCode;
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

function sendState(type = isController ? "input" : "state") {
  if (!channel) return;
  if (isController) {
    if (!paired || !targetCode) return;
    channel.postMessage({ role, type, code: targetCode, direction: localDirection() });
    return;
  }
  channel.postMessage({ role, type, code: roomCode, phase: gamePhase, score: currentScore });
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

function syncPadHud(phase, score) {
  document.getElementById("pad-score").textContent = score;
  const stateLabel = document.getElementById("pad-state");
  const actionButton = document.getElementById("pad-action");
  if (phase === "playing") {
    stateLabel.textContent = "Game in progress — steer now!";
    actionButton.hidden = true;
  } else if (phase === "over") {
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
        syncPadHud(data.phase, data.score);
      }
      return;
    }

    if (!lastSeen || data.type === "pair") {
      showConnection(true);
      sendState("ack");
    }
    lastSeen = Date.now();
    if (data.type === "command" && data.action === "start") startGame();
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
    channel.postMessage({ role, type: "pair", code: entered });
    pairTimer = setTimeout(() => {
      if (paired) return;
      targetCode = "";
      pairMsg.textContent = "No game found for code " + entered + ". Check the Game tab.";
    }, 1200);
  });
  document.getElementById("pad-action").addEventListener("click", () => {
    if (channel && paired) channel.postMessage({ role, type: "command", code: targetCode, action: "start" });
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
  for (let row = 0; row < art.length; row++) {
    for (let col = 0; col < art[row].length; col++) {
      const block = art[row][col];
      if (block === ".") continue;
      ctx.fillStyle = blockColors[block];
      ctx.fillRect(left + col * 3, top + row * 3, 3, 3);
    }
  }
}

let isPlaying = false;

function startGame() {
  if (isPlaying) return;
  isPlaying = true;
  gamePhase = "playing";
  currentScore = 0;
  document.getElementById("landing").hidden = true;
  document.getElementById("game").hidden = false;
  document.getElementById("controls").hidden = false;
  const over = document.getElementById("over");
  over.hidden = true;

  const board = document.getElementById("board");
  const ctx = board.getContext("2d");
  const scoreLabel = document.getElementById("score");
  scoreLabel.textContent = currentScore;
  sendState();

  const sleighY = board.height - 50;
  let sleighX = board.width / 2;
  const items = [{ x: sleighX, y: 18, coal: false }];
  let untilDrop = 0.85;
  let lastTime = performance.now();

  function frame(now) {
    // Convert milliseconds to seconds. Limit large jumps after switching tabs.
    const dt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
    lastTime = now;
    sleighX += getDirection() * 340 * dt;
    sleighX = Math.max(48, Math.min(board.width - 48, sleighX));

    untilDrop -= dt;
    if (untilDrop <= 0) {
      const x = 24 + Math.random() * (board.width - 48);
      items.push({ x, y: -18, coal: Math.random() < 0.4 });
      untilDrop += 0.85;
    }

    ctx.clearRect(0, 0, board.width, board.height);
    // Walk backwards so removing an item never skips the next one.
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      item.y += 205 * dt;
      if (item.y > board.height + 18) {
        items.splice(i, 1);
        continue;
      }

      // Overlap on both axes. Inset the hitboxes to forgive transparent edges.
      const hit = Math.abs(item.x - sleighX) < 42 + 15 &&
                  Math.abs(item.y - sleighY) < 20 + 14;
      if (hit && !item.coal) {
        currentScore += 10;
        scoreLabel.textContent = currentScore;
        sendState();
        items.splice(i, 1);
        continue;
      }
      drawItem(ctx, item);
      if (hit && item.coal) {
        isPlaying = false;
        gamePhase = "over";
        over.hidden = false;
        sendState();
      }
    }
    drawSleigh(ctx, Math.round(sleighX), sleighY, 1);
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
