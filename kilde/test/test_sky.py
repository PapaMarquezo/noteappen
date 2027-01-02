#!/usr/bin/env python3
"""Prøver det delte biblioteket med en etterlignet Firebase (fake_firebase.js): eier, leser, «Ny lenke» og fast lenke.

    python3 -I kilde/bygg.py
    python3 -I kilde/test/test_sky.py
"""
import asyncio
import contextlib
import json
import pathlib
import shutil
import sys
import tempfile
import threading
import functools
import http.server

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
    with tempfile.TemporaryDirectory() as tmp:
        copy = pathlib.Path(tmp) / 'noteappen'
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns('.git', 'kilde'))
        (copy / 'config.js').write_text('window.NOTEAPP_FIREBASE={};\n')
        shutil.copy(HERE / 'fake_firebase.js', copy / 'vendor' / 'firebase.js')
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=tmp))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/noteappen/'
        finally:
            server.shutdown()


async def to_list(page, where='songs'):
    """lista, feltet fra siden, med låtene eller setlistene"""
    await page.evaluate('w=>browsing()?showLib(w):openLib(w)', where)


async def open_settings(page):
    """innstillingene, nederst i «⋯»"""
    await page.evaluate('closeLib()')
    if await page.locator('#more').is_hidden():
        await page.click('#more-open')
    if await page.locator('#settings').is_hidden():
        await page.click('#settings-open')


async def main():
    with tempfile.TemporaryDirectory() as tmp, site() as url:
        songs = lag_testlater.main(tmp)
        async with async_playwright() as p:
            browser = await p.chromium.launch()
            context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True,
                                                service_workers='block')
            page = await context.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)[:300]))

            async def server():
                return json.loads(await page.evaluate("localStorage.getItem('fake-server')||'{}'"))

            async def code():
                return (await server())['eier/bibliotek']['kode']

            def held(all_, c):
                return {k.rsplit('/', 1)[1]: v for k, v in all_.items() if k.startswith(f'bibliotek/{c}/songs/')}

            async def listed(count):
                await page.wait_for_function(f"document.querySelectorAll('#list button.open').length=={count}", timeout=60000)

            async def add(name):
                await to_list(page)
                had = len(await page.locator('#list button.open').all())
                await page.set_input_files('#file', str(songs / f'{name}.mscz'))
                await listed(had + 1)

            async def new_link():
                await open_settings(page)
                await page.get_by_role('button', name='Ny lenke', exact=True).click()
                await page.get_by_role('button', name='Lag ny lenke').click()

            async def shared_link():
                await page.locator('#cloud-link').wait_for(timeout=60000)
                return await page.input_value('#cloud-link')

            print('Eieren')
            await page.goto(url)
            await page.evaluate("localStorage.setItem('fake-user','1')")
            await page.reload()
            await page.wait_for_function('window.NOTEAPP_VIEWER===false', timeout=30000)
            await add('dur')
            await add('moll')
            first = await code()
            before = held(await server(), first)
            check('låtene ligger i biblioteket med koden', len(before) == 2, list(before))

            print('Ny lenke')
            await new_link()
            link = await shared_link()
            room = await page.evaluate("""(()=>{const w=document.querySelector('.cloudsheet>div').getBoundingClientRect(),
              f=document.getElementById('cloud-link').getBoundingClientRect();return[w.width,f.width,innerWidth,w.x+w.width/2]})()""")
            check('lenkevinduet er stort nok til å lese og midt på skjermen',
                  room[0] >= min(440, room[2] - 40) and room[1] > 280 and abs(room[3] - room[2] / 2) < 3, room)
            all_ = await server()
            second = all_['eier/bibliotek']['kode']
            check('biblioteket har fått ny kode, og lenken viser den', second != first and link.endswith('#k=' + second),
                  (first, second, link))
            check('alt er flyttet, og ingenting ligger igjen på den gamle',
                  held(all_, second) == before and not held(all_, first) and 'stenges' not in all_['eier/bibliotek'],
                  (len(held(all_, second)), len(held(all_, first)), all_['eier/bibliotek']))
            await page.get_by_role('button', name='Lukk', exact=True).click()
            await to_list(page)
            await listed(2)

            print('Fast lenke')
            async def fixed_link():
                await open_settings(page)
                await page.get_by_role('button', name='Fast lenke', exact=True).click()
            await fixed_link()
            await page.get_by_role('button', name='Lag fast lenke').click()
            await page.locator('#fixed-link').wait_for(timeout=60000)
            fixed = (await page.input_value('#fixed-link')).split('#f=')[1]
            all_ = await server()
            check('den faste lenken peker på biblioteket og har ingen låter selv',
                  list(k for k in all_ if k.startswith(f'bibliotek/{fixed}/')) == [f'bibliotek/{fixed}/songs/peker'], list(all_))
            check('og peker på koden som er i bruk', all_[f'bibliotek/{fixed}/songs/peker']['kode'] == second, all_)
            await page.get_by_role('button', name='Lukk', exact=True).click()

            print('Lenke til en setliste')

            async def make_set():
                await to_list(page, 'sets')
                await page.click('#set-new')
                await page.click('#set-more')
                await page.locator('#set-add .open', has_text='Testvise i F').click()
                await page.click('#pick-done')

            await make_set()
            await page.click('#set-share')
            set_link = await page.input_value('#set-link')
            set_id = await page.evaluate('setlists[0].id')
            check('«Del lenken» gir lenken til biblioteket og setlisten',
                  set_link.endswith(f'#k={second}&liste={set_id}'), set_link)
            await page.get_by_role('button', name='Lukk', exact=True).click()
            await page.evaluate("localStorage.removeItem('fake-user')")
            await page.goto('about:blank')
            await page.goto(set_link)
            await page.locator('#set-view').wait_for(timeout=30000)
            check('i biblioteket står MAS-B på arkene, også for en leser',
                  await page.evaluate('noticeFor(undefined)') == 'Notert av MAS-B – kun til eget bruk')
            check('den som åpner den, kommer rett til setlisten',
                  await page.inner_text('#set-title') == 'Setliste 1' and await page.locator('#set-items li .open').count() == 1)
            check('adressen beholder koden, men ikke setlisten', page.url.endswith('#k=' + second), page.url)
            check('en leser kan verken dele, endre eller slette den',
                  await page.locator('#set-share').is_hidden() and await page.locator('#set-more').is_hidden()
                  and await page.locator('#set-items .swipe').count() == 0)
            await page.wait_for_function("window.NOTEAPP_OFFLINE.songs===true", timeout=30000)
            check('låtene meldes som lagret på enheten', True)

            await page.goto('about:blank')
            await page.goto(url + f'#f={fixed}')
            await to_list(page)
            await listed(2)
            await page.goto('about:blank')
            await page.goto(set_link)
            await page.locator('#set-view').wait_for(timeout=30000)
            check('den med fast lenke beholder den', page.url.endswith('#f=' + fixed)
                  and await page.evaluate("localStorage.getItem('noteapp-fast')") == fixed, page.url)

            print('Appen på Hjem-skjermen')
            home = await context.new_page()
            home.on('pageerror', lambda e: errors.append(str(e)[:300]))
            await home.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true})")
            old = url + '#k=' + 'a' * 20  # en kode som har sluttet å virke
            await home.goto(old)
            await home.wait_for_function("localStorage.getItem('noteapp-kode')==='" + 'a' * 20 + "'", timeout=30000)
            await open_settings(home)
            await home.get_by_role('button', name='Bytt kode').click()
            await home.fill('#cloud-code', set_link)
            await home.get_by_role('button', name='Åpne').click()
            await home.locator('#set-view').wait_for(timeout=30000)
            check('en innlimt setlistelenke åpner setlisten', await home.inner_text('#set-title') == 'Setliste 1')
            await home.goto('about:blank')
            await home.goto(old)
            await to_list(home)
            await home.wait_for_function("document.querySelectorAll('#list button.open').length==2", timeout=30000)
            check('den gamle koden i startadressen tar ikke over igjen',
                  await home.evaluate("localStorage.getItem('noteapp-kode')") == second)
            await home.evaluate("localStorage.removeItem('noteapp-avlost')")
            await home.close()

            await page.goto('about:blank')
            await page.goto(url + f'#k={second}&liste=setliste-finnes-ikke')
            await page.get_by_text('Fant ikke setlisten').wait_for(timeout=30000)
            check('en setliste som er borte, får en beskjed', True)

            await page.goto('about:blank')
            await page.goto(url)
            await page.evaluate("localStorage.setItem('fake-user','1')")
            await page.reload()
            await page.wait_for_function('window.NOTEAPP_VIEWER===false', timeout=30000)
            await to_list(page)
            await listed(2)
            # setlisten tas bort igjen, så tellingene under er som før
            await to_list(page, 'sets')
            await page.locator('#sets .open').click(button='right')
            await page.locator('#sets .swipe button').click()
            await page.wait_for_function('setlists.length==0')
            await page.wait_for_timeout(300)

            print('Når noe går galt')
            await page.evaluate("sessionStorage.setItem('fake-no','set eier')")
            await new_link()
            await page.get_by_text('den gamle virker som før').wait_for(timeout=60000)
            all_ = await server()
            check('svikter byttet, er alt som før',
                  all_['eier/bibliotek']['kode'] == second and held(all_, second) == before
                  and len([k for k in all_ if k.startswith('bibliotek/') and not k.endswith('/peker')]) == 2, list(all_))
            await page.get_by_role('button', name='Avbryt').click()
            await page.evaluate("sessionStorage.setItem('fake-no','delete bibliotek')")
            await new_link()
            await shared_link()
            all_ = await server()
            third = all_['eier/bibliotek']['kode']
            check('kan den gamle ikke slettes med en gang, huskes det',
                  third != second and held(all_, third) == before and all_['eier/bibliotek'].get('stenges') == [second],
                  all_['eier/bibliotek'])
            await page.evaluate("sessionStorage.removeItem('fake-no')")
            await page.reload()
            await page.wait_for_function(
                f"!JSON.parse(localStorage.getItem('fake-server'))['eier/bibliotek'].stenges", timeout=60000)
            all_ = await server()
            check('og gjøres ferdig neste gang', not held(all_, second) and held(all_, third) == before, list(all_))

            check('den faste lenken er flyttet med', all_[f'bibliotek/{fixed}/songs/peker']['kode'] == third, all_)

            print('Eierens andre enheter')
            await page.evaluate(f"localStorage.setItem('noteapp-eier:u1','{first}')")
            await page.reload()
            await page.wait_for_function(f"localStorage.getItem('noteapp-eier:u1')=='{third}'", timeout=60000)
            await page.wait_for_timeout(1500)
            await to_list(page)
            await listed(2)
            check('en enhet med gammel kode går over til den nye', True)

            print('Den som leser')
            await page.evaluate("localStorage.removeItem('fake-user')")
            await page.goto('about:blank')
            await page.goto(url + '#k=' + second)
            await page.wait_for_timeout(2500)
            await to_list(page)
            check('den gamle lenken viser ingen låter', await page.locator('#list button.open').count() == 0)
            await page.goto('about:blank')
            await page.goto(url + '#k=' + third)
            await to_list(page)
            await listed(2)
            await open_settings(page)
            check('en leser har ikke «Ny lenke»',
                  await page.get_by_role('button', name='Ny lenke', exact=True).count() == 0)
            await page.keyboard.press('Escape')
            await to_list(page)
            await page.locator('#list button.open', has_text='Testvise i F').click()
            await page.wait_for_function(
                "document.getElementById('busy').hidden&&document.getElementById('spread').children.length>0",
                timeout=120000)
            check('og ingen knapp for å eksportere PDF', await page.locator('#pdf').is_hidden())
            await page.emulate_media(media='print')
            check('eller skrive ut', await page.locator('#song').is_hidden())
            await page.emulate_media(media='screen')

            print('Den som har den faste lenken')
            await page.goto('about:blank')
            await page.goto(url + '#f=' + fixed)
            await to_list(page)
            await listed(2)
            await open_settings(page)
            check('ser låtene, men kan ikke endre noe',
                  await page.evaluate('window.NOTEAPP_VIEWER') is True
                  and await page.get_by_role('button', name='Fast lenke', exact=True).count() == 0)
            # the owner makes a new link on another device: the fixed link goes along without a reload
            moved = 'n' * 20
            await page.evaluate("""([old,now,f])=>{
                const all=JSON.parse(localStorage.getItem('fake-server'));
                for(const k of Object.keys(all))if(k.startsWith(`bibliotek/${old}/`)){all[k.replace(old,now)]=all[k];delete all[k];}
                all['eier/bibliotek']={kode:now};all[`bibliotek/${f}/songs/peker`]={kode:now};
                localStorage.setItem('fake-server',JSON.stringify(all));}""", [third, moved, fixed])
            await page.reload()
            await to_list(page)
            await listed(2)
            check('og følger med til neste kode', True)
            await page.goto('about:blank')
            await page.goto(url)
            await page.evaluate("localStorage.setItem('fake-user','1')")
            await page.reload()
            await page.wait_for_function('window.NOTEAPP_VIEWER===false', timeout=30000)
            await to_list(page)
            await listed(2)
            await fixed_link()
            await page.get_by_role('button', name='Steng den faste lenken').click()
            await page.get_by_role('button', name='Behold lenken').click()
            all_ = await server()
            check('å stenge den spør først, og «Behold lenken» lar den stå',
                  'eier/fast' in all_ and await page.get_by_role('button', name='Steng den faste lenken').is_visible(), list(all_))
            await page.get_by_role('button', name='Steng den faste lenken').click()
            await page.get_by_role('button', name='Steng lenken').click()
            await page.get_by_text('Den faste lenken er stengt.').wait_for(timeout=60000)
            all_ = await server()
            check('eieren kan stenge den', 'eier/fast' not in all_ and f'bibliotek/{fixed}/songs/peker' not in all_, list(all_))
            await page.evaluate("localStorage.removeItem('fake-user')")
            await page.goto('about:blank')
            await page.goto(url + '#f=' + fixed)
            await page.get_by_text('Den faste lenken er stengt.').first.wait_for(state='attached', timeout=60000)
            check('og da viser den ingen låter', await page.locator('#list button.open').count() == 0)

            check('ingen feil i konsollen', not errors, errors[:5])
            await browser.close()
    print(f'\n{len(FAILED)} feil' if FAILED else '\nAlt gikk bra.')
    return 1 if FAILED else 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
