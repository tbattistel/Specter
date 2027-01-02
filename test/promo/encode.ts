// Turns captured frames, the voiceover and the music into the finished MP4.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Frame } from './capture.js';
import { ffmpeg, secondsOf } from './ffmpeg.js';
import { compose, writeWav } from './music.js';
import { voiceFile } from './paths.js';
import type { Scene } from './story.js';

const FPS = 30;
/** Silence before each line, so it doesn't start on the cut. */
const LEAD_IN = 0.25;
const MUSIC_VOLUME = 0.55;

export interface Cut {
  scene: Scene;
  /** When the scene started, in milliseconds since the epoch. */
  at: number;
}

/** Fail early if a voiceover line would run into the next scene. */
export async function checkVoice(scenes: readonly Scene[]): Promise<void> {
  for (const { id, seconds } of scenes) {
    const length = await secondsOf(voiceFile(id));
    if (length + LEAD_IN > seconds)
      throw new Error(`The voiceover for "${id}" is ${length}s, too long for a ${seconds}s scene`);
  }
}

/** ffmpeg's concat list: each frame stays up until the next one. */
export function frameList(frames: Frame[], start: number, end: number): string {
  // The last frame at or before the start is what was on screen when the video begins.
  const first = Math.max(
    0,
    frames.findLastIndex((f) => f.at <= start),
  );
  const shown = frames.slice(first).filter((f) => f.at < end);
  const lines = shown.flatMap((f, i) => {
    const from = i === 0 ? start : f.at;
    const to = shown[i + 1]?.at ?? end;
    return [
      `file '${f.file.replaceAll('\\', '/')}'`,
      `duration ${(Math.max(0, to - from) / 1000).toFixed(4)}`,
    ];
  });
  // ffmpeg ignores the last duration unless the file is listed again.
  const last = shown.at(-1);
  if (!last) throw new Error('No frames were captured');
  return ['ffconcat version 1.0', ...lines, `file '${last.file.replaceAll('\\', '/')}'`, ''].join(
    '\n',
  );
}

export async function encode(options: {
  frames: Frame[];
  cuts: Cut[];
  end: number;
  temp: string;
  output: string;
}): Promise<void> {
  const { frames, cuts, end, temp, output } = options;
  const start = cuts[0]!.at;
  const seconds = (end - start) / 1000;
  const list = path.join(temp, 'frames.txt');
  const music = path.join(temp, 'music.wav');
  await writeFile(list, frameList(frames, start, end));
  await writeWav(music, compose(seconds));
  await mkdir(path.dirname(output), { recursive: true });

  const lines = cuts.map((cut, i) => {
    const delay = Math.round(cut.at - start + LEAD_IN * 1000);
    return `[${i + 2}:a]aresample=44100,aformat=channel_layouts=mono,adelay=${delay}[v${i}]`;
  });
  const filter = [
    `[0:v]fps=${FPS},scale=out_range=tv,format=yuv420p[video]`,
    ...lines,
    `${cuts.map((_, i) => `[v${i}]`).join('')}amix=inputs=${cuts.length}:normalize=0,apad,asplit[voice][key]`,
    `[1:a]volume=${MUSIC_VOLUME},afade=in:d=0.6,afade=out:st=${seconds - 2}:d=2[bed]`,
    // The music drops while the voice speaks.
    '[bed][key]sidechaincompress=threshold=0.02:ratio=6:attack=60:release=500[ducked]',
    '[voice][ducked]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5,aresample=44100[audio]',
  ].join(';');

  await ffmpeg([
    ...['-f', 'concat', '-safe', '0', '-i', list, '-i', music],
    ...cuts.flatMap((cut) => ['-i', voiceFile(cut.scene.id)]),
    ...['-filter_complex', filter, '-map', '[video]', '-map', '[audio]'],
    ...['-t', seconds.toFixed(3), '-c:v', 'libx264', '-preset', 'slow', '-crf', '18'],
    ...['-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ac', '2'],
    ...['-movflags', '+faststart', output],
  ]);
}
