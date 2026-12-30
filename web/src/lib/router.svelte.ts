import { parseRoute } from './routes.js';
import { searchWithoutTab } from './tabs.js';

export type { Route } from './routes.js';

/**
 * A tiny History API router. Pages: `/` (Plans), `/start/:draftId`, `/plans/:slug`.
 * Navigation stays in the same tab (no pop-ups or new windows) and keeps `?t=`.
 */
export const router = $state({ route: parseRoute(location.pathname) });

/** `path` with the current query string (the token) kept, minus the page's own `?tab=`. */
export function href(path: string): string {
  return path + searchWithoutTab(location.search);
}

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  const url = href(path);
  if (opts.replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  router.route = parseRoute(path);
  window.scrollTo(0, 0);
}

addEventListener('popstate', () => {
  router.route = parseRoute(location.pathname);
});

/** Click handler for in-app links: navigate without a reload; modified clicks behave normally. */
export function linkClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return;
  const a = e.currentTarget as HTMLAnchorElement;
  e.preventDefault();
  navigate(a.pathname);
}
