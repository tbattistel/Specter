import { describe, expect, it } from 'vitest';
import type { TranscriptEntry } from '../src/acp/client.js';
import type { PlanTask } from '../src/plan/types.js';
import type { RunRecord } from '../src/runner/index.js';
import type { Progress, TaskReviewSummary, TaskRunStatus } from '../src/store/progress.js';
import {
  defaultSelection,
  laterDependents,
  latestRun,
  mergeEntries,
  reviewLabel,
  reviewLine,
  taskControls,
  toggleTask,
  transcriptItems,
} from '../web/src/lib/runs.js';

const task = (id: string, dependsOn: string[] = []): PlanTask => ({
  id,
  title: id,
  description: '',
  dependsOn,
  requirements: [],
  acceptance: [],
});

const progress = (s: Record<string, TaskRunStatus>): Progress => ({
  tasks: Object.fromEntries(
    Object.entries(s).map(([id, status]) => [id, { status, attempts: 1, updatedAt: '' }]),
  ),
});

// a → b → c, and d on its own
const tasks = [task('t-a'), task('t-b', ['t-a']), task('t-c', ['t-b']), task('t-d')];

const run = (status: RunRecord['status'], t: Record<string, TaskRunStatus>, createdAt = 'x') =>
  ({
    id: `r-${createdAt}`,
    slug: 'p',
    agent: 'mock',
    status,
    createdAt,
    updatedAt: createdAt,
    tasks: Object.entries(t).map(([id, s]) => ({ id, status: s })),
  }) satisfies RunRecord;

describe('run selection', () => {
  it('ticks every unfinished task by default', () => {
    const p = progress({ 't-a': 'succeeded', 't-b': 'skipped', 't-c': 'failed' });
    expect(defaultSelection(tasks, p)).toEqual(['t-c', 't-d']);
  });

  it('ticking a task ticks its unfinished dependencies', () => {
    expect(toggleTask(tasks, progress({}), [], 't-c', true)).toEqual(['t-a', 't-b', 't-c']);
    const p = progress({ 't-a': 'succeeded' });
    expect(toggleTask(tasks, p, ['t-d'], 't-c', true)).toEqual(['t-b', 't-c', 't-d']);
  });

  it('unticking a task unticks the tasks that need it', () => {
    const all = tasks.map((t) => t.id);
    expect(toggleTask(tasks, progress({}), all, 't-a', false)).toEqual(['t-d']);
    expect(toggleTask(tasks, progress({}), all, 't-c', false)).toEqual(['t-a', 't-b', 't-d']);
  });

  it('picks the newest run', () => {
    const a = run('done', {}, '2026-12-01');
    const b = run('paused', {}, '2026-12-02');
    expect(latestRun([b, a])).toBe(b);
    expect(latestRun([])).toBeUndefined();
  });
});

describe('failed task controls', () => {
  const failed = progress({ 't-b': 'failed', 't-a': 'succeeded' });

  it('retries and skips inside a paused run', () => {
    const r = run('paused', { 't-a': 'succeeded', 't-b': 'failed', 't-c': 'pending' });
    expect(taskControls(r, failed, 't-b')).toEqual({ retry: 'run', skip: true });
  });

  it('starts a new run when no stopped run holds the failure', () => {
    expect(taskControls(run('done', { 't-a': 'succeeded' }), failed, 't-b')).toEqual({
      retry: 'new',
      skip: false,
    });
    expect(taskControls(undefined, failed, 't-b')).toEqual({ retry: 'new', skip: false });
  });

  it('offers nothing while a run is going, or for tasks that did not fail', () => {
    const r = run('running', { 't-c': 'running' });
    expect(taskControls(r, failed, 't-b')).toEqual({ skip: false });
    expect(taskControls(undefined, failed, 't-a')).toEqual({ skip: false });
  });
});

describe('transcript view', () => {
  const t = '2026-12-08T00:00:00.000Z';
  const entries: TranscriptEntry[] = [
    { t, type: 'start', agent: 'mock', command: 'x', args: [], cwd: '.', prompt: 'do it' },
    { t, type: 'session', sessionId: 's1' },
    {
      t,
      type: 'update',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hel' } },
    },
    {
      t,
      type: 'update',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'lo' } },
    },
    {
      t,
      type: 'update',
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'c1',
        title: 'Edit file',
        status: 'pending',
      },
    },
    {
      t,
      type: 'permission',
      toolCall: { title: 'Edit file' },
      decision: 'allow',
      optionId: 'once',
    },
    {
      t,
      type: 'update',
      update: { sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed' },
    },
    { t, type: 'stderr', text: 'warn 1\n' },
    { t, type: 'stderr', text: 'warn 2\n' },
    { t, type: 'stop', stopReason: 'end_turn' },
    {
      t,
      type: 'end',
      outcome: 'succeeded',
      reported: { status: 'success', summary: 'All done' },
    },
  ];

  it('joins chunks, updates tool calls in place and merges stderr', () => {
    expect(transcriptItems(entries)).toEqual([
      { kind: 'start', agent: 'mock', prompt: 'do it' },
      { kind: 'message', text: 'Hello' },
      { kind: 'tool', id: 'c1', title: 'Edit file', status: 'completed' },
      { kind: 'permission', title: 'Edit file', decision: 'allowed' },
      { kind: 'stderr', text: 'warn 1\nwarn 2\n' },
      { kind: 'end', outcome: 'succeeded', error: undefined, summary: 'All done' },
    ]);
  });

  it('drops live entries the first fetch already had', () => {
    const live = entries.slice(8);
    const merged = mergeEntries(entries.slice(0, 10), live);
    expect(merged).toEqual(entries);
  });
});

describe('review card labels', () => {
  const s = (o: Partial<TaskReviewSummary> = {}): TaskReviewSummary => ({
    attempt: 1,
    level: 'low-risk',
    files: 2,
    added: 10,
    removed: 3,
    flags: 0,
    ...o,
  });

  it('says Low risk at best, never approved', () => {
    expect(reviewLabel(s())).toEqual({ text: 'Low risk', tone: 'muted' });
    expect(reviewLabel(s({ level: 'needs-human', flags: 2 }))).toEqual({
      text: 'Needs a look',
      tone: 'warn',
    });
    expect(reviewLabel(s({ undone: true }))?.text).toBe('Undone');
    expect(reviewLabel(s({ unavailable: 'not a git repo' }))).toBeUndefined();
  });

  it('sums up files, lines and flags', () => {
    expect(reviewLine(s())).toBe('2 files · +10 −3');
    expect(reviewLine(s({ files: 1, flags: 1 }))).toBe('1 file · +10 −3 · 1 flag');
    expect(reviewLine(s({ files: 0 }))).toBe('No files changed');
    expect(reviewLine(s({ unavailable: 'not a git repo' }))).toBe('No review card: not a git repo');
  });

  it('names later tasks that build on the one being undone', () => {
    const tasks = [task('t-a'), task('t-b', ['t-a']), task('t-c', ['t-a'])];
    const progress: Progress = {
      tasks: { 't-b': { status: 'succeeded', attempts: 1, updatedAt: '' } },
    };
    expect(laterDependents(tasks, progress, 't-a')).toEqual(['t-b']);
  });
});
