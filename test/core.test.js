// The rules, the solver, the generator and the made levels: every level can be finished, the fewest moves stored
// for it are right, the first ones are tiny and can never get stuck, and the levels get harder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, parse, roll, solve, carve, generate, rng, tierOf, TIERS, rooms, transpose } from '../public/core.js';
import { LEVELS } from '../public/levels.js';

const play = (rows, dirs) => { const g = new Game(parse(rows)); for (const d of dirs) g.move(d); return g; };

test('rules: the ball rolls to the wall and paints its way; a blocked swipe is not a move', () => {
  const rows = ['######', '#o...#', '####.#', '######'];
  const g = new Game(parse(rows));
  assert.equal(g.left, 4);
  assert.equal(g.move(3), null, 'up: a wall right there');
  assert.equal(g.move(2), null, 'left: a wall right there');
  const m = g.move(0);
  assert.deepEqual([m.from, m.to, m.path.length, m.fresh.length], [7, 10, 3, 3]);
  assert.equal(g.left, 1);
  g.move(1);
  assert.ok(g.won);
  assert.equal(g.moves, 2);
  assert.equal(g.move(2), null, 'no moves after the end');
});

test('rules: rolling over paint again paints nothing new; undo takes back only what the move painted', () => {
  const rows = ['######', '#o...#', '#.##.#', '#....#', '######'];
  const g = new Game(parse(rows));
  g.move(0); g.move(2);
  const m = g.history.at(-1);
  assert.equal(m.fresh.length, 0, 'back over its own paint');
  const left = g.left;
  g.move(1);
  assert.ok(g.left < left);
  g.undo();
  assert.equal(g.left, left);
  assert.equal(g.ball, m.to);
  g.undo(); g.undo();
  assert.equal(g.left, parse(rows).free - 1);
  assert.equal(g.ball, parse(rows).start);
  assert.equal(g.undo(), null, 'nothing more to undo');
});

test('parse: walls all round, one ball', () => {
  assert.throws(() => parse(['#####', '#o...', '#####']), /edge/);
  assert.throws(() => parse(['#####', '#...#', '#####']), /ball/);
});

test('solver: the fewest moves, a way that works, dead states', () => {
  // a ring: the start corner needs four moves (three paint three sides, the fourth the last cell)
  const ring = ['######', '#o...#', '#.##.#', '#....#', '######'];
  const r = solve(parse(ring), { dead: true });
  assert.equal(r.moves, 4);
  assert.ok(play(ring, r.solution).won);
  assert.equal(r.dead, 0, 'a ring can never get stuck');
  // a trap: rolling sideways first leaves the top cell out of reach for good
  const trap = ['#####', '##.##', '#.o.#', '#####'];
  const t = solve(parse(trap), { dead: true });
  assert.equal(t.moves, 4);
  assert.ok(play(trap, t.solution).won);
  assert.equal(t.trapStarts, 2, 'left and right are dead ends');
  const lv = parse(trap), g = new Game(lv);
  g.move(0);
  assert.equal(solve(lv, { ball: g.ball, painted: g.painted }).moves, -1, 'from there it cannot be finished');
});

test('generator: carved rolls are a solution; the same seed makes the same level', () => {
  const rand = rng(5);
  for (let i = 0; i < 300; i++) {
    const { rows, rolls } = carve(rand, TIERS[4]);
    assert.ok(play(rows, rolls).won, 'the rolls it carved finish it:\n' + rows.join('\n'));
  }
  assert.deepEqual(generate(42, TIERS[2]).rows, generate(42, TIERS[2]).rows);
});

test('levels: every made level is finished by a shortest way of exactly the moves stored', () => {
  assert.ok(LEVELS.length >= 150);
  for (const [i, [rows, moves]] of LEVELS.entries()) {
    const lv = parse(rows), r = solve(lv, { cap: 400000 });
    assert.ok(!r.capped, `level ${i + 1}: the solver ran out`);
    assert.equal(r.moves, moves, `level ${i + 1}: fewest moves`);
    assert.ok(play(rows, r.solution).won, `level ${i + 1}: its shortest way finishes it`);
    for (const row of rows) assert.equal(row.length, rows[0].length, `level ${i + 1}: rows of one length`);
  }
});

test('levels: tiny and safe for a child first, then bigger and longer', () => {
  const at = (n) => { const lv = parse(LEVELS[n - 1][0]); return { lv, moves: LEVELS[n - 1][1], cells: (lv.w - 2) * (lv.h - 2) }; };
  assert.equal(at(1).moves, 1, 'the first level is one swipe');
  for (let n = 1; n <= 25; n++) {
    const { lv, moves } = at(n), r = solve(lv, { dead: true });
    assert.equal(r.dead, 0, `level ${n}: can never get stuck`);
    assert.ok(moves <= 8, `level ${n}: short`);
  }
  for (let n = 1; n <= 8; n++) assert.ok(at(n).lv.free <= 12, `level ${n}: tiny`);
  // the fewest moves never drop by more than a little from one level to the next, and rise overall
  for (let n = 2; n <= LEVELS.length; n++) assert.ok(at(n).moves >= at(n - 1).moves - 2, `level ${n}: not much easier than ${n - 1}`);
  const avg = (a, b) => { let s = 0; for (let n = a; n <= b; n++) s += at(n).moves; return s / (b - a + 1); };
  assert.ok(avg(1, 10) < avg(20, 40) && avg(20, 40) < avg(60, 90) && avg(60, 90) < avg(120, 150));
  assert.ok(at(150).cells > at(10).cells * 3, 'bigger mazes later');
  // they fit a phone upright: at most 11 cells across with the walls
  for (const [rows] of LEVELS) assert.ok(rows[0].length <= 11 && rows.length <= 15);
});

test('levels: past the made ones the generator goes on, the same for the same number, and finishable', () => {
  for (const n of [LEVELS.length + 1, LEVELS.length + 7, 500]) {
    const tier = tierOf(n), g = generate((n * 7919) >>> 0, tier);
    assert.ok(g, `level ${n}`);
    assert.ok(play(g.rows, g.solution).won);
    assert.ok(rooms(parse(g.rows)) <= tier.rooms);
  }
});

test('roll: stops before the wall, the path in order', () => {
  const lv = parse(['#######', '#o...##', '#######']);
  const r = roll(lv, lv.start, 0);
  assert.deepEqual(r.path, [9, 10, 11]);
  assert.equal(r.to, 11);
  assert.deepEqual(roll(lv, lv.start, 2).path, []);
});

test('transpose: the same maze across, the same fewest moves', () => {
  for (const n of [5, 40, 120]) {
    const [rows, moves] = LEVELS[n - 1], tr = transpose(rows);
    assert.equal(tr.length, rows[0].length);
    assert.equal(solve(parse(tr)).moves, moves);
  }
});
