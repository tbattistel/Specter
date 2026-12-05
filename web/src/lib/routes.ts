/** The app's pages, parsed from the URL path. */
export type Route =
  | { page: 'plans' }
  | { page: 'start'; draftId: string }
  | { page: 'plan'; slug: string }
  | { page: 'not-found'; path: string };

export function parseRoute(pathname: string): Route {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { page: 'plans' };
  if (parts.length === 2 && parts[0] === 'start') return { page: 'start', draftId: parts[1]! };
  if (parts.length === 2 && parts[0] === 'plans') return { page: 'plan', slug: parts[1]! };
  return { page: 'not-found', path: pathname };
}
