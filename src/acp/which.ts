import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';

/** The value of PATH in `env`, whatever its case (Windows spells it `Path`). */
export function pathValue(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string {
  if (platform !== 'win32') return env.PATH ?? '';
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH' && env[k] !== undefined);
  return (key && env[key]) || '';
}

function isRunnable(file: string, platform: NodeJS.Platform): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    if (platform !== 'win32') accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Where `command` would be found, the way the agent process will be started: a path with
 * a folder in it is checked as is (relative to `cwd`), a bare name is looked up on PATH.
 * On Windows, PATHEXT's extensions (`.exe`, `.cmd`, …) are tried too. PATH is read on
 * every call, so a command installed after Specter started is found without a restart,
 * as long as it lands in a folder already on the PATH. Returns undefined when not found.
 */
export function findCommand(
  command: string,
  opts: { env?: NodeJS.ProcessEnv; cwd?: string; platform?: NodeJS.Platform } = {},
): string | undefined {
  const platform = opts.platform ?? process.platform;
  const env = opts.env ?? process.env;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const exts =
    platform === 'win32'
      ? [
          '',
          ...(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD')
            .split(';')
            .filter(Boolean)
            .map((e) => e.toLowerCase()),
        ]
      : [''];
  const tryFile = (base: string) => {
    for (const ext of exts) {
      if (ext && base.toLowerCase().endsWith(ext)) continue;
      const file = base + ext;
      if (isRunnable(file, platform)) return file;
    }
    return undefined;
  };
  if (!command) return undefined;
  if (command.includes('/') || (platform === 'win32' && command.includes('\\'))) {
    return tryFile(p.resolve(opts.cwd ?? process.cwd(), command));
  }
  const delimiter = platform === 'win32' ? ';' : ':';
  for (const dir of pathValue(env, platform).split(delimiter)) {
    const clean = dir.replace(/^"(.*)"$/, '$1');
    if (!clean) continue;
    const hit = tryFile(p.join(clean, command));
    if (hit) return hit;
  }
  return undefined;
}
