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
// one more chord in the same bar: a tap on the empty beat where it usually goes
const onBeat = a => {
  const d = a.d(), bar = d.parts[d.cur.p].bars[d.cur.b], last = a.places(bar).at(-1);
  const usual = a.places(Object.assign({}, bar, { c: bar.c.concat(null), at: undefined })).at(-1);
  a.pickSlot(usual > last ? usual : last + 1);
};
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
onBeat(a);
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
onBeat(a);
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
a.renderVals().endings.find(m => /^(maj7|△7)$/.test(m.label)).pick();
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

// sharps and flats, major and minor, and the bass: secondary dominants can be written, and are spelled as chosen
const bass = (x, name) => { x.renderVals().modify; x.modify('/'); const k = x.renderVals().bassKeys.find(b => b.label === name); assert(k, `ingen bass ${name}`); k.pick(); };
const mods = x => x.renderVals();
a = start();
write(a, 'Dm');
a.mode('dur');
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
a.mode('moll');
same('tilbake til moll med samme bass', names(a)[0], 'Dm/F♯');
a.modify('/'); mods(a).noBass();
same('uten bass', [names(a)[0], a.d().bass], ['Dm', false]);
a = start();
write(a, 'C');
same('C kan heves, ikke senkes til C♭', [!!a.shifted(1), !!a.shifted(-1)], [true, false]);
a.accidental(1);
same('C♯', names(a)[0], 'C♯');
a.accidental(1);
same('aldri C dobbeltkryss', names(a)[0], 'C♯');
write(a, 'Em');
a.accidental(-1);
same('E♭m, ikke D♯m', names(a)[1], 'E♭m');
write(a, 'G');
a.modify('sus4');
same('sus er verken dur eller moll', a.modeOf('sus4'), '');
a.mode('dur');
same('Dur tar bort sus', names(a)[2], 'G');
a = start();
write(a, 'C');
a.modify('/');
same('akkordens egne toner er merket', a.renderVals().bassKeys.filter(k => k.ord).map(k => k.label + ' ' + k.ord).sort(), ['E ters', 'G kvint']);

// a chord that is minor stays minor, whatever ending it is given
const more = (x, name) => { x.modify('other'); const c = x.renderVals().choices.find(k => k.label === name); assert(c, `ingen ${name}: ${x.renderVals().choices.map(k => k.label)}`); c.pick(); };
const offered = x => { x.modify('other'); const out = x.renderVals().choices.map(k => k.label); x.set({ menu: null }); return out; };
a = start();
write(a, 'Dm');
const ENDINGS = ['sus2', '9', 'maj9', '7♭9', '7♯9', '7sus4', '11', '7♯11', 'm7♭5', 'dim', 'dim7', 'aug', '7♯5', '6/9', '13'];
same('«Flere …» har bare endelsene, i rekkefølge', offered(a), ENDINGS);
more(a, '9');
same('9 på en moll-akkord gir m9', names(a)[0], 'Dm9');
a.modify('add9');
same('Dmadd9', names(a)[0], 'Dmadd9');
a.mode('dur');
same('Dur beholder endelsen', names(a)[0], 'Dadd9');
a.mode('moll');
same('og «m» gjør det samme', names(a)[0], 'Dmadd9');
a.modify('7');
same('7 på moll gir m7', names(a)[0], 'Dm7');
a.modify('maj7');
same('maj7 på moll gir m(maj7)', names(a)[0], 'Dm(maj7)');
a.modify('maj7');
same('og av igjen gir moll', names(a)[0], 'Dm');
for (const [ending, minor, major] of [['9', 'Cm9', 'C9'], ['11', 'Cm11', 'C11'], ['13', 'Cm13', 'C13'], ['maj9', 'Cm(maj9)', 'Cmaj9'], ['6/9', 'Cm6/9', 'C6/9']]) {
  a = start();
  write(a, 'C'); a.mode('moll'); more(a, ending);
  same(`${ending} i moll`, names(a)[0], minor);
  a.mode('dur');
  same(`${minor} i dur`, names(a)[0], major);
}
a = start();
write(a, 'C');
same('og i dur står de samme', offered(a), ENDINGS);
more(a, '6/9');
a.modify('/');
same('6/9 har sekst, ikke septim', a.renderVals().bassKeys.filter(k => k.ord).map(k => k.ord).sort(), ['kvint', 'sekst', 'ters']);
a.modify('/');
more(a, '7♯11');
out = made(a);
same('navnet i fila', out.data.bars[0].chords[0].parts.n, '7#11');
a = start({ look: 'jazz' });
write(a, 'C'); a.mode('moll'); more(a, '△9');
same('jazz: m(maj9) i fila', made(a).data.bars[0].chords[0].parts.n, 'm^9');

// a fermata is put on a chord, goes into the file at its beat, and is taken away the same way
a = start();
write(a, 'C');
onBeat(a);
write(a, 'F');
const held = () => { a.set({ menu: { p: 0, b: a.d().cur.b, sub: null, root: null, pad: false } }); a.renderVals().marks.find(x => x.label === 'Fermate').pick(); };
held();
same('fermaten står ved akkorden', made(a).data.bars[0].fermatas, [960]);
held();
same('og kan tas bort igjen', made(a).data.bars[0].fermatas, undefined);
a = start();
write(a, 'C');
held();
a.renderVals().bindOver();
same('en bundet akkord tar ikke fermaten med seg', made(a).data.bars.map(b => b.fermatas), [[0], undefined]);

// who wrote it: a new chart says what is typed, an older chart says nothing about it
same('uten feltet er det ikke nevnt', made(start()).data.noted, undefined);
same('navnet går med', made(start({ noted: ' Kari ' })).data.noted, 'Kari');
same('tomt felt går også med', made(start({ noted: '' })).data.noted, '');
same('og beholdes med skjemaet', S.kept(start({ noted: 'Kari' }).d()).noted, 'Kari');

// one chord is enough to show the style
same('stilprøven er én akkord', start().renderVals().lookSample, 'Cmaj7');

// a new key keeps the sound and the spelling
a = start();
write(a, 'Dm'); a.mode('dur'); bass(a, 'F♯');
a.newKey({ p: 0, b: 0 }, { key: -1, minor: false }, false);
same('D/F♯ står i ny toneart', names(a)[0], 'D/F♯');

// after «Bind over», «+ Samme takt» adds in the bar the chord was tied into
a = start();
write(a, 'C'); onBeat(a); write(a, 'F');
a.bindOver();
onBeat(a);
write(a, 'G');
same('bindebuen blir, og G kommer etter F', [names(a).slice(0, 2), !!a.d().parts[0].bars[0].tie], [['C F', 'F G'], true]);

// an empty beat that is tapped waits for a chord, and is forgotten when you go elsewhere
a = start();
write(a, 'C', 'F');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.pickSlot(4);
same('ingenting legges til før akkorden velges', a.d().parts[0].bars[0].c.length, 1);
same('og ingenting er valgt å endre', [a.chosen(), a.renderVals().beatHint], [null, 'Ny akkord på slag 3']);
a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false });
same('plassen glemmes', a.d().slot, null);
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.pickSlot(4);
write(a, 'G');
same('akkorden kommer på slaget', chords(made(a).data.bars[0]), ['0:14', '960:15']);
// between two chords, and in a bar that is not the last, the new one is the chosen one
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.pickSlot(2);
write(a, 'Am');
same('mellom to akkorder', [names(a)[0], a.d().cur.h, a.d().adv], ['C Am G', 1, false]);
// «Fjern» leaves the others where they stand
a.removeChord();
same('de andre blir stående', [names(a)[0], a.places(a.d().parts[0].bars[0])], ['C G', [0, 4]]);
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.pickSlot(6);
write(a, 'Dm');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.removeChord();
same('den første står alltid på slag 1', [names(a)[0], a.places(a.d().parts[0].bars[0])], ['G Dm', [0, 6]]);

// sixteenths: a place between two eighths is half an eighth, 120 in the file
a = start();
write(a, 'C');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
same('åttedeler til vanlig', a.renderVals().beats.length, 8);
a.toggleSix();
same('16 plasser med 16-deler', a.renderVals().beats.map(b => b.num).slice(0, 5), ['1', 'e', 'og', 'a', '2']);
a.pickSlot(3.5);
same('plassen heter', a.renderVals().beatHint, 'Ny akkord på slag 2-a');
write(a, 'F');
let v = made(a);
same('F på 2-a', chords(v.data.bars[0]), ['0:14', '840:13']);
same('rytmen under', v.data.bars[0].rhythm.map(r => `${r.at} ${r.type}${r.dots ? '.' : ''}${r.tie ? '~' : ''}`),
  ['0 quarter', '480 eighth.', '840 16th', '960 half']);
same('bundet over slagene', v.data.bars[0].rhythm.map(r => !!r.to), [true, false, true, false]);
same('rytmen står på skjermen', a.renderVals().lines[0].bars[0].hasRhythm, true);
a.toggleSix();
same('16-delene blir stående når takta har dem', [a.renderVals().beats.length, a.renderVals().sixPressed], [16, 'true']);
// a sixteenth that is dragged back to an eighth: the toggle can be turned off again
a.dragChord(1, 4);
a.toggleSix();
same('flyttet til slag 3', [a.places(a.d().parts[0].bars[0]), a.renderVals().beats.length], [[0, 4], 8]);
// in 3/4 the two lines break between beats
a = start({ meter: '3/4' });
write(a, 'C');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.toggleSix();
same('3/4 med 16-deler', [a.renderVals().beats.length, a.renderVals().beatGrid.includes('repeat(8,')], [12, true]);
// a rest of a sixteenth
a = start();
write(a, 'C');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.toggleSix();
a.pickSlot(.5);
write(a, 'F');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.pause();
same('pause på en 16-del', made(a).data.bars[0].rhythm[0], { at: 0, type: '16th', dots: 0, rest: true, tie: false });

// the composer goes into the file, and nothing does when it is blank
a = start({ composer: 'Ola Nordmann ' });
write(a, 'C');
same('komponist', made(a).data.composer, 'Ola Nordmann');
same('komponisten lagres', S.kept(a.d()).composer, 'Ola Nordmann ');
a = start();
write(a, 'C');
same('blank komponist', made(a).data.composer, '');

// «Ny del» never leaves the next chord on top of a written one
const bars = a => a.d().parts.map(p => p.ref ? '>' + p.ref : `${p.name || '–'}: ${p.bars.map((b, i) => b.c.filter(Boolean).map(c => a.chordName(c, a.keyAt(a.d().parts, a.d().parts.indexOf(p), i))).join(' ') || '.').join(' | ')}`);
const part = (a, p, b, name) => a.change(parts => a.newPart(parts, { p, b }, name), '');
for (const at of [0, 1, 2]) {
  a = start();
  write(a, 'C', 'F');
  part(a, 0, at, 'Intro');
  write(a, 'G');
  same(`ingenting overskrives, «Ny del» på takt ${at + 1}`, a.d().parts.flatMap(p => p.bars).flatMap(b => b.c.filter(Boolean)).length, 3);
  same(`G kommer til slutt, takt ${at + 1}`, bars(a).join(' / ').endsWith('G'), true);
}
// writing at the end of a part that has another after it goes on in the same part
a = start();
write(a, 'C', 'F', 'G', 'Am');
part(a, 0, 2, 'Refreng');
a.set({ cur: { p: 0, b: 1, h: 0 }, adv: true });
write(a, 'Dm');
same('ny takt i delen, ikke oppå neste', bars(a), ['–: C | F | Dm', 'Refreng: G | Am']);

// the round «+»: one more bar in the part, written in at once
a = start();
write(a, 'C', 'F');
part(a, 0, 1, 'Refreng');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
same('plusset står etter siste takt', a.renderVals().lines.map(l => !!l.plus), [true, false]);
a.addBar();
write(a, 'G');
same('plusset lager en takt i delen', bars(a), ['–: C | G', 'Refreng: F']);
a.addBar();
a.addBar();
same('to trykk gir ikke to tomme takter', a.d().parts[0].bars.length, 3);

// inside a part it puts the new bar right after the chosen one, and stands there only
a = start();
write(a, 'C', 'F', 'G', 'Am', 'Dm', 'Em');
a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false });
same('plusset står på linja med den valgte takten', a.renderVals().lines.map(l => !!l.plus), [true, false]);
a.addBar();
write(a, 'G');
same('den nye takten kommer rett etter', bars(a), ['–: C | F | G | G | Am | Dm | Em']);
a.addBar();
same('en tom takt har ikke plusset', (a.addBar(), a.d().parts[0].bars.length, a.renderVals().lines.some(l => l.plus)), false);

// «Ordne»: bars move, and nothing is lost on the way
const song = () => {
  const x = start();
  write(x, 'C', 'F', 'G', 'Am', 'Dm', 'Em');
  part(x, 0, 2, 'Vers');
  part(x, 1, 2, 'Refreng');
  x.set({ order: true });
  return x;
};
a = song();
same('utgangspunktet', bars(a), ['–: C | F', 'Vers: G | Am', 'Refreng: Dm | Em']);
a.moveBars(0, 0, 5, true);
same('takten flyttes til slutten', bars(a), ['–: F', 'Vers: G | Am', 'Refreng: Dm | Em | C']);
a.undo();
same('og angres', bars(a), ['–: C | F', 'Vers: G | Am', 'Refreng: Dm | Em']);
a.moveBars(2, 3, 0, false);
same('to takter flyttes, og en tom del blir borte', bars(a), ['–: G | Am | C | F', 'Refreng: Dm | Em']);
a = song();
a.moveBars(5, 5, 2, false);
same('først i en del: etter navnet', bars(a), ['–: C | F', 'Vers: Em | G | Am', 'Refreng: Dm']);

// a part that loses its name gives its bars to the one before
a = song();
a.dropMark(2);
same('uten navn går taktene til delen før', bars(a), ['–: C | F', 'Vers: G | Am | Dm | Em']);

// bars that are picked get a name: the two first turn out to be the intro
a = song();
a.pick(0); a.pick(1);
same('to takter valgt', a.d().picked, [0, 1]);
a.nameRange(0, 1, 'Intro');
same('intro', bars(a), ['Intro: C | F', 'Vers: G | Am', 'Refreng: Dm | Em']);
a = song();
a.nameRange(1, 4, 'Bro');
same('en del midt i: resten går videre som den var', bars(a), ['–: C', 'Bro: F | G | Am | Dm', 'Refreng: Em']);
a = song();
a.nameRange(3, 3, 'Bro');
same('midt i verset', bars(a), ['–: C | F', 'Vers: G', 'Bro: Am', 'Refreng: Dm | Em']);
a.pick(1); a.pick(3); a.pick(2);
same('trykk på en valgt takt slipper', a.d().picked, null);

// the order of the parts, repeats and all
a = song();
a.orderParts([0, 2, 1]);
same('delene bytter plass', bars(a), ['–: C | F', 'Refreng: Dm | Em', 'Vers: G | Am']);
a.repeatLast('Vers');
a.orderParts([0, 3, 1, 2]);
same('delen skrives ut der den kommer først', [bars(a), a.d().toast], [['–: C | F', 'Vers: G | Am', 'Refreng: Dm | Em', '>Vers'], '«Vers» skrives ut der den kommer først']);
a.dropPart(1);
same('en del som gjentas går ikke tapt', bars(a), ['–: C | F', 'Refreng: Dm | Em', 'Vers: G | Am']);
a.dropPart(1);
same('en del slettes', bars(a), ['–: C | F', 'Vers: G | Am']);
a.undo();
same('og hentes tilbake', bars(a), ['–: C | F', 'Refreng: Dm | Em', 'Vers: G | Am']);

// every bar keeps its key when it is moved
a = start();
write(a, 'C', 'F');
part(a, 0, 2, 'Refreng');
write(a, 'G');
a.change(parts => { a.newKey({ p: 1, b: 0 }, { key: 2, minor: false }, true); return { cur: { p: 1, b: 0 } }; }, '');
const sounding = x => bars(x).join(' / ');
a.undo();
a.newKey({ p: 1, b: 0 }, { key: 2, minor: false }, true);
same('ny toneart i refrenget', sounding(a), '–: C | F / Refreng: A');
a.orderParts([1, 0]);
same('tonearten følger delen', [sounding(a), a.d().key], ['Refreng: A / –: C | F', 2]);
same('og fila får bytte i takt 2', made(a).data.bars.map(x => x.chords[0].parts.r), [17, 14, 13]);
a.undo();
same('angre gir tonearten tilbake', [sounding(a), a.d().key], ['–: C | F / Refreng: A', 0]);

// a tie does not follow a bar away from its chord
a = start();
write(a, 'C'); onBeat(a); write(a, 'F'); a.bindOver(); write(a, 'G');
a.moveBars(1, 1, 2, true);
same('buen løses når taktene skilles', a.d().parts[0].bars.map(b => [!!b.tie, !!(b.c[0] && b.c[0].carried)]), [[false, false], [false, false], [false, false]]);

// a chord dragged to another beat goes there; one that stood there makes way
a = start();
write(a, 'C'); onBeat(a); write(a, 'F'); onBeat(a); write(a, 'G');
const stood = () => [names(a)[0], a.places(a.d().parts[0].bars[0])];
const was = stood()[1];
a.dragChord(2, 7);
same('siste akkord dras til 4-og', stood(), ['C F G', [0, was[1], 7]]);
a.dragChord(1, 7);
same('den midterste dras oppå den siste og erstatter den', [stood(), a.d().toast, a.d().canUndo], [['C F', [0, 7]], 'G er erstattet', true]);
a.undo();
same('og angres', stood(), ['C F G', [0, was[1], 7]]);
a.dragChord(2, 1);
same('en akkord kan dras forbi en annen', stood(), ['C G F', [0, 1, was[1]]]);
same('og er fortsatt den valgte', a.d().cur.h, 1);
a.dragChord(1, 0);
same('oppå den første tar den plassen på ener', stood(), ['G F', [0, was[1]]]);
a.dragChord(0, 3);
same('i den aller første takta kan ikke ener tømmes', [stood(), a.d().toast], [['G F', [0, was[1]]], 'Slag 1 må ha en akkord']);
a.toggleSix();
a.dragChord(1, 7.5);
same('helt til siste 16-del', stood()[1], [0, 7.5]);

// the chord on beat 1 can be dragged too: the one from the bar before is then written on beat 1
a = start();
write(a, 'C'); write(a, 'F'); onBeat(a); write(a, 'G');
const second = () => [names(a)[1], a.places(a.d().parts[0].bars[1])];
a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false });
const before = second();
a.dragChord(0, 6);
same('ener dras til 4, og ener får akkorden fra takta før', [second(), a.d().toast, a.d().cur.h], [['C G F', [0, before[1][1], 6]], 'C fra takta før står på slag 1', 2]);
a.undo();
same('og angres', second(), before);
a.dragChord(0, before[1][1]);
same('ener dras oppå den andre', [second(), a.d().toast], [['C F', [0, before[1][1]]], 'G er erstattet']);

// a bar with six chords or more has a line to itself
a = start();
write(a, 'C'); write(a, 'F'); write(a, 'G'); write(a, 'C');
const perLine = () => a.renderVals().lines.map(l => l.bars.length);
a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false });
for (const at of [1, 2, 3, 4]) { a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false }); a.pickSlot(at); write(a, 'Am'); }
same('fem akkorder: fortsatt fire takter på linja', perLine(), [4]);
a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false }); a.pickSlot(5); write(a, 'Dm');
same('seks akkorder: takta får linja for seg selv', perLine(), [1, 1, 2]);

// «Avbryt»: only what is changed is asked about
a = start();
same('nytt og tomt: ut med en gang', a.changed(), false);
write(a, 'C');
same('nytt med akkorder: spør', a.changed(), true);
const base = S.signature(a.d());
let b = new S.Arket(S.resume(S.kept(a.d())), { base });
same('uendret skjema: ut med en gang', b.changed(), false);
b.set({ cur: { p: 0, b: 0, h: 0 } });
same('bare markøren er flyttet', b.changed(), false);
b.set({ cur: { p: 0, b: 0, h: 0 }, adv: true });
write(b, 'F');
same('endret skjema: spør', b.changed(), true);

// the time signature: from a bar on, or for that bar alone
const sigs = x => made(x).data.bars.map(y => y.sig.n + '/' + y.sig.d);
a = start();
write(a, 'C', 'F', 'G', 'Am');
a.setMeter({ p: 0, b: 2 }, '3/4', false);
same('3/4 herfra', sigs(a), ['4/4', '4/4', '3/4', '3/4']);
a.setMeter({ p: 0, b: 1 }, '7/8', true);
same('7/8 bare i denne takta', sigs(a), ['4/4', '7/8', '3/4', '3/4']);
a.undo();
same('og angres', sigs(a), ['4/4', '4/4', '3/4', '3/4']);
a.moveBars(2, 2, 0, false);
same('taktarten følger takta', sigs(a), ['3/4', '4/4', '4/4', '3/4']);
a.undo();
a.setMeter({ p: 0, b: 0 }, '2/2', false);
same('fra første takt: låtas taktart', [a.d().meter, sigs(a)], ['2/2', ['2/2', '2/2', '3/4', '3/4']]);
const old = S.resume({ ...S.kept(start().d()), parts: [{ name: '', bars: [{ c: [{ i: 0, q: '', s: 0, bs: null, bass: null }] }, { c: [{ i: 5, q: '', s: 3, bs: null, bass: null }], odd: true }] }] });
same('en «2/4-takt» fra før er fortsatt 2/4', sigs(new S.Arket(old, {})), ['4/4', '2/4']);

// every key under the tones, «Dur | m» first
const keys = x => { const v = x.renderVals(); return v.dur.halves.concat(v.endings, v.extras); };
// on an empty place the keys for endings change nothing, and a chord typed under «Flere …» goes there
a = start();
write(a, 'C');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.pickSlot(4);
for (const label of ['Dur', 'm', '7', 'maj7', 'sus4', '6', 'add9', '/ bass']) keys(a).find(m => m.label === label).pick();
same('tastene rører ikke akkorden på slag 1', [names(a)[0], a.d().bass, a.d().slot, a.d().toast], ['C', false, 4, 'Velg en akkord først']);
a.renderVals().extras.find(x => x.label === 'Flere …').pick();
same('«Flere …» har bare feltet der', [!!a.d().menu, a.renderVals().choices.length], [true, 0]);
a.renderVals().typeChord({ target: { value: 'F#m7' } });
a.renderVals().useChord();
same('den skrevne kommer på slaget', [chords(made(a).data.bars[0]).length, names(a)[0], !!a.d().menu, a.d().slot], [2, 'C F♯m7', false, null]);

// «Flere …»: a chord written with letters
a = start();   // in C
const read = (t, hb) => { const x = new S.Arket(a.d(), { hb }); const c = x.parsed(t, { key: 0, minor: false }); return c && x.chordName(c, { key: 0, minor: false }); };
same('skrevne akkorder', ['C7b9#11', 'Dmadd9', 'f#m7b5', 'G/H', 'Ebmaj7', 'CM7', 'A-7', 'Bo7', 'C+', 'Fø', 'Am(maj7)', 'D6/9', 'c^'].map(t => read(t, 'H')),
  ['C7♭9♯11', 'Dmadd9', 'F♯m7♭5', 'G/H', 'E♭maj7', 'Cmaj7', 'Am7', 'B♭dim7', 'Caug', 'Fm7♭5', 'Am(maj7)', 'D6/9', 'Cmaj7']);
same('B er B♭ med H, og H med B', [read('B', 'H'), read('H', 'H'), read('Bb', 'H')], ['B♭', 'H', 'B♭']);
same('tull blir ingen akkord', ['xyz', 'Czz', '7', '/G', ''].map(t => read(t, 'H')), [null, null, null, null, null]);
write(a, 'C');
a.renderVals().extras.find(x => x.label === 'Flere …').pick();
a.renderVals().typeChord({ target: { value: 'A7b9/C#' } });
a.renderVals().useChord();
same('den skrevne tar plassen til den valgte', [names(a)[0], !!a.d().menu], ['A7♭9/C♯', false]);
a.undo();
same('og angres', names(a)[0], 'C');

// no limit at four: a bar takes a chord on every place it has
a = start();
write(a, 'C');
for (let at = 1; at < 8; at += 1) { a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false }); a.pickSlot(at); write(a, at % 2 ? 'F' : 'G'); }
same('åtte akkorder i en takt', [a.d().parts[0].bars[0].c.length, chords(made(a).data.bars[0]).length, a.d().toast || ''], [8, 8, '']);
same('en på hver åttedel', made(a).data.bars[0].rhythm.map(r => r.type), Array(8).fill('eighth'));
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.toggleSix();
for (let at = .5; at < 8; at += 1) { a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false }); a.pickSlot(at); write(a, 'Am'); }
same('og 16 med 16-deler', [chords(made(a).data.bars[0]).length, chords(made(a).data.bars[0]).map(c => Number(c.split(':')[0]))],
  [16, Array.from({ length: 16 }, (_, i) => i * 120)]);
// a tie into a bar with no room left is refused
a = start();
write(a, 'C'); onBeat(a); write(a, 'F');
a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false });
a.addBar();
write(a, 'G');
a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false });
a.toggleSix();
for (let at = .5; at < 8; at += .5) { a.set({ cur: { p: 0, b: 1, h: 0 }, adv: false }); a.pickSlot(at); write(a, 'Am'); }
a.set({ cur: { p: 0, b: 0, h: 1 }, adv: false });
a.bindOver();
same('ingen binding inn i en full takt', [a.d().toast, !!a.d().parts[0].bars[0].tie, a.d().parts[0].bars[1].c.length], ['Neste takt er full', false, 16]);

// the keyboard of a computer: the letters are the chord, Space a beat, «.» half a beat, Tab the next bar
const tap = (x, key, more) => S.keyed(Object.assign({ key: key, preventDefault: () => {} }, more), x.typist());
// «c␣␣dm⇥c/e⇥» as keys: ␣ Space, ⇥ Tab, ⌫ Backspace, ↵ Enter, ← →
const NAMED = { '␣': ' ', '⇥': 'Tab', '⌫': 'Backspace', '↵': 'Enter', '←': 'ArrowLeft', '→': 'ArrowRight' };
const type = (x, keys) => { for (const k of keys) tap(x, NAMED[k] || k); };
const sheet = x => x.d().parts[0].bars.map(bar => x.places(bar).map((at, i) => (bar.c[i] ? at + ':' + x.chordName(bar.c[i], { key: x.d().key, minor: false }) : '')).join(' ').trim());
a = start();
type(a, 'c␣␣dm⇥c/e⇥gsus4␣␣g7b9↵');
same('eksempelet fra tastaturet', sheet(a), ['0:C 4:Dm', '0:C/E', '0:Gsus4 4:G7♭9']);
a = start();
type(a, 'c␣.dm↵');
same('mellomrom og punktum gir et punktert slag', sheet(a), ['0:C 3:Dm']);
a = start();
type(a, 'c␣␣␣␣⇥f↵');
same('Tab rett etter at mellomrommene har gått over streken gjør ingenting', sheet(a), ['0:C', '0:F']);
a = start();
type(a, 'c␣gsu4␣');
same('en skrivefeil blir stående, og markøren står', [a.d().typing, a.cursor().pos, a.d().toast], [{ text: 'gsu4', bad: true }, 2, 'Ukjent akkord: gsu4']);
type(a, '⌫⌫⌫sus4↵');
same('og kan rettes', sheet(a), ['0:C 2:Gsus4']);
type(a, '⌫');
same('slett tar bort akkorden der markøren står', sheet(a), ['0:C']);
type(a, '⌫');
same('en tom plass: tilbake til akkorden foran', [a.cursor().pos, sheet(a)], [0, ['0:C']]);
a = start();
type(a, 'eb⇥b⇥h⇥bb⇥');
same('tonenavnene følger innstillingen', sheet(a).slice(0, 4), ['0:E♭', '0:B♭', '0:H', '0:B♭']);
same('Tab på siste takt lager en ny', a.d().parts[0].bars.length >= 5, true);
a = start();
type(a, 'c␣␣g↵←←←←am↵');
same('pilene flytter markøren, og det som skrives tar plassen', sheet(a), ['0:Am 4:G']);
a = start();
type(a, 'am');
a.typedDone();
same('det som er skrevet settes inn når noe annet røres', sheet(a), ['0:Am']);
a.undo();
same('og angres', sheet(a), ['']);
same('tastene med Cmd eller Ctrl er ikke akkorder', tap(a, 'c', { metaKey: true }), false);

// the keys «m», 6 and add9 put the ending on and take it off again, and are lit when the chord has it
const keyOf = (x, label) => { const k = keys(x).find(m => m.label === label); assert(k, `ingen tast ${label}`); return k; };
a = start();
write(a, 'C');
same('knappene i raden', keys(a).map(m => m.label), ['Dur', 'm', '7', 'maj7', 'sus4', '6', 'add9', '/ bass', 'Flere …']);
keyOf(a, '6').pick();
same('6', [names(a)[0], keyOf(a, '6').on], ['C6', true]);
keyOf(a, 'm').pick();
same('m på C6 gir Cm6', [names(a)[0], keyOf(a, 'm').on, keyOf(a, '6').on], ['Cm6', true, true]);
keyOf(a, 'add9').pick();
same('moll holder seg i moll med add9', names(a)[0], 'Cmadd9');
keyOf(a, 'add9').pick(); keyOf(a, 'Dur').pick();
same('av igjen', [names(a)[0], keyOf(a, 'm').on, keyOf(a, 'add9').on], ['C', false, false]);

// «Annen tone»: the piano keys, named by ♭ or ♯, write a note the key does not have; an ending is kept
const piano = x => x.renderVals().notes.map(k => k.label);
const note = (x, label) => { const k = x.renderVals().notes.find(n => n.label === label); assert(k, `ingen tone ${label}: ${piano(x)}`); k.pick(); };
a = start({ key: -2 });
a.renderVals().otherNotes();
same('tolv toner, b-er i en b-toneart', piano(a), ['D♭', 'E♭', 'G♭', 'A♭', 'B♭', 'C', 'D', 'E', 'F', 'G', 'A', 'H']);
a.renderVals().useSharps();
same('kryss', piano(a).slice(0, 5), ['C♯', 'D♯', 'F♯', 'G♯', 'A♯']);
note(a, 'H');
same('H skrives, og tonene går bort', [names(a)[0], a.renderVals().others, a.renderVals().notes.length], ['H', false, 0]);
keyOf(a, '7').pick();
a.set({ adv: false });
a.renderVals().otherNotes();
same('tonen i akkorden er merket', a.renderVals().notes.filter(k => k.on).map(k => k.label), ['H']);
note(a, 'E');
same('endelsen blir med til den nye tonen', names(a)[0], 'E7');
a.renderVals().otherNotes();
a.renderVals().otherBack();
same('«Tilbake» lukker', a.renderVals().others, false);
a.renderVals().otherNotes();
keyOf(a, '/ bass').pick();
same('«/ bass» lukker tonene', a.renderVals().others, false);

// a bar put in, taken out or emptied where a tie goes over the line: the bar after stays as it was
const tied = () => {
  const x = start();
  write(x, 'C'); onBeat(x); write(x, 'Dm'); x.bindOver(); onBeat(x); write(x, 'F'); write(x, 'Am');
  x.set({ cur: { p: 0, b: 0, h: 1 }, adv: false, slot: null });
  return x;
};
a = tied();
same('båndet går inn i neste takt', [names(a).slice(0, 3), !!a.d().parts[0].bars[0].tie], [['C Dm', 'Dm F', 'Am'], true]);
const places = a.places(a.d().parts[0].bars[1]);
const after = (x, i) => { const bar = x.d().parts[0].bars[i]; return [names(x)[i], !!(bar.c[0] && bar.c[0].carried), x.places(bar)]; };
a.addBar();
same('plusset lar takta etter stå', after(a, 2), ['Dm F', false, places]);
same('og båndet inn i den nye takta er borte', [names(a)[0], !!a.d().parts[0].bars[0].tie], ['C Dm', false]);
a.undo();
same('«Angre» gir båndet tilbake', [after(a, 1), !!a.d().parts[0].bars[0].tie], [['Dm F', true, places], true]);
const inMenu = (x, b, key) => { x.set({ menu: { p: 0, b: b, sub: null, root: null, pad: false } }); x.renderVals()[key](); };
inMenu(a, 0, 'insAfter');
same('«sett inn etter» også', after(a, 2), ['Dm F', false, places]);
a = tied();
inMenu(a, 1, 'insBefore');
same('«sett inn før» også', after(a, 2), ['Dm F', false, places]);
a = tied();
inMenu(a, 0, 'deleteBar');
same('slettes takta foran, står akkorden igjen', after(a, 0), ['Dm F', false, places]);
a = tied();
inMenu(a, 0, 'clearBar');
same('tømmes takta foran, også', after(a, 1), ['Dm F', false, places]);
a = tied();
a.bindOver();
same('men tas selve båndet bort, går akkorden med', [names(a).slice(0, 2), !!a.d().parts[0].bars[0].tie], [['C Dm', 'F'], false]);

// the written rhythm: a dot stands clear of the note after it (a late D minor on the last sixteenth, tied over)
a = start();
a.set({ sixteenths: true });
write(a, 'C'); a.set({ cur: { p: 0, b: 0, h: 0 }, adv: false }); a.pickSlot(7.5); write(a, 'Dm'); a.bindOver();
const heads = a.renderVals().lines[0].bars[0].paths.map(p => /^M([\d.-]+) 25h5\.5/.exec(p.d)).filter(Boolean).map(m => Number(m[1]));
same('tre noter i takta', heads.length, 3);
same('og luft etter de punkterte', [heads[1] - heads[0] >= 30, heads[2] - heads[1] >= 30], [true, true]);

// the cursor stands on an empty bar at the end when the chart is finished: that bar is not kept, and the chart opens
for (const [name, cur] of [['en tom takt til slutt', { p: 0, b: 1, h: 0 }], ['en del som er borte', { p: 3, b: 0, h: 0 }]]) {
  a = start();
  write(a, 'C');
  const done = S.trim({ ...a.d(), cur, adv: false });
  const again = new S.Arket(S.resume(S.kept(done)));
  same('åpnes igjen med markøren på ' + name, [again.renderVals().lines.length > 0, again.d().cur], [true, { p: 0, b: 0, h: 0 }]);
}

// «2 per takt»: the chords go on the first beat and halfway, without tapping the beat
a = start();
a.toggleTwo();
write(a, 'Dm', 'G', 'C', 'Am');
same('to akkorder i hver takt', names(a), ['Dm G', 'C Am']);
same('på slag 1 og 3', made(a).data.bars[0].chords.map(c => c.at), made(a).data.bars[0].chords.map((c, i) => i * 960));
a = start();
a.toggleTwo();
write(a, 'C', 'C');
same('to like trykk er to akkorder', names(a), ['C C']);
a = start();
a.toggleTwo();
write(a, 'C');
a.goNext();
same('pila gir akkorden hele takta og går til slag 1 i neste', [a.d().parts[0].bars[0].c.length, a.d().cur.b, a.waiting()], [1, 1, null]);
write(a, 'F');
same('og den neste venter på slag 3', a.waiting(), 4);
a.again();
same('«Som forrige» går til takta etter, ikke over akkorden', a.d().parts[0].bars.slice(1, 3).map(x => [x.c.filter(Boolean).length, x.hold]), [[1, false], [0, true]]);
// the arrow by the beats
a = start();
same('fra en tom takt til slutt går pila ingen steder', [a.canGoNext(), (a.goNext(), a.d().toast)], [false, 'Takta er tom']);
write(a, 'C', 'F', 'G');
a.renderVals().lines[0].bars[0].tap();
a.goNext();
same('fra en valgt takt går pila til neste', [a.d().cur.b, a.d().adv], [1, false]);
// where the field for the next chord stands on the sheet
const ringed = x => x.renderVals().lines.flatMap(l => l.bars || []).map(b => b.marks.filter(m => m.kind === 'next').length ? b.label : '').filter(Boolean);
a = start();
same('uten «2 per takt» ikke noe felt på arket', ringed(a), []);
a.toggleTwo();
same('tom valgt takt har felt', ringed(a), ['Takt 1']);
write(a, 'C');
same('og takta som venter på slag 3', ringed(a), ['Takt 1']);
write(a, 'F');
same('etter to akkorder står feltet i neste takt', ringed(a), ['Neste takt']);
a = start();
a.toggleTwo();
write(a, 'Dm');
a.mode('moll');
same('en endelse endrer akkorden og flytter ikke markøren', a.waiting(), 4);
write(a, 'G'); a.undo();
same('«Angre» venter på slag 3 igjen', [a.waiting(), a.d().parts[0].bars[0].c.length], [4, 1]);
write(a, 'G');
same('og neste akkord havner der', names(a)[0].split(' ').length, 2);
a = start({ meter: '3/4' });
a.toggleTwo();
same('3/4 kan ikke deles i to', [!!a.d().two, a.d().toast], [false, 'Takta kan ikke deles i to']);
a = start({ meter: '6/8' });
a.toggleTwo();
write(a, 'C', 'F', 'G');
same('6/8 deles på fjerde åttedel', names(a), ['C F', 'G']);
// «2 per takt» pressed on a bar that has one chord splits that bar
const perBar = x => x.d().parts[0].bars.map(bar => bar.hold ? '%' : bar.c.filter(Boolean).length);
const tapBar = (x, i) => x.renderVals().lines.flatMap(l => l.bars || [])[i].tap();
a = start();
write(a, 'C');
a.toggleTwo();
same('takta man står i, deles', [a.waiting(), a.d().cur.b, ringed(a)], [4, 0, ['Takt 1']]);
write(a, 'F');
same('og neste akkord havner på slag 3', perBar(a), [2]);
a = start();
write(a, 'C', 'F', 'G');
tapBar(a, 1);
a.toggleTwo();
same('også en takt midt i låta', [a.waiting(), a.d().cur.b], [4, 1]);
a.again();
same('«Som forrige» skriver aldri over takta etter', perBar(a), [1, '%', 1]);
a = start();
write(a, 'C', 'F', 'G');
tapBar(a, 0);
a.toggleTwo();
a.toggleTwo();
write(a, 'Am');
same('slås den av igjen, byttes akkorden i takta og takta etter står', [perBar(a), names(a)[0]], [[1, 1, 1], 'Am']);
a = start();
write(a, 'C', 'F', 'G');
tapBar(a, 0);
a.toggleTwo();
a.pickNote(2, 0);
same('en «annen tone» er også akkord nummer to', perBar(a), [2, 1, 1]);
// Space on a computer goes half a bar
a = start();
a.toggleTwo();
const typeKeys = text => { for (const k of text) S.keyed({ key: k, preventDefault() {} }, a.typist()); };
typeKeys('dm g c c g ');
same('mellomrom går en halv takt', names(a), ['Dm G', 'C C', 'G']);
same('valget følger låta', [S.kept(a.d()).two, S.resume(S.kept(a.d())).two], [true, true]);
same('men teller ikke som en endring i skjemaet', S.signature(a.d()), S.signature(Object.assign({}, a.d(), { two: false, sign: 1 })));

// ♭ or ♯ under «Annen tone» is kept for the song
a = start();
write(a, 'C');
a.openOther(); a.renderVals().useSharps(); a.set({ other: null });
a.openOther();
same('♯ står igjen neste gang', [a.renderVals().sharpOn, a.d().sign, S.kept(a.d()).sign], [true, 1, 1]);

// the signs of the jazz look, as chosen on the device
const shown = signs => { const x = new S.Arket(S.fresh(), signs ? { signs } : {}); x.set({ look: 'jazz' }); return ['maj7', 'm7♭5', 'dim', 'm'].map(q => x.qText(q)); };
same('jazztegn fra start', shown(), ['△7', 'm7♭5', '°', 'm']);
same('og de andre valgene', shown({ maj: 'maj', half: 'ring', dim: 'dim' }), ['maj7', 'ø', 'dim', 'm']);

console.log(`Alt gikk bra (${n} prøver).`);
