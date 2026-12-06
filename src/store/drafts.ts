import { readdir } from 'node:fs/promises';
import type { PlanType } from '../plan/types.js';
import { newId, poll, readJson, updateJson, writeJsonAtomic } from './fsutil.js';
import { draftFile, draftsDir } from './paths.js';

/** Optional prompts shown on the start page when Type is Bug. */
export interface BugPrompts {
  current?: string;
  expected?: string;
  unchanged?: string;
  reproduce?: string;
  environment?: string;
}

/**
 * How many of the design decisions the user wants to make themselves:
 * - all: ask about every decision with real alternatives
 * - key: ask about the decisions that shape scope, architecture or UX; decide the rest
 * - delegate: decide everything; ask only when blocked
 */
export type Involvement = 'all' | 'key' | 'delegate';
export const INVOLVEMENTS: readonly Involvement[] = ['all', 'key', 'delegate'];

/** What the user entered on the start page. */
export interface DraftAnswers {
  type: PlanType;
  /** The plan's title. */
  title: string;
  /** What to build or fix: written out, or an issue key or link for the agent to look up. */
  requirements: string;
  involvement: Involvement;
  /** Upper bound on interview questions, 0–20. A guideline: the agent may ask fewer. */
  maxQuestions: number;
  bug?: BugPrompts;
}

/**
 * - open: created by `specter new`, waiting for the start page to be submitted
 * - submitted: the form was submitted; waiting for an agent to pick it up
 * - consumed: an agent received the answers (`specter wait` returned them)
 */
export type DraftStatus = 'open' | 'submitted' | 'consumed';

export interface Draft {
  id: string;
  status: DraftStatus;
  createdAt: string;
  /** Prefill for the Requirements box (text after `/make-plan`). */
  description?: string;
  answers?: DraftAnswers;
  submittedAt?: string;
  consumedAt?: string;
}

export async function getDraft(root: string, draftId: string): Promise<Draft | undefined> {
  return readJson<Draft | undefined>(draftFile(root, draftId), undefined);
}

export async function listDrafts(root: string): Promise<Draft[]> {
  let names: string[];
  try {
    names = await readdir(draftsDir(root));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  const drafts = await Promise.all(
    names.filter((n) => n.endsWith('.json')).map((n) => getDraft(root, n.slice(0, -5))),
  );
  return drafts
    .filter((d): d is Draft => !!d)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Start a new plan. If a draft was already submitted from the page's Make plan button and
 * no agent has picked it up yet, return that one instead, so `/make-plan` continues it.
 */
export async function createDraft(
  root: string,
  opts: { description?: string } = {},
): Promise<{ draft: Draft; reused: boolean }> {
  const waiting = (await listDrafts(root)).filter((d) => d.status === 'submitted').at(-1);
  if (waiting) return { draft: waiting, reused: true };
  const draft: Draft = {
    id: newId('d'),
    status: 'open',
    createdAt: new Date().toISOString(),
    ...(opts.description?.trim() ? { description: opts.description.trim() } : {}),
  };
  await writeJsonAtomic(draftFile(root, draft.id), draft);
  return { draft, reused: false };
}

export class DraftError extends Error {}

export function validateAnswers(answers: DraftAnswers): void {
  if (answers.type !== 'feature' && answers.type !== 'bugfix') {
    throw new DraftError('type must be "feature" or "bugfix"');
  }
  if (!answers.title?.trim()) throw new DraftError('title is required');
  if (answers.title.length > 200) throw new DraftError('title must be at most 200 characters');
  if (!answers.requirements?.trim()) throw new DraftError('requirements are required');
  if (!INVOLVEMENTS.includes(answers.involvement)) {
    throw new DraftError('involvement must be "all", "key" or "delegate"');
  }
  if (
    !Number.isInteger(answers.maxQuestions) ||
    answers.maxQuestions < 0 ||
    answers.maxQuestions > 20
  ) {
    throw new DraftError('maxQuestions must be a whole number from 0 to 20');
  }
}

/** Save the start page's answers. Called by the server when the form is submitted. */
export async function submitDraft(
  root: string,
  draftId: string,
  answers: DraftAnswers,
): Promise<Draft> {
  validateAnswers(answers);
  const file = draftFile(root, draftId);
  if (!(await getDraft(root, draftId))) throw new DraftError(`draft ${draftId} not found`);
  return updateJson<Draft>(file, undefined as unknown as Draft, (d) => {
    if (d.status === 'consumed')
      throw new DraftError(`draft ${draftId} was already used to start a plan`);
    return { ...d, status: 'submitted', answers, submittedAt: new Date().toISOString() };
  });
}

/**
 * Block until the draft is submitted, then mark it consumed and return it.
 * Returns undefined on timeout. A draft already consumed is returned again, so a retry
 * after a lost response still gets the answers.
 */
export async function waitForDraft(
  root: string,
  draftId: string,
  timeoutMs: number,
): Promise<Draft | undefined> {
  if (!(await getDraft(root, draftId))) throw new DraftError(`draft ${draftId} not found`);
  const ready = await poll(
    async () => {
      const d = await getDraft(root, draftId);
      return d && d.status !== 'open' ? d : undefined;
    },
    { timeoutMs },
  );
  if (!ready) return undefined;
  if (ready.status === 'consumed') return ready;
  return updateJson<Draft>(draftFile(root, draftId), ready, (d) =>
    d.status === 'submitted'
      ? { ...d, status: 'consumed', consumedAt: new Date().toISOString() }
      : d,
  );
}
