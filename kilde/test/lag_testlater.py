#!/usr/bin/env python3
"""Lager små testlåter til appen: oppdiktede noter, ingen ekte sanger.

    python3 -I kilde/test/lag_testlater.py /tmp/testlater
"""
import pathlib
import sys
import zipfile
from xml.sax.saxutils import escape

ROOT = {'C': 14, 'G': 15, 'D': 16, 'A': 17, 'E': 18, 'B': 19, 'F': 13}


def tpc(name):
    """'Bb' -> 12, 'F#' -> 20. B betyr her tonen en halvtone under C, uansett hva den kalles i appen."""
    return ROOT[name[0]] + 7 * (name.count('#') - name[1:].count('b'))


def chord(text):
    """'Bbm7/Db' -> (rot, resten, bass)"""
    head, _, bass = text.partition('/')
    n = 2 if len(head) > 1 and head[1] in '#b' else 1
    return tpc(head[:n]), head[n:], tpc(bass) if bass else None


def note(t, length, up=0, word=None):
    pc = (t - 14) * 7 % 12
    sung = f'<Lyrics><text>{word}</text></Lyrics>' if word else ''
    return (f'<Chord><durationType>{length}</durationType>{sung}<Note><pitch>{(60 + pc if pc > 3 else 72 + pc) + up}</pitch>'
            f'<tpc>{t}</tpc></Note></Chord>')


def harmony(text, brackets=False, below=False, style_b=False):
    root, rest, bass = chord(text)
    return ('<Harmony>' + ('<placement>below</placement>' if below else '') + ('<leftParen/>' if brackets else '') + f'<root>{root}</root>'
            + (f'<name>{escape(rest)}</name>' if rest else '') + (f'<base>{bass}</base>' if bass is not None else '') + ('<style>harmony_b</style>' if style_b else '')
            + ('<rightParen/>' if brackets else '') + '</Harmony>')


def lifted(text, italic=False, y=-5.4):
    """another choice as it is written over the line: raised, sometimes also small and in italics"""
    return (harmony(text)[:-len('</Harmony>')] + ('<size>8</size><italic>1</italic>' if italic else '')
            + f'<offset x="0" y="{y}"/></Harmony>')


def timed_bar(items, first=False):
    """a bar of eight rests; items are (eighth, chord symbol)"""
    out = '<KeySig><accidental>0</accidental></KeySig><TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>' if first else ''
    for k in range(8):
        out += ''.join(h for at, h in items if at == k) + '<Rest><durationType>eighth</durationType></Rest>'
    return f'<Measure><voice>{out}</voice></Measure>'


# akkorder over linja er andre valg, med og uten kursiv; en liten flytting er bare for å komme klar av en note
OVER = [
    timed_bar([(0, harmony('C')), (0, lifted('Am', italic=True))], first=True),
    timed_bar([(0, harmony('F')), (0, lifted('Dm')), (4, lifted('G'))]),
    timed_bar([(0, lifted('G', y=-2.5))]),
    # skrevet i kursiv på samme slag, uten å være løftet: den rette akkorden er hovedakkorden
    timed_bar([(0, harmony('Am').replace('</Harmony>', '<italic>1</italic></Harmony>')), (0, harmony('F'))]),
    timed_bar([(0, harmony('C').replace('</Harmony>', '<size>8</size><italic>1</italic></Harmony>'))]),
    timed_bar([(0, harmony('G')), (2, lifted('Em', italic=True))]),
]


def bar(chords, key=None, first=False, pickup=False, part=None, tempo=None, words=(), remark=None, number=None):
    out = ''
    if first:
        out += f'<KeySig><accidental>{key}</accidental></KeySig><TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>'
    if tempo:
        out += (f'<Tempo><tempo>{tempo / 60:.4f}</tempo><text><sym>metNoteQuarterUp</sym><font face="Edwin"></font>'
                f' = {tempo}</text></Tempo>')
    if part:
        out += f'<StaffText><text>{escape(part)}</text></StaffText>'
    if number:
        out += f'<StaffText><placement>below</placement><text><i>{number}</i></text></StaffText>'
    beats = 1 if pickup else 4
    each = beats // len(chords)
    for text in chords:
        # '^Am' has notes high above the staff; 'Am|F' has F written above it, in brackets, as another choice
        high = text.startswith('^')
        # 'C_Am' has Am written under the staff: what to play another time; 'C_~Am' in MuseScore's second chord style
        text, _, lower = text.partition('_')
        text, _, other = text.lstrip('^').partition('|')
        root, rest, _ = chord(text)
        if remark and lower:
            out += f'<StaffText><placement>below</placement><text>{escape(remark)}</text></StaffText>'
        out += harmony(text) + (harmony(other, True) if other else '') + (harmony(lower.lstrip('~'), below=True, style_b=lower[0] == '~') if lower else '')
        third = -3 if rest.startswith('m') and not rest.startswith('maj') else 4
        out += ''.join(note(t, 'quarter', 24 if high else 0, words[k % len(words)] if words else None)
                       for k, t in enumerate([root, root + third, root + 1, root][:each]))
    attrs = ' len="1/4"' if pickup else ''
    return f'<Measure{attrs}>' + ('<irregular>1</irregular>' if pickup else '') + f'<voice>{out}</voice></Measure>'


PART = ('<Part id="1"><Staff id="1"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff>'
        '<trackName>Piano</trackName><Instrument id="piano"><longName>Piano</longName><trackName>Piano</trackName>'
        '<instrumentId>keyboard.piano</instrumentId><Channel><program value="0"/></Channel></Instrument></Part>')


def syllables(line):
    """'Her kom-mer vi' -> [('Her', 'single'), ('kom', 'begin'), ('mer', 'end'), ('vi', 'single')]"""
    out = []
    for word in line.split():
        parts = word.split('-')
        for i, part in enumerate(parts):
            kind = 'single' if len(parts) == 1 else 'begin' if not i else 'end' if i == len(parts) - 1 else 'middle'
            out.append((part, kind))
    return out


def sung_bar(chord_name, lines, first=False, mark=None, start=False, end=False, below=()):
    """en takt med fire fjerdedeler og ord under: en linje per vers som står under notene"""
    root = chord(chord_name)[0]
    voice = '<KeySig><accidental>0</accidental></KeySig><TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>' if first else ''
    if mark:
        voice += f'<RehearsalMark><text>{mark}</text></RehearsalMark>'
    voice += harmony(chord_name)
    voice += ''.join(f'<StaffText><placement>below</placement><text>{escape(w)}</text></StaffText>' for w in below)
    verses = [syllables(line) for line in lines]
    for k in range(4):
        sung = ''.join(f'<Lyrics>{f"<no>{v}</no>" if v else ""}<syllabic>{s[k][1]}</syllabic><text>{s[k][0]}</text></Lyrics>'
                       for v, s in enumerate(verses) if k < len(s))
        piece = note(root, 'quarter')
        voice += piece.replace('<Note>', sung + '<Note>')
    return ('<Measure>' + ('<startRepeat/>' if start else '') + ('<endRepeat>2</endRepeat>' if end else '')
            + f'<voice>{voice}</voice></Measure>')


# to sanger med ord: en med repetisjon og to vers under notene, og en salme med flere vers trykt under
SUNG = {
    'sang': ('Sang med ord', [
        sung_bar('C', ['Her kom-mer vi', 'Der går de nå'], first=True, mark='A', start=True),
        sung_bar('F', ['og syng-er med.', 'og ler av det.'], end=True),
        sung_bar('G', ['Så blir det natt,'], mark='B'),
        sung_bar('C', ['og vi går hjem.'])]),
    'salme': ('Salme med vers', [
        sung_bar('C', ['Snø-en fal-ler'], first=True),
        sung_bar('F', ['ned på by-en,'], below=['Vin-den blås-er\nover taket,\nkvel-den kom-mer\nalle sover.'.replace('-', ''), '2.']),
        sung_bar('G', ['lys-et bren-ner'], below=['Natta senker\nseg så stille,\nstjerner tennes\nover skogen.', '3.']),
        sung_bar('C', ['i vårt vin-du.'])]),
}


def sheet_of_bars(path, title, measures):
    head = f'<Text><style>title</style><text>{escape(title)}</text></Text>'
    score = ('<?xml version="1.0" encoding="UTF-8"?><museScore version="4.00"><Score><Division>480</Division>'
             f'<metaTag name="workTitle">{escape(title)}</metaTag>{PART}<Staff id="1"><VBox><height>10</height>{head}</VBox>'
             f'{"".join(measures)}</Staff></Score></museScore>')
    pack(path, score, '<?xml version="1.0" encoding="UTF-8"?><museScore version="4.00"><Style><Spatium>1.75</Spatium></Style></museScore>')


def pack(path, score, style):
    box = ('<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="score_style.mss"/>'
           '<rootfile full-path="score.mscx"/></rootfiles></container>')
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('score.mscx', score)
        z.writestr('score_style.mss', style)
        z.writestr('META-INF/container.xml', box)


def song(path, title, key, bars, german=False, pickup=None, parts=None, tempo=None, verses=None, words=(), remark=None, numbers=None):
    measures = ''
    if pickup:
        measures += bar([pickup], key, first=True, pickup=True)
    for i, chords in enumerate(bars):
        measures += bar(chords, key, first=not pickup and not i, part=(parts or {}).get(i),
                        tempo=tempo if not i else None, words=words, remark=remark, number=(numbers or {}).get(i))
    head = ''.join(f'<Text><style>{s}</style><text>{escape(t)}</text></Text>'
                   for s, t in [('title', title), ('composer', 'Test Testesen')])
    if verses:  # a figure in a circle: how many verses
        head += (f'<Text><style>poet</style><size>16</size><frameType>2</frameType><framePadding>0.4</framePadding>'
                 f'<text>{verses}</text></Text>')
    score = ('<?xml version="1.0" encoding="UTF-8"?><museScore version="4.00"><Score><Division>480</Division>'
             f'<metaTag name="workTitle">{escape(title)}</metaTag>{PART}<Staff id="1"><VBox><height>10</height>{head}</VBox>'
             f'{measures}</Staff></Score></museScore>')
    style = ('<?xml version="1.0" encoding="UTF-8"?><museScore version="4.00"><Style>'
             + ('<chordSymbolSpelling>german</chordSymbolSpelling>' if german else '')
             + '<Spatium>1.75</Spatium></Style></museScore>')
    pack(path, score, style)


def one(*chords):
    return [[c] for c in chords]


CROWDED = [['Ebmaj7', 'C7b9'], ['Fm9', 'Bb13'], ['Gm7b5', 'C7#5'], ['Fm7', 'Bb7b9'],
           ['Ebmaj9', 'Ab7#11'], ['Gm7', 'C13b9'], ['F#m7b5', 'B7#9'], ['Bbm9', 'Eb7b13']]

NESTEN = 22

SONGS = {
    # dur, B og Bb i samme låt, engelske navn i fila
    'dur': ('Testvise i F', -1, one('F', 'Bb', 'C7', 'F', 'Dm', 'Bb/D', 'C', 'F'), {}),
    # H i fila kalles B (engelsk oppsett): skal vises som H med standardvalget
    'med-h': ('Prøvelåt i G', 1, [['G'], ['B7'], ['Em'], ['Bm/D'], ['C'], ['G/B'], ['D7'], ['G']], {}),
    'tysk': ('Tysk oppsett', 1, one('G', 'B7', 'Em', 'Bb', 'C', 'G/B', 'D7', 'G'), {'german': True}),
    'moll': ('Mollvise', -1, one('Dm', 'Gm', 'A7', 'Dm', 'Bb', 'Gm', 'A7', 'Dm'), {}),
    'opptakt': ('Med opptakt', 0, one('C', 'F', 'G', 'C'), {'pickup': 'G'}),
    'tett': ('Tett med akkorder', -3, CROWDED * 4, {}),
    'lang': ('Lang vise', 0, one('C', 'Am', 'F', 'G', 'C', 'Em', 'Dm', 'G') * 5, {}),
    # delnavn, tempo og ringtall skal komme likt ut i noter og akkorder
    'deler': ('Vise med deler', 0, one('C', 'F', 'G', 'C') * 6, {'parts': {0: 'Intro', 8: 'VERS', 16: 'Refreng'},
                                                             'tempo': 96, 'verses': 3}),
    # en takt med mange akkorder blant takter med én
    'blandet': ('Blandet', -3, [['C'], ['F'], ['Ebmaj7#11', 'C7b9b13', 'Fm7b5', 'Bb7b9'], ['G']] * 4, {}),
    # litt for lang til én side slik den ville blitt satt uten å trekke linjene sammen
    'nesten': ('Nesten to sider', 0, one('C', 'Am', 'F', 'G') * NESTEN, {}),
    # akkorder under systemet: det som skal spilles en annen gang. Med sangtekst under notene.
    'under': ('Akkorder under', 0, [['C'], ['F_Dm'], ['G'], ['C_~Am7'], ['F'], ['G7'], ['C_~F#m7b5'], ['C']],
              {'words': ('sol', 'skin', 'over', 'A'), 'remark': '2. gang', 'numbers': {4: '2.'}}),
    'valg': ('Akkorder til valg', 0, [['C'], ['Am', '^F'], ['Dm7|F', 'G7'], ['C'], ['Em7b5', 'A7#5'], ['Ddim7'], ['Cmaj9'], ['C']], {}),
}


def main(out):
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    for name, (title, key, bars, more) in SONGS.items():
        song(out / f'{name}.mscz', title, key, bars, **more)
    for name, (title, measures) in SUNG.items():
        sheet_of_bars(out / f'{name}.mscz', title, measures)
    sheet_of_bars(out / 'over.mscz', 'Akkorder over', OVER)
    return out


if __name__ == '__main__':
    print(main(sys.argv[1] if len(sys.argv) > 1 else 'testlater'))
