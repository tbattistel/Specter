import { readdir, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import {
  agentInstalled,
  defaultAgentName,
  loadConfig,
  missingAgentMessage,
  resolveAgent,
  runPlanTask,
  type RunOutcome,
  type TranscriptEntry,
} from '../acp/index.js';
import type { ReportedResult } from '../acp/result.js';
import { loadPlan } from '../plan/load.js';
import type { PlanJson, PlanTask } from '../plan/types.js';
import { changedPaths, deleteRefs, resolveRef, restoreFiles, snapshot } from '../git/index.js';
import { newId, readJson, updateJson, writeJsonAtomic } from '../store/fsutil.js';
import { planState, stateDir } from '../store/paths.js';
import { planDirForSlug } from '../store/plans.js';
import { getProgress, setTaskProgress, type TaskRunStatus } from '../store/progress.js';
import {
  checkpointRef,
  finishCheckpoint,
  startCheckpoint,
  type CheckpointState,
} from './checkpoint.js';
import {
  buildTaskReview,
  getTaskReview,
  saveTaskReview,
  summarize,
  type TaskReview,
  type TaskReviewSummary,
} from './review.js';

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
  /** The task as it was written when the run started, so it's clear what was run. */
  ran?: { title: string; description: string; acceptance: string[] };
  startedAt?: string;
  endedAt?: string;
  /** Git snapshots taken before and after the latest attempt. */
  checkpoint?: CheckpointState;
  /** The latest attempt's review card, in short; the full card is in `task-reviews/`. */
  review?: TaskReviewSummary;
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
  reported?: ReportedResult;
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

/** Tasks can run once the interview is over. `approved` is a status from older plans. */
const RUNNABLE_PLAN = new Set(['ready-for-review', 'approved', 'in-progress', 'done']);
/** Statuses that move to `in-progress` when the first run starts. */
const NOT_STARTED = new Set(['ready-for-review', 'approved']);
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
      throw new RunError(
        409,
        plan.status === 'interviewing'
          ? 'the interview is still going; finish or skip the questions before running tasks'
          : `this plan can't run tasks yet (it is ${plan.status}); finish writing it first`,
      );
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
      const config = await loadConfig(this.root, { home: this.home });
      const resolved = resolveAgent(config, opts.agent ?? defaultAgentName(config, this.root));
      if (!agentInstalled(resolved, this.root)) throw new Error(missingAgentMessage(resolved));
      agent = resolved.name;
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
      tasks: orderTasks(plan.tasks, ids).map((id) => {
        const t = plan.tasks.find((x) => x.id === id)!;
        return {
          id,
          status: 'pending',
          ran: { title: t.title, description: t.description, acceptance: t.acceptance },
        };
      }),
    };
    for (const t of record.tasks)
      await setTaskProgress(this.root, slug, t.id, { status: 'pending' });
    if (NOT_STARTED.has(plan.status)) await this.setPlanStatus(slug, 'in-progress');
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

  /**
   * Undo one task attempt: write every file it changed back as it was before the attempt
   * and delete the files it added. Nothing happens if any of those files changed since the
   * attempt ended. Commits the agent made stay; the branch and the index are not touched.
   */
  async undo(slug: string, taskId: string, attempt: number): Promise<TaskReview> {
    if (this.closed) throw new RunError(409, 'the server is stopping');
    for (const r of await this.listRuns(slug))
      if (r.status === 'running')
        throw new RunError(
          409,
          `run ${r.id} is running; wait for it or cancel it before undoing a task`,
        );
    const review = await getTaskReview(this.root, slug, taskId, attempt);
    if (!review) throw new RunError(404, `no review of ${taskId} attempt ${attempt}`);
    if (review.undo) throw new RunError(409, `${taskId} attempt ${attempt} is already undone`);
    if ('unavailable' in review.git)
      throw new RunError(
        409,
        `this attempt has no snapshots to undo from: ${review.git.unavailable}`,
      );
    if (!review.files.length) throw new RunError(409, 'this attempt changed no files');
    const { before, after } = review.git;
    const kept =
      (await resolveRef(this.root, checkpointRef(slug, taskId, attempt, 'before'))) === before &&
      (await resolveRef(this.root, checkpointRef(slug, taskId, attempt, 'after'))) === after;
    if (!kept)
      throw new RunError(
        409,
        `the snapshots of attempt ${attempt} are gone (Specter keeps the three newest attempts of each task)`,
      );

    // Snapshot the repo as it is now, so the undo can itself be reversed.
    const undoRef = checkpointRef(slug, taskId, attempt, 'undo');
    const current = await snapshot(this.root, {
      ref: undoRef,
      message: `specter ${slug} ${taskId} attempt ${attempt} undo`,
      exclude: [stateDir(this.root)],
    });
    const paths = [
      ...new Set(review.files.flatMap((f) => (f.oldPath ? [f.path, f.oldPath] : [f.path]))),
    ];
    const changed = await changedPaths(this.root, after, current, paths);
    if (changed.length) {
      await deleteRefs(this.root, [undoRef]);
      throw new RunError(
        409,
        `undid nothing: ${changed.length === 1 ? 'this file' : 'these files'} changed after the task: ${changed.join(', ')}`,
      );
    }

    const restored: string[] = [];
    const deleted: string[] = [];
    for (const f of review.files) {
      if (f.status === 'added') deleted.push(f.path);
      else if (f.status === 'renamed') {
        deleted.push(f.path);
        restored.push(f.oldPath ?? f.path);
      } else restored.push(f.path);
    }
    if (restored.length) await restoreFiles(this.root, before, restored);
    for (const rel of deleted) await this.removeFile(rel);

    review.undo = { at: now(), snapshot: current, restored, deleted };
    await saveTaskReview(this.root, review);
    await setTaskProgress(this.root, slug, taskId, {
      status: 'pending',
      error: undefined,
      review: summarize(review),
    });
    const plan = await this.loadPlanJson(slug).catch(() => undefined);
    if (plan?.status === 'done') await this.setPlanStatus(slug, 'in-progress');
    const run = await this.getRun(slug, review.runId).catch(() => undefined);
    const inRun = run?.tasks.find((t) => t.id === taskId && t.attempt === attempt);
    if (run && inRun?.review) {
      inRun.review = summarize(review);
      await this.save(run);
    }
    return review;
  }

  /** Delete a file the task added, then any folders it leaves empty (up to the root). */
  private async removeFile(rel: string): Promise<void> {
    const base = path.resolve(this.root);
    const abs = path.resolve(base, rel);
    if (!abs.startsWith(base + path.sep)) return;
    await rm(abs, { force: true });
    for (let dir = path.dirname(abs); dir.startsWith(base + path.sep); dir = path.dirname(dir)) {
      try {
        await rmdir(dir);
      } catch {
        break;
      }
    }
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
        review: undefined,
      });
      r.current = task.id;
      await setTaskProgress(this.root, slug, task.id, {
        status: 'running',
        attempts: attempt,
        error: undefined,
        review: undefined,
      });
      // Set before the snapshot, so a cancel that comes while it is taken still stops the task.
      const controller = new AbortController();
      active.controller = controller;
      if (this.checkpoints)
        task.checkpoint = await startCheckpoint(this.root, slug, task.id, attempt);
      await this.save(r);
      if (r.status !== 'running') controller.abort();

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

      if (task.checkpoint) {
        task.checkpoint = await finishCheckpoint(
          this.root,
          slug,
          task.id,
          attempt,
          task.checkpoint,
        );
        task.review = await buildTaskReview({
          root: this.root,
          home: this.home,
          slug,
          taskId: task.id,
          attempt,
          runId: r.id,
          agent: r.agent,
          outcome: res.outcome,
          checkpoint: task.checkpoint,
          reported: res.reported,
        })
          .then(summarize)
          .catch((e: unknown) => ({
            attempt,
            files: 0,
            added: 0,
            removed: 0,
            flags: 0,
            unavailable: (e as Error).message,
          }));
      }
      task.outcome = res.outcome;
      task.endedAt = now();
      task.summary = res.reported?.summary;
      r.current = undefined;
      if (res.outcome === 'succeeded') {
        task.status = 'succeeded';
        await setTaskProgress(this.root, slug, task.id, {
          status: 'succeeded',
          error: undefined,
          review: task.review,
        });
      } else {
        task.status = 'failed';
        task.error = status() === 'cancelled' ? 'cancelled' : (res.error ?? res.outcome);
        await setTaskProgress(this.root, slug, task.id, {
          status: 'failed',
          error: task.error,
          review: task.review,
        });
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
