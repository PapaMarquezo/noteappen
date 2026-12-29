// The chart written in the app: what the buttons do, and the file the chart is made into.
//   node kilde/test/test_skjema.js
const assert = require('assert');
const S = require('../src/skjema.js');

let n = 0;
const same = (name, got, want) => { n++; assert.deepStrictEqual(got, want, `${name}: ${JSON.stringify(got)}`); };

// a new chart, past the form
const start = more => {
  const a = new S.Arket(S.fresh(), {});
  a.set(Object.assign({ title: 'Prøve' }, more));
  a.renderVals().create();
  return a;
};
const pad = (a, name) => {
  const p = a.renderVals().pads.find(x => x.label === name);
  assert(p, `ingen knapp ${name}: ${a.renderVals().pads.map(x => x.label)}`);
  p.pick();
};
const write = (a, ...names) => names.forEach(x => pad(a, x));
const made = a => S.build(S.trim(a.d()), 'H');
const chords = bar => bar.chords.map(c => `${c.at}:${c.parts.r ?? ''}${c.parts.n}`);
// the names of the chords on the sheet, bar for bar
const names = a => a.renderVals().lines.filter(l => !l.isRefs).flatMap(l => l.bars.filter(b => b.label !== 'Neste takt').map(b => b.slots.map(s => s.text).join(' ')));

// an empty chart is not kept, and the empty bars at the end go
same('tomt skjema', S.isEmpty(S.trim(start({ title: '' }).d())), true);
same('bare tittel', S.isEmpty(S.trim(start().d())), false);
let a = start();
write(a, 'C', 'F');
a.change(parts => a.newPart(parts, { p: a.d().cur.p, b: parts[a.d().cur.p].bars.length }, 'Refreng'), '');
same('en del uten akkorder på slutten tas bort', S.trim(a.d()).parts.map(p => [p.name, p.bars.length]), [['', 2]]);

// chords as MuseScore keeps them: the root as a place on the circle of fifths
a = start({ key: -1 });
write(a, 'F', 'Dm', 'Gm');
a.plus();
write(a, 'C', 'B♭');
let { data } = made(a);
same('F-dur', data.bars.map(chords), [['0:13'], ['0:16m'], ['0:15m', '960:14'], ['0:12']]);
same('siste takt får sluttstrek', data.bars.map(b => b.fin), [false, false, false, true]);
same('tittelen', data.title, 'Prøve');

// a new key moves the chords, and the pads follow
a = start();
write(a, 'C', 'F', 'G');
a.set({ key: 2 });
a.set({ key: -5, minor: false });
same('aldri doble fortegn', made(a).data.bars.flatMap(chords).every(c => !/##|bb/.test(c)), true);

// a tie goes into the next bar with its chord
a = start();
write(a, 'C');
a.plus();
write(a, 'F');
a.renderVals().bindOver();
let out = made(a);
same('bundet takt får akkorden', names(a).slice(0, 2), ['C F', 'F']);
same('rytmen har buen i begge ender', out.data.bars.map(b => b.rhythm && b.rhythm.map(r => [r.type, !!r.to, !!r.from])),
  [[['half', false, false], ['half', true, false]], [['whole', false, true]]]);

// a pause is a rest and no chord; N.C. is written
a = start();
write(a, 'C');
a.pause();
a.noChord();
out = made(a);
same('pause', [out.shape.pauses, out.shape.silent], [{ 1: [0] }, [1]]);
same('N.C.', chords(out.data.bars[2]), ['0:N.C.']);

// a part that is repeated is written out in the file, in the key of the place, and is «Gjenta:» on the sheet
const vers = () => {
  const x = start();
  x.change(parts => x.newPart(parts, { p: 0, b: 0 }, 'Vers'), '');
  write(x, 'C', 'G');
  x.change(parts => x.newPart(parts, { p: x.d().cur.p, b: parts[x.d().cur.p].bars.length }, 'Refreng'), '');
  write(x, 'F');
  return x;
};
a = vers();
a.addRef('Vers');
a.d().parts.find(p => p.ref).times = 2;
out = made(a);
same('gjentakelsen i fila', out.shape.copies.map(c => [c.name, c.times, c.src, c.end - c.start + 1]), [['Vers', 2, 0, 2]]);
same('med repetisjonstegn', out.data.bars.slice(out.shape.copies[0].start).map(b => [b.rs, b.re]), [[true, 0], [false, 2]]);

// a new key asked for on the empty bar in front of the repeat goes with the repeat, which is then written out
a = vers();
a.newKey({ p: a.d().cur.p, b: 1 }, { key: 2, minor: false }, false);
a.addRef('Vers');
same('ingen tom takt blir liggende', S.trim(a.d()).parts.map(p => [p.ref || p.name, p.bars.length]), [['Vers', 2], ['Refreng', 1], ['Vers', 2]]);
out = made(a);
same('skrevet ut i ny toneart', out.data.bars.map(chords), [['0:14'], ['0:15'], ['0:13'], ['0:16'], ['0:17']]);
same('med tonearten der den begynner', out.shape.keys, { 3: false });

// a new key with nothing after it is not kept
a = start();
write(a, 'C');
a.newKey({ p: 0, b: 1 }, { key: 2, minor: false }, false);
same('toneart uten noe etter seg', S.trim(a.d()).parts.map(p => p.bars.length), [1]);

// tempo and feel stand over the first bar; «Straight» is not written
a = start({ tempo: 120, feel: 'Swing', sub: 8 });
write(a, 'C');
same('tempo og feel', made(a).data.bars[0].texts.map(t => [t.kind, t.bpm, t.raw]), [['tempo', 120, '<sym>metNoteQuarterUp</sym> = 120   Swing 8ths']]);
a.set({ tempo: 0, feel: 'Straight' });
same('uten', made(a).data.bars[0].texts, []);
a = start({ meter: '6/8', tempo: 60 });
write(a, 'C');
same('6/8 teller punkterte', made(a).data.bars[0].texts[0].bpm, 90);
same('takta er seks åttedeler', made(a).data.bars[0].len, 1440);

// jazz writes the signs, standard the words
a = start({ look: 'jazz' });
write(a, 'C');
a.renderVals().mods.find(m => /^(maj7|△7)$/.test(m.label)).pick();
same('△7 i jazz', chords(made(a).data.bars[0]), ['0:14^7']);

// H or B is as the settings say
a = new S.Arket(S.fresh(), { hb: 'B' });
a.set({ title: 'x', key: 1 });
a.renderVals().create();
same('B når innstillingen sier B', a.renderVals().pads.some(p => p.label === 'Bm'), true);

// a chart that was kept is gone on with at its last bar
a = start();
write(a, 'C', 'F', 'G');
const back = S.resume(JSON.parse(JSON.stringify(S.kept(a.d()))));
same('utkastet', [back.screen, back.cur.b, back.parts[0].bars.length], ['edit', 2, 3]);
same('det som lagres har bare skjemaet', Object.keys(S.kept(a.d())).includes('hist'), false);

// ♭, ♯, Dur/Moll and the bass: secondary dominants can be written, and are spelled as chosen
const bass = (x, name) => { x.renderVals().modify; x.modify('/'); const k = x.renderVals().bassKeys.find(b => b.label === name); assert(k, `ingen bass ${name}`); k.pick(); };
const mods = x => x.renderVals();
a = start();
write(a, 'Dm');
mods(a).toMajor();
same('Dm blir D', names(a)[0], 'D');
bass(a, 'F♯');
same('D/F♯', names(a)[0], 'D/F♯');
out = made(a);
same('D/F♯ i fila', [out.data.bars[0].chords[0].parts.r, out.data.bars[0].chords[0].parts.b], [16, 20]);
a.set({ key: -1 });
same('flyttet til F: G/H', names(a)[0], 'G/H');
a.set({ key: -3 });
same('flyttet til E♭: F/A', names(a)[0], 'F/A');
a.set({ key: 0 });
mods(a).toMinor();
same('tilbake til moll med samme bass', names(a)[0], 'Dm/F♯');
a.modify('/'); mods(a).noBass();
same('uten bass', [names(a)[0], a.d().bass], ['Dm', false]);
a = start();
write(a, 'C');
same('C kan heves, ikke senkes til C♭', [!!a.shifted(1), !!a.shifted(-1)], [true, false]);
mods(a).sharp();
same('C♯', names(a)[0], 'C♯');
mods(a).sharp();
same('aldri C dobbeltkryss', names(a)[0], 'C♯');
write(a, 'Em');
mods(a).flat();
same('E♭m, ikke D♯m', names(a)[1], 'E♭m');
write(a, 'G');
a.modify('sus4');
same('sus er verken dur eller moll', a.modeOf('sus4'), '');
mods(a).toMajor();
same('Dur tar bort sus', names(a)[2], 'G');
a = start();
write(a, 'C');
a.modify('/');
same('akkordens egne toner er merket', a.renderVals().bassKeys.filter(k => k.ord).map(k => k.label + ' ' + k.ord).sort(), ['E ters', 'G kvint']);

// a new key keeps the sound and the spelling
a = start();
write(a, 'Dm'); mods(a).toMajor(); bass(a, 'F♯');
a.newKey({ p: 0, b: 0 }, { key: -1, minor: false }, false);
same('D/F♯ står i ny toneart', names(a)[0], 'D/F♯');

// after «Bind over», «+ Samme takt» adds in the bar the chord was tied into
a = start();
write(a, 'C'); a.plus(); write(a, 'F');
a.bindOver();
a.plus();
write(a, 'G');
same('bindebuen blir, og G kommer etter F', [names(a).slice(0, 2), !!a.d().parts[0].bars[0].tie], [['C F', 'F G'], true]);

// an empty place for a chord goes when you go on, and is not saved
a = start();
write(a, 'C', 'F');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.plus();
same('plass til en til', a.d().parts[0].bars[0].c.length, 2);
a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false });
same('tom plass tas bort', a.d().parts[0].bars[0].c.length, 1);
a.plus();
same('og tas ikke med i fila', S.trim(a.d()).parts[0].bars.map(x => x.c.length), [1, 1]);

// the composer goes into the file, and nothing does when it is blank
a = start({ composer: 'Ola Nordmann ' });
write(a, 'C');
same('komponist', made(a).data.composer, 'Ola Nordmann');
same('komponisten lagres', S.kept(a.d()).composer, 'Ola Nordmann ');
a = start();
write(a, 'C');
same('blank komponist', made(a).data.composer, '');

console.log(`Alt gikk bra (${n} prøver).`);
