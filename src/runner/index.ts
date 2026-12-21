import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  loadConfig,
  resolveAgent,
  runPlanTask,
  type RunOutcome,
  type TranscriptEntry,
} from '../acp/index.js';
import { loadPlan } from '../plan/load.js';
import type { PlanJson, PlanTask } from '../plan/types.js';
import { newId, readJson, updateJson, writeJsonAtomic } from '../store/fsutil.js';
import { planState, stateDir } from '../store/paths.js';
import { planDirForSlug } from '../store/plans.js';
import { getProgress, setTaskProgress, type TaskRunStatus } from '../store/progress.js';
import { finishCheckpoint, startCheckpoint, type CheckpointState } from './checkpoint.js';

/** A run's state: running a task, paused on a failure, finished, or cancelled. */
export type RunStatus = 'running' | 'paused' | 'done' | 'cancelled';

export interface RunTask {
  id: string;
  status: TaskRunStatus;
  /** Attempt number of the latest try; names its transcript. */
  attempt?: number;
  outcome?: RunOutcome;
  error?: string;
  /** The agent's own summary from its result line. */
  summary?: string;
  startedAt?: string;
  endedAt?: string;
  /** Git snapshots taken before and after the latest attempt. */
  checkpoint?: CheckpointState;
}

/** `runs/<runId>.json`: one queue of tasks, in dependency order. */
export interface RunRecord {
  id: string;
  slug: string;
  agent: string;
  status: RunStatus;
  createdAt: string;
  updatedAt: string;
  tasks: RunTask[];
  /** The task running now. */
  current?: string;
  /** Why the run is paused or cancelled. */
  message?: string;
}

export interface ExecuteArgs {
  root: string;
  slug: string;
  taskId: string;
  attempt: number;
  agent: string;
  signal: AbortSignal;
  onEntry: (entry: TranscriptEntry) => void;
}

export interface ExecuteResult {
  outcome: RunOutcome;
  error?: string;
  reported?: { status: string; summary?: string };
}

/** Runs one task; by default a fresh ACP agent session (`runPlanTask`). */
export type ExecuteTask = (args: ExecuteArgs) => Promise<ExecuteResult>;

export type RunnerEvent =
  | { type: 'run'; slug: string; data: RunRecord }
  | {
      type: 'transcript';
      slug: string;
      data: {
        slug: string;
        runId: string;
        taskId: string;
        attempt: number;
        entry: TranscriptEntry;
      };
    };

export interface RunnerOptions {
  root: string;
  execute?: ExecuteTask;
  onEvent?: (e: RunnerEvent) => void;
  /** Folder holding `.specter/config.json`; defaults to the user's home. */
  home?: string;
  /** Take git snapshots around each attempt (default true; skipped outside git repos). */
  checkpoints?: boolean;
}

export class RunError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

const RUNNABLE_PLAN = new Set(['approved', 'in-progress', 'done']);
const FINISHED = new Set<TaskRunStatus>(['succeeded', 'skipped']);
const INTERRUPTED = 'interrupted: the server stopped while this task was running';

interface Active {
  record: RunRecord;
  controller?: AbortController;
  loop?: Promise<void>;
}

const now = () => new Date().toISOString();

/**
 * Order `ids` so each task comes after the selected tasks it depends on, keeping plan
 * order otherwise.
 */
export function orderTasks(tasks: PlanTask[], ids: string[]): string[] {
  const selected = new Set(ids);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const out: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (id: string) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting')
      throw new RunError(400, `tasks depend on each other in a cycle at ${id}`);
    state.set(id, 'visiting');
    for (const dep of byId.get(id)?.dependsOn ?? []) if (selected.has(dep)) visit(dep);
    state.set(id, 'done');
    out.push(id);
  };
  for (const t of tasks) if (selected.has(t.id)) visit(t.id);
  return out;
}

/**
 * The run queue. The server owns it: it runs the selected tasks of a plan one at a time
 * in dependency order, pauses on a failure and keeps the rest pending. Retry, skip,
 * cancel and resume act on a run. Every change is saved to `runs/<runId>.json` and
 * `progress.json`, so a server restart reports an interrupted task as failed.
 */
export class Runner {
  private readonly root: string;
  private readonly execute: ExecuteTask;
  private readonly onEvent?: (e: RunnerEvent) => void;
  private readonly home?: string;
  private readonly checkpoints: boolean;
  private readonly active = new Map<string, Active>();
  private closed = false;

  constructor(opts: RunnerOptions) {
    this.root = opts.root;
    this.home = opts.home;
    this.checkpoints = opts.checkpoints ?? true;
    this.onEvent = opts.onEvent;
    this.execute =
      opts.execute ??
      ((a) =>
        runPlanTask({
          root: a.root,
          plan: a.slug,
          taskId: a.taskId,
          attempt: a.attempt,
          agent: a.agent,
          signal: a.signal,
          onEntry: a.onEntry,
          home: this.home,
        }));
  }

  /** Report runs left `running` by a server that stopped as paused, with the task failed. */
  async start(): Promise<void> {
    const plansState = path.join(stateDir(this.root), 'plans');
    for (const slug of await readdir(plansState).catch(() => [] as string[])) {
      for (const record of await this.listRuns(slug)) {
        if (record.status !== 'running' || this.active.has(record.id)) continue;
        for (const t of record.tasks) {
          if (t.status !== 'running') continue;
          Object.assign(t, {
            status: 'failed',
            outcome: 'crashed',
            error: INTERRUPTED,
            endedAt: now(),
          });
          await setTaskProgress(this.root, slug, t.id, { status: 'failed', error: INTERRUPTED });
        }
        record.status = 'paused';
        record.current = undefined;
        record.message = INTERRUPTED;
        await this.save(record);
      }
    }
  }

  /** Stop running agents without recording anything; the next `start` reports them. */
  close(): void {
    this.closed = true;
    for (const a of this.active.values()) a.controller?.abort();
  }

  /** Resolves when no run is executing (for tests and shutdown). */
  async idle(): Promise<void> {
    for (;;) {
      const loops = [...this.active.values()].map((a) => a.loop).filter(Boolean);
      if (!loops.length) return;
      await Promise.all(loops);
    }
  }

  async listRuns(slug: string): Promise<RunRecord[]> {
    const dir = path.dirname(planState.run(this.root, slug, 'x'));
    const names = await readdir(dir).catch(() => [] as string[]);
    const runs = await Promise.all(
      names
        .filter((n) => n.endsWith('.json'))
        .map((n) => {
          const id = n.slice(0, -5);
          return this.active.get(id)?.record ?? readJson<RunRecord | null>(path.join(dir, n), null);
        }),
    );
    return runs
      .filter((r): r is RunRecord => !!r)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getRun(slug: string, runId: string): Promise<RunRecord> {
    const record =
      this.active.get(runId)?.record ??
      (await readJson<RunRecord | null>(planState.run(this.root, slug, runId), null));
    if (!record || record.slug !== slug) throw new RunError(404, `no run "${runId}"`);
    return record;
  }

  /** Start a run of `taskIds` (any order) with `agent` (default: the configured default). */
  async startRun(slug: string, opts: { taskIds: string[]; agent?: string }): Promise<RunRecord> {
    if (this.closed) throw new RunError(409, 'the server is stopping');
    const plan = await this.loadPlanJson(slug);
    if (!RUNNABLE_PLAN.has(plan.status))
      throw new RunError(409, `approve the plan before running tasks (it is ${plan.status})`);
    const ids = [...new Set(opts.taskIds ?? [])];
    if (!ids.length) throw new RunError(400, 'select at least one task');
    const known = new Set(plan.tasks.map((t) => t.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) throw new RunError(400, `unknown task ${unknown.join(', ')}`);

    // Dependencies outside the selection must already be done.
    const progress = await getProgress(this.root, slug);
    const selected = new Set(ids);
    const missing = plan.tasks
      .filter((t) => selected.has(t.id))
      .flatMap((t) =>
        t.dependsOn
          .filter((d) => !selected.has(d) && !FINISHED.has(progress.tasks[d]?.status ?? 'pending'))
          .map((d) => `${t.id} needs ${d}`),
      );
    if (missing.length)
      throw new RunError(
        400,
        `select the tasks these depend on, or run them first: ${[...new Set(missing)].join('; ')}`,
      );

    let agent: string;
    try {
      agent = resolveAgent(await loadConfig(this.root, { home: this.home }), opts.agent).name;
    } catch (e) {
      throw new RunError(400, (e as Error).message);
    }

    for (const r of await this.listRuns(slug)) {
      if (r.status === 'running')
        throw new RunError(409, `run ${r.id} is still running; cancel it or wait for it to finish`);
      if (r.status === 'paused') await this.cancel(slug, r.id, 'replaced by a new run');
    }

    const record: RunRecord = {
      id: newId('r'),
      slug,
      agent,
      status: 'running',
      createdAt: now(),
      updatedAt: now(),
      tasks: orderTasks(plan.tasks, ids).map((id) => ({ id, status: 'pending' })),
    };
    for (const t of record.tasks)
      await setTaskProgress(this.root, slug, t.id, { status: 'pending' });
    if (plan.status === 'approved') await this.setPlanStatus(slug, 'in-progress');
    await this.save(record);
    this.launch(record);
    return record;
  }

  /** Put a failed task (default: the first) back in the queue and continue the run. */
  async retry(slug: string, runId: string, taskId?: string): Promise<RunRecord> {
    const record = await this.stoppedRun(slug, runId, 'retry');
    const task = taskId
      ? record.tasks.find((t) => t.id === taskId)
      : record.tasks.find((t) => t.status === 'failed');
    if (!task)
      throw new RunError(
        404,
        taskId ? `task ${taskId} is not in run ${runId}` : 'no failed task to retry',
      );
    if (task.status !== 'failed')
      throw new RunError(409, `task ${task.id} is ${task.status}, not failed`);
    task.status = 'pending';
    await setTaskProgress(this.root, slug, task.id, { status: 'pending' });
    return this.continueRun(record);
  }

  /** Skip a failed or pending task. A paused run with no failed task left continues. */
  async skip(slug: string, runId: string, taskId: string): Promise<RunRecord> {
    const record = await this.getRun(slug, runId);
    const task = record.tasks.find((t) => t.id === taskId);
    if (!task) throw new RunError(404, `task ${taskId} is not in run ${runId}`);
    if (task.status !== 'failed' && task.status !== 'pending')
      throw new RunError(
        409,
        `task ${taskId} is ${task.status}; only failed or pending tasks can be skipped`,
      );
    task.status = 'skipped';
    task.endedAt = now();
    await setTaskProgress(this.root, slug, task.id, { status: 'skipped' });
    if (record.status === 'paused' && !record.tasks.some((t) => t.status === 'failed'))
      return this.continueRun(record);
    await this.save(record);
    return record;
  }

  /** Cancel a run: stop the running agent; remaining tasks stay pending. */
  async cancel(slug: string, runId: string, message = 'cancelled'): Promise<RunRecord> {
    const record = await this.getRun(slug, runId);
    if (record.status === 'done' || record.status === 'cancelled')
      throw new RunError(409, `run ${runId} is already ${record.status}`);
    const active = this.active.get(runId);
    record.status = 'cancelled';
    record.message = message;
    if (active?.loop) {
      active.controller?.abort();
      await active.loop;
    } else {
      await this.save(record);
    }
    return record;
  }

  /** Continue a paused or cancelled run, retrying its failed tasks. */
  async resume(slug: string, runId: string): Promise<RunRecord> {
    const record = await this.stoppedRun(slug, runId, 'resume');
    for (const t of record.tasks) {
      if (t.status !== 'failed') continue;
      t.status = 'pending';
      await setTaskProgress(this.root, slug, t.id, { status: 'pending' });
    }
    return this.continueRun(record);
  }

  // ---- internals

  private async stoppedRun(slug: string, runId: string, verb: string): Promise<RunRecord> {
    const record = await this.getRun(slug, runId);
    if (record.status === 'running')
      throw new RunError(409, `run ${runId} is running; it can't ${verb} now`);
    if (this.closed) throw new RunError(409, 'the server is stopping');
    for (const r of await this.listRuns(slug))
      if (r.id !== runId && r.status === 'running')
        throw new RunError(409, `run ${r.id} is running; wait for it or cancel it first`);
    return record;
  }

  private async continueRun(record: RunRecord): Promise<RunRecord> {
    record.status = 'running';
    record.message = undefined;
    await this.save(record);
    this.launch(record);
    return record;
  }

  private launch(record: RunRecord) {
    const active: Active = this.active.get(record.id) ?? { record };
    active.record = record;
    this.active.set(record.id, active);
    if (active.loop) return;
    active.loop = this.loop(active)
      .catch(async (e: unknown) => {
        // A bug or disk error in the queue itself: pause rather than lose the run.
        if (this.closed) return;
        record.status = 'paused';
        record.current = undefined;
        record.message = `runner error: ${(e as Error).message}`;
        await this.save(record).catch(() => undefined);
      })
      .finally(() => {
        active.loop = undefined;
        active.controller = undefined;
        if (record.status !== 'running') this.active.delete(record.id);
      });
  }

  private async loop(active: Active): Promise<void> {
    const r = active.record;
    const { slug } = r;
    while (!this.closed && r.status === 'running') {
      const task = r.tasks.find((t) => t.status === 'pending');
      if (!task) {
        r.status = 'done';
        r.current = undefined;
        await this.save(r);
        await this.markPlanDoneIfComplete(slug);
        return;
      }
      const attempt = ((await getProgress(this.root, slug)).tasks[task.id]?.attempts ?? 0) + 1;
      Object.assign(task, {
        status: 'running',
        attempt,
        startedAt: now(),
        endedAt: undefined,
        error: undefined,
        outcome: undefined,
        summary: undefined,
        checkpoint: undefined,
      });
      r.current = task.id;
      await setTaskProgress(this.root, slug, task.id, {
        status: 'running',
        attempts: attempt,
        error: undefined,
      });
      if (this.checkpoints)
        task.checkpoint = await startCheckpoint(this.root, slug, task.id, attempt);
      await this.save(r);

      const controller = new AbortController();
      active.controller = controller;
      let res: ExecuteResult;
      // cancel() can change the status while the task runs.
      const status = (): RunStatus => r.status;
      try {
        res = await this.execute({
          root: this.root,
          slug,
          taskId: task.id,
          attempt,
          agent: r.agent,
          signal: controller.signal,
          onEntry: (entry) =>
            this.onEvent?.({
              type: 'transcript',
              slug,
              data: { slug, runId: r.id, taskId: task.id, attempt, entry },
            }),
        });
      } catch (e) {
        res = { outcome: 'crashed', error: (e as Error).message };
      }
      active.controller = undefined;
      // Shutting down: leave the record as running so the next start reports it.
      if (this.closed) return;

      if (task.checkpoint)
        task.checkpoint = await finishCheckpoint(
          this.root,
          slug,
          task.id,
          attempt,
          task.checkpoint,
        );
      task.outcome = res.outcome;
      task.endedAt = now();
      task.summary = res.reported?.summary;
      r.current = undefined;
      if (res.outcome === 'succeeded') {
        task.status = 'succeeded';
        await setTaskProgress(this.root, slug, task.id, { status: 'succeeded', error: undefined });
      } else {
        task.status = 'failed';
        task.error = status() === 'cancelled' ? 'cancelled' : (res.error ?? res.outcome);
        await setTaskProgress(this.root, slug, task.id, { status: 'failed', error: task.error });
        if (status() === 'running') {
          r.status = 'paused';
          r.message = `${task.id} failed: ${task.error}`;
        }
      }
      await this.save(r);
    }
  }

  private async save(record: RunRecord): Promise<void> {
    record.updatedAt = now();
    await writeJsonAtomic(planState.run(this.root, record.slug, record.id), record);
    this.onEvent?.({ type: 'run', slug: record.slug, data: record });
  }

  private async loadPlanJson(slug: string): Promise<PlanJson> {
    const dir = planDirForSlug(this.root, slug);
    const loaded = dir ? await loadPlan(dir) : undefined;
    if (!loaded?.plan) throw new RunError(404, `no plan "${slug}"`);
    if (!loaded.ok) throw new RunError(409, 'the plan has validation errors; fix them first');
    return loaded.plan.json;
  }

  private async setPlanStatus(slug: string, status: PlanJson['status']): Promise<void> {
    const file = path.join(planDirForSlug(this.root, slug)!, 'plan.json');
    await updateJson<Record<string, unknown>>(file, {}, (json) => ({
      ...json,
      status,
      updatedAt: now(),
    }));
  }

  private async markPlanDoneIfComplete(slug: string): Promise<void> {
    const plan = await this.loadPlanJson(slug).catch(() => undefined);
    if (!plan || plan.status !== 'in-progress') return;
    const progress = await getProgress(this.root, slug);
    if (plan.tasks.every((t) => FINISHED.has(progress.tasks[t.id]?.status ?? 'pending')))
      await this.setPlanStatus(slug, 'done');
  }
}
