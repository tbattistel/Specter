import { api, type PlanDetail } from './api.js';
import { live } from './live.svelte.js';

/** Where a comment went, shown in a status chip next to the comment box. */
export type CommentResult = 'listening' | 'saved';

export async function sendComment(
  slug: string,
  target: string,
  text: string,
): Promise<CommentResult> {
  const res = await api<{ listening: boolean }>(`/api/plans/${encodeURIComponent(slug)}/comments`, {
    body: { target, text },
  });
  return res.listening || live.listening.plans.includes(slug) ? 'listening' : 'saved';
}

export function answerQuestion(
  slug: string,
  id: string,
  body: { action: 'answer'; answer: string } | { action: 'skip' | 'finish' },
) {
  return api(`/api/plans/${encodeURIComponent(slug)}/questions/${encodeURIComponent(id)}`, {
    body,
  });
}

export function approvePlan(slug: string) {
  return api<{ status: string }>(`/api/plans/${encodeURIComponent(slug)}/approve`, { body: {} });
}

export type { PlanDetail };
