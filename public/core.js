// The rules, with no browser: the maze, the rolling ball, the paint, undo; the solver and the level generator.
//
// A level is rows of text: '#' a wall, '.' a free cell, 'o' the ball on a free cell. The ball rolls one way until the
// next cell is a wall and paints every cell it passes (its start is painted too). All free cells painted — the level
// is done. A swipe that cannot move the ball (a wall right next to it) is not a move.
//
// The solver walks every state (where the ball is + what is painted) breadth first: the fewest moves, one shortest
// solution, and the dead states — the ones from which the maze can no longer be finished (only undo helps). The
// generator carves a maze by rolling: it rolls the ball a random way, digs the cells it rolls over and seals the cell
// after the stop, so the earlier rolls always stop where they did; the rolls it made are a solution by construction.
// The solver then measures it (the fewest moves, the dead states), and the level is kept only if it fits its tier.

export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // right, down, left, up
export const DIR_NAMES = ['right', 'down', 'left', 'up'];

// ---------- a level ----------
export function parse(rows) {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  const wall = new Uint8Array(w * h).fill(1);
  let start = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = rows[y][x] ?? '#';
    if (ch !== '#') wall[y * w + x] = 0;
    if (ch === 'o') start = y * w + x;
  }
  if (start < 0) throw new Error('a level needs a ball (o)');
  // the edge is always a wall (a ball never rolls off the board)
  for (let x = 0; x < w; x++) { if (!wall[x] || !wall[(h - 1) * w + x]) throw new Error('open edge'); }
  for (let y = 0; y < h; y++) { if (!wall[y * w] || !wall[y * w + w - 1]) throw new Error('open edge'); }
  let free = 0;
  for (const v of wall) if (!v) free++;
  return { w, h, wall, start, free, rows };
}

// where the ball stops rolling from cell p in direction d, and the cells it passes (p itself not included)
export function roll(lv, p, d) {
  const [dx, dy] = DIRS[d], step = dy * lv.w + dx, path = [];
  let q = p;
  while (!lv.wall[q + step]) { q += step; path.push(q); }
  return { to: q, path };
}

// ---------- a game in progress ----------
export class Game {
  constructor(lv) {
    this.lv = lv;
    this.painted = new Uint8Array(lv.w * lv.h);
    this.ball = lv.start;
    this.painted[lv.start] = 1;
    this.left = lv.free - 1;
    this.moves = 0;
    this.history = [];   // per move: { from, to, d, path, fresh (the cells it painted first) }
  }
  get won() { return this.left === 0; }
  canMove(d) { return !this.won && !this.lv.wall[this.ball + DIRS[d][1] * this.lv.w + DIRS[d][0]]; }
  // a move: null when the ball cannot go that way
  move(d) {
    if (!this.canMove(d)) return null;
    const { to, path } = roll(this.lv, this.ball, d), fresh = [];
    for (const q of path) if (!this.painted[q]) { this.painted[q] = 1; fresh.push(q); }
    this.left -= fresh.length;
    const m = { from: this.ball, to, d, path, fresh };
    this.ball = to; this.moves++;
    this.history.push(m);
    return m;
  }
  undo() {
    const m = this.history.pop();
    if (!m) return null;
    for (const q of m.fresh) this.painted[q] = 0;
    this.left += m.fresh.length;
    this.ball = m.from; this.moves--;
    return m;
  }
  // the painted cells as a mask over the free cells (for the solver)
  mask(index) {
    let m = 0n;
    for (let i = 0; i < index.cells.length; i++) if (this.painted[index.cells[i]]) m |= 1n << BigInt(i);
    return m;
  }
}

// ---------- the solver ----------
// free cells numbered, and for every cell the ball can stand on: where each direction takes it and what it paints
export function indexOf(lv) {
  const id = new Int32Array(lv.w * lv.h).fill(-1), cells = [];
  for (let p = 0; p < lv.w * lv.h; p++) if (!lv.wall[p]) { id[p] = cells.length; cells.push(p); }
  const moves = new Map();   // cell → [{ to, mask } | null] ×4
  const todo = [lv.start];
  moves.set(lv.start, null);
  while (todo.length) {
    const p = todo.pop(), out = [];
    for (let d = 0; d < 4; d++) {
      const { to, path } = roll(lv, p, d);
      if (!path.length) { out.push(null); continue; }
      let mask = 0n;
      for (const q of path) mask |= 1n << BigInt(id[q]);
      out.push({ to, mask });
      if (!moves.has(to)) { moves.set(to, null); todo.push(to); }
    }
    moves.set(p, out);
  }
  return { id, cells, moves, full: (1n << BigInt(cells.length)) - 1n };
}

// Breadth first over (ball, painted) from a state. Returns { moves, solution } — the fewest moves and one shortest
// way (directions) — or { moves: -1 } when it cannot be finished; { capped: true } when it ran past `cap` states.
// dead: also count the dead states (reachable, but no way to finish from them).
export function solve(lv, { ball = lv.start, painted = null, cap = 200000, dead = false, index = null } = {}) {
  const ix = index || indexOf(lv);
  let start = 0n;
  if (painted) { for (let i = 0; i < ix.cells.length; i++) if (painted[ix.cells[i]]) start |= 1n << BigInt(i); }
  else start = 1n << BigInt(ix.id[lv.start]);
  start |= 1n << BigInt(ix.id[ball]);
  if (!ix.moves.has(ball)) return { moves: -1 };   // (not a cell the ball can stand on)
  const seen = new Map();   // ball → Map(mask → state id)
  const P = [ball], M = [start], parent = [-1], via = [-1], kids = dead ? [] : null;
  const look = (p, m) => { let s = seen.get(p); if (!s) seen.set(p, (s = new Map())); return s; };
  look(ball).set(start, 0);
  let goal = start === ix.full ? 0 : -1, goals = goal === 0 ? [0] : [];
  for (let i = 0; i < P.length && (dead || goal < 0); i++) {
    const out = ix.moves.get(P[i]), k = dead ? [] : null;
    for (let d = 0; d < 4; d++) {
      const mv = out[d];
      if (!mv) continue;
      const m = M[i] | mv.mask, s = look(mv.to);
      let j = s.get(m);
      if (j === undefined) {
        j = P.length;
        if (j >= cap) return { capped: true, states: j };
        s.set(m, j); P.push(mv.to); M.push(m); parent.push(i); via.push(d);
        if (m === ix.full) { goals.push(j); if (goal < 0) goal = j; }
      }
      if (k) k.push(j);
    }
    if (kids) kids.push(k);
  }
  const res = { moves: -1, states: P.length };
  if (goal >= 0) {
    const sol = [];
    for (let j = goal; parent[j] >= 0; j = parent[j]) sol.push(via[j]);
    res.moves = sol.length; res.solution = sol.reverse();
  }
  if (dead) {
    // alive: can still reach a full mask; walk the edges backwards from the goals
    const back = P.map(() => []);
    kids.forEach((k, i) => { for (const j of k) back[j].push(i); });
    const alive = new Uint8Array(P.length), q = [...goals];
    for (const g of goals) alive[g] = 1;
    while (q.length) for (const i of back[q.pop()]) if (!alive[i]) { alive[i] = 1; q.push(i); }
    let n = 0;
    for (const a of alive) if (!a) n++;
    res.dead = n; res.deadShare = n / P.length;
    // the first moves that are already a dead end (a trap right at the start)
    res.trapStarts = (kids[0] || []).filter((j) => !alive[j]).length;
  }
  return res;
}

// ---------- the generator ----------
export function rng(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One maze carved by rolling, cropped to what was dug (with a wall all round). w, h: the inside at most; steps: rolls.
export function carve(rand, { w, h, steps, maxLen = 99 }) {
  const W = w + 2, H = h + 2, wall = new Uint8Array(W * H).fill(1), sealed = new Uint8Array(W * H);
  const inside = (p) => { const x = p % W, y = (p / W) | 0; return x > 0 && y > 0 && x < W - 1 && y < H - 1; };
  let p = (1 + Math.floor(rand() * h)) * W + 1 + Math.floor(rand() * w);
  const start = p;
  wall[p] = 0;
  let last = -1;
  const rolls = [];
  for (let s = 0, tries = 0; s < steps && tries < steps * 8; tries++) {
    const d = Math.floor(rand() * 4);
    if (d === last) continue;
    const step = DIRS[d][1] * W + DIRS[d][0];
    // how far it may dig: to the edge or a sealed cell
    let n = 0;
    for (let q = p + step; inside(q) && !sealed[q]; q += step) n++;
    if (!n) continue;
    const long = rand() < 0.45 ? n : 1 + Math.floor(rand() * Math.min(n, maxLen));
    let q = p;
    for (let i = 0; i < long; i++) { q += step; wall[q] = 0; }
    while (!wall[q + step]) q += step;   // over cells dug before: it rolls on
    if (q === p) continue;
    if (inside(q + step)) sealed[q + step] = 1;
    p = q; last = d; s++;
    rolls.push(d);
  }
  // crop to the dug box
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < W * H; i++) if (!wall[i]) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const rows = [];
  for (let y = y0 - 1; y <= y1 + 1; y++) {
    let r = '';
    for (let x = x0 - 1; x <= x1 + 1; x++) { const i = y * W + x; r += i === start ? 'o' : wall[i] ? '#' : '.'; }
    rows.push(r);
  }
  return { rows, rolls };
}

// 2×2 squares of free cells (open rooms: a few make a maze lively, many make it a field)
export function rooms(lv) {
  let n = 0;
  for (let y = 0; y < lv.h - 1; y++) for (let x = 0; x < lv.w - 1; x++) {
    const p = y * lv.w + x;
    if (!lv.wall[p] && !lv.wall[p + 1] && !lv.wall[p + lv.w] && !lv.wall[p + lv.w + 1]) n++;
  }
  return n;
}

// The tiers: level numbers up to `to` get these. w, h — the inside at most (a phone upright: taller than wide);
// moves — the fewest moves to finish; free — free cells; dead — the share of dead states allowed (0: it can never
// get stuck, any swipes finish it sooner or later); rooms — 2×2 open squares at most.
export const TIERS = [
  { to: 8, w: 4, h: 5, steps: 4, moves: [3, 4], free: [6, 12], dead: 0, rooms: 0 },
  { to: 15, w: 5, h: 6, steps: 6, moves: [4, 6], free: [9, 18], dead: 0, rooms: 1 },
  { to: 25, w: 6, h: 7, steps: 8, moves: [5, 8], free: [14, 26], dead: 0, rooms: 2 },
  { to: 40, w: 7, h: 9, steps: 11, moves: [7, 10], free: [20, 36], dead: 0.3, rooms: 3 },
  { to: 60, w: 8, h: 10, steps: 14, moves: [9, 13], free: [28, 48], dead: 0.5, rooms: 4 },
  { to: 90, w: 9, h: 12, steps: 17, moves: [11, 16], free: [36, 62], dead: 0.7, rooms: 6 },
  { to: 200, w: 9, h: 13, steps: 21, moves: [13, 22], free: [44, 76], dead: 0.8, rooms: 8 },
  // past the made levels (generated as they come): at least as long as the last made ones
  { to: Infinity, w: 9, h: 13, steps: 26, moves: [16, 24], free: [48, 80], dead: 0.85, rooms: 8 },
];
export const tierOf = (n) => TIERS.find((t) => n <= t.to);

// A level that fits a tier, from a seed (the same seed — the same level). null if none came within `tries`.
export function generate(seed, tier, { tries = 400, cap = 150000 } = {}) {
  const rand = rng(seed);
  for (let i = 0; i < tries; i++) {
    const { rows } = carve(rand, tier);
    const lv = parse(rows);
    if (lv.free < tier.free[0] || lv.free > tier.free[1] || lv.w - 2 > tier.w || lv.h - 2 > tier.h) continue;
    if (lv.w - 2 < 3 || lv.h - 2 < 3) continue;
    if (rooms(lv) > tier.rooms) continue;
    const r = solve(lv, { cap, dead: true });
    if (r.capped || r.moves < tier.moves[0] || r.moves > tier.moves[1]) continue;
    if (r.deadShare > tier.dead) continue;
    return { rows, moves: r.moves, solution: r.solution, deadShare: r.deadShare, states: r.states };
  }
  return null;
}

// rows across ↔ down (a mirror over the diagonal: the same maze, the same fewest moves), for a screen on its side
export function transpose(rows) {
  const out = [];
  for (let x = 0; x < rows[0].length; x++) out.push(rows.map((r) => r[x]).join(''));
  return out;
}
