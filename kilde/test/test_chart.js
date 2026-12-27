// What the chord sheet reads from a page of notes, tried on a made-up page (no real song is needed).
//   node kilde/test/test_chart.js
const assert = require('assert');
const { chartData } = require('../notepdf/chart.js');

const SP = 80;
const staff = top => ({ top, bot: top + 4 * SP, sp: SP, x0: 500, x1: 9400, keys: [], fifths: 0 });
const staffs = [staff(2300), staff(4100)];
const barline = (x, s) => ({ glyphs: [], paths: [{ segs: [['M', x, s.top], ['L', x, s.bot]], width: SP * .2, op: 'S' }] });
const letters = (text, x, y, base, size = 200) => [...text].map((ch, i) => ({ ch, x: x + i * size * .45, y, w: size * .45, size, base }));
const els = [
  ...[3000, 6000, 9350].map(x => barline(x, staffs[0])),
  ...[3000, 5000, 7050, 7080, 9350].map(x => barline(x, staffs[1])),
  // a section name hung under the first line
  { paths: [], glyphs: letters('INTRO', 900, staffs[0].bot + 290, 'Edwin-Bold') },
  // the words end at the barline, and the coda sign stands after it
  { paths: [], glyphs: [...letters('D.S. al Coda', 6050, staffs[1].top - 250, 'Edwin-Roman'),
    { ch: '\ue048', x: 7450, y: staffs[1].top - 250, w: 240, size: 200, base: 'LelandText' }] },
];
const bars_at = els.map((e, i) => i).filter(i => !els[i].glyphs.length);
const near = y => staffs.reduce((a, b) => Math.abs(y - (b.top + b.bot) / 2) < Math.abs(y - (a.top + a.bot) / 2) ? b : a);
const sheet = {
  title: 'Prøve', composer: '', fifths: 0, chords: 0, naming: { german: false },
  pages: [{ page: { els, width: 9924, height: 14030, scale: 1 }, model: { staffs, isBar: new Set(bars_at), near }, chords: [] }],
};

const { bars } = chartData(sheet);
const summary = bars.map(b => [b.labels.join(), b.texts.map(t => t.kind === 'jump' ? 'jump' + (t.coda ? '+sign' : '') : t.sym || t.words).join()]);
const check = (name, got, want) => {
  assert.deepStrictEqual(got, want, `${name}: ${JSON.stringify(summary)}`);
  console.log('  ok', name);
};
check('a name under the first line names that line', bars.findIndex(b => b.labels.includes('INTRO')), 0);
const jump = bars.findIndex(b => b.texts.some(t => t.kind === 'jump'));
check('D.S. belongs to the bar it ends, without the sign', [jump, bars[jump].texts[0].coda], [bars.length - 2, false]);
check('the sign past the barline marks the coda', bars[jump + 1].texts.map(t => t.sym), ['coda']);

// chords written under the staff: alternatives are read, the words sung there are not
const { chordsOf } = require('../notepdf/transpose.js');
const word = (text, x, y, base) => ({ paths: [], glyphs: letters(text, x, y, base) });
const s = staffs[0], sung = s.bot + 300, lower = s.bot + 600;
const page = { els: [
  word('C', 1000, s.top - 200, 'ABCDEF+Edwin-Roman'),
  // lyrics, among them words that could be read as chords
  word('over', 1000, sung, 'Edwin-Roman'), word('A', 1600, sung, 'Edwin-Roman'), word('dag', 2200, sung, 'Edwin-Roman'),
  // an alternative on a line of its own, with "2. gang" beside it
  word('2. gang', 3000, lower, 'Edwin-Roman'), word('Dm7', 3900, lower, 'ABCDEF+Edwin-Roman'),
] };
const found = chordsOf(page, { staffs: [s], near: () => s }).map(c => (c.below ? 'under:' : '') + c.text);
check('a chord under the staff is an alternative, and lyrics are left alone', found, ['C', 'under:Dm7']);
console.log('Alt gikk bra.');
