import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { TranscriptEntry } from '../src/acp/index.js';
import { orderTasks, Runner, type ExecuteTask, type RunRecord } from '../src/runner/index.js';
import { createApp } from '../src/server/app.js';
import { readJson, readJsonl, writeJsonAtomic } from '../src/store/fsutil.js';
import { planState } from '../src/store/paths.js';
import { getProgress } from '../src/store/progress.js';
import { sleep, tempRepo } from './helpers/tmp.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MOCK = path.join(here, 'mock-acp-agent.mjs');
const EXAMPLE = path.join(here, '..', 'examples', 'feature-dark-mode');
const [T1, T2, T3] = ['t-theme-tokens', 't-theme-store', 't-settings-toggle'] as const;
const ALL = [T3, T2, T1];

/** A repo with the example plan (ready to run) and a mock agent scripted per task. */
async function repo(status = 'ready-for-review') {
  const root = await tempRepo();
  const dir = path.join(root, '.plans', 'feature-dark-mode');
  await cp(EXAMPLE, dir, { recursive: true });
  const planFile = path.join(dir, 'plan.json');
  const json = JSON.parse(await readFile(planFile, 'utf8')) as Record<string, unknown>;
  await writeFile(planFile, JSON.stringify({ ...json, status }, null, 2));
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
  const setScript = (s: Record<string, string>) => writeFile(script, JSON.stringify(s));
  const planStatus = async () =>
    (JSON.parse(await readFile(planFile, 'utf8')) as { status: string }).status;
  return { root, home: path.join(root, 'home'), setScript, planStatus };
}

const statuses = (r: RunRecord) => Object.fromEntries(r.tasks.map((t) => [t.id, t.status]));

describe('orderTasks', () => {
  it('puts dependencies first and keeps plan order otherwise', () => {
    const t = (id: string, dependsOn: string[] = []) => ({
      id,
      title: id,
      description: '',
      dependsOn,
      requirements: [],
      acceptance: [],
    });
    const tasks = [t('t-c', ['t-b']), t('t-a'), t('t-b', ['t-a'])];
    expect(orderTasks(tasks, ['t-c', 't-b', 't-a'])).toEqual(['t-a', 't-b', 't-c']);
    expect(orderTasks(tasks, ['t-c', 't-a'])).toEqual(['t-c', 't-a']);
  });
});

describe('run queue with the mock ACP agent', () => {
  it('pauses on a failure, keeps the rest pending, and retry continues', async () => {
    const { root, home, setScript, planStatus } = await repo();
    await setScript({ [T2]: 'failure' });
    const runner = new Runner({ root, home });
    await runner.start();

    let run = await runner.startRun('feature-dark-mode', { taskIds: ALL });
    expect(run.tasks.map((t) => t.id)).toEqual([T1, T2, T3]);
    // Each run keeps the task text it ran.
    expect(run.tasks[0]?.ran).toMatchObject({ title: 'Theme tokens' });
    expect(run.tasks[0]?.ran?.acceptance.length).toBeGreaterThan(0);
    // The first run moves a ready plan to in-progress; there is no approval step.
    expect(await planStatus()).toBe('in-progress');
    await runner.idle();
    run = await runner.getRun('feature-dark-mode', run.id);
    expect(run.status).toBe('paused');
    expect(statuses(run)).toEqual({ [T1]: 'succeeded', [T2]: 'failed', [T3]: 'pending' });
    expect(run.message).toMatch(/t-theme-store failed: Tests still fail/);
    expect((await getProgress(root, 'feature-dark-mode')).tasks[T2]).toMatchObject({
      status: 'failed',
      attempts: 1,
    });

    await setScript({});
    run = await runner.retry('feature-dark-mode', run.id, T2);
    await runner.idle();
    run = await runner.getRun('feature-dark-mode', run.id);
    expect(run.status).toBe('done');
    expect(statuses(run)).toEqual({ [T1]: 'succeeded', [T2]: 'succeeded', [T3]: 'succeeded' });
    expect(run.tasks[1]).toMatchObject({ attempt: 2, summary: 'Edited the theme' });
    expect(await planStatus()).toBe('done');

    // Each attempt has its own transcript.
    const first = await readJsonl<TranscriptEntry>(
      planState.transcript(root, 'feature-dark-mode', T2, 1),
    );
    const second = await readJsonl<TranscriptEntry>(
      planState.transcript(root, 'feature-dark-mode', T2, 2),
    );
    expect(first.at(-1)).toMatchObject({ type: 'end', outcome: 'failed' });
    expect(second.at(-1)).toMatchObject({ type: 'end', outcome: 'succeeded' });
  });

  it('skip continues a paused run', async () => {
    const { root, home, setScript } = await repo();
    await setScript({ [T1]: 'no-result' });
    const runner = new Runner({ root, home });
    let run = await runner.startRun('feature-dark-mode', { taskIds: [T1, T2] });
    await runner.idle();
    expect(statuses(await runner.getRun('feature-dark-mode', run.id))).toMatchObject({
      [T1]: 'failed',
    });
    run = await runner.skip('feature-dark-mode', run.id, T1);
    await runner.idle();
    run = await runner.getRun('feature-dark-mode', run.id);
    expect(run.status).toBe('done');
    expect(statuses(run)).toEqual({ [T1]: 'skipped', [T2]: 'succeeded' });
  });

  it('cancels a hung task and resumes it later', async () => {
    const { root, home, setScript } = await repo();
    await setScript({ [T1]: 'hang' });
    const runner = new Runner({ root, home });
    let run = await runner.startRun('feature-dark-mode', { taskIds: [T1, T2] });
    await sleep(1000);
    expect((await runner.getRun('feature-dark-mode', run.id)).current).toBe(T1);
    run = await runner.cancel('feature-dark-mode', run.id);
    expect(run.status).toBe('cancelled');
    expect(statuses(run)).toEqual({ [T1]: 'failed', [T2]: 'pending' });
    expect(run.tasks[0]!.error).toBe('cancelled');

    await setScript({});
    await runner.resume('feature-dark-mode', run.id);
    await runner.idle();
    run = await runner.getRun('feature-dark-mode', run.id);
    expect(run.status).toBe('done');
    expect(statuses(run)).toEqual({ [T1]: 'succeeded', [T2]: 'succeeded' });
  });

  it('reports a task interrupted by a server restart as failed, not lost', async () => {
    const { root, home, setScript } = await repo();
    await setScript({ [T1]: 'hang' });
    const first = new Runner({ root, home });
    const run = await first.startRun('feature-dark-mode', { taskIds: [T1, T2] });
    await sleep(800);
    first.close(); // the server stops mid-task
    await first.idle();
    expect(
      (await readJson<RunRecord>(planState.run(root, 'feature-dark-mode', run.id), run)).status,
    ).toBe('running');

    const second = new Runner({ root, home });
    await second.start();
    const after = await second.getRun('feature-dark-mode', run.id);
    expect(after.status).toBe('paused');
    expect(after.tasks[0]).toMatchObject({ status: 'failed', error: /interrupted/ });
    expect(after.tasks[1]!.status).toBe('pending');
    expect((await getProgress(root, 'feature-dark-mode')).tasks[T1]!.status).toBe('failed');

    await setScript({});
    await second.retry('feature-dark-mode', run.id);
    await second.idle();
    expect((await second.getRun('feature-dark-mode', run.id)).status).toBe('done');
  });
});

describe('run queue rules', () => {
  const fast: ExecuteTask = async () => ({ outcome: 'succeeded' });

  it('needs the interview over, known tasks, and dependencies selected or done', async () => {
    const interviewing = await repo('interviewing');
    const r1 = new Runner({ root: interviewing.root, home: interviewing.home, execute: fast });
    await expect(r1.startRun('feature-dark-mode', { taskIds: [T1] })).rejects.toThrow(
      /interview is still going/,
    );
    // A plan saved as approved by an older Specter still runs.
    const old = await repo('approved');
    const r2 = new Runner({ root: old.root, home: old.home, execute: fast });
    await r2.startRun('feature-dark-mode', { taskIds: [T1] });
    await r2.idle();

    const { root, home } = await repo();
    const runner = new Runner({ root, home, execute: fast });
    await expect(runner.startRun('feature-dark-mode', { taskIds: [] })).rejects.toThrow(
      /at least one/,
    );
    await expect(runner.startRun('feature-dark-mode', { taskIds: ['t-nope'] })).rejects.toThrow(
      /t-nope/,
    );
    await expect(runner.startRun('feature-dark-mode', { taskIds: [T3] })).rejects.toThrow(
      /t-settings-toggle needs t-theme-tokens/,
    );
    await expect(
      runner.startRun('feature-dark-mode', { taskIds: [T1], agent: 'nope' }),
    ).rejects.toThrow(/unknown agent/);
    // A built-in agent whose command isn't on the PATH is refused with how to install it.
    const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
    const savedPath = process.env[pathKey];
    process.env[pathKey] = '';
    try {
      await expect(
        runner.startRun('feature-dark-mode', { taskIds: [T1], agent: 'claude' }),
      ).rejects.toThrow(
        /"claude-agent-acp" isn't installed.*npm i -g @agentclientprotocol\/claude-agent-acp/,
      );
    } finally {
      process.env[pathKey] = savedPath;
    }
    await runner.startRun('feature-dark-mode', { taskIds: [T1, T2] });
    await runner.idle();
    // T3's dependencies are done now.
    const run = await runner.startRun('feature-dark-mode', { taskIds: [T3] });
    await runner.idle();
    expect((await runner.getRun('feature-dark-mode', run.id)).status).toBe('done');
  });

  it('allows one running run per plan and replaces a paused one', async () => {
    const { root, home } = await repo();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    const execute: ExecuteTask = async () => {
      calls++;
      if (calls === 1) {
        await gate;
        return { outcome: 'failed', error: 'nope' };
      }
      return { outcome: 'succeeded' };
    };
    const runner = new Runner({ root, home, execute });
    const a = await runner.startRun('feature-dark-mode', { taskIds: [T1] });
    await expect(runner.startRun('feature-dark-mode', { taskIds: [T2] })).rejects.toThrow(
      /still running/,
    );
    release();
    await runner.idle();
    expect((await runner.getRun('feature-dark-mode', a.id)).status).toBe('paused');
    const b = await runner.startRun('feature-dark-mode', { taskIds: [T2] });
    await runner.idle();
    expect((await runner.getRun('feature-dark-mode', a.id)).status).toBe('cancelled');
    expect((await runner.getRun('feature-dark-mode', b.id)).status).toBe('done');
  });
});

describe('run endpoints', async () => {
  const { root, home } = await repo();
  const TOKEN = 'test-token';
  const executed: string[] = [];
  const server = createApp({
    root,
    token: TOKEN,
    home,
    pingMs: 60_000,
    execute: async ({ taskId, onEntry }) => {
      executed.push(taskId);
      onEntry({ t: new Date().toISOString(), type: 'stderr', text: `working on ${taskId}` });
      await sleep(50);
      return taskId === T2
        ? { outcome: 'failed', error: 'broken' }
        : { outcome: 'succeeded', reported: { status: 'success', summary: 'ok' } };
    },
  });
  afterAll(() => server.close());
  const call = (p: string, body?: unknown) =>
    server.app.request(`${p}?t=${TOKEN}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it('lists agents for the picker', async () => {
    const res = await call('/api/agents');
    const body = (await res.json()) as {
      agents: { name: string; installed: boolean; installCommand?: string }[];
      defaultAgent: string;
    };
    expect(body.agents.map((a) => a.name)).toEqual(['codex', 'cursor', 'claude', 'mock']);
    expect(body.defaultAgent).toBe('mock');
    expect(body.agents.find((a) => a.name === 'mock')?.installed).toBe(true);
    expect(body.agents.find((a) => a.name === 'claude')?.installCommand).toBe(
      'npm i -g @agentclientprotocol/claude-agent-acp',
    );
  });

  it('runs tasks with no browser connected, streams events, and exposes retry and skip', async () => {
    const events: { type: string }[] = [];
    server.watcher.subscribe((e) => events.push(e));

    // A browser tab opens the event stream and then goes away.
    const ac = new AbortController();
    const sse = await server.app.request(`/api/events?t=${TOKEN}`, { signal: ac.signal });
    expect(sse.status).toBe(200);
    ac.abort();

    const res = await call('/api/plans/feature-dark-mode/runs', { taskIds: ALL });
    expect(res.status).toBe(201);
    const { run } = (await res.json()) as { run: RunRecord };
    await server.runner.idle();

    const got = (await (
      await call(`/api/plans/feature-dark-mode/runs/${run.id}`)
    ).json()) as RunRecord;
    expect(got.status).toBe('paused');
    expect(statuses(got)).toEqual({ [T1]: 'succeeded', [T2]: 'failed', [T3]: 'pending' });
    expect(events.some((e) => e.type === 'run')).toBe(true);
    expect(events.find((e) => e.type === 'transcript')).toMatchObject({
      data: { taskId: T1, attempt: 1, entry: { text: `working on ${T1}` } },
    });

    expect((await call(`/api/plans/feature-dark-mode/runs/${run.id}/skip`, {})).status).toBe(400);
    expect((await call(`/api/plans/feature-dark-mode/runs/${run.id}/bogus`, {})).status).toBe(404);
    const skipped = await call(`/api/plans/feature-dark-mode/runs/${run.id}/skip`, { taskId: T2 });
    expect(skipped.status).toBe(200);
    await server.runner.idle();
    const done = (await (
      await call(`/api/plans/feature-dark-mode/runs/${run.id}`)
    ).json()) as RunRecord;
    expect(done.status).toBe('done');
    expect(executed).toEqual([T1, T2, T3]);

    const list = (await (await call('/api/plans/feature-dark-mode/runs')).json()) as {
      runs: RunRecord[];
    };
    expect(list.runs.map((r) => r.id)).toEqual([run.id]);
    expect((await call(`/api/plans/feature-dark-mode/runs/${run.id}/cancel`, {})).status).toBe(409);
  });

  it('rejects bad run requests', async () => {
    expect((await call('/api/plans/feature-dark-mode/runs', { taskIds: 'x' })).status).toBe(400);
    expect((await call('/api/plans/feature-dark-mode/runs/r_nope')).status).toBe(404);
    expect((await call('/api/plans/nope/runs', { taskIds: [T1] })).status).toBe(404);
  });

  it('a run file written by a crashed server is recovered at startup', async () => {
    const id = 'r_crashed';
    await writeJsonAtomic(planState.run(root, 'feature-dark-mode', id), {
      id,
      slug: 'feature-dark-mode',
      agent: 'mock',
      status: 'running',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      current: T1,
      tasks: [{ id: T1, status: 'running', attempt: 1 }],
    } satisfies RunRecord);
    const fresh = createApp({ root, token: TOKEN, home, pingMs: 60_000 });
    try {
      const res = await fresh.app.request(`/api/plans/feature-dark-mode/runs/${id}?t=${TOKEN}`);
      expect(await res.json()).toMatchObject({
        status: 'paused',
        tasks: [{ status: 'failed', error: /interrupted/ }],
      });
    } finally {
      fresh.close();
    }
  });
});
