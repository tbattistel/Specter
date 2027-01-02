// Finds and runs ffmpeg. It isn't a dependency of the repo, because the download is large
// and only the promo needs it: `npm run promo:setup` installs it.
import { spawn } from 'node:child_process';

async function ffmpegPath(): Promise<string> {
  if (process.env.FFMPEG_BIN) return process.env.FFMPEG_BIN;
  const name = 'ffmpeg-static';
  try {
    const found = ((await import(name)) as { default: string | null }).default;
    if (found) return found;
  } catch {
    // Not installed.
  }
  throw new Error('ffmpeg is missing: run "npm run promo:setup" first, or set FFMPEG_BIN');
}

async function run(args: string[]): Promise<{ code: number | null; log: string }> {
  const command = await ffmpegPath();
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['-hide_banner', ...args], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let log = '';
    child.stderr.on('data', (d: Buffer) => (log += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, log }));
  });
}

export async function ffmpeg(args: string[]): Promise<string> {
  const { code, log } = await run(['-y', ...args]);
  if (code !== 0) throw new Error(`ffmpeg failed (exit ${code}):\n${log.slice(-2000)}`);
  return log;
}

/** What ffmpeg prints about a file. It exits with an error because there is no output file. */
export const describeFile = async (file: string) => (await run(['-i', file])).log;

export async function secondsOf(file: string): Promise<number> {
  const t = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(await describeFile(file));
  if (!t) throw new Error(`${file} has no readable duration`);
  return Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]);
}
