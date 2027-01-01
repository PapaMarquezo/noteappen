#!/usr/bin/env python3
"""De raske prøvene, og bare de gruppene i test_app.py man ber om.

    python3 -I kilde/bygg.py
    python3 -I kilde/test/bare.py [gruppe ...]
    python3 -I kilde/test/bare.py --liste
"""
import asyncio
import inspect
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import test_app as t  # noqa: E402

GIVEN = {'browser', 'url', 'songs', 'shots'}
GROUPS = {name: f for name, f in vars(t).items()
          if inspect.iscoroutinefunction(f) and name != 'main' and set(inspect.signature(f).parameters) <= GIVEN}


def quick():
    failed = []
    for command in (['node', 'test_spill.js'], ['node', 'test_skjema.js'], ['node', 'test_chart.js'],
                    [sys.executable, '-I', 'test_sky.py']):
        done = subprocess.run(command[:-1] + [str(HERE / command[-1])], capture_output=True, text=True)
        print(('  ok   ' if done.returncode == 0 else '  FEIL ') + command[-1])
        if done.returncode:
            print((done.stdout + done.stderr)[-2000:])
            failed.append(command[-1])
    return failed


async def groups(names):
    songs = t.lag_testlater.main(tempfile.mkdtemp())
    shots = pathlib.Path(tempfile.mkdtemp(prefix='skjermbilder-'))
    print('Skjermbilder:', shots)
    with t.site() as (url, _):
        async with t.async_playwright() as pw:
            browser = await pw.chromium.launch()
            given = {'browser': browser, 'url': url, 'songs': songs, 'shots': shots}
            for name in names:
                print('==', name)
                await GROUPS[name](**{p: given[p] for p in inspect.signature(GROUPS[name]).parameters})
            await browser.close()


if __name__ == '__main__':
    if '--liste' in sys.argv:
        for name, f in GROUPS.items():
            print(name, '–', (f.__doc__ or '').strip().split('\n')[0])
        sys.exit(0)
    unknown = [n for n in sys.argv[1:] if n not in GROUPS]
    if unknown:
        sys.exit(f'Ukjent gruppe: {", ".join(unknown)}. Se --liste.')
    failed = quick()
    if sys.argv[1:]:
        asyncio.run(groups(sys.argv[1:]))
    failed += t.FAILED
    print(f'\n{len(failed)} feil' if failed else '\nAlt gikk bra.')
    sys.exit(1 if failed else 0)
