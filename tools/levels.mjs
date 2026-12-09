#!/usr/bin/env node
// Makes public/levels.js: the hand-made first levels, then levels from the generator (core.js), tier by tier.
// For every slot of a tier it carves many candidates, keeps those that fit (the solver: the fewest moves, the dead
// states), and picks the liveliest (the maze fills its box, more moves, a few open rooms); a tier is then sorted by
// the fewest moves, so the levels get harder one by one. The same run makes the same file.
//   node tools/levels.mjs [count=200] [--show N]
import fs from 'node:fs';
import { TIERS, carve, parse, solve, rooms, rng } from '../public/core.js';

// the first ones by hand, for a child: one swipe, two, a ring
export const HAND = [
  ['#######', '#o....#', '#######'],
  ['######', '#o...#', '####.#', '####.#', '####.#', '######'],
  ['######', '#o...#', '#.##.#', '#.##.#', '#....#', '######'],
];

const args = process.argv.slice(2);
const show = args.includes('--show') ? Number(args[args.indexOf('--show') + 1]) : 0;
const COUNT = Number(args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== '--show') || 200);

function measure(rows, tier) {
  const lv = parse(rows);
  const iw = lv.w - 2, ih = lv.h - 2;
  if (lv.free < tier.free[0] || lv.free > tier.free[1] || iw > tier.w || ih > tier.h || iw < 3 || ih < 3) return null;
  if (tier.fill && (iw < tier.w - 1 || ih < tier.h - 1)) return null;   // uses the board
  const rm = rooms(lv);
  if (rm > tier.rooms) return null;
  const r = solve(lv, { cap: 300000, dead: true });
  if (r.capped || r.moves < tier.moves[0] || r.moves > tier.moves[1] || r.deadShare > tier.dead) return null;
  const fill = lv.free / (iw * ih);
  // livelier: fills its box, more moves within the tier, a little risk later on
  const score = fill * 2 + (r.moves - tier.moves[0]) / (tier.moves[1] - tier.moves[0] + 1) + Math.min(rm, 3) * 0.08 + (tier.dead ? r.deadShare * 0.6 : 0);
  return { rows, moves: r.moves, free: lv.free, dead: +r.deadShare.toFixed(2), fill: +fill.toFixed(2), score };
}

const out = HAND.map((rows) => { const lv = parse(rows), r = solve(lv); return { rows, moves: r.moves, free: lv.free, dead: 0 }; });
const seenRows = new Set(out.map((l) => l.rows.join('/')));
let from = out.length + 1;
for (const [ti, tier] of TIERS.entries()) {
  const to = Math.min(tier.to, COUNT);
  if (to < from) continue;
  const need = to - from + 1, rand = rng(1000 + ti * 7919), pool = [];
  for (let i = 0; i < need * 60 && pool.length < need * 6; i++) {
    const { rows } = carve(rand, tier);
    const key = rows.join('/');
    if (seenRows.has(key)) continue;
    const m = measure(rows, tier);
    if (m) { pool.push(m); seenRows.add(key); }
  }
  // not much easier than where the tier before ended
  const prev = Math.max(...out.map((l) => l.moves)), fit = pool.filter((l) => l.moves >= prev - 2);
  if (fit.length < need) throw new Error(`tier ${ti}: ${fit.length} of ${need}`);
  fit.sort((a, b) => b.score - a.score);
  const pick = fit.slice(0, need).sort((a, b) => a.moves - b.moves || a.free - b.free || a.dead - b.dead);
  out.push(...pick);
  console.log(`tier ${ti} (${from}–${to}): pool ${pool.length} (${fit.length} fit), moves ${pick[0].moves}–${pick.at(-1).moves}, free ${Math.min(...pick.map((l) => l.free))}–${Math.max(...pick.map((l) => l.free))}, dead ≤ ${Math.max(...pick.map((l) => l.dead))}`);
  from = to + 1;
}
if (show) { for (const i of [show - 1]) console.log(i + 1, out[i].moves, out[i].free, out[i].dead, '\n' + out[i].rows.join('\n')); process.exit(0); }
const body = out.map((l) => `  [${JSON.stringify(l.rows)}, ${l.moves}],`).join('\n');
fs.writeFileSync(new URL('../public/levels.js', import.meta.url),
  `// Made by tools/levels.mjs (do not edit): [rows, the fewest moves] per level; '#' wall, '.' free, 'o' the ball.\nexport const LEVELS = [\n${body}\n];\n`);
console.log(`public/levels.js: ${out.length} levels`);
