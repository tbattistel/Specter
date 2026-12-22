import type { PlanStatus, PlanType } from '../../../src/plan/types.js';

export const STATUS_LABEL: Record<PlanStatus, string> = {
  draft: 'Draft',
  interviewing: 'Interviewing',
  'ready-for-review': 'Ready for review',
  // Older plans only; there is no approval step any more.
  approved: 'Ready',
  'in-progress': 'In progress',
  done: 'Done',
};

export const TYPE_LABEL: Record<PlanType, string> = { feature: 'Feature', bugfix: 'Bug' };

const BUG_WORDS =
  /\b(bugs?|crash(es|ed|ing)?|errors?|broken|breaks?|fix(es)?|fails?|failing|failed|exceptions?|regressions?|not working|doesn'?t work|stack ?trace|wrong|incorrect|freez(es|ing)|hangs?)\b/i;

/** Guess Feature or Bug from the text; the user can change it with one click. */
export function guessType(text: string): PlanType {
  return BUG_WORDS.test(text) ? 'bugfix' : 'feature';
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", then a date. */
export function timeAgo(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d} day${d > 1 ? 's' : ''} ago`;
  return new Date(t).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/** Copy text; falls back to a hidden textarea where the Clipboard API isn't allowed. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok: boolean;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}
