# Makes the site in the root of the repository from the sources in kilde/.  Run: python3 -I kilde/bygg.py
# The large parts that seldom change (engine data and wasm, vendor/, fonts/, icons/) stay as they lie in the root.
import hashlib, json, pathlib, re, shutil

KILDE = pathlib.Path(__file__).resolve().parent
OUT = KILDE.parent
APP, SRC, PDF = KILDE / 'app', KILDE / 'src', KILDE / 'notepdf'

def rep(text, old, new):
    assert text.count(old) == 1, (old, text.count(old))
    return text.replace(old, new)

page = (APP / 'index.html').read_text()
# the number at the foot of the first page is the newest one in the version log
version = re.search(r'^## (v\.\d+(?:\.\d+)?)', (OUT / 'VERSJONSLOGG.md').read_text(), re.M).group(1)
page = rep(page, '<!--version-->', version)
page = rep(page, '<title>Noteappen – prøveversjon</title>', '''<title>Noteappen</title>
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Noteappen">
<meta name="theme-color" content="#e4e6ea">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icons/180.png">
<link rel="icon" href="icons/192.png">''')
page = re.sub(r'<meta name="claude:search"[^>]*>\n', '', page)
page = re.sub(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^>]*>', '<link rel="stylesheet" href="fonts.css">', page)
page = page.replace('</style>', '''.filesheet{position:fixed;inset:0;z-index:100}
.filesheet>div{position:fixed;display:flex;flex-direction:column;gap:6px;padding:8px;width:160px;background:#fff;border-radius:18px;box-shadow:0 0 0 1px #0000001a,0 12px 38px #11131659}
.filesheet button{background:var(--desk)}
.filesheet button.main{background:var(--blue);color:#fff;font-weight:700}
.cloudsheet{align-items:center}
.cloudsheet form{display:flex;flex-direction:column;gap:14px}
.cloudsheet label{display:flex;flex-direction:column;gap:6px}
.cloudsheet input{font:inherit;font-size:18px;min-height:48px;border:2px solid var(--line);border-radius:10px;padding:0 10px;width:100%;box-sizing:border-box}
.cloudsheet p{margin:0}
.cloudrow{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
.update{position:fixed;left:10px;right:10px;top:var(--under,76px);z-index:40;max-width:600px;margin:0 auto;display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:8px 8px 8px 14px;border:2px solid var(--blue);border-radius:12px;background:#fff;box-shadow:0 6px 20px rgba(17,19,22,.25)}
.update button{background:var(--blue);color:#fff;font-weight:700}
</style>''', 1)
page = rep(page, '<script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>',
           '<script src="config.js"></script>\n<script src="local.js"></script>\n<script src="vendor/firebase.js"></script>\n'
           '<script src="cloud.js"></script>\n<script src="spill.js"></script>\n<script src="skjema.js"></script>\n<script src="vendor/jszip/3.10.1/jszip.min.js"></script>')
page = rep(page, "const CDN='https://cdnjs.cloudflare.com/ajax/libs/'", "const CDN='./vendor/'")
assert not re.search(r'(src|href)="https://(cdnjs|fonts)', page)
(OUT / 'index.html').write_text(page)

shutil.copyfile(APP / 'styles.js', OUT / 'styles.js')
for name in ['local.js', 'cloud.js', 'config.js', 'spill.js', 'skjema.js']:
    shutil.copyfile(SRC / name, OUT / name)

# the reader of note PDFs is one file made of several
def wrap(files, names):
    text = ''.join(''.join(l for l in (PDF / f).open() if not l.startswith('if(typeof module')) for f in files)
    return '(()=>{\n' + text + f'\nObject.assign(parts,{{{names}}});\n}})();\n'
(OUT / 'engine' / 'pdfnotes.js').write_text(
    "// Note PDFs made by MuseScore or Sibelius: read the page, move the notes, write the page back. The glyph outlines are MuseScore's own fonts (SIL OFL).\n"
    "'use strict';\nwindow.NotePdf=(()=>{\nconst parts={};\n" + wrap(['parse.js', 'sib.js'], 'readPage')
    + wrap(['transpose.js'], 'openSheet,transposePdf,dressPdf') + wrap(['chart.js'], 'chartData')
    + f"const glyphs={(PDF / 'glyphs.json').read_text()};\n"
    "return{open:(lib,bytes)=>parts.openSheet(lib,bytes,parts.readPage),\n"
    "  transpose:(lib,bytes,key,octave,more)=>parts.transposePdf(lib,bytes,key,glyphs,parts.readPage,octave,{...more,chart:parts.chartData}),\n"
    "  dress:(lib,bytes,badge)=>parts.dressPdf(lib,bytes,parts.readPage,badge),\n"
    "  chart:async(lib,bytes)=>parts.chartData(await parts.openSheet(lib,bytes,parts.readPage))};\n})();\n")

# The engine's worker is made from a text in memory. Such a worker cannot count on the stored files
# when there is no network, so it gets a file of its own.
engine = (APP / 'engine' / 'mscore.js').read_text()
body = engine[:engine.index('\nconst getSelfURL') + 1]
shim = engine[engine.index('\nconst shimDom') + 1:engine.index('\nconst MSCORE_SCRIPT_URL$1') + 1]
(OUT / 'engine' / 'worker.js').write_text(
    "var MSCORE_SCRIPT_URL = self.location.href;\n" + body + shim +
    "shimDom();\nimportScripts(new URL('data.js', MSCORE_SCRIPT_URL).href);\nWebMscoreWorker();\n")
engine, n = re.subn(r"const url = URL\.createObjectURL\(\s*new Blob\(\[.*?\]\)\s*\);",
                    "const url = new URL('worker.js', MSCORE_SCRIPT_URL$1).href;", engine, flags=re.S)
assert n == 1
(OUT / 'engine' / 'mscore.js').write_text(engine)

# everything the site is made of is kept on the device; its name changes when anything in it does
def belongs(p):
    rel = p.relative_to(OUT).as_posix()
    return p.is_file() and not rel.startswith(('.', 'kilde/')) and rel not in ('sw.js', 'README.md', 'CLAUDE.md', 'VERSJONSLOGG.md')
files = sorted(p.relative_to(OUT).as_posix() for p in OUT.rglob('*') if belongs(p))
digest = hashlib.sha256()
for f in files:
    digest.update(f.encode() + (OUT / f).read_bytes())
version = digest.hexdigest()[:10]
sw = (SRC / 'sw.js').read_text().replace('__VERSION__', version)
(OUT / 'sw.js').write_text(sw.replace('__FILES__', json.dumps(['./'] + ['./' + f for f in files])))
print('version', version, 'files', len(files) + 1)
