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
const swung = S.arrange({ bars, order: [0, 1], swing: true });
same('swing: annenhver åttedel kommer sent', swung.events.filter(e => e.drum === 'hihat' && e.t < 960).map(e => e.t), [0, 320, 480, 800]);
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

// every sound the player asks for is in lyd/
const fs = require('fs'), path = require('path');
same('alle lydfilene finnes', S.files().filter(f => !fs.existsSync(path.join(__dirname, '../../lyd', f + '.mp3'))), []);

console.log(`Alt gikk bra (${n} prøver).`);
