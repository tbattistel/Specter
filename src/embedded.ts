import * as sea from 'node:sea';

/**
 * Files built into the standalone binary: the web UI under `web/` and the skills under
 * `skills/`. scripts/build-binary.mjs embeds them as single-executable-application assets,
 * plus `index.json`, the list of every embedded path.
 */
const INDEX = 'index.json';

let keys: string[] | undefined;

/** True when running as the standalone `specter` binary. */
export function isStandalone(): boolean {
  try {
    return sea.isSea();
  } catch {
    return false;
  }
}

/** Every embedded path, or an empty list outside the standalone binary. */
export function embeddedPaths(): string[] {
  if (keys) return keys;
  keys = [];
  if (isStandalone()) {
    const raw = sea.getAsset(INDEX, 'utf8');
    keys = JSON.parse(raw) as string[];
  }
  return keys;
}

/** One embedded file (paths use `/`), or undefined if it isn't there. */
export function embeddedFile(file: string): Buffer | undefined {
  if (!embeddedPaths().includes(file)) return undefined;
  return Buffer.from(sea.getAsset(file));
}
