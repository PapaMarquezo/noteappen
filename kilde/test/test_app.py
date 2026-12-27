#!/usr/bin/env python3
"""Prøver den bygde siden i en nettleser på iPad-størrelse, med oppdiktede testlåter og uten Firebase.

    pip install playwright && playwright install chromium
    python3 -I kilde/bygg.py
    python3 -I kilde/test/test_app.py [mappe til skjermbilder]
"""
import asyncio
import contextlib
import functools
import http.server
import pathlib
import re
import shutil
import sys
import tempfile
import threading

from playwright.async_api import async_playwright

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))
import lag_testlater  # noqa: E402

FAILED = []


def check(name, ok, seen=''):
    print(('  ok   ' if ok else '  FEIL ') + name + ('' if ok else f'  -> {seen!r}'))
    if not ok:
        FAILED.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextlib.contextmanager
def site():
    """en kopi av siden der Firebase er skrudd av, servert lokalt"""
    with tempfile.TemporaryDirectory() as tmp:
        copy = pathlib.Path(tmp) / 'noteappen'
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns('.git', 'kilde'))
        (copy / 'config.js').write_text('window.NOTEAPP_FIREBASE=null;\n')
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=tmp))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/noteappen/', copy
        finally:
            server.shutdown()


async def settled(page):
    await page.wait_for_function(
        "document.getElementById('busy').hidden&&document.getElementById('spread').children.length>0", timeout=120000)
    await page.wait_for_timeout(500)


async def texts(page, selector):
    return [t.strip() for t in await page.locator(selector).all_inner_texts()]


async def titles(page, ul):
    return await page.locator(f'{ul} .open b').all_inner_texts()


async def open_song(page, title):
    await page.click('#tab-songs')
    await page.locator('#list .open', has_text=title).click()
    await settled(page)


async def drag(page, ul, start, end, touch):
    """drar rad nr. start til der rad nr. end står"""
    handle = await page.locator(f'{ul} li .drag').nth(start).bounding_box()
    target = await page.locator(f'{ul} li').nth(end).bounding_box()
    x, y0 = handle['x'] + handle['width'] / 2, handle['y'] + handle['height'] / 2
    y1 = target['y'] + (target['height'] * .8 if end > start else target['height'] * .2)
    steps = [y0 + (y1 - y0) * i / 12 for i in range(1, 13)]
    if not touch:
        await page.mouse.move(x, y0)
        await page.mouse.down()
        for y in steps:
            await page.mouse.move(x, y)
        await page.mouse.up()
    else:
        cdp = await page.context.new_cdp_session(page)
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y0}]})
        for y in steps:
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y}]})
            await page.wait_for_timeout(30)
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(300)


def release(copy, tag):
    """later som om en ny utgave er lagt ut"""
    sw = copy / 'sw.js'
    sw.write_text(re.sub(r"NAME='noteappen-[^']*'", f"NAME='noteappen-{tag}'", sw.read_text(), count=1))


async def runs(page, tag):
    """venter til appen har byttet til utgaven `tag`"""
    for _ in range(240):
        await page.wait_for_timeout(500)
        with contextlib.suppress(Exception):  # siden laster kanskje akkurat nå
            names = await page.evaluate('caches.keys()')
            waiting = await page.evaluate('navigator.serviceWorker.getRegistration().then(r=>!!r.waiting||!!r.installing)')
            if names == [f'noteappen-{tag}'] and not waiting:
                return True
    return False


async def new_version(browser, shots):
    """en ny utlegging: oppfriskning skal være nok, og er appen i bruk, skal den bare si fra"""
    with site() as (url, copy):
        context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True)
        page = await context.new_page()
        await page.goto(url)
        await page.wait_for_function('navigator.serviceWorker.controller', timeout=120000)
        check('ikke noe varsel første gang', await page.locator('#update').count() == 0)

        release(copy, 'to')
        await page.reload()
        check('én oppfriskning henter den nye', await runs(page, 'to'))

        await page.wait_for_timeout(1500)
        await page.click('#tab-songs')
        release(copy, 'tre')
        await page.evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update())')
        await page.locator('#update').wait_for(timeout=120000)
        await page.screenshot(path=str(shots / '09-ny-versjon.png'))
        check('i bruk: den nye venter til du sier fra', await page.evaluate(
            'navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)'))
        async with page.expect_navigation(timeout=60000):
            await page.locator('#update button').click()
        check('«Oppdater» bytter til den nye', await runs(page, 'tre'))
        check('varselet er borte etterpå', await page.locator('#update').count() == 0)
        await context.close()


async def main(shots):
    songs = lag_testlater.main(tempfile.mkdtemp())
    with site() as (url, _):
        async with async_playwright() as pw:
            browser = await pw.chromium.launch()
            context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True,
                                                service_workers='block', accept_downloads=True)
            page = await context.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            shot = lambda name: page.screenshot(path=str(shots / f'{name}.png'))
            await page.goto(url)
            await page.wait_for_timeout(1000)

            print('Biblioteket')
            for name in ['dur', 'med-h', 'moll', 'opptakt', 'tett']:
                had = await page.evaluate('songs.length')
                await page.set_input_files('#file', str(songs / f'{name}.mscz'))
                await page.wait_for_function(f'songs.length>{had}', timeout=120000)
            check('fem låter lagt inn', len(await titles(page, '#list')) == 5, await titles(page, '#list'))
            check('ingen slett-knapper uten «Rediger liste»', await page.locator('#list .del').count() == 0)
            await page.fill('#find', 'prøve')
            check('søk finner låta', await titles(page, '#list') == ['Prøvelåt i G'], await titles(page, '#list'))
            await page.fill('#find', 'finnes ikke')
            check('søk uten treff', 'Ingen treff.' in await page.inner_text('#list'))
            await page.fill('#find', '')
            await shot('01-laater')

            await page.click('#lib-edit')
            await page.locator('#list li', has_text='Mollvise').locator('.del').click()
            await page.wait_for_timeout(300)
            check('slettet låt er borte', 'Mollvise' not in await titles(page, '#list'))
            await shot('02-slettet')
            await page.locator('#undo button').click()
            await page.wait_for_timeout(500)
            check('«Angre» henter den tilbake', 'Mollvise' in await titles(page, '#list'), await titles(page, '#list'))
            await page.click('#lib-edit')

            print('Setlister')
            await page.click('#tab-sets')
            await page.click('#set-new')
            await page.click('#set-more')
            for title in ['Testvise i F', 'Prøvelåt i G', 'Mollvise']:
                await page.locator('#set-add .open', has_text=title).click()
                await page.wait_for_timeout(150)
            left = await titles(page, '#set-add')
            check('valgte låter forsvinner fra velgeren', sorted(left) == ['Med opptakt', 'Tett med akkorder'], left)
            await page.fill('#pick-find', 'tett')
            check('søk i velgeren', await titles(page, '#set-add') == ['Tett med akkorder'])
            await page.fill('#pick-find', '')
            await shot('03-velger')
            await page.click('#pick-done')
            order = ['1. Testvise i F', '2. Prøvelåt i G', '3. Mollvise']
            check('setlisten har tre låter', await titles(page, '#set-items') == order, await titles(page, '#set-items'))
            await page.wait_for_timeout(500)
            options = await page.locator('#set-items select').nth(2).locator('option').all_inner_texts()
            check('moll-låta får moll-tonearter', options[0] == 'Original (Dm)' and 'D moll' in options, options[:3])
            await shot('04-setliste')

            await drag(page, '#set-items', 2, 0, touch=False)
            got = await titles(page, '#set-items')
            check('dra med mus flytter raden øverst', got == ['1. Mollvise', '2. Testvise i F', '3. Prøvelåt i G'], got)
            await drag(page, '#set-items', 0, 2, touch=True)
            got = await titles(page, '#set-items')
            check('dra med fingeren flytter den nederst igjen', got == order, got)
            saved = await page.evaluate('setlists[0].items.map(x=>songById(x.song).title)')
            check('rekkefølgen er lagret', saved == ['Testvise i F', 'Prøvelåt i G', 'Mollvise'], saved)

            first = page.locator('#set-items li').first.locator('.drop')
            await first.click()
            check('fjerning spør først', await first.inner_text() == 'Ta ut?' and len(await titles(page, '#set-items')) == 3)
            await shot('05-ta-ut')
            await page.locator('#set-name').click()
            check('et trykk et annet sted angrer', await first.inner_text() == '✕', await first.inner_text())
            await first.click()
            await first.click()
            await page.wait_for_timeout(300)
            check('to trykk tar ut', await titles(page, '#set-items') == ['1. Prøvelåt i G', '2. Mollvise'])

            await page.reload()
            await page.wait_for_timeout(2500)
            check('appen åpner på Setlister når det finnes en',
                  await page.get_attribute('#tab-sets', 'aria-pressed') == 'true'
                  and await page.locator('#sets .open').count() == 1)

            print('Toneart')
            await open_song(page, 'Mollvise')
            check('moll oppdages', await page.evaluate('view.song.minor') is True)
            shown = await page.evaluate("$('key').selectedOptions[0].text")
            check('tonearten heter D moll', shown == 'D moll', shown)
            check('ingen tilbake-knapp i original toneart', not await page.is_visible('#orig'))
            await page.click('#up')
            await settled(page)
            check('tilbake-knappen dukker opp', await page.inner_text('#orig') == 'Tilbake til Dm')
            await shot('06-transponert')
            await page.click('#orig')
            await settled(page)
            check('tilbake til original', await page.evaluate('view.key===view.song.orig'))
            await page.click('#edit')
            await page.click('#as-major')
            await page.wait_for_timeout(500)
            shown = await page.evaluate("$('key').selectedOptions[0].text")
            check('kan bytte til dur', shown == 'F dur', shown)
            await page.click('#as-minor')
            await page.click('#edit')
            await page.click('#back')

            await open_song(page, 'Testvise i F')
            check('dur oppdages', await page.evaluate('view.song.minor') is False)
            await page.click('#back')

            print('Opptakt og navnet på H')
            await open_song(page, 'Med opptakt')
            if await page.evaluate("view.mode!=='chords'"):
                await page.click('#m-chords')
                await settled(page)
            names = await page.evaluate("[barName(0),barName(3)]")
            check('opptakten heter Opptakt', names == ['Opptakt', 'Takt 3'], names)
            await page.click('#back')

            async def key_names(hb):
                await page.click('#tab-songs')
                await page.locator('#settings').evaluate('d=>d.open=true')
                await page.select_option('#hb', hb)
                await open_song(page, 'Prøvelåt i G')
                if await page.evaluate("view.mode!=='chords'"):
                    await page.click('#m-chords')
                    await settled(page)
                await shot(f'07-{hb}')
                keys = await page.locator('#key option').all_inner_texts()
                async with page.expect_download() as wait:
                    await page.click('#pdf')
                    await page.locator('.filesheet button', has_text='Last ned').click()
                download = await wait.value
                size = pathlib.Path(await download.path()).stat().st_size
                await page.click('#back')
                return keys, download.suggested_filename, size

            keys, filename, size = await key_names('B')
            check('med B som valg heter tonearten B', 'B dur' in keys and 'H dur' not in keys, keys)
            keys, filename, size = await key_names('H')
            check('med H som valg heter tonearten H', 'H dur' in keys and 'B dur' not in keys, keys)
            check('PDF kan eksporteres', filename.startswith('Prøvelåt i G - G') and size > 5000, (filename, size))

            print('Akkordarket med mange akkorder')
            await open_song(page, 'Tett med akkorder')
            if await page.evaluate("view.mode!=='chords'"):
                await page.click('#m-chords')
                await settled(page)
            check('holder seg på én side', await page.evaluate('view.pages.length') == 1,
                  await page.evaluate('view.pages.length'))
            lines = await page.evaluate('view.song.plan.lines.map(l=>l.length)')
            check('trange linjer deles når siden har plass', max(lines) == 4, lines)
            await shot('08-tett')
            await page.click('#back')

            print('Korte og lange låter')

            async def lowest(title):
                """hvor langt ned på siden det nederste akkordtegnet står, 0–1"""
                await open_song(page, title)
                if await page.evaluate("view.mode!=='chords'"):
                    await page.click('#m-chords')
                    await settled(page)
                found = await page.evaluate("""(()=>{
                    const info=[...view.song.info.values()].pop();
                    return Math.max(...info.hits.flat().map(h=>h.bottom/info.page.h));
                })()""")
                pages = await page.evaluate('view.pages.length')
                await shot(f'10-{title}')
                await page.click('#back')
                return found, pages

            for name in ['lang']:
                had = await page.evaluate('songs.length')
                await page.set_input_files('#file', str(songs / f'{name}.mscz'))
                await page.wait_for_function(f'songs.length>{had}', timeout=120000)
            low, pages = await lowest('Lang vise')
            check('en lang låt fyller siden', low > .8 and pages == 1, (low, pages))
            low, pages = await lowest('Testvise i F')
            check('en kort låt blir stående øverst', low < .4, low)

            check('ingen feil i konsollen', not errors, errors[:5])

            print('Ny versjon')
            await new_version(browser, shots)
            await browser.close()
    print(f'\n{len(FAILED)} feil' if FAILED else '\nAlt gikk bra.')
    return 1 if FAILED else 0


if __name__ == '__main__':
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='skjermbilder-'))
    out.mkdir(parents=True, exist_ok=True)
    print('Skjermbilder:', out)
    sys.exit(asyncio.run(main(out)))
