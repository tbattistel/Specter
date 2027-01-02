// `npm run promo:voice`: speak every line of story.ts with Kokoro, a free text-to-speech
// model that runs on this computer. Run it again only when a line changes.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ffmpeg, secondsOf } from './ffmpeg.js';
import { writeWav } from './music.js';
import { AUDIO, voiceFile } from './paths.js';
import { SCENES } from './story.js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const VOICE = process.env.PROMO_VOICE ?? 'af_heart';

interface Kokoro {
  KokoroTTS: {
    from_pretrained(
      model: string,
      options: { dtype: string; device: string },
    ): Promise<{
      generate(
        text: string,
        options: { voice: string; speed: number },
      ): Promise<{ audio: Float32Array; sampling_rate: number }>;
    }>;
  };
}

const name = 'kokoro-js';
const kokoro = (await import(name).catch(() => {
  throw new Error('kokoro-js is missing: run "npm run promo:setup" first');
})) as Kokoro;
const tts = await kokoro.KokoroTTS.from_pretrained(MODEL, { dtype: 'fp32', device: 'cpu' });

const temp = await mkdtemp(path.join(tmpdir(), 'specter-voice-'));
try {
  await mkdir(AUDIO, { recursive: true });
  for (const scene of SCENES) {
    const spoken = await tts.generate(scene.line, { voice: VOICE, speed: 1.05 });
    const wav = path.join(temp, `${scene.id}.wav`);
    await writeWav(wav, spoken.audio, spoken.sampling_rate);
    // Trim the silence the model leaves at both ends.
    const trim = 'silenceremove=start_periods=1:start_threshold=-45dB';
    const file = voiceFile(scene.id);
    await ffmpeg([
      ...['-i', wav, '-af', `${trim},areverse,${trim},areverse`],
      ...['-c:a', 'aac', '-b:a', '96k', file],
    ]);
    console.log(`${scene.id}: ${await secondsOf(file)}s of ${scene.seconds}s`);
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
