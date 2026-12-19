import type { Draft, DraftAnswers, Involvement } from '../../../src/store/drafts.js';
import type { PlanSummary } from '../../../src/store/plans.js';
import type { Progress } from '../../../src/store/progress.js';
import type { QuestionsState } from '../../../src/store/questions.js';
import type { PlanSnapshot } from '../../../src/watch/index.js';

export type {
  Draft,
  DraftAnswers,
  Involvement,
  PlanSummary,
  PlanSnapshot,
  Progress,
  QuestionsState,
};

export interface PlanDetail extends PlanSnapshot {
  progress: Progress;
  questions: QuestionsState;
  listening: boolean;
  unread: number;
}

/**
 * The server's access token, from `?t=` in the page URL. It is kept in the URL (not
 * cookies or local storage), so it works in every agent's built-in browser.
 */
export const token = new URLSearchParams(location.search).get('t') ?? '';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: {
        'x-specter-token': token,
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(
      0,
      "Can't reach the Specter server. Is it still running? Try `specter open`.",
    );
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `request failed (${res.status})`);
  return data;
}

export const listPlans = () => api<{ plans: PlanSummary[] }>('/api/plans').then((r) => r.plans);
export const getPlan = (slug: string) => api<PlanDetail>(`/api/plans/${encodeURIComponent(slug)}`);
export const createDraft = () =>
  api<{ draft: Draft; reused: boolean }>('/api/drafts', { body: {} });
export const getDraft = (id: string) =>
  api<{ draft: Draft; listening: boolean }>(`/api/drafts/${encodeURIComponent(id)}`);
export const submitDraft = (id: string, answers: DraftAnswers) =>
  api<{ draft: Draft; listening: boolean }>(`/api/drafts/${encodeURIComponent(id)}/submit`, {
    body: { answers },
  });
