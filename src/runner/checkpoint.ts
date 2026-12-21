import { countCommits, deleteRefs, head, isRepo, listRefs, snapshot } from '../git/index.js';
import { stateDir } from '../store/paths.js';

/**
 * Git snapshots around each task attempt. A snapshot is a commit built from a private
 * index and kept under `refs/specter/<slug>/<taskId>/<attempt>/<which>`, so it never
 * touches the branch, the index or any file. Git problems never fail a task: they only
 * mean no review card.
 */

/** Snapshots of one attempt. `after` is set once the attempt ends. */
export interface Checkpoint {
  before: string;
  after?: string;
  headBefore?: string;
  headAfter?: string;
  /** Commits the agent made during the attempt. */
  commits?: number;
}

export type CheckpointState = Checkpoint | { unavailable: string };

/** How many attempts of each task keep their snapshots. */
export const KEEP_ATTEMPTS = 3;

export const checkpointRef = (
  slug: string,
  taskId: string,
  attempt: number,
  which: 'before' | 'after' | 'undo',
) => `refs/specter/${slug}/${taskId}/${attempt}/${which}`;

const reason = (e: unknown) => (e as Error).message ?? String(e);

/** Snapshot the repo before an attempt. */
export async function startCheckpoint(
  root: string,
  slug: string,
  taskId: string,
  attempt: number,
): Promise<CheckpointState> {
  if (!(await isRepo(root))) return { unavailable: 'this folder is not a git repository' };
  try {
    const headBefore = await head(root);
    const before = await snapshot(root, {
      ref: checkpointRef(slug, taskId, attempt, 'before'),
      message: `specter ${slug} ${taskId} attempt ${attempt} before`,
      exclude: [stateDir(root)],
    });
    return { before, headBefore };
  } catch (e) {
    return { unavailable: reason(e) };
  }
}

/** Snapshot the repo after an attempt, whatever its outcome, then prune old attempts. */
export async function finishCheckpoint(
  root: string,
  slug: string,
  taskId: string,
  attempt: number,
  cp: CheckpointState,
): Promise<CheckpointState> {
  if ('unavailable' in cp) return cp;
  try {
    const headAfter = await head(root);
    const after = await snapshot(root, {
      ref: checkpointRef(slug, taskId, attempt, 'after'),
      message: `specter ${slug} ${taskId} attempt ${attempt} after`,
      exclude: [stateDir(root)],
    });
    const commits = await countCommits(root, cp.headBefore, headAfter);
    await pruneCheckpoints(root, slug, taskId).catch(() => undefined);
    return { ...cp, after, headAfter, commits };
  } catch (e) {
    return { unavailable: reason(e) };
  }
}

/** Delete the snapshot refs of all but the newest `keep` attempts of a task. */
export async function pruneCheckpoints(
  root: string,
  slug: string,
  taskId: string,
  keep = KEEP_ATTEMPTS,
): Promise<number[]> {
  const prefix = `refs/specter/${slug}/${taskId}/`;
  const refs = await listRefs(root, prefix);
  const attemptOf = (r: string) => Number(r.slice(prefix.length).split('/')[0]);
  const attempts = [...new Set(refs.map(attemptOf))].filter(Number.isFinite).sort((a, b) => b - a);
  const drop = new Set(attempts.slice(keep));
  await deleteRefs(
    root,
    refs.filter((r) => drop.has(attemptOf(r))),
  );
  return [...drop];
}
