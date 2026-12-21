import { cp, mkdir, readFile, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { changedPaths, listRefs } from '../src/git/index.js';
import { checkpointRef, pruneCheckpoints, startCheckpoint } from '../src/runner/checkpoint.js';
import { Runner, type RunRecord } from '../src/runner/index.js';
import { gitIn, tempGitRepo, tempRepo } from './helpers/tmp.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MOCK = path.join(here, 'mock-acp-agent.mjs');
const EXAMPLE = path.join(here, '..', 'examples', 'feature-dark-mode');
const SLUG = 'feature-dark-mode';
const T1 = 't-theme-tokens';

/** Put the approved example plan and a scripted mock agent into `root`. */
async function setupPlan(root: string) {
  const dir = path.join(root, '.plans', SLUG);
  await cp(EXAMPLE, dir, { recursive: true });
  const planFile = path.join(dir, 'plan.json');
  const json = JSON.parse(await readFile(planFile, 'utf8')) as Record<string, unknown>;
  await writeFile(planFile, JSON.stringify({ ...json, status: 'approved' }, null, 2));
  const script = path.join(root, 'script.json');
  await writeFile(script, '{}');
  await writeFile(
    path.join(root, '.plans', 'specter.config.json'),
    JSON.stringify({
      defaultAgent: 'mock',
      agents: {
        mock: { command: process.execPath, args: [MOCK], env: { MOCK_ACP_SCRIPT: script } },
      },
    }),
  );
  await writeFile(path.join(root, '.gitignore'), '*.log\nscript.json\n');
  await mkdir(path.join(root, 'src'), { recursive: true });
  await writeFile(path.join(root, 'src', 'dirty.ts'), 'export const x = 1;\n');
  await writeFile(path.join(root, 'src', 'keep.ts'), 'export const k = 1;\n');
  return (s: Record<string, unknown>) => writeFile(script, JSON.stringify(s));
}

async function runOnce(root: string, taskIds = [T1]): Promise<RunRecord> {
  const runner = new Runner({ root, home: path.join(root, 'home') });
  await runner.start();
  const run = await runner.startRun(SLUG, { taskIds });
  await runner.idle();
  return runner.getRun(SLUG, run.id);
}

describe('checkpoints around task attempts', () => {
  it('snapshots before and after without touching the branch, the index or other files', async () => {
    let setScript!: (s: Record<string, unknown>) => Promise<void>;
    const root = await tempGitRepo(async (r) => {
      setScript = await setupPlan(r);
    });
    // Dirty before the run: an edit and a staged edit the task must not touch.
    await writeFile(path.join(root, 'src', 'dirty.ts'), 'export const x = 2;\n');
    await writeFile(path.join(root, 'src', 'keep.ts'), 'export const k = 2;\n');
    gitIn(root, 'add', 'src/keep.ts');
    const headBefore = gitIn(root, 'rev-parse', 'HEAD').trim();
    const cachedBefore = gitIn(root, 'diff', '--cached', '--name-only');
    await setScript({
      [T1]: {
        write: { 'src/theme.ts': 'export const theme = "dark";\n', 'debug.log': 'noise\n' },
      },
    });

    const run = await runOnce(root);
    const task = run.tasks[0]!;
    expect(task.status).toBe('succeeded');
    expect(task.checkpoint).toMatchObject({ headBefore, headAfter: headBefore, commits: 0 });
    const cp = task.checkpoint as { before: string; after: string };

    // Only the agent's new file differs; the ignored log and Specter's state are left out.
    expect(await changedPaths(root, cp.before, cp.after)).toEqual(['src/theme.ts']);
    const tree = gitIn(root, 'ls-tree', '-r', '--name-only', cp.after);
    expect(tree).toContain('src/dirty.ts');
    expect(tree).not.toContain('debug.log');
    expect(tree).not.toContain('.plans/.specter');

    // The repo itself is as the user left it.
    expect(gitIn(root, 'rev-parse', 'HEAD').trim()).toBe(headBefore);
    expect(gitIn(root, 'diff', '--cached', '--name-only')).toBe(cachedBefore);
    expect(gitIn(root, 'branch', '--show-current').trim()).toBe('main');
    expect(await readFile(path.join(root, 'src', 'dirty.ts'), 'utf8')).toBe(
      'export const x = 2;\n',
    );
    expect(await listRefs(root, `refs/specter/${SLUG}/${T1}/`)).toEqual([
      checkpointRef(SLUG, T1, 1, 'after'),
      checkpointRef(SLUG, T1, 1, 'before'),
    ]);
  });

  it('counts commits the agent made', async () => {
    const root = await tempGitRepo(async (r) => {
      await setupPlan(r);
    });
    const cp = await startCheckpoint(root, SLUG, T1, 1);
    await writeFile(path.join(root, 'a.txt'), 'a');
    gitIn(root, 'add', 'a.txt');
    gitIn(root, 'commit', '-qm', 'agent commit');
    const { finishCheckpoint } = await import('../src/runner/checkpoint.js');
    const done = await finishCheckpoint(root, SLUG, T1, 1, cp);
    expect(done).toMatchObject({ commits: 1 });
    const { before, after } = done as { before: string; after: string };
    expect(await changedPaths(root, before, after)).toEqual(['a.txt']);
  });

  it('sees a same-size edit made in the same second as the commit (racy git)', async () => {
    const { finishCheckpoint } = await import('../src/runner/checkpoint.js');
    for (let i = 0; i < 5; i++) {
      const root = await tempGitRepo(async (r) => {
        await writeFile(path.join(r, 'v.ts'), 'export const v = 1;\n');
      });
      const file = path.join(root, 'v.ts');
      const { mtime } = await stat(file);
      const cp = await startCheckpoint(root, SLUG, T1, 1);
      // Same size and mtime as the index entry, and an index no newer than the file: git's
      // stat data can't tell, only its check for "racily clean" entries can. That check
      // needs Specter's private index copy to keep the real index's timestamp.
      await writeFile(file, 'export const v = 2;\n');
      await utimes(file, mtime, mtime);
      await utimes(path.join(root, '.git', 'index'), mtime, mtime);
      const done = (await finishCheckpoint(root, SLUG, T1, 1, cp)) as {
        before: string;
        after: string;
      };
      expect(await changedPaths(root, done.before, done.after)).toEqual(['v.ts']);
    }
  });

  it('works in a repo with no commits and no user identity', async () => {
    const root = await tempRepo();
    gitIn(root, 'init', '-q');
    await writeFile(path.join(root, 'a.txt'), 'a');
    const cp = await startCheckpoint(root, SLUG, T1, 1);
    expect(cp).toMatchObject({ before: expect.any(String) });
    expect(cp).not.toHaveProperty('headBefore', expect.anything());
  });

  it('runs tasks as before outside a git repo, with the review unavailable', async () => {
    const root = await tempRepo();
    await setupPlan(root);
    const run = await runOnce(root);
    expect(run.tasks[0]!.status).toBe('succeeded');
    expect(run.tasks[0]!.checkpoint).toEqual({
      unavailable: 'this folder is not a git repository',
    });
  });

  it('keeps the snapshots of the three newest attempts', async () => {
    const root = await tempGitRepo(async (r) => {
      await setupPlan(r);
    });
    for (let a = 1; a <= 4; a++) await startCheckpoint(root, SLUG, T1, a);
    expect(await pruneCheckpoints(root, SLUG, T1)).toEqual([1]);
    const refs = await listRefs(root, `refs/specter/${SLUG}/${T1}/`);
    expect(refs.some((r) => r.includes('/1/'))).toBe(false);
    expect(refs).toHaveLength(3);
  });
});
