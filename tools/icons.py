"""Draws the game's icons with the game itself (view.js): pwpy tools/icons.py [game-kit checkout]

A small maze half painted, the paper ball on its way, on the game's backdrop, full bleed (the icons are
maskable: the picture keeps inside the middle 80 %; only the board's plain frame goes past it, which every launcher shape keeps). Writes public/icons/*.png.
"""
import base64
import pathlib
import sys

KIT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[2] / 'game-kit')
sys.path.insert(0, str(KIT / 'e2e'))
from common import serve  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

GAME = pathlib.Path(__file__).resolve().parents[1]
JS = '''async ([size, inner]) => {
  const { createView } = await import('./view.js');
  const { Game, parse } = await import('./core.js');
  const mk = () => { const cv = document.createElement('canvas'); cv.width = cv.height = size; return { cv, ctx: cv.getContext('2d'), W: size, H: size, dpr: 1 }; };
  const c = mk(), back = mk(), v = createView();
  const g = new Game(parse(['#####', '#o..#', '#.#.#', '#...#', '#####']));
  const pad = size * (1 - inner) / 2;
  v.setLevel(g, 1);
  v.layout(c, { insets: { t: 0, r: 0, b: 0, l: 0 } }, back, { top: pad, bottom: pad, left: pad, right: pad });
  for (const d of [0, 1]) v.onMove(g.move(d), 0);
  v.draw(c, g, { time: 0.9 });
  v.draw(c, g, { time: 5 });
  back.ctx.drawImage(c.cv, 0, 0);
  return back.cv.toDataURL('image/png');
}'''

with sync_playwright() as p, serve(GAME) as base:
    page = p.chromium.launch().new_page()
    page.goto(base + '/manifest.webmanifest')   # a page of the origin at its root, for the modules
    for name, size, inner in [('icon-512.png', 512, 0.84), ('icon-192.png', 192, 0.84), ('apple-touch-icon.png', 180, 0.88), ('favicon-64.png', 64, 1.1)]:
        url = page.evaluate(JS, [size, inner])
        (GAME / 'public/icons' / name).write_bytes(base64.b64decode(url.split(',', 1)[1]))
        print(name)
