import { execFileSync } from 'node:child_process';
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

/** Run git in `root` (test helper; throws on failure). */
export function gitIn(root: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
}

/** `tempRepo()` turned into a git repo with one commit of whatever is in it. */
export async function tempGitRepo(setup?: (root: string) => Promise<void>): Promise<string> {
  const root = await tempRepo();
  if (setup) await setup(root);
  gitIn(root, 'init', '-q', '-b', 'main');
  // Tests write LF files; keep Windows runners' autocrlf from rewriting them on restore.
  gitIn(root, 'config', 'core.autocrlf', 'false');
  gitIn(root, 'add', '-A');
  gitIn(root, 'commit', '-q', '--allow-empty', '-m', 'initial');
  return root;
}
