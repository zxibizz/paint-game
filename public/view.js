// The drawing: a deep papercut (the sheets are cut in paper.js). The maze is sunk through a stack of paper: a cream
// board on top, two coloured steps under it, a dark floor at the bottom; the paint is one more bright sheet on the
// floor, and the ball a disc of paper rings. The rules are in core.js.
//
// - Cells are S device pixels. What does not change during a level (the floor with its dots; the board and its steps)
//   is painted once per level and size on canvases of its own and copied each frame.
// - The paint is one outline of all the painted cells plus the strip the ball is laying right now, so it follows the
//   ball without steps; an undo rolls the strip back up. Its sides lie under the walls, only its ends are seen.
// - Every level has its own paint, every ten levels their own world (backdrop, steps, floor).
// - The end: sheets of many colours open from the ball over the painted maze, paper confetti goes off over it, the
//   ball hops.
import { DIRS } from './core.js';
import { TAU, CREAM, PAINTS, WORLDS, WORLD, canvas, mix, grain, sheet, circle, loops, shape, backdrop, ballSprite, shadowSprite } from './paper.js';

const BALL = 0.42;        // the ball's radius, in cells
const EDGE = 0.1;         // the paint's edge, in cells from the cell's (the lowest step covers it)
export const ROLL_CELL = 0.052, ROLL_MIN = 0.1;   // a roll: seconds per cell, and at least
const WIN_CARD = 2.3;     // seconds from the last cell to the card
const OPEN = 0.9;         // seconds for the colours to open over the whole maze at the end
const PARTY = ['#ff5a4e', '#ff9433', '#ffc52e', '#8fd14a', '#35cdb4', '#55bdf5', '#b98af0'];

export function colorsOf(n) {
  const paint = PAINTS[(n - 1) % PAINTS.length], i = PARTY.indexOf(paint);
  return { paint, light: mix(paint, '#ffffff', 0.62), world: WORLDS[Math.floor((n - 1) / WORLD) % WORLDS.length], first: Math.max(0, i) };
}

const HAND = new Path2D('M9 11.24V7.5C9 6.12 10.12 5 11.5 5S14 6.12 14 7.5v3.74c1.21-.81 2-2.18 2-3.74C16 5.01 13.99 3 11.5 3S7 5.01 7 7.5c0 1.56.79 2.93 2 3.74zm9.84 4.63l-4.54-2.26c-.17-.07-.35-.11-.54-.11H13v-6c0-.83-.67-1.5-1.5-1.5S10 6.67 10 7.5v10.74l-3.43-.72c-.08-.01-.15-.03-.24-.03-.31 0-.59.13-.79.33l-.79.8 4.94 4.94c.27.27.65.44 1.06.44h6.79c.75 0 1.33-.55 1.44-1.28l.75-5.27c.01-.07.02-.14.02-.2 0-.62-.38-1.16-.91-1.38z');

export function createView() {
  const L = { W: 1, H: 1, u: 1, S: 40, ox: 0, oy: 0, top: 0, bottom: 0 };
  let lv = null, col = colorsOf(1), back = null, backKey = '';
  let floorCv = null, wallCv = null, partyCv = null, partyDrawn = false, layersKey = '', ball = null, ballShadow = null, ballKey = '', grainOf = null;
  let painted = null, paintKey = '';   // the outline of the cells painted before the strip of now
  let anim = null;                 // the ball's move: { from, to, d, t0, dur, undo, start, fresh }
  let hit = null;                  // the last stop: { t0, d, len } — the squash
  let scraps = [], bursts = [], wave = null, lastT = 0, camMoving = false, midRoll = false;   // midRoll: the last frame drawn was of a roll (one more is due)

  // pad: room kept free round the maze, CSS px (the top bar above, a margin below and at the sides)
  const PAD = { top: 74, bottom: 26, left: 14, right: 14 };
  let insets = { t: 0, b: 0 }, pad = PAD;
  function layout(c, win, backCv, p = pad) {
    back = backCv; insets = win.insets; pad = p;
    L.W = c.W; L.H = c.H; L.u = c.dpr;
    fit();
    backKey = layersKey = ballKey = paintKey = '';
    grainOf = null;
  }
  // other room for the maze on the same screen (the home screen's demo); null: the usual one
  function room(p) {
    p = p || PAD;
    pad = p; fit();
  }
  function fit() {
    L.top = (insets.t + pad.top) * L.u; L.bottom = (insets.b + pad.bottom) * L.u;
    if (!lv) return;
    const availW = L.W - (pad.left + pad.right) * L.u, availH = L.H - L.top - L.bottom;
    L.S = Math.max(4, Math.floor(Math.min(availW / lv.w, availH / lv.h, 78 * L.u)));
    L.ox = Math.round(pad.left * L.u + (availW - lv.w * L.S) / 2);
    L.oy = Math.round(L.top + (availH - lv.h * L.S) / 2);
  }
  const cx = (p) => L.ox + ((p % lv.w) + 0.5) * L.S;
  const cy = (p) => L.oy + (Math.floor(p / lv.w) + 0.5) * L.S;
  const inside = (x, y) => x >= 0 && y >= 0 && x < lv.w && y < lv.h;
  const isFree = (x, y) => inside(x, y) && !lv.wall[y * lv.w + x];
  // the board: the free cells and the walls next to one
  function solid(x, y) {
    if (!inside(x, y)) return false;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (isFree(x + i, y + j)) return true;
    return false;
  }

  // a new level (or the same one again); world: the level whose world it is shown in, if not its own
  function setLevel(game, n, world = n) {
    lv = game.lv; col = { ...colorsOf(n), world: colorsOf(world).world };
    scraps = []; bursts = []; wave = null; anim = null; hit = null; partyDrawn = false;
    layersKey = paintKey = '';
    fit();
    snapCamera();
  }

  function paintBack() {
    const key = `${WORLDS.indexOf(col.world)}|${back.W}x${back.H}`;
    if (key === backKey) return;
    backKey = key;
    back.ctx.setTransform(1, 0, 0, 1, 0, 0);
    backdrop(back.ctx, back.W, back.H, L.u, col.world.back);
  }

  // the floor and the board, once per level and size
  function layers() {
    const key = `${lv.rows.join('/')}|${L.W}x${L.H}|${L.S}|${L.ox}|${L.oy}|${WORLDS.indexOf(col.world)}`;
    if (key === layersKey) return;
    layersKey = key; partyDrawn = false;
    const mk = (cv) => { cv = cv || canvas(1, 1); cv.width = L.W; cv.height = L.H; return [cv, cv.getContext('2d')]; };
    const { S, ox, oy, u } = L, k = S / 37, T = col.world, free = loops(isFree, lv.w, lv.h);
    const all = shape(loops(solid, lv.w, lv.h), S, ox, oy, S * 0.5, -k);
    let ctx;
    // the floor in the board's hole, a dot in every cell still to paint; the board's own shadow on the backdrop
    [floorCv, ctx] = mk(floorCv);
    sheet(ctx, all, T.walls[0], 9 * k, u, { a: 0.45 });
    ctx.save();
    ctx.clip(shape(free, S, ox, oy, S * 0.4));
    ctx.fillStyle = T.floor; ctx.fillRect(0, 0, L.W, L.H);
    ctx.fillStyle = grain(ctx, u); ctx.fillRect(0, 0, L.W, L.H);
    ctx.fillStyle = T.dot;
    for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) if (isFree(x, y)) ctx.fill(circle(ox + (x + 0.5) * S, oy + (y + 0.5) * S, S * 0.065));
    ctx.restore();
    // the steps from the lowest up: each sheet cut a little wider than the one under it
    [wallCv, ctx] = mk(wallCv);
    ctx.clip(all);
    for (let i = T.walls.length - 1; i >= 0; i--) {
      const P = new Path2D(all);
      P.addPath(shape(free, S, ox, oy, S * 0.38, S * 0.075 * i));
      sheet(ctx, P, T.walls[i], 1.8 * k, u, { rule: 'evenodd', a: 0.2 });
    }
  }
  function sprites() {
    const key = `${L.S}|${col.paint}`;
    if (key === ballKey) return;
    ballKey = key;
    ball = ballSprite(L.S * BALL, col.paint, L.u);
    ballShadow = shadowSprite(L.S * BALL);
  }

  // ---------- what happens ----------
  function rollTime(n) { return Math.max(ROLL_MIN, n * ROLL_CELL); }
  function onMove(m, time) {
    const dur = rollTime(m.path.length);
    anim = { from: m.from, to: m.to, d: m.d, t0: time, dur, undo: false, start: m.from, fresh: new Set(m.fresh) };
    hit = null;
    return dur;
  }
  function onStop(m, time) {
    hit = { t0: time, d: m.d, len: m.path.length };
    // scraps of the paint's paper fly back from the wall and to the sides
    const [dx, dy] = DIRS[m.d], x = cx(m.to) + dx * L.S * BALL, y = cy(m.to) + dy * L.S * BALL, n = 5 + Math.min(6, m.path.length);
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(-dy, -dx) + (Math.random() - 0.5) * 2.6, v = L.S * (4 + Math.random() * 7);
      scraps.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t0: time, life: 0.35 + Math.random() * 0.25, r: L.S * (0.07 + Math.random() * 0.07), a: Math.random() * TAU, w: (Math.random() - 0.5) * 16, c: i % 3 ? col.paint : col.light });
    }
  }
  function onUndo(m, time) {
    anim = { from: m.to, to: m.from, d: (m.d + 2) % 4, t0: time, dur: Math.min(0.22, rollTime(m.path.length)), undo: true, start: m.from, fresh: new Set(m.fresh) };
    hit = null;
  }
  const moving = (time) => !!anim && time < anim.t0 + anim.dur;
  // the end: the colours open from the ball, then confetti
  function win(game, time) {
    wave = { t0: time, ball: game.ball, done: false };
    // (on the screen, not on the board: over the top half, where the card will not be)
    for (let k = 0; k < 7; k++) {
      const at = time + 0.4 + k * 0.26 + Math.random() * 0.1, s = k % 2 ? 1 : -1;
      bursts.push({ at, x: 0.5 + s * (0.08 + Math.random() * 0.3), y: 0.12 + Math.random() * 0.33, parts: null, popped: false });
    }
    return WIN_CARD;
  }
  // new bursts that went off in this frame (the client plays their sound)
  function popped(time) {
    let n = 0;
    for (const f of bursts) if (!f.popped && time >= f.at) { f.popped = true; n++; }
    return n;
  }
  function busy(time) { return moving(time) || midRoll || scraps.length > 0 || bursts.length > 0 || (!!wave && !wave.done) || (!!hit && time - hit.t0 < 0.5) || camMoving; }

  // The camera: at the end of a level the board moves up and shrinks to stand above the card (lift: the card's
  // height, CSS px), so the finished picture is seen whole.
  const cam = { z: 1, x: 0, y: 0 };
  function snapCamera() { cam.z = 1; cam.x = 0; cam.y = 0; }
  function camera(lift, dt) {
    let z = 1, x = 0, y = 0;
    if (lift) {
      const top = L.top - 50 * L.u, space = L.H - top - lift * L.u - 10 * L.u, bh = lv.h * L.S;
      z = Math.max(0.35, Math.min(1, space / bh));
      x = L.W / 2 - z * L.W / 2;
      y = top + (space - bh * z) / 2 - z * L.oy;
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
    paintBack(); layers(); sprites();
    camMoving = camera(o.lift || 0, dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, L.W, L.H);
    ctx.setTransform(cam.z, 0, 0, cam.z, cam.x, cam.y);
    ctx.drawImage(floorCv, 0, 0);
    const b = ballAt(game, time);
    midRoll = b.moving;
    drawPaint(ctx, game, b, time);
    ctx.drawImage(wallCv, 0, 0);
    drawHint(ctx, game, o.hint, time, false);
    drawScraps(ctx, time);
    drawBall(ctx, b, time);
    drawHint(ctx, game, o.hint, time, true);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawConfetti(ctx, time);
  }

  // the ball's place now, in device pixels
  function ballAt(game, time) {
    if (!moving(time)) return { x: cx(game.ball), y: cy(game.ball), moving: false };
    const t = Math.max(0, (time - anim.t0) / anim.dur), k = anim.undo ? 1 - (1 - t) * (1 - t) : t * (0.7 + 0.3 * t);
    return { x: cx(anim.from) + (cx(anim.to) - cx(anim.from)) * k, y: cy(anim.from) + (cy(anim.to) - cy(anim.from)) * k, moving: true };
  }

  function drawPaint(ctx, game, b, time) {
    const { S, ox, oy, u } = L, N = lv.w * lv.h;
    // painted so far: of the cells this roll paints (or its undo clears), only those the ball has left behind
    const x0 = cx(anim?.start ?? 0), y0 = cy(anim?.start ?? 0), gone = Math.hypot(b.x - x0, b.y - y0) - S * 0.5;
    const on = (p) => (b.moving && anim.fresh.has(p) ? Math.hypot(cx(p) - x0, cy(p) - y0) < gone : !!game.painted[p]);
    const has = (x, y) => inside(x, y) && on(y * lv.w + x);
    let key = `${layersKey}|`;
    for (let p = 0; p < N; p++) if (on(p)) key += p + ',';
    if (key !== paintKey) { paintKey = key; painted = shape(loops(has, lv.w, lv.h), S, ox, oy, S * 0.3, S * EDGE); }
    let P = painted;
    if (b.moving) {   // the strip from where the roll began to the ball
      const h = S * (0.5 - EDGE), x = x0, y = y0;
      P = new Path2D(painted);
      P.roundRect(Math.min(x, b.x) - h, Math.min(y, b.y) - h, Math.abs(x - b.x) + h * 2, Math.abs(y - b.y) + h * 2, S * 0.3);
    }
    ctx.save();
    ctx.fillStyle = 'rgba(10,28,48,.16)';
    for (const [dx, dy] of [[0.02, 0.05], [0.03, 0.09]]) { ctx.translate(dx * S, dy * S); ctx.fill(P); ctx.translate(-dx * S, -dy * S); }
    ctx.fillStyle = col.paint; ctx.fill(P);
    ctx.fillStyle = grainOf || (grainOf = grain(ctx, u)); ctx.fill(P);
    ctx.restore();
    if (wave) drawParty(ctx, P, time); else drawSlits(ctx, b, time);
  }
  // slits in the paint behind the rolling ball; they close after it stops
  function drawSlits(ctx, b, time) {
    let len, d, k = 1;
    if (b.moving && !anim.undo) { d = anim.d; len = Math.hypot(b.x - cx(anim.from), b.y - cy(anim.from)) / L.S; }
    else if (hit && time - hit.t0 < 0.22) { d = hit.d; len = hit.len; k = 1 - (time - hit.t0) / 0.22; }
    else return;
    const [dx, dy] = DIRS[d], S = L.S;
    ctx.save();
    ctx.lineCap = 'round'; ctx.strokeStyle = col.light; ctx.lineWidth = S * 0.09;
    ctx.beginPath();
    for (const [q, l] of [[-0.19, 1.7], [0, 2.5], [0.19, 1.35]]) {
      const from = 0.6, to = from + (Math.min(l, len + 0.2) - from) * k;
      if (to <= from + 0.05) continue;
      const x = b.x + dy * q * S, y = b.y + dx * q * S;
      ctx.moveTo(x - dx * S * from, y - dy * S * from); ctx.lineTo(x - dx * S * to, y - dy * S * to);
    }
    ctx.stroke();
    ctx.restore();
  }
  // sheets of all the colours lying over one another aslant, seen where the maze is painted
  function party() {
    if (partyDrawn) return partyCv;
    partyDrawn = true;
    partyCv = partyCv || canvas(1, 1);   // (one for good: Safari is slow to free a dropped canvas)
    partyCv.width = L.W; partyCv.height = L.H;
    const ctx = partyCv.getContext('2d'), { S, ox, oy, u } = L, w = lv.w * S, h = lv.h * S, n = PARTY.length, far = w + h;
    ctx.fillStyle = PARTY[col.first]; ctx.fillRect(0, 0, L.W, L.H);
    for (let i = 1; i < n; i++) {
      // everything below a wavy line that goes down from the right to the left
      const P = new Path2D(), at = (i / n) * far, m = S * 2;
      for (let k = -4; k <= 44; k++) { const x = -m + ((w + m * 2) * k) / 40; P.lineTo(ox + x, oy + at - x + Math.sin(k * 0.55 + i) * S * 0.22); }
      P.lineTo(ox + w + m * 3, oy + h + far); P.lineTo(ox - m * 3, oy + h + far); P.closePath();
      sheet(ctx, P, PARTY[(col.first + i) % n], S * 0.1, u, { a: 0.35 });
    }
    return partyCv;
  }
  function drawParty(ctx, P, time) {
    const t = (time - wave.t0) / OPEN, S = L.S, x = cx(wave.ball), y = cy(wave.ball);
    const far = Math.hypot(Math.max(x - L.ox, L.ox + lv.w * S - x), Math.max(y - L.oy, L.oy + lv.h * S - y));
    ctx.save();
    ctx.clip(P);
    if (t < 1) {
      const r = far * Math.max(0, t) * (1.4 - 0.4 * t);
      ctx.fillStyle = CREAM; ctx.fill(circle(x, y, r + S * 0.22));
      ctx.clip(circle(x, y, r));
    }
    ctx.drawImage(party(), 0, 0);
    ctx.restore();
    if (time - wave.t0 > 1.8) wave.done = true;
  }

  function drawBall(ctx, b, time) {
    const S = L.S, R = S * BALL;
    let { x, y } = b;
    // squash and stretch: long along the roll, flat against the wall it hit (a spring), a hop at the end
    let sx = 1, sy = 1, lift = 0;
    if (b.moving) { if (anim.d % 2 === 0) { sx = 1.12; sy = 0.92; } else { sx = 0.92; sy = 1.12; } }
    else if (hit && time - hit.t0 < 0.45) {
      const t = time - hit.t0, k = Math.exp(-t * 9) * Math.cos(t * 30) * 0.2;
      if (hit.d % 2 === 0) { sx = 1 - k; sy = 1 + k * 0.7; } else { sy = 1 - k; sx = 1 + k * 0.7; }
      x += DIRS[hit.d][0] * k * R * 0.5; y += DIRS[hit.d][1] * k * R * 0.5;
    }
    if (wave) { const t = time - wave.t0; if (t < 1.6) lift = Math.abs(Math.sin(t * 7)) * Math.exp(-t * 1.6) * S * 0.45; }
    const s = ballShadow.width, w = ball.width;
    ctx.globalAlpha = 1 - (lift / S) * 0.8;
    ctx.drawImage(ballShadow, x - (s * sx) / 2 + R * 0.08 + lift * 0.2, y - (s * sy) / 2 + R * 0.24 + lift * 0.4, s * sx, s * sy);
    ctx.globalAlpha = 1;
    ctx.drawImage(ball, x - (w * sx) / 2, y - lift - (w * sy) / 2, w * sx, w * sy);
  }

  // The hint: the way the ball will go (cream dots running to the stop) and a finger swiping that way.
  function drawHint(ctx, game, hint, time, over) {
    if (!hint || moving(time)) return;
    const S = L.S, from = game.ball, to = hint.to, [dx, dy] = DIRS[hint.d];
    const x0 = cx(from), y0 = cy(from), x1 = cx(to), y1 = cy(to), len = Math.hypot(x1 - x0, y1 - y0) / S;
    if (!over) {
      const n = Math.max(1, Math.round(len * 2)), ph = (time * 1.6) % 1;
      ctx.fillStyle = CREAM;
      for (let i = 1; i <= n; i++) {
        const k = i / n, q = Math.max(0, Math.cos((k - ph) * TAU) * 0.5 + 0.5);
        ctx.fill(circle(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, S * (0.07 + 0.06 * q)));
      }
      return;
    }
    // the finger: from the ball along the way, pressing at the start
    const ph = (time % 1.4) / 1.4, k = ph < 0.15 ? 0 : ph > 0.75 ? 1 : (ph - 0.15) / 0.6, a = ph > 0.85 ? (1 - ph) / 0.15 : ph < 0.08 ? ph / 0.08 : 1;
    const reach = Math.min(2.2, len) * S;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x0 + dx * reach * k + S * 0.15, y0 + dy * reach * k + S * 0.25); ctx.scale(S / 18, S / 18); ctx.translate(-11.5, -4);
    ctx.lineJoin = 'round';
    ctx.translate(0.5, 1.2); ctx.fillStyle = ctx.strokeStyle = 'rgba(10,28,48,.3)'; ctx.lineWidth = 2.4; ctx.stroke(HAND); ctx.fill(HAND); ctx.translate(-0.5, -1.2);
    ctx.strokeStyle = '#1d4459'; ctx.lineWidth = 2.2; ctx.stroke(HAND);
    ctx.fillStyle = CREAM; ctx.fill(HAND);
    ctx.restore();
  }

  // a scrap of paper: a small rectangle that turns (a) and tumbles (flat: 1 .. -1)
  function scrap(ctx, x, y, r, a, flat, c) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a); ctx.scale(1, Math.max(0.12, Math.abs(flat)));
    ctx.fillStyle = c; ctx.fillRect(-r, -r * 0.65, r * 2, r * 1.3);
    ctx.restore();
  }
  function drawScraps(ctx, time) {
    scraps = scraps.filter((d) => time - d.t0 < d.life);
    for (const d of scraps) {
      const t = time - d.t0, k = 1 - t / d.life, q = (1 - Math.exp(-t * 6)) / 6;
      scrap(ctx, d.x + d.vx * q, d.y + d.vy * q, d.r * (0.4 + 0.6 * k), d.a + d.w * t, 1, d.c);
    }
  }
  // confetti, on the screen (not moved by the camera): bursts that fly apart, then flutter down and fade
  const FALL = 1.7;
  function drawConfetti(ctx, time) {
    const F = Math.min(L.W, L.H) * 0.1;
    for (const f of bursts) {
      if (time < f.at) continue;
      if (!f.parts) {
        f.parts = [];
        for (let i = 0; i < 30; i++) {
          const a = (i / 30) * TAU + Math.random() * 0.3, v = F * (2.5 + Math.random() * 8);
          f.parts.push({ vx: Math.cos(a) * v, vy: Math.sin(a) * v - F * 2, a: Math.random() * TAU, w: (Math.random() - 0.5) * 9, s: 6 + Math.random() * 9, r: F * (0.1 + Math.random() * 0.1), c: i % 6 ? PARTY[i % PARTY.length] : CREAM });
        }
      }
      const t = time - f.at, q = (1 - Math.exp(-t * 3.4)) / 3.4;
      ctx.globalAlpha = Math.max(0, Math.min(1, (FALL - t) / 0.5));
      for (const p of f.parts) scrap(ctx, f.x * L.W + p.vx * q + Math.sin(t * p.s * 0.5 + p.a) * F * 0.12, f.y * L.H + p.vy * q + F * 1.5 * t * t, p.r, p.a + p.w * t, Math.cos(t * p.s + p.a), p.c);
    }
    ctx.globalAlpha = 1;
    bursts = bursts.filter((f) => time - f.at < FALL);
  }

  // a cell's centre on the page, in CSS px (for the checks)
  function cellOnPage(p) { return { x: cx(p) / L.u, y: cy(p) / L.u, s: L.S / L.u }; }
  function boardBox() { return { x: L.ox / L.u, y: L.oy / L.u, w: lv.w * L.S / L.u, h: lv.h * L.S / L.u }; }

  return { L, layout, room, setLevel, onMove, onStop, onUndo, moving, win, popped, busy, draw, cellOnPage, boardBox, colors: () => col, camZ: () => cam.z };
}
