# Paint (paint-game)

Roll the ball and paint the whole maze: no ads, works offline.

A maze puzzle for the family. A glossy ball full of paint sits in a maze of cells; a swipe rolls it one way until it
hits a wall, and every cell it rolls over is painted. Paint every free cell and the level is done: a wave of light
turns the paint into a rainbow picture, fireworks go off, and the next level is a tap away. No timer, no lives: undo
takes back any move, and a move into a dead end (the maze can no longer be finished) makes the undo button call.

For a child of five too: the first level is a single swipe, the first 25 can never get stuck (any swipes finish them
sooner or later), and the first ten show the next move with a finger if the player waits. Then the mazes grow (up to
9×13 cells inside) and need more moves (up to about 20). Every level has its own paint colour. A level done in the
fewest moves gets a star. 200 levels are made in advance and checked; past them the generator goes on by the
level's number.

## How the levels are made

`core.js` carves a maze by rolling: it rolls the ball a random way, digs the cells it rolls over and seals the cell
after the stop, so every earlier roll still stops where it did — the rolls it made are a solution by construction.
The solver (breadth first over the ball's place and what is painted) then finds the fewest moves, one shortest way
and the dead states. `tools/levels.mjs` carves many candidates per tier, keeps the ones that fit the tier (size,
moves, open rooms, the share of dead states), prefers mazes that fill their box, and sorts each tier by moves:
`public/levels.js`. The tests solve every level again.

## Layout

- `public/` — the game, served as it is (no build step):
  - `core.js` — the rules with no browser (the roll, the paint, undo), the solver, the generator and the tiers;
    `levels.js` — the made levels (`tools/levels.mjs` writes it);
  - `view.js` — the drawing, a deep papercut: the maze sunk through sheets of paper, the strip of paint behind the
    ball, the hint, the colours and the confetti at the end; `paper.js` — what it is cut from: the sheets, the outlines
    of cells, the paints and the worlds (backdrop and steps, a new one every ten levels), the game's name;
    `sounds.js` — recorded rolls, splats and fireworks (`sfx/`, CC0, see `CREDITS.md`);
    `client.js` — screens and input;
  - `hubnav.js` — the phone's "back" inside the games hub; `lang.js` and `lang/<code>.js` — the game's words in 13 languages;
  - `version.js`, `sw.js` — the version and the offline cache (`tools/release.mjs` writes both);
  - `kit/` — the shell from [game-kit](https://github.com/zxibizz/game-kit): screen and canvas, sound, saving,
    updates, languages, settings. **Not edited here**: change it in game-kit and run `tools/kit-sync.mjs`.
- `server/` — Node 22 without dependencies: static files and `/healthz`.
- `test/` — `node --test test/*.test.js`: `core.test.js` (the rules, the solver, the generator, every made level),
  `kit.test.js` comes from game-kit.
- `e2e/play.py` — the game in Chromium (`pwpy e2e/play.py`), screenshots in `~/tmp/e2e/paint/`.
- `tools/levels.mjs` — makes `public/levels.js`; `tools/icons.py` — draws the icons with the game itself.

## Develop

```sh
npm start                      # http://localhost:8080 (?level=N starts at a level, ?bot plays by itself)
node --test test/*.test.js
node tools/levels.mjs          # after changing the generator or the tiers (then the tests)
node tools/release.mjs --assets   # after adding or removing a file in public/
```

## Release

Every change in `public/` needs a new version, or devices stay on the old one:

```sh
node tools/release.mjs X.Y.Z   # version.js, sw.js, package.json and the offline file list
git commit -am "release: X.Y.Z" && git tag vX.Y.Z && git push origin main vX.Y.Z
```
