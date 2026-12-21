import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from '../package.json' with { type: 'json' };

/** Set by the standalone binary's build (scripts/build-binary.mjs); absent otherwise. */
declare const __SPECTER_BUILD__: { version: string; commit: string } | undefined;

const BUILD = typeof __SPECTER_BUILD__ === 'undefined' ? undefined : __SPECTER_BUILD__;

export const VERSION: string = BUILD?.version ?? pkg.version;

let commit: string | undefined;

/**
 * The commit this copy was built from: baked into the standalone binary, read from git in a
 * checkout, or "unknown" (for example an npm install).
 */
export function buildCommit(): string {
  if (commit) return commit;
  commit = BUILD?.commit;
  if (!commit) {
    try {
      // src/version.ts in a checkout, or dist/src/version.js after a build.
      const here = path.dirname(fileURLToPath(import.meta.url));
      const dir = [path.resolve(here, '..'), path.resolve(here, '..', '..')].find((d) =>
        existsSync(path.join(d, '.git')),
      );
      if (dir)
        commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
          cwd: dir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true,
        }).trim();
    } catch {
      // git missing or not a checkout
    }
  }
  return (commit ||= 'unknown');
}
