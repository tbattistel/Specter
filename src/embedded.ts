/**
 * Files built into the standalone binary: the web UI under `web/` and the skills under
 * `skills/`, keyed by path. scripts/build-binary.mjs embeds them either as Node
 * single-executable-application assets (plus `index.json`, the list of every path), or,
 * for the binaries built with Bun, as base64 strings it puts in `__SPECTER_ASSETS__`
 * before the CLI loads.
 */
declare global {
  var __SPECTER_ASSETS__: Record<string, string> | undefined;
}

const INDEX = 'index.json';

type Sea = typeof import('node:sea');

let sea: Sea | null | undefined;
/** node:sea when running as a Node single executable, else null. */
function nodeSea(): Sea | null {
  if (sea !== undefined) return sea;
  sea = null;
  try {
    // Not a static import: Bun has no node:sea.
    const mod = process.getBuiltinModule?.('node:sea') as Sea | undefined;
    if (mod?.isSea()) sea = mod;
  } catch {
    // not available on this runtime
  }
  return sea;
}

let keys: string[] | undefined;

/** True when running as the standalone `specter` binary. */
export function isStandalone(): boolean {
  return !!globalThis.__SPECTER_ASSETS__ || !!nodeSea();
}

/** Every embedded path, or an empty list outside the standalone binary. */
export function embeddedPaths(): string[] {
  if (keys) return keys;
  const bun = globalThis.__SPECTER_ASSETS__;
  const s = nodeSea();
  keys = bun
    ? Object.keys(bun).sort()
    : s
      ? (JSON.parse(s.getAsset(INDEX, 'utf8')) as string[])
      : [];
  return keys;
}

/** One embedded file (paths use `/`), or undefined if it isn't there. */
export function embeddedFile(file: string): Buffer | undefined {
  if (!embeddedPaths().includes(file)) return undefined;
  const bun = globalThis.__SPECTER_ASSETS__;
  if (bun) return Buffer.from(bun[file]!, 'base64');
  return Buffer.from(nodeSea()!.getAsset(file));
}
