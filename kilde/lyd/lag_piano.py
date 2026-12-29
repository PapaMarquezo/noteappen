#!/usr/bin/env python3
"""Lager pianotonene (kilde/lyd/piano-*.mp3) av Salamander Grand Piano av Alexander Holm (CC BY 3.0).

Kilden er npm-pakken @audio-samples/piano-mp3-velocity8 (1.0.5). Pakk den ut i en egen mappe og pek på audio-mappen:

    python3 -I kilde/lyd/lag_piano.py <mappe>/package/audio

Kjøres bare når pianoet skal endres. bygg.py legger filene over dem i lyd/.
"""
import array
import pathlib
import subprocess
import sys
import tempfile
import wave

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parent
NAMES = {0: 'C', 3: 'D#', 6: 'F#', 9: 'A'}


def strength(x, rate):
    start = next(i for i, v in enumerate(x) if abs(v) > 60)
    head = x[start:start + rate // 2]
    return start, (sum(v * v for v in head) / len(head)) ** .5 / 32768, max(map(abs, x[start:start + rate * 3])) / 32768


with tempfile.TemporaryDirectory() as tmp:
    for note in range(36, 85, 3):
        wav = pathlib.Path(tmp) / 'a.wav'
        source = SRC / f'{NAMES[note % 12]}{note // 12 - 1}v8.mp3'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(source), '-t', '6', '-ac', '1', '-ar', '44100', str(wav)], check=True)
        with wave.open(str(wav)) as w:
            x = array.array('h', w.readframes(w.getnframes()))
        start, rms, peak = strength(x, 44100)
        start = max(0, start - 200)
        # equally strong tones, a little softer towards the top
        gain = min(.045 * (1 - max(0, note - 60) * .012) / rms, .7 / peak)
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(wav), '-af',
                        f'atrim=start={start / 44100:.4f}:duration=3,asetpts=N/SR/TB,volume={gain:.3f},afade=t=out:st=2.6:d=0.4',
                        '-b:a', '80k', str(OUT / f'piano-{note}.mp3')], check=True)

files = list(OUT.glob('piano-*.mp3'))
print(len(files), 'filer,', sum(f.stat().st_size for f in files) // 1024, 'KB')
