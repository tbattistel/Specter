// Development server: `npm run dev:server` (restarts on change via node --watch).
// The UI dev server (`vite dev`, port 5173) proxies /api here.
import { serve } from '@hono/node-server';
import { findRoot } from '../store/paths.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 5174);
const token = process.env.SPECTER_DEV_TOKEN ?? 'dev';
const { app } = createApp({ root: findRoot(), token });
serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, (info) => {
  console.log(`specter dev server on http://127.0.0.1:${info.port}`);
  console.log(`UI (with vite dev): http://localhost:5173/?t=${token}`);
});
