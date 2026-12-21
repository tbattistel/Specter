import { loadConfig } from '../acp/config.js';
import type { ReportedResult, RunOutcome } from '../acp/result.js';
import { diff, GitError } from '../git/index.js';
import { parseUnifiedDiff, type FileChange } from '../review/diff.js';
import { flagRisk, isTestFile, weakenedTests, type HumanReview } from '../review/risk.js';
import { readJson, writeJsonAtomic } from '../store/fsutil.js';
import { planState } from '../store/paths.js';
import type { Checkpoint, CheckpointState } from './checkpoint.js';

/**
 * The review card of one task attempt: what changed between the before and after
 * snapshots, which files need a human (from Specter's own rules) and the agent's notes.
 */

export interface ReviewFile {
  path: string;
  oldPath?: string;
  status: FileChange['status'];
  added: number;
  removed: number;
  binary?: boolean;
}

export interface TaskUndo {
  at: string;
  /** Snapshot taken just before the undo, so the undo itself can be reversed. */
  snapshot: string;
  /** Files written back as they were before the attempt. */
  restored: string[];
  /** Files the attempt added, removed by the undo. */
  deleted: string[];
}

export interface TaskReview {
  slug: string;
  taskId: string;
  attempt: number;
  runId: string;
  agent: string;
  outcome: RunOutcome;
  createdAt: string;
  git: (Checkpoint & { after: string }) | { unavailable: string };
  files: ReviewFile[];
  totals: { files: number; added: number; removed: number };
  humanReview?: HumanReview;
  /** The risk rules could not be applied (e.g. a bad pattern in reviewRisk). */
  riskError?: string;
  undo?: TaskUndo;
}

/** The part of a review the run record carries, so the `run` event updates the card. */
export interface TaskReviewSummary {
  attempt: number;
  level?: HumanReview['level'];
  files: number;
  added: number;
  removed: number;
  /** Flagged files, weaker tests and mismatches. */
  flags: number;
  unavailable?: string;
  undone?: boolean;
}

export function summarize(review: TaskReview): TaskReviewSummary {
  const hr = review.humanReview;
  return {
    attempt: review.attempt,
    level: hr?.level,
    ...review.totals,
    flags: hr ? hr.flags.length + hr.weakenedTests.length + (hr.mismatch ? 1 : 0) : 0,
    ...('unavailable' in review.git ? { unavailable: review.git.unavailable } : {}),
    ...(review.undo ? { undone: true } : {}),
  };
}

/** Needs a look when anything is flagged or the agent left the design; never "approved". */
export function humanReviewFor(
  changes: FileChange[],
  flags: HumanReview['flags'],
  reported: ReportedResult | undefined,
): HumanReview {
  const weak = weakenedTests(changes);
  const testsAdded = reported?.testsAdded ?? [];
  const deviations = reported?.deviations ?? [];
  const testChanged = changes.some((c) => isTestFile(c.path) && c.status !== 'deleted');
  const mismatch =
    testsAdded.length && !testChanged
      ? 'The agent lists tests it added or changed, but no test file changed.'
      : undefined;
  const needs = flags.length > 0 || weak.length > 0 || !!mismatch || deviations.length > 0;
  return {
    level: needs ? 'needs-human' : 'low-risk',
    flags,
    weakenedTests: weak,
    focus: reported?.reviewFocus ?? [],
    deviations,
    testsAdded,
    ...(mismatch ? { mismatch } : {}),
  };
}

export interface BuildReviewArgs {
  root: string;
  home?: string;
  slug: string;
  taskId: string;
  attempt: number;
  runId: string;
  agent: string;
  outcome: RunOutcome;
  checkpoint: CheckpointState;
  reported?: ReportedResult;
}

/** Build the review of a finished attempt and save it next to its transcript. */
export async function buildTaskReview(a: BuildReviewArgs): Promise<TaskReview> {
  const base = {
    slug: a.slug,
    taskId: a.taskId,
    attempt: a.attempt,
    runId: a.runId,
    agent: a.agent,
    outcome: a.outcome,
    createdAt: new Date().toISOString(),
  };
  let review: TaskReview;
  const cp = a.checkpoint;
  if ('unavailable' in cp || !cp.after) {
    review = {
      ...base,
      git: { unavailable: 'unavailable' in cp ? cp.unavailable : 'no snapshot after the attempt' },
      files: [],
      totals: { files: 0, added: 0, removed: 0 },
    };
  } else {
    const git = { ...cp, after: cp.after };
    try {
      const changes = parseUnifiedDiff(await diff(a.root, cp.before, cp.after));
      const files: ReviewFile[] = changes.map((c) => ({
        path: c.path,
        ...(c.oldPath ? { oldPath: c.oldPath } : {}),
        status: c.status,
        added: c.added.length,
        removed: c.removed.length,
        ...(c.binary ? { binary: true } : {}),
      }));
      const totals = {
        files: files.length,
        added: files.reduce((n, f) => n + f.added, 0),
        removed: files.reduce((n, f) => n + f.removed, 0),
      };
      let flags: HumanReview['flags'] = [];
      let riskError: string | undefined;
      try {
        const config = await loadConfig(a.root, { home: a.home });
        flags = flagRisk(changes, config.reviewRisk);
      } catch (e) {
        riskError = (e as Error).message;
      }
      review = {
        ...base,
        git,
        files,
        totals,
        humanReview: humanReviewFor(changes, flags, a.reported),
        ...(riskError ? { riskError } : {}),
      };
    } catch (e) {
      review = {
        ...base,
        git: { unavailable: (e as Error).message },
        files: [],
        totals: { files: 0, added: 0, removed: 0 },
      };
    }
  }
  await saveTaskReview(a.root, review);
  return review;
}

export function saveTaskReview(root: string, review: TaskReview): Promise<void> {
  return writeJsonAtomic(
    planState.taskReview(root, review.slug, review.taskId, review.attempt),
    review,
  );
}

export function getTaskReview(
  root: string,
  slug: string,
  taskId: string,
  attempt: number,
): Promise<TaskReview | null> {
  return readJson<TaskReview | null>(planState.taskReview(root, slug, taskId, attempt), null);
}

export const MAX_FILE_DIFF = 200 * 1024;

/** One file's diff for an attempt. Only files listed in the review can be asked for. */
export async function taskFileDiff(
  root: string,
  review: TaskReview,
  file: string,
): Promise<{ diff: string; truncated: boolean } | undefined> {
  const entry = review.files.find((f) => f.path === file);
  if (!entry || 'unavailable' in review.git) return undefined;
  const paths = [entry.path, ...(entry.oldPath ? [entry.oldPath] : [])];
  try {
    const text = await diff(root, review.git.before, review.git.after, paths);
    return text.length > MAX_FILE_DIFF
      ? { diff: text.slice(0, MAX_FILE_DIFF), truncated: true }
      : { diff: text, truncated: false };
  } catch (e) {
    if (e instanceof GitError)
      throw new GitError(`can't show this diff any more: ${e.message}`, { cause: e });
    throw e;
  }
}
