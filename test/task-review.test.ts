import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildTaskPrompt, parseResultLine } from '../src/acp/index.js';
import { loadPlan } from '../src/plan/load.js';
import { Runner, RunError } from '../src/runner/index.js';
import { getTaskReview, taskFileDiff } from '../src/runner/review.js';
import { createApp } from '../src/server/app.js';
import { getProgress } from '../src/store/progress.js';
import { gitIn, tempGitRepo } from './helpers/tmp.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MOCK = path.join(here, 'mock-acp-agent.mjs');
const EXAMPLE = path.join(here, '..', 'examples', 'feature-dark-mode');
const SLUG = 'feature-dark-mode';
const [T1, T2, T3] = ['t-theme-tokens', 't-theme-store', 't-settings-toggle'] as const;

async function repo() {
  let setScript!: (s: Record<string, unknown>) => Promise<void>;
  const root = await tempGitRepo(async (r) => {
    const dir = path.join(r, '.plans', SLUG);
    await cp(EXAMPLE, dir, { recursive: true });
    const planFile = path.join(dir, 'plan.json');
    const json = JSON.parse(await readFile(planFile, 'utf8')) as Record<string, unknown>;
    await writeFile(planFile, JSON.stringify({ ...json, status: 'approved' }, null, 2));
    const script = path.join(r, 'script.json');
    await writeFile(script, '{}');
    await writeFile(
      path.join(r, '.plans', 'specter.config.json'),
      JSON.stringify({
        defaultAgent: 'mock',
        agents: {
          mock: { command: process.execPath, args: [MOCK], env: { MOCK_ACP_SCRIPT: script } },
        },
      }),
    );
    await writeFile(path.join(r, '.gitignore'), 'script.json\n.plans/.specter/\n');
    await mkdir(path.join(r, 'src'), { recursive: true });
    await writeFile(path.join(r, 'src', 'app.ts'), 'export const app = 1;\n');
    await writeFile(path.join(r, 'src', 'old.ts'), 'export const old = 1;\n');
    setScript = (s) => writeFile(script, JSON.stringify(s));
  });
  const runner = new Runner({ root, home: path.join(root, 'home') });
  await runner.start();
  const run = async (taskIds: string[]) => {
    const r = await runner.startRun(SLUG, { taskIds });
    await runner.idle();
    return runner.getRun(SLUG, r.id);
  };
  return { root, runner, run, setScript };
}

describe('result line notes for the reviewer', () => {
  it('reads reviewFocus, deviations and testsAdded, and keeps old lines working', () => {
    expect(parseResultLine('SPECTER_RESULT {"status":"success","summary":"ok"}')).toEqual({
      status: 'success',
      summary: 'ok',
    });
    const r = parseResultLine(
      'SPECTER_RESULT {"status":"success","reviewFocus":[{"file":"a.ts","line":3,"why":"x"},{"file":"b.ts","why":"y"},{"file":"c.ts","why":"z"},{"file":"d.ts","why":"w"}],"deviations":["kept it local"],"testsAdded":["test/a.test.ts"]}',
    );
    expect(r?.reviewFocus).toEqual([
      { file: 'a.ts', line: 3, why: 'x' },
      { file: 'b.ts', why: 'y' },
      { file: 'c.ts', why: 'z' },
    ]);
    expect(r?.deviations).toEqual(['kept it local']);
    expect(r?.testsAdded).toEqual(['test/a.test.ts']);
  });

  it('drops a malformed field and keeps the status', () => {
    const r = parseResultLine(
      'SPECTER_RESULT {"status":"success","reviewFocus":"look at a.ts","deviations":[1,""],"testsAdded":{}}',
    );
    expect(r).toEqual({ status: 'success', summary: undefined });
  });

  it('asks for the fields in the task prompt', async () => {
    const { plan } = await loadPlan(EXAMPLE);
    const prompt = buildTaskPrompt(plan!, T1);
    for (const f of ['"reviewFocus"', '"deviations"', '"testsAdded"']) expect(prompt).toContain(f);
  });
});

describe('task review card', () => {
  it('records changed files, flags and the agent notes after each attempt', async () => {
    const { root, run, setScript } = await repo();
    await setScript({
      [T1]: {
        write: {
          'db/migrations/001.sql': 'ALTER TABLE users ADD COLUMN theme text;\n',
          'src/app.ts': 'export const app = 2;\nexport const theme = 1;\n',
        },
        result: {
          reviewFocus: [{ file: 'src/app.ts', line: 2, why: 'new export' }],
          testsAdded: ['test/theme.test.ts'],
        },
      },
    });
    const r = await run([T1]);
    expect(r.tasks[0]!.review).toEqual({
      attempt: 1,
      level: 'needs-human',
      files: 2,
      added: 3,
      removed: 1,
      flags: 2,
    });
    const review = (await getTaskReview(root, SLUG, T1, 1))!;
    expect(review.files.map((f) => [f.path, f.status])).toEqual([
      ['db/migrations/001.sql', 'added'],
      ['src/app.ts', 'modified'],
    ]);
    expect(review.humanReview!.flags.map((f) => f.category)).toEqual(['schema']);
    expect(review.humanReview!.mismatch).toMatch(/no test file changed/);
    expect(review.humanReview!.focus).toEqual([{ file: 'src/app.ts', line: 2, why: 'new export' }]);

    const d = await taskFileDiff(root, review, 'src/app.ts');
    expect(d?.diff).toContain('+export const theme = 1;');
    expect(await taskFileDiff(root, review, '../../etc/passwd')).toBeUndefined();
  });

  it('labels a quiet change low risk, and a deviation alone needs a look', async () => {
    const { root, run, setScript } = await repo();
    await setScript({
      [T1]: { write: { 'src/app.ts': 'export const app = 3;\n' } },
      [T2]: {
        write: { 'src/two.ts': 'export {};\n' },
        result: { deviations: ['skipped the cache'] },
      },
    });
    const r = await run([T1, T2]);
    expect(r.tasks.map((t) => t.review?.level)).toEqual(['low-risk', 'needs-human']);
    expect((await getTaskReview(root, SLUG, T2, 1))!.humanReview!.deviations).toEqual([
      'skipped the cache',
    ]);
  });

  it('reports no files changed', async () => {
    const { run } = await repo();
    const r = await run([T1]);
    expect(r.tasks[0]!.review).toMatchObject({ files: 0, level: 'low-risk' });
  });

  it('serves the card and a file diff over the API', async () => {
    const { root, run, setScript } = await repo();
    await setScript({ [T1]: { write: { 'src/app.ts': 'export const app = 4;\n' } } });
    await run([T1]);
    const server = createApp({ root, token: 'tok', home: path.join(root, 'home') });
    const get = (p: string) => server.app.request(p, { headers: { 'x-specter-token': 'tok' } });
    const res = await get(`/api/plans/${SLUG}/tasks/${T1}/reviews/1`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { review: { totals: unknown } }).review.totals).toEqual({
      files: 1,
      added: 1,
      removed: 1,
    });
    const diff = await get(`/api/plans/${SLUG}/tasks/${T1}/reviews/1/diff?file=src%2Fapp.ts`);
    expect(((await diff.json()) as { diff: string }).diff).toContain('+export const app = 4;');
    expect((await get(`/api/plans/${SLUG}/tasks/${T1}/reviews/1/diff?file=nope`)).status).toBe(404);
    expect((await get(`/api/plans/${SLUG}/tasks/${T1}/reviews/9`)).status).toBe(404);
    server.close();
  });
});

describe('undo one task', () => {
  it('puts back what one attempt changed and keeps later tasks’ other files', async () => {
    const { root, runner, run, setScript } = await repo();
    await setScript({
      [T1]: {
        write: {
          'src/app.ts': 'export const app = 2;\n',
          'src/new/deep.ts': 'export {};\n',
          'src/old.ts': null,
        },
      },
      [T2]: { write: { 'src/two.ts': 'export const two = 2;\n' } },
    });
    await run([T1, T2]);
    const headBefore = gitIn(root, 'rev-parse', 'HEAD');
    const cached = gitIn(root, 'diff', '--cached', '--name-only');

    const review = await runner.undo(SLUG, T1, 1);
    expect(review.undo).toMatchObject({
      restored: ['src/app.ts', 'src/old.ts'],
      deleted: ['src/new/deep.ts'],
    });
    expect(await readFile(path.join(root, 'src', 'app.ts'), 'utf8')).toBe(
      'export const app = 1;\n',
    );
    expect(await readFile(path.join(root, 'src', 'old.ts'), 'utf8')).toBe(
      'export const old = 1;\n',
    );
    expect(existsSync(path.join(root, 'src', 'new'))).toBe(false);
    expect(await readFile(path.join(root, 'src', 'two.ts'), 'utf8')).toBe(
      'export const two = 2;\n',
    );
    expect(gitIn(root, 'rev-parse', 'HEAD')).toBe(headBefore);
    expect(gitIn(root, 'diff', '--cached', '--name-only')).toBe(cached);

    expect((await getProgress(root, SLUG)).tasks[T1]?.status).toBe('pending');
    const runs = await runner.listRuns(SLUG);
    expect(runs.at(-1)!.tasks.find((t) => t.id === T1)!.review?.undone).toBe(true);
    await expect(runner.undo(SLUG, T1, 1)).rejects.toThrow(/already undone/);
  });

  it('undoes nothing when a later task changed the same file', async () => {
    const { root, runner, run, setScript } = await repo();
    await setScript({
      [T1]: { write: { 'src/app.ts': 'export const app = 2;\n', 'src/a.ts': 'a\n' } },
      [T2]: { write: { 'src/app.ts': 'export const app = 3;\n' } },
    });
    await run([T1, T2]);
    const err = await runner.undo(SLUG, T1, 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RunError);
    expect((err as RunError).status).toBe(409);
    expect((err as Error).message).toMatch(
      /undid nothing: this file changed after the task: src\/app\.ts/,
    );
    expect(await readFile(path.join(root, 'src', 'app.ts'), 'utf8')).toBe(
      'export const app = 3;\n',
    );
    expect(existsSync(path.join(root, 'src', 'a.ts'))).toBe(true);
    // No undo snapshot is left behind.
    expect(gitIn(root, 'for-each-ref', `refs/specter/${SLUG}/${T1}/1/undo`)).toBe('');
  });

  it('leaves commits the agent made and restores their files as uncommitted changes', async () => {
    const { root, runner } = await repo();
    const { startCheckpoint, finishCheckpoint } = await import('../src/runner/checkpoint.js');
    const { buildTaskReview } = await import('../src/runner/review.js');
    const cp0 = await startCheckpoint(root, SLUG, T3, 1);
    await writeFile(path.join(root, 'src', 'app.ts'), 'export const app = 9;\n');
    gitIn(root, 'commit', '-qam', 'agent commit');
    const cp1 = await finishCheckpoint(root, SLUG, T3, 1, cp0);
    await buildTaskReview({
      root,
      slug: SLUG,
      taskId: T3,
      attempt: 1,
      runId: 'r_none',
      agent: 'mock',
      outcome: 'succeeded',
      checkpoint: cp1,
    });
    const commit = gitIn(root, 'rev-parse', 'HEAD');
    await runner.undo(SLUG, T3, 1);
    expect(gitIn(root, 'rev-parse', 'HEAD')).toBe(commit);
    expect(await readFile(path.join(root, 'src', 'app.ts'), 'utf8')).toBe(
      'export const app = 1;\n',
    );
    expect(gitIn(root, 'status', '--porcelain', 'src/app.ts').trim()).toBe('M src/app.ts');
  });

  it('refuses while a run is going', async () => {
    const { runner, setScript } = await repo();
    await setScript({ [T1]: { write: { 'src/x.ts': 'x\n' } }, [T2]: 'cancel' });
    await runner.startRun(SLUG, { taskIds: [T1, T2] });
    for (let i = 0; i < 100 && !(await getTaskReview(runner['root'], SLUG, T1, 1)); i++)
      await new Promise((r) => setTimeout(r, 50));
    await expect(runner.undo(SLUG, T1, 1)).rejects.toThrow(/is running/);
    const [r] = await runner.listRuns(SLUG);
    await runner.cancel(SLUG, r!.id);
  });
});
