// Both pages read the same controls. Only the game runs the simulation.
const isController = new URLSearchParams(location.search).get("mode") === "controller";
const role = isController ? "controller" : "game";
const connection = document.getElementById("status");
const held = new Map();
let remoteDirection = 0;
let lastSeen = 0;
let channel = null;

if (isController) {
  document.getElementById("landing").hidden = true;
  document.getElementById("controller").hidden = false;
  document.getElementById("controls").hidden = false;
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

function sendState() {
  if (channel) channel.postMessage({ role, direction: localDirection() });
}

function setInput(source, direction) {
  if (direction) held.set(source, direction);
  else held.delete(source);
  if (isController) sendState();
}

function handleKey(event) {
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
  else connection.textContent = "Waiting for game";
}

function disconnect() {
  lastSeen = 0;
  remoteDirection = 0;
  showConnection(false);
}

try {
  channel = new BroadcastChannel("sleighsync-v1");
} catch {
  // The browser may block messaging on local files. Solo input still works.
}
showConnection(false);

if (channel) {
  channel.onmessage = ({ data }) => {
    if (data.role === role) return;
    if (data.closed) return disconnect();
    if (!lastSeen) {
      showConnection(true);
      sendState();
    }
    lastSeen = Date.now();
    if (!isController) remoteDirection = data.direction;
  };

  // Repeat the current state so late arrivals connect and crashed tabs time out.
  sendState();
  setInterval(() => {
    if (lastSeen && Date.now() - lastSeen > 3000) disconnect();
    sendState();
  }, 750);
  window.addEventListener("pagehide", () => channel.postMessage({ role, closed: true }));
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
  document.getElementById("landing").hidden = true;
  document.getElementById("game").hidden = false;
  document.getElementById("controls").hidden = false;
  const over = document.getElementById("over");
  over.hidden = true;

  const board = document.getElementById("board");
  const ctx = board.getContext("2d");
  const scoreLabel = document.getElementById("score");
  let score = 0;
  scoreLabel.textContent = score;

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
        score += 10;
        scoreLabel.textContent = score;
        items.splice(i, 1);
        continue;
      }
      drawItem(ctx, item);
      if (hit && item.coal) {
        isPlaying = false;
        over.hidden = false;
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

blockColors.p = "#ffb187";
blockColors.m = "#36e3b4";
drawWinter();
window.addEventListener("resize", drawWinter);
if (!isController) {
  drawSleigh(document.getElementById("hero").getContext("2d"), 160, 52, 2);
  document.getElementById("start").onclick = startGame;
  document.getElementById("restart").onclick = startGame;
}
