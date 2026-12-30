#!/usr/bin/env python3
"""Lager eksempellåtene til testadressen: gamle, frie melodier, skrevet inn her. Ingen av eierens egne låter.

bygg.py --test kaller main(), som skriver låtene og lista over dem til test/demo/.
"""
import json
import pathlib
import shutil
import zipfile
from xml.sax.saxutils import escape

HERE = pathlib.Path(__file__).resolve().parent
# the place of a note on the circle of fifths, as MuseScore numbers it, and its half tones above C
TPC = {'F': 13, 'C': 14, 'G': 15, 'D': 16, 'A': 17, 'E': 18, 'B': 19}
STEP = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
# lengths in sixteenths
LENGTH = {'1': (16, 'whole'), '2': (8, 'half'), '4': (4, 'quarter'), '8': (2, 'eighth'), '16': (1, '16th')}


def tpc(name):
    return TPC[name[0]] + 7 * (name.count('#') - name[1:].count('b'))


def harmony(text):
    """'Bb7/D' -> the chord symbol"""
    head, _, bass = text.partition('/')
    n = 2 if len(head) > 1 and head[1] in '#b' else 1
    return (f'<Harmony><root>{tpc(head[:n])}</root>' + (f'<name>{escape(head[n:])}</name>' if head[n:] else '')
            + (f'<base>{tpc(bass)}</base>' if bass else '') + '</Harmony>')


def element(token):
    """'g4' 'bb8' "c'2." 'r4' 'g,2' -> (XML, sixteenths, is a note). Middle C is c, an octave up c'."""
    octave = token.count("'") - token.count(',')
    token = token.replace("'", '').replace(',', '')
    name = token.rstrip('.0123456789')
    dotted = token.endswith('.')
    length, kind = LENGTH[token[len(name):].rstrip('.')]
    body = ('<dots>1</dots>' if dotted else '') + f'<durationType>{kind}</durationType>'
    if dotted:
        length = length * 3 // 2
    if name == 'r':
        return f'<Rest>{body}</Rest>', length, False
    letter, sign = name[0].upper(), name[1:]
    pitch = 60 + 12 * octave + STEP[letter] + sign.count('#') - sign.count('b')
    return f'<Chord>{body}<Note><pitch>{pitch}</pitch><tpc>{tpc(letter + sign)}</tpc></Note></Chord>', length, True


def measure(text, full, first='', syllables=None, number=0):
    """'[F] f4 g4 [C7] a2' -> a bar; full is the bar's length in sixteenths, None for a pickup"""
    voice, at = first, 0
    for token in text.split():
        if token.startswith('['):
            voice += harmony(token[1:-1])
            continue
        xml, length, is_note = element(token)
        if is_note and syllables is not None:
            if not syllables:
                raise ValueError(f'takt {number}: flere noter enn stavelser')
            word = syllables.pop(0)
            if word:
                part, kind = word
                xml = xml.replace('<Note>', f'<Lyrics><syllabic>{kind}</syllabic><text>{escape(part)}</text></Lyrics><Note>')
        voice += xml
        at += length
    if full and at != full:
        raise ValueError(f'takt {number}: {at} sekstendeler, skulle vært {full}: {text}')
    attrs = '' if full else f' len="{at}/16"'
    return f'<Measure{attrs}>' + ('' if full else '<irregular>1</irregular>') + f'<voice>{voice}</voice></Measure>'


def words(line):
    """'A-ma-zing-_ grace' -> one entry per note: (syllable, place in the word), or None for a note without one"""
    out = []
    for word in line.split():
        if word == '_':
            out.append(None)
            continue
        parts = word.split('-')
        sung = [p for p in parts if p != '_']
        i = 0
        for part in parts:
            if part == '_':
                out.append(None)
                continue
            kind = 'single' if len(sung) == 1 else 'begin' if not i else 'end' if i == len(sung) - 1 else 'middle'
            out.append((part, kind))
            i += 1
    return out


PART = ('<Part id="1"><Staff id="1"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff>'
        '<trackName>Piano</trackName><Instrument id="piano"><longName>Piano</longName><trackName>Piano</trackName>'
        '<instrumentId>keyboard.piano</instrumentId><Channel><program value="0"/></Channel></Instrument></Part>')


def score(path, title, composer, key, meter, bars, pickup=None, tempo=None, feel=None, marks=None, lyrics=None):
    n, d = map(int, meter.split('/'))
    full = n * 16 // d
    start = f'<KeySig><accidental>{key}</accidental></KeySig><TimeSig><sigN>{n}</sigN><sigD>{d}</sigD></TimeSig>'
    if tempo:
        start += (f'<Tempo><tempo>{tempo / 60:.4f}</tempo><text><sym>metNoteQuarterUp</sym><font face="Edwin"></font>'
                  f' = {tempo}</text></Tempo>')
    if feel:
        start += f'<StaffText><text>{feel}</text></StaffText>'
    syllables = words(lyrics) if lyrics else None
    out = measure(pickup, None, start, syllables) if pickup else ''
    for i, text in enumerate(bars):
        first = start if not pickup and not i else ''
        if marks and i in marks:
            first += f'<RehearsalMark><text>{marks[i]}</text></RehearsalMark>'
        out += measure(text, full, first, syllables, i + 1)
    if syllables:
        raise ValueError(f'{title}: {len(syllables)} stavelser til overs')
    head = ''.join(f'<Text><style>{s}</style><text>{escape(t)}</text></Text>'
                   for s, t in [('title', title), ('composer', composer)])
    xml = ('<?xml version="1.0" encoding="UTF-8"?><museScore version="4.00"><Score><Division>480</Division>'
           f'<metaTag name="workTitle">{escape(title)}</metaTag><metaTag name="composer">{escape(composer)}</metaTag>'
           f'{PART}<Staff id="1"><VBox><height>10</height>{head}</VBox>{out}</Staff></Score></museScore>')
    style = '<?xml version="1.0" encoding="UTF-8"?><museScore version="4.00"><Style><Spatium>2.3</Spatium></Style></museScore>'
    box = ('<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="score_style.mss"/>'
           '<rootfile full-path="score.mscx"/></rootfiles></container>')
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, data in [('score.mscx', xml), ('score_style.mss', style), ('META-INF/container.xml', box)]:
            z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), data, compress_type=zipfile.ZIP_DEFLATED)


ODE = ['[C] e4 e4 f4 g4', '[G7] g4 f4 e4 d4', '[C] c4 c4 d4 e4', '[G] e4. d8 d2',
       '[C] e4 e4 f4 g4', '[G7] g4 f4 e4 d4', '[C] c4 c4 d4 e4', '[G7] d4. c8 [C] c2']

SONGS = {
    'amazing-grace': dict(
        title='Amazing Grace', composer='Trad.', key=1, meter='3/4', tempo=84, pickup='d4',
        bars=['[G] g2 b8 g8', '[G] b2 a4', '[C] g2 e4', '[G] d2 d4', '[G] g2 b8 g8', '[Em] b2 a4', "[D] d'2.", "d'2 b4",
              "[G] d'4. b8 d'8 b8", '[G] g2 d4', '[C] e4. g8 g8 e8', '[G] d2 d4', '[Em] g2 b8 g8', '[D7] b2 a4', '[G] g2.'],
        lyrics='A-ma-zing-_ grace, how sweet the sound that saved _ a wretch like me. _ I once _ was _ lost, but '
               'now _ am _ found, was blind, _ but now I see.'),
    'bjelleklang': dict(
        title='Bjelleklang', composer='J. Pierpont', key=1, meter='4/4', tempo=112, marks={0: 'Refreng'},
        bars=['[G] b4 b4 b2', 'b4 b4 b2', "b4 d'4 g4. a8", 'b1', "[C] c'4 c'4 c'4. c'8", "[G] c'4 b4 b4 b8 b8",
              '[A7] b4 a4 a4 b4', "[D7] a2 d'2", '[G] b4 b4 b2', 'b4 b4 b2', "b4 d'4 g4. a8", 'b1',
              "[C] c'4 c'4 c'4. c'8", "[G] c'4 b4 b4 b8 b8", "[D7] d'4 d'4 c'4 a4", '[G] g1']),
    'blink': dict(
        title='Blink, blink, lille stjerne', composer='Trad.', key=0, meter='4/4', tempo=96,
        bars=['[C] c4 c4 g4 g4', '[F] a4 a4 [C] g2', '[F] f4 f4 [C] e4 e4', '[G] d4 d4 [C] c2',
              '[C] g4 g4 [F] f4 f4', '[C] e4 e4 [G] d2', '[C] g4 g4 [F] f4 f4', '[C] e4 e4 [G] d2',
              '[C] c4 c4 g4 g4', '[F] a4 a4 [C] g2', '[F] f4 f4 [C] e4 e4', '[G] d4 d4 [C] c2']),
    'fader-jakob': dict(
        title='Fader Jakob', composer='Trad.', key=-1, meter='4/4', tempo=108,
        bars=['[F] f4 g4 a4 f4', 'f4 g4 a4 f4', "[F] a4 bb4 c'2", "a4 bb4 c'2",
              "[F] c'8 d'8 c'8 bb8 a4 f4", "c'8 d'8 c'8 bb8 a4 f4", '[F] f4 [C7] c4 [F] f2', 'f4 [C7] c4 [F] f2'],
        lyrics='Fa-der Ja-kob, Fa-der Ja-kob, so-ver du, so-ver du? Hø-rer du ei klok-ken? Hø-rer du ei klok-ken? '
               'Ding, dang, dong. Ding, dang, dong.'),
    'lisa': dict(
        title='Lisa gikk til skolen', composer='Trad.', key=0, meter='4/4', tempo=104,
        bars=['[C] c4 d4 e4 f4', 'g2 g2', '[F] a4 a4 a4 a4', '[C] g1', '[F] f4 f4 f4 f4', '[C] e2 e2',
              '[G7] d4 d4 d4 d4', '[C] c1']),
    'ode': dict(
        title='Ode til gleden', composer='L. van Beethoven', key=0, meter='4/4', tempo=108,
        marks={0: 'A', 8: 'B', 12: 'A'},
        bars=ODE + ['[G] d4 d4 e4 c4', '[G] d4 e8 f8 [C] e4 c4', '[G] d4 e8 f8 [C] e4 d4', '[C] c4 [D7] d4 [G] g,2']
        + ODE[4:]),
    'stille-natt': dict(
        title='Stille natt', composer='F. Gruber', key=0, meter='6/8', tempo=52,
        bars=['[C] g8. a16 g8 e4.', 'g8. a16 g8 e4.', "[G7] d'4 d'8 b4.", "[C] c'4 c'8 g4.",
              "[F] a4 a8 c'8. b16 a8", '[C] g8. a16 g8 e4.', "[F] a4 a8 c'8. b16 a8", '[C] g8. a16 g8 e4.',
              "[G7] d'4 d'8 f'8. d'16 b8", "[C] c'4. e'4.", "[C] c'8 g8 e8 [G7] g8. f16 d8", '[C] c4. r4.'],
        lyrics='Stil-_-le Nacht! Hei-li-ge Nacht! Al-les schläft, ein-sam wacht nur das trau-te hoch-hei-li-ge '
               'Paar. Hol-der Kna-be im lo-cki-gen Haar, schlaf in himm-li-scher Ruh! _ schlaf in himm-_-li-scher Ruh!'),
    'saints': dict(
        title='When the Saints', composer='Trad.', key=0, meter='4/4', tempo=132, feel='Swing', pickup='c4 e4 f4',
        bars=['[C] g1', 'r4 c4 e4 f4', 'g1', 'r4 c4 e4 f4', 'g2 e2', 'c2 e2', '[G7] d1', 'r4 e4 e4 d4',
              '[C] c2. c4', 'e2 g4 g4', '[F] f1', 'r4 r4 e4 f4', '[C] g2 e2', '[G7] c2 d2', '[C] c1']),
}

# what the lists hold the first time: the key of one song is changed in a setlist, to be seen there
SETLISTS = [
    {'name': 'Jul', 'songs': [['Stille natt', None], ['Bjelleklang', None]]},
    {'name': 'Spilling fredag', 'songs': [['When the Saints', None], ['Ode til gleden', None], ['Blues i F', None],
                                          ['Amazing Grace', -1], ['Fader Jakob', None]]},
]


def main(out):
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    for name, song in SONGS.items():
        score(out / f'{name}.mscz', **song)
    shutil.copyfile(HERE / 'blues.json', out / 'blues.json')
    (out / 'demo.json').write_text(json.dumps(
        {'songs': [{'file': f'{name}.mscz', 'title': song['title']} for name, song in SONGS.items()],
         'charts': ['blues.json'], 'setlists': SETLISTS}, ensure_ascii=False) + '\n')
    return out


if __name__ == '__main__':
    import sys
    print(main(sys.argv[1] if len(sys.argv) > 1 else 'demo'))
