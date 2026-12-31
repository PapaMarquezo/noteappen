# The Home Screen icon: a whole note (the glyph of the Bravura font, SIL OFL) on one line, on ivory.
# Writes 180.png, 192.png and 512.png beside this file (needs playwright).  Run: python3 -I kilde/ikoner/lag_ikon.py
import pathlib
from playwright.sync_api import sync_playwright

NOTE = ('M216 125C83 125 0 70 0 2C0 -65 57 -125 206 -125C370 -125 422 -68 422 2C422 73 309 125 216 125Z'
        'M111 63C122 98 159 103 190 103C259 103 314 29 314 -31C314 -62 301 -90 268 -98C258 -101 247 -102 237 -102'
        'C201 -102 164 -78 143 -50C123 -27 108 7 108 39C108 47 109 55 111 63Z')
K = 122 / 422
SVG = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="{0}" height="{0}">'
       '<rect width="180" height="180" fill="#f4eee1"/><rect x="12" y="86.5" width="156" height="7" fill="#1c1a17"/>'
       f'<path transform="translate({90 - 211 * K:.2f} 90) scale({K:.4f} {-K:.4f})" d="{NOTE}" fill="#1c1a17"/></svg>')
HERE = pathlib.Path(__file__).resolve().parent

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for size in (180, 192, 512):
        page = browser.new_page(viewport={'width': size, 'height': size})
        page.set_content('<style>body{margin:0}svg{display:block}</style>' + SVG.format(size))
        page.screenshot(path=str(HERE / f'{size}.png'))
        page.close()
    browser.close()
