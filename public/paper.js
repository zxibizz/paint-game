// Cut paper: the sheets everything in the game is made of, and the outlines of the maze as shapes to cut.
// Everything is in device pixels; the light comes from above, so a sheet's shadow lies below it.

export const TAU = Math.PI * 2;
export const CREAM = '#fff6e2', INK = '#1d4459';
const SH = '10,28,48';   // the shadows: a deep blue, not black

// The paints, one per level, in an order where neighbours differ
export const PAINTS = ['#ff5a4e', '#8fd14a', '#b98af0', '#ffc52e', '#55bdf5', '#ff7fb0', '#35cdb4', '#ff9433', '#7f9bff', '#c9dc3c', '#ff8f86'];
// The worlds, a new one every WORLD levels: the backdrop's sheets from the middle out, the steps of the walls from
// the top sheet down, the floor and the dots on it
export const WORLD = 10;
export const WORLDS = [
  { back: ['#8fd0cb', '#5fb3b5', '#3c8f9b', '#286d80'], walls: [CREAM, '#ffd27d', '#f28a5b'], floor: '#23526b', dot: '#5c8ea6' },
  { back: ['#d9c3ea', '#b295d3', '#8a6cb5', '#634a90'], walls: [CREAM, '#ffc9c4', '#ee8fa6'], floor: '#40306b', dot: '#8674b8' },
  { back: ['#cfe0a2', '#a3c67c', '#6fa268', '#457c58'], walls: [CREAM, '#ffdf8a', '#e8a94c'], floor: '#24564c', dot: '#5f9584' },
  { back: ['#ffd9ae', '#f9b588', '#e58a72', '#b9606a'], walls: [CREAM, '#a9dcd3', '#5fb3b5'], floor: '#4c2f55', dot: '#93709b' },
];

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
// a small random source: the same shapes every time
const seeded = (s) => () => ((s = (s * 16807 + 11) % 2147483647) / 2147483647);
export function mix(a, b, k) {
  const v = (s, i) => parseInt(s.slice(i, i + 2), 16);
  return `rgb(${[1, 3, 5].map((i) => Math.round(v(a, i) + (v(b, i) - v(a, i)) * k)).join(',')})`;
}

// the grain of the paper: specks and short fibres, one tile for all, laid at the screen's scale u
let tile = null;
export function grain(ctx, u) {
  if (!tile) {
    tile = canvas(256, 256);
    const x = tile.getContext('2d'), R = seeded(5);
    for (let i = 0; i < 6500; i++) { x.fillStyle = R() < 0.5 ? `rgba(60,40,20,${R() * 0.08})` : `rgba(255,255,255,${R() * 0.17})`; x.fillRect(R() * 256, R() * 256, 1 + R() * 1.6, 1 + R()); }
    x.lineWidth = 0.8;
    for (let i = 0; i < 80; i++) { x.strokeStyle = R() < 0.5 ? 'rgba(60,40,20,.05)' : 'rgba(255,255,255,.13)'; const a = R() * 256, b = R() * 256; x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo(a + 6, b + 4, a + R() * 16 - 4, b + R() * 14 - 7); x.stroke(); }
  }
  const p = ctx.createPattern(tile, 'repeat');
  p.setTransform(new DOMMatrix([u / 2, 0, 0, u / 2, 0, 0]));
  return p;
}

// one sheet: a soft shadow and a tight one (z: how high it lies), the colour, the grain, the lit cut edge
export function sheet(ctx, P, color, z, u, { rule = 'nonzero', edge = 0.5, a = 0.3 } = {}) {
  ctx.save();
  ctx.fillStyle = color;
  if (z) for (const [blur, y, k] of [[z * 2.4, z, a], [z * 0.5, z * 0.3, a * 0.9]]) {
    ctx.shadowColor = `rgba(${SH},${k})`; ctx.shadowBlur = blur; ctx.shadowOffsetY = y; ctx.shadowOffsetX = y * 0.25;
    ctx.fill(P, rule);
  }
  ctx.shadowColor = 'transparent';
  ctx.fill(P, rule);
  ctx.fillStyle = grain(ctx, u); ctx.fill(P, rule);
  ctx.clip(P, rule);
  ctx.lineWidth = 1.6 * u;
  ctx.translate(0, -0.7 * u); ctx.strokeStyle = 'rgba(40,20,20,.16)'; ctx.stroke(P);
  ctx.translate(0.2 * u, 1.6 * u); ctx.strokeStyle = `rgba(255,255,255,${edge})`; ctx.stroke(P);
  ctx.restore();
}
export const circle = (x, y, r) => { const p = new Path2D(); p.arc(x, y, r, 0, TAU); return p; };

// The outlines of the cells where f(x, y) is true: loops of grid corners, the cells always on the right of the way
// (so a union with a shape drawn clockwise is one 'nonzero' path, holes included).
export function loops(f, w, h) {
  const next = new Map(), key = (x, y) => x * 1000 + y;
  const add = (ax, ay, bx, by) => { const k = key(ax, ay); if (!next.has(k)) next.set(k, []); next.get(k).push([ax, ay, bx, by]); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (f(x, y)) {
    if (!f(x, y - 1)) add(x, y, x + 1, y);
    if (!f(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!f(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!f(x - 1, y)) add(x, y + 1, x, y);
  }
  const out = [];
  for (const list of next.values()) while (list.length) {
    let e = list.pop();
    const first = key(e[0], e[1]), pts = [[e[0], e[1]]];
    while (key(e[2], e[3]) !== first) {
      const o = next.get(key(e[2], e[3])), dx = e[2] - e[0], dy = e[3] - e[1];
      const i = Math.max(0, o.findIndex((n) => n[2] - n[0] === -dy && n[3] - n[1] === dx));   // turn right first: cells that only touch by a corner stay apart
      e = o.splice(i, 1)[0];
      pts.push([e[0], e[1]]);
    }
    out.push(pts.filter((p, i) => { const a = pts.at(i - 1), b = pts[(i + 1) % pts.length]; return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]); }));
  }
  return out;
}
// loops as a path: cells of S pixels from (ox, oy), corners rounded by r, the edge moved in by `inset` (< 0: out)
export function shape(ls, S, ox, oy, r, inset = 0) {
  const P = new Path2D(), dir = (u, v) => [Math.sign(v[0] - u[0]), Math.sign(v[1] - u[1])], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (const L of ls) {
    const n = L.length;
    const q = L.map((p, i) => { const [ax, ay] = dir(L.at(i - 1), p), [bx, by] = dir(p, L[(i + 1) % n]); return [ox + p[0] * S + (-ay - by) * inset, oy + p[1] * S + (ax + bx) * inset]; });
    P.moveTo(...mid(q.at(-1), q[0]));
    q.forEach((p, i) => {
      const a = q.at(i - 1), b = q[(i + 1) % n];
      P.arcTo(...p, ...mid(p, b), Math.min(r, Math.hypot(a[0] - p[0], a[1] - p[1]) / 2, Math.hypot(b[0] - p[0], b[1] - p[1]) / 2));
    });
    P.closePath();
  }
  return P;
}

// the backdrop: sheets with wavy holes, one behind another, the outer one the nearest
export function backdrop(ctx, W, H, u, tones) {
  ctx.fillStyle = tones[0]; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = grain(ctx, u); ctx.fillRect(0, 0, W, H);
  const n = tones.length - 1, m = 60 * u;
  for (let i = 1; i <= n; i++) {
    const R = seeded(7 + (n - i + 1) * 13), a = R() * 6, b = R() * 6, P = new Path2D();
    const rx = (216 + i * 46) / 390 * W, ry = (238 + i * 62) / 844 * H;
    P.rect(-m, -m, W + m * 2, H + m * 2);
    const hole = new Path2D();
    for (let k = 0; k <= 160; k++) { const t = (k / 160) * TAU, q = 1 + 0.045 * Math.sin(3 * t + a) + 0.03 * Math.sin(5 * t + b); hole.lineTo(W / 2 + Math.cos(t) * rx * q, H * 0.5 + Math.sin(t) * ry * q); }
    hole.closePath(); P.addPath(hole);
    sheet(ctx, P, tones[i], 5 * u, u, { rule: 'evenodd', edge: 0.25, a: 0.32 });
  }
}

// the ball: a disc of paper rings, painted round the middle of a canvas of its own (the shadow is a second one:
// it stays below while the ball stretches and hops)
export function ballSprite(r, color, u) {
  const c = canvas(r * 2 + 4, r * 2 + 4), ctx = c.getContext('2d'), k = r / 15.5, m = c.width / 2;
  sheet(ctx, circle(m, m, r), CREAM, 0, u);
  sheet(ctx, circle(m, m, r * 0.74), color, 0.8 * k, u, { edge: 0.35 });
  sheet(ctx, circle(m, m, r * 0.36), CREAM, 0.8 * k, u);
  return c;
}
export function shadowSprite(r) {
  const c = canvas(r * 3.4, r * 3.4), ctx = c.getContext('2d'), m = c.width / 2, g = ctx.createRadialGradient(m, m, r * 0.7, m, m, r * 1.45);
  g.addColorStop(0, `rgba(${SH},.5)`); g.addColorStop(0.35, `rgba(${SH},.26)`); g.addColorStop(1, `rgba(${SH},0)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

// the game's name: letters of coloured paper on one cream sheet, on a canvas of the name's size; size: CSS px
const LETTERS = ['#ff5a4e', '#f58a2c', '#2c8c98', '#8a56a8'];
export function nameCanvas(cv, text, size, family, u) {
  const ctx = cv.getContext('2d'), s = size * u, font = `900 ${s}px ${family}`, chars = [...text], pad = s * 0.24;
  ctx.font = font;
  const ws = chars.map((ch) => ctx.measureText(ch).width + s * 0.01), w = ws.reduce((a, b) => a + b, 0);
  cv.width = Math.ceil(w + pad * 2); cv.height = Math.ceil(s * 1.5);
  cv.style.width = cv.width / u + 'px'; cv.style.height = cv.height / u + 'px';
  ctx.font = font; 
  const run = (c, f) => { let x = pad; chars.forEach((ch, i) => { c.save(); c.translate(x + ws[i] / 2, s * (i % 2 ? 1.05 : 1)); c.rotate(i % 2 ? 0.035 : -0.04); f(ch, -ws[i] / 2, i); c.restore(); x += ws[i]; }); };
  // the sheet on a canvas of its own: one shadow for the whole of it
  const under = canvas(cv.width, cv.height), low = under.getContext('2d');
  low.font = font; low.lineJoin = 'round'; low.lineWidth = s * 0.3; low.strokeStyle = low.fillStyle = CREAM;
  run(low, (ch, x) => { low.strokeText(ch, x, 0); low.fillText(ch, x, 0); });
  low.globalCompositeOperation = 'source-atop'; low.fillStyle = grain(low, u); low.fillRect(0, 0, cv.width, cv.height);
  ctx.save(); ctx.shadowColor = `rgba(${SH},.42)`; ctx.shadowBlur = s * 0.1; ctx.shadowOffsetY = s * 0.06; ctx.drawImage(under, 0, 0); ctx.restore();
  run(ctx, (ch, x, i) => {
    ctx.save(); ctx.shadowColor = `rgba(${SH},.45)`; ctx.shadowBlur = s * 0.04; ctx.shadowOffsetY = s * 0.035; ctx.fillStyle = LETTERS[i % LETTERS.length]; ctx.fillText(ch, x, 0); ctx.restore();
    ctx.fillStyle = grain(ctx, u); ctx.fillText(ch, x, 0);
  });
}
