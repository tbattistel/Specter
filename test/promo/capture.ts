// Saves what a page shows as timestamped JPEG frames, through Chromium's screencast.
// Playwright's own recorder writes low-bitrate WebM, which blurs small text.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { HEIGHT, WIDTH } from './story.js';

export interface Frame {
  file: string;
  /** Milliseconds since the epoch. */
  at: number;
}

export async function capture(page: Page, dir: string): Promise<() => Promise<Frame[]>> {
  const session = await page.context().newCDPSession(page);
  const frames: Frame[] = [];
  const writes: Promise<void>[] = [];
  session.on('Page.screencastFrame', (e) => {
    const file = path.join(dir, `${String(frames.length).padStart(5, '0')}.jpg`);
    frames.push({ file, at: (e.metadata.timestamp ?? Date.now() / 1000) * 1000 });
    writes.push(writeFile(file, Buffer.from(e.data, 'base64')));
    session.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
  });
  await session.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 95,
    maxWidth: WIDTH,
    maxHeight: HEIGHT,
  });
  return async () => {
    await session.send('Page.stopScreencast');
    await Promise.all(writes);
    return frames;
  };
}
