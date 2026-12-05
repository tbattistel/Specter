import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { VERSION } from '../version.js';
import { detectWsl, wslVmIp } from '../launch/index.js';
import { poll, processAlive, readJson, withLock, writeJsonAtomic } from '../store/fsutil.js';
import { createApp } from './app.js';

/** Contents of the server info file. */
export interface ServerInfo {
  pid: number;
  port: number;
  host: string;
  /** Base URL, e.g. http://127.0.0.1:51234 */
  url: string;
  version: string;
  /** Repo root this server serves. */
  root: string;
  /** Every request must carry this token; page URLs include it as `?t=`. */
  token: string;
  /** Extra base URLs the server also listens on (the WSL VM's IP address under WSL). */
  altUrls?: string[];
  startedAt: string;
}

/** A page or API URL on this server, with the access token. */
export function serverUrl(info: Pick<ServerInfo, 'url' | 'token'>, pathname = '/'): string {
  const u = new URL(pathname, info.url);
  u.searchParams.set('t', info.token);
  return u.href;
}

/** `~/.specter`, or `$SPECTER_HOME` (used by tests). */
export function specterHome(): string {
  return process.env.SPECTER_HOME || path.join(homedir(), '.specter');
}

/**
 * Server info file for a repo: `~/.specter/servers/<hash of repo root>.json`.
 * One server per repo, so plans in different repos never share or kill each other's server.
 */
export function serverInfoFile(root: string): string {
  const key = createHash('sha256')
    .update(path.resolve(root).toLowerCase())
    .digest('hex')
    .slice(0, 16);
  return path.join(specterHome(), 'servers', `${key}.json`);
}

export function readServerInfo(root: string): Promise<ServerInfo | undefined> {
  return readJson<ServerInfo | undefined>(serverInfoFile(root), undefined).catch(() => undefined);
}

/** True when a server answers /api/health for this root and version. */
export async function isHealthy(info: ServerInfo): Promise<boolean> {
  try {
    if (!info.token) return false;
    const res = await fetch(serverUrl(info, '/api/health'), {
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as {
      ok?: boolean;
      version?: string;
      root?: string;
      pid?: number;
    };
    return (
      body.ok === true &&
      body.version === info.version &&
      body.pid === info.pid &&
      path.resolve(body.root ?? '') === path.resolve(info.root)
    );
  } catch {
    return false;
  }
}

/**
 * Run the server in this process until it is stopped. Writes the server info file once
 * listening and removes it on shutdown.
 */
export async function runServer(
  root: string,
  opts: { port?: number; host?: string } = {},
): Promise<{
  info: ServerInfo;
  close: () => Promise<void>;
}> {
  const host = opts.host ?? '127.0.0.1';
  const token = randomBytes(18).toString('base64url');
  const server = createApp({ root, token });
  await server.watcher.start();
  const listen = (hostname: string, port: number) =>
    new Promise<{ server: ReturnType<typeof serve>; port: number }>((resolve, reject) => {
      const s = serve({ fetch: server.app.fetch, hostname, port }, (addr) =>
        resolve({ server: s, port: addr.port }),
      );
      s.once('error', reject);
    });
  const main = await listen(host, opts.port ?? 0);
  const servers = [main.server];
  const port = main.port;

  // Under WSL, Windows may not reach the server on localhost (localhost forwarding off),
  // so also listen on the WSL VM's IP address; the browser launcher falls back to it.
  const altUrls: string[] = [];
  if (!opts.host && detectWsl()) {
    const ip = await wslVmIp();
    if (ip) {
      try {
        servers.push((await listen(ip, port)).server);
        altUrls.push(`http://${ip}:${port}`);
      } catch {
        // port taken on that address: localhost only
      }
    }
  }

  const info: ServerInfo = {
    pid: process.pid,
    port,
    host,
    url: `http://${host}:${port}`,
    version: VERSION,
    root: path.resolve(root),
    token,
    ...(altUrls.length ? { altUrls } : {}),
    startedAt: new Date().toISOString(),
  };
  const file = serverInfoFile(root);
  // The file holds the token, so only this user may read it.
  await writeJsonAtomic(file, info, { mode: 0o600 });

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    server.close();
    await Promise.all(
      servers.map(
        (s) =>
          new Promise<void>((r) => {
            s.close(() => r());
            // Open SSE streams would otherwise keep the server alive.
            (s as { closeAllConnections?: () => void }).closeAllConnections?.();
          }),
      ),
    );
    // Only remove the file if it still describes this process.
    const current = await readServerInfo(root);
    if (current?.pid === process.pid) await rm(file, { force: true });
  };
  return { info, close };
}

/**
 * How to start this program again: the standalone binary itself, the built CLI, or
 * (in development and tests) the TypeScript source through tsx.
 */
export async function selfCommand(args: string[]): Promise<{ command: string; args: string[] }> {
  try {
    const sea = await import('node:sea');
    if (sea.isSea()) return { command: process.execPath, args };
  } catch {
    // node:sea is unavailable on this Node version; not a standalone binary
  }
  const builtEntry = fileURLToPath(new URL('../cli/index.js', import.meta.url));
  if (existsSync(builtEntry)) return { command: process.execPath, args: [builtEntry, ...args] };
  // Development: run the TypeScript source through tsx, resolved from this package so it
  // works whatever the child's working folder is.
  const srcEntry = fileURLToPath(new URL('../cli/index.ts', import.meta.url));
  const tsxDir = path.dirname(createRequire(import.meta.url).resolve('tsx/package.json'));
  const loader = pathToFileURL(path.join(tsxDir, 'dist', 'loader.mjs')).href;
  return { command: process.execPath, args: ['--import', loader, srcEntry, ...args] };
}

export interface EnsureResult {
  info: ServerInfo;
  /** True when an already-running server was reused. */
  reused: boolean;
}

/**
 * Return the running server for this repo, or start a new detached one. A stale info file
 * (process gone, wrong version, or not answering) is replaced automatically.
 */
export async function ensureServer(
  root: string,
  opts: { timeoutMs?: number } = {},
): Promise<EnsureResult> {
  const existing = await readServerInfo(root);
  if (existing && (await isHealthy(existing))) return { info: existing, reused: true };
  // Only one caller starts a server; others wait on the lock, then reuse it.
  return withLock(`${serverInfoFile(root)}.start`, () =>
    startServer(root, opts.timeoutMs ?? 15_000),
  );
}

async function startServer(root: string, timeoutMs: number): Promise<EnsureResult> {
  const existing = await readServerInfo(root);
  if (existing && (await isHealthy(existing))) return { info: existing, reused: true };
  if (existing) {
    // Stale: an old version still running gets stopped; a dead one just loses its file.
    if (existing.version !== VERSION && processAlive(existing.pid)) {
      try {
        process.kill(existing.pid);
      } catch {
        // already gone
      }
    }
    await rm(serverInfoFile(root), { force: true });
  }

  const { command, args } = await selfCommand(['serve', '--root', path.resolve(root)]);
  const child = spawn(command, args, {
    cwd: root,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: process.env,
  });
  child.unref();
  const pid = child.pid;
  if (pid === undefined) throw new Error('could not start the specter server');

  const info = await poll(
    async () => {
      const i = await readServerInfo(root);
      return i && i.pid === pid && (await isHealthy(i)) ? i : undefined;
    },
    { timeoutMs, intervalMs: 100 },
  );
  if (!info) {
    throw new Error(
      `the specter server (pid ${pid}) did not start within ${timeoutMs / 1000} seconds`,
    );
  }
  return { info, reused: false };
}

/** Stop the repo's server. Returns the info of the server that was stopped, if any. */
export async function stopServer(root: string): Promise<ServerInfo | undefined> {
  const info = await readServerInfo(root);
  if (!info) return undefined;
  const alive = processAlive(info.pid);
  if (alive) {
    try {
      process.kill(info.pid);
    } catch {
      // already gone
    }
    await poll(async () => (processAlive(info.pid) ? undefined : true), {
      timeoutMs: 5000,
      intervalMs: 50,
    });
  }
  await rm(serverInfoFile(root), { force: true });
  return alive ? info : undefined;
}
