#!/usr/bin/env python3
"""Prøver den bygde siden i en nettleser på iPad-størrelse, med oppdiktede testlåter og uten Firebase.

    pip install playwright && playwright install chromium
    python3 -I kilde/bygg.py
    python3 -I kilde/test/test_app.py [mappe til skjermbilder]
"""
import asyncio
import base64
import contextlib
import functools
import http.server
import json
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
    # opened afresh, from the list as the first page (the list over a song has checks of its own)
    await page.evaluate('browsing()&&leaveSong()')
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


async def tool(page, selector):
    """trykker på en knapp som ligger under «Flere valg» (eller ute på linja når man redigerer)"""
    if not await page.is_visible(selector):
        await page.click('#more-open')
    await page.click(selector)


IPAD = ('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 '
        '(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')


async def playing(browser, url, songs, shots):
    """avspillingen: komp av akkordene, melodi av notene, og takta som lyder er merket på siden"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    await context.add_init_script("localStorage.setItem('noteapp-taps','1')")
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(800)
    await page.set_input_files('#file', str(songs / 'sang.mscz'))
    await page.wait_for_function('songs.length>0', timeout=120000)

    async def started():
        await page.wait_for_function("play.run&&document.querySelectorAll('.now rect').length>0", timeout=60000)

    async def tap(at):
        spot = await page.evaluate("""at=>{const i=infoNow(),h=i.hits[view.page].find(x=>x.at===at),r=document.querySelector('.paper').getBoundingClientRect(),f=fitOf(i.page);
            return{x:r.x+((h.l+h.r)/2*f.k+f.left)/794*r.width,y:r.y+h.base*f.k/1123*r.height}}""", at)
        await page.mouse.click(spot['x'], spot['y'])

    await open_song(page, 'Sang med ord')
    await page.evaluate("window.said=[];new MutationObserver(()=>said.push(document.querySelector('#pl-note').textContent))"
                        ".observe(document.querySelector('#pl-note'),{childList:true,characterData:true,subtree:true})")
    await page.click('#play-open')
    await page.wait_for_function("play.tune&&!/Gjør klar/.test(document.querySelector('#pl-note').textContent)", timeout=60000)
    await page.wait_for_timeout(600)
    check('«Avspilling» åpner avspilleren uten å starte', await page.get_attribute('#play-open', 'aria-label') == 'Avspilling'
          and await page.locator('#player').is_visible() and await page.inner_text('#pl-go') == '▶ Start' and await page.evaluate('!play.run'))
    pressed = "()=>[...document.querySelectorAll('#pl-feel [aria-pressed=true]')].map(b=>b.textContent)"
    check('feel står som i notene: straight, 8-deler', await page.evaluate(pressed) == ['Straight', '8-deler'], await page.evaluate(pressed))
    sheet = await page.locator('#stage').bounding_box()
    await page.mouse.click(sheet['x'] + sheet['width'] * .5, sheet['y'] + sheet['height'] * .85)
    check('et trykk på arket legger boksen sammen til en linje, så alle takter kan nås',
          await page.locator('#pl-mix').is_hidden() and await page.inner_text('#pl-go') == '▶ Start'
          and await page.inner_text('#pl-where') == 'Fra start' and await page.evaluate('play.open&&!play.run'))
    await tap(2)
    await page.wait_for_timeout(300)
    check('et trykk på en takt før start merker den, uten å spille', await page.evaluate('play.from===2&&play.shown===2&&!play.run')
          and await page.locator('.now rect').count() == 1)
    await page.click('#pl-set')
    await page.click('#pl-first')
    check('«Fra start» flytter merket til begynnelsen, uten å spille', await page.evaluate('play.from===null&&!play.run')
          and await page.locator('.now').count() == 0)
    await page.click('#pl-go')
    await started()
    await page.wait_for_function("(i=>i>=0&&said.slice(i).some(t=>!t.startsWith('Teller')))(said.findIndex(t=>t.startsWith('Teller')))",
                                 timeout=20000)
    counted = await page.evaluate("[...new Set(said.filter(t=>t.startsWith('Teller')))]")
    check('opptellingen går 1, 2, 3, 4', counted == [f'Teller inn: {n}' for n in (1, 2, 3, 4)], counted)
    check('«Start» starter', await page.inner_text('#pl-go') == '■ Stopp')
    where = await page.inner_text('#pl-where')
    check('mens det spiller: en liten linje nederst, der transponeringen ellers står',
          await page.locator('#tools').is_hidden() and await page.locator('#pl-mix').is_hidden()
          and await page.locator('#pl-tempo').is_visible() and where.startswith(('Takt', 'Teller', 'Opptakt')), where)
    parts = await page.evaluate("[...new Set(play.arr.events.map(e=>e.part))].sort()")
    check('piano, bass, trommer og melodi', parts == ['bass', 'drums', 'melody', 'piano'], parts)
    order = await page.evaluate('play.tune.order')
    check('repetisjonen spilles', order == [0, 1, 0, 1, 2, 3], order)
    await tap(2)
    await page.wait_for_function('play.from===2&&play.run')
    await page.wait_for_function('play.shown===2', timeout=20000)
    check('et trykk på en takt starter der', await page.evaluate('play.arr.bars[play.place].at') == 2)
    await page.screenshot(path=str(shots / '40-spiller.png'))
    was = await page.inner_text('#pl-tempo')
    await page.click('#pl-faster')
    quicker = await page.inner_text('#pl-tempo')
    await page.click('#pl-tempo')
    check('tempoet kan økes, og et trykk på det går tilbake', was != quicker and await page.inner_text('#pl-tempo') == was,
          (was, quicker))
    await page.click('#pl-set')
    check('knappen i linja henter fram valgene, mens det spiller videre', await page.locator('#pl-mix').is_visible()
          and await page.locator('#tools').is_visible() and await page.evaluate('!!play.run'))
    await page.click('[data-mix="drums"]')
    check('et instrument kan slås av', await page.get_attribute('[data-mix="drums"]', 'aria-pressed') == 'false')
    await page.click('[data-mix="drums"]')
    hats = "play.arr.events.filter(e=>e.drum==='hihat'&&e.t<960).map(e=>e.t)"
    await page.click('[data-feel="shuffle"]')
    await page.wait_for_function(f"play.run&&JSON.stringify({hats})==='[0,320,480,800]'", timeout=30000)
    check('shuffle høres med en gang', await page.evaluate(pressed) == ['Shuffle', '8-deler'])
    await page.click('[data-unit="16"]')
    await page.wait_for_function(f"play.run&&{hats}.length===8", timeout=30000)
    kept = await page.evaluate("JSON.parse(localStorage.getItem('noteapp-feel'))[view.song.rec.id]")
    check('feel huskes for låta', kept == {'style': 'shuffle', 'unit': 16}, kept)
    await page.click('[data-feel="straight"]')
    await page.click('[data-unit="8"]')
    check('tilbake til det notene sier: ingenting å huske', await page.evaluate("Object.keys(JSON.parse(localStorage.getItem('noteapp-feel'))).length===0"))
    await page.click('#pl-go')
    check('«Stopp» stopper, og merker hvor «Start» begynner', await page.evaluate('!play.run&&play.shown===play.from')
          and await page.inner_text('#pl-go') == '▶ Start')
    await page.click('#pl-go')
    await started()
    low = await page.evaluate("Math.min(...play.arr.events.filter(e=>e.part==='melody').map(e=>e.p))")
    await page.click('#play-open')
    check('hodetelefonene henter også fram valgene', await page.locator('#pl-mix').is_visible())
    await page.click('#up')
    await page.wait_for_function(f"play.run&&Math.min(...play.arr.events.filter(e=>e.part==='melody').map(e=>e.p))==={low}+1", timeout=60000)
    check('ny toneart høres med en gang', True)
    await page.click('#m-chords')
    await settled(page)
    await started()
    check('takta er merket på akkordarket også', await page.locator('.now rect').count() == 1)
    await page.screenshot(path=str(shots / '41-spiller-akkorder.png'))
    peak = await page.evaluate("""async()=>{const ctx=new OfflineAudioContext(1,44100*6,44100),buffers=await Spill.load(ctx);
        Spill.render(ctx,buffers,play.arr,{tempo:play.tune.tempo,count:false});
        const d=(await ctx.startRendering()).getChannelData(0);let top=0;for(const v of d)top=Math.max(top,Math.abs(v));return top;}""")
    check('det kommer lyd, uten å klippe', .1 < peak < 1, peak)
    # an iPad's speaker plays little under 200 Hz: the bass must be heard by what lies above it
    above = await page.evaluate("""async()=>{const level=async part=>{
        const ctx=new OfflineAudioContext(1,44100*6,44100),buffers=await Spill.load(ctx);
        Spill.render(ctx,buffers,play.arr,{tempo:play.tune.tempo,count:false,
          mute:Object.fromEntries(['piano','bass','drums','melody'].map(k=>[k,k!==part]))});
        const sound=await ctx.startRendering(),small=new OfflineAudioContext(1,sound.length,44100),src=small.createBufferSource();
        let last=src;for(let i=0;i<2;i++){const f=small.createBiquadFilter();f.type='highpass';f.frequency.value=200;last.connect(f);last=f;}
        src.buffer=sound;last.connect(small.destination);src.start();
        const d=(await small.startRendering()).getChannelData(0);let sum=0;for(const v of d)sum+=v*v;
        return 10*Math.log10(sum/d.length);};
      return{bass:await level('bass'),piano:await level('piano')};}""")
    check('bassen høres på en liten høyttaler', above['bass'] > above['piano'] - 4, above)
    await page.click('#pl-close')
    await page.click('#play-open')
    await page.click('#pl-go')
    await started()
    await page.click('#pl-go')
    check('«Stopp» i den lille linja gir siden tilbake slik den var', await page.locator('#player').is_hidden()
          and await page.locator('#tools').is_visible() and await page.evaluate('!play.run&&!play.open'))
    # the MIDI file for Logic: the chords, the melody and the key that is shown
    async with page.expect_download() as wait:
        await tool(page, '#midi')
        await page.locator('.filesheet button', has_text='Last ned').click()
    download = await wait.value
    data = pathlib.Path(await download.path()).read_bytes()
    check('MIDI kan eksporteres, med toneart i navnet', download.suggested_filename.startswith('Sang med ord - ')
          and download.suggested_filename.endswith('.mid'), download.suggested_filename)
    check('MIDI-fila har akkorder og melodi', data[:4] == b'MThd' and data[11] == 3 and b'Akkorder' in data and b'Melodi' in data,
          (data[:14], len(data)))
    check('lukket: stille og umerket', await page.locator('#player').is_hidden() and await page.locator('.now').count() == 0
          and await page.evaluate('!play.run'))

    # newer MuseScore files give no number on the staves inside a part, and a part may be drums
    heard = await page.evaluate(r"""async()=>{const{files}=await prepare(view.song.m,null),name=Object.keys(files).find(n=>/^[^\/]*\.mscx$/.test(n));
        files[name]=files[name].replace(/(<Part[^>]*>\s*)<Staff id="1">/,'$1<Staff>');
        return(await engineTune(files,name)).melody.length;}""")
    check('melodien finnes også når notelinja ikke har nummer i instrumentet', heard > 0, heard)
    drum = await page.evaluate(r"""()=>{const note='<Measure><voice><KeySig><accidental>0</accidental></KeySig><Chord><durationType>whole</durationType><Note><pitch>38</pitch><tpc>16</tpc></Note></Chord></voice></Measure>';
        const xml='<museScore><Score><Part><Staff/><Instrument/></Part><Part><Staff/><Instrument><Drum pitch="38"/></Instrument></Part><Staff id="1">'+note+'</Staff><Staff id="2">'+note+'</Staff></Score></museScore>';
        return[...transposeMscx(xml,2).matchAll(/<pitch>(\d+)<\/pitch>/g)].map(m=>Number(m[1]));}""")
    check('trommenoter flyttes ikke', drum == [40, 38], drum)
    swung = await page.evaluate(r"""async()=>{const{files}=await prepare(view.song.m,null),name=Object.keys(files).find(n=>/^[^\/]*\.mscx$/.test(n));
        const plain=(await engineTune(files,name));
        const style=Object.keys(files).find(n=>n.endsWith('.mss'));
        files[style]=setStyle(setStyle(files[style],'swingUnit','eighth'),'swingRatio',60);
        const with_=(await engineTune(files,name));
        return{set:with_.swung,same:JSON.stringify(plain.melody.map(n=>n.t))===JSON.stringify(with_.melody.map(n=>n.t))};}""")
    check('swing satt i fila blir til feel, og motoren spiller rett', swung == {'set': 8, 'same': True}, swung)

    await page.click('#back')
    check('tilbake til lista: stille', await page.evaluate('!play.run&&!play.open'))
    check('ingen feil i konsollen under avspilling', not errors, errors[:5])
    await context.close()


async def finger(page, start, end, lift=True):
    """en finger fra ett sted til et annet på skjermen"""
    cdp = await page.context.new_cdp_session(page)
    at = lambda p: [{'x': p[0], 'y': p[1]}]
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': at(start)})
    for i in range(1, 11):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': at(
            [a + (b - a) * i / 10 for a, b in zip(start, end)])})
        await page.wait_for_timeout(20)
    if lift:
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(350)
    return cdp


async def lists(browser, url, songs, shots):
    """listene: sveip mot venstre, rader som flytter seg synlig, og siden som ruller med når man drar"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    await context.add_init_script("localStorage.setItem('noteapp-taps','1')")
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(800)
    for i, name in enumerate(['dur', 'moll', 'opptakt', 'tett', 'med-h']):
        await page.set_input_files('#file', str(songs / f'{name}.mscz'))
        await page.wait_for_function(f'songs.length=={i + 1}', timeout=120000)
    await page.click('#tab-songs')

    async def spot(row, x=.8):
        box = await page.locator('#list li').nth(row).bounding_box()
        return [box['x'] + box['width'] * x, box['y'] + box['height'] / 2]

    async def swipe(row, dx, dy=0):
        start = await spot(row)
        await finger(page, start, [start[0] + dx, start[1] + dy])

    was = await titles(page, '#list')
    button = page.locator('#list li').nth(1).locator('.swipe')
    name = page.locator('#list li').nth(1).locator('.open b')
    stood = await name.bounding_box()
    check('knappen ligger skjult til man sveiper', await button.is_hidden())
    await swipe(1, -30)
    check('et lite drag åpner ikke raden', await button.is_hidden() and await page.locator('#song').is_hidden())
    await swipe(1, -40, 90)
    check('å rulle opp og ned åpner ikke raden', await page.locator('#list li.swiped').count() == 0)
    await page.wait_for_timeout(300)
    await page.evaluate('scrollTo(0,0)')
    await swipe(1, -220)
    check('sveip mot venstre viser «Slett»', await button.is_visible() and await button.inner_text() == 'Slett'
          and await page.locator('#song').is_hidden())
    red = 'b=>getComputedStyle(b).backgroundColor'
    check('den er rød, og tittelen blir stående', await button.evaluate(red) == 'rgb(170, 17, 17)'
          and await name.bounding_box() == stood, (await button.evaluate(red), stood))
    await page.screenshot(path=str(shots / '50-sveip.png'))
    await page.mouse.click(400, 900)
    await page.wait_for_timeout(300)
    check('et trykk utenfor lukker raden', await button.is_hidden() and await titles(page, '#list') == was)
    await swipe(1, -220)
    await page.locator('#list li').nth(1).locator('.open').click(position={'x': 200, 'y': 20})
    await page.wait_for_timeout(300)
    check('et trykk på en åpen rad lukker den uten å åpne låta', await button.is_hidden() and await page.locator('#song').is_hidden())
    start = await spot(2)
    await page.mouse.move(*start)
    await page.mouse.down()
    for i in range(1, 9):
        await page.mouse.move(start[0] - 25 * i, start[1])
    await page.mouse.up()
    await page.wait_for_timeout(300)
    check('det virker med mus også, uten å åpne låta', await page.locator('#list li').nth(2).locator('.swipe').is_visible()
          and await page.locator('#song').is_hidden())
    await swipe(1, -220)
    check('bare én rad står åpen', await page.locator('#list li.swiped').count() == 1)
    await button.click()
    await page.wait_for_timeout(120)
    moving = await page.evaluate("document.querySelector('#list li:nth-child(2)').getAnimations().length")
    check('raden går synlig ut', moving > 0 and len(await titles(page, '#list')) == 5, moving)
    await page.wait_for_function("songs.length==4")
    await page.wait_for_timeout(200)
    check('og så er låta slettet', await titles(page, '#list') == was[:1] + was[2:], await titles(page, '#list'))
    await page.locator('#undo button').click()
    await page.wait_for_function("songs.length==5")
    check('«Angre» henter den tilbake og lyser den opp', await titles(page, '#list') == was
          and await page.locator('#list li').nth(1).evaluate("li=>li.classList.contains('landed')"))

    await page.click('#tab-sets')
    await page.click('#set-new')
    await page.click('#set-more')
    for title in was:
        await page.locator('#set-add .open', has_text=title).click()
        await page.wait_for_timeout(120)
    await page.click('#pick-done')
    # the rows are drawn again once the app has seen that the song is in minor: wait for that before touching them
    await page.locator('#set-items li', has_text='Mollvise').locator('option', has_text='Dm').first.wait_for(state='attached', timeout=60000)
    await page.wait_for_timeout(500)
    order = await titles(page, '#set-items')
    names = lambda rows: [t.split('. ', 1)[1] for t in rows]
    box = await page.locator('#set-items li').nth(1).locator('.open').bounding_box()
    await finger(page, [box['x'] + box['width'] * .9, box['y'] + 20], [box['x'] + box['width'] * .9 - 220, box['y'] + 20])
    out = page.locator('#set-items li').nth(1).locator('.swipe')
    check('i setlisten viser sveipet en rød «Ta ut»', await out.is_visible() and await out.inner_text() == 'Ta ut'
          and await out.evaluate(red) == 'rgb(170, 17, 17)', await out.evaluate(red))
    await page.screenshot(path=str(shots / '51-sveip-setliste.png'))
    await out.click()
    await page.wait_for_function("setlists[0].items.length==4")
    check('låta tas ut av setlisten, men blir i biblioteket', names(await titles(page, '#set-items')) == names(order)[:1] + names(order)[2:]
          and await page.evaluate('songs.length') == 5)
    await page.locator('#undo button').click()
    await page.wait_for_function("setlists[0].items.length==5")
    check('«Angre» setter den tilbake på samme plass', await titles(page, '#set-items') == order, await titles(page, '#set-items'))

    # a screen with room for only a couple of rows: the row is held at the edge, and the page follows
    await page.set_viewport_size({'width': 834, 'height': 440})
    await page.evaluate('scrollTo(0,document.body.scrollHeight)')
    await page.wait_for_timeout(200)
    low = await page.evaluate('scrollY')
    handle = await page.locator('#set-items li .drag').last.bounding_box()
    start = [handle['x'] + handle['width'] / 2, handle['y'] + handle['height'] / 2]
    cdp = await finger(page, start, [start[0], 12], lift=False)
    await page.wait_for_function('scrollY===0', timeout=8000)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': start[0], 'y': 13}]})
    await page.wait_for_timeout(300)
    await page.screenshot(path=str(shots / '52-drar.png'))
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(100)
    check('siden ruller med til toppen når man drar dit', low > 100, low)
    got = names(await titles(page, '#set-items'))
    check('og låta havner øverst, fra helt nederst', got == names(order)[-1:] + names(order)[:-1], got)
    check('der den havner, lyser den', await page.locator('#set-items li').first.evaluate("li=>li.classList.contains('landed')"))
    # down again
    handle = await page.locator('#set-items li .drag').first.bounding_box()
    start = [handle['x'] + handle['width'] / 2, handle['y'] + handle['height'] / 2]
    cdp = await finger(page, start, [start[0], 432], lift=False)
    await page.wait_for_timeout(2500)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(300)
    check('og nedover på samme måte', names(await titles(page, '#set-items')) == names(order), await titles(page, '#set-items'))
    far = await page.evaluate('document.body.scrollHeight-innerHeight-scrollY')
    check('siden vokser ikke under den man drar', far >= 0 and await page.evaluate('document.body.scrollHeight') < 1400, far)

    await page.locator('#set-items li').last.locator('.top').click()
    await page.wait_for_timeout(100)
    moving = await page.evaluate("[...document.querySelectorAll('#set-items li')].filter(li=>li.getAnimations().length).length")
    check('«Flytt øverst» viser radene som flytter seg', moving > 1, moving)
    await page.wait_for_function("document.querySelector('#set-items li').getBoundingClientRect().top>=0", timeout=4000)
    check('og ruller dit låta havnet', True)

    await page.evaluate("window.NOTEAPP_VIEWER=true;dispatchEvent(new Event('noteapp-role'))")
    await page.wait_for_timeout(300)
    check('den som bare leser, kan ikke sveipe noe bort', await page.locator('.can-swipe').count() == 0
          and await page.locator('.swipe').count() == 0)
    check('ingen feil i konsollen i listene', not errors, errors[:5])
    await context.close()


async def panel(browser, url, songs, shots):
    """lista som et felt fra siden, over låta som er åpen"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    await context.add_init_script("localStorage.setItem('noteapp-taps','1')")
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(800)
    for i, name in enumerate(['dur', 'moll', 'lang']):
        await page.set_input_files('#file', str(songs / f'{name}.mscz'))
        await page.wait_for_function(f'songs.length=={i + 1}', timeout=120000)
    over = "browsing()&&!$('lib').hidden&&!$('song').hidden"
    shut = "!browsing()&&$('lib').hidden&&!$('song').hidden&&$('scrim').hidden"

    async def outside():
        await page.mouse.click(700, 500)

    await open_song(page, 'Testvise i F')
    check('tittelen står over arket', await page.inner_text('#song-title') == 'Testvise i F')
    check('én side: ingen sideknapper', await page.locator('#paging').is_hidden())
    await page.click('#up')
    await settled(page)
    key = await page.evaluate('view.key')
    await page.click('#back')
    await page.wait_for_timeout(400)
    await page.screenshot(path=str(shots / '60-panel.png'))
    check('lista kommer fra siden, med låta bak', await page.evaluate(over)
          and (await page.locator('#list li.current .open b').inner_text()) == 'Testvise i F')
    await outside()
    check('et trykk utenfor lukker den, og låta står som den sto', await page.evaluate(shut)
          and await page.evaluate('view.key') == key)
    await page.click('#back')
    await page.keyboard.press('Escape')
    check('Esc lukker den også', await page.evaluate(shut))
    await page.click('#back')
    await page.locator('#list .open', has_text='Testvise i F').click()
    check('et trykk på låta som er åpen, går bare tilbake til den', await page.evaluate(shut)
          and await page.evaluate('view.key') == key)
    await page.click('#back')
    await page.locator('#list .open', has_text='Mollvise').click()
    check('en annen låt: lista går bort med en gang', await page.evaluate(shut))
    await settled(page)
    check('og låta åpnes', await page.inner_text('#song-title') == 'Mollvise')

    await page.click('#back')
    await page.locator('#settings').evaluate('d=>d.open=true')
    await page.select_option('#hb', 'B')
    await outside()
    await settled(page)
    keys = await page.locator('#key option').all_inner_texts()
    check('en ny innstilling gjelder når man går tilbake', 'B' in ''.join(keys) and not any(k.startswith('H') for k in keys), keys)
    await page.click('#back')
    await page.select_option('#hb', 'H')
    await outside()
    await settled(page)

    await page.click('#to-sets')
    check('listeknappen åpner setlistene', await page.evaluate(over) and await page.inner_text('#lib-title') == 'Setlister')
    await page.click('#set-new')
    await page.click('#set-more')
    for title in ['Testvise i F', 'Mollvise']:
        await page.locator('#set-add .open', has_text=title).click()
        await page.wait_for_timeout(150)
    await page.click('#pick-done')
    await page.click('#set-start')
    await settled(page)
    place = await page.inner_text('#setpos')
    check('fra setlisten: plassen og neste låt står under tittelen', '1 av 2' in place and 'neste: Mollvise' in place, place)
    check('knappen nederst til høyre sier «Neste låt»', await page.inner_text('#next') == 'Neste låt ›', await page.inner_text('#next'))
    await page.screenshot(path=str(shots / '61-setliste.png'))
    await page.click('#next')
    await settled(page)
    check('og går til neste', await page.inner_text('#song-title') == 'Mollvise')
    await page.click('#to-sets')
    check('listeknappen viser setlisten man spiller fra', await page.locator('#set-view').is_visible())

    # deleting from the panel: another song, then the one that is open
    await page.click('#tab-songs')
    await page.click('#lib-edit')
    await page.locator('#list li', has_text='Lang vise').locator('.del').click()
    await page.wait_for_timeout(900)
    check('en annen låt kan slettes, og den åpne blir stående', await page.evaluate(over)
          and 'Lang vise' not in await titles(page, '#list'))
    await page.locator('#undo button').click()
    await page.wait_for_timeout(600)
    check('«Angre» ligger over lista og virker', 'Lang vise' in await titles(page, '#list'))
    await page.locator('#list li', has_text='Mollvise').locator('.del').click()
    await page.wait_for_timeout(900)
    check('slettes den åpne, er lista hele siden igjen', await page.evaluate(
        "!browsing()&&!$('lib').hidden&&$('song').hidden&&$('scrim').hidden"))
    await page.screenshot(path=str(shots / '62-slettet-apen.png'))
    await page.locator('#undo button').click()
    await page.wait_for_timeout(600)
    check('og «Angre» henter den tilbake', 'Mollvise' in await titles(page, '#list'), await titles(page, '#list'))
    check('ingen feil i konsollen i sidelista', not errors, errors[:5])
    await context.close()


async def first_time(browser, url, songs, shots):
    """en helt ny iPad: bildet av hvor man trykker, og kortet om Hjem-skjermen"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, user_agent=IPAD)
    page = await context.new_page()
    await page.goto(url)
    await page.wait_for_timeout(1500)
    await page.click('#tab-songs')
    check('ikke noe Hjem-skjerm-kort før det finnes låter', await page.locator('#home-card').is_hidden())
    for i, name in enumerate(['lang', 'dur']):
        await page.set_input_files('#file', str(songs / f'{name}.mscz'))
        await page.wait_for_function(f'songs.length=={i + 1}', timeout=120000)
    check('i Safari på iPad vises kortet om Hjem-skjermen', await page.locator('#home-card').is_visible())
    await page.wait_for_function("document.getElementById('offline').textContent==='✓ Klar uten nett'", timeout=120000)
    check('«Klar uten nett» når appen og låtene ligger på enheten', True)
    await page.screenshot(path=str(shots / '17-hjemskjerm.png'))
    await page.click('#home-ok')
    check('«Skjønner» tar kortet bort', await page.locator('#home-card').is_hidden())

    await open_song(page, 'Lang vise')
    check('første låt: bildet av hvor man trykker', await page.locator('#taps').is_visible())
    await page.screenshot(path=str(shots / '18-forste-gang.png'))
    box = await page.locator('#stage').bounding_box()
    await page.mouse.click(box['x'] + box['width'] * .5, box['y'] + box['height'] * .4)
    check('et trykk på bildet går ikke igjennom til arket, og lukker det ikke',
          await page.locator('#taps').is_visible() and not await page.evaluate("$('song').classList.contains('focus')"))
    await page.click('#taps-ok')
    check('«Skjønner» tar det bort', await page.locator('#taps').is_hidden())
    await page.reload()
    await page.wait_for_timeout(2500)
    await page.click('#tab-songs')
    check('kortet kommer ikke igjen', await page.locator('#home-card').is_hidden())
    await open_song(page, 'Testvise i F')
    check('og bildet kommer aldri igjen', await page.locator('#taps').is_hidden())
    await context.close()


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

        # den nye svarer ikke på beskjeden (slik Safari kan gjøre): knappen skal likevel hente den
        await page.wait_for_timeout(1500)
        await page.click('#tab-songs')
        release(copy, 'fire')
        sw = copy / 'sw.js'
        sw.write_text(sw.read_text().replace("if(e.data==='update')self.skipWaiting();", ''))
        await page.evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update())')
        await page.locator('#update').wait_for(timeout=120000)
        async with page.expect_navigation(timeout=90000):
            await page.locator('#update button').click()
        check('«Oppdater» virker også når den nye ikke svarer', await runs(page, 'fire'))
        check('og varselet er borte', await page.locator('#update').count() == 0)
        await context.close()


async def stuck_version(browser):
    """en eldre utgave, der «Oppdater» kunne bli stående: den nye tar over selv og laster siden på nytt"""
    with site() as (url, copy):
        local = copy / 'local.js'
        current = local.read_text()
        local.write_text(current.replace('oppdater:2', 'gammel'))
        context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True)
        page = await context.new_page()
        await page.goto(url)
        await page.wait_for_function('navigator.serviceWorker.controller', timeout=120000)
        await page.click('#tab-songs')
        local.write_text(current)
        release(copy, 'ny')
        async with page.expect_navigation(timeout=120000):
            await page.evaluate('navigator.serviceWorker.getRegistration().then(r=>{r.update()})')
        check('en utgave som sto fast blir byttet av seg selv', await runs(page, 'ny'))
        check('uten varsel etterpå', await page.locator('#update').count() == 0)
        await context.close()


async def main(shots):
    songs = lag_testlater.main(tempfile.mkdtemp())
    with site() as (url, _):
        async with async_playwright() as pw:
            browser = await pw.chromium.launch()
            context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True,
                                                service_workers='block', accept_downloads=True)
            # bildet av hvor man trykker prøves for seg, i first_time
            await context.add_init_script("localStorage.setItem('noteapp-taps','1')")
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
            log = (pathlib.Path(__file__).resolve().parents[2] / 'VERSJONSLOGG.md').read_text()
            newest = log.split('\n## ', 1)[1].split()[0]
            foot = await page.inner_text('#version')
            check('nederst på hovedsiden står nummeret på versjonen', foot.startswith(f'Noteappen {newest} '), foot)
            await page.fill('#find', 'prøve')
            check('søk finner låta', await titles(page, '#list') == ['Prøvelåt i G'], await titles(page, '#list'))
            await page.fill('#find', 'finnes ikke')
            check('søk uten treff', 'Ingen treff.' in await page.inner_text('#list'))
            await page.fill('#find', '')
            await shot('01-laater')

            await page.click('#lib-edit')
            await page.locator('#list li', has_text='Mollvise').locator('.del').click()
            await page.wait_for_timeout(900)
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
            check('moll-låta får moll-tonearter', options[0] == 'Original (Dm)' and 'Dm' in options and 'F' not in options, options[:3])

            top = page.locator('#set-items li').nth(2).locator('.top')
            check('den øverste kan ikke flyttes opp', await page.locator('#set-items li .top').first.is_disabled())
            await top.click()
            await page.wait_for_timeout(300)
            got = await titles(page, '#set-items')
            check('«Flytt øverst» flytter låta øverst', got == ['1. Mollvise', '2. Testvise i F', '3. Prøvelåt i G'], got)
            await drag(page, '#set-items', 0, 2, touch=False)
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
            await page.locator('#set-title').click()
            check('navnet på setlisten er en overskrift, ikke et felt',
                  await page.is_hidden('#set-name') and await page.is_visible('#set-rename'))
            was = await page.inner_text('#set-title')
            await page.click('#set-rename')
            await page.fill('#set-name', 'Julebord')
            await page.press('#set-name', 'Enter')
            check('«Endre navn» gir et felt, og Enter lagrer navnet',
                  await page.inner_text('#set-title') == 'Julebord' and await page.is_hidden('#set-name'))
            await page.click('#set-rename')
            await page.fill('#set-name', was)
            await page.click('#set-name-ok')
            check('et trykk et annet sted angrer', await first.inner_text() == '✕', await first.inner_text())
            await first.click()
            await first.click()
            await page.wait_for_timeout(900)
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
            check('tonearten heter Dm', shown == 'Dm', shown)
            check('ingen tilbake-knapp i original toneart', not await page.is_visible('#orig'))
            await page.click('#up')
            await settled(page)
            back_to = await page.inner_text('#orig')
            check('tilbake-knappen dukker opp', back_to.startswith('↺') and back_to.endswith('Dm'), back_to)
            await shot('06-transponert')
            await page.click('#orig')
            await settled(page)
            check('tilbake til original', await page.evaluate('view.key===view.song.orig'))
            await tool(page, '#edit')
            await page.click('#as-major')
            await page.wait_for_timeout(500)
            shown = await page.evaluate("$('key').selectedOptions[0].text")
            check('kan bytte til dur', shown == 'F', shown)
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
                    await tool(page, '#pdf')
                    await page.locator('.filesheet button', has_text='Last ned').click()
                download = await wait.value
                size = pathlib.Path(await download.path()).stat().st_size
                await page.click('#back')
                return keys, download.suggested_filename, size

            keys, filename, size = await key_names('B')
            check('med B som valg heter tonearten B', 'B' in keys and 'H' not in keys, keys)
            keys, filename, size = await key_names('H')
            check('med H som valg heter tonearten H', 'H' in keys and 'B' not in keys, keys)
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

            print('Innstillinger')
            await page.click('#tab-songs')
            await page.locator('#settings').evaluate('d=>d.open=true')
            got = await texts(page, '#inst option')
            check('instrumentene heter C, B♭ og E♭', got == ['C-instrument', 'B♭-instrument', 'E♭-instrument'], got)
            got = await texts(page, '#hb option')
            check('tonenavnene vises som rekker', got == ['A, H, C', 'A, B, C'], got)
            boxes = [await page.locator(s).bounding_box() for s in ['#inst', '#hb']]
            check('de to valgene står rett under hverandre',
                  abs(boxes[0]['x'] - boxes[1]['x']) < 1 and abs(boxes[0]['width'] - boxes[1]['width']) < 1
                  and boxes[1]['y'] - boxes[0]['y'] - boxes[0]['height'] >= 4, boxes)
            check('sikkerhetskopien ligger i innstillingene', await page.is_visible('#settings #backup'))
            await shot('11-innstillinger')

            print('Delnavn, ringtall og toneart')
            own = await page.evaluate("""(()=>{
                const xml=adaptScore('<StaffText><text>VERS</text></StaffText><StaffText><text>rit.</text></StaffText>');
                return xml.split('</StaffText>').map(x=>x.includes('<frameType>1</frameType>')&&x.includes('<b>'));
            })()""")
            check('delnavn får boks i notene, annen tekst får det ikke', own[:2] == [True, False], own)
            letter = await page.evaluate("adaptScore('<RehearsalMark><text>A</text></RehearsalMark>')")
            check('en enkelt bokstav får sirkel', '<frameType>2</frameType>' in letter, letter)

            async def add(name):
                await page.click('#tab-songs')
                had = await page.evaluate('songs.length')
                await page.set_input_files('#file', str(songs / f'{name}.mscz'))
                await page.wait_for_function(f'songs.length>{had}', timeout=120000)

            async def drawn(title, mode):
                """sidene slik de vises, som SVG"""
                await open_song(page, title)
                if await page.evaluate(f"view.mode!=='{mode}'"):
                    await page.click(f'#m-{mode}')
                    await settled(page)
                return await page.evaluate("Promise.all(view.pages.map(p=>fetch(p.querySelector('img').src).then(r=>r.text())))")

            await add('deler')
            notes = await drawn('Vise med deler', 'notes')
            await shot('12-deler-noter')
            await page.click('#back')
            sheet = await drawn('Vise med deler', 'chords')
            await shot('12-deler-akkorder')
            badge = re.search(r'<g class="KeyBadge"><rect [^>]*>', sheet[0])
            check('tonearten står bare på akkordsiden, i en boks med rette hjørner',
                  'KeyBadge' not in notes[0] and badge and ' rx=' not in badge[0], badge and badge[0])
            head = await page.evaluate('view.song.look.head')
            check('overskriften med ringtallet er den samme i akkordene',
                  head['body'] in sheet[0] and len(head['boxes']) >= 4, len(head['boxes']))
            marks = [(float(h), float(r)) for h, r in
                     re.findall(r'<rect [^>]*height="([\d.]+)" rx="([\d.]+)" class="Mark"', sheet[0])]
            check('delnavnene står i firkanter med avrundede hjørner i akkordene',
                  len(marks) >= 3 and all(abs(r - h * .27) < .2 for h, r in marks), marks)
            framed = re.findall(r'<path\b[^>]*class="(?:RehearsalMark|StaffText)"[^>]*stroke[^>]*>', notes[0])
            check('delnavnene tegnes om i notene også', framed and '#000100' not in notes[0], len(framed))
            await page.click('#back')

            print('Akkorder under systemet')
            await add('under')
            await drawn('Akkorder under', 'chords')

            async def lower():
                return await page.evaluate("Promise.all(view.pages.map(p=>fetch(p.querySelector('img').src).then(r=>r.text())))"
                                           ".then(a=>a.join('').split('class=\"Lower\"').length-1)")
            check('alternativene under systemet står under taktene sine på akkordsiden', await lower() == 3, await lower())
            placed = await page.evaluate("""async()=>{const{files}=await prepare(view.song.m,null);
                const c=readChart(Object.entries(files).find(([n])=>n.endsWith('.mscx'))[1],false);
                return c.bars.map(b=>[b.chords.length,b.under.length]);}""")
            check('de blandes ikke med akkordene takten spilles på',
                  [u for _, u in placed] == [0, 1, 0, 1, 0, 0, 1, 0] and all(n == 1 for n, _ in placed), placed)
            # his second chord style («Harmony B») is drawn, and on the same line as the first
            styles = await page.evaluate("""async()=>{const{files}=await prepare(view.song.m,null);
                const a='<Harmony><root>14</root></Harmony>',b='<Harmony><root>14</root><style>harmony_b</style></Harmony>';
                const s=await drawSigns(files,[{kind:'chord',x:a},{kind:'chord',x:b}]);
                return[a,b].map(x=>s.get('chord|'+x)?.up??null);}""")
            check('akkorder i stil B tegnes på samme linje som de andre',
                  None not in styles and abs(styles[0] - styles[1]) < 3, styles)
            said = await page.evaluate("""async()=>{const{files}=await prepare(view.song.m,null);
                const c=readChart(Object.entries(files).find(([n])=>n.endsWith('.mscx'))[1],false);
                return c.bars.flatMap(b=>b.texts.map(t=>t.x.replace(/<[^>]*>/g,'')));}""")
            check('et versnummer alene kommer ikke med på akkordsiden', '2.' not in said and '2. gang' in said, said)
            await page.click('#back')

            print('Akkorder over linja')
            await add('over')
            sheet = await drawn('Akkorder over', 'chords')
            await shot('14-over')
            read = """async easy=>{const{files}=await prepare(view.song.m,null);
                const c=readChart(Object.entries(files).find(([n])=>n.endsWith('.mscx'))[1],easy);
                const name=x=>idOf(partsOf(new DOMParser().parseFromString(x,'application/xml').documentElement));
                return c.bars.map(b=>[b.chords.map(h=>name(h.x)),b.chords.flatMap(h=>(h.alts||[]).map(name)),b.above.map(h=>name(h.x))]);}"""
            want = [[['14||'], ['17|m|'], []], [['13||'], ['16|m|'], ['15||']], [['15||'], [], []],
                    [['13||'], ['17|m|'], []], [['14||'], [], []], [['15||'], [], ['18|m|']]]
            got = await page.evaluate(read, False)
            check('akkorden på linja spilles, de over er andre valg, også uten kursiv og parentes', got == want, got)
            got = await page.evaluate(read, True)
            check('«Enkel» beholder de andre valgene', got == want, got)
            check('alle de andre valgene står over linja på akkordsiden',
                  ''.join(sheet).count('class="Alternative"') == 5, ''.join(sheet).count('class="Alternative"'))
            # a correction changes the chord that is played and leaves the choices over it
            kept = await page.evaluate("""async()=>{
                const fix=await noteCorrections({m:view.song.m,edits:{full:{'1:0':{was:'13||',to:{r:16,n:'m',b:null}}},easy:{}}},false);
                const{files}=await prepare(view.song.m,null);
                const d=new DOMParser().parseFromString(fix(Object.entries(files).find(([n])=>n.endsWith('.mscx'))[1]),'application/xml');
                return [...d.querySelectorAll('Score > Staff > Measure')][1].querySelectorAll('Harmony').length+' '+
                  [...[...d.querySelectorAll('Score > Staff > Measure')][1].querySelectorAll('Harmony')].map(h=>idOf(partsOf(h))).join(' ');}""")
            check('en rettelse i notene lar de andre valgene stå', kept == '3 16|m| 16|m| 15||', kept)
            await page.click('#back')

            print('Ingen takt alene')
            even = await page.evaluate('[evened([0,8],[0,7,8],16),evened([0,8],[0,4,8],16),evened([0],[0,8,9],12),evened([0,8,9],[0,8,9],17)]')
            check('en linje som ikke fikk plass, deles likt i stedet for å etterlate én takt',
                  even == [[0, 4, 8], None, [0, 4, 8], None], even)
            kept = await page.evaluate('evened([0,9,25],[0,9,20,25,32,38,45,50],51)')
            check('de andre linjene blir stående når en del deles på nytt', kept == [0, 9, 20, 25, 30, 35, 41, 46], kept)

            print('Likt MuseScore')
            seen = await page.evaluate("""async()=>{
                const style=v=>`<museScore version="${v}"><Style><chordStyle>jazz</chordStyle><minMeasureWidth>8</minMeasureWidth></Style></museScore>`;
                const z=new JSZip();z.file('a.mss',style('4.70'));z.file('a.mscx','<museScore version="4.70"><Score></Score></museScore>');
                const{files,jazz}=await prepare(await z.generateAsync({type:'base64'}),null);
                const get=(s,k)=>s.match(new RegExp(`<${k}>([^<]*)<`))?.[1];
                const chord=n=>`<Harmony><root>14</root><name>${n}</name></Harmony>`;
                return{jazz,narrow:[get(files['a.mss'],'minMeasureWidth'),get(adaptStyle(style('4.00')),'minMeasureWidth')],
                    size:[get(files['a.mss'],'chordExtensionMag'),get(files['a.mss'],'chordExtensionAdjust')],
                    signs:['^7','o7','o','omit3','m7'].map(n=>jazzSigns(chord(n)).match(/<name>([^<]*)</)[1])};}""")
            check('takter med lite i får samme minstebredde som i nyere MuseScore', seen['narrow'] == ['6.000', '8'], seen)
            check('7 og 9 står i full størrelse på linjen i jazzoppsettet', seen['jazz'] and seen['size'] == ['1', '0'], seen)
            check('trekant og ring tegnes store, andre navn står urørt',
                  seen['signs'] == ['\u25b37', '\u00b07', '\u00b0', 'omit3', 'm7'], seen)

            cues = await page.evaluate("""cueWords([{head:'1.',lines:['Nå lyser alle stjerner','over tak og tun.']},
                {head:'2.',lines:['Nå lyser alle stjerner','i stille kveld.']},{head:'3.',lines:['Så sover byen,','og fly som en']},
                {head:'',lines:['Fugl, lag deg en vei.']},{head:'2.',lines:['men hvor hører du til,']},{head:'4.',lines:['Kom,','vær her hos oss.']}])
                .map(v=>v.head+' '+v.lines.join('/'))""")
            check('«Tekst» gir bare begynnelsen på hvert vers, uten biter og gjentakelser',
                  cues == ['1. Nå lyser alle stjerner …', '3. Så sover byen …', '4. Kom, vær her hos oss …'], cues)

            alone = await page.evaluate("""hardBreaks([{},{},{jumpAway:false},{jumpAway:true},{},{codaStart:true}]
                .map(b=>({labels:[],texts:[],instr:[],voltas:[],...b})))""")
            check('én takt mellom D.S. og coda får ikke en linje for seg', alone[4] is False and alone[5] is True, alone)

            check('to raske trykk zoomer ikke',
                  await page.evaluate("getComputedStyle(document.getElementById('key')).touchAction") == 'manipulation')

            print('Større og mindre akkorder')

            async def layout():
                await page.evaluate("view.song.charts.get(chartId())")
                await settled(page)
                return await page.evaluate("""(()=>{
                    const hits=view.song.info.get(chartId()).hits,rows={};
                    for(const h of hits[0])rows[Math.round(h.base)]=(rows[Math.round(h.base)]||0)+1;
                    return{zoom:view.song.zoom,perLine:Math.max(...Object.values(rows)),
                        size:Math.round(hits[0].flatMap(h=>h.chords)[0].w),pages:view.pages.length};
                })()""")

            await drawn('Tett med akkorder', 'chords')
            normal = await layout()
            for _ in range(3):
                await tool(page, '#bigger')
                bigger = await layout()
            check('større akkorder gir færre takter per linje',
                  bigger['size'] > normal['size'] * 1.4 and bigger['perLine'] < normal['perLine'], (normal, bigger))
            await shot('16-storre')
            saved = await page.evaluate("localStorage.getItem('noteapp-size')")
            check('størrelsen huskes på enheten', saved and 3 in json.loads(saved).values(), saved)
            await tool(page, '#size-auto')
            again = await layout()
            check('«Auto» gir arket slik det var', again == normal, (normal, again))
            for _ in range(2):
                await tool(page, '#smaller')
                smaller = await layout()
            check('A− gjør akkordene mindre', smaller['size'] < normal['size'] * .85, (normal, smaller))
            check('A− stopper på det minste', await page.is_disabled('#smaller'))
            await tool(page, '#size-auto')
            await layout()
            await page.click('#back')

            print('Takter med mange akkorder')
            await add('blandet')
            await drawn('Blandet', 'chords')
            widths = await page.evaluate("[...view.song.info.values()].pop().hits.flat().slice(0,4).map(h=>Math.round(h.r-h.l))")
            check('takten med mange akkorder er bredere', widths[2] > widths[0] * 1.15, widths)
            await shot('13-blandet')
            await page.click('#back')

            print('Akkordene likt i noter og akkorder')
            await add('valg')

            async def names():
                return await page.evaluate("[...view.song.info.get(view.key+(view.easy?' enkel':'')).hits]"
                                           ".flat().sort((a,b)=>a.at-b.at).flatMap(h=>h.chords.filter(c=>!c.carried)"
                                           ".map(c=>c.p.n))")

            sheet = await drawn('Akkorder til valg', 'chords')
            await shot('15-valg-akkorder')
            got = await names()
            check('akkordene heter det samme som i notene',
                  got == ['', 'm', '', 'm7', '7', '', 'm7b5', '7#5', 'dim7', 'maj9', ''], got)
            check('akkorden i parentes står over som et alternativ', 'class="Alternative"' in sheet[0])
            await tool(page, '#easy')
            await settled(page)
            got = await names()
            check('«Enkel» forenkler bare det som blir lettere av det',
                  got == ['', 'm', '', 'm', '', '', 'm7b5', '7#5', 'dim7', '', ''], got)
            await tool(page, '#full')
            await settled(page)
            await page.click('#back')

            await drawn('Akkorder til valg', 'notes')
            await shot('15-valg-noter')
            # høyden på hvert tegn over den øverste linja, regnet i mellomrom mellom notelinjene
            over = await page.evaluate("""Promise.all(view.pages.slice(0,1).map(p=>fetch(p.querySelector('img').src)
                .then(r=>r.text()).then(svg=>{
                    const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
                    const top=Math.min(...[...doc.querySelectorAll('polyline.StaffLines')]
                        .map(l=>Number(l.getAttribute('points').split(/[ ,]+/)[1])));
                    return [...doc.querySelectorAll('path.Harmony')].map(pathBox).filter(b=>b.b<top&&b.b>top-SP*12)
                        .map(b=>[(top-b.b)/SP,b.l/SP,b.r/SP]);
                }))).then(x=>x[0])""")
            low = min(o[0] for o in over)
            raised = [o for o in over if o[0] > low + 1]
            width = max(o[2] for o in raised) - min(o[1] for o in raised) if raised else 0
            check('akkordene på en linje står på lik høyde, bare alternativet over', 0 < width < 6,
                  (round(low, 1), len(over), len(raised), round(width, 1)))
            await page.click('#back')

            print('Én side')
            await add('nesten')
            pages = await drawn('Nesten to sider', 'notes')
            check('noter som nesten får plass, trekkes sammen til én side', len(pages) == 1, len(pages))
            await shot('14-en-side')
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
                notes = await page.evaluate('view.song.look.reach')
                await shot(f'10-{title}')
                await page.click('#back')
                return found, pages, notes

            for name in ['lang']:
                had = await page.evaluate('songs.length')
                await page.set_input_files('#file', str(songs / f'{name}.mscz'))
                await page.wait_for_function(f'songs.length>{had}', timeout=120000)
            low, pages, notes = await lowest('Lang vise')
            check('akkordene tar omtrent like stor plass som notene', abs(low - notes) < .15 and pages == 1,
                  (low, notes, pages))
            low, pages, notes = await lowest('Testvise i F')
            check('en kort låt blir stående øverst', low < .4, low)

            print('Ord under akkordene')
            await page.set_viewport_size({'width': 834, 'height': 1110})
            await add('sang')
            await add('salme')
            said = """(async()=>{const{files}=await prepare(view.song.m,null);
                return songWords(files['score.mscx']).map(v=>[v.head,v.lines.join(' ')]);})()"""

            async def words_drawn():
                svgs = await page.evaluate("Promise.all(view.pages.map(p=>fetch(p.querySelector('img').src).then(r=>r.text())))")
                return sum(svg.count('class="Words"') for svg in svgs), len(svgs)

            await drawn('Sang med ord', 'chords')
            await page.click('#more-open')
            check('«Tekst» finnes når noten har ord', await page.locator('#words').is_visible())
            check('ordene er av til du slår dem på', (await words_drawn())[0] == 0)
            await tool(page, '#words')
            await settled(page)
            await shot('15-ord')
            got = await page.evaluate(said)
            check('ordene står i den rekkefølgen de synges, delt i A og B',
                  got == [['A', 'Her kommer vi og synger med.'], ['A', 'Der går de nå og ler av det.'],
                          ['B', 'Så blir det natt, og vi går hjem.']], got)
            count, pages = await words_drawn()
            check('ordene tegnes under akkordene, på samme side', count >= 3 and pages == 1, (count, pages))
            await page.click('#back')
            await drawn('Sang med ord', 'chords')
            check('valget huskes for sangen', (await words_drawn())[0] >= 3)
            await tool(page, '#words')
            await settled(page)
            check('og kan slås av igjen', (await words_drawn())[0] == 0)
            await page.click('#back')
            await drawn('Salme med vers', 'chords')
            await tool(page, '#words')
            await settled(page)
            await shot('15-salme')
            got = await page.evaluate(said)
            check('versene som er trykt under notene, følger etter det første, med nummer',
                  [h for h, _ in got] == ['1.', '2.', '3.'] and got[1][1].startswith('Vinden blåser'), got)
            lines = await page.evaluate("""(async()=>{const{files}=await prepare(view.song.m,null);
                return songWords(files['score.mscx'])[0].lines;})()""")
            check('første vers får like lange linjer som versene under',
                  lines == ['Snøen faller', 'ned på byen,', 'lyset brenner', 'i vårt vindu.'], lines)
            await page.click('#back')
            await drawn('Lang vise', 'chords')
            await page.click('#more-open')
            check('uten ord i noten er det ingen «Tekst»-knapp', await page.locator('#words').is_hidden())
            await page.click('#back')

            print('Bunnlinje og filer som dras inn')
            footer = await page.evaluate("""(async()=>{
                const song=view.song,real=signsFor;let seen;
                signsFor=(chart,sizes,footer,...rest)=>{seen=footer;return real(chart,sizes,footer,...rest);};
                await drawChart(song,song.orig,false);signsFor=real;
                const r=await fitPages(song.m,null,null,await noteChange(song,0));
                return[seen,r.mss.match(/<oddFooterC>([^<]*)</)?.[1],r.mss.match(/<showFooter>([^<]*)</)?.[1]];})()""")
            check('akkorder og noter har bunnlinjen din',
                  footer == ['Notert av MAS-B – kun til eget bruk'] * 2 + ['1'], footer)
            await page.click('#tab-songs')
            had = await page.evaluate('songs.length')
            data = base64.b64encode((songs / 'valg.mscz').read_bytes()).decode()
            drop = """([data,name,type])=>{const dt=new DataTransfer();
                dt.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name));
                const e=new DragEvent(type,{dataTransfer:dt,bubbles:true,cancelable:true});document.body.dispatchEvent(e);
                return[e.defaultPrevented,document.getElementById('lib').classList.contains('dropping')];}"""
            over = await page.evaluate(drop, [data, 'dratt-inn.mscz', 'dragover'])
            check('lista viser at den tar imot filen', over == [True, True], over)
            dropped = await page.evaluate(drop, [data, 'dratt-inn.mscz', 'drop'])
            await page.locator('.ask button', has_text='Erstatt').click()
            await page.wait_for_function('document.getElementById("msg").textContent.startsWith("Lagt til")', timeout=120000)
            check('en fil som slippes på lista, legges til', dropped == [True, False] and await page.evaluate('songs.length') >= had,
                  (dropped, had))

            print('Verktøylinja')

            async def bar():
                return await page.evaluate("""(()=>{
                    const r=id=>document.querySelector(id).getBoundingClientRect(),t=r('#tools'),k=r('.keybox');
                    const seen=[...document.querySelectorAll('#tools button,#tools .keybox')]
                        .filter(e=>e.offsetParent&&!e.closest('#more')).map(e=>e.getBoundingClientRect());
                    return{off:Math.round(k.x+k.width/2-(t.x+t.width/2)),high:Math.round(t.height),key:Math.round(k.height),
                        out:seen.filter(b=>b.left<t.left-1||b.right>t.right+1).length,
                        over:seen.some((a,i)=>seen.some((b,j)=>i<j&&a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1))};
                })()""")

            await drawn('Prøvelåt i G', 'chords')
            for width, height in [(744, 1000), (834, 1110), (1194, 750)]:
                await page.set_viewport_size({'width': width, 'height': height})
                await page.click('#up')
                await settled(page)
                got = await bar()
                check(f'{width}: tonearten står midt på, på én linje, også transponert',
                      abs(got['off']) <= 1 and got['high'] <= 66 and got['key'] >= 60 and not got['out'] and not got['over'], got)
                await shot(f'19-linja-{width}')
                await page.click('#orig')
                await settled(page)
            await page.set_viewport_size({'width': 744, 'height': 1000})
            await page.click('#m-notes')
            await settled(page)
            await page.click('#up')
            await settled(page)
            got = await bar()
            check('i notene står oktav på hver side av tonearten, fortsatt på én linje',
                  await page.locator('#oct-up').is_visible() and abs(got['off']) <= 1 and got['high'] <= 66
                  and not got['out'] and not got['over'], got)
            await shot('19-linja-noter')
            await page.set_viewport_size({'width': 375, 'height': 700})
            await page.wait_for_timeout(500)
            got = await bar()
            check('på en telefon deler linja seg uten at noe stikker ut eller overlapper',
                  not got['out'] and not got['over'], got)
            await shot('19-linja-telefon')
            await page.set_viewport_size({'width': 834, 'height': 1110})
            await page.click('#m-chords')
            await settled(page)
            await page.click('#orig')
            await settled(page)

            check('«Verktøy» er lukket til man trykker', await page.locator('#more').is_hidden())
            await page.click('#more-open')
            await shot('20-verktoy')
            check('menyen står innenfor skjermen', await page.evaluate(
                "(r=>r.top>=0&&r.left>=0&&r.right<=innerWidth)(document.getElementById('more').getBoundingClientRect())"))
            focus = await page.evaluate("$('song').classList.contains('focus')")
            box = await page.locator('#stage').bounding_box()
            await page.mouse.click(box['x'] + box['width'] * .5, box['y'] + 60)
            check('et trykk på arket lukker menyen, og gjør ikke noe annet',
                  await page.locator('#more').is_hidden()
                  and await page.evaluate("$('song').classList.contains('focus')") == focus)
            await page.click('#more-open')
            await page.keyboard.press('Escape')
            check('Esc lukker den også', await page.locator('#more').is_hidden())
            await page.click('#back')

            print('Enkel huskes for hver låt')
            await drawn('Akkorder til valg', 'chords')
            await tool(page, '#easy')
            await settled(page)
            await page.click('#back')
            await drawn('Akkorder til valg', 'chords')
            check('«Enkel» står når låta åpnes igjen', await page.get_attribute('#easy', 'aria-pressed') == 'true')
            await page.click('#back')
            await drawn('Testvise i F', 'chords')
            check('men ikke på de andre låtene', await page.get_attribute('#easy', 'aria-pressed') == 'false')
            await page.click('#back')
            await page.click('#tab-sets')
            await page.click('#set-new')
            await page.click('#set-more')
            await page.locator('#set-add .open', has_text='Akkorder til valg').click()
            await page.click('#pick-done')
            await page.click('#set-start')
            await settled(page)
            check('og også fra en setliste', await page.evaluate('view.easy') is True)
            await page.click('#m-chords')
            await settled(page)
            await tool(page, '#full')
            await settled(page)
            await page.click('#back')
            await drawn('Akkorder til valg', 'chords')
            check('det siste valget gjelder overalt', await page.get_attribute('#full', 'aria-pressed') == 'true')
            await page.click('#back')

            print('Angre på en setliste')
            await page.click('#tab-sets')
            before = await page.evaluate('JSON.stringify(setlists.map(s=>[s.id,s.name,s.items.length]).sort())')
            await page.locator('#sets .open').last.click()
            name = await page.inner_text('#set-title')
            check('uten delt bibliotek er det ingen lenke å dele', await page.locator('#set-share').is_hidden())
            await page.click('#set-del')
            await page.wait_for_timeout(300)
            check('ett trykk sletter setlisten, med en angreknapp',
                  name in await page.inner_text('#undo') and await page.evaluate('setlists.length') == len(json.loads(before)) - 1)
            await shot('21-angre-setliste')
            await page.locator('#undo button').click()
            await page.wait_for_timeout(500)
            after = await page.evaluate('JSON.stringify(setlists.map(s=>[s.id,s.name,s.items.length]).sort())')
            check('«Angre» henter den tilbake som den var', after == before and await page.inner_text('#set-title') == name,
                  (before, after))

            print('Samme tittel')
            await page.click('#tab-songs')

            async def again(choice):
                await page.set_input_files('#file', str(songs / 'dur.mscz'))
                await page.locator('.ask').wait_for(timeout=120000)
                if choice == 'Avbryt':
                    await shot('22-samme-tittel')
                await page.locator('.ask button', has_text=choice).click()
                await page.wait_for_function("document.getElementById('msg').textContent!=='Leser …'", timeout=120000)

            async def held():
                return sorted(await page.evaluate("songs.filter(s=>s.title.startsWith('Testvise i F')).map(s=>[s.title,s.added,s.id])"))

            was = await held()
            await again('Avbryt')
            check('«Avbryt» endrer ingenting', await held() == was, await held())
            await again('Behold begge')
            both = await held()
            check('«Behold begge» gir den nye et nummer', [t for t, _, _ in both] == ['Testvise i F', 'Testvise i F (2)']
                  and both[0] == was[0], both)
            await again('Behold begge')
            check('og neste får neste nummer', [t for t, _, _ in await held()][-1] == 'Testvise i F (3)', await held())
            three = await held()
            await again('Erstatt')
            now = await held()
            check('«Erstatt» bytter ut den gamle', [t for t, _, _ in now] == [t for t, _, _ in three] and now[0][1] > three[0][1]
                  and now[0][2] == three[0][2], (three[0], now[0]))
            await shot('23-byttet-ut')
            await page.locator('#undo button').click()
            await page.wait_for_timeout(800)
            check('og «Angre» henter den gamle tilbake', await held() == three, (three, await held()))

            check('ingen feil i konsollen', not errors, errors[:5])

            print('Avspilling')
            await playing(browser, url, songs, shots)

            print('Listene')
            await lists(browser, url, songs, shots)

            print('Lista over låta')
            await panel(browser, url, songs, shots)

            print('Første gang på en iPad')
            await first_time(browser, url, songs, shots)

            print('Ny versjon')
            await new_version(browser, shots)
            await stuck_version(browser)
            await browser.close()
    print(f'\n{len(FAILED)} feil' if FAILED else '\nAlt gikk bra.')
    return 1 if FAILED else 0


if __name__ == '__main__':
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='skjermbilder-'))
    out.mkdir(parents=True, exist_ok=True)
    print('Skjermbilder:', out)
    sys.exit(asyncio.run(main(out)))
