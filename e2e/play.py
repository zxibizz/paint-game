"""The game in Chromium: pwpy e2e/play.py [game-kit checkout]

- the home screen with a maze solving itself behind it; play starts level 1 (a first visit) with the hint showing;
- a swipe rolls the ball as soon as the finger has gone far enough (before it lifts), all the way to the wall,
  painting its path; a swipe at a wall right next to the ball is not a move; a swipe while it rolls waits for it;
- undo takes the move back; a move into a dead end makes the undo button call, undo quiets it;
- the last cell: the celebration, then the card (with the star for the fewest moves), the next level is saved and
  the next button starts it; the levels sheet opens a level reached before;
- the bot (?bot) finishes a bigger level by itself;
- the maze fits phones upright and on their side, a small phone, a tablet and a desktop, under the top bar.
The shell itself (offline, update, iPhone window, languages) is checked by game-kit's e2e/shell.py.
Screenshots: ~/tmp/e2e/paint/.
"""
import pathlib
import sys

KIT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[2] / 'game-kit')
sys.path.insert(0, str(KIT / 'e2e'))
from common import Check, serve, shots, watch_errors  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

GAME = pathlib.Path(__file__).resolve().parents[1]
OUT = shots(GAME)
SFX = ['roll1', 'roll2', 'splat1', 'splat2', 'splat3', 'bump', 'undo', 'won', 'firework1', 'firework2', 'firework3', 'pop', 'tap']
SOLVE = '''async () => { const { solve } = await import('./core.js'); const g = __paint.game;
  return solve(g.lv, { ball: g.ball, painted: g.painted }).solution; }'''
# a made level with a first move that is already a dead end: [level, that move]
TRAP = '''async () => { const { solve, parse, Game } = await import('./core.js'); const { LEVELS } = await import('./levels.js');
  for (let n = 26; n <= LEVELS.length; n++) { const lv = parse(LEVELS[n - 1][0]);
    for (let d = 0; d < 4; d++) { const g = new Game(lv); if (g.move(d) && solve(lv, { ball: g.ball, painted: g.painted }).moves < 0) return [n, d]; } }
  return null; }'''
KEYS = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']


def main():
    c = Check('paint: play')
    with sync_playwright() as p, serve(GAME) as base:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
        page = ctx.new_page()
        errors = watch_errors(page)
        page.goto(base + '/?lang=ru')
        page.wait_for_selector('#home:not([hidden])')
        page.wait_for_timeout(3500)
        page.screenshot(path=str(OUT / 'home.png'))
        c.ok(page.evaluate('__paint.mode') == 'home', 'the home screen')
        c.ok(page.evaluate('__paint.view.busy(performance.now() / 1000) !== undefined'), 'the demo runs')
        bad = page.evaluate('''async (ids) => { const ctx = new AudioContext(), bad = [];
          for (const id of ids)
            try { const b = await ctx.decodeAudioData(await (await fetch(`sfx/${id}.wav`)).arrayBuffer()); if (b.duration < 0.03) bad.push(id); } catch (e) { bad.push(id); }
          return bad; }''', SFX)
        c.ok(not bad, 'the recordings load and decode: ' + ', '.join(bad))

        page.click('#btnPlay')
        page.wait_for_function('__paint.mode === "play"')
        c.ok(page.evaluate('__paint.n') == 1, 'play: level 1 on a first visit')
        page.wait_for_function('!!__paint.hint', timeout=3000)
        page.screenshot(path=str(OUT / 'hint.png'))
        hint = page.evaluate('__paint.hint.d')
        c.ok(page.evaluate('__paint.game.canMove(__paint.hint.d)'), 'the hint shows by itself on the first level')

        cdp = ctx.new_cdp_session(page)
        touch = lambda kind, px=0, py=0: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if kind == 'touchEnd' else [{'x': px, 'y': py}]})
        STEP = [(30, 4), (4, 30), (-30, 4), (4, -30)]
        # a swipe the other way, at the wall: nothing
        dx, dy = STEP[(hint + 2) % 4]
        touch('touchStart', 200, 500); touch('touchMove', 200 + dx, 500 + dy); touch('touchEnd')
        page.wait_for_timeout(100)
        c.ok(page.evaluate('__paint.game.moves') == 0, 'a swipe at a wall right next to the ball is not a move')
        # the swipe the hint shows: it rolls before the finger lifts
        dx, dy = STEP[hint]
        touch('touchStart', 200, 500); touch('touchMove', 200 + dx, 500 + dy)
        page.wait_for_timeout(60)
        c.ok(page.evaluate('__paint.game.moves') == 1, 'the swipe rolls the ball before the finger lifts')
        touch('touchEnd')
        page.wait_for_timeout(120)
        page.screenshot(path=str(OUT / 'rolling.png'))
        c.ok(page.evaluate('__paint.game.won'), 'level 1: one swipe paints it all')
        page.wait_for_timeout(1000)
        page.screenshot(path=str(OUT / 'celebration.png'))
        page.wait_for_selector('#done:not([hidden])', timeout=4000)
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / 'done.png'))
        c.ok(not page.is_hidden('#perfect'), 'the star for the fewest moves')
        c.ok('"level":2' in (page.evaluate("localStorage.getItem('paint.save')") or ''), 'the next level is saved on the device')
        page.click('#btnNext')
        c.ok(page.evaluate('__paint.n') == 2 and page.evaluate('__paint.mode') == 'play', 'next: level 2')

        # level 2 by the keys, with a swipe while it rolls and an undo on the way
        sol = page.evaluate(SOLVE)
        page.keyboard.press(KEYS[sol[0]])
        page.keyboard.press(KEYS[sol[1]])   # (while it rolls: waits)
        page.wait_for_timeout(900)
        c.ok(page.evaluate('__paint.game.moves') == 2 and page.evaluate('__paint.game.won'), 'a swipe while the ball rolls waits for it')
        page.wait_for_selector('#done:not([hidden])', timeout=4000)
        page.click('#btnReplay')
        c.ok(page.evaluate('__paint.n') == 2 and page.evaluate('__paint.game.moves') == 0, 'again: the same level from the start')
        page.keyboard.press(KEYS[sol[0]])
        page.wait_for_timeout(500)
        left = page.evaluate('__paint.game.left')
        page.click('#btnUndo')
        page.wait_for_timeout(400)
        c.ok(page.evaluate('__paint.game.moves') == 0 and page.evaluate('__paint.game.left') > left, 'undo takes the move and its paint back')

        # a dead end: the undo button calls
        trap = page.evaluate(TRAP)
        c.ok(trap is not None, 'a made level with a dead end exists')
        page.evaluate(f'__paint.start({trap[0]})')
        page.wait_for_timeout(300)
        page.evaluate(f'__paint.move({trap[1]})')
        page.wait_for_function('__paint.stuck', timeout=3000)
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / 'stuck.png'))
        c.ok('pulse' in page.get_attribute('#btnUndo', 'class'), f'level {trap[0]}: a dead end makes the undo button call')
        page.click('#btnUndo', force=True)   # (it pulses: never "stable")
        page.wait_for_timeout(300)
        c.ok(not page.evaluate('__paint.stuck') and 'pulse' not in page.get_attribute('#btnUndo', 'class'), 'undo quiets it')
        # pause
        page.click('#btnPause')
        c.ok(not page.is_hidden('#pause'), 'the pause button pauses')
        page.click('#btnHome')
        page.click('#btnLevels')
        page.wait_for_selector('#levels:not([hidden])')
        page.screenshot(path=str(OUT / 'levels.png'))
        c.ok(page.locator('#levels .lv').count() >= 3, 'the levels sheet lists the levels reached')
        page.locator('#levels .lv').nth(0).click()
        c.ok(page.evaluate('__paint.n') == 1 and page.evaluate('__paint.mode') == 'play', 'a level from the sheet starts')

        # the bot finishes a bigger level
        page.goto(base + '/?lang=ru&bot&level=60')
        page.wait_for_selector('#home:not([hidden])')
        page.click('#btnPlay')
        page.wait_for_timeout(1500)
        page.screenshot(path=str(OUT / 'bot.png'))
        page.wait_for_function('__paint.mode === "won"', timeout=60000)
        page.wait_for_timeout(1200)
        page.screenshot(path=str(OUT / 'bot-won.png'))
        page.wait_for_selector('#done:not([hidden])', timeout=4000)
        page.wait_for_timeout(600)
        page.screenshot(path=str(OUT / 'bot-done.png'))
        box, card = page.evaluate('__paint.view.boardBox()'), page.evaluate("document.querySelector('#done .card').getBoundingClientRect().top")
        c.ok(page.evaluate('__paint.game.won'), 'the bot finishes level 60')

        # sizes: the maze is on the screen, under the top bar
        for name, w, h in [('phone-side', 844, 390), ('small', 360, 640), ('tablet', 820, 1180), ('desktop', 1440, 900)]:
            pg = b.new_page(viewport={'width': w, 'height': h})
            more = watch_errors(pg)
            pg.goto(base + '/?lang=ru&level=150')
            pg.wait_for_selector('#home:not([hidden])')
            pg.click('#btnPlay')
            pg.wait_for_timeout(400)
            box = pg.evaluate('__paint.view.boardBox()')
            bar = pg.evaluate("document.getElementById('btnPause').getBoundingClientRect().bottom")
            c.ok(box['x'] >= 0 and box['x'] + box['w'] <= w + 0.5 and box['y'] >= bar - 1 and box['y'] + box['h'] <= h + 0.5,
                 f'{name}: the maze fits under the bar ({box["x"]:.0f},{box["y"]:.0f} {box["w"]:.0f}×{box["h"]:.0f}, bar {bar:.0f})')
            c.ok(box['w'] / pg.evaluate('__paint.game.lv.w') >= 20, f'{name}: cells a finger can see ({box["w"] / pg.evaluate("__paint.game.lv.w"):.0f} px)')
            pg.screenshot(path=str(OUT / f'{name}.png'))
            if name == 'phone-side':   # the end on a screen on its side: the board stays whole and on the screen
                pg.goto(base + '/?lang=ru&bot&level=30')
                pg.wait_for_selector('#home:not([hidden])')
                pg.click('#btnPlay')
                pg.wait_for_selector('#done:not([hidden])', timeout=60000)
                pg.wait_for_timeout(1500)
                z = pg.evaluate('__paint.view.camZ()')
                c.ok(0.3 <= z <= 1, f'{name}: the finished maze stays visible over the card (zoom {z:.2f})')
                pg.screenshot(path=str(OUT / f'{name}-done.png'))
            errors.extend(more)
            pg.close()
        # (Chromium's note on the kit's double-tap guard, kit/shell.js: it cancels a touchend that a swipe made uncancelable)
        errors = [e for e in errors if 'Ignored attempt to cancel a touchend' not in e]
        c.ok(not errors, 'no errors on the page: ' + '; '.join(errors[:3]))
        b.close()
    c.done()


main()
