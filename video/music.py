"""Soft solo-piano background music for the tutorial films, synthesized here.

No samples or recordings are used, so the music is original and free of
licences. Usage: python video/music.py <seconds> <out.wav>

The tune is a slow I-V-vi-IV progression in C major, played as gentle broken
chords with a sparse melody on top, then a small hall reverb. It fades in and
out and sits well below speech level.
"""

import sys
import wave

import numpy as np
from scipy.signal import fftconvolve

RATE = 44100
BPM = 66
BEAT = 60 / BPM


def note_freq(midi: int) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def piano(midi: int, seconds: float, velocity: float, rng: np.random.Generator) -> np.ndarray:
    """One piano-like note: decaying, slightly stretched harmonics and a soft hammer."""
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    f0 = note_freq(midi)
    tone = np.zeros(n)
    # Lower notes ring longer; upper harmonics fade faster.
    base_decay = 1.6 + 2.2 * (1 - (midi - 36) / 60)
    for k in range(1, 9):
        fk = f0 * k * np.sqrt(1 + 0.0004 * k * k)
        if fk > RATE / 2.2:
            break
        amp = (0.62 ** (k - 1)) * (1.0 if k == 1 else 0.9)
        decay = base_decay / (1 + 0.55 * (k - 1))
        # Two slightly detuned strings per harmonic give the piano's shimmer.
        detune = 1 + 0.0007 * (rng.random() - 0.5)
        tone += amp * np.exp(-t / decay) * (
            np.sin(2 * np.pi * fk * t) + 0.6 * np.sin(2 * np.pi * fk * detune * t + rng.random())
        )
    attack = np.minimum(1, t / 0.006)
    release = np.minimum(1, (seconds - t) / 0.25).clip(0, 1)
    hammer = rng.standard_normal(n) * np.exp(-t / 0.012) * 0.03
    return (tone * attack * release + hammer) * velocity


def reverb(stereo: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """A small hall: exponentially decaying noise per channel, mixed in at 30 %."""
    length = int(2.6 * RATE)
    t = np.arange(length) / RATE
    out = np.empty_like(stereo)
    for ch in range(2):
        ir = rng.standard_normal(length) * np.exp(-t / 0.55)
        ir[: int(0.02 * RATE)] = 0
        ir /= np.sqrt(np.sum(ir**2))
        wet = fftconvolve(stereo[:, ch], ir)[: len(stereo)]
        out[:, ch] = 0.78 * stereo[:, ch] + 0.30 * wet
    return out


def compose(seconds: float, seed: int = 7) -> np.ndarray:
    rng = np.random.default_rng(seed)
    total = int((seconds + 3) * RATE)
    mix = np.zeros((total, 2))

    # C, G/B, Am, F, then C/E, F, G(sus), C: four beats each.
    chords = [
        (48, [60, 64, 67, 72]),
        (47, [59, 62, 67, 71]),
        (45, [57, 60, 64, 69]),
        (41, [57, 60, 65, 69]),
        (40, [55, 60, 64, 67]),
        (41, [57, 60, 65, 72]),
        (43, [55, 60, 62, 67]),
        (48, [55, 60, 64, 72]),
    ]
    # A sparse melody: (beat in the 8-bar phrase, midi note, length in beats).
    melody = [(0, 76, 2), (2.5, 74, 1.5), (4, 74, 2), (6, 72, 2), (8, 72, 3), (11, 71, 1),
              (12, 69, 4), (16, 67, 2), (18.5, 69, 1.5), (20, 72, 3), (23, 74, 1),
              (24, 74, 2), (26, 72, 2), (28, 72, 4)]

    def place(sig: np.ndarray, start_s: float, pan: float):
        i = int(start_s * RATE)
        if i >= total:
            return
        j = min(total, i + len(sig))
        left = np.cos((pan + 1) * np.pi / 4)
        right = np.sin((pan + 1) * np.pi / 4)
        mix[i:j, 0] += sig[: j - i] * left
        mix[i:j, 1] += sig[: j - i] * right

    phrase = len(chords) * 4 * BEAT
    start = 0.0
    phrase_index = 0
    while start < seconds + 1:
        for c, (bass, notes) in enumerate(chords):
            bar = start + c * 4 * BEAT
            place(piano(bass, 4 * BEAT + 1.5, 0.30, rng), bar, -0.25)
            place(piano(bass + 12, 4 * BEAT, 0.12, rng), bar + 2 * BEAT, -0.2)
            # Broken chord in eighths, rising then falling.
            pattern = [0, 1, 2, 3, 2, 1, 2, 1]
            for e, idx in enumerate(pattern):
                vel = 0.13 + 0.03 * (e % 2 == 0) + 0.01 * rng.random()
                place(piano(notes[idx], 2.2, vel, rng), bar + e * BEAT / 2 + 0.004 * rng.random(), 0.15)
        # The melody joins from the second phrase, and rests every third one.
        if phrase_index >= 1 and phrase_index % 3 != 2:
            for beat, midi, length in melody:
                place(piano(midi, length * BEAT + 1.2, 0.22, rng), start + beat * BEAT, 0.3)
        start += phrase
        phrase_index += 1

    mix = reverb(mix, rng)[: int(seconds * RATE)]
    # Fade in over 2 s and out over 3.5 s.
    n = len(mix)
    env = np.ones(n)
    fin, fout = int(2 * RATE), int(3.5 * RATE)
    env[:fin] = np.linspace(0, 1, fin) ** 2
    env[-fout:] = np.linspace(1, 0, fout) ** 1.5
    mix *= env[:, None]
    # Background level: peaks near -12 dBFS.
    mix /= np.max(np.abs(mix)) + 1e-9
    return mix * 0.25


def write_wav(path: str, stereo: np.ndarray) -> None:
    data = (np.clip(stereo, -1, 1) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(data.tobytes())


if __name__ == "__main__":
    seconds = float(sys.argv[1])
    write_wav(sys.argv[2], compose(seconds))
