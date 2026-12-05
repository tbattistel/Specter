import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { guessType, timeAgo } from '../web/src/lib/format.js';
import { parseRoute } from '../web/src/lib/routes.js';
import { tempRepo } from './helpers/tmp.js';

describe('UI helpers', () => {
  it('parses routes', () => {
    expect(parseRoute('/')).toEqual({ page: 'plans' });
    expect(parseRoute('/start/d_abc')).toEqual({ page: 'start', draftId: 'd_abc' });
    expect(parseRoute('/plans/dark-mode/')).toEqual({ page: 'plan', slug: 'dark-mode' });
    expect(parseRoute('/nope/x/y')).toEqual({ page: 'not-found', path: '/nope/x/y' });
  });

  it('guesses the plan type from the description', () => {
    expect(guessType('Add dark mode to settings')).toBe('feature');
    expect(guessType('Login page crashes when the email has a plus sign')).toBe('bugfix');
    expect(guessType("Export doesn't work on Safari")).toBe('bugfix');
    expect(guessType('Fix the typo in the footer')).toBe('bugfix');
  });

  it('formats relative times', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    expect(timeAgo('2026-12-05T11:59:50Z', now)).toBe('just now');
    expect(timeAgo('2026-12-05T11:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo('2026-12-05T09:00:00Z', now)).toBe('3 h ago');
    expect(timeAgo('2026-12-03T12:00:00Z', now)).toBe('2 days ago');
    expect(timeAgo(undefined, now)).toBe('');
  });
});

const webDir = path.resolve('dist', 'web');

describe.skipIf(!existsSync(path.join(webDir, 'index.html')))(
  'built UI (run npm run build first)',
  () => {
    it('loads nothing from the network: no CDN URLs in the HTML, JS or CSS', async () => {
      const files = [
        path.join(webDir, 'index.html'),
        ...(await readdir(path.join(webDir, 'assets'))).map((f) => path.join(webDir, 'assets', f)),
      ];
      for (const file of files.filter((f) => /\.(html|js|css)$/.test(f))) {
        const text = await readFile(file, 'utf8');
        // svelte's runtime mentions w3.org namespace URIs; those are identifiers, not fetches
        const urls =
          text.match(
            /(?:src|href)=["']https?:\/\/[^"']+|url\(["']?https?:\/\/[^)]+|@import\s+["']?https?:\/\//g,
          ) ?? [];
        expect(urls, file).toEqual([]);
      }
    });

    it('keeps the JavaScript under 150 KB gzipped', async () => {
      const html = await readFile(path.join(webDir, 'index.html'), 'utf8');
      const entries = [...html.matchAll(/<script[^>]+src="\/?([^"]+\.js)"/g)].map((m) => m[1]!);
      expect(entries.length).toBeGreaterThan(0);
      let total = 0;
      for (const e of entries) total += gzipSync(await readFile(path.join(webDir, e))).length;
      expect(total).toBeLessThan(150 * 1024);
    });
  },
);

describe('serving the UI', () => {
  it('serves assets without the token and pages only with it, uncached', async () => {
    const root = await tempRepo();
    const web = await mkdtemp(path.join(tmpdir(), 'specter-web-'));
    await mkdir(path.join(web, 'assets'));
    await writeFile(path.join(web, 'index.html'), '<!doctype html><title>UI</title>');
    await writeFile(path.join(web, 'assets', 'a.js'), 'console.log(1)');
    const { app, close } = createApp({ root, token: 'tok', webDir: web });
    try {
      const asset = await app.request('/assets/a.js');
      expect(asset.status).toBe(200);
      expect(asset.headers.get('content-type')).toMatch(/javascript/);
      expect((await app.request('/assets/../index.html')).status).not.toBe(200);
      expect((await app.request('/assets/%2e%2e/index.html')).status).not.toBe(200);

      expect((await app.request('/start/d_x')).status).toBe(401);
      const page = await app.request('/start/d_x?t=tok');
      expect(await page.text()).toContain('<title>UI</title>');
      expect(page.headers.get('cache-control')).toBe('no-store');
      expect(page.headers.get('referrer-policy')).toBe('no-referrer');
    } finally {
      close();
      await rm(web, { recursive: true, force: true });
    }
  });
});
