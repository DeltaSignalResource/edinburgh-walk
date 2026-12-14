"""Headless smoke test: load the game, visit a few spots, save screenshots + console log.
usage: python shoot.py <url> <outdir> [spot indices...]"""
import sys, time, json
from pathlib import Path
from playwright.sync_api import sync_playwright

url, out = sys.argv[1], Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
spots = [int(x) for x in sys.argv[3:]] or [0]
logs = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=[
        '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    t = time.time()
    pg.goto(url)
    pg.wait_for_selector('#loading.ready', timeout=600_000)
    print('loaded in', round(time.time() - t, 1), 's', flush=True)
    pg.screenshot(path=str(out / 'title.jpg'), quality=80)
    pg.evaluate('window.__edi.begin()')
    for i in spots:
        pg.evaluate(f'window.__edi.teleport({i})')
        # let physics settle; frames are slow in software GL
        pg.evaluate('window.__edi.step(90)')
        t1=time.time(); pg.evaluate('window.__edi.draw()'); print('draw', round(time.time()-t1,1),'s', flush=True)
        info = pg.evaluate('({p: window.__edi.player.pos.toArray().map(x=>+x.toFixed(2)), g: window.__edi.player.onGround, calls: window.__edi.renderer.info.render.calls, tris: window.__edi.renderer.info.render.triangles})')
        print('spot', i, info, flush=True)
        pg.screenshot(path=str(out / f'spot_{i:02}.jpg'), quality=82)
    b.close()
(out / 'console.txt').write_text('\n'.join(logs))
print('\n'.join(logs[-25:]))
