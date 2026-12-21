import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

export const PLANS_DIR = '.plans';
export const STATE_DIR = '.specter';

/**
 * The repo root: the nearest folder at or above `cwd` that has a `.plans` folder,
 * else the nearest with `.git`, else `cwd` itself.
 */
export function findRoot(cwd: string = process.cwd()): string {
  const start = path.resolve(cwd);
  for (const marker of [PLANS_DIR, '.git']) {
    let dir = start;
    for (;;) {
      if (existsSync(path.join(dir, marker))) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return start;
}

export function plansDir(root: string): string {
  return path.join(root, PLANS_DIR);
}

/** `.plans/.specter`: drafts, questions, inbox, progress, runs, transcripts. Gitignored. */
export function stateDir(root: string): string {
  return path.join(root, PLANS_DIR, STATE_DIR);
}

export function draftsDir(root: string): string {
  return path.join(stateDir(root), 'drafts');
}

export function draftFile(root: string, draftId: string): string {
  return path.join(draftsDir(root), `${draftId}.json`);
}

/** Per-plan state folder: `.plans/.specter/plans/<slug>/`. */
export function planStateDir(root: string, slug: string): string {
  return path.join(stateDir(root), 'plans', slug);
}

export const planState = {
  questions: (root: string, slug: string) => path.join(planStateDir(root, slug), 'questions.json'),
  inbox: (root: string, slug: string) => path.join(planStateDir(root, slug), 'inbox.jsonl'),
  inboxCursor: (root: string, slug: string) =>
    path.join(planStateDir(root, slug), 'inbox-read.json'),
  progress: (root: string, slug: string) => path.join(planStateDir(root, slug), 'progress.json'),
  run: (root: string, slug: string, runId: string) =>
    path.join(planStateDir(root, slug), 'runs', `${runId}.json`),
  transcript: (root: string, slug: string, taskId: string, attempt: number) =>
    path.join(planStateDir(root, slug), 'transcripts', taskId, `${attempt}.jsonl`),
  /** The review card of one task attempt. */
  taskReview: (root: string, slug: string, taskId: string, attempt: number) =>
    path.join(planStateDir(root, slug), 'task-reviews', taskId, `${attempt}.json`),
};

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

export interface PlanRef {
  slug: string;
  /** Absolute path of the plan folder. */
  dir: string;
}

/**
 * Resolve a plan argument: a slug (`dark-mode`) or a path (`.plans/dark-mode`,
 * `./.plans/dark-mode/`, an absolute path). Throws with a helpful message if it doesn't
 * name an existing plan folder.
 */
export function resolvePlan(root: string, arg: string): PlanRef {
  // A slug is looked up in .plans/ first; a path is tried from the current folder, then
  // from the repo root.
  const candidates = SLUG.test(arg)
    ? [path.join(plansDir(root), arg), path.resolve(arg)]
    : [path.resolve(arg), path.resolve(root, arg)];
  for (const dir of candidates) {
    if (existsSync(dir) && statSync(dir).isDirectory() && existsSync(path.join(dir, 'plan.json'))) {
      return { slug: path.basename(dir), dir };
    }
  }
  throw new Error(
    `no plan found at "${arg}". Pass a plan slug (e.g. dark-mode) or folder (e.g. .plans/dark-mode); "specter list" shows the plans.`,
  );
}
