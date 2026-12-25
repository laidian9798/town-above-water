// THE TOWN ABOVE THE WATER — world data and pure rules.
// A flooded riverside town seen from above. Streets are under water,
// plank walkways stitch the blocks together, red roofs are the high
// ground, and the church spire platform is the rescue station.
// Everything here is deterministic: one fixed seed builds the town,
// so screenshot states and the logic self-test always see the same map.

export const WORLD = { w: 2400, h: 1600 };
export const RUN_SECONDS = 120;
export const CRATES_TO_WIN = 5;
export const WATER_START = 0.25;
export const WATER_END = 2.25;
export const STEP_UP = 0.62;      // how high you can climb without jumping
export const JUMP_HEIGHT = 1.15;  // extra climb a jump buys you
export const DEEP_DEPTH = 0.55;   // deeper than this and you are swimming
export const AIR_SECONDS = 5;

// Small seeded PRNG (mulberry32) so the town is identical every load.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROOF_TONES = ['#8C3B2E', '#7C3328', '#9A4634', '#84392C', '#93402F'];
const WALL_TONES = ['#D8D2C4', '#CFC6B2', '#E2DCCB', '#C9BFA9'];

// Streets run between the blocks; the harbour is open water at the south.
export const STREETS_X = [400, 800, 1200, 1600, 2000];
export const STREETS_Y = [360, 720, 1080];
export const HARBOUR_Y = 1400;

// Plank walkways: the town's raised road network, elevation 1.4.
export const WALKWAYS = [
  { x: 120, y: 522, w: 2160, h: 36 },
  { x: 120, y: 882, w: 2160, h: 36 },
  { x: 120, y: 1242, w: 2160, h: 36 },
  { x: 582, y: 140, w: 36, h: 1200 },
  { x: 982, y: 140, w: 36, h: 1200 },
  { x: 1382, y: 140, w: 36, h: 1200 },
  { x: 1782, y: 140, w: 36, h: 1200 },
];
export const WALKWAY_ELEV = 1.4;

// Landmarks: named places the route is built around.
export const CHURCH = { x: 1060, y: 120, w: 300, h: 210, elev: 2.6, name: 'ST. BRINE CHURCH' };
export const MARKET = { x: 850, y: 760, w: 300, h: 260, elev: 0.55, name: 'MARKET SQUARE' };
export const CLOCKTOWER = { x: 1900, y: 150, w: 120, h: 150, elev: 3.0, name: 'CLOCK TOWER' };
export const SCHOOL = { x: 180, y: 760, w: 230, h: 170, elev: 2.1, name: 'SCHOOL' };
export const BAKERY = { x: 1660, y: 770, w: 220, h: 160, elev: 2.0, name: 'BAKERY' };
export const LIBRARY = { x: 180, y: 1130, w: 240, h: 160, elev: 2.2, name: 'LIBRARY' };
export const LANDMARKS = [CHURCH, MARKET, CLOCKTOWER, SCHOOL, BAKERY, LIBRARY];

// Stone steps up to the two tallest landmarks, so the route to the
// rescue station is a climb, not a wall.
export const STEPS = [
  { x: 1140, y: 392, w: 140, h: 58, elev: 1.2 },
  { x: 1140, y: 330, w: 140, h: 66, elev: 2.0 },
  { x: 1925, y: 360, w: 80, h: 60, elev: 1.2 },
  { x: 1925, y: 300, w: 80, h: 64, elev: 2.2 },
];

// The rescue station sits on the church platform, under the spire.
export const STATION = { x: CHURCH.x + CHURCH.w / 2, y: CHURCH.y + 150, r: 58 };
export const SPAWN = { x: 600, y: 540 };

// Supply crates: some float in the streets, some wait on roofs, one
// rides a boat in the harbour. Nine exist; five delivered wins.
export const CRATE_SPOTS = [
  { x: 400, y: 540, where: 'floating on Mill Street' },
  { x: 1000, y: 880, where: 'snagged on the walkway' },
  { x: 295, y: 845, where: 'on the school roof' },
  { x: 1960, y: 225, where: 'under the clock tower bell' },
  { x: 950, y: 970, where: 'in the market square' },
  { x: 1770, y: 850, where: 'on the bakery roof' },
  { x: 1600, y: 1260, where: 'floating on Ferry Street' },
  { x: 300, y: 1210, where: 'on the library roof' },
  { x: 1200, y: 1490, where: 'on a harbour boat' },
];

function overlaps(a, b, pad = 0) {
  return a.x - pad < b.x + b.w && a.x + a.w + pad > b.x &&
         a.y - pad < b.y + b.h && a.y + a.h + pad > b.y;
}

// Houses fill the blocks between streets. A house is skipped wherever
// it would swallow a walkway, a landmark or a street crossing.
export function buildHouses(seed = 20261225) {
  const rand = rng(seed);
  const houses = [];
  const keepOut = [...WALKWAYS, ...LANDMARKS];
  for (let bx = 60; bx < WORLD.w - 200; bx += 190) {
    for (let by = 60; by < HARBOUR_Y - 150; by += 175) {
      if (rand() < 0.07) continue; // a flooded yard, a gap in the row
      const w = 122 + Math.floor(rand() * 28);
      const h = 92 + Math.floor(rand() * 28);
      const house = {
        x: bx + Math.floor(rand() * 24),
        y: by + Math.floor(rand() * 20),
        w, h,
        elev: 1.9 + rand() * 0.55,
        roof: ROOF_TONES[Math.floor(rand() * ROOF_TONES.length)],
        wall: WALL_TONES[Math.floor(rand() * WALL_TONES.length)],
        chimney: rand() < 0.7,
        ridge: rand() < 0.5 ? 'x' : 'y',
        windows: 2 + Math.floor(rand() * 3),
        seed: Math.floor(rand() * 1e9),
      };
      if (STREETS_X.some((sx) => Math.abs(house.x + w / 2 - sx) < 60)) continue;
      if (STREETS_Y.some((sy) => Math.abs(house.y + h / 2 - sy) < 56)) continue;
      if (keepOut.some((k) => overlaps(house, k, 5))) continue;
      if (STEPS.some((k) => overlaps(house, k, 5))) continue;
      if (houses.some((o) => overlaps(house, o, 8))) continue;
      houses.push(house);
    }
  }
  return houses;
}

export const HOUSES = buildHouses();

// Street lamps and trees, scattered deterministically along the grid.
export function buildProps(seed = 777) {
  const rand = rng(seed);
  const lamps = [], trees = [];
  for (const sx of STREETS_X) for (let y = 180; y < HARBOUR_Y; y += 240)
    lamps.push({ x: sx - 52, y: y + rand() * 40 });
  for (const sy of STREETS_Y) for (let x = 200; x < WORLD.w - 120; x += 260)
    lamps.push({ x: x + rand() * 40, y: sy - 52 });
  for (let i = 0; i < 46; i++) {
    const x = 80 + rand() * (WORLD.w - 160), y = 80 + rand() * (HARBOUR_Y - 160);
    if (HOUSES.some((h) => x > h.x - 26 && x < h.x + h.w + 26 && y > h.y - 26 && y < h.y + h.h + 26)) continue;
    if (LANDMARKS.some((l) => x > l.x - 20 && x < l.x + l.w + 20 && y > l.y - 20 && y < l.y + l.h + 20)) continue;
    trees.push({ x, y, r: 20 + rand() * 16, seed: Math.floor(rand() * 1e9) });
  }
  return { lamps, trees };
}

// Townsfolk waiting on the high places, waving for the supplies.
export const FOLK = [
  { x: 1150, y: 300, coat: '#C1121F', name: 'Mara' },
  { x: 1270, y: 300, coat: '#E8A33D', name: 'Old Fen' },
  { x: 250, y: 800, coat: '#3E6B7E', name: 'Pip' },
  { x: 1830, y: 810, coat: '#5B7A4A', name: 'June' },
  { x: 1960, y: 270, coat: '#7A4A7E', name: 'Bell-keeper Ada' },
  { x: 350, y: 1170, coat: '#B5651D', name: 'Tomas' },
  { x: 900, y: 800, coat: '#46617E', name: 'Ruth' },
];

// How high the ground (or roof, or planks) is at a point.
export function elevationAt(x, y) {
  if (y > HARBOUR_Y) return -1.2;
  let e = 0;
  if (x > MARKET.x && x < MARKET.x + MARKET.w && y > MARKET.y && y < MARKET.y + MARKET.h)
    e = Math.max(e, MARKET.elev);
  for (const w of WALKWAYS)
    if (x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h) e = Math.max(e, WALKWAY_ELEV);
  for (const h of HOUSES)
    if (x > h.x && x < h.x + h.w && y > h.y && y < h.y + h.h) e = Math.max(e, h.elev);
  for (const l of [SCHOOL, BAKERY, LIBRARY, CLOCKTOWER, CHURCH])
    if (x > l.x && x < l.x + l.w && y > l.y && y < l.y + l.h) e = Math.max(e, l.elev);
  for (const s of STEPS)
    if (x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h) e = Math.max(e, s.elev);
  return e;
}

// Water level at a given elapsed time: a slow, readable rise.
export function waterAt(elapsed) {
  const t = Math.min(Math.max(elapsed / RUN_SECONDS, 0), 1);
  return WATER_START + (WATER_END - WATER_START) * t;
}

export function depthAt(x, y, elapsed) {
  return waterAt(elapsed) - elevationAt(x, y);
}

// Can a runner standing at elevation `from` (plus jump height `jumpZ`)
// move onto ground of elevation `to`? Dropping down is always allowed.
export function canStep(from, to, jumpZ = 0) {
  return to <= from + STEP_UP + jumpZ;
}

// Breadth-first reachability over a coarse grid, using the same step
// rule the player obeys (jump included). Used by the self-test to prove
// every crate and the station are reachable from the spawn point.
export function reachablePoints(points, cell = 25) {
  const cols = Math.ceil(WORLD.w / cell), rows = Math.ceil(WORLD.h / cell);
  const seen = new Uint8Array(cols * rows);
  const queue = [];
  const start = [Math.floor(SPAWN.x / cell), Math.floor(SPAWN.y / cell)];
  seen[start[1] * cols + start[0]] = 1;
  queue.push(start);
  while (queue.length) {
    const [cx, cy] = queue.pop();
    const from = elevationAt(cx * cell + cell / 2, cy * cell + cell / 2);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (seen[ny * cols + nx]) continue;
      const to = elevationAt(nx * cell + cell / 2, ny * cell + cell / 2);
      if (!canStep(from, to, JUMP_HEIGHT)) continue;
      seen[ny * cols + nx] = 1;
      queue.push([nx, ny]);
    }
  }
  return points.map((p) => {
    const cx = Math.min(cols - 1, Math.floor(p.x / cell));
    const cy = Math.min(rows - 1, Math.floor(p.y / cell));
    // A point counts as reachable if its cell or any neighbour is.
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx, ny = cy + dy;
      if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && seen[ny * cols + nx]) return true;
    }
    return false;
  });
}
