import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/cli/main.js';
import { assetName, parseSums, releaseBaseUrl, sha256, updateBinary } from '../src/update/index.js';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'specter-update-'));
});
afterAll(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));

/** A fake release folder: name → contents, served by a fetch stand-in. */
function release(files: Record<string, string | Uint8Array>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const name = String(input).split('/').pop()!;
    const body = files[name];
    return body === undefined
      ? new Response('not found', { status: 404 })
      : new Response(typeof body === 'string' ? body : new Uint8Array(body));
  }) as typeof fetch;
}

const NEW = new TextEncoder().encode('new binary');
const sums = (data: Uint8Array, name = 'specter-linux-x64') => `${sha256(data)}  ${name}\n`;

describe('release assets', () => {
  it('names the binary for each platform', () => {
    expect(assetName('linux', 'x64')).toBe('specter-linux-x64');
    expect(assetName('linux', 'arm64')).toBe('specter-linux-arm64');
    expect(assetName('darwin', 'arm64')).toBe('specter-darwin-arm64');
    expect(assetName('darwin', 'x64')).toBe('specter-darwin-x64');
    expect(assetName('win32', 'x64')).toBe('specter-windows-x64.exe');
    expect(assetName('win32', 'arm64')).toBe('specter-windows-x64.exe');
    expect(() => assetName('freebsd', 'x64')).toThrow(/freebsd/);
    expect(() => assetName('linux', 'ia32')).toThrow(/ia32/);
  });

  it('downloads from the latest release, a version, or SPECTER_DOWNLOAD_URL', () => {
    const gh = 'https://github.com/tbattistel/Specter/releases';
    expect(releaseBaseUrl(undefined, {})).toBe(`${gh}/latest/download`);
    expect(releaseBaseUrl('0.2.0', {})).toBe(`${gh}/download/v0.2.0`);
    expect(releaseBaseUrl('v0.1.0-rc.1', {})).toBe(`${gh}/download/v0.1.0-rc.1`);
    expect(releaseBaseUrl('0.2.0', { SPECTER_DOWNLOAD_URL: 'http://x/rel/' })).toBe('http://x/rel');
  });

  it('parses SHA256SUMS', () => {
    const a = 'a'.repeat(64);
    const b = 'B'.repeat(64);
    expect(parseSums(`${a}  one\r\n${b} *two\nnot a line\n`)).toEqual(
      new Map([
        ['one', a],
        ['two', 'b'.repeat(64)],
      ]),
    );
  });
});

describe('updateBinary', () => {
  const opts = (exePath: string, f: typeof fetch) => ({
    exePath,
    baseUrl: 'http://release',
    platform: 'linux' as const,
    arch: 'x64',
    fetch: f,
  });

  it('replaces the binary with the checked download', async () => {
    const exe = path.join(dir, 'a');
    await writeFile(exe, 'old binary');
    const result = await updateBinary(
      opts(exe, release({ SHA256SUMS: sums(NEW), 'specter-linux-x64': NEW })),
    );
    expect(result).toMatchObject({ status: 'updated', asset: 'specter-linux-x64' });
    expect(await readFile(exe, 'utf8')).toBe('new binary');
  });

  it('reports unchanged when the release is the installed binary', async () => {
    const exe = path.join(dir, 'b');
    await writeFile(exe, NEW);
    const result = await updateBinary(
      opts(exe, release({ SHA256SUMS: sums(NEW), 'specter-linux-x64': NEW })),
    );
    expect(result.status).toBe('unchanged');
  });

  it('refuses a download whose checksum does not match, changing nothing', async () => {
    const exe = path.join(dir, 'c');
    await writeFile(exe, 'old binary');
    const tampered = new TextEncoder().encode('tampered');
    await expect(
      updateBinary(opts(exe, release({ SHA256SUMS: sums(NEW), 'specter-linux-x64': tampered }))),
    ).rejects.toThrow(/checksum mismatch.*Nothing was changed/);
    expect(await readFile(exe, 'utf8')).toBe('old binary');
  });

  it('fails when SHA256SUMS has no entry or a download fails', async () => {
    const exe = path.join(dir, 'd');
    await writeFile(exe, 'old binary');
    await expect(
      updateBinary(opts(exe, release({ SHA256SUMS: sums(NEW, 'other') }))),
    ).rejects.toThrow(/no entry for specter-linux-x64/);
    await expect(updateBinary(opts(exe, release({})))).rejects.toThrow(/answered 404/);
    expect(await readFile(exe, 'utf8')).toBe('old binary');
  });

  it('on Windows, moves the running binary aside first', async () => {
    const exe = path.join(dir, 'e.exe');
    await writeFile(exe, 'old binary');
    await updateBinary({
      ...opts(exe, release({ SHA256SUMS: sums(NEW, 'specter-windows-x64.exe') })),
      platform: 'win32',
      fetch: release({
        SHA256SUMS: sums(NEW, 'specter-windows-x64.exe'),
        'specter-windows-x64.exe': NEW,
      }),
    });
    expect(await readFile(exe, 'utf8')).toBe('new binary');
    expect(await readFile(`${exe}.old`, 'utf8')).toBe('old binary');
  });
});

describe('specter update', () => {
  it('explains that it only updates the standalone binary', async () => {
    const err: string[] = [];
    const code = await main(['update'], { out: () => {}, err: (l) => err.push(l) });
    expect(code).toBe(1);
    expect(err.join('\n')).toMatch(/runs on Node.*standalone binary/);
  });
});
