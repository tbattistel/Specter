// Composes the promo's background music, so there is no track to license: a soft
// four-chord loop with a plucked melody, in the spirit of an old handheld game.
import { writeFile } from 'node:fs/promises';

const RATE = 44_100;
const BEAT = 60 / 100;
/** Semitones from A4 for each chord: F, G, Am, C. */
const CHORDS = [
  [-16, -12, -9, -4],
  [-14, -10, -7, -2],
  [-12, -9, -5, 0],
  [-9, -5, -2, 3],
];
const MELODY = [3, 2, 1, 2, 3, 1, 2, 0];

const pitch = (semitone: number) => 440 * 2 ** (semitone / 12);
const sine = (f: number, t: number) => Math.sin(2 * Math.PI * f * t);
/** A rounded triangle wave: the bright parts of a chiptune without the harshness. */
const pluck = (f: number, t: number) => sine(f, t) - sine(3 * f, t) / 9 + sine(5 * f, t) / 25;

export function compose(seconds: number): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * RATE));
  const add = (start: number, length: number, voice: (t: number) => number) => {
    const from = Math.round(start * RATE);
    const to = Math.min(out.length, from + Math.round(length * RATE));
    for (let i = from; i < to; i++) out[i]! += voice((i - from) / RATE);
  };

  const bar = BEAT * 4;
  for (let b = 0; b * bar < seconds; b++) {
    const chord = CHORDS[b % CHORDS.length]!;
    const at = b * bar;
    // Pad: fades in and out, so the chords run into each other.
    for (const note of chord) {
      const f = pitch(note);
      add(at, bar + 0.3, (t) => {
        const fade = Math.min(1, t / 0.35, (bar + 0.3 - t) / 0.3);
        return 0.05 * fade * (sine(f, t) + 0.5 * sine(f * 1.004, t));
      });
    }
    for (const beat of [0, 1.5, 2])
      add(at + beat * BEAT, 0.5, (t) => 0.2 * Math.exp(-5 * t) * sine(pitch(chord[0]! - 12), t));
    for (const [i, step] of MELODY.entries())
      add(at + (i * BEAT) / 2, 0.6, (t) => {
        const attack = Math.min(1, t / 0.005);
        return 0.09 * attack * Math.exp(-7 * t) * pluck(pitch(chord[step]! + 12), t);
      });
  }
  return out;
}

/** Write samples as a 16-bit mono WAV file. */
export async function writeWav(file: string, samples: Float32Array, rate = RATE): Promise<void> {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples.length * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples.length * 2, 40);
  for (const [i, s] of samples.entries())
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32_767), 44 + i * 2);
  await writeFile(file, wav);
}
