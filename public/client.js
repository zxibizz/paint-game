// The page: screens and input; the rules are in core.js, the drawing in view.js. The shell (window, canvas, sound,
// saving, updates, languages, settings) comes from kit/.
//
// One finger: a swipe anywhere rolls the ball that way — on the move itself, once the finger has gone far enough,
// not when it lifts. A swipe while the ball still rolls waits for it (one, the last). Arrows and WASD too; Z or
// Backspace undoes, H shows the hint. No timer: leaving the page just keeps the level where it is (the paint is not
// saved, the level number is).
// A hint (the bulb, or by itself on the first levels when the player waits) shows the next move of a shortest way from
// where the ball is now. A move after which the maze can no longer be finished makes the undo button pulse.
import { IN_HUB } from './lang.js';   // first: it puts the words into the page
import { initNav, toHub } from './hubnav.js';
import { VERSION } from './version.js';
import { t } from './kit/i18n.js';
import { initShell, makeCanvas, loop, Quality, view as win } from './kit/shell.js';
import { initAudio } from './kit/audio.js';
import { load, save, loadSettings } from './kit/store.js';
import { initUpdate, home as updateHome } from './kit/update.js';
import { addIcons } from './kit/icons.js';
import { $, on, langSheet, settingsSheet, anySheetOpen, closeTopSheet, versionLabel, sheet } from './kit/ui.js';
import { perfStrip } from './kit/perf.js';
import { Game, parse, solve, roll, generate, tierOf, indexOf, transpose } from './core.js';
import { LEVELS } from './levels.js';
import { createView } from './view.js';
import { nameCanvas } from './paper.js';
import { sfx } from './sounds.js';

addIcons({ brush: 'M7 14c-1.66 0-3 1.34-3 3 0 1.31-1.16 2-2 2 .92 1.22 2.49 2 4 2 2.21 0 4-1.79 4-4 0-1.66-1.34-3-3-3zm13.71-9.37-1.34-1.34a.996.996 0 0 0-1.41 0L9 12.25 11.75 15l8.96-8.96a.996.996 0 0 0 0-1.41z' });
const SET_KEY = 'paint.settings', SAVE_KEY = 'paint.save';
const settings = loadSettings(SET_KEY, { vol: 0.6, music: 0.4, haptic: true });
// level: the one to play; max: the furthest reached; perfect: levels finished in the fewest moves ({ n: 1 })
const progress = { level: 1, max: 1, perfect: {}, ...load(SAVE_KEY, 1, {}) };
const saveSettings = () => save(SET_KEY, settings);
const saveProgress = () => save(SAVE_KEY, progress);
initAudio(settings);
const query = new URLSearchParams(location.search);
const bot = query.has('bot');
if (query.has('level')) progress.level = Math.max(1, Number(query.get('level')) | 0);   // (for the checks)

// ---------- levels ----------
// the made ones (public/levels.js), then the generator by the level's number: the same number — the same maze
const made = new Map();
export function levelData(n) {
  if (n <= LEVELS.length) return { rows: LEVELS[n - 1][0], moves: LEVELS[n - 1][1] };
  if (!made.has(n)) {
    let g = null;
    for (let k = 0; !g; k++) g = generate((n * 7919 + k * 104729) >>> 0, tierOf(n));
    made.set(n, { rows: g.rows, moves: g.moves });
  }
  return made.get(n);
}
// the room the end card takes at the bottom, CSS px (the board moves up above it): measured once it is shown, guessed
// before (the card is smaller on a short screen, kit/ui.css)
const cardLift = () => { const h = $('done').hidden ? Math.min(350, win.h * 0.55) : win.h - $('done').querySelector('.card').getBoundingClientRect().top; return h; };
// the maze the long way along the screen: most levels are taller than wide, for a phone upright; on its side they
// are turned across (a mirror over the diagonal: the same moves). Decided at the start of a level.
const orient = (rows) => ((win.w > win.h * 1.15) === (rows.length > rows[0].length) ? transpose(rows) : rows);
const AUTO_HINT = 10;        // levels up to this one show the hint by themselves after a pause
const hintAfter = (n) => (n === 1 ? 0.6 : n <= 3 ? 3 : 7);

// ---------- the game ----------
// home (a demo plays behind the title); play; pause; won (the celebration, then the card)
let mode = 'home', game = null, data = null, index = null, n = 1, time = 0;
let pending = null;   // the move rolling now: { m, at } — its stop comes at `at`
let wonTimer = 0, queued = -1, hint = null, hintTried = false, idleSince = 0, stuck = false, cardAt = 0, demo = null;

// ---------- screen ----------
let c = null, back = null, fresh = true;
const view = createView();
// Full density on phones (an iPhone is 3×): at the kit's default of 2× the edges came out soft (Bounce, Fruit: the
// owner noticed both times). A phone too slow for it steps the resolution down for the rest of the visit.
const quality = new Quality();
function resize() {
  const density = { maxDpr: 3, maxPx: 4e6, quality: quality.value };
  c = makeCanvas(document.body, c, density);
  back = makeCanvas(document.body, back, { ...density, id: 'back' });   // (the first time it goes first in the page: under)
  view.layout(c, win, back);
  place();
  fresh = true;
}
// where the maze stands: under the bar; the home screen's demo — in the place left for it there (#room)
function place() {
  if (mode !== 'home' || $('home').hidden) { view.room(null); return; }
  const name = document.querySelector('#home h1'), st = getComputedStyle(name);
  nameCanvas(name.firstChild, t('app.name'), parseFloat(st.fontSize), st.fontFamily, c.dpr);
  const q = $('room').getBoundingClientRect(), i = win.insets;
  view.room({ top: q.top - i.t, bottom: win.h - q.bottom - i.b, left: q.left + 14, right: win.w - q.right + 14 });
}
// the name: drawn as cut paper, its size from the styles by the number of its letters
{
  const h = document.querySelector('#home h1'), name = t('app.name');
  h.style.setProperty('--n', Math.max(6, [...name].length)); h.setAttribute('aria-label', name);
  h.replaceChildren(document.createElement('canvas'));
}
initShell({ resize });
const perf = perfStrip();

function hud() {
  $('lvl').textContent = t('level', n);
  $('btnUndo').disabled = !game || !game.history.length || mode !== 'play';
  $('btnUndo').classList.toggle('pulse', stuck);
}

// ---------- a level ----------
function begin(level) {
  n = level;
  data = levelData(n);
  game = new Game(parse(orient(data.rows)));
  index = indexOf(game.lv);
  pending = null; queued = -1; hint = null; hintTried = false; stuck = false; idleSince = time;
  view.setLevel(game, n);
  document.documentElement.style.setProperty('--paint', view.colors().paint);
  fresh = true;
  hud();
}
function move(d) {
  if (mode !== 'play') return;
  if (pending) { queued = d; return; }
  const m = game.move(d);
  if (!m) { sfx.blocked(); return; }
  const dur = view.onMove(m, time);
  sfx.roll(m.path.length);
  pending = { m, at: time + dur };
  hint = null; hintTried = false; idleSince = time;
  hud();
}
function stop() {
  const { m } = pending;
  pending = null;
  view.onStop(m, time);
  sfx.stop(m.fresh.length, 1 - game.left / game.lv.free);
  if (game.won) { won(); return; }
  const was = stuck;
  checkStuck();
  if (stuck && !was) sfx.stuck();
  hud();
  if (queued >= 0) { const d = queued; queued = -1; move(d); }
}
// can it still be finished? (a small search from here; a big maze that runs past the cap is left alone)
function checkStuck() {
  const r = solve(game.lv, { ball: game.ball, painted: game.painted, cap: 40000, index });
  stuck = r.moves < 0 && !r.capped;
}
function undo() {
  if (mode !== 'play') return;
  queued = -1;   // (first: stop() would start the queued roll, and undo would take back that one)
  if (pending) { stop(); if (mode !== 'play') return; }
  const m = game.undo();
  if (!m) return;
  view.onUndo(m, time);
  sfx.undo();
  hint = null; hintTried = false; idleSince = time;
  checkStuck();
  hud();
}
function showHint() {
  if (mode !== 'play' || pending) return;
  hintTried = true;
  const r = solve(game.lv, { ball: game.ball, painted: game.painted, cap: 150000, index });
  if (r.moves > 0) hint = { d: r.solution[0], to: roll(game.lv, game.ball, r.solution[0]).to };
  else if (r.moves < 0 && !r.capped) { stuck = true; hud(); }
}
function won() {
  mode = 'won';
  $('hud').hidden = true;
  cardAt = time + view.win(game, time);
  wonTimer = setTimeout(() => sfx.won(), 250);
  const perfect = game.moves <= data.moves;
  if (perfect) progress.perfect[n] = 1;
  progress.level = n + 1;
  progress.max = Math.max(progress.max, n + 1);
  saveProgress();
  $('perfect').hidden = !perfect;
  $('doneLvl').textContent = t('level', n);
  hud();
}

// ---------- the home screen's demo: a level solved on its own, round and round ----------
function demoTick() {
  if (!demo || (demo.g.won && time - demo.end > 2.6)) {
    const k = 9 + Math.floor(Math.random() * 30), d = levelData(k), g = new Game(parse(orient(d.rows)));
    demo = { g, sol: solve(g.lv).solution || [], i: 0, next: time + 1, end: 0, pending: null };
    view.setLevel(g, k, progress.level);   // (in the world the player is in)
    fresh = true;
  }
  const D = demo;
  if (D.pending && time >= D.pending.at) {
    view.onStop(D.pending.m, time); D.pending = null;
    if (D.g.won) { D.end = time; view.win(D.g, time); }
  }
  if (!D.pending && !D.g.won && time >= D.next && D.i < D.sol.length) {
    const m = D.g.move(D.sol[D.i++]);
    D.pending = { m, at: time + view.onMove(m, time) };
    D.next = D.pending.at + 0.45;
  }
}

loop((dt, now) => {
  const t0 = performance.now();
  time += dt;
  if (mode === 'play' || mode === 'won' || mode === 'pause') {
    if (mode === 'play') {
      if (pending && time >= pending.at) stop();
      if (bot && !pending && mode === 'play' && time - idleSince > 0.35) { const r = solve(game.lv, { ball: game.ball, painted: game.painted, index }); if (r.moves > 0) move(r.solution[0]); }
      if (!hint && !hintTried && !pending && n <= AUTO_HINT && !bot && time - idleSince > hintAfter(n)) showHint();
    }
    if (mode === 'won') {
      for (let k = view.popped(time); k > 0; k--) sfx.firework();
      if (time >= cardAt && $('done').hidden) { show('done'); fresh = true; }   // (the camera makes room for it)
    }
  } else if (mode === 'home') demoTick();
  if ((mode === 'pause' || mode === 'won' || (mode === 'play' && !hint && !pending)) && !view.busy(time) && !perf && !fresh) return;   // nothing moves
  const g = mode === 'home' ? demo?.g : game;
  if (!g) return;
  fresh = false;
  view.draw(c, g, { time, hint: mode === 'play' ? hint : null, lift: mode === 'won' ? cardLift() : 0 });
  if (perf) perf.draw(c.ctx, c.W, c.H, c.dpr, `v${VERSION} ${c.dpr.toFixed(2)}x`);
  const work = performance.now() - t0;
  if (perf) perf.frame(now, work);
  if (mode === 'play' && quality.watch(now - (loop.prev ?? now), work)) resize();
  loop.prev = now;
});

// ---------- input ----------
// a swipe: from where the finger went down, the first time it is SWIPE px away; then nothing until it lifts
const SWIPE = 18;
let touch = null;
document.addEventListener('pointerdown', (e) => {
  if (mode !== 'play' || e.target !== c.cv || (e.pointerType === 'mouse' && e.button !== 0)) return;
  touch = { id: e.pointerId, x: e.clientX, y: e.clientY, done: false };
});
document.addEventListener('pointermove', (e) => {
  if (!touch || touch.id !== e.pointerId || touch.done) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  if (Math.hypot(dx, dy) < SWIPE) return;
  touch.done = true;
  move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : (dy > 0 ? 1 : 3));
});
const lift = (e) => { if (touch && touch.id === e.pointerId) touch = null; };
document.addEventListener('pointerup', lift);
document.addEventListener('pointercancel', lift);
const KEYS = { ArrowRight: 0, KeyD: 0, ArrowDown: 1, KeyS: 1, ArrowLeft: 2, KeyA: 2, ArrowUp: 3, KeyW: 3 };
document.addEventListener('keydown', (e) => {
  if (anySheetOpen()) return;
  if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'play') pause(); else if (mode === 'pause') resume(); return; }
  if (mode === 'play') {
    if (e.code in KEYS) { e.preventDefault(); if (!e.repeat) move(KEYS[e.code]); }
    else if (e.code === 'KeyZ' || e.code === 'Backspace') { e.preventDefault(); undo(); }
    else if (e.code === 'KeyH') showHint();
    return;
  }
  if (e.code !== 'Space' && e.code !== 'Enter') return;
  if (document.activeElement?.tagName === 'BUTTON' || document.activeElement?.tagName === 'A') return;   // the button takes it
  e.preventDefault();
  if (mode === 'home') start();
  else if (mode === 'pause') resume();
  else if (mode === 'won' && !$('done').hidden) next();
});

// ---------- screens ----------
const screens = ['home', 'pause', 'done'];
function show(id) { for (const s of screens) $(s).hidden = s !== id; $('hud').hidden = id === 'home' || id === 'done'; }
function showHome() {
  clearTimeout(wonTimer);
  mode = 'home';
  show('home');
  $('homeLvl').textContent = t('level', progress.level);
  place();
  demo = null;
  updateHome();
}
function start(level = progress.level) {
  clearTimeout(wonTimer);
  mode = 'play';
  show(null);
  place();
  begin(level);
}
function next() { start(progress.level); }
function pause() {
  if (mode !== 'play') return;
  queued = -1;
  if (pending) stop();
  if (mode !== 'play') return;
  mode = 'pause'; show('pause');
}
function resume() { mode = 'play'; idleSince = time; fresh = true; show(null); }

// the levels: every one reached so far, the ones done in the fewest moves with a star
const levels = sheet('levels', { label: t('levels'), cls: 'levels-sheet' });
function openLevels() {
  const card = levels.card;
  card.textContent = '';
  const h = document.createElement('h2'); h.textContent = t('levels'); card.append(h);
  const grid = document.createElement('div'); grid.className = 'lvgrid';
  for (let k = 1; k <= progress.max; k++) {
    const b = document.createElement('button');
    b.className = 'lv' + (k === progress.level ? ' cur' : '') + (progress.perfect[k] ? ' star' : '');
    b.textContent = String(k);
    b.setAttribute('aria-label', t('level', k));
    b.addEventListener('click', () => { levels.close(); progress.level = k; saveProgress(); start(k); });
    grid.append(b);
  }
  card.append(grid);
  levels.show();
  grid.querySelector('.cur')?.scrollIntoView({ block: 'center' });
}

on('btnPlay', () => start());
on('btnLevels', openLevels);
on('btnPause', pause);
on('btnUndo', undo);
on('btnHint', showHint);
on('btnResume', resume);
on('btnHome', showHome);
on('btnAgain', () => start(n));
on('btnNext', next);
on('btnReplay', () => { progress.level = n; saveProgress(); start(n); });
on('btnDoneHome', showHome);
const langs = langSheet({ beforeReload: () => saveProgress() });
const sets = settingsSheet(settings, { save: saveSettings, preview: sfx.tap });
on('btnLang', () => langs.open());
$('btnHub').hidden = !IN_HUB;   // a button back to the hub when opened inside it
$('btnHub').addEventListener('click', (e) => { e.preventDefault(); toHub(); });
// the phone's "back": in a level — the pause (at the end — the home screen), on the home screen — out to the hub
initNav({ inside: () => mode !== 'home' || anySheetOpen(), back: () => { if (closeTopSheet()) return; if (mode === 'won') showHome(); else pause(); } });
on('btnSet', () => sets.open());
on('btnPauseSet', () => sets.open());
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play' && !bot) pause(); if (!document.hidden) fresh = true; });   // (the canvas may have been dropped meanwhile)
addEventListener('pagehide', () => saveProgress());
initUpdate({ button: $('btnUpdate'), idle: () => mode === 'home' && !anySheetOpen() });
versionLabel($('home'), VERSION);
document.title = t('app.name');
showHome();
window.__paint = { get mode() { return mode; }, get game() { return game; }, get n() { return n; }, get hint() { return hint; }, get stuck() { return stuck; }, progress, view, start, move, undo, levelData };   // for the browser checks
