import { readJson, updateJson } from './fsutil.js';
import { planState } from './paths.js';

export type TaskRunStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped';

export interface TaskProgress {
  status: TaskRunStatus;
  attempts: number;
  updatedAt: string;
  /** Short reason for the last failure. */
  error?: string;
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
