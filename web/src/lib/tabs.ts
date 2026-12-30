/** The plan view's tabs, kept in the URL as `?tab=` so a reload or a shared link opens the same one. */
export type PlanTab = 'requirements' | 'design' | 'tasks';

export const PLAN_TABS: readonly PlanTab[] = ['requirements', 'design', 'tasks'];

export function isPlanTab(v: unknown): v is PlanTab {
  return typeof v === 'string' && (PLAN_TABS as readonly string[]).includes(v);
}

/** The tab named in `search`, or Requirements. */
export function tabFromSearch(search: string): PlanTab {
  const v = new URLSearchParams(search).get('tab');
  return isPlanTab(v) ? v : 'requirements';
}

/** `href` with `?tab=` set (left out for the first tab), keeping every other parameter. */
export function withTab(href: string, tab: PlanTab): string {
  const url = new URL(href);
  if (tab === 'requirements') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  return url.toString();
}

/** The tab that holds an in-page anchor (`req-R1.2`, `task-t-x`), if any. */
export function tabForAnchor(id: string): PlanTab | undefined {
  if (id.startsWith('req-')) return 'requirements';
  if (id.startsWith('task-')) return 'tasks';
  if (isPlanTab(id)) return id;
  return undefined;
}

/** A query string without `tab`, for links to other pages. */
export function searchWithoutTab(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('tab');
  const q = params.toString();
  return q ? `?${q}` : '';
}

/** Design and Tasks light up once the interview is over (any status after `interviewing`). */
export function interviewOver(status: string | undefined): boolean {
  return !!status && status !== 'draft' && status !== 'interviewing';
}
