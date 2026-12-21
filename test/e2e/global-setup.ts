import { existsSync } from 'node:fs';
import path from 'node:path';
import { BINARY, CLI, REPO } from './agent.js';

/** The tests drive the built CLI and server, so a build must exist. */
export default function globalSetup() {
  const needed = BINARY ? [BINARY] : [CLI, path.join(REPO, 'dist', 'web', 'index.html')];
  for (const file of needed) {
    if (!existsSync(file))
      throw new Error(`${file} is missing: run "npm run build${BINARY ? ':binary' : ''}" first`);
  }
}
