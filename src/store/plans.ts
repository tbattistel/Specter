import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { loadPlan } from '../plan/load.js';
import type { PlanStatus, PlanType } from '../plan/types.js';
import { plansDir } from './paths.js';
import { getProgress } from './progress.js';

/** A plan slug: lowercase letters, digits and dashes. */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/**
 * The folder of plan `slug`, or undefined if `slug` isn't a valid slug. Used for slugs
 * from HTTP requests, so it never resolves a path outside `.plans/`.
 */
export function planDirForSlug(root: string, slug: string): string | undefined {
  return SLUG_PATTERN.test(slug) ? path.join(plansDir(root), slug) : undefined;
}

export interface PlanSummary {
  slug: string;
  path: string;
  valid: boolean;
  title?: string;
  type?: PlanType;
  status?: PlanStatus;
  tasks: { total: number; succeeded: number };
  updatedAt?: string;
  /** The start-page draft the plan came from. */
  draftId?: string;
}

export async function listPlans(r: string): Promise<PlanSummary[]> {
  let entries;
  try {
    entries = await readdir(plansDir(r), { withFileTypes: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.'));
  const plans = await Promise.all(
    dirs.map(async (d): Promise<PlanSummary | undefined> => {
      const dir = path.join(plansDir(r), d.name);
      const planJson = path.join(dir, 'plan.json');
      const mtime = await stat(planJson).then(
        (s) => s.mtime.toISOString(),
        () => undefined,
      );
      if (!mtime) return undefined;
      const { plan, ok } = await loadPlan(dir);
      const progress = await getProgress(r, d.name);
      const tasks = plan?.json.tasks ?? [];
      return {
        slug: d.name,
        path: path.relative(r, dir).split(path.sep).join('/'),
        valid: ok,
        title: plan?.json.title,
        type: plan?.json.type,
        status: plan?.json.status,
        tasks: {
          total: tasks.length,
          succeeded: tasks.filter((t) => progress.tasks[t.id]?.status === 'succeeded').length,
        },
        updatedAt: plan?.json.updatedAt ?? mtime,
        ...(plan?.json.draftId ? { draftId: plan.json.draftId } : {}),
      };
    }),
  );
  return plans
    .filter((p): p is PlanSummary => !!p)
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}
