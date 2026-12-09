// The game's sounds. Recordings (CC0, OpenGameArt; sources in CREDITS.md), public/sfx/*.wav, loaded once on the first
// sound and played through the kit's effects bus; until they are loaded (or offline before the first load) the kit's
// notes stand in. Soft and low, as the owner asked of the earlier games (Bounce, 2026-12-08: "too high, they cut"): a
// low-pass on everything, the notes under about 1.1 kHz.
// A stop that painted something squelches and rings one soft note; the note climbs a pentatonic scale as the maze
// fills, so the progress is heard.
import { note, semi, vary, haptic, live, fxBus } from './kit/audio.js';

export const FILES = ['roll1', 'roll2', 'splat1', 'splat2', 'splat3', 'bump', 'undo', 'won', 'firework1', 'firework2', 'firework3', 'pop', 'tap'];
const bufs = {};
let loading = false, failedAt = -1e9;
function loadAll(ctx) {
  if (loading || performance.now() - failedAt < 30000) return;
  loading = true;
  const decode = (ab) => new Promise((ok, no) => { const p = ctx.decodeAudioData(ab, ok, no); if (p && p.catch) p.catch(no); });   // old Safari: callbacks only
  Promise.all(FILES.map((id) => fetch(`sfx/${id}.wav`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then(decode).then((b) => { bufs[id] = b; })))
    .catch(() => { failedAt = performance.now(); loading = false; });
}
let tone = null, toneCtx = null;
function bus(ctx) {
  if (toneCtx !== ctx) {
    const lp = ctx.createBiquadFilter(), low = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 4200; lp.Q.value = 0.5;
    low.type = 'lowshelf'; low.frequency.value = 220; low.gain.value = 3;
    lp.connect(low); low.connect(fxBus());
    tone = lp; toneCtx = ctx;
  }
  return tone;
}
// a recording, if it is here: rate — its pitch (1 as recorded), vol — 0..1; false — not loaded yet (the caller stands in)
function play(id, { rate = 1, vol = 0.6, delay = 0, lp = 0 } = {}) {
  const ctx = live();
  if (!ctx) return true;   // no sound now (muted, hidden): nothing to stand in for
  if (!bufs[id]) { loadAll(ctx); return false; }
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = bufs[id]; src.playbackRate.value = rate;
  g.gain.value = vol;
  if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.4; src.connect(f); f.connect(g); } else src.connect(g);
  g.connect(bus(ctx));
  src.start(ctx.currentTime + delay);
  return true;
}
const LADDER = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];   // pentatonic, two octaves
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export const sfx = {
  tap() { if (!play('tap', { vol: 0.5 })) note(440, { type: 'triangle', vol: 0.12, dur: 0.1, lp: 1800 }); },
  // the ball sets off: a soft whoosh, longer rolls a little lower
  roll(cells) {
    play(pick(['roll1', 'roll2']), { rate: (1.15 - Math.min(0.35, cells * 0.03)) * vary(0.04), vol: 0.32, lp: 2400 });
  },
  // it stops: a knock on the wall; fresh paint squelches and rings a note that climbs with the share painted
  stop(fresh, share, delay = 0) {
    play('bump', { rate: 0.8 * vary(0.05), vol: fresh ? 0.35 : 0.55, lp: 1800, delay });
    if (!fresh) { haptic(8); return; }
    if (!play(pick(['splat1', 'splat2', 'splat3']), { rate: vary(0.06), vol: 0.4 + Math.min(0.3, fresh * 0.04), lp: 3000, delay })) note(180, { type: 'sine', vol: 0.12, dur: 0.12, to: 120, delay });
    const step = LADDER[Math.min(LADDER.length - 1, Math.floor(share * (LADDER.length - 1)))];
    note(semi(262, step), { type: 'sine', vol: 0.09, a: 0.004, dur: 0.32, delay: delay + 0.02 });
    note(semi(262, step) * 2, { type: 'sine', vol: 0.02, a: 0.004, dur: 0.18, delay: delay + 0.02 });
    haptic(12);
  },
  undo() { if (!play('undo', { vol: 0.45, lp: 2600 })) note(330, { type: 'triangle', vol: 0.1, dur: 0.12, to: 220, lp: 1600 }); },
  // swiped at a wall right next to the ball: a dull little bump
  blocked() { play('bump', { rate: 0.6, vol: 0.3, lp: 1200 }); haptic(6); },
  // no way to finish from here (only undo helps): a soft low bubble
  stuck() { if (!play('pop', { rate: 0.7, vol: 0.4, lp: 1600 })) note(196, { type: 'sine', vol: 0.1, dur: 0.2 }); },
  won() {
    if (!play('won', { vol: 0.6 })) for (const [i, n] of [0, 4, 7, 12, 16].entries()) note(semi(392, n), { type: 'triangle', vol: 0.1, dur: 0.2, delay: i * 0.08, lp: 2000 });
    haptic([20, 40, 20]);
  },
  firework() { play(pick(['firework1', 'firework2', 'firework3']), { rate: vary(0.08), vol: 0.32, lp: 2600 }); },
  sparkle() { play('pop', { rate: 1.3 * vary(0.1), vol: 0.2, lp: 3000 }); },
};
