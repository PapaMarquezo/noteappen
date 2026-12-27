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


def note(t, length, up=0):
    pc = (t - 14) * 7 % 12
    return (f'<Chord><durationType>{length}</durationType><Note><pitch>{(60 + pc if pc > 3 else 72 + pc) + up}</pitch>'
            f'<tpc>{t}</tpc></Note></Chord>')


def harmony(text, brackets=False):
    root, rest, bass = chord(text)
    return ('<Harmony>' + ('<leftParen/>' if brackets else '') + f'<root>{root}</root>'
            + (f'<name>{escape(rest)}</name>' if rest else '') + (f'<base>{bass}</base>' if bass is not None else '')
            + ('<rightParen/>' if brackets else '') + '</Harmony>')


def bar(chords, key=None, first=False, pickup=False, part=None, tempo=None):
    out = ''
    if first:
        out += f'<KeySig><accidental>{key}</accidental></KeySig><TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>'
    if tempo:
        out += (f'<Tempo><tempo>{tempo / 60:.4f}</tempo><text><sym>metNoteQuarterUp</sym><font face="Edwin"></font>'
                f' = {tempo}</text></Tempo>')
    if part:
        out += f'<StaffText><text>{escape(part)}</text></StaffText>'
    beats = 1 if pickup else 4
    each = beats // len(chords)
    for text in chords:
        # '^Am' has notes high above the staff; 'Am|F' has F written above it, in brackets, as another choice
        high = text.startswith('^')
        text, _, other = text.lstrip('^').partition('|')
        root, rest, _ = chord(text)
        out += harmony(text) + (harmony(other, True) if other else '')
        third = -3 if rest.startswith('m') and not rest.startswith('maj') else 4
        out += ''.join(note(t, 'quarter', 24 if high else 0) for t in [root, root + third, root + 1, root][:each])
    attrs = ' len="1/4"' if pickup else ''
    return f'<Measure{attrs}>' + ('<irregular>1</irregular>' if pickup else '') + f'<voice>{out}</voice></Measure>'


PART = ('<Part id="1"><Staff id="1"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff>'
        '<trackName>Piano</trackName><Instrument id="piano"><longName>Piano</longName><trackName>Piano</trackName>'
        '<instrumentId>keyboard.piano</instrumentId><Channel><program value="0"/></Channel></Instrument></Part>')


def song(path, title, key, bars, german=False, pickup=None, parts=None, tempo=None, verses=None):
    measures = ''
    if pickup:
        measures += bar([pickup], key, first=True, pickup=True)
    for i, chords in enumerate(bars):
        measures += bar(chords, key, first=not pickup and not i, part=(parts or {}).get(i),
                        tempo=tempo if not i else None)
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
    box = ('<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="score_style.mss"/>'
           '<rootfile full-path="score.mscx"/></rootfiles></container>')
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('score.mscx', score)
        z.writestr('score_style.mss', style)
        z.writestr('META-INF/container.xml', box)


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
    'valg': ('Akkorder til valg', 0, [['C'], ['Am', '^F'], ['Dm7|F', 'G7'], ['C'], ['Em7b5', 'A7#5'], ['Ddim7'], ['Cmaj9'], ['C']], {}),
}


def main(out):
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    for name, (title, key, bars, more) in SONGS.items():
        song(out / f'{name}.mscz', title, key, bars, **more)
    return out


if __name__ == '__main__':
    print(main(sys.argv[1] if len(sys.argv) > 1 else 'testlater'))
