# The app's text font, Atkinson Hyperlegible (SIL OFL), has a slashed zero. These two tiny fonts hold one glyph,
# a plain zero: the outline of the font's own zero, with one round opening instead of the two the slash leaves.
# Run from the root of the repository: python3 -I kilde/fonter/lag_null.py
import pathlib
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parents[2]

def contours(glyph_set, name):
    pen = RecordingPen()
    glyph_set[name].draw(pen)
    out, one = [], []
    for op, args in pen.value:
        one.append((op, args))
        if op in ('closePath', 'endPath'):
            out.append(one)
            one = []
    return out

def box(*shapes):
    points = [p for shape in shapes for _, args in shape for p in args if p]
    return min(x for x, _ in points), min(y for _, y in points), max(x for x, _ in points), max(y for _, y in points)

def replay(shape, pen):
    for op, args in shape:
        getattr(pen, op)(*args)

for weight in (400, 700):
    font = TTFont(ROOT / f'fonts/atkinson-hyperlegible-latin-{weight}-normal.woff2')
    name = font.getBestCmap()[0x30]
    shapes = contours(font.getGlyphSet(), name)
    shapes.sort(key=lambda s: (box(s)[2] - box(s)[0]) * (box(s)[3] - box(s)[1]), reverse=True)
    outer, inner = shapes[0], shapes[1:]
    assert len(inner) == 2
    a, b = box(outer), box(*inner)
    sx, sy = (b[2] - b[0]) / (a[2] - a[0]), (b[3] - b[1]) / (a[3] - a[1])
    pen = TTGlyphPen(None)
    replay(outer, pen)
    replay(outer, TransformPen(ReverseContourPen(pen), (sx, 0, 0, sy, b[0] - a[0] * sx, b[1] - a[1] * sy)))
    zero = pen.glyph()
    empty = TTGlyphPen(None).glyph()
    build = FontBuilder(font['head'].unitsPerEm, isTTF=True)
    build.setupGlyphOrder(['.notdef', 'zero'])
    build.setupCharacterMap({0x30: 'zero'})
    build.setupGlyf({'.notdef': empty, 'zero': zero})
    zero.recalcBounds(build.font['glyf'])
    build.setupHorizontalMetrics({'.notdef': (500, 0), 'zero': (font['hmtx'][name][0], zero.xMin)})
    build.setupHorizontalHeader(ascent=font['hhea'].ascent, descent=font['hhea'].descent)
    build.setupNameTable({'familyName': 'Nullskrift', 'styleName': 'Bold' if weight == 700 else 'Regular',
                          'copyright': font['name'].getDebugName(0) + ' Changed for Noteappen: the zero is not slashed.'})
    os2 = font['OS/2']
    build.setupOS2(sTypoAscender=os2.sTypoAscender, sTypoDescender=os2.sTypoDescender, sTypoLineGap=os2.sTypoLineGap,
                   usWinAscent=os2.usWinAscent, usWinDescent=os2.usWinDescent, usWeightClass=weight)
    build.setupPost()
    build.font.flavor = 'woff2'
    build.font.recalcTimestamp = False
    build.font['head'].created = build.font['head'].modified = 0
    build.save(ROOT / f'kilde/fonter/null-{weight}.woff2')
    print(weight, 'advance', font['hmtx'][name][0])
