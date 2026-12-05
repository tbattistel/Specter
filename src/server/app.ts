import path from 'node:path';
import { Hono } from 'hono';
import { VERSION } from '../version.js';

export interface AppOptions {
  /** Repo root whose `.plans/` this server serves. */
  root: string;
}

/**
 * The HTTP app. Task 3 (s-server-live) adds the token check, plan, draft, question and
 * comment endpoints, and the SSE stream.
 */
export function createApp({ root }: AppOptions) {
  const app = new Hono();
  app.get('/api/health', (c) =>
    c.json({ ok: true, version: VERSION, root: path.resolve(root), pid: process.pid }),
  );
  return app;
}
