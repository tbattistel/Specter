import { readJson, updateJson } from './fsutil.js';
import { planState } from './paths.js';

export type TaskRunStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped';

/** A short form of a task attempt's review card (see `src/runner/review.ts`). */
export interface TaskReviewSummary {
  attempt: number;
  level?: 'needs-human' | 'low-risk';
  files: number;
  added: number;
  removed: number;
  /** Flagged files, weaker tests and mismatches. */
  flags: number;
  /** Why there is no card (not a git repo, git failed). */
  unavailable?: string;
  undone?: boolean;
}

export interface TaskProgress {
  status: TaskRunStatus;
  attempts: number;
  updatedAt: string;
  /** Short reason for the last failure. */
  error?: string;
  /** The latest finished attempt's review card, in short. */
  review?: TaskReviewSummary;
}

/**
 * Run progress, keyed by task ID. Editing plan.json keeps progress for every task whose
 * ID stays the same; tasks that are removed simply stop being shown.
 */
export interface Progress {
  tasks: Record<string, TaskProgress>;
}

export function getProgress(root: string, slug: string): Promise<Progress> {
  return readJson<Progress>(planState.progress(root, slug), { tasks: {} });
}

export function setTaskProgress(
  root: string,
  slug: string,
  taskId: string,
  update: Partial<Omit<TaskProgress, 'updatedAt'>>,
): Promise<Progress> {
  return updateJson<Progress>(planState.progress(root, slug), { tasks: {} }, (p) => {
    const prev = p.tasks[taskId] ?? { status: 'pending', attempts: 0, updatedAt: '' };
    return {
      tasks: { ...p.tasks, [taskId]: { ...prev, ...update, updatedAt: new Date().toISOString() } },
    };
  });
}
