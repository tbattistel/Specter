import { existsSync } from 'node:fs';
import path from 'node:path';
import { CLI, REPO } from './agent.js';

/** The tests drive the built CLI and server, so a build must exist. */
export default function globalSetup() {
  for (const file of [CLI, path.join(REPO, 'dist', 'web', 'index.html')]) {
    if (!existsSync(file)) throw new Error(`${file} is missing: run "npm run build" first`);
  }
}
