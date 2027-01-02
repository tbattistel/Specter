import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { problems } from './check.js';
import { frameList } from './encode.js';
import { voiceFile } from './paths.js';
import { MAX_SECONDS, SCENES } from './story.js';

const GOOD = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'specter-promo.mp4':
  Duration: 00:00:28.50, start: 0.000000, bitrate: 427 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt470bg/unknown/unknown, progressive), 1280x720 [SAR 1:1 DAR 16:9], 258 kb/s, 30 fps
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 159 kb/s`;

describe('the finished video', () => {
  it('passes when everything is right', () => {
    expect(problems(GOOD)).toEqual([]);
  });

  it.each([
    ['too long', GOOD.replace('00:00:28.50', '00:00:30.04'), /^length: 30.04 seconds/],
    ['the wrong size', GOOD.replace('1280x720', '1920x1080'), /^size: .* got 1920x1080/],
    ['not an MP4', GOOD.replace('mov,mp4,m4a,3gp,3g2,mj2', 'matroska,webm'), /^format/],
    ['not H.264', GOOD.replace('h264 (High)', 'vp8'), /^video: expected H.264, got vp8/],
    ['the wrong pixel format', GOOD.replace('yuv420p', 'yuv444p'), /^video: the pixel format/],
    ['silent', GOOD.replace(/\n.*Audio.*/, ''), /^sound: there is no audio/],
  ])('fails when it is %s', (_, info, message) => {
    const found = problems(info);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(message);
  });
});

describe('the story', () => {
  it('fits in the time limit', () => {
    expect(SCENES.reduce((sum, s) => sum + s.seconds, 0)).toBeLessThanOrEqual(MAX_SECONDS);
  });

  it.each(SCENES.map((s) => [s.id, s] as const))('%s: short caption and a voice', (_, scene) => {
    expect(scene.caption.split(/\s+/).length).toBeLessThanOrEqual(8);
    expect(existsSync(voiceFile(scene.id))).toBe(true);
  });
});

it('shows each frame until the next one, from the start to the end', () => {
  const frames = [100, 900, 1500, 9000].map((at, i) => ({ file: `${i}.jpg`, at }));
  expect(frameList(frames, 1000, 2000).split('\n')).toEqual([
    'ffconcat version 1.0',
    "file '1.jpg'",
    'duration 0.5000',
    "file '2.jpg'",
    'duration 0.5000',
    "file '2.jpg'",
    '',
  ]);
});
