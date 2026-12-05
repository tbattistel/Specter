import { spawn } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appendJsonl,
  readJson,
  readJsonl,
  updateJson,
  writeJsonAtomic,
} from '../../src/store/fsutil.js';
import { sleep, tempRepo } from '../helpers/tmp.js';

const root = await tempRepo();
const writer = path.resolve(import.meta.dirname, '../helpers/writer.ts');

describe('atomic writes', () => {
  it('killing the process mid-write never leaves a corrupt file', async () => {
    const file = path.join(root, 'crash', 'state.json');
    await writeJsonAtomic(file, { i: -1, end: true });
    for (let round = 0; round < 8; round++) {
      const child = spawn(process.execPath, ['--import', 'tsx', writer, file], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      await new Promise<void>((r) => child.stdout.once('data', () => r()));
      await sleep(30 + Math.random() * 120);
      child.kill('SIGKILL');
      await new Promise((r) => child.once('exit', r));
      const value = JSON.parse(await readFile(file, 'utf8')) as { end: boolean };
      expect(value.end).toBe(true);
    }
    // Leftover temp files are harmless and never read as state.
    const names = await readdir(path.dirname(file));
    expect(names.filter((n) => !n.endsWith('.tmp'))).toEqual(['state.json']);
  });

  it('readJson returns the fallback for a missing file', async () => {
    expect(await readJson(path.join(root, 'missing.json'), 42)).toBe(42);
  });

  it('updateJson serializes concurrent read-modify-write updates', async () => {
    const file = path.join(root, 'counter.json');
    await Promise.all(
      Array.from({ length: 20 }, () => updateJson(file, { n: 0 }, (v) => ({ n: v.n + 1 }))),
    );
    expect(await readJson(file, { n: 0 })).toEqual({ n: 20 });
  });
});

describe('JSONL', () => {
  it('skips a partial last line and keeps appending on a fresh line', async () => {
    const file = path.join(root, 'log.jsonl');
    await appendJsonl(file, { a: 1 });
    await writeFile(file, (await readFile(file, 'utf8')) + '{"a": 2, "cut', 'utf8');
    await appendJsonl(file, { a: 3 });
    expect(await readJsonl(file)).toEqual([{ a: 1 }, { a: 3 }]);
  });
});
