// The drawing: the maze from above with a little depth, the rolling ball, the paint that spreads behind it, and the
// celebration at the end. The rules are in core.js.
//
// - Cells are S device pixels. The walls are raised blocks seen a little from the front: the top face is lifted by
//   DEPTH and the front face shows under it, so a wall just below the ball hides the ball's foot. Only the walls next
//   to a free cell are drawn: the maze is a sculpted shape over the background, not a slab.
// - Floor, walls and paint are unions of cells drawn by quarters (`blob`): a quarter reaches its neighbour's edge when
//   the neighbour is there and is rounded off when it is not, so corridors are one smooth shape. The floor and the
//   walls do not change during a level: they are drawn once per level (and size) on canvases of their own and copied
//   each frame; the paint is drawn each frame (a cell grows from its middle when the ball passes, overshoots a little
//   and settles — the paint spreads).
// - Colours in OKLCH (kit-free helper below): every level has its own paint, and walls and background in a cool hue
//   that sets it off (warm dark backgrounds came out brown in Tower).
// - The end: a wave of light runs from the ball over the maze and turns the paint into a rainbow (the maze becomes a
//   picture), sparkles twinkle on it, fireworks go off over it, the ball hops.
// - Nothing in the background looks like a ball or paint: a gradient and two soft glows.
import { DIRS } from './core.js';

const TAU = Math.PI * 2;
const DEPTH = 0.2;        // the walls' lift, in cells
const BALL = 0.34;        // the ball's radius, in cells
const SPREAD = 0.3;       // seconds for a painted cell to spread to its full size
export const ROLL_CELL = 0.052, ROLL_MIN = 0.1;   // a roll: seconds per cell, and at least
const WIN_CARD = 2.3;     // seconds from the last cell to the card

// OKLCH → 'rgba(…)' (lightness 0..1, chroma ~0..0.3, hue in degrees); out-of-gamut channels are clipped
export function oklch(L, Cr, h, a = 1) {
  const hr = (h * Math.PI) / 180, A = Cr * Math.cos(hr), B = Cr * Math.sin(hr);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const f = (v) => { v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - 0.055; return Math.round(Math.max(0, Math.min(1, v)) * 255); };
  const r = f(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = f(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const b = f(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return `rgba(${r},${g},${b},${a})`;
}

// The paints, in an order where neighbours differ: [lightness, chroma, hue, the hue of the walls and background]
const PAINTS = [
  [0.68, 0.2, 28, 235],    // coral
  [0.76, 0.19, 140, 300],  // green
  [0.62, 0.21, 300, 215],  // violet
  [0.85, 0.17, 92, 275],   // sunflower
  [0.7, 0.15, 238, 330],   // sky
  [0.66, 0.24, 350, 245],  // magenta
  [0.74, 0.13, 192, 290],  // turquoise
  [0.75, 0.17, 58, 255],   // orange
  [0.58, 0.2, 266, 325],   // royal blue
  [0.72, 0.17, 160, 315],  // emerald
  [0.76, 0.14, 8, 250],    // pink
];
export function colorsOf(n) {
  const [L, C, h, wh] = PAINTS[(n - 1) % PAINTS.length];
  return {
    hue: h, wall: Math.min(330, Math.max(200, wh)),   // (cool: a dark warm background comes out brown)
    paint: oklch(L, C, h), deep: oklch(L - 0.13, C * 0.95, h + 4), light: oklch(Math.min(0.97, L + 0.13), C * 0.55, h - 6),
    ballHi: oklch(Math.min(0.98, L + 0.2), C * 0.4, h - 8), ballLo: oklch(L - 0.24, C * 0.85, h + 6),
    spark: oklch(0.95, 0.07, h),
  };
}

// the union of some cells, by quarters; inset(p) — how far in from the cell's edge (device px, may be < 0: grows
// past it), joined(p, q) — do two neighbouring cells join. One path of polygons all wound the same way.
function blob(ctx, cells, w, S, ox, oy, inset, joined, has) {
  ctx.beginPath();
  const h2 = S / 2;
  for (const p of cells) {
    const x = p % w, y = (p - x) / w, cx = ox + x * S + h2, cy = oy + y * S + h2, i = inset(p);
    if (i >= h2) continue;
    const r = Math.min(h2 - i, S * 0.32);
    for (let k = 0; k < 4; k++) {
      const sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1;
      const inX = x + sx >= 0 && x + sx < w;   // (p ± 1 must not wrap to the next row)
      const hn = inX && has(p + sx) && joined(p, p + sx), vn = has(p + sy * w) && joined(p, p + sy * w);
      const ex = hn ? h2 : h2 - i, ey = vn ? h2 : h2 - i;
      const pts = [cx, cy, cx + sx * ex, cy];
      if (hn && vn) {
        if (inX && has(p + sx + sy * w) && joined(p, p + sx + sy * w)) pts.push(cx + sx * h2, cy + sy * h2);
        else { const j = Math.max(0, i); pts.push(cx + sx * h2, cy + sy * (h2 - j), cx + sx * (h2 - j), cy + sy * (h2 - j), cx + sx * (h2 - j), cy + sy * h2); }
      } else if (!hn && !vn && r > 0) {
        // a rounded corner (a few segments: a polygon is easy to wind one way)
        const ax = cx + sx * (ex - r), ay = cy + sy * (ey - r);
        for (let s = 0; s <= 4; s++) { const a = (s / 4) * (Math.PI / 2); pts.push(ax + sx * r * Math.cos(a), ay + sy * r * Math.sin(a)); }
      } else pts.push(cx + sx * ex, cy + sy * ey);
      pts.push(cx, cy + sy * ey);
      // wind them all one way: quarters with sx·sy < 0 come out the other way round
      if (sx * sy > 0) { ctx.moveTo(pts[0], pts[1]); for (let j = 2; j < pts.length; j += 2) ctx.lineTo(pts[j], pts[j + 1]); }
      else { ctx.moveTo(pts[pts.length - 2], pts[pts.length - 1]); for (let j = pts.length - 4; j >= 0; j -= 2) ctx.lineTo(pts[j], pts[j + 1]); }
      ctx.closePath();
    }
  }
}

const HAND = new Path2D('M9 11.24V7.5C9 6.12 10.12 5 11.5 5S14 6.12 14 7.5v3.74c1.21-.81 2-2.18 2-3.74C16 5.01 13.99 3 11.5 3S7 5.01 7 7.5c0 1.56.79 2.93 2 3.74zm9.84 4.63l-4.54-2.26c-.17-.07-.35-.11-.54-.11H13v-6c0-.83-.67-1.5-1.5-1.5S10 6.67 10 7.5v10.74l-3.43-.72c-.08-.01-.15-.03-.24-.03-.31 0-.59.13-.79.33l-.79.8 4.94 4.94c.27.27.65.44 1.06.44h6.79c.75 0 1.33-.55 1.44-1.28l.75-5.27c.01-.07.02-.14.02-.2 0-.62-.38-1.16-.91-1.38z');
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2));   // out, a little past 1 and back

export function createView() {
  const L = { W: 1, H: 1, u: 1, S: 40, ox: 0, oy: 0, top: 0, bottom: 0 };
  let lv = null, col = colorsOf(1), back = null, bgKey = '';
  let floorCv = null, wallCv = null, layersKey = '';
  let paintAt = null, unpaint = [], walls = [], free = [];
  let anim = null;                 // the ball's move: { from, to, d, t0, dur, undo }
  let hit = null;                  // the last stop: { t0, d } — the squash
  let drops = [], rings = [], sparks = [], fireworks = [], wave = null;
  let lastT = 0;

  // pad: room kept free round the maze, CSS px (the top bar above, a margin below and at the sides)
  let side = 14;
  function layout(c, win, backCv, pad = { top: 74, bottom: 26, side: 14 }) {
    back = backCv;
    L.W = c.W; L.H = c.H; L.u = c.dpr;
    L.top = (win.insets.t + pad.top) * c.dpr; L.bottom = (win.insets.b + pad.bottom) * c.dpr; side = pad.side;
    fit();
    bgKey = '';
  }
  function fit() {
    if (!lv) return;
    const availW = L.W - side * L.u * 2, availH = L.H - L.top - L.bottom;
    L.S = Math.floor(Math.min(availW / lv.w, availH / (lv.h + DEPTH), 78 * L.u));
    L.ox = Math.round((L.W - lv.w * L.S) / 2);
    L.oy = Math.round(L.top + (availH - (lv.h + DEPTH) * L.S) / 2 + DEPTH * L.S);
  }
  const cx = (p) => L.ox + ((p % lv.w) + 0.5) * L.S;
  const cy = (p) => L.oy + (Math.floor(p / lv.w) + 0.5) * L.S;

  // a new level (or the same one again): everything painted so far shows at once
  function setLevel(game, n) {
    lv = game.lv; col = colorsOf(n);
    paintAt = new Float64Array(lv.w * lv.h).fill(-1e9);
    unpaint = []; drops = []; rings = []; sparks = []; fireworks = []; wave = null; anim = null; hit = null;
    free = []; walls = [];
    const near = (p) => { const x = p % lv.w, y = (p - x) / lv.w; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < lv.w && Y < lv.h && !lv.wall[Y * lv.w + X]) return true; } return false; };
    for (let p = 0; p < lv.w * lv.h; p++) { if (!lv.wall[p]) free.push(p); else if (near(p)) walls.push(p); }
    layersKey = ''; bgKey = '';
    fit();
    snapCamera();
  }

  function paintBack() {
    const key = `${col.wall}|${back.W}x${back.H}`;
    if (key === bgKey) return;
    bgKey = key;
    const ctx = back.ctx, W = back.W, H = back.H, hue = col.wall;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, oklch(0.5, 0.1, hue - 15));
    g.addColorStop(0.55, oklch(0.36, 0.1, hue + 8));
    g.addColorStop(1, oklch(0.22, 0.08, hue + 25));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const glow = (x, y, r, c) => { const rg = ctx.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, c); rg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = rg; ctx.fillRect(x - r, y - r, r * 2, r * 2); };
    const m = Math.max(W, H);
    glow(W * 0.1, H * 0.08, m * 0.5, oklch(0.78, 0.1, hue - 50, 0.35));
    glow(W * 0.95, H * 0.7, m * 0.5, oklch(0.6, 0.14, hue + 40, 0.3));
    const v = ctx.createRadialGradient(W / 2, H * 0.45, m * 0.3, W / 2, H * 0.45, m * 0.85);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,14,.32)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }

  // the floor and the walls, once per level and size
  function layers() {
    const key = `${lv.rows.join('/')}|${L.W}x${L.H}|${L.S}|${col.wall}`;
    if (key === layersKey) return;
    layersKey = key;
    const mk = (cv) => { cv = cv || document.createElement('canvas'); cv.width = L.W; cv.height = L.H; const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, L.W, L.H); return [cv, ctx]; };
    const S = L.S, w = lv.w, hue = col.wall, e = DEPTH * S;
    const isFree = (p) => p >= 0 && p < w * lv.h && !lv.wall[p];
    const isWall = (p) => p >= 0 && p < w * lv.h && !!lv.wall[p] && walls.includes(p);
    const all = () => true;
    let ctx;
    // the floor: soft cream with a hint of the hue, lighter at the top, faint tile seams
    [floorCv, ctx] = mk(floorCv);
    blob(ctx, free, w, S, L.ox, L.oy, () => -1, all, isFree);
    const fg = ctx.createLinearGradient(0, L.oy, 0, L.oy + lv.h * S);
    fg.addColorStop(0, oklch(0.97, 0.012, hue)); fg.addColorStop(1, oklch(0.9, 0.02, hue));
    ctx.fillStyle = fg; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = oklch(0.6, 0.04, hue, 0.12); ctx.lineWidth = Math.max(1, S * 0.025);
    ctx.beginPath();
    for (let x = 1; x < w; x++) { ctx.moveTo(L.ox + x * S, L.oy); ctx.lineTo(L.ox + x * S, L.oy + lv.h * S); }
    for (let y = 1; y < lv.h; y++) { ctx.moveTo(L.ox, L.oy + y * S); ctx.lineTo(L.ox + w * S, L.oy + y * S); }
    ctx.stroke();
    ctx.restore();
    // the walls: the shadow they cast on the floor (light from the upper left), the front face, then the top face:
    // a light bevel along its edge, a glossy body, a soft sheen at the upper left
    [wallCv, ctx] = mk(wallCv);
    const wallSet = new Set(walls), hasW = (p) => wallSet.has(p);
    ctx.save();
    ctx.shadowColor = oklch(0.18, 0.06, hue, 0.55); ctx.shadowBlur = S * 0.3; ctx.shadowOffsetX = S * 0.1; ctx.shadowOffsetY = S * 0.16;
    blob(ctx, walls, w, S, L.ox, L.oy, () => 0, all, hasW);
    ctx.fillStyle = oklch(0.4, 0.1, hue); ctx.fill();
    ctx.restore();
    const front = ctx.createLinearGradient(0, L.oy - e, 0, L.oy + lv.h * S);
    front.addColorStop(0, oklch(0.47, 0.12, hue + 4)); front.addColorStop(1, oklch(0.36, 0.11, hue + 10));
    ctx.fillStyle = front; ctx.fill();
    blob(ctx, walls, w, S, L.ox, L.oy - e, () => 0, all, hasW);
    ctx.fillStyle = oklch(0.9, 0.06, hue - 10); ctx.fill();
    blob(ctx, walls, w, S, L.ox + S * 0.025, L.oy - e + S * 0.045, () => S * 0.055, all, hasW);
    const top = ctx.createLinearGradient(L.ox, L.oy - e, L.ox + w * S * 0.6, L.oy + lv.h * S);
    top.addColorStop(0, oklch(0.76, 0.1, hue - 14)); top.addColorStop(1, oklch(0.6, 0.13, hue + 4));
    ctx.fillStyle = top; ctx.fill();
    ctx.save(); ctx.clip();
    const sheen = ctx.createRadialGradient(L.ox, L.oy - e, 0, L.ox, L.oy - e, Math.max(w, lv.h) * S * 0.9);
    sheen.addColorStop(0, 'rgba(255,255,255,.28)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen; ctx.fillRect(0, 0, L.W, L.H);
    ctx.restore();
    void isWall;
  }

  // ---------- what happens ----------
  function rollTime(n) { return Math.max(ROLL_MIN, n * ROLL_CELL); }
  function onMove(m, time) {
    const dur = rollTime(m.path.length);
    anim = { from: m.from, to: m.to, d: m.d, t0: time, dur, undo: false };
    m.path.forEach((q, i) => { if (m.fresh.includes(q)) paintAt[q] = time + ((i + 0.6) / m.path.length) * dur; });
    return dur;
  }
  function onStop(m, time) {
    hit = { t0: time, d: m.d };
    // a splash against the wall: drops fly back and to the sides
    const [dx, dy] = DIRS[m.d], x = cx(m.to) + dx * L.S * BALL, y = cy(m.to) + dy * L.S * BALL;
    const n = 6 + Math.min(6, m.path.length);
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(-dy, -dx) + (Math.random() - 0.5) * 2.6, v = L.S * (1.2 + Math.random() * 2.2);
      drops.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t0: time, life: 0.35 + Math.random() * 0.25, r: L.S * (0.04 + Math.random() * 0.06) });
    }
    rings.push({ x, y, t0: time, light: false });
  }
  function onUndo(m, time) {
    anim = { from: m.to, to: m.from, d: (m.d + 2) % 4, t0: time, dur: Math.min(0.22, rollTime(m.path.length)), undo: true };
    for (const q of m.fresh) { unpaint.push({ p: q, t0: time }); paintAt[q] = -1e9; }
    hit = null;
  }
  function moving(time) { return !!anim && time < anim.t0 + anim.dur; }
  // the end: the wave from the ball (by steps through the maze), then fireworks
  function win(game, time) {
    const dist = new Map([[game.ball, 0]]), q = [game.ball];
    for (let i = 0; i < q.length; i++) for (const [dx, dy] of DIRS) {
      const r = q[i] + dy * lv.w + dx;
      if (!lv.wall[r] && !dist.has(r)) { dist.set(r, dist.get(q[i]) + 1); q.push(r); }
    }
    const far = Math.max(...dist.values());
    const step = Math.min(0.06, 0.9 / Math.max(1, far));
    wave = { t0: time, dist, step, far };
    // (on the screen, not on the board: over the top half, where the card will not be)
    for (let k = 0; k < 7; k++) {
      const at = time + 0.4 + k * 0.26 + Math.random() * 0.1, side = k % 2 ? 1 : -1;
      fireworks.push({ at, x: L.W * (0.5 + side * (0.08 + Math.random() * 0.3)), y: L.H * (0.12 + Math.random() * 0.33), hue: (col.hue + k * 67) % 360, parts: null, popped: false });
    }
    return WIN_CARD;
  }
  // new bursts that went off in this frame (the client plays their sound)
  function popped(time) {
    let n = 0;
    for (const f of fireworks) if (!f.popped && time >= f.at) { f.popped = true; n++; }
    return n;
  }
  function busy(time) { return moving(time) || drops.length || rings.length || unpaint.length || fireworks.length || sparks.length || (!!wave && !wave.done) || (hit && time - hit.t0 < 0.5) || camMoving || anyFresh(time); }
  function anyFresh(time) { if (!paintAt) return false; for (const p of free) if (time - paintAt[p] < SPREAD + 0.1 && paintAt[p] > -1e8) return true; return false; }

  // ---------- a frame ----------
  // The camera: at the end of a level the board moves up and shrinks to stand above the card (lift: the card's
  // height, CSS px), so the finished picture is seen whole.
  const cam = { z: 1, x: 0, y: 0 };
  function camera(lift, dt) {
    let z = 1, x = 0, y = 0;
    if (lift) {
      const top = L.top - 50 * L.u, room = L.H - top - lift * L.u - 10 * L.u, bh = (lv.h + DEPTH) * L.S, by = L.oy - DEPTH * L.S;
      z = Math.max(0.35, Math.min(1, room / bh));
      x = L.W / 2 - z * L.W / 2;
      y = top + (room - bh * z) / 2 - z * by;
    }
    const k = 1 - Math.exp(-dt * 6);
    cam.z += (z - cam.z) * k; cam.x += (x - cam.x) * k; cam.y += (y - cam.y) * k;
    if (Math.abs(cam.z - z) < 1e-3 && Math.abs(cam.y - y) < 0.5) { cam.z = z; cam.x = x; cam.y = y; }
    return cam.z !== z || cam.y !== y;
  }

  // ---------- a frame ----------
  function draw(c, game, o) {
    const { ctx } = c, time = o.time, dt = Math.min(0.05, Math.max(0, time - lastT));
    lastT = time;
    if (!lv || game.lv !== lv) return;
    paintBack();
    layers();
    camMoving = camera(o.lift || 0, dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, L.W, L.H);
    ctx.setTransform(cam.z, 0, 0, cam.z, cam.x, cam.y);
    ctx.drawImage(floorCv, 0, 0);
    drawPaint(ctx, game, time);
    drawHint(ctx, game, o.hint, time, false);
    drawBall(ctx, game, time);
    ctx.drawImage(wallCv, 0, 0);
    drawHint(ctx, game, o.hint, time, true);
    effects(ctx, time, dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawFireworks(ctx, time);
    if (o.dim) { ctx.fillStyle = `rgba(10,8,30,${o.dim})`; ctx.fillRect(0, 0, L.W, L.H); }
  }
  let camMoving = false;
  function snapCamera() { cam.z = 1; cam.x = 0; cam.y = 0; }

  function grownOf(p, time) {   // 0..~1.08: how far the paint of a cell has spread
    const t = (time - paintAt[p]) / SPREAD;
    return t >= 1 ? 1 : ease(t);
  }
  function drawPaint(ctx, game, time) {
    const S = L.S, w = lv.w, painted = game.painted;
    const g = new Float32Array(w * lv.h);
    const cells = [];
    for (const p of free) if (painted[p] && time >= paintAt[p]) { g[p] = grownOf(p, time); cells.push(p); }
    // a wave of light at the end swells the cells it passes
    let pulse = null;
    if (wave) {
      pulse = (p) => { const d = wave.dist.get(p) ?? 0, t = (time - wave.t0 - d * wave.step) / 0.35; return t > 0 && t < 1 ? Math.sin(t * Math.PI) : 0; };
    }
    const base = S * 0.05;
    const inset = (p) => { const k = g[p]; let i = S / 2 - (S / 2 - base) * k; if (pulse) i -= pulse(p) * S * 0.12; return i; };
    const joined = (p, q) => g[p] > 0.3 && g[q] > 0.3 && painted[q];
    const has = (p) => p >= 0 && p < g.length && g[p] > 0;
    // cells un-painting after an undo shrink away
    unpaint = unpaint.filter((u) => time - u.t0 < 0.25);
    if (unpaint.length) {
      const ug = new Map(unpaint.map((u) => [u.p, 1 - (time - u.t0) / 0.25]));
      blob(ctx, [...ug.keys()], w, S, L.ox, L.oy, (p) => S / 2 - (S / 2 - base) * ug.get(p), () => false, (p) => ug.has(p));
      ctx.fillStyle = col.paint; ctx.globalAlpha = 0.8; ctx.fill(); ctx.globalAlpha = 1;
    }
    if (!cells.length) return;
    // the paint: a deeper rim, the body, a wet gloss toward the top
    blob(ctx, cells, w, S, L.ox, L.oy, inset, joined, has);
    ctx.fillStyle = col.deep; ctx.fill();
    blob(ctx, cells, w, S, L.ox, L.oy - S * 0.03, (p) => inset(p) + S * 0.06, joined, has);
    const pg = ctx.createLinearGradient(0, L.oy, 0, L.oy + lv.h * S);
    pg.addColorStop(0, col.light); pg.addColorStop(0.35, col.paint); pg.addColorStop(1, col.paint);
    ctx.fillStyle = pg; ctx.fill();
    // wet gloss: a thin light streak along the middle of each run
    blob(ctx, cells, w, S, L.ox - S * 0.05, L.oy - S * 0.09, (p) => inset(p) + S * 0.3, joined, has);
    ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fill();
    // the rainbow the wave leaves behind: the finished maze as a picture
    if (wave) {
      const shown = cells.filter((p) => time - wave.t0 - (wave.dist.get(p) ?? 0) * wave.step > 0.12);
      if (shown.length) {
        const sh = new Set(shown);
        blob(ctx, shown, w, S, L.ox, L.oy - S * 0.03, (p) => inset(p) + S * 0.06, (p, q) => sh.has(q), (p) => sh.has(p));
        const rg = ctx.createLinearGradient(L.ox, L.oy, L.ox + w * S, L.oy + lv.h * S);
        for (let k = 0; k <= 6; k++) rg.addColorStop(k / 6, oklch(0.78, 0.16, col.hue + k * 55));
        ctx.globalAlpha = Math.min(1, (time - wave.t0) / 0.6);
        ctx.fillStyle = rg; ctx.fill();
        ctx.globalAlpha = 1;
        // sparkles that twinkle on it
        if (!wave.done && sparks.length < 18 && Math.random() < 0.5) {
          const p = shown[Math.floor(Math.random() * shown.length)];
          sparks.push({ x: cx(p) + (Math.random() - 0.5) * S * 0.6, y: cy(p) + (Math.random() - 0.5) * S * 0.6, t0: time, life: 0.6 + Math.random() * 0.5, r: S * (0.12 + Math.random() * 0.12) });
        }
      }
      if (time - wave.t0 > wave.far * wave.step + 2.5) wave.done = true;
    }
  }

  // the ball's place now (in cells, fractional) and how fast it goes
  function ballAt(game, time) {
    if (anim && time < anim.t0 + anim.dur) {
      const t = (time - anim.t0) / anim.dur, k = anim.undo ? 1 - (1 - t) * (1 - t) : t * (0.7 + 0.3 * t);
      const fx = anim.from % lv.w, fy = Math.floor(anim.from / lv.w), tx = anim.to % lv.w, ty = Math.floor(anim.to / lv.w);
      return { x: fx + (tx - fx) * k, y: fy + (ty - fy) * k, moving: true };
    }
    return { x: game.ball % lv.w, y: Math.floor(game.ball / lv.w), moving: false };
  }
  function drawBall(ctx, game, time) {
    const S = L.S, b = ballAt(game, time), R = S * BALL;
    let x = L.ox + (b.x + 0.5) * S, y = L.oy + (b.y + 0.5) * S;
    // squash and stretch: long along the roll, flat against the wall it hit (a spring), a hop at the end
    let sx = 1, sy = 1, lift = 0;
    if (b.moving) { const along = 1.14, across = 0.9; if (anim.d % 2 === 0) { sx = along; sy = across; } else { sx = across; sy = along; } }
    else if (hit) {
      const t = time - hit.t0;
      if (t < 0.45) {
        const k = Math.exp(-t * 9) * Math.cos(t * 30) * 0.22;
        if (hit.d % 2 === 0) { sx = 1 - k; sy = 1 + k * 0.8; } else { sy = 1 - k; sx = 1 + k * 0.8; }
        x += DIRS[hit.d][0] * k * R * 0.5; y += DIRS[hit.d][1] * k * R * 0.5;
      }
    }
    if (wave) { const t = time - wave.t0; if (t < 1.6) lift = Math.abs(Math.sin(t * 7)) * Math.exp(-t * 1.6) * S * 0.45; }
    // the shadow on the floor
    ctx.fillStyle = 'rgba(20,10,40,.34)';
    ctx.beginPath(); ctx.ellipse(x + R * 0.22, y + R * 0.6, R * sx * (0.95 - lift / S * 0.5), R * 0.42 * sy, 0, 0, TAU); ctx.fill();
    y -= lift;
    ctx.save();
    ctx.translate(x, y); ctx.scale(sx, sy);
    const g = ctx.createRadialGradient(-R * 0.35, -R * 0.45, R * 0.1, 0, 0, R * 1.05);
    g.addColorStop(0, col.ballHi); g.addColorStop(0.45, col.paint); g.addColorStop(1, col.ballLo);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.lineWidth = Math.max(1.5, S * 0.05); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
    ctx.lineWidth = Math.max(1, S * 0.025); ctx.strokeStyle = 'rgba(30,10,40,.45)';
    ctx.beginPath(); ctx.arc(0, 0, R + Math.max(1.5, S * 0.05), 0, TAU); ctx.stroke();
    // the gloss: a soft light and a sharp glint
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.ellipse(-R * 0.32, -R * 0.4, R * 0.42, R * 0.26, -0.6, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.beginPath(); ctx.ellipse(-R * 0.42, -R * 0.48, R * 0.14, R * 0.09, -0.6, 0, TAU); ctx.fill();
    ctx.restore();
    // a drip now and then while it rolls
    if (b.moving && !anim.undo && Math.random() < 0.35) {
      const [dx, dy] = DIRS[anim.d];
      drops.push({ x: x - dx * R * 0.8 + (Math.random() - 0.5) * R, y: y - dy * R * 0.8 + (Math.random() - 0.5) * R, vx: -dx * S * 0.6 + (Math.random() - 0.5) * S, vy: -dy * S * 0.6 + (Math.random() - 0.5) * S, t0: time, life: 0.25, r: S * 0.04 });
    }
  }

  // The hint: the way the ball will go (light dots running to the stop) and a finger swiping that way.
  function drawHint(ctx, game, hint, time, over) {
    if (!hint || moving(time)) return;
    const S = L.S, from = game.ball, to = hint.to, [dx, dy] = DIRS[hint.d];
    const x0 = cx(from), y0 = cy(from), x1 = cx(to), y1 = cy(to), len = Math.hypot(x1 - x0, y1 - y0) / S;
    if (!over) {
      const n = Math.max(1, Math.round(len * 2)), ph = (time * 1.6) % 1;
      for (let i = 1; i <= n; i++) {
        const k = i / n, a = 0.25 + 0.6 * Math.max(0, Math.cos((k - ph) * TAU) * 0.5 + 0.5);
        ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        ctx.beginPath(); ctx.arc(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, S * 0.09, 0, TAU); ctx.fill();
      }
      return;
    }
    // the finger: from the ball along the way, pressing at the start
    const ph = (time % 1.4) / 1.4, k = ph < 0.15 ? 0 : ph > 0.75 ? 1 : (ph - 0.15) / 0.6, a = ph > 0.85 ? (1 - ph) / 0.15 : ph < 0.08 ? ph / 0.08 : 1;
    const reach = Math.min(2.2, len) * S;
    const fx = x0 + dx * reach * k + S * 0.15, fy = y0 + dy * reach * k + S * 0.25;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(fx, fy); ctx.scale(S / 18, S / 18); ctx.translate(-11.5, -4);
    ctx.fillStyle = 'rgba(10,6,30,.35)'; ctx.translate(0.6, 0.8); ctx.fill(HAND); ctx.translate(-0.6, -0.8);
    ctx.fillStyle = '#fff'; ctx.fill(HAND);
    ctx.restore();
  }

  function effects(ctx, time, dt) {
    const S = L.S;
    // drops of paint: fly, slow, shrink
    drops = drops.filter((d) => time - d.t0 < d.life);
    if (drops.length) {
      ctx.fillStyle = col.paint;
      ctx.beginPath();
      for (const d of drops) {
        const t = time - d.t0, k = 1 - t / d.life, drag = Math.exp(-t * 6);
        const x = d.x + d.vx * (1 - drag) / 6, y = d.y + d.vy * (1 - drag) / 6;
        ctx.moveTo(x + d.r * k, y); ctx.arc(x, y, d.r * (0.4 + 0.6 * k), 0, TAU);
      }
      ctx.fill();
    }
    rings = rings.filter((r) => time - r.t0 < 0.35);
    for (const r of rings) {
      const t = (time - r.t0) / 0.35;
      ctx.strokeStyle = col.light; ctx.globalAlpha = 1 - t; ctx.lineWidth = S * 0.08 * (1 - t);
      ctx.beginPath(); ctx.arc(r.x, r.y, S * (0.15 + t * 0.6), 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    sparks = sparks.filter((s) => time - s.t0 < s.life);
    for (const s of sparks) {
      const t = (time - s.t0) / s.life, k = Math.sin(t * Math.PI), r = s.r * k;
      ctx.fillStyle = `rgba(255,255,255,${(0.95 * k).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y - r); ctx.quadraticCurveTo(s.x, s.y, s.x + r, s.y); ctx.quadraticCurveTo(s.x, s.y, s.x, s.y + r);
      ctx.quadraticCurveTo(s.x, s.y, s.x - r, s.y); ctx.quadraticCurveTo(s.x, s.y, s.x, s.y - r);
      ctx.fill();
    }
    void dt;
  }

  // fireworks, on the screen (not moved by the camera): a flash, then sparks that fall and fade with short tails
  function drawFireworks(ctx, time) {
    const F = Math.min(L.W, L.H) * 0.1;
    for (const f of fireworks) {
      if (time < f.at) continue;
      if (!f.parts) {
        f.parts = [];
        const n = 48;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + Math.random() * 0.2, v = F * (3.4 + Math.random() * 2);
          f.parts.push({ vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: oklch(0.82, 0.17, f.hue + (i % 3) * 40) });
        }
      }
      const t = time - f.at;
      if (t < 0.12) {
        const r = F * (0.4 + t * 8);
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
        g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.fillRect(f.x - r, f.y - r, r * 2, r * 2);
      }
      const a = Math.max(0, 1 - t / 1.3);
      ctx.lineCap = 'round';
      for (const p of f.parts) {
        const pos = (tt) => { const drag = (1 - Math.exp(-tt * 2.6)) / 2.6; return [f.x + p.vx * drag, f.y + p.vy * drag + F * 1.4 * tt * tt]; };
        const [x, y] = pos(t), [px, py] = pos(Math.max(0, t - 0.08));
        ctx.strokeStyle = p.c; ctx.globalAlpha = a; ctx.lineWidth = F * 0.13 * (0.5 + a * 0.5);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, F * 0.06 * a, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (t > 1.3) f.done = true;
    }
    fireworks = fireworks.filter((f) => !f.done);
  }

  // a cell's centre on the page, in CSS px (for the checks)
  function cellOnPage(p) { return { x: cx(p) / L.u, y: cy(p) / L.u, s: L.S / L.u }; }
  function boardBox() { return { x: L.ox / L.u, y: (L.oy - DEPTH * L.S) / L.u, w: lv.w * L.S / L.u, h: (lv.h + DEPTH) * L.S / L.u }; }

  return { L, layout, setLevel, onMove, onStop, onUndo, moving, win, popped, busy, draw, cellOnPage, boardBox, colors: () => col, camZ: () => cam.z };
}
