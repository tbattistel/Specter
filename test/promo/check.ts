// Checks a finished promo from what `ffmpeg -i <file>` prints about it.
import { HEIGHT, MAX_SECONDS, WIDTH } from './story.js';

/** Every way the file breaks the promo's rules. Empty means it's fine. */
export function problems(info: string): string[] {
  const found: string[] = [];

  const time = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(info);
  if (!time) found.push('length: ffmpeg reported no duration');
  else {
    const seconds = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
    if (seconds > MAX_SECONDS)
      found.push(`length: ${seconds} seconds is longer than ${MAX_SECONDS}`);
  }

  if (!/Input #0, mov,mp4/.test(info)) found.push('format: the file is not an MP4');

  const video = /Stream .*Video: (.*)/.exec(info)?.[1];
  if (!video) found.push('video: there is no video stream');
  else {
    if (!/^h264\b/.test(video)) found.push(`video: expected H.264, got ${video.split(/[ ,]/)[0]}`);
    if (!/\byuv420p\b/.test(video)) found.push('video: the pixel format is not yuv420p');
    const size = /\b(\d{2,5})x(\d{2,5})\b/.exec(video);
    if (size?.[1] !== String(WIDTH) || size[2] !== String(HEIGHT))
      found.push(`size: expected ${WIDTH}x${HEIGHT}, got ${size?.[0] ?? 'nothing'}`);
  }

  const audio = /Stream .*Audio: (.*)/.exec(info)?.[1];
  if (!audio) found.push('sound: there is no audio stream');
  else if (!/^aac\b/.test(audio)) found.push('sound: expected AAC audio');

  return found;
}
