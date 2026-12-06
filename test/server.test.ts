import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXIT, main } from '../src/cli/main.js';
import {
  ensureServer,
  isHealthy,
  readServerInfo,
  serverInfoFile,
  serverUrl,
  stopServer,
} from '../src/server/lifecycle.js';
import { writeJsonAtomic } from '../src/store/fsutil.js';
import { tempRepo } from './helpers/tmp.js';

const root = await tempRepo();

beforeAll(async () => {
  process.env.SPECTER_HOME = await mkdtemp(path.join(tmpdir(), 'specter-home-'));
  delete process.env.SPECTER_NO_SERVER;
});
afterAll(async () => {
  await stopServer(root);
  await rm(process.env.SPECTER_HOME!, { recursive: true, force: true, maxRetries: 5 });
});

describe('server lifecycle', () => {
  it('starts one detached server and reuses it', async () => {
    const [a, b] = await Promise.all([ensureServer(root), ensureServer(root)]);
    expect(a.info.pid).toBe(b.info.pid);
    expect(a.info.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const c = await ensureServer(root);
    expect(c).toMatchObject({ reused: true, info: { pid: a.info.pid } });
    expect(await isHealthy(c.info)).toBe(true);
  });

  it('open --print-url prints the URL without a browser', async () => {
    const out: string[] = [];
    const code = await main(['open', '--print-url', '--root', root], {
      out: (l) => out.push(l),
      err: () => {},
    });
    const info = await readServerInfo(root);
    expect(code).toBe(EXIT.OK);
    expect(out).toEqual([`${info!.url}/?t=${info!.token}`]);
  });

  it('requires the token over HTTP, and the info file holds it', async () => {
    const info = (await readServerInfo(root))!;
    expect(info.token.length).toBeGreaterThan(16);
    expect((await fetch(`${info.url}/api/health`)).status).toBe(401);
    expect((await fetch(serverUrl(info, '/api/health'))).status).toBe(200);
  });

  it('stop stops it, and a stale info file is replaced on the next start', async () => {
    const before = await readServerInfo(root);
    expect((await stopServer(root))?.pid).toBe(before!.pid);
    expect(await isHealthy(before!)).toBe(false);

    await writeJsonAtomic(serverInfoFile(root), { ...before!, pid: 999_999, port: 1 });
    const fresh = await ensureServer(root);
    expect(fresh.reused).toBe(false);
    expect(fresh.info.pid).not.toBe(999_999);
  });
});
