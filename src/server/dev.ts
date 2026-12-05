// Development server: `npm run dev:server` (restarts on change via node --watch).
import { serve } from '@hono/node-server';
import { findRoot } from '../store/paths.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 5174);
serve({ fetch: createApp({ root: findRoot() }).fetch, hostname: '127.0.0.1', port }, (info) => {
  console.log(`specter dev server on http://127.0.0.1:${info.port}`);
});
