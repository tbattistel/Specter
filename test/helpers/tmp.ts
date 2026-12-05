import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

/** A temp repo root with an empty .plans folder, removed after the test file. */
export async function tempRepo(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'specter-repo-'));
  await mkdir(path.join(root, '.plans'));
  afterAll(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  return root;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
