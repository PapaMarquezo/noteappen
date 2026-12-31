// The reckoning behind playing a song: chords, the order of the bars, the accompaniment and the count-in.
//   node kilde/test/test_spill.js
const assert = require('assert');
const S = require('../src/spill.js');

let n = 0;
const same = (name, got, want) => { n++; assert.deepStrictEqual(got, want, `${name}: ${JSON.stringify(got)}`); };

// chord names as they are written in MuseScore files and in PDFs
for (const [name, want] of [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['-', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['^', [0, 4, 7, 11]], ['^7', [0, 4, 7, 11]],
  ['Maj7', [0, 4, 7, 11]], ['M7', [0, 4, 7, 11]], ['t7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]], ['mi7', [0, 3, 7, 10]], ['m7b5', [0, 3, 6, 10]], ['0', [0, 3, 6, 10]],
  ['ø7', [0, 3, 6, 10]], ['o', [0, 3, 6]], ['dim', [0, 3, 6]], ['o7', [0, 3, 6, 9]], ['dim7', [0, 3, 6, 9]], ['aug', [0, 4, 8]], ['+7', [0, 4, 8, 10]],
  ['7#5', [0, 4, 8, 10]], ['7b5', [0, 4, 6, 10]], ['sus', [0, 5, 7]], ['sus4', [0, 5, 7]], ['sus2', [0, 2, 7]], ['7sus4', [0, 5, 7, 10]], ['7sus', [0, 5, 7, 10]],
  ['add9', [0, 4, 7, 14]], ['sus4add9', [0, 5, 7, 14]], ['2', [0, 4, 7, 14]], ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]], ['69', [0, 4, 7, 9, 14]], ['9', [0, 4, 7, 10, 14]],
  ['maj9', [0, 4, 7, 11, 14]], ['m9', [0, 3, 7, 10, 14]], ['11', [0, 4, 7, 10, 17]], ['13', [0, 4, 7, 10, 21]], ['7b9', [0, 4, 7, 10, 13]], ['7#9', [0, 4, 7, 10, 15]],
  ['7#11', [0, 4, 7, 10, 18]], ['7b13', [0, 4, 7, 10, 20]], ['m(maj7)', [0, 3, 7, 11]], ['5', [0, 7]],
  ['6/9', [0, 4, 7, 9, 14]], ['m6/9', [0, 3, 7, 9, 14]], ['m11', [0, 3, 7, 10, 17]], ['m13', [0, 3, 7, 10, 21]], ['m(maj9)', [0, 3, 7, 11, 14]], ['madd9', [0, 3, 7, 14]], ['7♯11', [0, 4, 7, 10, 18]], ['^9', [0, 4, 7, 11, 14]], ['m^9', [0, 3, 7, 11, 14]],
]) same(`akkorden «${name}»`, S.intervals(name), want);

// the order of the bars, from what a chord sheet says about them (bars counted from 0)
const chart = (count, more) => Array.from({ length: count }, (_, at) => ({ at, texts: [], voltas: [], ...more[at] }));
const said = (x, extra) => ({ texts: [{ x, ...extra }] });
const sign = name => ({ x: `<sym>${name}</sym>`, marker: true });
const order = (count, more) => S.playOrder(S.marksOf(chart(count, more), count));
const run = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

same('uten tegn', order(4, {}), run(0, 3));
same('repetisjon', order(4, { 1: { rs: true }, 2: { re: 2 } }), [0, 1, 2, 1, 2, 3]);
same('uten starttegn går den til begynnelsen', order(3, { 1: { re: 2 } }), [0, 1, 0, 1, 2]);
same('1. og 2. gang', order(5, { 1: { rs: true }, 3: { re: 2, voltas: [{ words: '1.', span: 1 }] }, 4: { voltas: [{ words: '2.', span: 1 }] } }),
  [0, 1, 2, 3, 1, 2, 4]);
same('«1.-2.» spilles to ganger før 3.', order(4, { 2: { re: 2, voltas: [{ words: '1.-2.', span: 1 }] }, 3: { voltas: [{ words: '3.', span: 1 }] } }),
  [0, 1, 2, 0, 1, 2, 0, 1, 3]);
same('D.C. al Fine', order(4, { 1: said('Fine'), 3: said('D.C. al Fine') }), [0, 1, 2, 3, 0, 1]);
// intro, segno og repetisjon, «To Coda», to slutter, D.S. al Coda og koda (som Winter Wonderland)
same('D.S. al Coda med to slutter', order(22, {
  4: { rs: true, texts: [sign('segno')] }, 10: said('To Coda', { jump: true }),
  11: { re: 2, voltas: [{ words: '1.', span: 1 }] }, 12: { voltas: [{ words: '2.', span: 1 }] },
  20: said('D.S. al Coda', { jump: true }), 21: { texts: [sign('coda')] },
}), [...run(0, 11), ...run(4, 10), ...run(12, 20), ...run(4, 10), 21]);
same('to kodategn uten «To Coda»', order(6, { 1: { texts: [sign('segno')] }, 2: { texts: [sign('coda')] }, 4: said('<sym>segno</sym> D.S. al Coda'), 5: { texts: [sign('coda')] } }),
  [0, 1, 2, 3, 4, 1, 2, 5]);

// the accompaniment: two bars in 4/4, a change in the middle of the second, then no chord
const C = { r: 14, n: '', b: null }, G7 = { r: 15, n: '7', b: null };
const sig = { n: 4, d: 4 };
const bars = [
  { len: 1920, sig, carry: null, chords: [{ pos: 0, ...C }] },
  { len: 1920, sig, carry: C, chords: [{ pos: 960, ...G7 }] },
  { len: 1920, sig, carry: G7, chords: [{ pos: 0, r: null, n: 'N.C.', b: null }] },
  { len: 1920, sig, carry: null, chords: [{ pos: 0, r: 14, n: '', b: 18 }] }, // C/E
  { len: 1920, sig, carry: null, chords: [{ pos: 0, ...C }] },
];
const a = S.arrange({ bars, order: [0, 1, 2, 3, 4] });
const at = (part, t) => a.events.filter(e => e.part === part && e.t === t).map(e => e.p);
same('bassen tar grunntonen', at('bass', 0), [36]);
same('og kvinten på tredje slag', at('bass', 960), [43]);
same('akkorden fortsetter til den skiftes', at('bass', 1920), [36]);
same('ny grunntone når akkorden skifter', at('bass', 2880), [43]);
same('piano: C-dur tett rundt enstrøken C', at('piano', 0), [55, 60, 64]);
same('«N.C.» er stille', [at('piano', 3840), at('bass', 3840)], [[], []]);
same('skråstrekakkord har sin basstone', at('bass', 5760), [40]);
same('trommene holder takten også uten akkord', a.events.some(e => e.part === 'drums' && e.t === 3840), true);
same('siste takt er en avslutning', [a.events.filter(e => e.part === 'drums' && e.t >= 7680).map(e => e.drum), at('bass', 7680)], [['crash', 'bass'], [36]]);
const up = S.arrange({ bars, order: [0, 1], semis: 2, melody: [{ t: 0, d: 480, p: 72, v: .6 }, { t: 9000, d: 480, p: 72, v: .6 }] });
same('toneart flytter bass og melodi, og melodi etter siste takt tas ikke med',
  up.events.filter(e => e.t === 0 && (e.part === 'bass' || e.part === 'melody')).map(e => e.p).concat(up.events.filter(e => e.part === 'melody').length), [38, 74, 1]);
// after a jump the chord written before the bar sounds, not the one just played
const jumped = S.arrange({ bars, order: [0, 1, 1, 4] });
same('etter et hopp gjelder akkorden som står før takta', jumped.events.filter(e => e.part === 'bass' && e.t === 3840).map(e => e.p), [36]);
const swung = S.arrange({ bars, order: [0, 1], feel: { style: 'shuffle', unit: 8 } });
same('swing: annenhver åttedel kommer sent', swung.events.filter(e => e.drum === 'hihat' && e.t < 960).map(e => e.t), [0, 320, 480, 800]);
// the feel: what the drums and the melody do with it
const feel = (style, unit, more = {}) => S.arrange({ bars, order: [0, 1], feel: { style, unit }, ...more });
const drums = (arr, drum) => arr.events.filter(e => e.drum === drum && e.t < 1920).map(e => e.t);
same('rett: ingenting kommer sent', drums(feel('straight', 8), 'hihat'), [0, 240, 480, 720, 960, 1200, 1440, 1680]);
same('swing spiller «ding, ding-ga» på ride-cymbalen, med foten på to og fire',
  [drums(feel('swing', 8), 'ride'), drums(feel('swing', 8), 'fot'), drums(feel('swing', 8), 'hihat')],
  [[0, 480, 792, 960, 1440, 1752], [480, 1440], []]);
same('shuffle har skarptromme på to og fire', drums(feel('shuffle', 8), 'skarp'), [480, 1440]);
same('16-deler gir 16-deler på hi-haten', drums(feel('straight', 16), 'hihat').slice(0, 5), [0, 120, 240, 360, 480]);
same('16-dels swing: bare annenhver 16-del kommer sent', drums(feel('swing', 16), 'hihat').slice(0, 5), [0, 144, 240, 384, 480]);
const run8 = [0, 240, 480, 600].map((t, i) => ({ t, d: i < 2 ? 240 : 120, p: 72, v: .5 }));
same('melodien følger med, og korte toner holder rekkefølgen', feel('shuffle', 8, { melody: run8 }).events.filter(e => e.part === 'melody').map(e => e.t), [0, 320, 480, 640]);
const six = { len: 1440, sig: { n: 6, d: 8 }, carry: null, chords: [{ pos: 0, ...C }] };
same('6/8 går allerede i treere, så den rører vi ikke', S.arrange({ bars: [six, six], order: [0, 1], feel: { style: 'shuffle', unit: 8 } })
  .events.filter(e => e.drum === 'hihat' && e.t < 1440).map(e => e.t), [0, 240, 480, 720, 960, 1200]);
const pick = S.arrange({ bars: [{ len: 240, sig, carry: null, chords: [] }, bars[0]], order: [0, 1], feel: { style: 'shuffle', unit: 8 }, melody: [{ t: 0, d: 240, p: 72, v: .5 }, { t: 240, d: 240, p: 74, v: .5 }] });
same('en opptakt på en åttedel er en sen åttedel', pick.events.filter(e => e.part === 'melody').map(e => [e.t, e.d]), [[80, 160], [240, 320]]);
same('feel leses av ordene i notene', ['Medium Swing', 'Shuffle ♩=96', '16-dels groove', 'Halftime shuffle', 'Rolig'].map(w => S.feelOf(w)).map(f => f.style + f.unit),
  ['swing8', 'shuffle8', 'straight16', 'shuffle16', 'straight8']);

const waltz = S.arrange({ bars: [{ len: 1440, sig: { n: 3, d: 4 }, carry: null, chords: [{ pos: 0, ...C }] }, { len: 1440, sig: { n: 3, d: 4 }, carry: C, chords: [] }], order: [0, 1] });
same('vals: bass på én, piano på alle tre', [waltz.events.filter(e => e.part === 'bass' && e.t < 1440).map(e => e.t),
  [...new Set(waltz.events.filter(e => e.part === 'piano' && e.t < 1440).map(e => e.t))]], [[0], [0, 480, 960]]);

same('opptelling i 4/4', S.countIn({ len: 1920, sig }).map(e => e.rel), [-1920, -1440, -960, -480]);
same('en firedels opptakt telles inn på plassen sin', S.countIn({ len: 480, sig }).map(e => e.rel), [-1440, -960, -480, 0]);
same('6/8 har to slag, så to takter telles', S.countIn({ len: 1440, sig: { n: 6, d: 8 } }).map(e => e.rel), [-2880, -2160, -1440, -720]);

const time = S.clock([{ t: 0, bpm: 120 }, { t: 960, bpm: 60 }]);
same('tempoendring', [time.sec(960), time.sec(1440), time.tick(2)], [1, 2, 1440]);

// a MIDI file as the engine writes it: a tempo, a note, and a drum hit that is left out
const bytes = new Uint8Array([77, 84, 104, 100, 0, 0, 0, 6, 0, 1, 0, 1, 1, 224, 77, 84, 114, 107, 0, 0, 0, 24,
  0, 255, 81, 3, 9, 39, 192, 0, 0x90, 60, 80, 0, 0x99, 38, 90, 0x83, 0x60, 0x90, 60, 0, 0, 255, 47, 0]);
same('MIDI leses', S.midiOf(bytes), { notes: [{ t: 0, d: 480, p: 60, v: 80 / 127 }], tempo: [{ t: 0, bpm: 100 }] });

// the MIDI file for Logic, read back: what stands in the other tracks than the notes, too
const read = data => {
  const tracks = [], text = new TextDecoder();
  let i = 14;
  while (i < data.length) {
    const end = i + 8 + data.slice(i + 4, i + 8).reduce((a, b) => a * 256 + b, 0), list = [];
    let j = i + 8, t = 0;
    const many = () => { let v = 0, b; do { b = data[j++]; v = v * 128 + (b & 127); } while (b & 128); return v; };
    while (j < end) {
      t += many();
      const status = data[j++];
      if (status === 255) {
        const kind = data[j++], len = many(), d = data.slice(j, j + len);
        j += len;
        if (kind === 3) list.push([t, 'navn', text.decode(d)]);
        if (kind === 6) list.push([t, 'merke', text.decode(d)]);
        if (kind === 0x51) list.push([t, 'tempo', Math.round(6e7 / (d[0] * 65536 + d[1] * 256 + d[2]))]);
        if (kind === 0x58) list.push([t, 'takt', d[0] + '/' + 2 ** d[1]]);
        if (kind === 0x59) list.push([t, 'toneart', (d[0] << 24 >> 24) + (d[1] ? 'm' : '')]);
      } else {
        const a = data[j++], b = (status & 240) === 0xc0 ? 0 : data[j++];
        if ((status & 240) === 0x90) list.push([t, 'på', a]);
        if ((status & 240) === 0x80) list.push([t, 'av', a]);
      }
    }
    tracks.push(list);
    i = end;
  }
  return tracks;
};
const only = (track, what) => track.filter(e => e[1] === what).map(e => [e[0], e[2]]);
const struck = (track, at) => track.filter(e => e[1] === 'på' && e[0] === at).map(e => e[2]).sort((a, b) => a - b);
const full = (more = {}) => ({ len: 1920, sig: { n: 4, d: 4 }, carry: null, chords: [], ...more });
const G = { r: 15, n: '7' }, F = { r: 13, n: '' };
const song = [
  full({ len: 480, labels: ['INTRO'] }),                                              // an upbeat
  full({ chords: [{ pos: 0, ...C }, { pos: 960, ...G }], labels: ['VERS'] }),
  full({ carry: G, chords: [{ pos: 960, b: 19, n: '' }] }),                           // the same chord over a new bass note
  full({ carry: G, chords: [{ pos: 0, n: 'N.C.' }, { pos: 960, ...F }] }),
];
const file = S.midiFile({ bars: song, order: [0, 1, 2, 3, 1], tempo: [{ t: 0, bpm: 100 }, { t: 2400, bpm: 80 }],
  fifths: -3, minor: true, title: 'Prøve',
  melody: [{ t: 0, d: 960, p: 60, v: .5 }, { t: 480, d: 480, p: 60, v: 1 }, { t: 480, d: 240, p: 60, v: 1 }, { t: 99999, d: 1, p: 1, v: 1 }] });
const [first, chords, tune] = read(file);
same('tre spor', [read(file).length, file[11], only(first, 'navn'), only(chords, 'navn'), only(tune, 'navn')],
  [3, 3, [[0, 'Prøve']], [[0, 'Akkorder']], [[0, 'Melodi']]]);
same('opptakten ligger sist i en tom takt', only(first, 'merke'), [[1440, 'INTRO'], [1920, 'VERS'], [7680, 'VERS']]);
same('tempo, taktart og toneart', [only(first, 'tempo'), only(first, 'takt'), only(first, 'toneart')],
  [[[0, 100], [3840, 80]], [[0, '4/4']], [[0, '-3m']]]);
same('akkorden med bassen nederst', [struck(chords, 1920), struck(chords, 2880)], [[36, 48, 52, 55], [43, 55, 59, 62, 65]]);
same('akkorden holder til neste takt', struck(chords, 3840), [43, 55, 59, 62, 65]);
same('ny basstone under samme akkord', struck(chords, 4800), [47, 55, 59, 62, 65]);
same('N.C. er stille', [struck(chords, 5760), struck(chords, 6720)], [[], [41, 53, 57, 60]]);
same('etter repetisjonen gjelder det som står i takta', struck(chords, 7680), [36, 48, 52, 55]);
same('to toner i samme høyde ligger ikke oppå hverandre', tune.filter(e => e[1] === 'på' || e[1] === 'av').map(e => [e[0], e[1]]),
  [[1440, 'på'], [1920, 'av'], [1920, 'på'], [2400, 'av']]);
const higher = read(S.midiFile({ bars: song, order: [1], semis: 2, rate: 1.5, tempo: [{ t: 0, bpm: 100 }] }));
same('i en annen toneart, fortere og uten melodi', [higher.length, struck(higher[1], 0), only(higher[0], 'tempo')], [2, [38, 50, 54, 57], [[0, 150]]]);
// a bar that is not of the length of the time signature gets its own, so that the next one starts on a bar line
const odd = read(S.midiFile({ bars: [full(), full({ len: 960 }), full()], order: [0, 1, 2] }));
same('en kort takt midt i får sin egen taktart', only(odd[0], 'takt'), [[0, '4/4'], [1920, '2/4'], [2880, '4/4']]);
const halves = read(S.midiFile({ bars: [full(), full({ len: 1440 }), full({ len: 480 }), full()], order: [0, 1, 2, 3] }));
same('to halve som blir en hel takt teller som en', only(halves[0], 'takt'), [[0, '4/4']]);
same('notene leses også av appen selv', S.midiOf(file).notes.length, 2 + 4 + 5 + 5 + 5 + 4 + 4 + 5);

// a new feel or key while it plays comes in on the next beat
const clocked = S.clock([{ t: 0, bpm: 120 }]), twice = { bars: [{ t: 0, len: 1920, beat: 480 }, { t: 1920, len: 1920, beat: 480 }] };
same('neste slag fra der lyden er sendt', [S.beatAfter(twice, 0, clocked, 0), S.beatAfter(twice, 0, clocked, .6), S.beatAfter(twice, 0, clocked, 2.1),
  S.beatAfter(twice, 1, clocked, 0), S.beatAfter(twice, 0, clocked, 9)], [0, 1, 2.5, 2, Infinity]);
const ev = (s, x, name, more) => ({ s, x, name, ...more }), names = l => l.map(e => e.name + '@' + e.s);
const old = [ev(0, 2, 'a'), ev(.5, .7, 'b'), ev(.75, .9, 'c'), ev(1, 1.2, 'd'), ev(1.5, 1.7, 'e'), ev(1.5, 1.6, 'klikk', { part: 'count' })];
const fresh = [ev(0, 2, 'A'), ev(.5, .7, 'B'), ev(1, 1.2, 'D'), ev(1.5, 1.7, 'E')];
same('det gamle fram til slaget, det nye derfra, og tellingen blir', names(S.spliced(old, 2, fresh, 1)),
  ['a@0', 'b@0.5', 'c@0.75', 'D@1', 'klikk@1.5', 'E@1.5']);
same('i en ny toneart slås det som holdes over slaget an på nytt', names(S.spliced(old, 2, fresh, 1, true)),
  ['a@0', 'b@0.5', 'c@0.75', 'A@1', 'D@1', 'klikk@1.5', 'E@1.5']);

// the metronome: on the beats, or with the eighths or sixteenths between them; highest on the first beat of a bar
const clicks = (bars, click, more) => S.arrange({ bars, order: bars.map((b, i) => i), click, ...more }).events
  .filter(e => e.part === 'click').map(e => [e.t, { 'klikk-1': '1', klikk: 'slag', 'klikk-u': 'u' }[e.drum]]);
const bar = (len, n, d) => ({ len, sig: { n, d }, carry: null, chords: [] });
same('uten metronom er det ingen klikk', clicks([bar(1920, 4, 4)], 0), []);
same('klikk på firedelene', clicks([bar(1920, 4, 4)], 4), [[0, '1'], [480, 'slag'], [960, 'slag'], [1440, 'slag']]);
same('klikk på åttendelene', clicks([bar(960, 2, 4)], 8), [[0, '1'], [240, 'u'], [480, 'slag'], [720, 'u']]);
same('klikk på sekstendelene', clicks([bar(480, 1, 4)], 16), [[0, '1'], [120, 'u'], [240, 'u'], [360, 'u']]);
same('6/8 telles i punkterte firedeler, og deles i åttendeler', [clicks([bar(1440, 6, 8)], 4), clicks([bar(1440, 6, 8)], 8).length],
  [[[0, '1'], [720, 'slag']], 6]);
same('en opptakt er slutten av en takt', clicks([bar(720, 4, 4), bar(1920, 4, 4)], 4).slice(0, 3), [[240, 'slag'], [720, '1'], [1200, 'slag']]);
same('klikket svinger med', clicks([bar(960, 2, 4)], 8, { feel: { style: 'swing', unit: 8 } }).map(e => e[0]), [0, 312, 480, 792]);

same('metronomen alene svinger og shuffler på underdelingene, straight gjør det ikke', ['swing', 'shuffle', 'straight']
  .map(style => +S.clickAt(1, 2, S.meterOf({ n: 4, d: 4 }), { style, unit: 8 }).toFixed(2)), [0.65, 0.67, 0.5]);
same('6/8 har ingen feel', S.clickAt(1, 3, S.meterOf({ n: 6, d: 8 }), { style: 'swing', unit: 8 }), 1 / 3);
same('metronomen teller slagene i takta', [[4, 4], [3, 4], [2, 4], [6, 8], [12, 8], [2, 2], [3, 8]]
  .map(([n, d]) => S.meterOf({ n, d }).beats), [4, 3, 2, 2, 4, 4, 3]);
same('og i 6/8 er slaget en punktert firedel', [S.meterOf({ n: 6, d: 8 }).main, S.meterOf({ n: 4, d: 4 }).main], [720, 480]);

// a chord written on a sixteenth is struck there
const sixteenth = S.arrange({ bars: [{ len: 1920, sig, carry: null, chords: [{ pos: 0, ...C }, { pos: 840, ...G7 }] }], order: [0] });
for (const part of ['piano', 'bass']) same(`${part} slår til på 16-delen`, [...new Set(sixteenth.events.filter(e => e.part === part).map(e => e.t))], [0, 840]);

// the crash comes on the last chord or note of the song, not on the first beat of the last bar
const ends = (bars, melody) => S.arrange({ bars, order: bars.map((b, i) => i), melody }).events.filter(e => e.drum === 'crash').map(e => e.t);
const plain = { len: 1920, sig, carry: null, chords: [{ pos: 0, ...C }] };
same('crash på siste akkord', ends([plain, { len: 1920, sig, carry: C, chords: [{ pos: 960, ...G7 }] }], []), [2880]);
same('crash på siste tone', ends([plain, plain], [{ t: 0, d: 480, p: 60, v: .6 }, { t: 3360, d: 480, p: 60, v: .6 }]), [3360]);
same('crash der siste tone begynner når den holdes inn i siste takt', ends([plain, { len: 1920, sig, carry: C, chords: [] }], [{ t: 960, d: 2880, p: 60, v: .6 }]), [960]);
same('crash på slag én når siste akkord står der', ends([plain, plain], []), [1920]);

// every sound the player asks for is in lyd/
const fs = require('fs'), path = require('path');
same('alle lydfilene finnes', S.files().filter(f => !fs.existsSync(path.join(__dirname, '../../lyd', f + '.mp3'))), []);

console.log(`Alt gikk bra (${n} prøver).`);
