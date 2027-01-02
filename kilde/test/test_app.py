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
import zipfile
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


async def to_list(page, where='songs'):
    """lista, feltet fra siden, med låtene eller setlistene"""
    await page.evaluate('w=>browsing()?showLib(w):openLib(w)', where)


async def open_song(page, title):
    # opened afresh, with nothing on the screen first (the list over a song has checks of its own)
    await page.evaluate('view.song&&noSong()')
    await to_list(page)
    await page.locator('#list .open', has_text=title).click()
    await settled(page)


async def act(page, row, name):
    """det en rad tilbyr: høyreklikk åpner den, så knappen"""
    await row.locator('.open').click(button='right')
    await row.locator('.swipe button', has_text=name).click()


async def settings(page):
    """innstillingene, nederst i «⋯»"""
    await page.evaluate('closeLib()')
    if await page.locator('#more').is_hidden():
        await page.click('#more-open')
    await page.click('#settings-open')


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


async def key_list(page):
    """toneartene i valget som kommer når man trykker på «Toneart»"""
    await page.click('#key')
    labels = await page.locator('#keys-grid button').all_inner_texts()
    await page.click('#keys-close')
    return labels


async def tool(page, selector):
    """trykker på en knapp som ligger under «Flere valg» (eller ute på linja når man redigerer)"""
    if not await page.is_visible(selector):
        await page.click('#more-open')
    await page.click(selector)


IPAD = ('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 '
        '(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')


def short_house(path, jump):
    """et kort «1.»-hus: hake over takt 5–6, og repetisjonstegnet først etter takt 7 (med og uten D.S. al Coda)"""
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'demo'))
    import lag_demo
    lag_demo.score(str(path), path.stem, 'x', 0, '4/4', ['[C] c1'] * 11, pickup='c4')
    with zipfile.ZipFile(path) as z:
        files = {n: z.read(n) for n in z.namelist()}
    xml = files['score.mscx'].decode()
    bars = re.findall(r'<Measure[^>]*>.*?</Measure>', xml, re.S)

    def add(i, voice='', measure=''):
        b = re.sub(r'(<voice>)', lambda m: m.group(1) + voice, bars[i], count=1)
        bars[i] = re.sub(r'(<Measure[^>]*>)', lambda m: m.group(1) + measure, b, count=1)

    volta = lambda n: (f'<Spanner type="Volta"><Volta><endHookType>1</endHookType><beginText>{n}.</beginText><endings>{n}</endings></Volta>'
                       '<next><location><measures>1</measures></location></next></Spanner>')
    stop = '<Spanner type="Volta"><prev><location><measures>-1</measures></location></prev></Spanner>'
    add(1, measure='<startRepeat/>' + ('<Marker><text><sym>segno</sym></text><label>segno</label></Marker>' if jump else ''))
    add(4, voice=volta(1))
    add(5, voice=stop)
    add(6, measure='<endRepeat>2</endRepeat>')
    add(7, voice=volta(2))
    add(8, voice=stop)
    if jump:
        add(3, measure='<Marker><style>repeat_right</style><text>To <sym>coda</sym></text><label>coda</label></Marker>')
        add(8, measure='<Jump><style>repeat_right</style><text>D.S. al Coda</text><jumpTo>segno</jumpTo><playUntil>coda</playUntil><continueAt>codab</continueAt></Jump>')
        add(9, measure='<Marker><text><sym>coda</sym></text><label>codab</label></Marker>')
    it = iter(bars)
    files['score.mscx'] = re.sub(r'<Measure[^>]*>.*?</Measure>', lambda m: next(it), xml, flags=re.S).encode()
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, d in files.items():
            z.writestr(n, d)
    return path


async def playing(browser, url, songs, shots):
    """avspillingen: komp av akkordene, melodi av notene, og takta som lyder er merket på siden"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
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
    check('feel står som i notene: straight, 8ths', await page.evaluate(pressed) == ['Straight', '8ths'], await page.evaluate(pressed))
    sheet = await page.locator('#stage').bounding_box()
    await page.mouse.click(sheet['x'] + sheet['width'] * .5, sheet['y'] + sheet['height'] * .85)
    check('et trykk på arket legger boksen sammen til en linje, så alle takter kan nås',
          await page.locator('#pl-mix').is_hidden() and await page.inner_text('#pl-go') == '▶ Start'
          and await page.locator('#pl-from').is_hidden() and await page.evaluate('play.open&&!play.run'))
    await tap(2)
    await page.wait_for_timeout(300)
    check('et trykk på en takt før start merker den, uten å spille', await page.evaluate('play.from===2&&play.shown===2&&!play.run')
          and await page.locator('.now rect').count() == 1)
    chip = await page.inner_text('#pl-from')
    check('og linja sier «Fra takt 3», med ✕', ' '.join(chip.split()) == 'Fra takt 3 ✕' and await page.inner_text('#pl-go') == '▶ Start', chip)
    await page.screenshot(path=str(shots / '39-fra-takt.png'))
    await page.click('#pl-from')
    check('✕ tar valget tilbake', await page.evaluate('play.from===null&&!play.run') and await page.locator('#pl-from').is_hidden()
          and await page.locator('.now').count() == 0 and await page.locator('#pl-go').is_visible())
    await tap(2)
    await tap(2)
    await page.wait_for_timeout(200)
    check('det samme gjør et nytt trykk på takta', await page.evaluate('play.from===null&&!play.run'))
    await tap(2)
    await page.wait_for_timeout(200)
    await page.click('#pl-set')
    check('startknappen sier hvor den begynner', await page.inner_text('#pl-go') == '▶ Start fra takt 3', await page.inner_text('#pl-go'))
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
    check('piano, bass, trommer og melodi, og metronomens klikk som er av til man velger det',
          parts == ['bass', 'click', 'drums', 'melody', 'piano'] and await page.evaluate('!MIX.click'), parts)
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
    await page.evaluate('window.going=play.run')
    check('feel står på én linje til man åpner den', await page.locator('[data-feel="shuffle"]').is_hidden()
          and await page.inner_text('#pl-feel-now') == 'Straight 8ths', await page.inner_text('#pl-feel-now'))
    await page.click('#pl-feel-open')
    await page.click('[data-feel="shuffle"]')
    await page.wait_for_function(f"play.run&&JSON.stringify({hats})==='[0,320,480,800]'", timeout=30000)
    check('shuffle høres med en gang', await page.evaluate(pressed) == ['Shuffle', '8ths'])
    check('og uten å starte på nytt', await page.evaluate('play.run===going'))
    await page.click('[data-unit="16"]')
    await page.wait_for_function(f"play.run&&{hats}.length===8", timeout=30000)
    kept = await page.evaluate("JSON.parse(localStorage.getItem('noteapp-feel'))[view.song.rec.id]")
    check('feel huskes for låta', kept == {'style': 'shuffle', 'unit': 16}, kept)
    await page.click('[data-feel="straight"]')
    await page.click('[data-unit="8"]')
    check('tilbake til det notene sier: ingenting å huske', await page.evaluate("Object.keys(JSON.parse(localStorage.getItem('noteapp-feel'))).length===0"))
    await page.click('#pl-go')
    check('«Stopp» stopper, og merker og sier hvor «Start» begynner', await page.evaluate('!play.run&&play.from===2&&play.shown===2')
          and await page.inner_text('#pl-go') == '▶ Start fra takt 3',
          (await page.evaluate('[play.from,play.shown]'), await page.inner_text('#pl-go')))
    await page.click('#pl-go')
    await started()
    low = await page.evaluate("Math.min(...play.arr.events.filter(e=>e.part==='melody').map(e=>e.p))")
    await page.click('#pl-set')
    check('valgene kommer fram igjen fra linja', await page.locator('#pl-mix').is_visible())
    await page.evaluate('window.later=play.run')
    await page.click('#up')
    await page.wait_for_function(f"play.run&&Math.min(...play.arr.events.filter(e=>e.part==='melody').map(e=>e.p))==={low}+1", timeout=60000)
    check('ny toneart høres med en gang', True)
    check('uten å starte på nytt', await page.evaluate('play.run===window.later'))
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
    await page.click('#pl-go')
    await page.click('#play-open')
    check('uten ✕: hodetelefonene lukker ruta', await page.locator('#pl-close').count() == 0 and await page.locator('#player').is_hidden())
    await page.click('#play-open')
    await page.click('#pl-go')
    await started()
    await page.click('#pl-go')
    check('«Stopp» lar linja stå, klar til å starte igjen', await page.locator('#pl-go').is_visible()
          and await page.locator('#pl-mix').is_hidden() and await page.locator('#tools').is_hidden()
          and await page.evaluate('!play.run&&play.open'))
    await page.click('#play-open')
    check('fra linja henter hodetelefonene fram ruta', await page.locator('#pl-mix').is_visible() and await page.evaluate('play.open'))
    await page.click('#pl-go')
    await started()
    await page.evaluate('window.held=play.run')
    await page.click('#play-open')
    check('mens det spiller: de henter fram ruta uten å stoppe noe', await page.locator('#pl-mix').is_visible()
          and await page.evaluate('play.run===window.held'))
    await page.click('#play-open')
    check('og legger den sammen igjen, fortsatt uten å stoppe', await page.locator('#pl-mix').is_hidden()
          and await page.locator('#pl-go').is_visible() and await page.evaluate('play.run===window.held'))
    await page.click('#pl-go')
    await page.click('#play-open')
    await page.click('#play-open')
    check('stille rute: hodetelefonene tar den bort, og transponeringen er tilbake', await page.locator('#player').is_hidden()
          and await page.locator('#tools').is_visible() and await page.evaluate('!play.open'))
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

    # a breath mark and a section break stop the engine's clock: the melody would come after the chords
    held = await page.evaluate(r"""async()=>{const{files}=await prepare(view.song.m,null),name=Object.keys(files).find(n=>/^[^\/]*\.mscx$/.test(n));
        const plain=await engineTune(files,name);
        files[name]=files[name].replace('</Chord>','</Chord><Breath><symbol>breathMarkComma</symbol><pause>2</pause></Breath>')
;
        // the new section begins after the repeat (a break inside it would change what is repeated)
        const at=files[name].indexOf('<voice>',files[name].indexOf('<voice>')+1);
        files[name]=files[name].slice(0,at)+'<LayoutBreak><subtype>section</subtype><pause>3</pause></LayoutBreak>'+files[name].slice(at);
        const paused=await engineTune(files,name),times=t=>JSON.stringify([t.melody.map(n=>n.t),t.tempo]);
        return{same:times(plain)===times(paused),notes:plain.melody.length};}""")
    check('pustetegn og pauser ved nytt avsnitt forskyver ikke melodien', held['same'] and held['notes'] > 0, held)

    # a way out that is always there: «Avslutt» in the box and in the small bar, and Esc
    async def opened():
        if await page.evaluate('browsing()'):
            await page.click('#back')
        await page.click('#play-open')
        await page.wait_for_function("play.tune&&!/Gjør klar/.test(document.querySelector('#pl-note').textContent)", timeout=60000)

    gone = "!play.open&&!play.run&&document.querySelector('#player').hidden&&!document.querySelector('#tools').hidden"
    await page.evaluate('closePlayer()')
    await opened()
    await page.click('#pl-end')
    check('«Avslutt» i boksen lukker', await page.evaluate(gone))
    await opened()
    await page.click('#pl-go')
    await started()
    check('«Avslutt» står i den lille linja mens det spiller', await page.locator('#pl-quit').is_visible())
    await page.click('#pl-quit')
    check('og stopper og lukker', await page.evaluate(gone) and await page.locator('.now').count() == 0)
    await opened()
    await tap(2)
    await page.click('#pl-set')
    await page.keyboard.press('Escape')
    check('Esc lukker avspillingen', await page.evaluate(gone))
    await opened()
    await page.click('#pl-tabs [data-tab=click]')
    await page.click('#pl-go')
    await page.wait_for_timeout(600)
    for width, height, name in [(390, 844, 'telefon'), (834, 1110, 'ipad')]:
        await page.set_viewport_size({'width': width, 'height': height})
        await page.wait_for_timeout(500)
        box = await page.locator('#player').bounding_box()
        end = await page.locator('#pl-quit, #pl-end').filter(visible=True).bounding_box()
        check(f'«Avslutt» er på skjermen ({name})', box['x'] >= 0 and box['x'] + box['width'] <= width + 1
              and end['x'] >= 0 and end['x'] + end['width'] <= width + 1, (box, end))
        await page.screenshot(path=str(shots / f'39-avslutt-{name}.png'))
    await page.keyboard.press('Escape')
    check('Esc avslutter metronomen også', await page.evaluate(gone))
    await page.evaluate("try{localStorage.setItem('noteapp-tab','play')}catch(e){};play.tab='play'")

    # an iPad can leave the sound engine dead. Then the next tap, or the start itself, takes a new one
    await page.click('#play-open')
    await page.wait_for_function("play.tune&&!/Gjør klar/.test(document.querySelector('#pl-note').textContent)", timeout=60000)
    stopped = "{const at=play.ctx.currentTime;Object.defineProperty(play.ctx,'currentTime',{get:()=>at})}"
    for name, break_it in [('klokka står', stopped),
                           ('den svarer ikke', "async()=>{await play.ctx.suspend();play.ctx.resume=()=>new Promise(()=>{})}"),
                           ('appen har ligget i bakgrunnen', "{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});"
                            "document.dispatchEvent(new Event('visibilitychange'));delete document.visibilityState}"),
                           ('den er lukket', "async()=>{await play.ctx.close()}"),
                           ('klokka står rett etter trykket', "{soundSeen={t:-1,at:performance.now()};" + stopped[1:])]:
        await page.evaluate('window.__old=play.ctx')
        await page.evaluate(break_it)
        await page.wait_for_timeout(1200)
        await page.evaluate('play.full=true;playUi()')
        await page.click('#pl-go')
        await page.wait_for_function('play.run&&play.ctx.currentTime>0', timeout=15000)
        first = await page.evaluate('play.ctx.currentTime')
        await page.wait_for_timeout(300)
        got = await page.evaluate("t=>[play.ctx!==window.__old,play.ctx.state,play.ctx.currentTime>t]", first)
        check(f'lyden kommer igjen når {name}', got == [True, 'running', True], got)
        await page.evaluate("$('pl-go').click()")
        await page.wait_for_timeout(200)
    await page.evaluate('window.__old=play.ctx;closePlayer()')
    await page.click('#play-open')
    await page.wait_for_timeout(300)
    check('en frisk lydmotor beholdes', await page.evaluate('play.ctx===window.__old'))
    await page.evaluate('closePlayer()')

    await page.click('#back')
    check('tilbake til lista: stille', await page.evaluate('!play.run&&!play.open'))

    print('Korte hus')
    for jump, want in [(False, '0 1 2 3 4 5 6 1 2 3 7 8 9 10 11'), (True, '0 1 2 3 4 5 6 1 2 3 7 8 1 2 3 9 10 11')]:
        path = short_house(pathlib.Path(tempfile.mkdtemp()) / f'Kort hus {int(jump)}.mscz', jump)
        had = await page.evaluate('songs.length')
        await page.set_input_files('#file', str(path))
        await page.wait_for_function(f'songs.length>{had}', timeout=120000)
        await open_song(page, path.stem)
        order = await page.evaluate("async()=>(await tuneOf(view.song)).order.join(' ')")
        check('annen gang hoppes det over alt fra «1.» til repetisjonstegnet' + (', også foran D.S. al Coda' if jump else ''), order == want, order)
        await page.click('#back')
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
    """listene: sveip, hold inne og høyreklikk, rader som flytter seg synlig, og lista som ruller med når man drar"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(800)
    for i, name in enumerate(['dur', 'moll', 'opptakt', 'tett', 'med-h']):
        await page.set_input_files('#file', str(songs / f'{name}.mscz'))
        await page.wait_for_function(f'songs.length=={i + 1}', timeout=120000)
    # each song is opened as it is added; the swiping is tried with no song open
    await page.wait_for_timeout(600)
    await page.evaluate("localStorage.removeItem('noteapp-last')")
    await page.reload()
    await page.wait_for_function('songs.length==5', timeout=120000)
    await page.wait_for_timeout(800)
    await page.click('#back')
    await page.wait_for_timeout(400)
    closed = '!view.song&&!view.opening'

    async def spot(row, x=.8):
        box = await page.locator('#list li:not(.letter)').nth(row).bounding_box()
        return [box['x'] + box['width'] * x, box['y'] + box['height'] / 2]

    async def swipe(row, dx, dy=0):
        start = await spot(row)
        await finger(page, start, [start[0] + dx, start[1] + dy])

    was = await titles(page, '#list')
    button = page.locator('#list li:not(.letter)').nth(1).locator('.swipe')
    name = page.locator('#list li:not(.letter)').nth(1).locator('.open b')
    stood = await name.bounding_box()
    check('knappen ligger skjult til man sveiper', await button.is_hidden())
    await swipe(1, -30)
    check('et lite drag åpner ikke raden', await button.is_hidden() and await page.evaluate(closed))
    await page.evaluate("window.__m=[];document.addEventListener('touchmove',e=>__m.push(e.defaultPrevented),{passive:true})")
    await swipe(0, 0, 200)
    still = await page.evaluate('__m.splice(0)')
    check('et drag nedover i en kort liste flytter ingenting bak den', still and all(still), still)
    await swipe(1, -40, 90)
    check('å rulle opp og ned åpner ikke raden', await page.locator('#list li.swiped').count() == 0)
    await page.wait_for_timeout(300)
    await swipe(1, -220)
    soft = await button.evaluate("b=>{const q=b.getBoundingClientRect(),first=b.firstChild.getBoundingClientRect(),s=getComputedStyle(b,'::before');return[first.left-q.left,s.width,s.maskImage||s.webkitMaskImage]}")
    check('knappene begynner i kanten, med en myk toning foran', soft[0] <= 4 and soft[1] == '36px' and 'gradient' in soft[2], soft)
    check('under lista står det hvordan man får flere valg', await page.inner_text('#tip') == 'Sveip eller hold inne for flere valg.', await page.inner_text('#tip'))
    erase = button.locator('button', has_text='Slett')
    check('sveip mot venstre viser «Info» og «Slett»', await button.is_visible() and await button.locator('button').all_inner_texts() == ['Info', 'Slett']
          and await page.evaluate(closed))
    red = 'b=>getComputedStyle(b).backgroundColor'
    got = await erase.evaluate(red)
    check('den er lys rød, og tittelen blir stående', got == 'rgb(249, 228, 228)' and await name.bounding_box() == stood, (got, stood))
    gap = await button.evaluate("b=>{const[a,z]=b.children,q=a.getBoundingClientRect(),w=z.getBoundingClientRect();return[w.left-q.right,q.height,getComputedStyle(a).borderRadius,!!a.querySelector('svg')]}")
    check('knappene er avrundede, med ikon og luft mellom', gap[0] >= 6 and gap[1] >= 44 and gap[2] == '12px' and gap[3], gap)
    await page.screenshot(path=str(shots / '50-sveip.png'))
    await page.mouse.click(400, 900)
    await page.wait_for_timeout(300)
    check('et trykk utenfor lukker raden', await button.is_hidden() and await titles(page, '#list') == was)
    await swipe(1, -220)
    other = await page.locator('#list li:not(.letter)').nth(3).locator('.open').bounding_box()
    await page.touchscreen.tap(other['x'] + 60, other['y'] + other['height'] / 2)
    await page.wait_for_timeout(400)
    check('et trykk på en annen rad lukker bare den åpne: ingenting velges', await button.is_hidden() and await page.evaluate(closed)
          and await page.locator('#list li.swiped').count() == 0 and await page.evaluate('browsing()'))
    check('en kort liste tar ikke imot drag', await page.evaluate("getComputedStyle($('lib-scroll')).touchAction") == 'none'
          and await page.evaluate("getComputedStyle($('lib')).touchAction") == 'none')
    await swipe(1, -220)
    await page.locator('#list li:not(.letter)').nth(1).locator('.open').click(position={'x': 200, 'y': 20})
    await page.wait_for_timeout(300)
    check('et trykk på en åpen rad lukker den uten å åpne låta', await button.is_hidden() and await page.evaluate(closed))
    start = await spot(2)
    await page.mouse.move(*start)
    await page.mouse.down()
    for i in range(1, 9):
        await page.mouse.move(start[0] - 25 * i, start[1])
    await page.mouse.up()
    await page.wait_for_timeout(300)
    check('det virker med mus også, uten å åpne låta', await page.locator('#list li:not(.letter)').nth(2).locator('.swipe').is_visible()
          and await page.evaluate(closed))
    await swipe(1, -220)
    check('bare én rad står åpen', await page.locator('#list li.swiped').count() == 1)
    await page.mouse.click(400, 900)
    held = await spot(2)
    cdp = await page.context.new_cdp_session(page)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': held[0] - 200, 'y': held[1]}]})
    await page.wait_for_timeout(800)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(300)
    check('en finger som holdes stille, åpner også raden, uten å åpne låta',
          await page.locator('#list li:not(.letter)').nth(2).locator('.swipe').is_visible() and await page.evaluate(closed))
    await page.mouse.click(400, 900)
    await page.locator('#list li:not(.letter)').nth(3).locator('.open').click(button='right')
    await page.wait_for_timeout(300)
    check('og høyreklikk', await page.locator('#list li:not(.letter)').nth(3).locator('.swipe').is_visible() and await page.evaluate(closed))
    await swipe(1, -220)
    await erase.click()
    await page.wait_for_timeout(120)
    moving = await page.evaluate("document.querySelectorAll('#list li:not(.letter)')[1].getAnimations().length")
    check('raden går synlig ut', moving > 0 and len(await titles(page, '#list')) == 5, moving)
    await page.wait_for_function("songs.length==4")
    await page.wait_for_timeout(200)
    check('og så er låta slettet', await titles(page, '#list') == was[:1] + was[2:], await titles(page, '#list'))
    await page.locator('#undo button').click()
    await page.wait_for_function("songs.length==5")
    check('«Angre» henter den tilbake', await titles(page, '#list') == was)

    await page.click('#to-sets')
    await page.click('#set-new')
    await page.click('#set-more')
    for title in was:
        await page.locator('#set-add .open', has_text=title).click()
        await page.wait_for_timeout(120)
    await page.click('#pick-done')
    # the rows are drawn again once the app has seen that the song is in minor: wait for that before touching them
    await page.locator('#set-items li', has_text='Mollvise').locator('.keypill', has_text='Dm').wait_for(timeout=60000)
    await page.wait_for_timeout(500)
    order = await titles(page, '#set-items')
    check('ingen knapper i radene utenom håndtaket og tonearten',
          await page.locator('#set-items li > button:not(.drag):not(.open):not(.keypill)').count() == 0)
    box = await page.locator('#set-items li').nth(1).locator('.open').bounding_box()
    await finger(page, [box['x'] + box['width'] * .9, box['y'] + 20], [box['x'] + box['width'] * .9 - 220, box['y'] + 20])
    row = page.locator('#set-items li').nth(1)
    out = row.locator('.swipe button', has_text='Fjern')
    check('i setlisten viser sveipet «Øverst», «Info» og en rød «Fjern»', await out.is_visible()
          and await row.locator('.swipe button').all_inner_texts() == ['Øverst', 'Info', 'Fjern'] and await out.evaluate(red) == 'rgb(249, 228, 228)',
          await out.evaluate(red))
    await page.screenshot(path=str(shots / '51-sveip-setliste.png'))
    await out.click()
    await page.wait_for_function("setlists[0].items.length==4")
    check('låta tas ut av setlisten, men blir i biblioteket', await titles(page, '#set-items') == order[:1] + order[2:]
          and await page.evaluate('songs.length') == 5)
    await page.locator('#undo button').click()
    await page.wait_for_function("setlists[0].items.length==5")
    check('«Angre» setter den tilbake på samme plass', await titles(page, '#set-items') == order, await titles(page, '#set-items'))

    # a screen with room for only a couple of rows: the row is held at the edge, and the list follows
    await page.set_viewport_size({'width': 834, 'height': 440})
    await page.wait_for_timeout(300)
    await page.evaluate("$('lib-scroll').scrollTop=1e4")
    await page.wait_for_timeout(200)
    at, edge = await page.evaluate("[$('lib-scroll').scrollTop,$('lib-scroll').getBoundingClientRect().top]")
    handle = await page.locator('#set-items li .drag').last.bounding_box()
    start = [handle['x'] + handle['width'] / 2, handle['y'] + handle['height'] / 2]
    cdp = await finger(page, start, [start[0], edge + 8], lift=False)
    await page.wait_for_function("$('lib-scroll').scrollTop===0", timeout=8000)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': start[0], 'y': edge + 9}]})
    await page.wait_for_timeout(300)
    await page.screenshot(path=str(shots / '52-drar.png'))
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(100)
    check('lista ruller med til toppen når man drar dit', at > 60, at)
    got = await titles(page, '#set-items')
    check('og låta havner øverst, fra helt nederst', got == order[-1:] + order[:-1], got)
    # down again
    await page.evaluate("$('lib-scroll').scrollTop=0")
    await page.wait_for_timeout(200)
    handle = await page.locator('#set-items li .drag').first.bounding_box()
    start = [handle['x'] + handle['width'] / 2, handle['y'] + handle['height'] / 2]
    cdp = await finger(page, start, [start[0], 432], lift=False)
    await page.wait_for_timeout(2500)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(300)
    check('og nedover på samme måte', await titles(page, '#set-items') == order, await titles(page, '#set-items'))
    tall = await page.evaluate("$('lib-scroll').scrollHeight")
    check('lista vokser ikke under den man drar', tall < 1000, tall)

    await act(page, page.locator('#set-items li').last, 'Øverst')
    await page.wait_for_timeout(100)
    moving = await page.evaluate("[...document.querySelectorAll('#set-items li')].filter(li=>li.getAnimations().length).length")
    check('«Øverst» viser radene som flytter seg', moving > 1, moving)
    check('uten å farge noen av dem', await page.locator('#set-items li.landed').count() == 0)
    await page.wait_for_function("document.querySelector('#set-items li').getBoundingClientRect().top"
                                 ">=$('lib-scroll').getBoundingClientRect().top-1", timeout=4000)
    check('og ruller dit låta havnet', True)

    # a deleted song is out of its setlists, and «Angre» puts it back where it stood
    inside = lambda: page.evaluate("setlists.filter(s=>!s.gone).map(s=>s.items.map(i=>i.song))")
    stood = await inside()
    third = stood[0][2]
    await page.evaluate("id=>remove(songs.find(x=>x.id===id))", third)
    await page.wait_for_function('songs.length==4')
    await page.wait_for_timeout(500)
    now = await inside()
    check('en slettet låt tas ut av setlisten', now == [[x for x in stood[0] if x != third]]
          and 'Slettet låt' not in await page.inner_text('#set-items'), now)
    await page.locator('#undo button').click()
    await page.wait_for_function('songs.length==5')
    await page.wait_for_timeout(500)
    check('og «Angre» setter den inn på samme plass', await inside() == stood, (await inside(), stood))
    ghost = "setlists[0].items.splice(1,0,{song:'borte',key:null});renderSets()"
    await page.evaluate(ghost)
    await page.evaluate('sweepSets()')
    await page.wait_for_timeout(300)
    check('en gammel «Slettet låt» ryddes bort', await inside() == stood and 'Slettet låt' not in await page.inner_text('#set-items'), await inside())
    await page.evaluate("window.NOTEAPP_CACHED=true;" + ghost + ";sweepSets()")
    check('men aldri før biblioteket er lest i sin helhet', len((await inside())[0]) == len(stood[0]) + 1)
    await page.evaluate('window.NOTEAPP_CACHED=false;sweepSets()')
    await page.wait_for_timeout(300)
    await page.set_viewport_size({'width': 834, 'height': 1110})

    # a whole setlist is removed the same way as a song
    await page.click('#set-back')
    name = (await titles(page, '#sets'))[0]
    had = await page.evaluate('JSON.stringify(setlists.map(s=>[s.id,s.name,s.items.map(i=>i.song)]))')
    await act(page, page.locator('#sets li').first, 'Slett')
    await page.wait_for_function('setlists.length==0')
    check('en setliste slettes med sveipet, og låtene blir', name in await page.inner_text('#undo')
          and await page.evaluate('songs.length') == 5)
    await page.screenshot(path=str(shots / '53-slettet-setliste.png'))
    await page.locator('#undo button').click()
    await page.wait_for_function('setlists.length==1')
    check('«Angre» henter setlisten tilbake som den var',
          await page.evaluate('JSON.stringify(setlists.map(s=>[s.id,s.name,s.items.map(i=>i.song)]))') == had
          and await titles(page, '#sets') == [name])

    await page.evaluate("window.NOTEAPP_VIEWER=true;dispatchEvent(new Event('noteapp-role'))")
    await page.click('#sets .open')
    await page.wait_for_timeout(300)
    check('den som bare leser, kan ikke sveipe noe bort', await page.locator('.can-swipe').count() == 0
          and await page.locator('.swipe').count() == 0)
    check('og ser ingen pluss', await page.locator('.fab:visible').count() == 0 and await page.locator('#add-file').is_hidden())
    check('ingen feil i konsollen i listene', not errors, errors[:5])
    await context.close()


async def chart_press(page, text):
    """en knapp i akkordskjemaet med akkurat denne teksten (ikke taktene på arket)"""
    at = await page.evaluate("""t=>{const b=[...document.querySelectorAll('#chart-editor button')].find(b=>!b.closest('[data-sheet]')&&b.offsetParent!==null
        &&((b.getAttribute('aria-label')||'')===t||b.textContent.replace(/\\s+/g,' ').trim()===t));
        if(!b)return null;const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];}""", text)
    assert at, f'ingen knapp {text!r}'
    await page.mouse.click(*at)
    await page.wait_for_timeout(100)


async def charts(browser, url, songs, shots):
    """akkordskjemaet: lages, lagres, rettes, slettes og angres, også i en setliste"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block',
                                        accept_downloads=True)
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(800)
    for i, name in enumerate(['dur', 'moll']):
        await page.set_input_files('#file', str(songs / f'{name}.mscz'))
        await page.wait_for_function(f'songs.length=={i + 1}', timeout=120000)
    editor = page.locator('#chart-editor')

    async def new(title):
        await to_list(page)
        await page.click('#add-file')
        await page.click('#new-chart')
        await page.wait_for_timeout(300)
        if title:
            await editor.locator('input').first.fill(title)

    async def write(*chords):
        for chord in chords:
            await chart_press(page, chord)

    async def done():
        await chart_press(page, 'Ferdig')
        await page.wait_for_function("!Skjema.isOpen()", timeout=60000)
        await page.wait_for_timeout(300)

    async def shown():
        await settled(page)

    # the charts as they are kept: title, id and the roots written in the first part
    kept = """async()=>{const db=await claude.use('db');return new Promise(ok=>{const stop=db.collection('songs').onSnapshot(found=>{
        setTimeout(()=>stop&&stop(),0);ok(found.docs.map(d=>({id:d.id,...d.data()})).filter(r=>r.chart)
        .map(r=>[r.title,r.id,r.chart.parts.flatMap(p=>p.bars).flatMap(b=>b.c).filter(Boolean).length]));});});}"""
    charts_now = lambda: page.evaluate("songs.filter(s=>s.chart).map(s=>[s.title,s.id,s.chart.parts.flatMap(p=>p.bars).flatMap(b=>b.c).filter(Boolean).length])")

    await to_list(page)
    await page.click('#add-file')
    check('«+» byr på akkordskjema og fil', await page.locator('#new-chart').is_visible()
          and await page.locator('#add-menu input#file').count() == 1)
    await page.screenshot(path=str(shots / '80-pluss.png'))
    await page.click('#new-chart')
    await page.wait_for_timeout(300)
    await chart_press(page, 'Avbryt')
    check('«Avbryt» lagrer ingenting', not await page.evaluate("Skjema.isOpen()") and await page.evaluate('songs.length') == 2)

    # a setlist with a song open: the new chart goes in after it
    await page.evaluate("""saveSet({id:'proveliste',kind:'setlist',name:'Prøveliste',items:songs.map(s=>({song:s.id,key:null,easy:false,mode:'chords',octave:0,orig:s.orig}))})""")
    await page.wait_for_timeout(300)
    await page.evaluate("openItem('proveliste',0)")
    await shown()
    before = await page.evaluate("setById('proveliste').items.map(x=>x.song)")

    await new('Skjema en')
    check('komponist kan fylles inn, og står tom til man gjør det',
          await editor.locator('input').nth(1).input_value() == '')
    check('«Notert av» står tom når ingen eier er logget inn', await editor.locator('input').nth(2).input_value() == '')
    await editor.locator('input').nth(2).fill('Kari')
    await page.screenshot(path=str(shots / '81-skjema.png'))
    await chart_press(page, 'Opprett')
    await write('C', 'F')
    await page.screenshot(path=str(shots / '82-skriver.png'))
    await done()
    await shown()
    made = await charts_now()
    check('skjemaet er lagret', [c[::2] for c in made] == [['Skjema en', 2]] and await page.evaluate(kept) == made,
          (made, await page.evaluate(kept)))
    first = made[0][1]
    items = await page.evaluate("setById('proveliste').items.map(x=>x.song)")
    check('og lagt i setlisten etter den som var framme', items == [before[0], first, before[1]], (before, items))
    check('det åpnes som akkordark', await page.evaluate("view.mode==='chords'&&view.song.rec.id") == first)
    foot = "noticeFor(view.song.rec.chart.noted)"
    check('bunnteksten sier hvem som har notert', await page.evaluate(foot) == 'Notert av Kari – kun til eget bruk', await page.evaluate(foot))
    check('uten et bibliotek står det ikke MAS-B på noe ark',
          await page.evaluate("[noticeFor(''),noticeFor(undefined)]") == ['Kun til eget bruk'] * 2)
    await page.screenshot(path=str(shots / '83-ferdig.png'))

    async def edit():
        await page.click('#more-open')
        await page.click('#edit')
        await page.wait_for_function("Skjema.isOpen()")
        await page.wait_for_timeout(300)

    await edit()
    await write('G')
    await chart_press(page, 'Takten')
    await chart_press(page, 'Fermate')
    await page.keyboard.press('Escape')
    await done()
    await shown()
    made = await charts_now()
    check('retting gir ingen ny låt', made == [['Skjema en', first, 3]] and await page.evaluate(kept) == made, made)
    xml = await page.evaluate("async()=>(await(await JSZip.loadAsync(view.song.rec.z,{base64:true})).file('score.xml').async('string'))")
    check('fermaten er med i fila som lagres', '<fermata' in xml)
    check('og setlisten er som før', await page.evaluate("setById('proveliste').items.map(x=>x.song)") == items)

    await edit()
    await chart_press(page, '✎ Endre låt')
    check('navnet står i skjemaet når man retter det', await editor.locator('input').nth(2).input_value() == 'Kari')
    await editor.locator('input').first.fill('Nytt navn')
    await chart_press(page, 'Lagre')
    await done()
    await shown()
    made = await charts_now()
    check('nytt navn, samme låt', made == [['Nytt navn', first, 3]] and await page.evaluate(kept) == made, made)

    await edit()
    await done()
    await shown()
    check('«Ferdig» uten å rette endrer ingenting', await charts_now() == made)

    # (left with «Avbryt», so that the hold does not move where the next chord is written)
    await edit()
    # holding a bar opens its menu. An iPad gives no click when the finger is lifted (a cancelled touch is the
    # same to the page), and one tap outside is still to close it
    cdp = await context.new_cdp_session(page)
    spot = await editor.locator('[aria-label="Takt 1"]').bounding_box()
    async def touch(x, y, held, end):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
        await page.wait_for_timeout(held)
        await cdp.send('Input.dispatchTouchEvent', {'type': end, 'touchPoints': []})
        await page.wait_for_timeout(200)
    up = "!!Skjema.state().menu"
    for end in ('touchCancel', 'touchEnd'):
        await touch(spot['x'] + spot['width'] * .6, spot['y'] + spot['height'] / 2, 900, end)
        opened = await page.evaluate(up)
        await touch(60, 700, 60, 'touchEnd')
        check('en takt som holdes inne, gir menyen, og ett trykk utenfor lukker den (' + end + ')',
              opened and not await page.evaluate(up), opened)
    await touch(spot['x'] + spot['width'] * .6, spot['y'] + spot['height'] / 2, 900, 'touchCancel')
    await page.keyboard.press('Escape')
    await chart_press(page, 'Takten')
    await touch(60, 700, 60, 'touchEnd')
    check('ett trykk lukker også når menyen åpnes med «Takten» etterpå', not await page.evaluate(up))
    await chart_press(page, 'Avbryt')
    await page.wait_for_function('!Skjema.isOpen()', timeout=60000)
    await shown()

    async def composer(name):
        await edit()
        await chart_press(page, '✎ Endre låt')
        await editor.locator('input').nth(1).fill(name)
        await chart_press(page, 'Lagre')
        await done()
        await shown()
        return await page.evaluate("[view.song.rec.composer,view.song.rec.chart.composer,$('setpos').textContent]")

    got = await composer('Ola Nordmann')
    check('komponisten lagres, og står over arket', got[:2] == ['Ola Nordmann'] * 2 and ('Ola Nordmann' in got[2] or 'Prøveliste' in got[2]), got)
    check('og står i fila arket tegnes av', await page.evaluate("unzip(view.song.rec.z).then(x=>x.includes('Ola Nordmann'))"))
    await page.screenshot(path=str(shots / '83b-komponist.png'))
    got = await composer('')
    check('tom komponist blir stående tom', got[:2] == ['', ''], got)

    # it is there again after the page is loaded anew
    await page.reload()
    await page.wait_for_function('songs.length==3', timeout=60000)
    check('skjemaet er der etter omlasting', await charts_now() == made and await page.evaluate(kept) == made)
    await to_list(page)
    row = page.locator('#list li', has_text='Nytt navn')
    await page.wait_for_function("[...document.querySelectorAll('#list li:not(.letter)')].every(li=>li.querySelector('.inkey'))")
    said = await row.locator('.open').inner_text()
    check('raden viser tittel og toneart, og ingenting under', sorted(said.split()) == sorted(['C', 'Nytt', 'navn']), said)

    # a draft that was not finished comes up again, and goes into the same song
    await open_song(page, 'Nytt navn')
    await edit()
    await write('Am')
    await page.reload()
    await page.wait_for_function("window.Skjema&&Skjema.isOpen()", timeout=60000)
    await page.wait_for_timeout(500)
    check('utkastet kommer opp igjen', await editor.is_visible())
    check('og lageret er ikke rørt ennå', await page.evaluate(kept) == made)
    await done()
    await shown()
    made = await charts_now()
    check('utkastet går inn i samme låt', made == [['Nytt navn', first, 4]] and await page.evaluate(kept) == made, made)
    await page.reload()
    await page.wait_for_function('songs.length==3', timeout=60000)
    await page.wait_for_timeout(1500)
    check('etter «Ferdig» er det ikke noe utkast', not await page.evaluate("Skjema.isOpen()")
          and await page.evaluate("localStorage.getItem('noteapp-skjema')") is None)

    # an empty new chart is not kept
    await new('')
    await chart_press(page, 'Opprett')
    await done()
    check('et tomt skjema blir ikke lagret', await page.evaluate('songs.length') == 3)

    # taken away and brought back, while it is the one on the screen
    await open_song(page, 'Nytt navn')
    await to_list(page)
    await act(page, page.locator('#list li', has_text='Nytt navn'), 'Slett')
    await page.wait_for_timeout(900)
    check('slettet skjema er borte', await charts_now() == [] and await page.evaluate(kept) == [])
    await page.locator('#undo button').click()
    await page.wait_for_timeout(900)
    check('«Angre» henter det tilbake', await charts_now() == made and await page.evaluate(kept) == made,
          (made, await charts_now()))
    check('og det står på skjermen igjen', await page.evaluate("view.song?.rec.id") == first)

    # a new chart with the name of a deleted one does not take its place when that is brought back
    await to_list(page)
    await act(page, page.locator('#list li', has_text='Nytt navn'), 'Slett')
    await page.wait_for_timeout(900)
    await new('Skjema en')
    await chart_press(page, 'Opprett')
    await write('Dm')
    await done()
    await shown()
    check('nytt skjema får sin egen plass', [c[1] for c in await charts_now()] != [first], await charts_now())
    await page.locator('#undo button').click()
    await page.wait_for_timeout(900)
    both = sorted(c[::2] for c in await page.evaluate(kept))
    check('«Angre» gir begge', both == [['Nytt navn', 4], ['Skjema en', 1]], both)

    # out of the setlist and back; the song itself stays
    await page.evaluate("closeLib()")
    items = await page.evaluate("setById('proveliste').items.map(x=>x.song)")
    await to_list(page, 'sets')
    await page.locator('#sets .open', has_text='Prøveliste').click()
    await page.wait_for_timeout(300)
    await act(page, page.locator('#set-items li', has_text='Nytt navn'), 'Fjern')
    await page.wait_for_timeout(900)
    check('tatt ut av setlisten, ikke av biblioteket', first not in await page.evaluate("setById('proveliste').items.map(x=>x.song)")
          and len(await charts_now()) == 2)
    await page.locator('#undo button').click()
    await page.wait_for_timeout(900)
    check('og tilbake på samme plass', await page.evaluate("setById('proveliste').items.map(x=>x.song)") == items)

    # the backup has the chart, and gives it back on another device
    text = await page.evaluate('bundle(songs,setlists)')
    with tempfile.TemporaryDirectory() as tmp:
        backup = pathlib.Path(tmp) / 'kopi.json'
        backup.write_text(text)
        other = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
        second = await other.new_page()
        second.on('pageerror', lambda e: errors.append(str(e)))
        await second.goto(url)
        await second.wait_for_timeout(800)
        await second.set_input_files('#file', str(backup))
        await second.wait_for_function('songs.length==4', timeout=60000)
        had = await page.evaluate("songs.filter(s=>s.chart).map(s=>[s.title,JSON.stringify(s.chart)]).sort()")
        got = await second.evaluate("songs.filter(s=>s.chart).map(s=>[s.title,JSON.stringify(s.chart)]).sort()")
        check('sikkerhetskopien har skjemaene med', had == got and len(got) == 2, (len(had), len(got)))
        await other.close()
    await open_song(page, 'Nytt navn')
    await page.click('#more-open')
    check('skjemaet kan rettes og eksporteres', await page.locator('#edit').is_visible() and await page.locator('#xml').is_visible())
    await page.screenshot(path=str(shots / '84-meny.png'))
    await page.evaluate('closeMenu()')
    check('ingen feil i konsollen med skjemaet', not errors, errors[:5])
    await context.close()


async def arranging(browser, url, songs, shots):
    """rydding i et skjema, «Avbryt», setlisten for egne skjemaer, husene og mellomromstasten"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block',
                                        accept_downloads=True)
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(800)
    editor = page.locator('#chart-editor')

    async def new(title, *chords):
        await to_list(page)
        await page.click('#add-file')
        await page.click('#new-chart')
        await page.wait_for_timeout(300)
        await editor.locator('input').first.fill(title)
        for chord in ('Opprett',) + chords:
            await chart_press(page, chord)

    async def done():
        await chart_press(page, 'Ferdig')
        await page.wait_for_function('!Skjema.isOpen()', timeout=90000)
        await page.wait_for_timeout(500)

    async def middle(selector):
        box = await page.locator(selector).first.bounding_box()
        return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2

    async def carry(start, end):
        await page.mouse.move(*start)
        await page.mouse.down()
        for i in range(1, 9):
            await page.mouse.move(start[0] + (end[0] - start[0]) * i / 8, start[1] + (end[1] - start[1]) * i / 8)
        await page.mouse.up()
        await page.wait_for_timeout(450)

    parts = lambda: page.evaluate("Skjema.state().parts.map(p=>(p.ref?'>'+p.ref:p.name)+':'"
                                  "+p.bars.filter(Skjema.touched??(b=>b.c.some(Boolean))).map(b=>b.c.map(c=>c?c.i:'-').join('+')).join(' '))")

    print('«Flytt» og «+»')
    await new('Ryddig', 'C', 'F', 'G')
    await editor.locator('[aria-label="Takt 3"]').click()
    await editor.locator('[aria-label="Ny takt etter valgt"]').click()
    await chart_press(page, 'Am')
    check('«+» gir en ny takt etter den siste', await parts() == [':0 5 7 9'], await parts())
    await editor.locator('[aria-label="Takt 2"]').click()
    await chart_press(page, 'Ny del')
    await chart_press(page, 'Vers')
    await chart_press(page, 'Em')
    check('«Ny del» skriver aldri over en takt', await parts() == [':0', 'Vers:5 7 9 4'], await parts())
    await chart_press(page, 'Flytt')
    named = lambda t: editor.locator('button', has_text=re.compile('^' + t + '$'))
    check('i «Flytt» er «Avbryt» og «Ferdig» øverst borte, og «Ferdig» står nederst',
          await named('Avbryt').count() == 0 and await named('Ferdig').count() == 1
          and (await named('Ferdig').bounding_box())['y'] > 800)
    await carry(await middle('[data-drag="bar:4"]'), await middle('[data-drag="bar:0"]'))
    check('en takt kan dras til en annen del', await parts() == [':4 0', 'Vers:5 7 9'], await parts())
    await chart_press(page, '↶ Angre')
    check('og angres', await parts() == [':0', 'Vers:5 7 9 4'], await parts())
    await carry(await middle('[data-drag="part:1"]'), await middle('[data-drag="part:0"]'))
    check('en hel del kan dras i navnet', (await parts())[0].startswith('Vers:'), await parts())
    check('og blokkene er borte etterpå', await editor.locator('[data-part][style*="f4f5f7"]').count() == 0)
    await page.screenshot(path=str(shots / '90-flytt.png'))
    both = await parts()
    await editor.get_by_label('Del Vers').click()
    offered = await page.evaluate("[...document.querySelectorAll('#chart-editor [data-menu] button')].map(b=>b.textContent.trim()).filter(Boolean)")
    check('et trykk på navnet gir nytt navn, gjenta og slett', offered == ['Nytt navn …', 'Gjenta nederst', 'Slett del'], offered)
    await page.screenshot(path=str(shots / '91-delmeny.png'))
    await chart_press(page, 'Slett del')
    check('«Slett del» tar bort hele delen', len(await parts()) == 1 and not (await parts())[0].startswith('Vers:'), await parts())
    await chart_press(page, '↶ Angre')
    check('og «Angre» henter den tilbake', await parts() == both, await parts())
    await chart_press(page, 'Ferdig')
    check('«Ferdig» nederst går tilbake til skrivingen', await named('Avbryt').count() == 1
          and await page.evaluate('Skjema.isOpen()&&!Skjema.state().order'))
    await done()

    print('Taktart og akkordlyd')
    await new('Takter', 'C', 'F', 'G')
    await page.evaluate("window.heard=[];const s=Spill.strike;Spill.strike=(c,x)=>{heard.push(x);return s(c,x)};0")
    speaker = editor.get_by_label('Lyd på akkordene')
    check('lyden er av til man slår den på', await speaker.get_attribute('aria-pressed') == 'false')
    await chart_press(page, 'Am')
    check('og da høres ingenting', await page.evaluate('heard.length') == 0)
    await speaker.click()
    check('når den slås på, høres den valgte akkorden', await speaker.get_attribute('aria-pressed') == 'true'
          and await page.evaluate('heard.at(-1)') == {'root': 9, 'bass': None, 'name': 'm'}, await page.evaluate('heard'))
    await editor.locator('[aria-label="Takt 2"]').click()
    check('og akkorden man trykker på', await page.evaluate('heard.at(-1).root') == 5, await page.evaluate('heard'))
    await page.evaluate("instrument='B'")
    await editor.locator('[aria-label="Takt 1"]').click()
    check('for et B-instrument høres det som klinger', await page.evaluate('heard.at(-1).root') == 10, await page.evaluate('heard'))
    await page.evaluate("instrument='C'")
    await page.wait_for_timeout(300)
    await page.evaluate("window.__old=play.ctx;heard.length=0;{const at=play.ctx.currentTime;Object.defineProperty(play.ctx,'currentTime',{get:()=>at})}")
    await editor.locator('[aria-label="Takt 2"]').click()
    await page.wait_for_function('play.ctx!==window.__old&&heard.length==2', timeout=5000)
    check('en død lydmotor byttes, og akkorden høres likevel', await page.evaluate('heard[1].root') == 5, await page.evaluate('heard'))
    check('valget huskes', await page.evaluate("localStorage.getItem('noteapp-akkordlyd')") == '1')
    await speaker.click()
    await editor.locator('[aria-label="Takt 3"]').click()
    await chart_press(page, 'Taktart')
    check('«Taktart» gir de vanlige taktartene', await editor.get_by_text('Ny taktart').count() == 1)
    await page.screenshot(path=str(shots / '92-taktart.png'))
    await chart_press(page, '3/4')
    metres = "Skjema.build(Skjema.state(),hb).data.bars.map(b=>b.sig.n+'/'+b.sig.d)"
    check('3/4 fra takt 3 og ut', await page.evaluate(metres) == ['4/4', '4/4', '3/4', '3/4'], await page.evaluate(metres))
    await editor.locator('[aria-label="Takt 2"]').click()
    await chart_press(page, 'Taktart')
    await chart_press(page, 'Bare denne takta')
    await chart_press(page, '2/4')
    check('«Bare denne takta» rører bare den', await page.evaluate(metres) == ['4/4', '2/4', '3/4', '3/4'], await page.evaluate(metres))
    await done()
    await settled(page)
    xml = await page.evaluate("async()=>(await(await JSZip.loadAsync(view.song.rec.z,{base64:true})).file('score.xml').async('string'))")
    beats = re.findall(r'<beats>(\d+)</beats>', xml)
    check('og taktartene er med i fila som lagres', beats == ['4', '2', '3'], beats)
    await page.evaluate("remove(songs.find(s=>s.title==='Takter'))")
    await page.wait_for_timeout(900)

    print('Bindebue og akkord over den')
    slurred = '''([pitch,name])=>{const bar=`<Measure><voice><Harmony><root>17</root></Harmony><Chord><durationType>eighth</durationType><Spanner type="Slur"><Slur/><next/></Spanner><Note><pitch>${pitch}</pitch></Note></Chord><Chord><durationType>eighth</durationType><Spanner type="Slur"><prev/></Spanner><Note><pitch>${pitch}</pitch></Note></Chord><Harmony><root>18</root><name>${name}</name></Harmony><Chord><durationType>eighth</durationType><Note><pitch>71</pitch></Note></Chord></voice></Measure>`;
        const out=calmSlurs(`<museScore version="4.00"><Score><Staff id="1">${bar}</Staff></Score></museScore>`);
        return(out.match(/<autoplace>0<\/autoplace>/g)||[]).length;}'''
    check('lave noter: akkorden flytter ikke på buen', await page.evaluate(slurred, [73, '']) == 1)
    check('høye noter: akkorden flytter seg som før', await page.evaluate(slurred, [81, '']) == 0)

    print('«+» midt i, grå knapper og linjer i liggende')
    plus = editor.locator('[aria-label="Ny takt etter valgt"]')
    grey = "()=>['7','maj7','sus4','6','add9','/ bass'].map(t=>getComputedStyle([...document.querySelectorAll('#chart-editor button')].find(b=>b.textContent.trim()===t)).color)"
    await new('Midt')
    off = await page.evaluate(grey)
    idle = "()=>['Som forrige','Angre'].map(t=>getComputedStyle([...document.querySelectorAll('#chart-editor button')].find(b=>b.offsetParent&&b.textContent.includes(t))).color)"
    check('«Som forrige» og «Angre» er grå når det ikke er noe å gjøre', await page.evaluate(idle) == ['rgb(169, 175, 185)'] * 2, await page.evaluate(idle))
    await chart_press(page, '↶ Angre')
    check('og sier hvorfor når man trykker', await editor.get_by_text('Ingenting å angre').count() == 1)
    await chart_press(page, 'C')
    on = await page.evaluate(grey)
    check('akkordknappene er grå til det er en akkord å endre', set(off) == {'rgb(169, 175, 185)'} and 'rgb(169, 175, 185)' not in on, (off, on))
    for chord in ('F', 'G', 'Dm', 'Em'):
        await chart_press(page, chord)
    await editor.locator('[aria-label="Takt 2"]').click()
    bar = await editor.locator('[aria-label="Takt 2"]').bounding_box()
    at = await plus.bounding_box()
    check('«+» står på streken etter den valgte takten',
          abs(at['x'] + at['width'] / 2 - bar['x'] - bar['width']) < 2 and abs(at['y'] + at['height'] / 2 - bar['y'] - bar['height']) < 2, (bar, at))
    await page.screenshot(path=str(shots / '93-pluss-midt.png'))
    await plus.click()
    check('en tom takt har ikke «+»', await plus.count() == 0, await plus.count())
    await chart_press(page, 'Am')
    check('og den nye takten kommer rett etter', await parts() == [':0 5 9 7 2 4'], await parts())
    await page.set_viewport_size({'width': 1180, 'height': 820})
    await page.wait_for_timeout(600)
    tops = []
    for row in (('7', 'maj7', 'sus4'), ('6', 'add9', '/ bass', 'Flere …')):
        tops.append(await page.evaluate("t=>t.map(x=>{const b=[...document.querySelectorAll('#chart-editor button')].find(b=>b.textContent.trim()===x).getBoundingClientRect();return Math.round(b.y+b.height/2)})", list(row)))
    check('i liggende står endelsene på to linjer',
          all(max(t) - min(t) <= 3 for t in tops) and tops[1][0] - tops[0][0] > 30, tops)
    await page.screenshot(path=str(shots / '94-liggende.png'))
    await page.set_viewport_size({'width': 834, 'height': 1110})
    await page.wait_for_timeout(600)
    await done()
    await page.evaluate("remove(songs.find(s=>s.title==='Midt'))")
    await page.wait_for_timeout(900)

    print('Velg slag og 16-deler')
    await new('Slag', 'C', 'F')
    beat = lambda name: editor.get_by_label(name, exact=True)
    first = "Skjema.build(Skjema.state(),hb).data.bars[0]"
    onsets = lambda: page.evaluate(first + '.chords.map(c=>c.at)')
    check('«+ Samme takt» og «Ny takt»-valget er borte', await editor.get_by_text('Samme takt').count() == 0)
    await editor.locator('[aria-label="Takt 1"]').click()
    await beat('Slag 3').click()
    check('et tomt slag venter på en akkord', await editor.get_by_text('Ny akkord på slag 3').count() == 1 and await onsets() == [0])
    await chart_press(page, 'G')
    check('og akkorden havner der', await onsets() == [0, 960], await onsets())
    async def drag(a, b):
        await carry(await middle(f'#chart-editor [aria-label="{a}"]'), await middle(f'#chart-editor [aria-label="{b}"]'))
    await drag('Slag 3', 'Slag 4')
    check('en akkord kan dras til et annet slag', await onsets() == [0, 1440], await onsets())
    await chart_press(page, '16-deler')
    check('«16-deler» gir 16 plasser', await editor.locator('[data-beat]').count() == 16)
    await beat('Slag 2-a').click()
    await chart_press(page, 'Am')
    check('en akkord på en 16-del', await onsets() == [0, 840, 1440], await onsets())
    check('rytmen står under akkordene, med 16-del', await page.evaluate(first + ".rhythm.some(n=>n.type==='16th')"))
    await page.screenshot(path=str(shots / '95-16-deler.png'))
    await page.set_viewport_size({'width': 1180, 'height': 820})
    await page.wait_for_timeout(600)
    await page.screenshot(path=str(shots / '96-16-liggende.png'))
    await page.set_viewport_size({'width': 390, 'height': 844})
    await page.wait_for_timeout(600)
    await page.screenshot(path=str(shots / '97-16-telefon.png'))
    await page.set_viewport_size({'width': 834, 'height': 1110})
    await page.wait_for_timeout(600)
    await done()
    await settled(page)
    await page.screenshot(path=str(shots / '98-16-arket.png'))
    xml = await page.evaluate("async()=>(await(await JSZip.loadAsync(view.song.rec.z,{base64:true})).file('score.xml').async('string'))")
    check('16-delen er med i fila', '<type>16th</type>' in xml)
    await page.evaluate("remove(songs.find(s=>s.title==='Slag'))")
    await page.wait_for_timeout(900)

    print('Fulle takter')
    await new('Full', 'C', 'F')
    await editor.locator('[aria-label="Takt 1"]').click()
    bar = "Skjema.build(Skjema.state(),hb).data.bars[0]"
    cells = editor.locator('[data-beat]')
    async def fill(places, chords):
        for i, (key, ending) in zip(places, chords):
            await cells.nth(i).click()
            await chart_press(page, key)
            await chart_press(page, ending)
    crowded = '''(()=>{const info=infoNow(),h=info.hits.flat().find(h=>h.chords.length>4),c=h.chords.slice().sort((a,b)=>a.x-b.x);
        return[c.length,Math.min(...c.slice(1).map((x,i)=>x.x-(c[i].x+c[i].w))),c[0].x,c.at(-1).x+c.at(-1).w,h.r,info.page.w]})()'''
    fits = lambda got, n: got[0] == n and got[1] >= 0 and got[2] >= 0 and got[3] <= got[4] <= got[5]
    async def sheet(n, name):
        await done()
        await settled(page)
        await page.wait_for_timeout(600)
        got = await page.evaluate(crowded)
        check(f'på arket står {n} akkorder etter hverandre, inne i takta', fits(got, n), got)
        await page.screenshot(path=str(shots / name))
    eight = [('F', 'maj7'), ('Am', '7'), ('Dm', '7'), ('G', 'sus4'), ('C', 'maj7'), ('F', 'maj7'), ('Em', '7')]
    await fill(range(1, 8), eight)
    check('åtte akkorder i en takt, uten melding om maks', await page.evaluate(bar + '.chords.length') == 8
          and await editor.get_by_text('Maks').count() == 0, await page.evaluate(bar + '.chords.length'))
    await page.screenshot(path=str(shots / '99-full-takt.png'))
    await sheet(8, '99-full-takt-arket.png')
    await page.evaluate("$('edit').click()")
    await page.wait_for_timeout(900)
    await editor.locator('[aria-label="Takt 1"]').click()
    await chart_press(page, '16-deler')
    await fill(range(1, 16, 2), eight + [('G', '7')])
    check('16 akkorder med 16-deler', await page.evaluate(bar + '.chords.length') == 16, await page.evaluate(bar + '.chords.length'))
    over = '''[...document.querySelectorAll('#chart-editor [aria-label="Takt 1"]')].map(e=>{const r=e.getBoundingClientRect();return[Math.round(r.left),Math.round(r.right),e.scrollWidth-e.clientWidth,innerWidth]})[0]'''
    got = await page.evaluate(over)
    check('takta holder seg på arket mens man skriver', got[0] >= 0 and got[1] <= got[3] and got[2] <= 1, got)
    await page.screenshot(path=str(shots / '99-full-takt-16.png'))
    await sheet(16, '99-full-takt-16-arket.png')
    await page.set_viewport_size({'width': 390, 'height': 844})
    await page.wait_for_timeout(1200)
    await page.screenshot(path=str(shots / '99-full-takt-16-telefon.png'))
    await page.set_viewport_size({'width': 834, 'height': 1110})
    await page.wait_for_timeout(600)
    await page.evaluate("remove(songs.find(s=>s.title==='Full'))")
    await page.wait_for_timeout(900)

    print('Uten tittel')
    await new('', 'C')
    check('et skjema uten tittel heter «Ny låt»', await editor.get_by_text('Ny låt', exact=True).count() >= 1)
    await done()
    await new('', 'F')
    check('det neste heter «Ny låt 2» mens man skriver', await editor.get_by_text('Ny låt 2', exact=True).count() >= 1)
    await done()
    named = await page.evaluate("songs.filter(s=>s.title.startsWith('Ny låt')).map(s=>[s.title,s.chart.title])")
    check('og begge lagres med hvert sitt navn', sorted(named) == [['Ny låt', 'Ny låt'], ['Ny låt 2', 'Ny låt 2']], named)
    for title in ('Ny låt', 'Ny låt 2'):
        await page.evaluate("t=>remove(songs.find(s=>s.title===t))", title)
        await page.wait_for_timeout(900)

    print('Avbryt')
    kept = lambda: page.evaluate("songs.filter(s=>s.chart).map(s=>[s.title,JSON.stringify(s.chart)])")
    had = await kept()
    await new('Forkastes', 'C')
    await chart_press(page, 'Avbryt')
    check('et nytt skjema spør før det slettes', await editor.locator('[role=alertdialog]').is_visible())
    await chart_press(page, 'Slett')
    await page.wait_for_timeout(400)
    check('og er borte etterpå', not await page.evaluate('Skjema.isOpen()') and await kept() == had, await kept())
    await page.evaluate("openSong(songs.find(s=>s.title==='Ryddig'),{mode:'chords'})")
    await settled(page)
    await page.click('#more-open')
    await page.click('#edit')
    await page.wait_for_timeout(400)
    await chart_press(page, 'Avbryt')
    check('uten noe nytt går «Avbryt» ut med en gang', not await page.evaluate('Skjema.isOpen()'))
    await page.click('#more-open')
    await page.click('#edit')
    await page.wait_for_timeout(400)
    await editor.locator('[aria-label="Takt 1"]').first.click()
    await chart_press(page, 'Dm')
    await chart_press(page, 'Avbryt')
    await chart_press(page, 'Forkast')
    await page.wait_for_timeout(600)
    check('«Forkast» lar låta være som den var', await kept() == had, await kept())

    print('Setlisten for egne skjemaer')
    own = "setById('egne-skjemaer')?.items.map(i=>songById(i.song)?.title)??null"
    check('den lages av seg selv', await page.evaluate(own) == ['Ryddig'], await page.evaluate(own))
    await new('Nummer to', 'F')
    await done()
    check('et nytt skjema legges nederst', await page.evaluate(own) == ['Ryddig', 'Nummer to'], await page.evaluate(own))
    await page.evaluate("remove(songs.find(s=>s.title==='Nummer to'))")
    await page.wait_for_timeout(900)
    check('et slettet skjema går ut av den', await page.evaluate(own) == ['Ryddig'], await page.evaluate(own))
    await page.locator('#undo button').click()
    await page.wait_for_timeout(900)
    check('«Angre» setter det inn igjen', await page.evaluate(own) == ['Ryddig', 'Nummer to'], await page.evaluate(own))
    await page.evaluate("dropSet('egne-skjemaer')")
    await page.wait_for_timeout(700)
    await page.reload()
    await page.wait_for_timeout(1500)
    check('en slettet setliste blir borte', await page.evaluate("lists().map(s=>s.id)") == [],
          await page.evaluate("setlists.map(s=>[s.id,!!s.gone])"))
    await new('Nummer tre', 'G')
    await done()
    check('til et nytt skjema lages, da er den der med alle',
          await page.evaluate(own) == ['Ryddig', 'Nummer to', 'Nummer tre'], await page.evaluate(own))

    print('1. og 2. hus, dur og moll i eksporten')
    await new('Med hus', 'C')
    await done()
    await page.evaluate("""(async()=>{const r=songs.find(s=>s.title==='Med hus'),c=JSON.parse(JSON.stringify(r.chart));
      const bar=(i,q,extra)=>({c:[{i,s:0,q,bass:null,bs:0}],hold:false,before:'',after:'',times:2,stop:false,odd:false,ending:0,...extra});
      c.parts=[{name:'',bars:[bar(0,'',{before:'rep'}),bar(5,''),bar(7,'',{ending:1,after:'rep'}),bar(2,'m',{ending:2}),bar(9,'m',{ending:2})]}];
      writing={id:r.id,orig:r.orig,opened:r.orig,set:null};await finishChart(c);})()""")
    await page.wait_for_timeout(1500)
    await page.evaluate("openSong(songs.find(s=>s.title==='Med hus'),{mode:'chords'})")
    await settled(page)
    order = await page.evaluate('tuneOf(view.song).then(t=>t.order)')
    check('avspillingen følger husene', order == [0, 1, 2, 0, 1, 3, 4], order)
    await page.click('#more-open')
    await page.click('#xml')
    async with page.expect_download() as wait:
        await page.locator('.filesheet button', has_text='Last ned').click()
    download = await wait.value
    with tempfile.TemporaryDirectory() as tmp:
        path = pathlib.Path(tmp) / download.suggested_filename
        await download.save_as(path)
        xml = path.read_text()
        check('MusicXML-fila har begge husene, også det siste', xml.count('<ending ') == 4 and '<mode>major' in xml,
              (path.name, xml.count('<ending ')))
        await page.keyboard.press('Escape')
        count = await page.evaluate('songs.length')
        await page.set_input_files('#file', str(path))
        await page.locator('.ask button', has_text='Behold begge').click()
        await page.wait_for_function(f'songs.length=={count + 1}', timeout=120000)
        await page.wait_for_timeout(500)
        await page.evaluate("openSong(songs.find(s=>s.title==='Med hus (2)'),{mode:'chords'})")
        await settled(page)
        again = await page.evaluate('tuneOf(view.song).then(t=>[t.order,view.song.minor])')
        check('fila leses inn igjen i dur, med husene', again == [[0, 1, 2, 0, 1, 3, 4], False], again)

    print('Mellomrom og «Tap tempo»')
    await page.click('#play-open')
    await page.wait_for_function("play.tune&&!/Gjør klar/.test(document.querySelector('#pl-note').textContent)", timeout=60000)
    await page.keyboard.press(' ')
    await page.wait_for_timeout(600)
    started = await page.evaluate('!!sounding()')
    await page.keyboard.press(' ')
    await page.wait_for_timeout(300)
    check('mellomrom starter og stopper avspillingen', started and not await page.evaluate('!!sounding()'))
    if await page.locator('#pl-set').is_visible():
        await page.click('#pl-set')
    await page.locator('#pl-tabs [data-tab=click]').click()
    for _ in range(4):
        await page.click('#pl-tap')
        await page.wait_for_timeout(500)
    tapped = int(''.join(c for c in await page.inner_text('#pl-tempo') if c.isdigit()))
    check('«Tap tempo her» setter tempoet etter trykkene', 90 <= tapped <= 125, tapped)
    await page.click('#play-open')
    await page.wait_for_timeout(300)
    await page.keyboard.press(' ')
    await page.wait_for_timeout(400)
    check('uten avspillingen framme starter mellomrom ingenting', not await page.evaluate('!!sounding()'))
    check('ingen feil i konsollen under ryddingen', not errors, errors[:5])
    await context.close()


async def panel(browser, url, songs, shots):
    """lista som et felt fra siden, over låta som er åpen"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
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
    top = "$('back').getBoundingClientRect().bottom<=$('lib').getBoundingClientRect().top"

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
    check('knappene øverst kan fortsatt brukes', await page.evaluate(top))
    await page.click('#back')
    check('samme knapp lukker den', await page.evaluate(shut))
    await page.click('#back')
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

    async def names_of(hb):
        await settings(page)
        await page.click(f'#hb [data-hb="{hb}"]')
        await page.keyboard.press('Escape')
        await settled(page)
        return await key_list(page)

    keys = await names_of('B')
    check('en ny innstilling gjelder med en gang', any(k.startswith('B') for k in keys) and not any(k.startswith('H') for k in keys), keys)
    await names_of('H')

    await page.click('#to-sets')
    check('listeknappen åpner setlistene', await page.evaluate(over) and await page.locator('#sets-view').is_visible())
    await page.click('#set-new')
    await page.click('#set-more')
    for title in ['Testvise i F', 'Mollvise']:
        await page.locator('#set-add .open', has_text=title).click()
        await page.wait_for_timeout(150)
    await page.click('#pick-done')
    await page.locator('#set-items li .open').first.click()
    await settled(page)
    place = await page.inner_text('#setpos')
    check('fra setlisten: plassen og neste låt står under tittelen', '1 av 2' in place and 'neste: Mollvise' in place, place)
    check('pila nederst til høyre går til neste låt, og er blå', await page.inner_text('#next') == '›'
          and await page.get_attribute('#next', 'aria-label') == 'Neste låt' and 'song' in await page.get_attribute('#next', 'class'))
    await page.screenshot(path=str(shots / '61-setliste.png'))
    await page.click('#next')
    await settled(page)
    check('og går til neste', await page.inner_text('#song-title') == 'Mollvise')
    await page.click('#to-sets')
    check('listeknappen viser setlisten man spiller fra', await page.locator('#set-view').is_visible())

    # deleting from the panel: another song, then the one that is open
    await page.click('#back')
    await act(page, page.locator('#list li', has_text='Lang vise'), 'Slett')
    await page.wait_for_timeout(900)
    check('en annen låt kan slettes, og den åpne blir stående', await page.evaluate(over)
          and 'Lang vise' not in await titles(page, '#list') and await page.evaluate('view.song.rec.title') == 'Mollvise')
    await page.locator('#undo button').click()
    await page.wait_for_timeout(600)
    check('«Angre» ligger over lista og virker', 'Lang vise' in await titles(page, '#list'))
    await act(page, page.locator('#list li', has_text='Mollvise'), 'Slett')
    await page.wait_for_timeout(900)
    check('slettes den åpne, blir lista stående, med førstesiden bak', await page.evaluate(over)
          and await page.evaluate("!view.song&&!$('guide').hidden")
          and await page.inner_text('#song-title') == 'Noteappen' and await page.inner_text('#key-shown') == '–')
    await page.screenshot(path=str(shots / '62-slettet-apen.png'))
    await page.locator('#undo button').click()
    await page.wait_for_function("view.song&&view.song.rec.title==='Mollvise'", timeout=60000)
    await settled(page)
    check('og «Angre» henter den tilbake, også på skjermen', 'Mollvise' in await titles(page, '#list')
          and await page.evaluate("$('guide').hidden&&!!view.set"))
    check('ingen feil i konsollen i sidelista', not errors, errors[:5])
    await context.close()


async def first_time(browser, url, songs, shots):
    """en helt ny iPad: førstesiden står der noten kommer, og neste gang kommer låta man hadde sist"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, user_agent=IPAD)
    await context.add_init_script("""addEventListener('DOMContentLoaded',()=>{window.flashed=[];
        const at=document.getElementById('flash');new MutationObserver(()=>flashed.push(at.textContent)).observe(at,{childList:true});})""")
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_timeout(1500)

    async def middle(x=.5, y=.4):
        box = await page.locator('#stage').bounding_box()
        await page.mouse.click(box['x'] + box['width'] * x, box['y'] + box['height'] * y)

    async def labels():
        return await page.evaluate("""(()=>{
            const home=$('guide').getBoundingClientRect(),tags=[...document.querySelectorAll('#g-calls span')];
            const boxes=tags.map(t=>t.getBoundingClientRect()),lines=[...document.querySelectorAll('#g-calls i')].map(l=>l.getBoundingClientRect());
            const meet=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
            return{said:tags.map(t=>t.textContent),
              over:boxes.filter((a,i)=>boxes.some((b,j)=>i<j&&meet(a,b))||lines.some((l,j)=>i!==j&&meet(a,l))).length,
              out:boxes.filter(b=>b.left<home.left||b.right>home.right).length};
        })()""")

    check('første gang: førstesiden der noten kommer, med knappene som ellers', await page.locator('#guide').is_visible()
          and await page.inner_text('#song-title') == 'Noteappen' and await page.inner_text('#key-shown') == '–'
          and await page.is_disabled('#up') and await page.evaluate('!browsing()'))
    check('ingen knapp å trykke «Skjønner» på', await page.get_by_text('Skjønner').count() == 0)
    for size in [(834, 1110), (1194, 834), (744, 1000), (390, 750)]:
        await page.set_viewport_size({'width': size[0], 'height': size[1]})
        await page.wait_for_timeout(500)
        got = await labels()
        check(f'{size[0]}: hver knapp øverst har navnet sitt, uten at noe ligger oppå hverandre',
              got['said'] == ['Låter', 'Setlister', 'Noter / akkorder', 'Avspilling', 'Flere valg']
              and not got['over'] and not got['out'], got)
        await page.screenshot(path=str(shots / f'17-forste-gang-{size[0]}.png'))
    await page.set_viewport_size({'width': 834, 'height': 1110})
    await page.wait_for_timeout(500)
    check('den sier hvordan appen legges på Hjem-skjermen i Safari', await page.locator('#g-home').is_visible())
    await middle()
    check('et trykk midt på skjuler knappene, som den sier',
          await page.evaluate("$('song').classList.contains('focus')") and await page.locator('#g-calls span').first.is_hidden())
    await middle()
    check('og et trykk til henter dem fram', await page.locator('#back').is_visible())
    await page.click('#back')
    check('navnene legger seg bort når lista er ute', await page.locator('#g-calls span').first.is_hidden())
    for i, name in enumerate(['lang', 'dur']):
        await page.set_input_files('#file', str(songs / f'{name}.mscz'))
        await page.wait_for_function(f'songs.length=={i + 1}', timeout=120000)
    await page.wait_for_function("$('offline').textContent==='✓ Klar uten nett'", timeout=120000)
    await page.wait_for_timeout(4500)
    check('«Klar uten nett» sies én gang under tittelen, og går bort',
          await page.evaluate("flashed.filter(t=>t==='✓ Klar uten nett').length===1&&$('flash').hidden"),
          await page.evaluate('flashed'))
    await to_list(page)
    await page.locator('#list .open', has_text='Lang vise').click()
    await settled(page)
    check('en låt: førstesiden er borte', await page.locator('#guide').is_hidden())
    await page.reload()
    await settled(page)
    check('neste gang kommer man rett til låta man hadde sist', await page.inner_text('#song-title') == 'Lang vise'
          and await page.locator('#guide').is_hidden() and await page.evaluate('!browsing()'))

    await page.click('#more-open')
    await page.click('#help-open')
    check('«Slik bruker du appen» legger førstesiden over låta',
          await page.locator('#guide').is_visible() and await page.locator('#more').is_hidden())
    await page.screenshot(path=str(shots / '18-hjelp.png'))
    was = await page.evaluate('[view.page,view.song.rec.id]')
    await middle(.85)
    check('et trykk tar den bort, og gjør ikke noe annet', await page.locator('#guide').is_hidden()
          and await page.evaluate('[view.page,view.song.rec.id]') == was)

    await to_list(page, 'sets')
    await page.click('#set-new')
    await page.click('#set-more')
    await page.locator('#set-add .open', has_text='Testvise i F').click()
    await page.click('#pick-done')
    await page.click('#scrim', position={'x': 700, 'y': 300})
    await page.click('#more-open')
    await page.click('#help-open')
    name = await page.evaluate('setlists[0].name')
    check('førstesiden har en snarvei til setlisten', await page.inner_text('#g-start') == f'Åpne «{name}»')
    await page.click('#g-start')
    await settled(page)
    check('som åpner den første låta', await page.evaluate('!!view.set&&view.set.index===0')
          and await page.inner_text('#song-title') == 'Testvise i F')
    await page.reload()
    await settled(page)
    check('og setlisten man spilte fra, huskes med låta', 'av 1' in await page.inner_text('#setpos'),
          await page.inner_text('#setpos'))
    check('ingen feil i konsollen første gang', not errors, errors[:5])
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
        await page.click('#back')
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
        await page.click('#back')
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
        await page.click('#back')
        local.write_text(current)
        release(copy, 'ny')
        async with page.expect_navigation(timeout=120000):
            await page.evaluate('navigator.serviceWorker.getRegistration().then(r=>{r.update()})')
        check('en utgave som sto fast blir byttet av seg selv', await runs(page, 'ny'))
        check('uten varsel etterpå', await page.locator('#update').count() == 0)
        await context.close()


def chord_sheet(path):
    """et tekstark: akkorder over ord. Det kan ikke spilles av"""
    words = ['C        F       G       C', 'Dette er en linje med tekst', 'Am       Dm      G7      C', 'og en linje til som synges'] * 3
    return '<body style="margin:40px"><h1 style="font:28px serif">Prøvetekst</h1><pre style="font:16px/1.5 Courier,monospace">' + '\n'.join(words) + '</pre>'


async def practice(browser, url, songs, shots):
    """metronomen, tilbakestilling av tonearter, valgene ved en ferdig fil, pilene og trykkfeltene"""
    printer = await browser.new_page()
    await printer.set_content(chord_sheet(None))
    text_sheet = songs / 'tekstark.pdf'
    await printer.pdf(path=str(text_sheet), format='A4')
    await printer.close()
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block',
                                        accept_downloads=True)
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(800)
    await page.click('#back')
    for i, name in enumerate(['dur.mscz', 'moll.mscz', 'lang.mscz', 'tekstark.pdf']):
        await page.set_input_files('#file', str(songs / name))
        await page.wait_for_function(f'songs.length=={i + 1}', timeout=120000)

    print('Tilbakestill tonearter')
    await to_list(page, 'sets')
    await page.click('#set-new')
    await page.click('#set-more')
    for title in ['Testvise i F', 'Mollvise', 'Lang vise']:
        await page.locator('#set-add .open', has_text=title).click()
        await page.wait_for_timeout(150)
    await page.click('#pick-done')
    await page.wait_for_timeout(500)
    keys = lambda: page.evaluate('setlists[0].items.map(x=>x.key??null)')
    check('ingen «Start» i setlisten, og ingen tilbakestilling før noe er endret',
          await page.locator('#set-start').count() == 0 and await page.locator('#set-reset').is_hidden())
    async def choose(n, fifths):
        await page.locator('#set-items .keypill').nth(n).click()
        name = await page.evaluate("([n,f])=>keyName(f,minorOf(songById(setById(libView).items[n].song)))", [n, fifths])
        await page.locator('#keys-grid button').get_by_text(re.compile(f'^{name}( ★)?$')).click()

    await choose(0, 1)
    await choose(1, 0)
    await page.wait_for_timeout(300)
    check('en endret toneart gir knappen «Tilbakestill tonearter»', await page.is_visible('#set-reset')
          and await keys() == [1, 0, None], await keys())
    await page.screenshot(path=str(shots / '71-tilbakestill.png'))
    await page.click('#set-reset')
    check('alle går tilbake til original', await keys() == [None, None, None] and await page.locator('#set-reset').is_hidden()
          and 'tilbakestilt' in await page.inner_text('#undo'), await keys())
    await page.click('#undo button')
    check('«Angre» henter tonartene tilbake', await keys() == [1, 0, None] and await page.is_visible('#set-reset'), await keys())
    await page.locator('#set-items li .open').first.click()
    await settled(page)
    check('låta åpnes i setlistens toneart', await page.evaluate('view.key') == 1)
    await to_list(page, await page.evaluate('view.set.id'))
    await page.click('#set-reset')
    await settled(page)
    await page.wait_for_timeout(900)
    check('låta på skjermen går tilbake sammen med setlisten, og det blir stående',
          await page.evaluate('view.key===view.song.orig') and await keys() == [None, None, None], await keys())
    await page.click('#undo button')
    await settled(page)
    await page.wait_for_timeout(900)
    check('og fram igjen med «Angre»', await page.evaluate('view.key') == 1 and await keys() == [1, 0, None], await keys())

    print('Tilbakestill for den som bare leser')
    await page.evaluate("canEdit=false;document.body.classList.add('viewer');$('set-items').dataset.reads='';renderSets()")
    check('leseren får ikke knappen når alt er som i setlisten', await page.locator('#set-reset').is_hidden())
    await page.evaluate('closeLib()')
    await page.click('#up')
    await settled(page)
    own = await page.evaluate('view.key')
    await to_list(page, await page.evaluate('view.set.id'))
    check('egen toneart gir knappen', await page.is_visible('#set-reset') and own != 1, own)
    await page.click('#set-reset')
    await settled(page)
    check('leseren går tilbake til setlistens toneart, og setlisten er urørt',
          await page.evaluate('view.key') == 1 and await keys() == [1, 0, None] and await page.locator('#set-reset').is_hidden())
    await page.click('#undo button')
    await settled(page)
    check('«Angre» gir leseren sin egen toneart igjen', await page.evaluate('view.key') == own, await page.evaluate('view.key'))
    await page.evaluate("canEdit=true;document.body.classList.remove('viewer');$('set-items').dataset.reads='';renderSets()")

    print('Pilene og trykkfeltene')
    await page.evaluate('closeLib()')
    check('bare piler nederst, og den som går til en annen låt er blå', await page.inner_text('#next') == '›'
          and 'song' in await page.get_attribute('#next', 'class') and await page.is_disabled('#prev'))

    # where on the sheet (not on the window: on a wide screen there is much room beside it)
    async def tap(x):
        box = await page.locator('#stage').bounding_box()
        sheet = await page.locator('#spread > *').first.bounding_box()
        left, right = max(box['x'], sheet['x']), min(box['x'] + box['width'], sheet['x'] + sheet['width'])
        await page.mouse.click(left + (right - left) * x, box['y'] + box['height'] * .6)
        await page.wait_for_timeout(400)
        await settled(page)

    title = lambda: page.inner_text('#song-title')
    await tap(.73)
    check('trykk like utenfor midten til høyre skjuler knappene, og blar ikke',
          await title() == 'Testvise i F' and await page.evaluate("$('song').classList.contains('focus')"))
    await tap(.27)
    check('og til venstre henter dem fram', await title() == 'Testvise i F'
          and not await page.evaluate("$('song').classList.contains('focus')"))
    await tap(.8)
    check('ytterst til høyre går til neste', await title() == 'Mollvise', await title())
    check('da er pila tilbake også blå', 'song' in await page.get_attribute('#prev', 'class')
          and await page.get_attribute('#prev', 'aria-label') == 'Forrige låt')
    await tap(.2)
    check('og ytterst til venstre til forrige', await title() == 'Testvise i F', await title())

    print('Del og last ned ved knappen')
    sheet = page.locator('.filesheet > div')

    async def beside(opener):
        await opener()
        await sheet.wait_for(timeout=60000)
        card = await sheet.bounding_box()
        menu = await page.locator('#more').bounding_box()
        return card, menu

    async def press(button):
        await tool(page, button)

    card, menu = await beside(lambda: press('#pdf'))
    button = await page.locator('#pdf').bounding_box()
    check('valgene kommer til venstre for menyen, i høyde med knappen', card['x'] + card['width'] <= menu['x']
          and abs((card['y'] + card['height'] / 2) - (button['y'] + button['height'] / 2)) < 2, (card, menu, button))
    check('uten noen «Lukk»', await page.locator('.filesheet button', has_text='Lukk').count() == 0)
    await page.screenshot(path=str(shots / '72-eksport.png'))
    await page.mouse.click(120, 900)
    await page.wait_for_timeout(300)
    check('et trykk utenfor tar dem bort, uten å gjøre noe annet', await page.locator('.filesheet').count() == 0
          and await page.is_visible('#more') and await title() == 'Testvise i F')
    for selector, ending in [('#pdf', '.pdf'), ('#midi', '.mid')]:
        await beside(lambda: press(selector))
        async with page.expect_download() as wait:
            await page.locator('.filesheet button', has_text='Last ned').click()
        download = await wait.value
        check(f'{ending} lastes ned', download.suggested_filename.endswith(ending)
              and await page.locator('.filesheet').count() == 0, download.suggested_filename)
    # where the device can share, both files can go straight to another app (Logic, forScore)
    await page.evaluate("window.shared=[];navigator.canShare=d=>!!d?.files?.length;"
                        "navigator.share=async d=>{window.shared.push([d.files[0].name.split('.').pop(),d.files[0].type])};true")
    # Chrome and Edge pass on a PDF, but not a MIDI file: there «Del …» would do the same as «Last ned»
    for selector, wanted in [('#pdf', ['Del …', 'Last ned']), ('#midi', ['Last ned'])]:
        await beside(lambda: press(selector))
        offered = await page.locator('.filesheet button').all_inner_texts()
        check(f'i Chrome: {" og ".join(wanted)} for {selector[1:].upper()}', offered == wanted, offered)
        await page.keyboard.press('Escape')
    await page.evaluate("Object.defineProperty(navigator,'userAgentData',{value:undefined,configurable:true});true")
    for selector in ['#pdf', '#midi']:
        await beside(lambda: press(selector))
        offered = await page.locator('.filesheet button').all_inner_texts()
        check(f'på iPad: «Del …» står over «Last ned» for {selector[1:].upper()}', offered == ['Del …', 'Last ned'], offered)
        await page.locator('.filesheet button', has_text='Del').click()
        await page.wait_for_timeout(300)
    shared = await page.evaluate('window.shared')
    check('og fila gis videre med riktig type', shared == [['pdf', 'application/pdf'], ['mid', 'audio/midi']]
          and await page.locator('.filesheet').count() == 0, shared)
    await page.evaluate('delete navigator.canShare;delete navigator.share;delete navigator.userAgentData')
    await settings(page)
    async with page.expect_download() as wait:
        await page.click('#backup')
    download = await wait.value
    check('sikkerhetskopien lastes rett ned, uten «Del …»', download.suggested_filename.endswith('.json')
          and await page.locator('.filesheet').count() == 0, download.suggested_filename)
    await beside(lambda: page.evaluate("$('more').hidden&&$('more-open').click();$('pdf').click()"))
    await page.keyboard.press('Escape')
    check('Esc tar bort valgene, og lar menyen stå', await page.locator('.filesheet').count() == 0 and await page.is_visible('#more'))
    await page.keyboard.press('Escape')
    await page.set_viewport_size({'width': 390, 'height': 750})
    await page.wait_for_timeout(800)
    card, _ = await beside(lambda: press('#midi'))
    button = await page.locator('#midi').bounding_box()
    check('på telefon kommer de under knappen, innenfor skjermen', card['y'] >= button['y'] + button['height']
          and card['x'] >= 0 and card['x'] + card['width'] <= 390, (card, button))
    await page.screenshot(path=str(shots / '73-eksport-mobil.png'))
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.set_viewport_size({'width': 834, 'height': 1110})

    print('Metronomen')
    await open_song(page, 'Testvise i F')
    await page.click('#play-open')
    await page.wait_for_function("play.tune&&!/Gjør klar/.test(document.querySelector('#pl-note').textContent)", timeout=60000)
    pressed = lambda box: page.evaluate(f"[...document.querySelectorAll('#{box} [aria-pressed=true]')].map(b=>b.getAttribute('aria-label')||b.textContent)")
    visible = lambda *ids: page.evaluate(f"{list(ids)}.map(id=>!!document.getElementById(id).offsetParent)")
    check('ruta har to faner og åpner på avspillingen, uten valg for klikk', await pressed('pl-tabs') == ['Avspilling']
          and await visible('pl-sub', 'pl-beats') == [False, False], await pressed('pl-tabs'))
    await page.click('[data-mix=click]')
    check('«Klikk» er ett av instrumentene, og gir valget av deling', await page.locator('#pl-sub').is_visible())
    drawn = lambda: page.evaluate("[...document.querySelectorAll('#pl-sub button')].map(b=>[b.querySelectorAll('svg .head').length,b.querySelectorAll('svg .beam').length,b.querySelectorAll('svg .dot').length,b.textContent.trim()])")
    check('delingene er tegnet som noter, ikke skrevet som ord', await drawn() == [[1, 0, 0, ''], [2, 1, 0, ''], [4, 2, 0, '']], await drawn())
    await page.evaluate("window.sig=play.tune.bars[0].sig;play.tune.bars[0].sig={n:6,d:8};playUi()")
    check('i 6/8: punktert fjerdedel, tre åttedeler og seks sekstendeler',
          await drawn() == [[1, 0, 1, ''], [3, 1, 0, ''], [6, 2, 0, '']], await drawn())
    await page.screenshot(path=str(shots / '74-metronom-68.png'))
    await page.evaluate("play.tune.bars[0].sig=window.sig;playUi()")
    check('og vanlige noter igjen', await drawn() == [[1, 0, 0, ''], [2, 1, 0, ''], [4, 2, 0, '']], await drawn())
    # the click that goes along with the playing: on every beat, the first of the bar loudest
    heard = await page.evaluate("""(async()=>{
        const rate=44100,ctx=new OfflineAudioContext(1,rate*4,rate),arr=arranged(play.tune,view.song);
        Spill.render(ctx,await Spill.load(ctx),arr,{tempo:play.tune.tempo,mute:{piano:true,bass:true,drums:true,melody:true},count:false});
        const d=(await ctx.startRendering()).getChannelData(0),peak=(a,b)=>{let m=0;for(let i=Math.floor(a*rate);i<b*rate;i++)m=Math.max(m,Math.abs(d[i]));return m;};
        const beat=60/play.tune.tempo[0].bpm;
        return{on:[0,1,2,3,4].map(n=>peak(.05+n*beat,.05+n*beat+.03)),between:[0,1,2,3].map(n=>peak(.05+n*beat+beat*.5,.05+n*beat+beat*.9))};
    })()""")
    check('klikket: tydelig på hvert slag, sterkest på det første, stille imellom',
          min(heard['on']) > .2 and heard['on'][0] > heard['on'][1] and max(heard['between']) < .02, heard)
    await page.click('[data-mix=click]')
    check('slått av: delingen går bort igjen', await page.locator('#pl-sub').is_hidden())

    await page.click('#pl-tabs [data-tab=click]')
    ids = ['pl-go', 'pl-tap', 'pl-bpm', 'pl-share', 'pl-sub', 'pl-beats', 'pl-parts', 'pl-feel', 'pl-countline', 'pl-meter']
    check('metronomfanen har bare det den trenger', await visible(*ids) == [True] * 5 + [False] * 5, await visible(*ids))
    check('en prikk for hvert slag i takta, ingen tall', await page.locator('#pl-beats b').all_inner_texts() == ['', '', '', ''])
    check('tempoet er låtas', await pressed('pl-share') == ['100 %'] and '120' in await page.inner_text('#pl-tempo'))
    seen = []
    for share in ['25 %', '50 %', '75 %', '100 %']:
        await page.click(f'#pl-share button:has-text("{share}")')
        seen.append((await page.inner_text('#pl-tempo'), await pressed('pl-sub')))
    check('tempo som del av låtas, og åttendeler når det er en firedel',
          [t.split()[-1] for t, _ in seen] == ['30', '60', '90', '120']
          and [s for _, s in seen] == [['8-deler'], ['4-deler'], ['4-deler'], ['4-deler']], seen)
    await page.click('#pl-sub [data-sub="16"]')
    await page.click('#pl-share button:has-text("25 %")')
    await page.click('#pl-share button:has-text("100 %")')
    check('men et valg du har gjort selv står', await pressed('pl-sub') == ['16-deler'])
    await page.click('#pl-sub [data-sub="4"]')
    await page.screenshot(path=str(shots / '74-metronom.png'))
    # it goes until it is stopped, also past the end of the song (8 bars: 7 s at 260)
    await page.evaluate('setTempo(260)')
    await page.click('#pl-go')
    await page.wait_for_function('!!play.run&&play.beat>=0', timeout=60000)
    await page.evaluate('window.was=play.run')
    check('Start gir en liten linje med slagene i', await page.locator('#tools').is_hidden()
          and await visible('pl-beats', 'pl-tempo', 'pl-where', 'pl-share') == [True, True, False, False])
    await page.wait_for_function('play.beat===3', timeout=10000)
    await page.wait_for_function("play.beat===0&&document.querySelector('#pl-beats b.on')===document.querySelector('#pl-beats b')", timeout=10000)
    await page.wait_for_timeout(9000)
    await page.wait_for_function('play.beat===2', timeout=10000)
    check('den går til man stopper, også etter at låta ville vært slutt', await page.evaluate('play.run===window.was&&play.open'))
    await page.screenshot(path=str(shots / '76-metronom-gar.png'))
    await page.click('#pl-set')
    await page.click('#pl-sub [data-sub="8"]')
    await page.click('#pl-share button:has-text("50 %")')
    check('deling og tempo byttes mens den går, og prosentene regnes av ditt eget tempo', await page.evaluate('play.run===window.was')
          and '130' in await page.inner_text('#pl-tempo') and await pressed('pl-sub') == ['8-deler'], await page.inner_text('#pl-tempo'))
    await page.click('#pl-own')
    check('«Originaltempo» setter tempoet tilbake', await page.evaluate('play.run===window.was&&chosenTempo()===ownTempo()')
          and '120' in await page.inner_text('#pl-tempo') and await page.is_hidden('#pl-own'))
    await page.click('#pl-tabs [data-tab=play]')
    check('bytter man fane, stopper det som lyder', await page.evaluate('!play.run&&!play.going')
          and await page.inner_text('#pl-go') == '▶ Start' and await visible('pl-beats', 'pl-parts') == [False, True])
    await page.click('#pl-tabs [data-tab=click]')
    await page.click('#play-open')
    await page.click('#play-open')
    check('ruta husker fanen man brukte sist', await pressed('pl-tabs') == ['Metronom'])
    await page.click('#pl-share button:has-text("100 %")')
    await page.click('#pl-sub [data-sub="4"]')
    await page.click('#pl-tabs [data-tab=play]')
    await page.click('#play-open')

    print('Metronom til tekstark')
    await open_song(page, 'Prøvetekst')
    check('tekstarket har også hodetelefonene', await page.is_visible('#play-open'))
    await page.click('#play-open')
    ids = ['pl-tabs', 'pl-share', 'pl-feel', 'pl-parts', 'pl-countline', 'pl-first', 'pl-go', 'pl-tap', 'pl-bpm', 'pl-sub', 'pl-meter']
    check('der er det bare metronom', await visible(*ids) == [False] * 6 + [True] * 5 and '100' in await page.inner_text('#pl-tempo'),
          (await visible(*ids), await page.inner_text('#pl-tempo')))
    await page.click('#pl-faster')
    check('tempoet stilles selv', '104' in await page.inner_text('#pl-tempo'))
    await page.fill('#pl-bpm', '96')
    await page.press('#pl-bpm', 'Enter')
    check('og kan skrives inn', '96' in await page.inner_text('#pl-tempo') and await page.input_value('#pl-bpm') == '96',
          (await page.inner_text('#pl-tempo'), await page.input_value('#pl-bpm')))
    await page.click('#pl-meter [data-meter="3/4"]')
    check('og taktarten', await page.locator('#pl-beats b').count() == 3
          and await pressed('pl-meter') == ['3/4'])
    await page.screenshot(path=str(shots / '75-metronom-tekstark.png'))
    await page.click('#pl-go')
    await page.wait_for_function('!!play.run&&play.beat===2', timeout=60000)
    check('den går og teller', await page.inner_text('#pl-go') == '■ Stopp' and await page.locator('#pl-where').is_hidden())
    await page.click('#pl-go')
    check('og stopper, med linja klar', await page.evaluate('!play.run&&play.open') and await page.locator('#pl-go').is_visible()
          and await page.locator('#pl-meter').is_hidden())
    await page.click('#play-open')
    await page.click('#play-open')
    check('hodetelefonene henter fram ruta og tar den så bort', await page.locator('#player').is_hidden())
    await page.click('#play-open')
    check('taktarten huskes for arket', await pressed('pl-meter') == ['3/4'])
    await page.click('#play-open')
    check('ingen feil i konsollen', not errors, errors[:5])
    await context.close()


MANY = [('Alfie', 'Burt Bacharach, Hal David'), ('Bjelleklang', 'James Pierpont'), ('Deilig er jorden', 'Trad.'),
         ('Du grønne, glitrende tre', 'C.E.F. Weyse'), ('En stjerne skinner i natt', 'Tore W. Aas'), ('Glade jul', 'Franz Xaver Gruber'),
         ('Himmel på jord', ''), ('Julekveldsvise', 'Alf Prøysen'), ('Aa vestland', 'Trad.'), ('O helga natt', 'Adolphe Adam'),
         ('Ønskedrøm', ''), ('Å, kom nå med lovsang', 'Trad.'), ('Vintervise', 'Trad.'), ('Romjulsdrøm', 'Alf Prøysen'),
         ('Musevisa', 'Alf Prøysen'), ('Selmas sang', 'Eva Weel Skram'), ('White Christmas', 'Irving Berlin')]

async def library(browser, url, songs, shots):
    """A–Å i listene, egen eller alfabetisk rekkefølge, tonearthknappen og «Om låta»"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(1000)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1', timeout=120000)
    first = await page.evaluate('songs[0].title')
    await page.evaluate('''async names=>{const base=songs[0];let n=0;
        for(const[t,c]of names){const rec={...base,id:'t'+(n++),title:t,composer:c,added:base.added+n};await save(rec);songs.push(rec);}
        setlists.push({id:'jul',kind:'setlist',name:'Jul',items:[]});
        const s=setById('jul');for(const k of[9,1,13,0,7,5,11,3,16,10,2])s.items.push(ownItem(songById('t'+k)));
        await saveSet(s);list();return 0}''', MANY)

    await page.click('#back')
    await page.wait_for_timeout(600)
    lib = await titles(page, '#list')
    check('låtlista står A–Å, med Aa under A', lib[:3] == ['Aa vestland', 'Alfie', 'Bjelleklang'] and lib[-1] == 'Å, kom nå med lovsang' and lib[-2] == 'Ønskedrøm', lib)
    check('komponisten står under tittelen', 'James Pierpont' in await page.locator('#list li', has_text='Bjelleklang').inner_text())
    check('bokstavstripa vises når lista er lang', await page.locator('#strip').is_visible())
    await page.screenshot(path=str(shots / 'c1-liste.png'))
    box = await page.locator('#strip span', has_text='V').bounding_box()
    await page.mouse.move(box['x'] + 10, box['y'] + 8); await page.mouse.down()
    check('bokstaven vises stort mens man holder', await page.locator('#bubble').is_visible() and await page.inner_text('#bubble') == 'V')
    await page.screenshot(path=str(shots / 'c-2-strip.png'))
    await page.mouse.up()
    top = await page.evaluate("document.querySelector('#list li[data-letter=\"V\"]').getBoundingClientRect().top")
    check('og lista ruller dit', top < 700, top)
    await page.fill('#find', 'prøysen')
    check('søket finner komponisten, og stripa går bort', len(await titles(page, '#list')) == 3 and await page.locator('#strip').is_hidden(), await titles(page, '#list'))
    await page.fill('#find', '')

    # the setlist
    await page.evaluate("showLib('jul')"); await page.wait_for_timeout(600)
    manual = await titles(page, '#set-items')
    check('setlisten starter i egen rekkefølge', manual[0] == 'O helga natt' and await page.locator('#set-items .drag').count() == 11 and await page.locator('#strip').is_hidden(), manual)
    await page.screenshot(path=str(shots / 'c-3-set.png'))
    await page.click('#set-order button[data-order="alpha"]'); await page.wait_for_timeout(400)
    alpha = await titles(page, '#set-items')
    check('A–Å sorterer, uten håndtak, med stripe', alpha[0] == 'Alfie' and await page.locator('#set-items .drag').count() == 0 and await page.locator('#strip').is_visible(), alpha)
    check('egen rekkefølge er urørt', await page.evaluate("setById('jul').items.map(x=>x.song)") == ['t9', 't1', 't13', 't0', 't7', 't5', 't11', 't3', 't16', 't10', 't2'])
    await page.screenshot(path=str(shots / 'c-4-alpha.png'))
    await page.locator('#set-items .open').nth(1).click(); await settled(page)
    line = await page.inner_text('#setpos')
    check('plassen og neste følger den viste rekkefølgen', f'2 av 11 · neste: {alpha[2]}' in line, line)
    await page.keyboard.press('ArrowRight'); await page.wait_for_timeout(300)
    await page.evaluate("move(1)"); await settled(page)
    check('pila går til neste i A–Å', await page.evaluate('view.song.title') in alpha[2:4], await page.evaluate('view.song.title'))
    await page.click('#to-sets'); await page.evaluate("showLib('jul')"); await page.wait_for_timeout(500)
    await page.click('#set-order button[data-order="manual"]'); await page.wait_for_timeout(300)
    check('tilbake til egen rekkefølge', await titles(page, '#set-items') == manual)
    await page.fill('#set-find', 'jul'); await page.wait_for_timeout(200)
    found_ = await titles(page, '#set-items')
    check('søk i setlisten, uten håndtak', 'Glade jul' in found_ and len(found_) < 5 and await page.locator('#set-items .drag').count() == 0, found_)
    await page.fill('#set-find', 'zzz')
    check('ingen treff', 'Ingen treff.' in await page.inner_text('#set-items'))
    await page.fill('#set-find', '')

    # the key button
    pill = page.locator('#set-items li', has_text='Glade jul').locator('.keypill')
    own = await pill.evaluate("e=>e.childNodes[0].textContent")
    await pill.click(); await page.wait_for_timeout(200)
    labels = await page.locator('#keys-grid button').all_inner_texts()
    check('tolv tonearter, med stjerne ved låtas egen', len(labels) == 12 and sum('★' in x for x in labels) == 1, labels)
    await page.screenshot(path=str(shots / 'c-5-keys.png'))
    await page.locator('#keys-grid button', has_text='E♭').click(); await page.wait_for_timeout(300)
    check('tonearten byttes i setlisten og knappen blir blå', await page.locator('#set-items li', has_text='Glade jul').locator('.keypill.changed').count() == 1
          and await page.evaluate("setById('jul').items.find(x=>x.song==='t5').key") == -3)
    check('og kan tilbakestilles', await page.locator('#set-reset').is_visible())
    # the song on the screen
    await page.locator('#set-items li', has_text='Glade jul').locator('.open').click(); await settled(page)
    await page.click('#to-sets'); await page.evaluate("showLib('jul')"); await page.wait_for_timeout(400)
    await page.locator('#set-items li', has_text='Glade jul').locator('.keypill').click()
    await page.locator('#keys-grid button', has_text='A').filter(has_not_text='♭').click()
    await settled(page); await page.wait_for_timeout(800)
    check('låta på skjermen får den nye tonearten, og beholder den', await page.evaluate('view.key') == 3
          and await page.evaluate("setById('jul').items.find(x=>x.song==='t5').key") == 3 and await page.locator('#lib').is_visible(), await page.evaluate('view.key'))
    await page.evaluate('backToSong()'); await page.wait_for_timeout(800)
    check('også etter at lista er lukket', await page.evaluate("setById('jul').items.find(x=>x.song==='t5').key") == 3)

    # «Om låta»
    await page.click('#about-open'); await page.wait_for_timeout(300)
    check('«i» åpner Om låta', await page.locator('#about').is_visible() and await page.input_value('#about-title') == 'Glade jul'
          and await page.input_value('#about-composer') == 'Franz Xaver Gruber')
    check('setlisten er haket av', await page.locator('#about-sets button[aria-pressed="true"]').count() == 1)
    await page.screenshot(path=str(shots / 'c-6-about.png'))
    await page.locator('#about-sets button', has_text='Jul').click(); await page.wait_for_timeout(200)
    check('uten hake er den ute av setlisten', await page.evaluate("setById('jul').items.some(x=>x.song==='t5')") is False and await page.evaluate('view.set') is None)
    await page.locator('#about-sets button', has_text='Jul').click(); await page.wait_for_timeout(200)
    check('hake igjen: samme plass og toneart', await page.evaluate("setById('jul').items.findIndex(x=>x.song==='t5')") == 5
          and await page.evaluate("setById('jul').items[5].key") == 3)
    await page.fill('#about-title', 'Stille natt'); await page.fill('#about-composer', 'F. Gruber')
    await page.click('#about-done'); await settled(page); await page.wait_for_timeout(1500); await settled(page)
    check('ny tittel og komponist er lagret', await page.evaluate("[songById('t5').title,songById('t5').composer,songById('t5').renamed]") == ['Stille natt', 'F. Gruber', True])
    check('tittelen øverst er ny', await page.inner_text('#song-title') == 'Stille natt')
    stored = await page.evaluate("new Promise(done=>{const off=db.collection('songs').onSnapshot(s=>{const x=s.docs.find(d=>d.id==='t5').data();done([x.title,x.composer,x.renamed,!!x.z]);setTimeout(()=>off())})})")
    check('og står slik i databasen, med fila i behold', stored == ['Stille natt', 'F. Gruber', True, True], stored)
    heading = await page.evaluate("(async()=>{const z=await JSZip.loadAsync(view.song.m,{base64:true});const n=Object.keys(z.files).find(n=>/^[^\\/]*\\.mscx$/.test(n));return(await z.file(n).async('string')).match(/<VBox>[\\s\\S]*?<\\/VBox>/)[0]})()")
    check('arket får den nye overskriften', 'Stille natt' in heading and 'F. Gruber' in heading and first not in heading, heading[:600])
    await page.screenshot(path=str(shots / 'c-7-sheet-new.png'))
    await page.click('#m-chords'); await settled(page); await page.wait_for_timeout(500)
    await page.screenshot(path=str(shots / 'c-8-chords-new.png'))
    await page.click('#about-open'); await page.fill('#about-title', '   '); await page.click('#about-done'); await page.wait_for_timeout(500)
    check('tom tittel beholder den gamle', await page.evaluate("songById('t5').title") == 'Stille natt')
    await page.reload(); await page.wait_for_function('songs.length==18', timeout=60000); await settled(page); await page.wait_for_timeout(1500); await settled(page)
    check('etter oppfrisking står det nye', await page.evaluate("songById('t5').title") == 'Stille natt' and await page.inner_text('#song-title') == 'Stille natt', await page.inner_text('#song-title'))

    # Info and delete from the lists
    await page.click('#back'); await page.wait_for_timeout(600)
    row = page.locator('#list li', has_text='Alfie')
    await act(page, row, 'Info')
    check('«Info» i lista åpner Om låta', await page.locator('#about').is_visible() and await page.input_value('#about-title') == 'Alfie')
    await page.keyboard.press('Escape')
    check('Escape lukker boksen, ikke lista', await page.locator('#about').is_hidden() and await page.locator('#lib').is_visible())
    await act(page, row, 'Info')
    await page.click('#about-del'); await page.wait_for_timeout(1200)
    check('«Slett låta» sletter', await page.evaluate("songById('t0')===undefined") and 'Alfie' not in await titles(page, '#list'))
    await page.screenshot(path=str(shots / 'c-9-deleted.png'))
    await page.locator('#undo button').click(); await page.wait_for_timeout(1500)
    check('«Angre» henter den tilbake', await page.evaluate("songById('t0')?.title") == 'Alfie')
    # deleting the song on the screen from the «i» button
    await page.evaluate('backToSong()'); await page.wait_for_timeout(500)
    await page.click('#about-open'); await page.click('#about-del'); await page.wait_for_timeout(1500)
    check('sletting fra «i» viser lista, og låta er borte', await page.evaluate("songById('t5')===undefined") and await page.locator('#lib').is_visible() and await page.locator('#about-open').is_hidden())
    await page.locator('#undo button').click(); await page.wait_for_timeout(2500)
    check('«Angre» setter den tilbake på skjermen', await page.evaluate("songById('t5')?.title") == 'Stille natt' and await page.evaluate("view.song?.rec.id") == 't5', await page.evaluate("view.song?.rec.id"))

    # a reader sees none of it
    await page.evaluate("canEdit=false;document.body.classList.add('viewer');$('set-items').dataset.reads='';$('list').dataset.reads='';list();showLib('jul')")
    await page.wait_for_timeout(400)
    check('leseren har ingen håndtak, tonearthknapp, sveip eller «i»', await page.locator('#set-items button.keypill').count() == 0
          and await page.locator('#set-items .swipe').count() == 0 and await page.locator('#about-open').is_hidden() and await page.locator('#set-items .drag:visible').count() == 0)
    check('men A–Å og søk', await page.locator('#set-order').is_visible() and await page.locator('#set-find').is_visible())

    # phone
    await page.evaluate("canEdit=true;document.body.classList.remove('viewer');$('set-items').dataset.reads='';$('list').dataset.reads='';list()")
    await page.set_viewport_size({'width': 390, 'height': 700}); await page.wait_for_timeout(800)
    await page.evaluate("openLib('songs')"); await page.wait_for_timeout(500)
    await page.screenshot(path=str(shots / 'c-10-phone-lib.png'))
    await page.evaluate("showLib('jul')"); await page.wait_for_timeout(500)
    await page.screenshot(path=str(shots / 'c-11-phone-set.png'))
    await page.evaluate("openAbout('t5')"); await page.wait_for_timeout(300)
    await page.screenshot(path=str(shots / 'c-12-phone-about.png'))
    await page.evaluate("closeAbout();backToSong()"); await page.wait_for_timeout(800)
    await page.screenshot(path=str(shots / 'c-13-phone-top.png'))
    check('ingen feil i konsollen', not errors, errors[:5])
    await context.close()


async def correcting(browser, url, songs, shots):
    """akkordretting med tastaturet, i noter og i akkorder"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(1000)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1', timeout=120000)
    await page.click('#back')
    await page.locator('#list .open').first.click()
    await settled(page)
    for mode, button in [('notes', '#m-notes'), ('chords', '#m-chords')]:
        print(mode)
        await page.click(button)
        await settled(page)
        if not await page.evaluate('view.editing'):
            await page.evaluate("$('edit').click()")
        await page.wait_for_timeout(1500)
        # the first chord on the page
        where = await page.evaluate('''()=>{const info=infoNow(),h=info.hits[0][0],c=h.chords[0],fit=fitOf(info.page),
            r=view.pages[0].getBoundingClientRect();return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}''')
        await page.mouse.click(*where)
        await page.wait_for_timeout(500)
        check('tastaturet kommer opp', await page.locator('#editor').is_visible())
        first = await page.inner_text('#ed-chord')
        keys = await page.locator('#ed-keys button').all_inner_texts()
        await page.screenshot(path=str(shots / f'c-k1-{mode}.png'))
        await page.locator('#ed-keys button').nth(1).click()
        await page.locator('#ed-mods button', has_text='7').first.click()
        check('akkorden står i toppen med en gang', await page.inner_text('#ed-chord') == keys[1] + '7', await page.inner_text('#ed-chord'))
        await page.wait_for_function('!drawing', timeout=60000)
        await page.wait_for_timeout(500)
        check('og tastaturet står fremdeles', await page.locator('#editor').is_visible())
        check('merket står på arket', await page.locator('.mark').count() == 1)
        edits = await page.evaluate('Object.values(view.song.edits.full).map(e=>e.to)')
        check('endringen er lagret i låta', len(edits) == 1 and edits[0]['n'] in ('m7', '7'), edits)
        check('og i biblioteket', await page.evaluate('Object.keys(songs[0].edits.full).length') == 1)
        await page.screenshot(path=str(shots / f'c-k2-{mode}.png'))
        await page.click('#ed-undo')
        await page.wait_for_function('!drawing', timeout=60000)
        await page.click('#ed-undo')
        await page.wait_for_function('!drawing', timeout=60000)
        check('«Angre» to ganger gir akkorden i fila', await page.inner_text('#ed-chord') == first
              and await page.evaluate('Object.keys(view.song.edits.full).length') == 0, await page.inner_text('#ed-chord'))
        check('da er det ingenting mer å angre', await page.locator('#ed-undo').is_disabled())
        # Flere … and typing
        await page.locator('#ed-mods button', has_text='Flere').click()
        await page.screenshot(path=str(shots / f'c-k3-{mode}.png'))
        await page.fill('#ed-text', 'xyz')
        await page.click('#ed-use')
        check('en ukjent akkord sies fra om', 'Ukjent' in await page.inner_text('#ed-msg'))
        check('«Flere …» har bare endelser', (await texts(page, '#ed-suffix button'))[:3] == ['sus2', '9', 'maj9'], await texts(page, '#ed-suffix button'))
        await page.fill('#ed-text', 'C7b9#11/G')
        await page.press('#ed-text', 'Enter')
        await page.wait_for_function('!drawing', timeout=60000)
        await page.wait_for_timeout(300)
        got = await page.inner_text('#ed-chord')
        check('en skrevet akkord kommer inn', got == 'C7♭9♯11/G', got)
        await page.locator('#ed-mods button', has_text='bass').click()
        await page.screenshot(path=str(shots / f'c-k4-{mode}.png'))
        await page.click('#ed-nobass')
        await page.wait_for_function('!drawing', timeout=60000)
        check('«Uten bass»', await page.inner_text('#ed-chord') == 'C7♭9♯11', await page.inner_text('#ed-chord'))
        await page.click('#ed-nc')
        await page.wait_for_function('!drawing', timeout=60000)
        await page.wait_for_timeout(400)
        check('N.C.', await page.inner_text('#ed-chord') == 'N.C.' and not await page.locator('#ed-del').is_disabled(), await page.inner_text('#ed-chord'))
        await page.screenshot(path=str(shots / f'c-k5-{mode}.png'))
        await page.click('#ed-del')
        await page.wait_for_function('!drawing', timeout=60000)
        await page.wait_for_timeout(400)
        check('«Fjern akkord»', await page.inner_text('#ed-chord') == '' and await page.locator('#ed-del').is_disabled())
        await page.click('#ed-reset')
        await page.wait_for_function('!drawing', timeout=60000)
        await page.wait_for_timeout(400)
        check('«Tilbake til fila»', await page.inner_text('#ed-chord') == first and await page.evaluate('Object.keys(view.song.edits.full).length') == 0,
              await page.inner_text('#ed-chord'))
        # stepping, and several quick taps
        await page.click('#ed-next')
        await page.wait_for_timeout(200)
        for i in (0, 3, 4):
            await page.locator('#ed-keys button').nth(i).click()
        await page.wait_for_function('!drawing', timeout=60000)
        await page.wait_for_timeout(400)
        check('flere raske trykk gir den siste', await page.inner_text('#ed-chord') == keys[4], (await page.inner_text('#ed-chord'), keys[4]))
        await page.click('#ed-list')
        rows = await page.locator('#fx-list li span').all_inner_texts()
        check('«Endringer» lister dem', len(rows) >= 1, rows)
        await page.locator('#fx-list button').first.click()
        await page.wait_for_function('!drawing', timeout=60000)
        await page.evaluate('view.song.edits.full={};view.song.edits.easy={};corrected()')
        await page.wait_for_function('!drawing', timeout=60000)
        await page.evaluate("document.getElementById('edit').click()")
        await page.wait_for_timeout(1000)

    # the row of places: every eighth of the bar, also between two beats. Fields stand on the whole beats only
    await page.click('#m-chords')
    await settled(page)
    if not await page.evaluate('view.editing'):
        await page.evaluate("$('edit').click()")
    await page.wait_for_timeout(1500)
    fields = "view.pages[0].querySelectorAll('.dots rect:not([data-extra])').length"
    before = await page.evaluate(fields)
    await page.evaluate("()=>{const h=infoNow().hits[0][1];openSpot(h,h.chords[0].pos)}")
    await page.wait_for_timeout(500)
    cells = page.locator('#ed-beats button')
    labels = [await cells.nth(i).get_attribute('aria-label') for i in range(await cells.count())]
    check('«Velg slag» har åttedelene', labels == ['Slag 1', 'Slag 1-og', 'Slag 2', 'Slag 2-og', 'Slag 3', 'Slag 3-og', 'Slag 4', 'Slag 4-og'], labels)
    await cells.nth(3).click()
    await page.wait_for_timeout(500)
    empty = (await page.inner_text('#ed-where'), await cells.nth(3).get_attribute('aria-pressed'), await cells.nth(3).inner_text())
    check('et trykk velger plassen mellom to slag', empty[0] == 'Slag 2-og' and empty[1] == 'true' and await cells.nth(3).locator('b.ring').count() == 0, empty)
    await page.click('#ed-next')
    await page.wait_for_timeout(300)
    check('pila går videre derfra', await page.inner_text('#ed-where') == 'Slag 3', await page.inner_text('#ed-where'))
    await cells.nth(3).click()
    await page.wait_for_timeout(300)
    await page.locator('#ed-keys button').nth(4).click()
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(600)
    put = await page.evaluate('Object.keys(view.song.edits.full)')
    check('akkorden kommer der, og står i raden', put == ['1:720'] and (await page.inner_text('#ed-chord')) in await cells.nth(3).inner_text(),
          (put, await cells.nth(3).inner_text()))
    check('og feltene står fortsatt bare på hele slag', await page.evaluate(fields) == before, (before, await page.evaluate(fields)))
    await page.screenshot(path=str(shots / 'c-slagrad.png'))
    named = await page.evaluate("[placeName(240,720),placeName(720,720),placeName(120,480),placeName(960,480),countAt(240,720),countAt(960,480)]")
    check('i 6/8 telles åttedelene, og sekstendelene får «e» og «a»',
          named == ['åttedel 2', 'åttedel 4', 'slag 1-e', 'slag 3', '2', '3'], named)

    # the list of changes: no dead «Angre», and all of them can be removed and put back
    await page.evaluate("()=>{closePanels();const h=infoNow().hits[0][2];openSpot(h,h.chords[0].pos)}")
    await page.wait_for_timeout(400)
    await page.click('#ed-del')
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(500)
    await page.click('#ed-list')
    await page.wait_for_timeout(500)
    looks = await page.evaluate("[$('fixes').classList.contains('pad'),getComputedStyle($('fixes')).borderTopWidth,getComputedStyle($('edit-row')).visibility,$('fx-close').textContent]")
    check('«Endringer» ser ut som tastaturet, uten knapperaden bak', looks == [True, '0px', 'hidden', 'Tilbake'], looks)
    await page.screenshot(path=str(shots / 'c-endringer.png'))
    lines = page.locator('#fx-list li')
    check('to endringer, to linjer', await lines.count() == 2, await lines.all_inner_texts())
    await lines.locator('button').last.click()
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(500)
    await lines.locator('button').first.click()
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(500)
    check('etter siste «Angre» står det ingen linje igjen', await lines.count() == 0 and await page.locator('#fx-none').is_visible()
          and await page.locator('#fx-all').is_hidden() and await page.evaluate('fixCount()') == 0)
    await page.evaluate("()=>{closePanels();const h=infoNow().hits[0][1];openSpot(h,h.chords[0].pos)}")
    await page.wait_for_timeout(400)
    await page.locator('#ed-keys button').nth(2).click()
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(500)
    changed = await page.evaluate('JSON.stringify(view.song.edits)')
    await page.click('#ed-list')
    await page.wait_for_timeout(400)
    await page.click('#fx-all')
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(500)
    gone = (await page.evaluate('fixCount()'), await page.evaluate('JSON.stringify(songs[0].edits)'), await page.inner_text('#undo span'))
    check('«Fjern alle endringer» tar bort alle og lagrer', gone == (0, '{"full":{},"easy":{}}', 'Alle endringer er fjernet.')
          and await page.locator('#fixes').is_hidden(), gone)
    await page.click('#undo button')
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(600)
    back = await page.evaluate('[JSON.stringify(view.song.edits),JSON.stringify(songs[0].edits)]')
    check('og «Angre» henter dem tilbake', back == [changed, changed], (changed, back))
    await page.evaluate("$('fx-open').click()")
    await page.wait_for_timeout(500)
    await page.click('#fx-close')
    await page.wait_for_timeout(600)
    check('«Tilbake» på lista går til tastaturet', await page.evaluate('view.editing') and await page.locator('#fixes').is_hidden()
          and await page.locator('#editor').is_visible())
    await page.click('#done-edit')
    await page.wait_for_timeout(600)
    check('«Ferdig» øverst avslutter rettingen', await page.evaluate('!view.editing') and await page.locator('#editor').is_hidden()
          and await page.locator('#more-open').is_visible() and await page.locator('#done-edit').is_hidden())
    await page.evaluate('view.song.edits={full:{},easy:{}};corrected()')
    await page.wait_for_function('!drawing', timeout=60000)

    # one thing at a time: the correcting puts the playing away, and «Ferdig» on the keys ends it
    await page.click('#m-chords')
    await settled(page)
    if await page.evaluate('view.editing'):
        await page.evaluate("$('edit').click()")
        await page.wait_for_timeout(800)
    await page.click('#play-open')
    await page.wait_for_timeout(500)
    await page.evaluate("$('edit').click()")
    await page.wait_for_timeout(1200)
    check('«Rediger akkorder» lukker avspillingen, og hodetelefonene er borte så lenge man retter',
          await page.evaluate('view.editing&&!play.open&&!play.run') and await page.locator('#player').is_hidden()
          and await page.locator('#play-open').is_hidden())
    at = await page.evaluate('''()=>{const info=infoNow(),h=info.hits[0][0],c=h.chords[0],fit=fitOf(info.page),r=view.pages[0].getBoundingClientRect();
        return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}''')
    await page.mouse.click(*at)
    await page.wait_for_timeout(400)
    check('«Ferdig» står øverst til høyre, der «⋯» står ellers', await page.inner_text('#done-edit') == 'Ferdig'
          and await page.locator('#done-edit').is_visible() and await page.locator('#more-open').is_hidden())
    check('toneartknappene er borte mens man retter', await page.locator('.pitch').is_hidden())
    await page.screenshot(path=str(shots / 'c-ferdig.png'))
    size = page.viewport_size
    await page.set_viewport_size({'width': 390, 'height': 844})
    await page.wait_for_timeout(900)
    if await page.locator('#editor').is_hidden():
        await page.mouse.click(*await page.evaluate('''()=>{const info=infoNow(),h=info.hits[0][0],c=h.chords[0],fit=fitOf(info.page),r=view.pages[0].getBoundingClientRect();
            return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}'''))
        await page.wait_for_timeout(500)
    free = await page.evaluate("[$('done-edit').getBoundingClientRect().bottom,$('editor').getBoundingClientRect().top,$('done-edit').getBoundingClientRect().right]")
    check('på telefonen dekker tastaturet aldri «Ferdig»', free[0] <= free[1] and free[2] <= 390, free)
    await page.screenshot(path=str(shots / 'c-ferdig-telefon.png'))
    await page.set_viewport_size(size)
    await page.wait_for_timeout(900)
    await page.click('#done-edit')
    await page.wait_for_timeout(1000)
    check('og avslutter rettingen med ett trykk', await page.evaluate('!view.editing') and await page.locator('#editor').is_hidden()
          and await page.locator('#play-open').is_visible())
    # a chord that is chosen is heard, not only one that is put in
    await page.evaluate('view.song.edits={full:{},easy:{}};corrected()')
    await page.wait_for_function('!drawing', timeout=60000)
    await page.click('#m-chords')
    await settled(page)
    await page.evaluate("$('edit').click()")
    await page.wait_for_timeout(1000)
    await page.evaluate("()=>{window.__heard=[];window.__real=Spill.strike;Spill.strike=(ctx,c)=>{__heard.push(c.root);return Promise.resolve()}}")
    chord_at = lambda n: page.evaluate('''n=>{const info=infoNow(),all=info.hits[0].flatMap(h=>h.chords.map(c=>({h,c}))),{h,c}=all[n],fit=fitOf(info.page),
        r=view.pages[0].getBoundingClientRect();return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}''', n)
    await page.mouse.click(*await chord_at(1))
    await page.wait_for_timeout(300)
    check('uten lyd på: stille', await page.evaluate('__heard.length') == 0)
    await page.click('#ed-sound')
    await page.mouse.click(*await chord_at(0))
    await page.wait_for_timeout(300)
    await page.click('#ed-next')
    await page.wait_for_timeout(300)
    await page.click('#ed-prev')
    await page.wait_for_timeout(300)
    heard = await page.evaluate('__heard')
    check('med lyd på høres akkorden man trykker på, og den man blar til', len(heard) >= 2 and heard[0] == heard[-1], heard)
    await page.click('#ed-sound')
    await page.evaluate('()=>{Spill.strike=__real}')
    await page.click('#done-edit')
    await page.wait_for_timeout(600)

    # two fingers make the sheet alone larger: the keys stay, and the page itself is not zoomed
    for width, height in [(1148, 766), (834, 1110)]:
        await page.set_viewport_size({'width': width, 'height': height})
        await page.wait_for_timeout(600)
        await page.evaluate("$('edit').click()")
        await page.wait_for_timeout(1000)
        if await page.locator('#editor').is_hidden():
            await page.mouse.click(*await chord_at(0))
            await page.wait_for_timeout(400)
        seen = lambda: page.evaluate("(()=>{const r=view.pages[0].getBoundingClientRect(),k=$('editor').getBoundingClientRect();return{wide:r.width,left:r.left,keys:[k.left,k.top,k.width,k.height].map(Math.round),page:visualViewport.scale,k:zoom.k}})()")
        before = await seen()
        cdp = await context.new_cdp_session(page)
        mid = await page.evaluate("(()=>{const r=view.pages[0].getBoundingClientRect();return[r.left+r.width/3,r.top+90]})()")

        async def pinch(a, b):
            two = lambda d: [{'x': mid[0] - d, 'y': mid[1], 'id': 1}, {'x': mid[0] + d, 'y': mid[1], 'id': 2}]
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': two(a)})
            for i in range(1, 9):
                await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': two(a + (b - a) * i / 8)})
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            await page.wait_for_timeout(400)

        await pinch(40, 90)
        big = await seen()
        check(f'{width}: to fingre gjør arket større, og tastaturet står urørt', big['wide'] > before['wide'] * 2
              and big['keys'] == before['keys'] and big['page'] == 1, (before, big))
        await finger(page, mid, [mid[0] - 80, mid[1]])
        moved = await seen()
        check(f'{width}: én finger flytter arket da', moved['left'] < big['left'] - 40 and moved['k'] == big['k']
              and moved['keys'] == before['keys'], (big, moved))
        for _ in range(12):
            if await page.locator('#ed-next').is_visible():
                await page.click('#ed-next')
        await page.wait_for_timeout(400)
        inside = await page.evaluate("(()=>{const m=document.querySelector('.mark').getBoundingClientRect(),v=inView(),s=$('stage').getBoundingClientRect();return m.left>=s.left-1&&m.right<=s.left+v.width+1&&m.top>=s.top+v.top-1&&m.bottom<=s.top+v.foot+1})()")
        check(f'{width}: og arket følger med når pilene går videre', inside)
        await page.screenshot(path=str(shots / f'c-zoom-{width}.png'))
        await pinch(150, 20)
        check(f'{width}: klypet sammen igjen står arket som før', (await seen())['k'] == 1 and abs((await seen())['wide'] - before['wide']) < 2, await seen())
        await pinch(40, 90)
        await page.click('#done-edit')
        await page.wait_for_timeout(700)
        check(f'{width}: «Ferdig» tar bort zoomen', await page.evaluate("zoom.k===1&&$('spread').style.transform===''"))
    await page.set_viewport_size({'width': 834, 'height': 1110})
    await page.wait_for_timeout(600)

    await page.click('#m-notes')
    await settled(page)

    # on a wide screen the sheet stays in the middle, and the next chord can be touched while the keys are up
    for width, height in [(1440, 900), (1180, 820)]:
        print(f'Mac og liggende {width}×{height}')
        await page.set_viewport_size({'width': width, 'height': height})
        await page.wait_for_timeout(600)
        for mode, button in [('notes', '#m-notes'), ('chords', '#m-chords')]:
            await page.click(button)
            await settled(page)
            if not await page.evaluate('view.editing'):
                await page.evaluate("$('edit').click()")
            await page.wait_for_timeout(1500)
            off = "(()=>{const s=$('stage').getBoundingClientRect(),p=[...$('spread').children].filter(x=>x.offsetWidth),a=p[0].getBoundingClientRect(),z=p.at(-1).getBoundingClientRect();return Math.round((a.left+z.right)/2-(s.left+s.right)/2)})()"
            spot = lambda n: page.evaluate('''n=>{const info=infoNow(),all=info.hits[0].flatMap(h=>h.chords.map(c=>({h,c}))),{h,c}=all[n],fit=fitOf(info.page),
                r=view.pages[0].getBoundingClientRect();return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}''', n)
            check(f'{mode}: tastaturet står der med en gang, på første akkorden', await page.locator('#editor').is_visible()
                  and await page.evaluate("spot.pos===infoNow().hits[0].flatMap(h=>h.chords)[0].pos") and await page.locator('.mark').count() == 1)
            seen = []
            for n in (0, 1, 0):
                await page.mouse.click(*await spot(n))
                await page.wait_for_timeout(400)
                seen.append(await page.locator('#editor').is_visible() and await page.locator('.mark').count() == 1
                            and await page.evaluate('spot.pos===infoNow().hits[0].flatMap(h=>h.chords)[%d].pos' % n))
            check(f'{mode}: tre akkorder etter hverandre, tastaturet blir stående', all(seen), seen)
            place = await page.evaluate("(()=>{const a=$('editor').getBoundingClientRect(),s=$('stage').getBoundingClientRect(),p=[...$('spread').children].filter(x=>x.offsetWidth).at(-1).getBoundingClientRect();return[Math.round(a.left-p.right),Math.round(innerWidth-a.right),Math.round(a.top-s.top),Math.round(innerHeight-a.bottom)]})()")
            check(f'{mode}: tastaturet står ved siden av arket, i full høyde', place[0] >= 0 and place[1] >= 0 and place[2] == 0 and place[3] <= 14, place)
            check(f'{mode}: og arket står midt i plassen til venstre', abs(await page.evaluate(off)) <= 2, await page.evaluate(off))
            check(f'{mode}: ingen knapperad eller hjelpelinje under arket', await page.locator('#edit-row').is_hidden() and await page.locator('.pitch').is_hidden())
            lines = await page.evaluate("(()=>{const s=$('ed-where');return Math.round(s.getBoundingClientRect().height/parseFloat(getComputedStyle(s).fontSize))})()")
            check(f'{mode}: «Takt …, slag …» står på én linje', lines <= 1, lines)
            # a tap beside the sheet puts nothing away
            await page.mouse.click(20, height / 2)
            await page.wait_for_timeout(300)
            check(f'{mode}: et trykk utenfor arket lar tastaturet stå', await page.locator('#editor').is_visible() and await page.evaluate('!!spot'))
            await page.screenshot(path=str(shots / f'c-mac-{mode}-{width}.png'))
            await page.keyboard.press('Escape')
            await page.wait_for_timeout(600)
            check(f'{mode}: Esc avslutter rettingen', await page.locator('#editor').is_hidden() and await page.evaluate('!view.editing'))
            check(f'{mode}: etterpå står arket midt på', abs(await page.evaluate(off)) <= 2, await page.evaluate(off))
    check('ingen feil i konsollen', not errors, errors[:5])
    await context.close()


async def same_place(browser, url, songs, shots):
    """akkordrettingen i liggende format er satt opp som akkordskjemaet: tastaturet på samme plass og like bredt"""
    for width, height in [(1148, 766), (1180, 820), (1024, 768)]:
        context = await browser.new_context(viewport={'width': width, 'height': height}, has_touch=True, service_workers='block')
        page = await context.new_page()
        await page.goto(url)
        await page.wait_for_timeout(800)
        await page.set_input_files('#file', str(songs / 'dur.mscz'))
        await page.wait_for_function('songs.length==1', timeout=120000)
        await to_list(page)
        await page.click('#add-file')
        await page.click('#new-chart')
        await page.wait_for_timeout(300)
        await chart_press(page, 'Opprett')
        await page.wait_for_timeout(600)
        chart = await page.evaluate("""(()=>{let e=document.querySelector('#chart-editor [aria-label="Lyd på akkordene"]');
            while(e&&getComputedStyle(e).position!=='absolute')e=e.parentElement;const r=e.getBoundingClientRect();return[r.left,r.top,r.right,r.bottom].map(Math.round)})()""")
        await page.screenshot(path=str(shots / f'c-plass-skjema-{width}.png'))
        await chart_press(page, 'Avbryt')
        await page.wait_for_timeout(500)
        await to_list(page)
        await page.locator('#list .open').first.click()
        await settled(page)
        await page.click('#m-chords')
        await settled(page)
        await tool(page, '#edit')
        await page.wait_for_timeout(1200)
        keys = await page.evaluate("(()=>{const r=$('editor').getBoundingClientRect();return[r.left,r.top,r.right,r.bottom].map(Math.round)})()")
        await page.screenshot(path=str(shots / f'c-plass-retting-{width}.png'))
        check(f'{width}×{height}: tastaturet står der det står i akkordskjemaet, like bredt',
              abs(chart[0] - keys[0]) <= 3 and abs(chart[2] - keys[2]) <= 3 and abs(chart[3] - keys[3]) <= 3 and abs(chart[1] - keys[1]) <= 8, (chart, keys))
        await context.close()


async def typed_chord(browser, url, songs, shots):
    """«Skriv akkord» under «Flere …» i akkordskjemaet"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(1000)
    await to_list(page)
    await page.click('#add-file'); await page.click('#new-chart'); await page.wait_for_timeout(500)
    editor = page.locator('#chart-editor')
    await editor.locator('input').first.fill('Skrevet')
    for c in ('Opprett', 'F', 'Flere …'):
        await chart_press(page, c)
    field = editor.locator('input[aria-label="Skriv akkord"]')
    check('skrivefeltet står under «Flere …»', await field.is_visible())
    await page.screenshot(path=str(shots / 'c-skriv.png'))
    await field.fill('C7b9#11/G'); await chart_press(page, 'Bruk'); await page.wait_for_timeout(500)
    await page.screenshot(path=str(shots / 'c-skrevet.png'))
    text = await editor.inner_text()
    check('den skrevne akkorden står på arket', 'C7♭9♯11' in text.replace('\n', ''), text[:200])
    await chart_press(page, 'Flere …'); await field.fill('tull'); await field.press('Enter'); await page.wait_for_timeout(300)
    check('ukjent akkord sies fra om', 'Ukjent akkord' in await editor.inner_text())
    check('ingen feil i konsollen', not errors, errors[:5])
    await context.close()


async def keeps_going(browser, url, songs, shots):
    """lister, låtbytte, søk og setlister mens det spiller (v.14)"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(1000)
    await page.set_input_files('#file', [str(songs / 'dur.mscz'), str(songs / 'moll.mscz')])
    await page.wait_for_function('songs.length==2', timeout=120000)
    wait = page.wait_for_timeout

    async def open_at(n):
        await page.evaluate('n=>{openSong([...songs].sort(byTitle)[n]);}', n)
        await settled(page)

    await to_list(page)
    await open_at(1)
    await page.click('#play-open')
    await page.click('#pl-go')
    await page.wait_for_function('!!play.run', timeout=60000)
    await page.click('#to-sets'); await wait(600)
    check('listene kan åpnes mens det spiller', await page.evaluate('!!play.run&&!play.full'))
    await page.click('#to-sets'); await wait(600)
    key = await page.inner_text('#pl-key')
    await page.click('#pl-key'); await page.locator('#keys-grid button').nth(2).click(); await wait(1500)
    check('tonearten byttes fra den lille linja mens det spiller',
          await page.inner_text('#pl-key') != key and await page.evaluate('!!play.run&&!play.full'), (key, await page.inner_text('#pl-key')))
    await open_at(0)
    check('en annen låt stopper avspillingen', await page.evaluate('!play.run&&!play.open'))
    await page.click('#play-open'); await page.click('#pl-tabs [data-tab=click]'); await page.click('#pl-go'); await wait(800)
    await open_at(1)
    await wait(800)
    check('metronomen går videre til neste låt', await page.evaluate("!!play.run&&play.tab==='click'"))
    await page.click('#pl-quit')

    await page.click('#back'); await wait(600)
    await page.fill('#find', 'vise')
    await page.mouse.click(700, 700); await wait(500)
    check('et trykk utenfor lukker bare søket', await page.evaluate("browsing()&&!$('find').value"))
    await page.fill('#find', 'vise'); await page.click('#find + .unfind')
    check('✕ tømmer søket', await page.evaluate("!$('find').value"))
    await page.evaluate("$('find').blur()")
    await page.click('#to-sets'); await wait(500)
    await page.click('#set-new'); await wait(300)
    check('en ny setliste går rett til navnet', await page.evaluate("document.activeElement===$('set-name')"))
    await page.click('#set-more'); await page.click('#pick-done'); await wait(300)
    check('og navnefeltet er borte etterpå', await page.is_hidden('#set-name') and await page.is_visible('#set-title'))
    await page.click('#to-sets'); await wait(400)
    check('setlisteknappen går fra en setliste til alle', await page.evaluate("browsing()&&libView==='sets'"))
    await page.click('#to-sets'); await wait(400)
    check('og neste trykk går tilbake til låta', await page.evaluate('!browsing()'))

    await page.click('#more-open'); await page.click('#settings-open')
    async with page.expect_download() as got:
        await page.click('#backup')
    await got.value
    await wait(300)
    check('innstillingene blir stående etter sikkerhetskopi', await page.is_visible('#settings'))

    written = "[$('key-shown').textContent,view.key,written()]"
    await page.evaluate("$('more').hidden=true;instrument='Ess';render()")
    await settled(page)
    up = await page.evaluate("""(()=>{const x=v=>`<museScore version="4.00"><Score><Staff id="1"><Measure><voice><KeySig><accidental>0</accidental></KeySig><Chord><durationType>quarter</durationType><Note><pitch>60</pitch><tpc>14</tpc></Note></Chord></voice></Measure></Staff></Score></museScore>`;
        const pitch=()=>Number(/<pitch>(\d+)<\/pitch>/.exec(transposeMscx(x(),3))[1]);const e=pitch();instrument='C';const c=pitch();return[e,c]})()""")
    check('for et E♭-instrument står tonene en sekst over, ellers den korteste veien', up == [69, 57], up)
    # the same title from a PDF is the same song
    await page.evaluate("window.asked=null;many=false,toCome=0,rest=null,placed({id:'x',title:songs[0].title.toUpperCase()+'!',composer:'',kind:'score'},{name:'lik.pdf'},t=>idFor(t+' notepdf')).then(v=>window.asked=v);0")
    await wait(400)
    said = await page.inner_text('.ask') if await page.locator('.ask').count() else ''
    check('samme tittel fra en PDF spør før den legges inn', 'finnes fra før' in said and 'Behold begge' in said and 'noter' in said, said)
    await page.locator('.ask button', has_text='Avbryt').click()
    await wait(200)
    check('og «Avbryt» legger ikke inn noe', await page.evaluate('window.asked===false&&songs.length==2'))
    check('ingen feil i konsollen', not errors, errors[:5])
    await context.close()


async def whole_screen(browser, url, songs, shots):
    """med knappene borte har arket hele skjermen, uten grå kanter"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(1000)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1', timeout=120000)
    await page.click('#back')
    await page.locator('#list .open').first.click()
    await settled(page)
    seen = """[$('song').classList.contains('focus'),getComputedStyle(document.body).backgroundColor,
        ...[...document.querySelectorAll('#spread .slot')].slice(0,1).map(s=>{const r=s.getBoundingClientRect();return[Math.round(r.left),Math.round(r.width)]})]"""
    before = await page.evaluate(seen)
    for size in [(834, 1110), (1112, 760)]:
        await page.set_viewport_size({'width': size[0], 'height': size[1]})
        await page.wait_for_timeout(500)
        await page.mouse.click(size[0] / 2, size[1] / 2)
        await page.wait_for_function("$('song').classList.contains('focus')&&$('spread').querySelector('.slot')?.getBoundingClientRect().top<40", timeout=15000)
        await page.wait_for_timeout(500)
        focus, ground, (left, width) = await page.evaluate(seen)
        check('i full skjerm er alt rundt arket hvitt', focus and ground == 'rgb(255, 255, 255)', ground)
        if size[0] < size[1]:
            check('på høykant går arket helt ut i begge sidene', left == 0 and width == size[0] and width > before[2][1], (left, width))
        else:
            check('på langs står hele arket midt på', abs(2 * left + width - size[0]) <= 2 and width < size[0], (left, width))
        # the signs are still on the screen: nothing of them is cut off
        inside = await page.evaluate("""(()=>{const p=view.pages[0],r=p.getBoundingClientRect(),k=r.width/794,i=p.ink;
            return[r.left+i.l*k,r.left+i.r*k,r.top+i.t*k,r.top+i.b*k]})()""")
        check('ingen tegn havner utenfor skjermen', inside[0] >= 0 and inside[1] <= size[0] + 1 and inside[2] >= 0 and inside[3] <= size[1] + 1, inside)
        await page.screenshot(path=str(shots / f'f-{size[0]}.png'))
        await page.mouse.click(size[0] / 2, size[1] / 2)
        await page.wait_for_timeout(500)
        focus, ground, _ = await page.evaluate(seen)
        check('et trykk til gir knappene og pulten tilbake', not focus and ground == 'rgb(228, 230, 234)', ground)
    check('ingen feil i konsollen', not errors, errors)
    await context.close()


async def new_in_15(browser, url, songs, shots):
    """v.15: oktaven høres, draing i «Rediger akkorder», shift+mellomrom, tap tempo med penn og mørk modus"""
    sys.path.insert(0, str(ROOT / 'kilde' / 'demo'))
    import lag_demo
    demo = lag_demo.main(tempfile.mkdtemp())
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(1000)
    wait = page.wait_for_timeout

    async def drawn():
        await wait(400)
        await page.wait_for_function('!drawing', timeout=60000)
        await wait(600)

    # «When the Saints» goes from C to G; in F♯ it is put where it lies best on the staff
    await page.set_input_files('#file', str(demo / 'saints.mscz'))
    await page.wait_for_function('songs.length==1&&view.song', timeout=120000)
    await settled(page)
    await page.click('#play-open')
    await page.click('#pl-go')
    await page.wait_for_function('!!play.run', timeout=60000)
    span = "()=>{const p=arranged(play.tune,view.song).events.filter(e=>e.part==='melody').map(e=>e.p);return[Math.min(...p),Math.max(...p)]}"
    check('melodien spilles der notene står', await page.evaluate(span) == [60, 67], await page.evaluate(span))
    await page.click('#to-sets')
    await wait(600)
    await page.click('#to-sets')
    await wait(600)
    await page.click('#pl-key')
    await page.locator('#keys-grid button', has_text='F♯').click()
    await drawn()
    check('F♯ legges midt på linjene', await page.evaluate(span) == [66, 73], await page.evaluate(span))
    await page.evaluate("$('oct-up').click()")
    await drawn()
    check('oktav opp høres', await page.evaluate(span) == [78, 85], await page.evaluate(span))
    await page.evaluate("$('oct-down').click();$('oct-down').click()")
    await drawn()
    check('og oktav ned', await page.evaluate(span) == [54, 61], await page.evaluate(span))
    await page.click('#pl-quit')

    # a chord is dragged to another place when correcting, as in the chart editor
    await page.evaluate('noSong()')
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==2&&view.song', timeout=120000)
    await settled(page)
    await tool(page, '#edit')
    await wait(1500)
    names = "infoNow().hits.flat().flatMap(h=>h.chords.filter(c=>!c.carried).map(c=>chordName(c.p,false,false)))"
    spot_of = """n=>{const info=infoNow(),{h,c}=info.hits.flat().flatMap(h=>h.chords.filter(c=>!c.carried).map(c=>({h,c})))[n],fit=fitOf(info.page),
        r=view.pages[0].getBoundingClientRect();return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}"""
    before = await page.evaluate(names)
    other = next(i for i, name in enumerate(before) if name != before[0])
    start, end = await page.evaluate(spot_of, 0), await page.evaluate(spot_of, other)
    await page.mouse.move(*start)
    await page.mouse.down()
    await page.mouse.move(*end, steps=12)
    shown = await page.evaluate("[$('carried')?.textContent,document.querySelectorAll('.dots rect.aim').length]")
    check('mens man drar, følger navnet med og stedet er merket', shown == [before[0], 1], shown)
    await page.mouse.up()
    await drawn()
    after = await page.evaluate(names)
    check('akkorden er flyttet oppå den andre og erstatter den',
          after[other - 1] == before[0] and after.count(before[0]) == before.count(before[0]) and len(after) == len(before) - 1,
          (before[:6], after[:6]))
    check('navnet som fulgte med, er borte', await page.evaluate("!$('carried')&&!document.querySelector('.dots rect.aim')"))
    await page.click('#ed-undo')
    await drawn()
    check('ett «Angre» tar begge tilbake', await page.evaluate(names) == before and await page.evaluate('fixCount()') == 0,
          (await page.evaluate(names))[:6])
    await page.mouse.click(*await page.evaluate(spot_of, other))
    await wait(600)
    check('et vanlig trykk velger fortsatt akkorden', await page.inner_text('#ed-chord') == before[other], await page.inner_text('#ed-chord'))

    # with a finger, from anywhere in the chord's place in the bar (here under the staff), not only from its name
    cdp = await context.new_cdp_session(page)
    low = await page.evaluate("""()=>{const info=infoNow(),{h,c}=info.hits.flat().flatMap(h=>h.chords.filter(c=>!c.carried).map(c=>({h,c})))[0],fit=fitOf(info.page),
        r=view.pages[0].getBoundingClientRect(),x=c.x+c.w/2,y=h.base+h.sp*1.5;
        return[r.left+(fit.left+x*fit.k)/794*r.width,r.top+y*fit.k/1123*r.height,!!chordUnder({here:info.hits[0],x,y})]}""")
    end = await page.evaluate(spot_of, other)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': low[0], 'y': low[1]}]})
    await wait(450)
    for i in range(1, 11):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [
            {'x': low[0] + (end[0] - low[0]) * i / 10, 'y': low[1] + (end[1] - low[1]) * i / 10}]})
        await wait(16)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await drawn()
    fingered = await page.evaluate(names)
    check('med finger, fra et sted i takta under navnet', not low[2] and fingered == after, (low[2], fingered[:6]))
    await page.click('#ed-undo')
    await drawn()

    # and in the «Velg slag» row, as in the chart editor; beat 1 too
    await page.mouse.click(*await page.evaluate(spot_of, other))
    await wait(900)
    held = "(()=>{const h=infoNow().hits.flat().find(h=>h.at===spot.at);return h.chords.filter(c=>!c.carried).map(c=>[c.pos,chordName(c.p,false,false)])})()"
    one = await page.evaluate(held)
    source = await page.locator('#ed-beats button[data-drag="0"]').bounding_box()
    free = page.locator('#ed-beats button.whole:not([data-drag])').last
    to = int(await free.get_attribute('data-pos'))
    target = await free.bounding_box()
    await page.mouse.move(source['x'] + source['width'] / 2, source['y'] + source['height'] / 2)
    await page.mouse.down()
    await page.mouse.move(target['x'] + target['width'] / 2, target['y'] + target['height'] / 2, steps=10)
    check('i raden merkes stedet man er over', await page.locator('#ed-beats button.aim').count() == 1)
    await page.mouse.up()
    await drawn()
    moved = await page.evaluate(held)
    check('i «Velg slag» dras akkorden på ener til et annet slag', one[0][0] == 0 and [to, one[0][1]] in moved and not any(p == 0 for p, _ in moved),
          (one, to, moved))
    await page.click('#ed-undo')
    await drawn()
    check('og «Angre» tar den tilbake', await page.evaluate(held) == one, await page.evaluate(held))

    box = await page.locator('#ed-sound').bounding_box()
    dim = "getComputedStyle($('ed-sound')).opacity"
    await page.mouse.move(box['x'] + 5, box['y'] + 5)
    await page.mouse.down()
    down = await page.evaluate(dim)
    await page.mouse.up()
    check('et trykk synes mens man holder, og ikke etterpå', down == '0.55' and await page.evaluate(dim) == '1', (down, await page.evaluate(dim)))
    await page.click('#ed-sound')

    await page.mouse.click(*await page.evaluate(spot_of, other))
    await wait(900)
    first = await page.inner_text('#ed-where')
    await page.keyboard.press('Space')
    await wait(300)
    further = await page.inner_text('#ed-where')
    await page.keyboard.press('Shift+Space')
    await wait(300)
    check('shift+mellomrom går en akkord tilbake i «Rediger akkorder»', further != first and await page.inner_text('#ed-where') == first,
          (first, further, await page.inner_text('#ed-where')))
    await page.click('#done-edit')

    # tap tempo counts when the pencil touches, not when the click comes
    await page.click('#play-open')
    await page.click('#pl-tabs [data-tab=click]')
    await page.evaluate("""async()=>{for(let i=0;i<5;i++){
        $('pl-tap').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'pen'}));
        await new Promise(r=>setTimeout(r,400));}}""")
    bpm = await page.evaluate('chosenTempo()')
    check('raske trykk med penn gir tempoet', 140 <= bpm <= 156, bpm)
    await wait(2600)
    for _ in range(4):
        await page.click('#pl-tap')
        await wait(700)
    bpm = await page.evaluate('chosenTempo()')
    check('et museklikk telles bare én gang', 60 <= bpm <= 90, bpm)
    await page.keyboard.press('Escape')

    # Shift+space in a chart
    await page.evaluate("noSong();$('new-chart').click()")
    await wait(1200)
    await page.locator('#chart-editor button', has_text='Opprett').first.click()
    await wait(1200)
    await page.keyboard.type('c  ')
    await wait(500)
    third = await page.inner_text('#chart-editor')
    await page.keyboard.press('Shift+Space')
    await wait(500)
    second = await page.inner_text('#chart-editor')
    check('og i akkordskjemaet, forbi et tomt slag til akkorden før', 'på slag 3' in third and 'Ny akkord' not in second, second[:80])
    await page.locator('#chart-editor button', has_text='Ferdig').first.click()
    await wait(1500)

    # dark mode: as the iPad says, or chosen under «Innstillinger». The sheet is dimmed, never turned dark
    look = """()=>[document.documentElement.dataset.tema,getComputedStyle(document.body).backgroundColor,
        getComputedStyle(document.querySelector('.slot')).filter,document.querySelector('meta[name=theme-color]').content]"""
    light = await page.evaluate(look)
    check('lyst når iPaden er lys', light[0] == 'lys' and light[2] == 'none', light)
    await page.emulate_media(color_scheme='dark')
    await wait(400)
    dark = await page.evaluate(look)
    check('mørkt når iPaden er mørk, med dempet ark', dark[0] == 'mork' and dark[1] == 'rgb(13, 15, 18)' and dark[2] == 'brightness(0.907)'
          and dark[3] != light[3], (light, dark))
    await page.screenshot(path=str(shots / 'm-mork.png'))
    await settings(page)
    await page.click('#theme [data-theme-choice=lys]')
    check('«Lyst» gjelder selv om iPaden er mørk', (await page.evaluate(look))[0] == 'lys')
    await page.click('#theme [data-theme-choice=mork]')
    await page.emulate_media(color_scheme='light')
    await page.reload()
    await page.wait_for_function('songs.length==3', timeout=120000)
    await wait(1500)
    check('«Mørkt» huskes', await page.evaluate("document.documentElement.dataset.tema") == 'mork')
    # a key changed from the open setlist, for the song on the screen: the panel stays, and does not slide in again
    await page.evaluate("""async()=>{await saveSet({id:'t152',kind:'setlist',name:'Prøve',items:[{song:songs[0].id,key:null,orig:songs[0].orig??null}]});
        openItem('t152',0)}""")
    await drawn()
    await page.click('#to-sets')
    await wait(800)
    was = await page.evaluate('view.key')
    await page.evaluate("""window.shuts=0;new MutationObserver(()=>window.shuts++).observe($('lib'),{attributes:true,attributeFilter:['hidden']})""")
    await page.locator('#set-items li .keypill').first.click()
    await page.locator('#keys-grid button[aria-pressed=false]').first.click()
    await wait(50)
    slid = await page.evaluate("$('lib').getAnimations().length")
    await drawn()
    stayed = await page.evaluate("[window.shuts,browsing(),libView,view.key,$('lib').getAnimations().length]")
    check('ny toneart fra den åpne setlista: panelet blir stående', slid == 0 and stayed[:3] == [0, True, 't152'] and stayed[3] != was
          and await page.locator('#set-items li .keypill.changed').count() == 1, (slid, stayed, was))
    await page.click('#to-sets')
    await page.click('#to-sets')
    await wait(600)
    # one window at a time: «⋯» and the headphones put an open list away, and it slides out
    open_boxes = "[browsing(),!$('more').hidden,!$('more').hidden&&!$('settings').hidden,!$('player').hidden]"
    async def lists_open():
        await page.evaluate('closeMenu();closePlayer();closeLib()')
        await wait(300)
        await page.click('#to-sets')
        await wait(400)
    await lists_open()
    await page.click('#more-open')
    going = await page.evaluate("[$('lib').getAnimations().length>0,getComputedStyle($('lib')).pointerEvents,getComputedStyle($('lib')).display,$('more').getAnimations().length>0]")
    check('«⋯» med lista åpen: lista glir ut og menyen toner inn', await page.evaluate(open_boxes) == [False, True, False, False]
          and going == [True, 'none', 'flex', True], (await page.evaluate(open_boxes), going))
    await wait(400)
    check('lista er helt borte etterpå', await page.evaluate("[getComputedStyle($('lib')).display,getComputedStyle($('scrim')).display]") == ['none', 'none'])
    await page.click('#settings-open')
    check('og «Innstillinger» kan trykkes', await page.evaluate(open_boxes) == [False, True, True, False], await page.evaluate(open_boxes))
    await lists_open()
    await page.click('#play-open')
    await wait(400)
    check('hodetelefonene lukker også lista', await page.evaluate(open_boxes) == [False, False, False, True], await page.evaluate(open_boxes))
    await page.click('#to-sets')
    await wait(400)
    check('lista lukker avspillingsboksen', await page.evaluate(open_boxes) == [True, False, False, False], await page.evaluate(open_boxes))
    await page.emulate_media(reduced_motion='reduce')
    await page.click('#more-open')
    check('ingen bevegelse når den er skrudd av', await page.evaluate("$('lib').getAnimations().length+$('more').getAnimations().length") == 0
          and await page.evaluate("getComputedStyle($('lib')).display") == 'none')
    await page.emulate_media(reduced_motion='no-preference')
    await page.evaluate('closeMenu()')
    check('ingen blink der man trykker', await page.evaluate("getComputedStyle(document.body).webkitTapHighlightColor") == 'rgba(0, 0, 0, 0)')
    check('ingen feil i konsollen', not errors, errors)
    await context.close()


async def example_songs(browser, url, songs, shots):
    """testadressen har eksempellåter fra første gang (test/ må være bygget)"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(url + 'test/')
    await page.wait_for_function("localStorage.getItem('noteapp-demo')==='1'", timeout=180000)
    got = await page.evaluate("[songs.length,songs.filter(s=>s.chart).length,setlists.map(s=>[s.name,s.items.length]).sort()]")
    check('eksempellåter, akkordskjema og setlister er lagt inn',
          got == [9, 1, [['Egne akkordskjemaer', 1], ['Jul', 2], ['Spilling fredag', 5]]], got)
    await page.evaluate("openSong(songs.find(s=>s.title==='Stille natt'));0")
    await settled(page)
    await page.screenshot(path=str(shots / 'e-1.png'))
    await page.evaluate("remove(songs.find(s=>s.title==='Fader Jakob'),null)")
    await page.wait_for_function('songs.length==8')
    await page.reload()
    await page.wait_for_timeout(4000)
    check('det man sletter, kommer ikke tilbake', await page.evaluate('songs.length') == 8)
    check('ingen feil i konsollen', not errors, errors)
    await context.close()


async def new_in_13(browser, url, songs, shots):
    """v.13: ny låt åpnes, dato for kopien, rettetastaturet, ringene, skrivefeltet, feel på metronomen og ny lydmotor"""
    context = await browser.new_context(viewport={'width': 820, 'height': 1180}, has_touch=True, service_workers='block', accept_downloads=True)
    await context.add_init_script("""window.__made=0;const Real=window.AudioContext||window.webkitAudioContext;
        window.AudioContext=window.webkitAudioContext=class extends Real{constructor(...a){super(...a);window.__made++;}};""")
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(1000)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1&&view.song', timeout=120000)
    await settled(page)
    check('én ny låt åpnes når den legges til', await page.evaluate("view.song.rec.id===songs[0].id&&!browsing()"))
    await page.evaluate('noSong()')
    await page.set_input_files('#file', [str(songs / 'moll.mscz'), str(songs / 'tett.mscz')])
    await page.wait_for_function('songs.length==3', timeout=120000)
    await page.wait_for_timeout(1500)
    check('flere på en gang: ingen av dem åpnes', await page.evaluate('!view.song'))

    await settings(page)
    check('uten kopi står det ingen dato', await page.locator('#backup-when').is_hidden())
    async with page.expect_download():
        await page.click('#backup')
    today = await page.evaluate("(d=>d.getDate()+'.'+(d.getMonth()+1)+'.')(new Date())")
    check('etter en kopi står datoen under knappen', await page.inner_text('#backup-when') == f'Sist lastet ned {today}',
          await page.inner_text('#backup-when'))
    await page.reload()
    await page.wait_for_function('songs.length==3', timeout=120000)
    await settings(page)
    check('og den huskes', await page.inner_text('#backup-when') == f'Sist lastet ned {today}')
    await page.keyboard.press('Escape')
    await page.evaluate("closeLib()")
    if await page.locator('#more').is_visible():
        await page.click('#more-open')

    await page.evaluate("openSong(songs.find(s=>s.title===$('list').querySelector('.open b')?.textContent)||songs[0])")
    await settled(page)
    await tool(page, '#edit')
    await page.wait_for_timeout(1500)
    where = """()=>{const info=infoNow(),h=info.hits.flat().find(x=>x.chords.length),c=h.chords[0],fit=fitOf(info.page),
        r=view.pages[0].getBoundingClientRect();return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}"""
    await page.mouse.click(*await page.evaluate(where))
    await page.wait_for_timeout(700)
    under = await texts(page, '#ed-mods button')
    check('raden under tonene: Dur | m, 7, maj7, sus4, 6, add9, / bass og Flere …',
          [t.replace('△7', 'maj7') for t in under] == ['Dur', 'm', '7', 'maj7', 'sus4', '6', 'add9', '/ bass', 'Flere …'], under)

    async def mod(name):
        await page.locator('#ed-mods button').filter(has_text=name).first.click()
        await page.wait_for_function('!drawing', timeout=60000)
        await page.wait_for_timeout(300)

    await page.locator('#ed-keys button').first.click()
    await page.wait_for_function('!drawing', timeout=60000)
    root = await page.inner_text('#ed-chord')
    async def half(label):
        await page.locator('#ed-mods button').get_by_text(label, exact=True).click()
        await page.wait_for_function('!drawing', timeout=60000)
        await page.wait_for_timeout(300)

    first_is_minor = root.endswith('m')
    await half('Dur' if first_is_minor else 'm')
    on = await page.inner_text('#ed-chord')
    await half('m' if first_is_minor else 'Dur')
    other = root[:-1] if first_is_minor else root + 'm'
    check('«Dur | m» velger mellom dur og moll', on == other and await page.inner_text('#ed-chord') == root, (root, on))
    await mod('6')
    six = await page.inner_text('#ed-chord')
    await mod('add9')
    check('6 og add9', six == root + '6' and await page.inner_text('#ed-chord') == root + 'add9', (six, await page.inner_text('#ed-chord')))

    await page.click('#ed-keys button.other')
    await page.wait_for_timeout(300)
    black = await texts(page, '#ed-keys button.black')
    check('«Annen tone» viser fem svarte og sju hvite', len(black) == 5 and await page.locator('#ed-keys button').count() == 12, black)
    flats = black
    await page.locator('#ed-acc button').nth(1).click()
    sharps = await texts(page, '#ed-keys button.black')
    check('♭ eller ♯ kan velges', flats != sharps and all('♯' in t for t in sharps), (flats, sharps))
    await page.screenshot(path=str(shots / 'n-toner.png'))
    await page.locator('#ed-keys button', has_text='H').first.click()
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(300)
    check('en annen tone beholder endelsen', await page.inner_text('#ed-chord') == 'H' + ('m' if root.endswith('m') else '') + 'add9', await page.inner_text('#ed-chord'))
    if await page.locator('#ed-back').is_visible():
        await page.click('#ed-back')

    # a long name has room in its key
    spill = """[...document.querySelectorAll('#ed-keys button,#ed-mods button')].filter(b=>b.offsetParent&&b.scrollWidth>b.clientWidth+1).map(b=>b.textContent)"""
    await page.locator('#ed-mods button', has_text='Flere').click()
    await page.fill('#ed-text', 'Am7b5')
    await page.click('#ed-use')
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(700)
    check('lange akkordnavn får plass på tastene', not await page.evaluate(spill), await page.evaluate(spill))

    # a field on the staff for every whole beat
    seen = await page.evaluate("[view.pages[0].querySelectorAll('.dots rect').length,view.pages[0].querySelectorAll('.dots circle').length]")
    check('det står felt for slagene på notelinja, ingen ringer', seen[0] > 4 and seen[1] == 0, seen)

    # the keys of a computer write chords too
    await page.evaluate("(()=>{const h=infoNow().hits.flat().find(x=>x.chords.length);openSpot(h,h.chords[0].pos);})()")
    await page.wait_for_timeout(500)
    await page.keyboard.type('g7 ')
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(600)
    check('«g7» skrevet på tastaturet setter akkorden', 'G7' in await page.evaluate("Object.values(view.song.edits.full).map(e=>e.to.r===undefined?'':$('ed-beats').textContent)[0]||$('ed-beats').textContent"),
          await page.inner_text('#ed-beats'))

    # the keyboard of the iPad: the screen is made lower, as the keyboard does
    await page.locator('#ed-mods button', has_text='Flere').click()
    await page.evaluate("""()=>{const v=visualViewport;Object.defineProperty(v,'height',{configurable:true,get:()=>innerHeight-420});
        $('ed-text').focus();v.dispatchEvent(new Event('resize'))}""")
    await page.wait_for_timeout(300)
    box = await page.locator('#ed-text').bounding_box()
    check('mens man skriver, står feltet rett over tastaturet', 1180 - 420 - 90 < box['y'] and box['y'] + box['height'] <= 1180 - 420, box)
    await page.screenshot(path=str(shots / 'n-skriver.png'))
    await page.fill('#ed-text', 'H7#11')
    await page.click('#ed-use')
    await page.wait_for_function('!drawing', timeout=60000)
    await page.wait_for_timeout(600)
    check('«Bruk» setter akkorden, og linja går bort', await page.inner_text('#ed-chord') == 'H7♯11'
          and not await page.evaluate("document.documentElement.classList.contains('typing-chord')"), await page.inner_text('#ed-chord'))
    await page.evaluate("delete visualViewport.height")
    await page.click('#done-edit')
    await page.wait_for_timeout(500)

    # sound: a new engine at every start; the metronome's feel is the song's
    await page.click('#play-open')
    await page.click('#pl-tabs [data-tab="play"]')
    before = await page.evaluate('__made')
    await page.click('#pl-go')
    await page.wait_for_timeout(1500)
    await page.click('#pl-go')
    await page.wait_for_timeout(600)
    await page.click('#pl-go')
    await page.wait_for_timeout(1500)
    check('hver «Start» tar en ny lydmotor', await page.evaluate('__made') >= before + 2, (before, await page.evaluate('__made')))
    await page.click('#pl-go')
    await page.wait_for_timeout(500)
    if await page.locator('#pl-tabs').is_hidden():
        await page.click('#play-open')
    await page.click('#pl-tabs [data-tab="click"]')
    await page.click('#pl-sub [data-sub="4"]')
    check('på firedeler er det ingen feel å velge', await page.locator('#pl-click-feel').is_hidden())
    await page.click('#pl-sub [data-sub="8"]')
    await page.click('[data-click-feel="swing"]')
    await page.wait_for_timeout(300)
    check('på 8-deler kan klikket svinge', await page.get_attribute('[data-click-feel="swing"]', 'aria-pressed') == 'true'
          and await page.evaluate('feelNow().style') == 'swing')
    await page.screenshot(path=str(shots / 'n-metronom.png'))
    check('ingen feil i konsollen', not errors, errors[:5])
    await context.close()


async def new_in_17(browser, url, songs, shots):
    """v.17: trykk måles av arket på brede skjermer, «2 per takt», husket ♭/♯ i rettingen og valg av jazztegn"""
    errors = []
    context = await browser.new_context(viewport={'width': 1440, 'height': 900}, service_workers='block')
    page = await context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_timeout(1500)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1', timeout=120000)
    await settled(page)
    sheet = await page.evaluate("(()=>{const r=$('spread').firstElementChild.getBoundingClientRect();return[r.left,r.width,r.top,r.height]})()")
    left, width, y = sheet[0], sheet[1], sheet[2] + sheet[3] / 2

    # a tap that does not hide the buttons is one that turns the page
    async def hides(x):
        await page.mouse.click(x, y)
        await page.wait_for_timeout(500)
        hidden = await page.evaluate("$('song').classList.contains('focus')")
        if hidden:
            await page.mouse.click(left + width / 2, y)
            await page.wait_for_timeout(500)
        return hidden

    check('arket er smalere enn halve vinduet her', width < 720, width)
    got = [await hides(left + width * at) for at in (.1, .9)] + [await hides(left + width + 40), await hides(left - 40)]
    check('kantene av arket og plassen utenfor blar, også nær midten av vinduet', not any(got), got)
    got = [await hides(left + width * at) for at in (.35, .65)]
    check('midt i arket skjuler knappene', all(got), got)

    # the signs of the jazz look
    said = await page.evaluate("['maj7','^7','m7b5','0','dim7','o','m(maj7)','m7','sus4'].map(signed)")
    check('fra start: trekant, m7♭5 og ring', said == ['^7', '^7', 'm7b5', 'm7b5', 'o7', 'o', 'm^7', 'm7', 'sus4'], said)
    await page.click('#more-open')
    await page.click('#settings-open')
    await page.wait_for_timeout(500)
    await page.screenshot(path=str(shots / 'v17-innstillinger.png'))
    for kind, value in (('maj', 'maj'), ('half', 'ring'), ('dim', 'dim')):
        await page.click(f'[data-sign="{kind}"] button[data-v="{value}"]')
        await page.wait_for_timeout(300)
    said = await page.evaluate("['^','^7','^9','m7b5','o','o7','m^7','omit5'].map(signed)")
    check('og det man velger', said == ['maj7', 'maj7', 'maj9', '0', 'dim', 'dim7', 'm(maj7)', 'omit5'], said)
    await page.reload()
    await page.wait_for_timeout(1500)
    kept = await page.evaluate('jazzMarks')
    check('valget huskes på enheten', kept == {'maj': 'maj', 'half': 'ring', 'dim': 'dim'}, kept)

    # the field and the arrow of «2 per takt»
    await to_list(page)
    await page.click('#add-file')
    await page.click('#new-chart')
    await page.wait_for_timeout(500)
    await page.locator('#chart-editor button', has_text='Opprett').click()
    await page.wait_for_timeout(600)
    await page.locator('#chart-editor button', has_text='2 per takt').click()
    await page.wait_for_timeout(300)
    marks = "[...document.querySelectorAll('#chart-editor [data-mark=next]')].map(m=>m.parentElement.getAttribute('aria-label'))"
    bars = "document.querySelectorAll('#chart-editor [data-sheet] button[data-drag]').length"
    arrow = page.locator('#chart-editor button[aria-label="Til neste takt"]')
    await chart_press(page, 'C')
    await page.wait_for_timeout(400)
    dashed = await page.evaluate("[...document.querySelectorAll('#chart-editor button[data-beat]')].filter(b=>getComputedStyle(b).borderTopStyle==='dashed').map(b=>b.getAttribute('aria-label'))")
    got = [await page.evaluate(marks), await page.evaluate(bars), dashed,
           await page.locator('#chart-editor button[aria-label="Ny takt etter valgt"]').count()]
    check('mens slag 3 venter: ett striplet felt i takta og ett i raden, ingen tom takt etter og ingen «+»', got == [['Takt 1'], 1, ['Slag 3'], 0], got)
    signs = await page.evaluate("[...document.querySelectorAll('#chart-editor [data-mark=next]')].map(m=>m.textContent+m.childElementCount)")
    check('feltet på arket har ikke noe tegn', signs == ['0'], signs)
    # pressing the button on a bar with one chord splits that bar
    two = page.locator('#chart-editor button', has_text='2 per takt')
    await two.click()
    await two.click()
    await page.wait_for_timeout(300)
    got = [await page.evaluate(marks), await page.evaluate(bars)]
    check('«2 per takt» av og på igjen: den samme takta deles', got == [['Takt 1'], 1], got)
    last = await page.locator('#chart-editor button[data-beat]').last.bounding_box()
    beside = await arrow.bounding_box()
    check('pila står til høyre for siste «og»', beside['x'] > last['x'] + last['width'] and abs(beside['y'] + beside['height'] - last['y'] - last['height']) < 2
          and beside['x'] + beside['width'] <= 1440, [last, beside])
    await page.screenshot(path=str(shots / 'v17-venter.png'))
    await arrow.click()
    await page.wait_for_timeout(400)
    got = [await page.evaluate(marks), await page.evaluate("Skjema.state().parts[0].bars.map(b=>b.c.filter(Boolean).length)"), await page.evaluate('Skjema.state().cur.b')]
    check('pila går til slag 1 i neste takt', got == [['Takt 2'], [1, 0], 1], got)
    check('ingen feil i konsollen', not errors, errors)
    await context.close()


async def one_at_a_time(browser, url, songs, shots):
    """slagfeltene er like i de to (bare den valgte ruta er blå, 16-deler er lavere), og bare én redigering er åpen"""
    errors = []
    context = await browser.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True, service_workers='block')
    page = await context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_timeout(1500)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1', timeout=120000)
    await settled(page)
    await page.click('#m-chords')
    await settled(page)
    await page.evaluate("$('edit').click()")
    await page.wait_for_timeout(1500)
    weight = await page.evaluate("getComputedStyle(document.querySelector('#ed-beats button[aria-pressed=true] small')).fontWeight") \
        if await page.locator('#editor').is_visible() else 'ingen rute'
    check('tallet i den valgte ruta er ikke fet under retting', weight == '400', weight)
    await to_list(page)
    await page.click('#add-file')
    await page.click('#new-chart')
    await page.wait_for_timeout(600)
    check('et nytt akkordskjema avslutter rettingen', await page.evaluate('!view.editing'))
    await page.locator('#chart-editor button', has_text='Avbryt').first.click()
    await page.wait_for_timeout(900)
    check('og «Avbryt» går tilbake til låta uten retting', await page.evaluate(
        "!view.editing&&!Skjema.isOpen()&&$('editor').hidden&&!!view.song"))
    await to_list(page)
    await page.click('#add-file')
    await page.click('#new-chart')
    await page.wait_for_timeout(600)
    await page.locator('#chart-editor button', has_text='Opprett').click()
    await page.wait_for_timeout(700)
    await chart_press(page, 'C')
    await page.wait_for_timeout(600)
    await page.locator('#chart-editor button[data-beat="0"]').click()
    await page.wait_for_timeout(600)
    read = """()=>[...document.querySelectorAll('#chart-editor button[data-beat]')].map(b=>[Number(b.dataset.beat),
        b.style.background,Math.round(b.offsetHeight),Math.round(b.offsetTop+b.offsetHeight)])"""
    cells = await page.evaluate(read)
    check('bare den valgte ruta er blå, ikke hele lengden', [c[0] for c in cells if 'tint' in c[1]] == [0], cells)
    await page.locator('#chart-editor button', has_text='16-deler').click()
    await page.wait_for_timeout(700)
    cells = await page.evaluate(read)
    whole = {c[2] for c in cells if c[0] % 1 == 0}
    short = {c[2] for c in cells if c[0] % 1}
    check('16-deler er lavere enn de andre', short and max(short) < min(whole), (whole, short))
    check('og står på samme linje nederst', len({c[3] for c in cells}) == 2, sorted({c[3] for c in cells}))
    await page.screenshot(path=str(shots / 'slagfelt-16.png'))
    # the cursor on an empty bar at «Ferdig»: the chart must open again, not as a blank page
    await page.locator('#chart-editor button[data-beat="0"]').click()
    await page.wait_for_timeout(500)
    await page.keyboard.press('Tab')
    await page.wait_for_timeout(500)
    await page.locator('#chart-editor button', has_text='Ferdig').first.click()
    await page.wait_for_function('!Skjema.isOpen()', timeout=60000)
    await settled(page)
    await page.evaluate("$('edit').click()")
    await page.wait_for_timeout(1500)
    check('et skjema som ble lagret med markøren på en tom takt, åpnes igjen',
          await page.locator('#chart-editor button[data-beat]').count() > 0, errors)
    await context.close()
    check('ingen feil', not errors, errors)


async def same_keys(browser, url, songs, shots):
    """tastaturet i akkordskjemaet og i «Rediger akkorder» er det samme: samme mål og samme plass, på alle enheter"""
    errors = []
    # the keys the two have in common: where each stands, how large it is and how large its letters are
    read = """sels=>Object.fromEntries(Object.entries(sels).map(([name,sel])=>[name,[...document.querySelectorAll(sel)]
        .filter(b=>b.offsetParent&&!b.closest('[data-sheet]')).map(b=>{const r=b.getBoundingClientRect();
        return[r.x,r.y,r.width,r.height,parseFloat(getComputedStyle(b).fontSize)*(b.closest('#chart-editor')?Skjema.screen(innerWidth,innerHeight,matchMedia('(hover:hover) and (pointer:fine)').matches).scale:1)]})]))"""
    chart = {'akkordene': '#chart-editor [data-pads] button', 'slagene': '#chart-editor button[data-beat]',
             'endelsene': '#chart-editor [data-mods] button', 'N.C.': '#chart-editor button[aria-label^="N.C."]',
             'lyd': '#chart-editor button[aria-label="Lyd på akkordene"]'}
    fixing = {'akkordene': '#ed-keys button', 'slagene': '#ed-beats button', 'endelsene': '#ed-mods button',
              'N.C.': '#ed-nc', 'lyd': '#ed-sound'}
    sizes = [(834, 1110, 'iPad'), (1180, 820, 'iPad liggende'), (402, 812, 'telefon'), (874, 402, 'telefon liggende'),
             (375, 647, 'liten telefon'), (667, 375, 'liten telefon liggende')]
    for width, height, name in sizes:
        got = {}
        for which in ('skjema', 'retting'):
            context = await browser.new_context(viewport={'width': width, 'height': height}, has_touch=True, service_workers='block')
            page = await context.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            await page.goto(url)
            await page.wait_for_timeout(1500)
            if which == 'skjema':
                await to_list(page)
                await page.click('#add-file')
                await page.click('#new-chart')
                await page.wait_for_timeout(500)
                await page.locator('#chart-editor button', has_text='Opprett').click()
                await page.wait_for_timeout(600)
                await chart_press(page, 'C')
                await page.wait_for_timeout(500)
                got[which] = await page.evaluate(read, chart)
                got['fra-' + which] = await page.evaluate("document.querySelector('#chart-editor [data-pads]').parentElement.getBoundingClientRect().y")
                # the buttons at the top are in sight and can be hit: the keys never lie over them
                got['topp'] = await page.evaluate("""()=>['Avbryt','Ferdig'].map(t=>{const b=[...document.querySelectorAll('#chart-editor button')]
                    .find(b=>b.offsetParent&&b.textContent.trim()===t),r=b.getBoundingClientRect();
                    return[t,b.contains(document.elementFromPoint(r.right-6,r.y+r.height/2))]})""")
                got['angre'] = await page.evaluate("""()=>[...document.querySelectorAll('#chart-editor button')]
                    .filter(b=>b.offsetParent&&!b.closest('[data-sheet]')&&/Pause|N\\.C\\.|Som forrige|Angre/.test(b.textContent+b.getAttribute('aria-label')))
                    .map(b=>{const r=b.getBoundingClientRect();return[r.x,r.y,r.width,b.scrollWidth<=b.clientWidth+1]})""")
                got['bokstaver'] = await page.evaluate("""()=>[...document.querySelectorAll('#chart-editor [data-cap]')].filter(e=>e.offsetParent).map(e=>{
                    const a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();
                    return[e.textContent,+((a.top+a.bottom-b.top-b.bottom)/2).toFixed(2),+(a.height*e.parentElement.offsetHeight/b.height/parseFloat(getComputedStyle(e).fontSize)).toFixed(2)]})""")
            else:
                await page.set_input_files('#file', str(songs / 'dur.mscz'))
                await page.wait_for_function('songs.length==1', timeout=120000)
                await settled(page)
                await page.click('#m-chords')
                await settled(page)
                await page.evaluate("$('edit').click()")
                await page.wait_for_timeout(1500)
                if not await page.locator('#editor').is_visible():
                    await page.mouse.click(*await page.evaluate("""()=>{const info=infoNow(),h=info.hits[0][0],c=h.chords[0],fit=fitOf(info.page),
                        r=view.pages[0].getBoundingClientRect();return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}"""))
                    await page.wait_for_timeout(800)
                await page.wait_for_timeout(1500)
                got[which] = await page.evaluate(read, fixing)
                got['fra-' + which] = await page.evaluate("$('editor').getBoundingClientRect().y")
                got['rad'] = await page.evaluate("""()=>['ed-nc','ed-undo'].map(id=>{const r=$(id).getBoundingClientRect();return[r.x,r.y,r.width]})""")
                got['piler'] = await page.evaluate("""()=>['ed-sound','ed-prev','ed-next'].map(id=>{const r=$(id).getBoundingClientRect();return[r.x,r.y]})""")
            await page.screenshot(path=str(shots / f'lik-{which}-{width}.png'))
            await context.close()
        a, b = got['skjema'], got['retting']
        # beside the sheet each keyboard begins level with its own sheet (a few points apart): counted from its top
        lower = got['fra-retting'] - got['fra-skjema'] if width > height else 0
        check(f'{name}: tastaturet begynner omtrent like høyt', abs(got['fra-retting'] - got['fra-skjema']) <= 12,
              (got['fra-skjema'], got['fra-retting']))
        b = {part: [[x, y - lower] + rest for x, y, *rest in rows] for part, rows in b.items()}
        for part in chart:
            # (the sound button has «16-deler» beside it in the one and ‹ › in the other: its place along the line differs)
            off = [(i, [round(v) for v in x], [round(v) for v in y]) for i, (x, y) in enumerate(zip(a[part], b[part]))
                   if any(abs(m - n) > 3 for m, n in list(zip(x, y))[1 if part == 'lyd' else 0:])]
            check(f'{name}: {part} er like store og står på samme plass i de to', len(a[part]) == len(b[part]) > 0 and not off,
                  (len(a[part]), len(b[part]), off[:3]))
        row = got['angre']
        check(f'{name}: pause, N.C., «Som forrige» og «Angre» er like brede, og ordene får plass',
              len(row) == 4 and max(r[2] for r in row) - min(r[2] for r in row) < 1.5 and all(r[3] for r in row), row)
        check(f'{name}: N.C. og «Angre» på samme plass i «Rediger akkorder»',
              all(abs(x[0] - y[0]) <= 3 and abs(x[1] - y[1]) <= 3 and abs(x[2] - y[2]) <= 3 for x, y in zip([row[1], row[3]], [[x, y - lower, w] for x, y, w in got['rad']])), (row, got['rad']))
        sound, before, after = got['piler']
        check(f'{name}: ‹ › ved lydknappen', abs(before[1] - sound[1]) < 2 and abs(after[1] - sound[1]) < 2 and sound[0] < before[0] < after[0], got['piler'])
        check(f'{name}: «Avbryt» og «Ferdig» er fri for tastaturet', all(free for _, free in got['topp']), got['topp'])
        # Edwin sets its capitals high in the line: a letter in a ring or a box is centred by its own height
        check(f'{name}: bokstavene står midt i ringen eller boksen', len(got['bokstaver']) >= 3
              and all(abs(off) <= 1 and .6 < tall < .85 for _, off, tall in got['bokstaver']), got['bokstaver'])
    check('ingen feil', not errors, errors)


async def new_in_16(browser, url, songs, shots):
    """v.16: de sju akkordene i tonearten på tastene, og et eget oppsett i full størrelse på telefon"""
    errors = []
    # the chord keys of the chart editor in reading order, and what lies outside the screen or is too small to hit
    keys = """names=>[...document.querySelectorAll('#chart-editor button')].filter(b=>b.offsetParent&&!b.closest('[data-sheet]'))
        .map(b=>({n:b.textContent.trim(),r:b.getBoundingClientRect()})).filter(k=>names.includes(k.n))
        .sort((a,b)=>Math.round(a.r.y)-Math.round(b.r.y)||a.r.x-b.r.x).map(k=>[k.n,Math.round(k.r.y),Math.round(k.r.height),Math.round(k.r.x)])"""
    outside = """()=>[...document.querySelectorAll('#chart-editor button')].filter(b=>b.offsetParent&&!b.closest('[data-sheet]')).filter(b=>{
        const r=b.getBoundingClientRect();return r.left<-1||r.right>innerWidth+1||r.top<-1||r.bottom>innerHeight+1}).map(b=>b.textContent.trim())"""
    major = ['C', 'F', 'G', 'Am', 'Dm', 'Em', 'Hm7♭5', 'Annen tone']
    minor = ['Am', 'Dm', 'E', 'G', 'C', 'F', 'Hm7♭5', 'Annen tone']
    for width, height, name in [(834, 1110, 'iPad'), (402, 812, 'telefon'), (874, 402, 'telefon liggende')]:
        context = await browser.new_context(viewport={'width': width, 'height': height}, has_touch=True, service_workers='block')
        page = await context.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(url)
        await page.wait_for_timeout(1500)
        await to_list(page)
        await page.click('#add-file')
        await page.click('#new-chart')
        await page.wait_for_timeout(500)
        await chart_press(page, 'Opprett')
        await page.wait_for_timeout(500)
        got = await page.evaluate(keys, major + ['B♭'])
        check(f'{name}: sju akkorder i dur og «Annen tone», fire i hver rad', [k[0] for k in got] == major
              and len({k[1] for k in got}) == 2, got)
        if name != 'iPad':
            check(f'{name}: akkordtastene er minst 44 punkter høye', min(k[2] for k in got) >= 44, got)
            check(f'{name}: ingen knapper utenfor skjermen', not await page.evaluate(outside), await page.evaluate(outside))
        order = await page.evaluate("""()=>['[data-beat]','Annen tone','/ bass','Som forrige','Ny del'].map(t=>{
            const e=t[0]==='['?document.querySelector('#chart-editor '+t):[...document.querySelectorAll('#chart-editor button')]
              .find(b=>!b.closest('[data-sheet]')&&b.textContent.replace(/\\s+/g,' ').trim().endsWith(t));
            return Math.round(e.getBoundingClientRect().y)})""")
        check(f'{name}: slag, akkorder, endelser, annet på slaget og formen, ovenfra og ned', order == sorted(order) and len(set(order)) == 5, order)
        await page.screenshot(path=str(shots / f'16-{width}.png'))
        if name == 'telefon liggende':
            beat = await page.locator('#chart-editor [data-beat]').first.bounding_box()
            sheet = await page.locator('#chart-editor [data-sheet]').bounding_box()
            check('liggende telefon: tastene ved siden av arket, fra toppen', beat['x'] >= sheet['x'] + sheet['width'] - 2
                  and beat['y'] < 80, (beat, sheet))
        await context.close()

    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block')
    page = await context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_timeout(1500)
    await to_list(page)
    await page.click('#add-file')
    await page.click('#new-chart')
    await page.wait_for_timeout(500)
    await page.locator('#chart-editor button', has_text='Moll').click()
    await chart_press(page, 'Opprett')
    await page.wait_for_timeout(500)
    got = await page.evaluate(keys, minor + ['Em', 'B♭'])
    check('sju akkorder i moll: Am Dm E G og C F Hm7♭5', [k[0] for k in got] == minor, got)
    await context.close()

    # correcting an imported song: the same order, and on a lying phone the keys beside the sheet
    context = await browser.new_context(viewport={'width': 874, 'height': 402}, has_touch=True, service_workers='block')
    page = await context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_timeout(1000)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1', timeout=120000)
    await settled(page)
    await page.click('#m-chords')
    await settled(page)
    await page.evaluate("$('edit').click()")
    await page.wait_for_timeout(1500)
    got = await page.locator('#ed-keys button').all_inner_texts()
    check('«Rediger akkorder» har samme rekkefølge', [' '.join(x.split()) for x in got] ==
          ['F', 'B♭', 'C', 'Dm', 'Gm', 'Am', 'Em7♭5', 'Annen tone'], got)
    seen = await page.evaluate("""()=>{const r=e=>e.getBoundingClientRect(),ed=r($('editor'));
        return{dock:$('song').classList.contains('dock'),left:ed.left,top:ed.top,right:ed.right,bottom:ed.bottom,
          sheet:r($('stage')).right,done:r($('done-edit')).right,
          low:Math.min(...[...document.querySelectorAll('#ed-keys button')].map(b=>r(b).height)),
          out:[...$('editor').querySelectorAll('button')].filter(b=>b.offsetParent&&(r(b).bottom>innerHeight+1||r(b).right>innerWidth+1)).length}}""")
    check('liggende telefon: tastene står ved siden av arket, i hele høyden', seen['dock'] and seen['top'] < 12
          and seen['bottom'] > 390 and seen['sheet'] <= seen['left'] and seen['done'] <= seen['left'], seen)
    check('med store nok taster, og alle på skjermen', seen['low'] >= 44 and seen['out'] == 0, seen)
    await page.screenshot(path=str(shots / '16-retting-liggende.png'))
    await page.set_viewport_size({'width': 402, 'height': 812})
    await page.wait_for_timeout(1200)
    check('snudd til stående ligger de ikke lenger ved siden av',
          not await page.evaluate("$('song').classList.contains('dock')"))
    await context.close()
    check('ingen feil i konsollen', not errors, errors[:5])


async def new_in_18(browser, url, songs, shots):
    """v.18: parenteser rundt akkorder, sveip mens man redigerer, slettevalg og merket på egne skjemaer"""
    context = await browser.new_context(viewport={'width': 834, 'height': 1110}, has_touch=True, service_workers='block',
                                        accept_downloads=True)
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    await page.goto(url)
    await page.wait_for_timeout(800)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1', timeout=120000)
    editor = page.locator('#chart-editor')
    await to_list(page)
    await page.click('#add-file')
    await page.click('#new-chart')
    await page.wait_for_timeout(300)
    await editor.locator('input').first.fill('Runde')
    for c in ('Opprett', 'C', 'Am', 'F', 'G'):
        await chart_press(page, c)
    sheet = lambda: page.evaluate("document.querySelector('#chart-editor [data-sheet]').innerText.replace(/\\s+/g,' ')")

    async def key(*names):
        for name in names:
            await page.keyboard.press(name)
            await page.wait_for_timeout(200)

    await key('Shift+Space')
    await chart_press(page, 'Flere …')
    await page.screenshot(path=str(shots / 'p-flere.png'))
    await chart_press(page, ') etter')
    check('«) etter» under «Flere …» setter parentesen, og vinduet lukkes',
          'G)' in await sheet() and not await editor.locator('input[aria-label="Skriv akkord"]').count(), await sheet())
    await key('Shift+Space', 'Shift+Space', '(')
    check('«(» på datatastaturet setter parentes på den valgte akkorden', '(Am' in await sheet(), await sheet())
    await key('(')
    check('og en gang til tar den bort', '(Am' not in await sheet(), await sheet())
    await key('(')
    # G7 typed with «(» over a chord that has it keeps it
    await key('(', 'g', '7', 'Enter')
    check('en akkord skrevet med «(» over en annen får parentesen', '(G7' in await sheet(), await sheet())
    await page.keyboard.type('am')
    await key('Space')
    await key(')')
    check('«)» etter at akkorden er satt, hører til den', 'Am)' in await sheet(), await sheet())
    await page.keyboard.type('(e7)')
    await key('Space')
    check('«(E7)» kan skrives rett inn på datamaskin', '(E7)' in await sheet(), await sheet())
    await chart_press(page, 'Flere …')
    await editor.locator('input[aria-label="Skriv akkord"]').fill('(Dm7b5)')
    await chart_press(page, 'Bruk')
    await page.wait_for_timeout(400)
    check('og i feltet «Skriv akkord»', '(Dm7♭5)' in await sheet(), await sheet())
    await chart_press(page, 'Avbryt')
    check('spørsmålet etter «Avbryt» har «Rediger videre»',
          await page.get_by_role('button', name='Rediger videre').count() >= 1 and 'Fortsett' not in await editor.inner_text())
    await page.get_by_role('button', name='Rediger videre').last.click()
    await page.wait_for_timeout(300)
    await chart_press(page, 'Ferdig')
    await page.wait_for_function('!Skjema.isOpen()', timeout=60000)
    await settled(page)
    await page.wait_for_timeout(500)
    await page.screenshot(path=str(shots / 'p-ark.png'))
    names = await page.evaluate('infoNow().hits.flat().flatMap(h=>h.chords.map(c=>chordName(c.p,false,false)))')
    check('parentesene står på det lagrede arket', names[1].startswith('(') and names[-1].endswith(')')
          and '(E7)' in names, names)
    await page.click('#up')
    await settled(page)
    up = await page.evaluate('infoNow().hits.flat().flatMap(h=>h.chords.map(c=>chordName(c.p,false,false)))')
    check('og følger med når det transponeres', [n.startswith('(') for n in up] == [n.startswith('(') for n in names]
          and up != names, up)

    # «Om låta»: «Ferdig» is the button at the foot, «Slett låta» is small at the other side
    await page.click('#about-open')
    await page.wait_for_timeout(400)
    box = lambda s: page.locator(s).bounding_box()
    done, gone = await box('#about-done'), await box('#about-del')
    check('i «Om låta» står «Ferdig» nederst til høyre, og «Slett låta» til venstre',
          gone['x'] + gone['width'] < done['x'] and abs((gone['y'] + gone['height'] / 2) - (done['y'] + done['height'] / 2)) < 4
          and gone['height'] < done['height'], (gone, done))
    await page.click('#about-done')
    await to_list(page)
    marks = await page.evaluate("[...document.querySelectorAll('#list .open')].map(b=>[b.querySelector('b').textContent,!!b.querySelector('b .made')])")
    check('skjemaet har rutemerket etter tittelen, filene ikke', ['Runde', True] in marks and [m for _, m in marks].count(True) == 1, marks)
    await context.close()

    # a phone: a swipe scrolls while correcting, and a chord comes up only when the finger holds still a moment
    context = await browser.new_context(viewport={'width': 390, 'height': 750}, has_touch=True, is_mobile=True, service_workers='block')
    page = await context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_timeout(800)
    await page.set_input_files('#file', str(songs / 'dur.mscz'))
    await page.wait_for_function('songs.length==1', timeout=120000)
    await page.wait_for_timeout(1000)
    if not await page.evaluate('!!view.song'):
        await to_list(page)
        await page.locator('#list .open').first.click()
    await settled(page)
    await tool(page, '#edit')
    await page.wait_for_timeout(1500)
    at = lambda n: page.evaluate("""n=>{const info=infoNow(),all=info.hits[0].flatMap(h=>h.chords.map(c=>({h,c}))),{h,c}=all[n],fit=fitOf(info.page),
        r=view.pages[0].getBoundingClientRect();return[r.left+(fit.left+(c.x+c.w/2)*fit.k)/794*r.width,r.top+(h.base-h.sp)*fit.k/1123*r.height]}""", n)
    await page.touchscreen.tap(*await at(0))
    await page.wait_for_timeout(900)
    covered = await page.evaluate("""(()=>{$('stage').scrollTop=1e6;const keys=$('editor').getBoundingClientRect(),
        lines=infoNow().hits[0].map(h=>h.base),fit=fitOf(infoNow().page),r=view.pages[0].getBoundingClientRect(),
        last=r.top+(Math.max(...lines)+1)*fit.k/1123*r.height,out=[keys.bottom>innerHeight-40,Math.round(last),Math.round(keys.top)];
        $('stage').scrollTop=0;return out})()""")
    check('på telefon står tastaturet nederst, og nederste linje kan rulles opp over det',
          covered[0] and covered[1] < covered[2], covered)
    chords = "JSON.stringify(infoNow().hits[0].flatMap(h=>h.chords.map(c=>[h.at,c.pos,c.p.r,c.p.n])))"
    before = await page.evaluate(chords)
    a = await at(1)
    await finger(page, a, (a[0], a[1] - 160))
    await page.wait_for_timeout(600)
    top = await page.evaluate("$('stage').scrollTop")
    check('et sveip over en akkord ruller, og flytter den ikke', top > 60 and before == await page.evaluate(chords), top)
    await page.screenshot(path=str(shots / 'p-telefon-rullet.png'))
    await page.evaluate("$('stage').scrollTop=0")
    await page.wait_for_timeout(300)
    a, b = await at(1), await at(3)
    cdp = await page.context.new_cdp_session(page)
    point = lambda p: [{'x': p[0], 'y': p[1]}]
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': point(a)})
    await page.wait_for_timeout(450)
    check('et kort hold løfter akkorden', await page.locator('#carried').count() == 1)
    for i in range(1, 9):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': point([x + (y - x) * i / 8 for x, y in zip(a, b)])})
        await page.wait_for_timeout(20)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(1500)
    await page.wait_for_function('!drawing', timeout=60000)
    check('og så dras den dit den skal, uten at arket ruller', before != await page.evaluate(chords)
          and await page.evaluate("$('stage').scrollTop") == 0 and await page.locator('#carried').count() == 0)
    await page.click('#ed-undo')
    await page.wait_for_timeout(1500)
    await page.wait_for_function('!drawing', timeout=60000)
    check('«Angre» legger den tilbake', before == await page.evaluate(chords))
    a = await at(2)
    await finger(page, a, a)
    check('et trykk velger fortsatt akkorden', await page.evaluate("spot.pos===infoNow().hits[0].flatMap(h=>h.chords)[2].pos"))
    # brackets in the correcting, and the red text under the changes
    await chart_press_in(page, '#editor', 'Flere …')
    await page.locator('#ed-parens button[aria-label="( foran"]').click()
    await page.wait_for_timeout(900)
    await page.wait_for_function('!drawing', timeout=60000)
    check('«( foran» i «Rediger akkorder»', await page.evaluate("spot.now.open===true"))
    await page.keyboard.press(')')
    await page.wait_for_timeout(900)
    await page.wait_for_function('!drawing', timeout=60000)
    got = await page.evaluate("chordName(spot.now,false,false)")
    check('og «)» fra tastaturet', got.startswith('(') and got.endswith(')'), got)
    await page.locator('#editor button', has_text='Endringer').click()
    await page.wait_for_timeout(500)
    said = await page.inner_text('#fixes')
    check('endringen står i lista med parentesene', got in said, said)
    size = await page.evaluate("[$('fx-all').getBoundingClientRect().left-$('fixes').getBoundingClientRect().left,"
                               "$('fx-all').getBoundingClientRect().width,getComputedStyle($('fx-all')).backgroundColor]")
    check('«Fjern alle endringer» er rød tekst til venstre', size[0] < 30 and size[1] < 240 and size[2] == 'rgba(0, 0, 0, 0)', size)
    await page.screenshot(path=str(shots / 'p-endringer.png'))
    check('ingen feil i konsollen', not errors, errors[:5])
    await context.close()


async def chart_press_in(page, where, text):
    await page.locator(f'{where} button', has_text=text).first.click()
    await page.wait_for_timeout(300)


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
            check('appen åpner i notevisningen, med førstesiden', await page.locator('#guide').is_visible()
                  and await page.evaluate('!browsing()'))
            for name in ['dur', 'med-h', 'moll', 'opptakt', 'tett']:
                had = await page.evaluate('songs.length')
                await page.set_input_files('#file', str(songs / f'{name}.mscz'))
                await page.wait_for_function(f'songs.length>{had}', timeout=120000)
            await page.click('#back')
            check('fem låter lagt inn', len(await titles(page, '#list')) == 5, await titles(page, '#list'))
            check('ingen slett-knapper før man sveiper', await page.locator('#list .swipe button').first.is_hidden())
            await page.wait_for_function("document.querySelectorAll('#list .inkey').length==5", timeout=60000)
            rows = dict(zip(await titles(page, '#list'), await page.locator('#list .inkey').all_inner_texts()))
            check('tonearten står til høyre, i dur og moll', rows['Mollvise'] == 'Dm' and rows['Testvise i F'] == 'F', rows)
            check('komponisten står under tittelen i lista', 'Testesen' in await page.inner_text('#list'))
            log = (pathlib.Path(__file__).resolve().parents[2] / 'VERSJONSLOGG.md').read_text()
            newest = log.split('\n## ', 1)[1].split()[0]
            foot = (await page.text_content('#version')).strip()
            check('i innstillingene står nummeret på versjonen', foot.startswith(f'Noteappen {newest} '), foot)
            await page.fill('#find', 'prøve')
            check('søk finner låta', await titles(page, '#list') == ['Prøvelåt i G'], await titles(page, '#list'))
            await page.fill('#find', 'finnes ikke')
            check('søk uten treff', 'Ingen treff.' in await page.inner_text('#list'))
            await page.fill('#find', '')
            await shot('01-laater')

            await act(page, page.locator('#list li', has_text='Mollvise'), 'Slett')
            await page.wait_for_timeout(900)
            check('slettet låt er borte', 'Mollvise' not in await titles(page, '#list'))
            await shot('02-slettet')
            await page.locator('#undo button').click()
            await page.wait_for_timeout(500)
            check('«Angre» henter den tilbake', 'Mollvise' in await titles(page, '#list'), await titles(page, '#list'))

            print('Setlister')
            await page.click('#to-sets')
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
            order = ['Testvise i F', 'Prøvelåt i G', 'Mollvise']
            check('setlisten har tre låter', await titles(page, '#set-items') == order, await titles(page, '#set-items'))
            await page.wait_for_timeout(500)
            pill = await page.locator('#set-items li .keypill').nth(2).evaluate("e=>[...e.childNodes].map(n=>n.textContent)")
            check('raden viser bare tonearten', pill == ['Dm', '▼'], pill)
            await page.locator('#set-items li .keypill').nth(2).click()
            options = await page.locator('#keys-grid button').all_inner_texts()
            check('moll-låta får tolv moll-tonearter, med stjerne på sin egen', 'Dm ★' in options and 'F' not in options
                  and len(options) == 12 and sum('★' in o for o in options) == 1, options)
            await page.click('#keys-close')

            check('den øverste kan ikke flyttes opp', await page.locator('#set-items li').first.locator('.swipe button', has_text='Øverst').count() == 0)
            await act(page, page.locator('#set-items li').nth(2), 'Øverst')
            await page.wait_for_timeout(300)
            got = await titles(page, '#set-items')
            check('«Øverst» flytter låta øverst', got == ['Mollvise', 'Testvise i F', 'Prøvelåt i G'], got)
            await drag(page, '#set-items', 0, 2, touch=False)
            await shot('04-setliste')

            await drag(page, '#set-items', 2, 0, touch=False)
            got = await titles(page, '#set-items')
            check('dra med mus flytter raden øverst', got == ['Mollvise', 'Testvise i F', 'Prøvelåt i G'], got)
            await drag(page, '#set-items', 0, 2, touch=True)
            got = await titles(page, '#set-items')
            check('dra med fingeren flytter den nederst igjen', got == order, got)
            saved = await page.evaluate('setlists[0].items.map(x=>songById(x.song).title)')
            check('rekkefølgen er lagret', saved == ['Testvise i F', 'Prøvelåt i G', 'Mollvise'], saved)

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
            await act(page, page.locator('#set-items li').first, 'Fjern')
            await page.wait_for_timeout(900)
            check('låta tas ut, med en angreknapp', await titles(page, '#set-items') == ['Prøvelåt i G', 'Mollvise']
                  and await page.locator('#undo').is_visible())
            await shot('05-tatt-ut')

            # the songs added above have been opened; forget which was last, for the first screen
            await page.evaluate("localStorage.removeItem('noteapp-last')")
            await page.reload()
            await page.wait_for_timeout(2500)
            name = await page.evaluate('setlists[0].name')
            check('uten en sist brukt låt åpner appen på førstesiden, med setlisten klar',
                  await page.locator('#guide').is_visible() and await page.inner_text('#g-start') == f'Åpne «{name}»')

            print('Toneart')
            await open_song(page, 'Mollvise')
            check('moll oppdages', await page.evaluate('view.song.minor') is True)
            await page.click('#key')
            shown = [await page.inner_text('#key-shown'), await page.inner_text('#keys-grid button[aria-pressed="true"]')]
            await page.click('#keys-close')
            check('tonearten heter Dm, med stjerne i lista', shown == ['Dm', 'Dm ★'], shown)
            check('ingen tilbake-knapp i original toneart', not await page.is_visible('#orig'))
            await page.click('#up')
            await settled(page)
            back_to = await page.inner_text('#orig')
            check('tilbake-knappen dukker opp', back_to.startswith('↺') and back_to.endswith('Dm'), back_to)
            await shot('06-transponert')
            await page.click('#orig')
            await settled(page)
            check('tilbake til original', await page.evaluate('view.key===view.song.orig'))
            await page.click('#key')
            await page.click('#keys-mode [data-minor=""]')
            await page.wait_for_timeout(500)
            shown = await page.inner_text('#key-shown')
            check('i samme valg kan det byttes til dur', shown == 'F' and await page.locator('#keys').is_visible()
                  and 'F ★' in await page.locator('#keys-grid button').all_inner_texts(), shown)
            await page.click('#keys-mode [data-minor="1"]')
            await page.wait_for_timeout(500)
            check('og tilbake til moll', await page.inner_text('#key-shown') == 'Dm')
            await page.click('#keys-close')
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
                await settings(page)
                await page.click(f'#hb [data-hb="{hb}"]')
                await page.keyboard.press('Escape')
                await open_song(page, 'Prøvelåt i G')
                if await page.evaluate("view.mode!=='chords'"):
                    await page.click('#m-chords')
                    await settled(page)
                await shot(f'07-{hb}')
                keys = await key_list(page)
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
            await settings(page)
            got = await texts(page, '#inst button')
            check('instrumentene heter C, B♭ og E♭', got == ['C', 'B♭', 'E♭'], got)
            got = await texts(page, '#hb button')
            check('tonenavnene vises som rekker', got == ['A, H, C', 'A, B, C'], got)
            boxes = [await page.locator(s).bounding_box() for s in ['#inst', '#hb']]
            check('de to valgene står på hver sin linje, med navnene uten linjeskift',
                  abs(boxes[0]['x'] + boxes[0]['width'] - boxes[1]['x'] - boxes[1]['width']) < 1
                  and boxes[1]['y'] > boxes[0]['y'] + boxes[0]['height'] and max(b['height'] for b in boxes) < 60, boxes)
            check('sikkerhetskopien ligger i innstillingene', await page.is_visible('#settings #backup'))
            await shot('11-innstillinger')
            await page.keyboard.press('Escape')

            print('Delnavn, ringtall og toneart')
            own = await page.evaluate("""(()=>{
                const xml=adaptScore('<StaffText><text>VERS</text></StaffText><StaffText><text>rit.</text></StaffText>');
                return xml.split('</StaffText>').map(x=>x.includes('<frameType>1</frameType>')&&x.includes('<b>'));
            })()""")
            check('delnavn får boks i notene, annen tekst får det ikke', own[:2] == [True, False], own)
            letter = await page.evaluate("adaptScore('<RehearsalMark><text>A</text></RehearsalMark>')")
            check('en enkelt bokstav får sirkel', '<frameType>2</frameType>' in letter, letter)

            async def add(name):
                await to_list(page)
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
            if not await page.is_visible('#bigger'):
                await page.click('#more-open')
            before = [await page.locator(x).bounding_box() for x in ['#smaller', '#bigger']]
            for _ in range(3):
                await tool(page, '#bigger')
                bigger = await layout()
            if not await page.is_visible('#bigger'):
                await page.click('#more-open')
            after = [await page.locator(x).bounding_box() for x in ['#smaller', '#bigger']]
            auto = await page.locator('#size-auto').bounding_box()
            check('A− og A+ står stille når «Auto» kommer, til venstre for dem',
                  before == after and auto['x'] + auto['width'] <= after[0]['x'], (before, after, auto))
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
            await page.set_viewport_size({'width': 390, 'height': 780})
            await page.wait_for_timeout(900)
            phone = await layout()
            check('på telefon velger «Auto» større akkorder', phone['size'] > normal['size'] * 1.4 and phone['perLine'] < normal['perLine']
                  and not phone['zoom'], (normal, phone))
            await page.set_viewport_size({'width': 834, 'height': 1110})
            await page.wait_for_timeout(900)
            back = await layout()
            check('og vanlig størrelse igjen på nettbrett', back == normal, (normal, back))
            await page.click('#back')

            print('Lista kommer fram der låta er, og noter til alt')
            await page.set_viewport_size({'width': 834, 'height': 560})
            last = sorted(await page.evaluate('songs.map(s=>s.title)'))[-1]
            await open_song(page, last)
            await page.click('#back')
            await page.wait_for_timeout(500)
            seen = await page.evaluate("(()=>{const b=$('lib-scroll').getBoundingClientRect(),r=document.querySelector('#list li.current').getBoundingClientRect();"
                                       "return[r.top>=b.top,r.bottom<=b.bottom,$('lib-scroll').scrollTop]})()")
            check('lista er rullet til låta som står framme', seen[0] and seen[1] and seen[2] > 0, seen)
            await page.click('#back')
            await page.set_viewport_size({'width': 834, 'height': 1110})

            bar = lambda i, first: (f'<measure number="{i}">' + ('<attributes><divisions>1</divisions><key><fifths>0</fifths></key>'
                                    '<time><beats>4</beats><beat-type>4</beat-type></time></attributes>' if first else '')
                                    + '<harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>'
                                    '<note><rest/><duration>4</duration><type>whole</type></note></measure>')
            rests = ('<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>Bare pauser</work-title></work>'
                     '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">'
                     + ''.join(bar(i, i == 1) for i in range(1, 5)) + '</part></score-partwise>')
            await to_list(page)
            had = await page.evaluate('songs.length')
            await page.set_input_files('#file', files=[{'name': 'pauser.musicxml', 'mimeType': 'application/xml', 'buffer': rests.encode()}])
            await page.wait_for_function(f'songs.length>{had}', timeout=120000)
            await open_song(page, 'Bare pauser')
            got = await page.evaluate('[view.song.views,view.mode]')
            check('en fil med bare pauser har både noter og akkorder', got == [['notes', 'chords'], 'notes'], got)
            await page.click('#back')
            await page.set_input_files('#file', files=[{'name': 'vise.sib', 'mimeType': 'application/octet-stream', 'buffer': b'SIBELIUS'}])
            await page.wait_for_function("!$('msg').hidden&&$('msg').textContent!=='Leser …'")
            said = await page.inner_text('#msg')
            check('en annen filtype får beskjed om hva som kan legges inn', 'Legg inn MXL, MuseScore eller PDF' in said, said)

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

            print('Ingen tekst under akkordene')
            await page.set_viewport_size({'width': 834, 'height': 1110})
            await add('sang')
            await add('salme')
            # a device where the text was switched on earlier: the words stay away
            await page.evaluate("localStorage.setItem('noteapp-words',JSON.stringify(Object.fromEntries(songs.map(s=>[s.id,1]))))")
            await drawn('Sang med ord', 'chords')
            await page.click('#more-open')
            check('det finnes ingen knapp for tekst', await page.locator('#words').count() == 0)
            svgs = await page.evaluate("Promise.all(view.pages.map(p=>fetch(p.querySelector('img').src).then(r=>r.text())))")
            check('og ingen ord under akkordene', not any('class="Words"' in svg for svg in svgs) and len(svgs) == 1, len(svgs))
            await page.click('#back')
            await drawn('Lang vise', 'chords')
            await page.click('#back')

            print('Bunnlinje og filer som dras inn')
            footer = await page.evaluate("""(async()=>{
                const song=view.song,real=signsFor;let seen;
                signsFor=(chart,sizes,footer,...rest)=>{seen=footer;return real(chart,sizes,footer,...rest);};
                await drawChart(song,song.orig,false);signsFor=real;
                const r=await fitPages(song.m,null,null,await noteChange(song,0));
                return[seen,r.mss.match(/<oddFooterC>([^<]*)</)?.[1],r.mss.match(/<showFooter>([^<]*)</)?.[1]];})()""")
            check('akkorder og noter har bunnlinjen din',
                  footer == ['Kun til eget bruk'] * 2 + ['1'], footer)
            await to_list(page)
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
            await to_list(page, 'sets')
            await page.click('#set-new')
            await page.click('#set-more')
            await page.locator('#set-add .open', has_text='Akkorder til valg').click()
            await page.click('#pick-done')
            await page.locator('#set-items li .open').first.click()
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
            await to_list(page, 'sets')
            before = await page.evaluate('JSON.stringify(setlists.map(s=>[s.id,s.name,s.items.length]).sort())')
            await page.locator('#sets .open').last.click()
            name = await page.inner_text('#set-title')
            check('uten delt bibliotek er det ingen lenke å dele', await page.locator('#set-share').is_hidden())
            await to_list(page, 'sets')
            await act(page, page.locator('#sets li').last, 'Slett')
            await page.wait_for_timeout(900)
            check('setlisten slettes, med en angreknapp',
                  name in await page.inner_text('#undo') and await page.evaluate('setlists.length') == len(json.loads(before)) - 1)
            await shot('21-angre-setliste')
            await page.locator('#undo button').click()
            await page.wait_for_timeout(500)
            after = await page.evaluate('JSON.stringify(setlists.map(s=>[s.id,s.name,s.items.length]).sort())')
            check('«Angre» henter den tilbake som den var', after == before and name in await titles(page, '#sets'),
                  (before, after))

            print('Samme tittel')
            await to_list(page)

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
            check('og sier hvilken fil', 'Hoppet over: dur.mscz' in await page.locator('#msg').text_content())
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

            print('Nytt i v.13')
            await new_in_13(browser, url, songs, shots)
            print('Metronom, tonearter og eksport')
            await practice(browser, url, songs, shots)

            print('Akkordskjema')
            await charts(browser, url, songs, shots)
            await arranging(browser, url, songs, shots)
            await typed_chord(browser, url, songs, shots)

            print('A–Å, setlister og «Om låta»')
            await library(browser, url, songs, shots)
            print('Retting')
            await correcting(browser, url, songs, shots)
            await same_place(browser, url, songs, shots)
            print('Full skjerm')
            await whole_screen(browser, url, songs, shots)
            print('Nytt i v.14')
            await keeps_going(browser, url, songs, shots)
            print('Nytt i v.15')
            await new_in_15(browser, url, songs, shots)
            print('Nytt i v.16')
            await new_in_16(browser, url, songs, shots)
            print('Samme tastatur i de to')
            await same_keys(browser, url, songs, shots)
            print('Slagfeltene og én redigering')
            await one_at_a_time(browser, url, songs, shots)
            await new_in_17(browser, url, songs, shots)
            print('v.18')
            await new_in_18(browser, url, songs, shots)
            print('Eksempellåtene på testadressen')
            await example_songs(browser, url, songs, shots)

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
