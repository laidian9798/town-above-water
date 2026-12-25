// THE TOWN ABOVE THE WATER — an open-world rescue run across a flooded
// town. You are the runner in the yellow raincoat: cross red roofs and
// plank walkways, fish supply crates out of the rising water, and carry
// five of them up to the rescue station under the church spire before
// the flood takes the low routes — and then you.
//
// Controls: WASD / arrows move · SPACE jump · E pick up / deliver ·
// M big map · mouse wheel zoom · click to drop a route marker · R restart.

import {
  WORLD, RUN_SECONDS, CRATES_TO_WIN, DEEP_DEPTH, AIR_SECONDS,
  WALKWAYS, WALKWAY_ELEV, STEPS, HOUSES, LANDMARKS, CHURCH, MARKET,
  CLOCKTOWER, SCHOOL, BAKERY, LIBRARY, STATION, SPAWN, CRATE_SPOTS,
  FOLK, STREETS_X, STREETS_Y, HARBOUR_Y, buildProps, elevationAt,
  waterAt, depthAt, canStep, reachablePoints, rng,
} from './world.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SELFTEST = params.has('selftest');
const PROPS = buildProps();

const INK = '#12222B', FLOOD = '#1B2A33', ROOF = '#8C3B2E';
const LAMP = '#E8A33D', MIST = '#D8D2C4', ALERT = '#C1121F';

let W = 1280, H = 720, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- state
function freshState() {
  return {
    mode: 'title',            // title | play | win | lose
    loseReason: '',
    elapsed: 0,
    delivered: 0,
    carrying: false,
    crates: CRATE_SPOTS.map((c, i) => ({ ...c, id: i, taken: false, bob: i * 1.37 })),
    player: {
      x: SPAWN.x, y: SPAWN.y, vx: 0, vy: 0, z: 0, vz: 0,
      face: 1, moving: false, air: AIR_SECONDS, splash: 0,
    },
    cam: { x: SPAWN.x, y: SPAWN.y, zoom: 0.95 },
    marker: null,
    bigMap: false,
    toast: '', toastT: 0,
    particles: [],
    deliveredAt: 0,
  };
}
let S = freshState();
let animT = 0;
const keys = new Set();
const mouse = { x: W / 2, y: H / 2, down: false };

function toast(msg) { S.toast = msg; S.toastT = 3.2; statusEl.textContent = msg; }

// ---------------------------------------------------------------- audio
// Tiny WebAudio synth: rain hiss, pickup thunk, delivery chime, alarm.
let AC = null, muted = false;
function audio() {
  if (AC || muted) return AC;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const len = AC.sampleRate * 2;
    const buf = AC.createBuffer(1, len, AC.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 900;
    const gain = AC.createGain(); gain.gain.value = 0.05;
    src.connect(filt).connect(gain).connect(AC.destination); src.start();
  } catch { AC = null; }
  return AC;
}
function blip(freq, dur = 0.14, type = 'sine', vol = 0.16, slide = 0) {
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), ac.currentTime + dur);
  g.gain.setValueAtTime(vol, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + dur);
}
const sfx = {
  pick: () => { blip(190, 0.12, 'triangle', 0.2, -60); blip(380, 0.1, 'sine', 0.1); },
  deliver: () => { [523, 659, 784].forEach((f, i) => setTimeout(() => blip(f, 0.22, 'sine', 0.16), i * 90)); },
  jump: () => blip(300, 0.12, 'sine', 0.07, 220),
  splash: () => blip(140, 0.18, 'triangle', 0.1, -70),
  alarm: () => blip(880, 0.16, 'square', 0.05),
  win: () => { [392, 523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.34, 'triangle', 0.16), i * 130)); },
  lose: () => { [330, 262, 196].forEach((f, i) => setTimeout(() => blip(f, 0.4, 'triangle', 0.14), i * 180)); },
};

// ---------------------------------------------------------------- input
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
window.addEventListener('keydown', (e) => {
  if (MOVE_KEYS.includes(e.code) || e.code === 'Space') e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  audio();
  if (S.mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) startRun();
  else if ((S.mode === 'win' || S.mode === 'lose') && (e.code === 'KeyR' || e.code === 'Enter')) { S = freshState(); startRun(); }
  else if (S.mode === 'play') {
    if (e.code === 'Space') tryJump();
    if (e.code === 'KeyE') interact();
    if (e.code === 'KeyM') S.bigMap = !S.bigMap;
    if (e.code === 'KeyR') { S = freshState(); startRun(); }
  }
  if (e.code === 'KeyN') { muted = !muted; if (AC) AC.close().catch(() => {}); AC = null; }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', (e) => {
  audio();
  if (S.mode === 'title') { startRun(); return; }
  if (S.mode !== 'play') return;
  const w = screenToWorld(e.clientX, e.clientY);
  S.marker = { x: w.x, y: w.y };
  toast('Route marker set — follow the brass pin.');
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  S.cam.zoom = Math.min(1.35, Math.max(0.42, S.cam.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
}, { passive: false });

function screenToWorld(sx, sy) {
  return {
    x: S.cam.x + (sx - W / 2) / S.cam.zoom,
    y: S.cam.y + (sy - H / 2) / S.cam.zoom,
  };
}

function startRun() {
  S.mode = 'play';
  toast('Five crates to the church spire. The water is already rising.');
}

function tryJump() {
  const p = S.player;
  if (p.z <= 0.01) { p.vz = 4.6; sfx.jump(); }
}

// E: pick up the nearest crate, or hand one over at the station.
function interact() {
  const p = S.player;
  if (S.carrying) {
    if (Math.hypot(p.x - STATION.x, p.y - STATION.y) < STATION.r + 26) {
      S.carrying = false;
      S.delivered++;
      burst(STATION.x, STATION.y - 30, LAMP, 26);
      sfx.deliver();
      if (S.delivered >= CRATES_TO_WIN) {
        S.mode = 'win'; S.deliveredAt = S.elapsed; sfx.win();
        toast('All five crates delivered. The town holds its breath — and lives.');
      } else {
        toast(`Crate ${S.delivered} of ${CRATES_TO_WIN} delivered. Back into the rain!`);
      }
      return true;
    }
    toast('Carry it up to the rescue station under the spire.');
    return false;
  }
  let best = null, bestD = 54;
  for (const c of S.crates) {
    if (c.taken) continue;
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < bestD) { best = c; bestD = d; }
  }
  if (best) {
    best.taken = true; S.carrying = true; sfx.pick();
    burst(best.x, best.y - 14, '#7FB3C8', 12);
    toast(`Supply crate aboard (${best.where}). To the spire!`);
    return true;
  }
  toast('No crate within reach — look for the glowing rings.');
  return false;
}

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + animT;
    S.particles.push({
      x, y, vx: Math.cos(a) * (40 + (i % 5) * 22), vy: Math.sin(a) * 40 - 60,
      life: 0.9, color, r: 2 + (i % 3),
    });
  }
}

// ---------------------------------------------------------------- update
let alarmT = 0;
function update(dt) {
  animT += dt;
  if (S.toastT > 0) S.toastT -= dt;
  for (const pt of S.particles) {
    pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 260 * dt;
  }
  S.particles = S.particles.filter((pt) => pt.life > 0);
  if (S.mode !== 'play') return;

  S.elapsed += dt;
  const p = S.player;
  const water = waterAt(S.elapsed);
  const groundHere = elevationAt(p.x, p.y);
  const depth = water - groundHere;

  // Movement, slowed by wading, slower still when swimming.
  let dx = 0, dy = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
  const len = Math.hypot(dx, dy) || 1;
  let speed = 248;
  if (depth > DEEP_DEPTH && p.z <= 0.01) speed *= 0.42;
  else if (depth > 0.05 && p.z <= 0.01) speed *= 0.68;
  if (S.carrying) speed *= 0.93;
  p.moving = dx !== 0 || dy !== 0;
  if (dx) p.face = Math.sign(dx);

  // Axis-separated movement with the step-up rule: walls block, a jump
  // (z) buys the extra height to scramble from walkway to roof.
  const jumpZ = Math.min(p.z, 1.15);
  for (const [mx, my] of [[dx / len * speed * dt, 0], [0, dy / len * speed * dt]]) {
    if (!mx && !my) continue;
    const nx = Math.min(WORLD.w - 24, Math.max(24, p.x + mx));
    const ny = Math.min(WORLD.h - 24, Math.max(24, p.y + my));
    if (canStep(groundHere, elevationAt(nx, ny), jumpZ)) { p.x = nx; p.y = ny; }
  }

  // Jump arc (z is height above the surface you stand on).
  if (p.vz !== 0 || p.z > 0) {
    p.z += p.vz * dt; p.vz -= 11.5 * dt;
    if (p.z <= 0) {
      p.z = 0; p.vz = 0;
      if (depthAt(p.x, p.y, S.elapsed) > 0.05) { sfx.splash(); p.splash = 0.5; }
    }
  }
  if (p.splash > 0) p.splash -= dt;

  // Air: deep water drains it, dry ground refills it.
  if (depth > DEEP_DEPTH && p.z <= 0.01) {
    p.air -= dt;
    alarmT -= dt;
    if (alarmT <= 0) { sfx.alarm(); alarmT = 0.8; }
    if (p.air <= 0) return lose('The flood took the runner. The spire bell tolls once.');
  } else {
    p.air = Math.min(AIR_SECONDS, p.air + dt * 2.5);
  }

  if (S.elapsed >= RUN_SECONDS) {
    return lose(S.delivered > 0
      ? `Time. ${S.delivered} of ${CRATES_TO_WIN} crates made it — the rest belong to the river now.`
      : 'Time. The water covers the walkways and the town goes quiet.');
  }

  // Camera follows, clamped so the town edge stays near the frame edge.
  const viewW = W / S.cam.zoom, viewH = H / S.cam.zoom;
  const tx = viewW >= WORLD.w ? WORLD.w / 2 : Math.min(WORLD.w - viewW / 2, Math.max(viewW / 2, p.x));
  const ty = viewH >= WORLD.h ? WORLD.h / 2 : Math.min(WORLD.h - viewH / 2, Math.max(viewH / 2, p.y));
  S.cam.x += (tx - S.cam.x) * Math.min(1, dt * 5);
  S.cam.y += (ty - S.cam.y) * Math.min(1, dt * 5);
}

function lose(reason) {
  S.mode = 'lose'; S.loseReason = reason; sfx.lose();
  statusEl.textContent = reason;
}

// ---------------------------------------------------------------- render
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function label(text, x, y, size = 15, color = MIST, align = 'center') {
  ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,20,26,0.75)';
  ctx.fillText(text, x + 1.5, y + 1.5);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawWater() {
  const water = waterAt(S.elapsed);
  const g = ctx.createLinearGradient(0, 0, 0, WORLD.h);
  g.addColorStop(0, '#22384A'); g.addColorStop(0.55, FLOOD); g.addColorStop(1, '#14242F');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);

  // Drowned streets show through as pale ribbons under the surface.
  ctx.fillStyle = 'rgba(216,210,196,0.10)';
  for (const sx of STREETS_X) ctx.fillRect(sx - 46, 0, 92, HARBOUR_Y);
  for (const sy of STREETS_Y) ctx.fillRect(0, sy - 46, WORLD.w, 92);
  ctx.strokeStyle = 'rgba(232,163,61,0.16)';
  ctx.lineWidth = 3; ctx.setLineDash([26, 22]);
  for (const sx of STREETS_X) { ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, HARBOUR_Y); ctx.stroke(); }
  for (const sy of STREETS_Y) { ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(WORLD.w, sy); ctx.stroke(); }
  ctx.setLineDash([]);

  // Pavement islands between streets, tinted by how deep they sit.
  const rand = rng(4242);
  for (let bx = 40; bx < WORLD.w - 160; bx += 200) {
    for (let by = 40; by < HARBOUR_Y - 140; by += 180) {
      const d = Math.max(0, water - 0.12);
      ctx.fillStyle = `rgba(120,128,116,${Math.max(0.07, 0.24 - d * 0.09)})`;
      rr(bx + rand() * 14, by + rand() * 12, 168, 148, 14); ctx.fill();
    }
  }

  // Harbour: darker open water, a stone quay line, moored boats.
  ctx.fillStyle = '#101E28';
  ctx.fillRect(0, HARBOUR_Y, WORLD.w, WORLD.h - HARBOUR_Y);
  ctx.fillStyle = '#5A6157';
  ctx.fillRect(0, HARBOUR_Y - 8, WORLD.w, 10);
  label('· THE HARBOUR ·', WORLD.w / 2, HARBOUR_Y + 34, 17, 'rgba(216,210,196,0.55)');
  drawBoat(520, 1500, 0.3); drawBoat(1200, 1492, -0.12); drawBoat(1860, 1510, 0.18);

  // Animated wavelets and rain rings, seeded so frames stay coherent.
  const wr = rng(99);
  ctx.strokeStyle = 'rgba(190,214,224,0.20)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 130; i++) {
    const x = wr() * WORLD.w, y = wr() * WORLD.h;
    const ph = (animT * 0.7 + wr() * 6.28) % 6.28;
    const r = 7 + Math.sin(ph) * 4;
    ctx.beginPath(); ctx.arc(x, y, r, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(216,210,196,0.28)';
  for (let i = 0; i < 70; i++) {
    const x = wr() * WORLD.w, y = wr() * HARBOUR_Y;
    const ph = (animT * 1.6 + wr()) % 1;
    ctx.globalAlpha = 0.5 * (1 - ph);
    ctx.beginPath(); ctx.ellipse(x, y, 3 + ph * 13, 1.5 + ph * 5, 0, 0, 6.29); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawBoat(x, y, tilt) {
  const bob = Math.sin(animT * 1.4 + x) * 3;
  ctx.save(); ctx.translate(x, y + bob); ctx.rotate(tilt + Math.sin(animT + x) * 0.02);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(4, 16, 74, 16, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#6B4A2F';
  ctx.beginPath();
  ctx.moveTo(-78, 0); ctx.lineTo(-52, 22); ctx.lineTo(52, 22); ctx.lineTo(80, -4);
  ctx.lineTo(58, -12); ctx.lineTo(-58, -12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8A6238'; ctx.fillRect(-56, -14, 112, 8);
  ctx.strokeStyle = '#4A3421'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(0, -78); ctx.stroke();
  ctx.fillStyle = 'rgba(216,210,196,0.92)';
  ctx.beginPath(); ctx.moveTo(3, -76); ctx.lineTo(3, -16); ctx.lineTo(44, -16); ctx.closePath(); ctx.fill();
  ctx.fillStyle = ALERT;
  ctx.beginPath(); ctx.moveTo(0, -78); ctx.lineTo(20, -72); ctx.lineTo(0, -66); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawWalkways() {
  const water = waterAt(S.elapsed);
  for (const w of WALKWAYS) {
    const depth = water - WALKWAY_ELEV;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(w.x + 5, w.y + 12, w.w, w.h);
    ctx.fillStyle = '#7A5A38';
    ctx.fillRect(w.x, w.y, w.w, w.h);
    // Planks across the direction of travel.
    ctx.strokeStyle = 'rgba(58,40,22,0.55)'; ctx.lineWidth = 2;
    const horiz = w.w > w.h;
    for (let d = 8; d < (horiz ? w.w : w.h); d += 26) {
      ctx.beginPath();
      if (horiz) { ctx.moveTo(w.x + d, w.y + 2); ctx.lineTo(w.x + d, w.y + w.h - 2); }
      else { ctx.moveTo(w.x + 2, w.y + d); ctx.lineTo(w.x + w.w - 2, w.y + d); }
      ctx.stroke();
    }
    ctx.strokeStyle = '#5D4429'; ctx.lineWidth = 4;
    ctx.strokeRect(w.x + 2, w.y + 2, w.w - 4, w.h - 4);
    // Support posts dropping into the flood.
    ctx.fillStyle = '#4A3620';
    for (let d = 30; d < (horiz ? w.w : w.h); d += 130) {
      if (horiz) { ctx.fillRect(w.x + d, w.y + w.h, 7, 16); ctx.fillRect(w.x + d, w.y - 12, 7, 12); }
      else { ctx.fillRect(w.x + w.w, w.y + d, 16, 7); ctx.fillRect(w.x - 12, w.y + d, 12, 7); }
    }
    if (depth > 0) { // the flood creeping over the planks
      ctx.fillStyle = `rgba(27,52,72,${Math.min(0.72, 0.25 + depth * 0.5)})`;
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = 'rgba(190,214,224,0.5)'; ctx.lineWidth = 2;
      ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
    }
  }
  for (const s of STEPS) {
    ctx.fillStyle = '#8B8B7E'; ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.strokeStyle = 'rgba(40,44,40,0.6)'; ctx.lineWidth = 2;
    for (let d = 10; d < s.h; d += 13) {
      ctx.beginPath(); ctx.moveTo(s.x + 3, s.y + d); ctx.lineTo(s.x + s.w - 3, s.y + d); ctx.stroke();
    }
    ctx.strokeRect(s.x + 1, s.y + 1, s.w - 2, s.h - 2);
  }
}

// One house: south wall with lit windows, then the red roof over it.
function drawHouse(h) {
  const wallH = 20;
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  rr(h.x + 7, h.y + 12, h.w, h.h + wallH, 5); ctx.fill();
  ctx.fillStyle = h.wall;
  ctx.fillRect(h.x, h.y + h.h - 4, h.w, wallH + 4);
  const rand = rng(h.seed);
  for (let i = 0; i < h.windows; i++) {
    const wx = h.x + 14 + i * ((h.w - 28) / Math.max(1, h.windows - 1 || 1));
    const lit = rand() < 0.8;
    ctx.fillStyle = lit ? LAMP : '#31424E';
    ctx.fillRect(wx - 6, h.y + h.h + 3, 12, 13);
    if (lit) { ctx.fillStyle = 'rgba(232,163,61,0.20)'; ctx.fillRect(wx - 10, h.y + h.h, 20, 20); }
  }
  // Roof: two slopes meeting at a ridge, tile rows on the south slope.
  const rx = h.x - 5, ry = h.y - 5, rw = h.w + 10, rh = h.h + 8;
  ctx.fillStyle = h.roof;
  rr(rx, ry, rw, rh, 4); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.20)';
  if (h.ridge === 'x') ctx.fillRect(rx, ry, rw, rh / 2);
  else ctx.fillRect(rx, ry, rw / 2, rh);
  ctx.strokeStyle = 'rgba(60,24,16,0.45)'; ctx.lineWidth = 1.6;
  for (let d = 12; d < (h.ridge === 'x' ? rh : rw); d += 13) {
    ctx.beginPath();
    if (h.ridge === 'x') { ctx.moveTo(rx + 3, ry + d); ctx.lineTo(rx + rw - 3, ry + d); }
    else { ctx.moveTo(rx + d, ry + 3); ctx.lineTo(rx + d, ry + rh - 3); }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(216,210,196,0.35)'; ctx.lineWidth = 3;
  ctx.beginPath();
  if (h.ridge === 'x') { ctx.moveTo(rx + 4, ry + rh / 2); ctx.lineTo(rx + rw - 4, ry + rh / 2); }
  else { ctx.moveTo(rx + rw / 2, ry + 4); ctx.lineTo(rx + rw / 2, ry + rh - 4); }
  ctx.stroke();
  // Dormer window glowing through the rain.
  ctx.fillStyle = '#5D2E22';
  ctx.fillRect(h.x + h.w / 2 - 11, h.y + h.h - 26, 22, 18);
  ctx.fillStyle = LAMP;
  ctx.fillRect(h.x + h.w / 2 - 6, h.y + h.h - 21, 12, 11);
  if (h.chimney) {
    const cx = h.x + 18 + (h.seed % Math.max(10, h.w - 44)), cy = h.y + 16;
    ctx.fillStyle = '#6E6A5E'; ctx.fillRect(cx, cy, 15, 15);
    ctx.fillStyle = '#4C4A42'; ctx.fillRect(cx + 2, cy + 2, 11, 11);
    ctx.fillStyle = 'rgba(216,210,196,0.30)';
    for (let i = 0; i < 3; i++) {
      const ph = (animT * 0.35 + i / 3 + (h.seed % 10) / 10) % 1;
      ctx.beginPath();
      ctx.arc(cx + 7 + ph * 22, cy - 6 - ph * 26, 4 + ph * 8, 0, 6.29); ctx.fill();
    }
  }
}

function drawLandmarkRoof(l, roofColor) {
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  rr(l.x + 8, l.y + 14, l.w, l.h + 22, 6); ctx.fill();
  ctx.fillStyle = '#CFC6B2';
  ctx.fillRect(l.x, l.y + l.h - 4, l.w, 26);
  ctx.fillStyle = roofColor;
  rr(l.x - 6, l.y - 6, l.w + 12, l.h + 10, 5); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(l.x - 6, l.y - 6, l.w + 12, l.h / 2);
  ctx.strokeStyle = 'rgba(60,24,16,0.4)'; ctx.lineWidth = 1.6;
  for (let d = 14; d < l.h; d += 14) {
    ctx.beginPath(); ctx.moveTo(l.x - 2, l.y + d); ctx.lineTo(l.x + l.w + 2, l.y + d); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(216,210,196,0.4)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(l.x, l.y + l.h / 2); ctx.lineTo(l.x + l.w, l.y + l.h / 2); ctx.stroke();
  label(l.name, l.x + l.w / 2, l.y + l.h + 34, 16);
}

function drawChurch() {
  const c = CHURCH;
  // Stone platform, then the nave roof, then the spire itself.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rr(c.x + 9, c.y + 16, c.w, c.h + 26, 8); ctx.fill();
  ctx.fillStyle = '#9A968A';
  rr(c.x, c.y, c.w, c.h, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(60,60,54,0.5)'; ctx.lineWidth = 2;
  for (let d = 26; d < c.w; d += 34) {
    ctx.beginPath(); ctx.moveTo(c.x + d, c.y + 4); ctx.lineTo(c.x + d, c.y + c.h - 4); ctx.stroke();
  }
  for (let d = 26; d < c.h; d += 34) {
    ctx.beginPath(); ctx.moveTo(c.x + 4, c.y + d); ctx.lineTo(c.x + c.w - 4, c.y + d); ctx.stroke();
  }
  // Nave roof on the west half.
  ctx.fillStyle = '#6E4A5E';
  rr(c.x + 22, c.y + 34, 128, c.h - 68, 5); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(c.x + 22, c.y + 34, 64, c.h - 68);
  ctx.strokeStyle = 'rgba(216,210,196,0.45)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(c.x + 86, c.y + 38); ctx.lineTo(c.x + 86, c.y + c.h - 38); ctx.stroke();
  // Stained-glass windows along the nave.
  const glass = ['#C1121F', LAMP, '#3E6B7E', '#5B7A4A'];
  glass.forEach((col, i) => {
    ctx.fillStyle = col;
    rr(c.x + 38 + i * 28, c.y + c.h - 52, 17, 30, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(c.x + 41 + i * 28, c.y + c.h - 48, 4, 22);
  });
  // The spire: a tall slate needle with a cross and a rescue beacon.
  const sx = c.x + 218, sy = c.y + 92;
  ctx.fillStyle = '#7E7A6E';
  rr(sx - 42, sy - 42, 84, 96, 6); ctx.fill();
  ctx.fillStyle = '#31424E';
  ctx.beginPath();
  ctx.moveTo(sx - 46, sy - 38); ctx.lineTo(sx, sy - 168); ctx.lineTo(sx + 46, sy - 38);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.moveTo(sx, sy - 168); ctx.lineTo(sx + 46, sy - 38); ctx.lineTo(sx, sy - 38);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = LAMP; ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 196); ctx.lineTo(sx, sy - 164);
  ctx.moveTo(sx - 12, sy - 186); ctx.lineTo(sx + 12, sy - 186);
  ctx.stroke();
  // Beacon: pulsing ring + light column so the goal reads from anywhere.
  const pulse = 0.5 + 0.5 * Math.sin(animT * 2.4);
  const grad = ctx.createLinearGradient(0, sy - 190, 0, STATION.y);
  grad.addColorStop(0, `rgba(232,163,61,${0.20 + pulse * 0.14})`);
  grad.addColorStop(1, 'rgba(232,163,61,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(STATION.x - 30, sy - 190, 60, STATION.y - sy + 190);
  // Rescue station ring with delivered crates stacked beside it.
  ctx.strokeStyle = LAMP; ctx.lineWidth = 4;
  ctx.setLineDash([12, 9]); ctx.lineDashOffset = -animT * 26;
  ctx.beginPath(); ctx.arc(STATION.x, STATION.y, STATION.r, 0, 6.29); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(232,163,61,0.13)';
  ctx.beginPath(); ctx.arc(STATION.x, STATION.y, STATION.r, 0, 6.29); ctx.fill();
  for (let i = 0; i < S.delivered; i++)
    drawCrateBox(STATION.x - 44 + (i % 3) * 34, STATION.y + 30 - Math.floor(i / 3) * 30, 0.8);
  label('✚ RESCUE STATION ✚', STATION.x, STATION.y - STATION.r - 16, 17, LAMP);
  label(c.name, c.x + c.w / 2, c.y + c.h + 36, 16);
}

function drawMarket() {
  const m = MARKET;
  const water = waterAt(S.elapsed);
  ctx.fillStyle = water > m.elev ? 'rgba(96,102,92,0.75)' : '#8A8A76';
  rr(m.x, m.y, m.w, m.h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(50,54,46,0.55)'; ctx.lineWidth = 2;
  for (let d = 30; d < m.w; d += 38) {
    ctx.beginPath(); ctx.moveTo(m.x + d, m.y + 6); ctx.lineTo(m.x + d, m.y + m.h - 6); ctx.stroke();
  }
  // Striped market stalls, awnings bright against the grey.
  const stalls = [
    [m.x + 34, m.y + 34, ALERT], [m.x + 128, m.y + 30, '#3E6B7E'], [m.x + 222, m.y + 36, '#5B7A4A'],
    [m.x + 40, m.y + 168, LAMP], [m.x + 214, m.y + 172, '#7A4A7E'],
  ];
  for (const [x, y, col] of stalls) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x + 4, y + 8, 64, 46);
    ctx.fillStyle = '#6B4A2F'; ctx.fillRect(x, y + 18, 64, 30);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? MIST : col;
      ctx.fillRect(x - 4 + i * 18, y, 18, 24);
    }
    ctx.fillStyle = LAMP;
    ctx.beginPath(); ctx.arc(x + 14, y + 34, 5, 0, 6.29); ctx.arc(x + 32, y + 38, 5, 0, 6.29);
    ctx.arc(x + 50, y + 34, 5, 0, 6.29); ctx.fill();
  }
  label(m.name, m.x + m.w / 2, m.y + m.h + 30, 16);
}

function drawClockTower() {
  const t = CLOCKTOWER;
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  rr(t.x + 8, t.y + 14, t.w, t.h + 24, 6); ctx.fill();
  ctx.fillStyle = '#A39C8C'; rr(t.x, t.y, t.w, t.h, 6); ctx.fill();
  ctx.fillStyle = '#31424E';
  ctx.beginPath();
  ctx.moveTo(t.x - 8, t.y + 26); ctx.lineTo(t.x + t.w / 2, t.y - 66); ctx.lineTo(t.x + t.w + 8, t.y + 26);
  ctx.closePath(); ctx.fill();
  // Clock face: hands creep with the flood timer.
  const cx = t.x + t.w / 2, cy = t.y + 66;
  ctx.fillStyle = MIST; ctx.beginPath(); ctx.arc(cx, cy, 34, 0, 6.29); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(cx, cy, 34, 0, 6.29); ctx.stroke();
  const frac = S.elapsed / RUN_SECONDS;
  const ang = -Math.PI / 2 + frac * Math.PI * 2;
  ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(ang) * 26, cy + Math.sin(ang) * 26); ctx.stroke();
  ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(ang / 12 - 2) * 18, cy + Math.sin(ang / 12 - 2) * 18); ctx.stroke();
  ctx.fillStyle = ALERT; ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, 6.29); ctx.fill();
  label(t.name, cx, t.y + t.h + 34, 16);
}

function drawProps() {
  for (const lamp of PROPS.lamps) {
    const glow = ctx.createRadialGradient(lamp.x, lamp.y, 2, lamp.x, lamp.y, 46);
    glow.addColorStop(0, 'rgba(232,163,61,0.42)');
    glow.addColorStop(1, 'rgba(232,163,61,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(lamp.x, lamp.y, 46, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#2A3438'; ctx.fillRect(lamp.x - 2, lamp.y - 2, 4, 16);
    ctx.fillStyle = LAMP; ctx.beginPath(); ctx.arc(lamp.x, lamp.y - 5, 5.5, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(232,163,61,0.35)';
    ctx.beginPath(); ctx.ellipse(lamp.x, lamp.y + 22, 7, 13, 0, 0, 6.29); ctx.fill();
  }
  for (const tree of PROPS.trees) {
    const rand = rng(tree.seed);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(tree.x + 5, tree.y + 9, tree.r, tree.r * 0.55, 0, 0, 6.29); ctx.fill();
    for (let i = 0; i < 5; i++) {
      const a = rand() * 6.28, d = rand() * tree.r * 0.55;
      ctx.fillStyle = ['#33513C', '#3E6046', '#2A4634'][i % 3];
      ctx.beginPath();
      ctx.arc(tree.x + Math.cos(a) * d, tree.y + Math.sin(a) * d * 0.8, tree.r * (0.55 + rand() * 0.3), 0, 6.29);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(216,210,196,0.20)';
    ctx.beginPath(); ctx.arc(tree.x - tree.r * 0.3, tree.y - tree.r * 0.35, tree.r * 0.4, 0, 6.29); ctx.fill();
  }
}

function drawCrateBox(x, y, scale = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-15, 8, 34, 9);
  ctx.fillStyle = '#9A6B35'; ctx.fillRect(-17, -17, 34, 34);
  ctx.fillStyle = '#B07F40'; ctx.fillRect(-17, -17, 34, 12);
  ctx.strokeStyle = '#5D4429'; ctx.lineWidth = 3; ctx.strokeRect(-17, -17, 34, 34);
  ctx.beginPath();
  ctx.moveTo(-17, -17); ctx.lineTo(17, 17); ctx.moveTo(17, -17); ctx.lineTo(-17, 17);
  ctx.stroke();
  ctx.fillStyle = ALERT;
  ctx.fillRect(-3, -11, 6, 22); ctx.fillRect(-11, -3, 22, 6);
  ctx.restore();
}

function drawCrates() {
  for (const c of S.crates) {
    if (c.taken) continue;
    const bob = Math.sin(animT * 2 + c.bob) * 3;
    const pulse = 0.5 + 0.5 * Math.sin(animT * 3 + c.bob);
    ctx.strokeStyle = `rgba(232,163,61,${0.45 + pulse * 0.45})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.ellipse(c.x, c.y + 8, 30 + pulse * 7, 13 + pulse * 3, 0, 0, 6.29); ctx.stroke();
    const glow = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, 52);
    glow.addColorStop(0, 'rgba(232,163,61,0.30)'); glow.addColorStop(1, 'rgba(232,163,61,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(c.x, c.y, 52, 0, 6.29); ctx.fill();
    drawCrateBox(c.x, c.y + bob - 4, 1);
  }
}

// A little townsfolk figure: coat, head, one arm waving for help.
function drawPerson(x, y, coat, wave, scale = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(2, 15, 13, 5, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = coat;
  rr(-10, -8, 20, 24, 8); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(-10, 6, 20, 10);
  ctx.fillStyle = coat;
  ctx.beginPath(); ctx.arc(0, -17, 10.5, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#E4B98A';
  ctx.beginPath(); ctx.arc(0, -14.5, 7.5, 0, 6.29); ctx.fill();
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(-2.6, -14.5, 1.3, 0, 6.29); ctx.arc(2.6, -14.5, 1.3, 0, 6.29); ctx.fill();
  ctx.strokeStyle = coat; ctx.lineWidth = 6; ctx.lineCap = 'round';
  const wa = wave ? Math.sin(animT * 6 + x) * 0.55 : 0.25;
  ctx.beginPath(); ctx.moveTo(8, -4);
  ctx.lineTo(8 + Math.sin(0.7 + wa) * 17, -4 - Math.cos(0.7 + wa) * 17); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-8, -4); ctx.lineTo(-15, 8); ctx.stroke();
  ctx.restore();
}

function drawPlayer() {
  const p = S.player;
  const depth = depthAt(p.x, p.y, S.elapsed);
  const bob = p.moving && p.z <= 0.01 ? Math.abs(Math.sin(animT * 11)) * 3 : 0;
  const lift = p.z * 34;
  // Shadow stays on the surface; the body rises with the jump.
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(p.x + 3, p.y + 16, 15 - p.z * 4, 6 - p.z * 1.6, 0, 0, 6.29); ctx.fill();
  if (depth > 0.05 && p.z <= 0.01) {
    ctx.strokeStyle = 'rgba(216,210,196,0.65)'; ctx.lineWidth = 2.5;
    const ph = (animT * 2.2) % 1;
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 12, 14 + ph * 18, 6 + ph * 7, 0, 0, 6.29); ctx.stroke();
  }
  ctx.save();
  ctx.translate(p.x, p.y - lift - bob);
  ctx.scale(p.face, 1);
  // Legs mid-stride.
  ctx.strokeStyle = '#31424E'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  const stride = p.moving ? Math.sin(animT * 11) * 9 : 3;
  ctx.beginPath(); ctx.moveTo(-3, 10); ctx.lineTo(-3 + stride, 24); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4, 10); ctx.lineTo(4 - stride, 24); ctx.stroke();
  // Yellow raincoat, the brightest thing in the grey town.
  ctx.fillStyle = '#F2B705';
  rr(-13, -14, 26, 30, 10); ctx.fill();
  ctx.fillStyle = '#D99E06'; ctx.fillRect(-13, 4, 26, 12);
  ctx.fillStyle = '#FFF3C4'; ctx.fillRect(-2, -14, 4, 30);
  // Arms: one swinging, or both up holding the crate overhead.
  ctx.strokeStyle = '#F2B705'; ctx.lineWidth = 7;
  if (S.carrying) {
    ctx.beginPath(); ctx.moveTo(9, -8); ctx.lineTo(13, -38); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-9, -8); ctx.lineTo(-13, -38); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(10, -8); ctx.lineTo(16, 6 + stride * 0.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-10, -8); ctx.lineTo(-16, 6 - stride * 0.5); ctx.stroke();
  }
  // Hooded head.
  ctx.fillStyle = '#E4B98A';
  ctx.beginPath(); ctx.arc(1, -23, 10, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#F2B705';
  ctx.beginPath(); ctx.arc(0, -26, 11.5, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillRect(-11.5, -27, 23, 5);
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(5, -22, 1.8, 0, 6.29); ctx.fill();
  ctx.restore();
  if (S.carrying) drawCrateBox(p.x, p.y - lift - bob - 58, 0.92);
  // Lantern glow in the mouse direction.
  const mw = screenToWorld(mouse.x, mouse.y);
  const la = Math.atan2(mw.y - p.y, mw.x - p.x);
  const lx = p.x + Math.cos(la) * 90, ly = p.y + Math.sin(la) * 90;
  const glow = ctx.createRadialGradient(lx, ly, 6, lx, ly, 150);
  glow.addColorStop(0, 'rgba(255,220,150,0.20)'); glow.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lx, ly, 150, 0, 6.29); ctx.fill();
}

function drawMarkerAndRoute() {
  if (S.marker) {
    const m = S.marker;
    ctx.strokeStyle = 'rgba(232,163,61,0.55)'; ctx.lineWidth = 3;
    ctx.setLineDash([8, 10]); ctx.lineDashOffset = -animT * 30;
    ctx.beginPath(); ctx.moveTo(S.player.x, S.player.y); ctx.lineTo(m.x, m.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = LAMP;
    ctx.beginPath();
    ctx.moveTo(m.x, m.y - 34); ctx.lineTo(m.x + 13, m.y - 20); ctx.lineTo(m.x, m.y - 6); ctx.lineTo(m.x - 13, m.y - 20);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
    if (Math.hypot(S.player.x - m.x, S.player.y - m.y) < 40) S.marker = null;
  }
  // Objective arrow orbiting the runner: crate first, spire when loaded.
  if (S.mode !== 'play') return;
  let target = null;
  if (S.carrying) target = STATION;
  else {
    let bd = 1e9;
    for (const c of S.crates) {
      if (c.taken) continue;
      const d = Math.hypot(c.x - S.player.x, c.y - S.player.y);
      if (d < bd) { bd = d; target = c; }
    }
  }
  if (!target) return;
  const a = Math.atan2(target.y - S.player.y, target.x - S.player.x);
  const ax = S.player.x + Math.cos(a) * 56, ay = S.player.y + Math.sin(a) * 56 + Math.sin(animT * 4) * 3;
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
  ctx.fillStyle = S.carrying ? LAMP : '#F2B705';
  ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -9); ctx.lineTo(-4, 0); ctx.lineTo(-8, 9);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- HUD
function panel(x, y, w, h, alpha = 0.78) {
  ctx.fillStyle = `rgba(14,26,34,${alpha})`;
  rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(216,210,196,0.35)'; ctx.lineWidth = 1.5;
  rr(x, y, w, h, 12); ctx.stroke();
}
function hudText(text, x, y, size = 16, color = MIST, align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px system-ui, 'Segoe UI', sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}

function drawMinimap(x, y, w, h, big = false) {
  panel(x - 6, y - 6, w + 12, h + 12, 0.85);
  const sx = (wx) => x + (wx / WORLD.w) * w;
  const sy = (wy) => y + (wy / WORLD.h) * h;
  ctx.fillStyle = FLOOD; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#101E28'; ctx.fillRect(x, sy(HARBOUR_Y), w, y + h - sy(HARBOUR_Y));
  ctx.fillStyle = 'rgba(122,90,56,0.9)';
  for (const wk of WALKWAYS) ctx.fillRect(sx(wk.x), sy(wk.y), (wk.w / WORLD.w) * w, Math.max(2, (wk.h / WORLD.h) * h));
  ctx.fillStyle = ROOF;
  for (const hs of HOUSES) ctx.fillRect(sx(hs.x), sy(hs.y), (hs.w / WORLD.w) * w, (hs.h / WORLD.h) * h);
  ctx.fillStyle = '#6E4A5E';
  ctx.fillRect(sx(CHURCH.x), sy(CHURCH.y), (CHURCH.w / WORLD.w) * w, (CHURCH.h / WORLD.h) * h);
  ctx.fillStyle = 'rgba(138,138,118,0.9)';
  ctx.fillRect(sx(MARKET.x), sy(MARKET.y), (MARKET.w / WORLD.w) * w, (MARKET.h / WORLD.h) * h);
  // Crates as amber dots, station as a pulsing cross, runner in yellow.
  for (const c of S.crates) {
    if (c.taken) continue;
    ctx.fillStyle = LAMP;
    ctx.beginPath(); ctx.arc(sx(c.x), sy(c.y), big ? 5 : 3.4, 0, 6.29); ctx.fill();
  }
  const pulse = 0.5 + 0.5 * Math.sin(animT * 3);
  ctx.strokeStyle = LAMP; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(sx(STATION.x), sy(STATION.y), (big ? 13 : 9) + pulse * 3, 0, 6.29); ctx.stroke();
  ctx.fillStyle = LAMP;
  const cxp = sx(STATION.x), cyp = sy(STATION.y), arm = big ? 8 : 6;
  ctx.fillRect(cxp - 2, cyp - arm, 4, arm * 2); ctx.fillRect(cxp - arm, cyp - 2, arm * 2, 4);
  if (S.marker) {
    ctx.fillStyle = '#F2B705';
    ctx.beginPath(); ctx.arc(sx(S.marker.x), sy(S.marker.y), 4, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = '#F2B705';
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(sx(S.player.x), sy(S.player.y), big ? 7 : 5, 0, 6.29); ctx.fill(); ctx.stroke();
  if (big) {
    for (const l of LANDMARKS) label(l.name, sx(l.x + l.w / 2), sy(l.y + l.h) + 14, 14);
    label('✚ RESCUE STATION', sx(STATION.x), sy(STATION.y) - 24, 15, LAMP);
  }
  hudText(big ? 'THE TOWN — M to close' : 'M · MAP', x + 4, y - 18, 12, 'rgba(216,210,196,0.8)');
}

function drawHUD() {
  const left = Math.max(0, RUN_SECONDS - S.elapsed);
  const water = waterAt(S.elapsed);
  const danger = left < 30 || water > WALKWAY_ELEV;
  // Top-left: crates + timer + water gauge.
  panel(16, 16, 330, 126);
  hudText('✚ SUPPLIES DELIVERED', 32, 40, 13, 'rgba(216,210,196,0.85)');
  for (let i = 0; i < CRATES_TO_WIN; i++) {
    const x = 48 + i * 44, y = 68;
    if (i < S.delivered) drawCrateBox(x, y, 0.72);
    else {
      ctx.strokeStyle = 'rgba(216,210,196,0.45)'; ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 5]); ctx.strokeRect(x - 13, y - 13, 26, 26); ctx.setLineDash([]);
    }
  }
  hudText(`${S.delivered} / ${CRATES_TO_WIN}`, 282, 68, 26, MIST, 'left', 800);
  const mm = Math.floor(left / 60), ss = Math.floor(left % 60);
  hudText(`⏱ ${mm}:${String(ss).padStart(2, '0')}`, 32, 112, 21, danger ? '#FF5A4E' : MIST, 'left', 800);
  // Water gauge: streets → walkways → roofs.
  const gx = 150, gw = 174;
  ctx.fillStyle = 'rgba(216,210,196,0.18)'; rr(gx, 104, gw, 14, 7); ctx.fill();
  const frac = Math.min(1, water / 2.6);
  ctx.fillStyle = danger ? ALERT : '#3E7CA6';
  rr(gx, 104, Math.max(14, gw * frac), 14, 7); ctx.fill();
  ctx.fillStyle = MIST;
  const walkMark = gx + gw * (WALKWAY_ELEV / 2.6);
  ctx.fillRect(walkMark, 102, 2.5, 20);
  hudText('WATER', gx, 94, 11, 'rgba(216,210,196,0.8)');
  hudText('walkways', walkMark, 94, 11, 'rgba(216,210,196,0.8)', 'center', 600);

  // Objective banner, top-centre.
  const objective = S.mode === 'play' && S.cam.zoom >= 0.55
    ? (S.carrying ? '✚ Carry the crate to the RESCUE STATION under the spire'
      : 'Find a glowing supply crate — E to pick it up')
    : '';
  if (objective) {
    ctx.font = "700 17px system-ui, 'Segoe UI', sans-serif";
    const tw = ctx.measureText(objective).width + 44;
    panel((W - tw) / 2, 16, tw, 42, danger ? 0.88 : 0.78);
    if (danger) { ctx.strokeStyle = ALERT; ctx.lineWidth = 2.5; rr((W - tw) / 2, 16, tw, 42, 12); ctx.stroke(); }
    hudText(objective, W / 2, 38, 17, danger ? '#FFD9D2' : MIST, 'center');
  }
  if (danger && S.mode === 'play') {
    const blink = Math.sin(animT * 6) > -0.85;
    if (blink) hudText(water > WALKWAY_ELEV ? '⚠ WALKWAYS UNDER WATER — STAY ON THE ROOFS' : '⚠ THE WATER IS COMING',
      W / 2, 82, 19, '#FF5A4E', 'center', 800);
  }

  // Air meter while swimming.
  if (S.mode === 'play' && S.player.air < AIR_SECONDS - 0.05) {
    const aw = 240;
    panel((W - aw) / 2 - 10, H - 108, aw + 20, 52, 0.85);
    hudText('🫧 AIR — GET TO HIGH GROUND', W / 2, H - 92, 14, '#FFD9D2', 'center', 800);
    ctx.fillStyle = 'rgba(216,210,196,0.2)'; rr((W - aw) / 2, H - 78, aw, 12, 6); ctx.fill();
    ctx.fillStyle = S.player.air < 2 ? ALERT : '#7FB3C8';
    rr((W - aw) / 2, H - 78, aw * Math.max(0, S.player.air / AIR_SECONDS), 12, 6); ctx.fill();
  }

  // Context prompt near the bottom.
  if (S.mode === 'play') {
    const p = S.player;
    let prompt = '';
    if (!S.carrying && S.crates.some((c) => !c.taken && Math.hypot(c.x - p.x, c.y - p.y) < 54))
      prompt = '[ E ]  pick up the supply crate';
    else if (S.carrying && Math.hypot(STATION.x - p.x, STATION.y - p.y) < STATION.r + 26)
      prompt = '[ E ]  deliver the crate ✚';
    if (prompt) {
      ctx.font = "800 19px system-ui, 'Segoe UI', sans-serif";
      const tw = ctx.measureText(prompt).width + 40;
      panel((W - tw) / 2, H - 64, tw, 44, 0.88);
      hudText(prompt, W / 2, H - 41, 19, LAMP, 'center', 800);
    }
  }

  // Toast + controls footer.
  if (S.toastT > 0 && S.toast) {
    ctx.globalAlpha = Math.min(1, S.toastT);
    hudText(S.toast, W / 2, H - 152, 17, MIST, 'center', 700);
    ctx.globalAlpha = 1;
  }
  hudText('WASD move · SPACE jump · E pick up / deliver · M map · wheel zoom · click = route marker · R restart',
    16, H - 18, 13, 'rgba(216,210,196,0.75)', 'left', 600);

  if (S.bigMap) {
    ctx.fillStyle = 'rgba(10,20,26,0.72)'; ctx.fillRect(0, 0, W, H);
    const mw = Math.min(W - 140, (H - 170) * 1.5), mh = mw / 1.5;
    drawMinimap((W - mw) / 2, (H - mh) / 2 + 16, mw, mh, true);
  } else {
    drawMinimap(W - 252, 44, 228, 152);
  }
}

function drawRainAndFog() {
  const heavy = S.elapsed > 80 ? 1.5 : 1;
  ctx.strokeStyle = 'rgba(200,222,232,0.34)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  const rand = rng(31337);
  const drops = Math.floor(150 * heavy);
  for (let i = 0; i < drops; i++) {
    const x0 = rand() * (W + 200) - 100, y0 = rand() * H;
    const y = (y0 + animT * 620) % (H + 40) - 20;
    const x = x0 + y * 0.16;
    ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 17);
  }
  ctx.stroke();
  // Drifting mist bands + vignette.
  for (let i = 0; i < 3; i++) {
    const y = ((animT * (9 + i * 5) + i * 260) % (H + 240)) - 120;
    const g = ctx.createLinearGradient(0, y - 60, 0, y + 60);
    g.addColorStop(0, 'rgba(216,210,196,0)');
    g.addColorStop(0.5, 'rgba(216,210,196,0.07)');
    g.addColorStop(1, 'rgba(216,210,196,0)');
    ctx.fillStyle = g; ctx.fillRect(0, y - 60, W, 120);
  }
  const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  v.addColorStop(0, 'rgba(8,16,22,0)'); v.addColorStop(1, 'rgba(8,16,22,0.5)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  if (S.mode === 'play' && S.player.air < 2.2) {
    ctx.fillStyle = `rgba(193,18,31,${0.16 + 0.1 * Math.sin(animT * 7)})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawTitle() {
  ctx.fillStyle = 'rgba(10,20,26,0.55)'; ctx.fillRect(0, 0, W, H);
  const cx = W / 2;
  label('THE TOWN', cx, H * 0.20, 64, MIST);
  label('ABOVE THE WATER', cx, H * 0.20 + 66, 64, LAMP);
  hudText('The river came up in the night. The streets are canals, the roofs are islands,',
    cx, H * 0.20 + 122, 19, MIST, 'center', 600);
  hudText('and five supply crates are drifting away. You are the runner in the yellow coat.',
    cx, H * 0.20 + 150, 19, MIST, 'center', 600);
  const bw = 620, bx = cx - bw / 2, by = H * 0.20 + 186;
  panel(bx, by, bw, 168, 0.85);
  const rows = [
    ['WASD / ←↑↓→', 'run the roofs and walkways'],
    ['SPACE', 'jump — scramble from planks to rooftops'],
    ['E', 'pick up a crate · deliver it at the spire ✚'],
    ['M · wheel · click', 'big map · zoom · drop a route marker'],
  ];
  rows.forEach(([k, v], i) => {
    hudText(k, bx + 36, by + 34 + i * 36, 17, LAMP, 'left', 800);
    hudText(v, bx + 236, by + 34 + i * 36, 17, MIST, 'left', 600);
  });
  hudText('Deliver 5 crates in 2:00. The water rises the whole time — low routes drown first.',
    cx, by + 204, 17, '#FFD9D2', 'center', 700);
  const blink = Math.sin(animT * 3.4) > -0.35;
  if (blink) hudText('▶  PRESS ENTER OR CLICK TO RUN', cx, by + 248, 23, '#F2B705', 'center', 800);
}

function drawEnd() {
  ctx.fillStyle = S.mode === 'win' ? 'rgba(16,34,28,0.62)' : 'rgba(34,14,14,0.66)';
  ctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2;
  const bw = 660, bh = 380;
  panel(cx - bw / 2, cy - bh / 2, bw, bh, 0.92);
  if (S.mode === 'win') {
    label('✚ THE TOWN HOLDS ✚', cx, cy - 138, 44, LAMP);
    hudText('Five crates up the spire steps, with the water at your heels.', cx, cy - 92, 18, MIST, 'center', 600);
    hudText('Mara, Old Fen, Pip, June, Ada, Tomas and Ruth eat tonight.', cx, cy - 64, 18, MIST, 'center', 600);
    for (let i = 0; i < CRATES_TO_WIN; i++) drawCrateBox(cx - 96 + i * 48, cy - 6, 0.95);
    const used = S.deliveredAt || S.elapsed;
    const mm = Math.floor(used / 60), ss = Math.floor(used % 60);
    hudText(`TIME  ${mm}:${String(ss).padStart(2, '0')}   ·   WATER AT ${(waterAt(used)).toFixed(2)} m   ·   CRATES  ${S.delivered}/${CRATES_TO_WIN}`,
      cx, cy + 52, 20, MIST, 'center', 800);
    const spare = RUN_SECONDS - used;
    hudText(spare > 45 ? '★ ★ ★  Keeper of the High Ground' : spare > 20 ? '★ ★  Roof Runner of St. Brine' : '★  By the skin of your raincoat',
      cx, cy + 92, 21, '#F2B705', 'center', 800);
  } else {
    label('THE WATER WINS', cx, cy - 138, 44, '#FF5A4E');
    hudText(S.loseReason, cx, cy - 88, 18, MIST, 'center', 600);
    for (let i = 0; i < CRATES_TO_WIN; i++) {
      if (i < S.delivered) drawCrateBox(cx - 96 + i * 48, cy - 6, 0.95);
      else {
        ctx.strokeStyle = 'rgba(216,210,196,0.4)'; ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 5]); ctx.strokeRect(cx - 96 + i * 48 - 16, cy - 22, 32, 32); ctx.setLineDash([]);
      }
    }
    hudText(`CRATES  ${S.delivered}/${CRATES_TO_WIN}   ·   SURVIVED  ${Math.floor(S.elapsed)}s`,
      cx, cy + 52, 20, MIST, 'center', 800);
    hudText('Stay high: roofs first, walkways while they last, streets never for long.',
      cx, cy + 92, 17, 'rgba(216,210,196,0.85)', 'center', 600);
  }
  hudText('R / ENTER — run it again', cx, cy + 146, 19, LAMP, 'center', 800);
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = FLOOD; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(S.cam.zoom, S.cam.zoom);
  ctx.translate(-S.cam.x, -S.cam.y);

  drawWater();
  drawMarket();
  drawWalkways();
  drawProps();
  const sorted = [...HOUSES].sort((a, b) => a.y - b.y);
  for (const h of sorted) drawHouse(h);
  drawLandmarkRoof(SCHOOL, '#4A6B4A');
  drawLandmarkRoof(BAKERY, '#9A5A30');
  drawLandmarkRoof(LIBRARY, '#35586B');
  drawClockTower();
  drawChurch();
  drawCrates();
  for (const f of FOLK) drawPerson(f.x, f.y, f.coat, S.mode === 'play' || S.mode === 'win');
  drawMarkerAndRoute();
  drawPlayer();
  for (const pt of S.particles) {
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawRainAndFog();
  if (S.mode !== 'title') drawHUD();
  if (S.mode === 'title') drawTitle();
  if (S.mode === 'win' || S.mode === 'lose') drawEnd();
}

// ------------------------------------------------- screenshot states
// ?shot=1..4 freezes a deterministic, hand-composed frame of real play:
// 1 the whole flooded town, 2 rooftop exploring with a crate overhead,
// 3 the crisis (walkways drowned, HUD red), 4 the victory settlement.
function applyShot(n) {
  S = freshState();
  S.mode = 'play';
  animT = 12.9;
  mouse.x = W * 0.62; mouse.y = H * 0.4;
  if (n === 1) {
    S.elapsed = 16; S.delivered = 1;
    S.crates[0].taken = true;
    S.player.x = 600; S.player.y = 540;
    S.cam = { x: WORLD.w / 2, y: WORLD.h / 2 + 18, zoom: Math.min(W / WORLD.w, H / WORLD.h) * 0.99 };
    S.marker = { x: STATION.x, y: STATION.y };
    toast('Five crates to the church spire. The water is already rising.');
  } else if (n === 2) {
    S.elapsed = 44; S.delivered = 2;
    S.crates[0].taken = S.crates[2].taken = true;
    S.carrying = true;
    S.player.x = BAKERY.x + 110; S.player.y = BAKERY.y + 66; S.player.face = -1;
    S.cam = { x: S.player.x - 60, y: S.player.y + 30, zoom: 1.08 };
    S.marker = { x: STATION.x, y: STATION.y };
    toast('Supply crate aboard (on the bakery roof). To the spire!');
  } else if (n === 3) {
    S.elapsed = 104; S.delivered = 4;
    S.crates.forEach((c, i) => { if (i < 5) c.taken = true; });
    S.carrying = true;
    S.player.x = 1000; S.player.y = 900; S.player.air = 2.6; S.player.face = 1;
    S.cam = { x: 1040, y: 860, zoom: 1.02 };
    toast('The walkways are under — roofs only now!');
  } else if (n === 4) {
    S.elapsed = 87; S.deliveredAt = 87; S.delivered = 5; S.mode = 'win';
    S.crates.forEach((c, i) => { if (i < 5) c.taken = true; });
    S.player.x = STATION.x - 90; S.player.y = STATION.y + 6; S.player.face = 1;
    S.cam = { x: CHURCH.x + 150, y: CHURCH.y + 170, zoom: 1.05 };
    burst(STATION.x, STATION.y - 40, LAMP, 30);
    for (const pt of S.particles) pt.life = 0.85;
  }
  S.toastT = 3;
}

// ------------------------------------------------------- self-test
// ?selftest=1 drives the real rules headlessly and reports in the title.
function selftest() {
  const out = [];
  const check = (name, ok) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  check('all crates reachable', reachablePoints(CRATE_SPOTS).every(Boolean));
  check('station reachable', reachablePoints([STATION])[0]);
  check('water rises monotonically',
    waterAt(0) < waterAt(40) && waterAt(40) < waterAt(80) && waterAt(80) < waterAt(120));
  check('walkways flood before the church platform',
    depthAt(600, 540, 110) > 0 && depthAt(STATION.x, STATION.y, 119) < 0);
  check('step rule: walkway→roof needs jump',
    !canStep(1.4, 2.45, 0) && canStep(1.4, 2.45, 1.15) && canStep(2.45, 0, 0));

  // Full delivery loop through the real interact() path.
  S = freshState(); S.mode = 'play';
  for (let i = 0; i < CRATES_TO_WIN; i++) {
    const c = S.crates.find((k) => !k.taken);
    S.player.x = c.x; S.player.y = c.y;
    if (!interact() || !S.carrying) { check(`pickup ${i + 1}`, false); break; }
    S.player.x = STATION.x; S.player.y = STATION.y;
    interact();
  }
  check('five deliveries win', S.mode === 'win' && S.delivered === CRATES_TO_WIN);

  // Drowning: stand in the harbour shallows with no air left.
  S = freshState(); S.mode = 'play';
  S.player.x = 1200; S.player.y = HARBOUR_Y + 90; S.player.air = 0.05;
  update(0.2);
  check('deep water drowns', S.mode === 'lose');

  // Timeout loses even with crates delivered.
  S = freshState(); S.mode = 'play'; S.delivered = 3; S.elapsed = RUN_SECONDS - 0.05;
  S.player.x = STATION.x; S.player.y = STATION.y;
  update(0.2);
  check('timeout loses', S.mode === 'lose');

  // Movement + wall blocking: running north from the street into a
  // tall roof without jumping must not teleport onto it.
  S = freshState(); S.mode = 'play';
  const house = HOUSES.find((h) => h.elev > 2.2);
  S.player.x = house.x + house.w / 2; S.player.y = house.y + house.h + 30;
  keys.add('KeyW');
  for (let i = 0; i < 40; i++) update(1 / 60);
  keys.delete('KeyW');
  check('walls block without jump', elevationAt(S.player.x, S.player.y) < house.elev);

  document.title = `SELFTEST ${out.filter((l) => l.startsWith('PASS')).length}/${out.length} — ${out.join(' · ')}`;
  statusEl.textContent = document.title;
  S = freshState();
}

// ---------------------------------------------------------------- loop
if (SHOT) applyShot(Number(SHOT));
if (SELFTEST) selftest();
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!SHOT) update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
