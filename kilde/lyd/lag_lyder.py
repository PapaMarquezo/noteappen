#!/usr/bin/env python3
"""Lager lydfilene i lyd/ av FluidR3 (MIT, Frank Wen), som ligger i Debian/Ubuntu-pakken fluid-soundfont-gm.

    apt-get install fluidsynth fluid-soundfont-gm ffmpeg
    python3 -I kilde/lyd/lag_lyder.py

Kjøres bare når utvalget av lyder skal endres. Tonene og slagene må stemme med dem i kilde/src/spill.js.
"""
import array
import pathlib
import struct
import subprocess
import tempfile
import wave

SOUNDS = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
OUT = pathlib.Path(__file__).resolve().parent.parent.parent / 'lyd'
# name: (program, lowest, highest, seconds held, seconds in all)
TONES = {'piano': (0, 36, 84, 2.7, 3.0), 'bass': (33, 28, 61, 2.2, 2.5), 'melodi': (73, 55, 91, 3.6, 4.0)}
# name: (key in the standard kit, seconds)
# the tones are made equally strong (the drums keep the balance the kit has)
LEVEL = {'piano': .045, 'bass': .09, 'melodi': .085}
DRUMS = {'bass': (36, .8), 'skarp': (38, .8), 'kant': (37, .4), 'hihat': (42, .4), 'fot': (44, .4), 'ride': (51, 2.0), 'crash': (49, 2.5)}


def midi(path, channel, program, note, held, total):
    def varlen(n):
        out = [n & 127]
        while n > 127:
            n >>= 7
            out.append(n & 127 | 128)
        return bytes(reversed(out))
    ticks = lambda s: int(round(s * 960))  # 480 ticks to the quarter at 120 quarters a minute
    track = (b'\x00' + bytes([0xc0 | channel, program]) + b'\x00' + bytes([0x90 | channel, note, 100])
             + varlen(ticks(held)) + bytes([0x80 | channel, note, 0])
             + varlen(ticks(total - held)) + b'\xff\x2f\x00')
    path.write_bytes(b'MThd' + struct.pack('>IHHH', 6, 0, 1, 480) + b'MTrk' + struct.pack('>I', len(track)) + track)


def strength(path):
    with wave.open(str(path)) as w:
        x = array.array('h', w.readframes(w.getnframes()))
        step, rate = w.getnchannels(), w.getframerate()
    x = x[::step]
    start = next(i for i, v in enumerate(x) if abs(v) > 60)
    head = x[start:start + rate // 2]
    return (sum(v * v for v in head) / len(head)) ** .5 / 32768, max(map(abs, x)) / 32768


def make(tmp, name, channel, program, note, held, total, level=None):
    mid, wav = tmp / 'a.mid', tmp / 'a.wav'
    midi(mid, channel, program, note, held, total)
    subprocess.run(['fluidsynth', '-ni', '-q', '-R', '0', '-C', '0', '-g', '1.0', '-r', '44100', '-F', str(wav), SOUNDS, str(mid)],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    gain = 1
    if level:
        rms, peak = strength(wav)
        gain = min(level / rms, .7 / peak)
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(wav), '-t', str(total), '-ac', '1',
                    '-af', f'volume={gain:.3f},afade=t=out:st={total - .12:.2f}:d=0.12', '-b:a', '64k', str(OUT / f'{name}.mp3')], check=True)


def main():
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob('*.mp3'):
        old.unlink()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = pathlib.Path(tmp)
        for name, (program, low, high, held, total) in TONES.items():
            for note in range(low, high + 1, 3):
                make(tmp, f'{name}-{note}', 0, program, note, held, total,
                     LEVEL[name] * (1 - max(0, note - 60) * .012 if name == 'piano' else 1))
        for name, (key, total) in DRUMS.items():
            make(tmp, f'tromme-{name}', 9, 0, key, total - .05, total)
    files = sorted(OUT.glob('*.mp3'))
    print(len(files), 'filer,', sum(f.stat().st_size for f in files) // 1024, 'KB')


main()
