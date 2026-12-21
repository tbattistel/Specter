import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ignoredStateDirs = new Set<string>();

/**
 * Create `dir` (and its parents). When it is inside a repo's `.plans/.specter/` state
 * folder, also make sure that folder holds a `.gitignore` of `*`, so drafts, inboxes and
 * transcripts never show up in `git status` of the user's repo.
 */
export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  const parts = path.resolve(dir).split(path.sep);
  const at = parts.findIndex((p, i) => p === '.specter' && parts[i - 1] === '.plans');
  if (at < 0) return;
  const state = parts.slice(0, at + 1).join(path.sep) || path.sep;
  if (ignoredStateDirs.has(state)) return;
  await writeFile(path.join(state, '.gitignore'), '*\n', { flag: 'wx' }).catch((e) => {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  });
  ignoredStateDirs.add(state);
}

/** Windows can briefly refuse a rename while another process has the target open. */
const RETRYABLE = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * Write a file atomically: write a temp file in the same folder, flush it to disk, then
 * rename it over the target. A crash at any point leaves either the old or the new file,
 * never a partial one.
 */
export async function writeFileAtomic(
  file: string,
  data: string,
  opts: { mode?: number } = {},
): Promise<void> {
  await ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const fh = await open(tmp, 'w', opts.mode ?? 0o666);
  try {
    await fh.writeFile(data, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(tmp, file);
      return;
    } catch (e) {
      if (attempt >= 20 || !RETRYABLE.has((e as NodeJS.ErrnoException).code ?? '')) {
        await rm(tmp, { force: true });
        throw e;
      }
      await sleep(10 + attempt * 10);
    }
  }
}

export function writeJsonAtomic(
  file: string,
  value: unknown,
  opts: { mode?: number } = {},
): Promise<void> {
  return writeFileAtomic(file, JSON.stringify(value, null, 2) + '\n', opts);
}

/** Read and parse a JSON file; returns `fallback` if it doesn't exist. */
export async function readJson<T>(file: string, fallback: T): Promise<T> {
  let text: string;
  for (let attempt = 0; ; attempt++) {
    try {
      text = await readFile(file, 'utf8');
      break;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? '';
      if (code === 'ENOENT') return fallback;
      if (attempt >= 20 || !RETRYABLE.has(code)) throw e;
      await sleep(10 + attempt * 10);
    }
  }
  return JSON.parse(text) as T;
}

/**
 * Append one JSON line. A crash mid-append can leave a partial last line, which
 * `readJsonl` skips, so earlier lines are never lost.
 */
export async function appendJsonl(file: string, value: unknown): Promise<void> {
  await ensureDir(path.dirname(file));
  const fh = await open(file, 'a+');
  try {
    // Start on a fresh line if a previous append was cut off.
    const { size } = await fh.stat();
    let prefix = '';
    if (size > 0) {
      const last = Buffer.alloc(1);
      await fh.read(last, 0, 1, size - 1);
      if (last.toString() !== '\n') prefix = '\n';
    }
    await fh.writeFile(prefix + JSON.stringify(value) + '\n', 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
}

/** Read a JSONL file, skipping blank and unparseable (partially written) lines. */
export async function readJsonl<T>(file: string): Promise<T[]> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  const out: T[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch {
      // partial line from an interrupted append
    }
  }
  return out;
}

const LOCK_STALE_MS = 10_000;
const LOCK_TIMEOUT_MS = 15_000;

/**
 * Run `fn` while holding an exclusive lock (a lock folder next to `file`). Used for
 * read-modify-write updates so two processes never overwrite each other's changes.
 * A lock left behind by a crashed process is broken after 10 seconds.
 */
export async function withLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  await ensureDir(path.dirname(file));
  const start = Date.now();
  for (;;) {
    try {
      await mkdir(lock);
      await writeFile(path.join(lock, 'owner'), String(process.pid)).catch(() => {});
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const age = await stat(lock).then(
        (s) => Date.now() - s.mtimeMs,
        () => 0,
      );
      if (age > LOCK_STALE_MS) {
        await rm(lock, { recursive: true, force: true });
        continue;
      }
      if (Date.now() - start > LOCK_TIMEOUT_MS) {
        throw new Error(`timed out waiting for lock ${lock}`, { cause: e });
      }
      await sleep(15 + Math.random() * 25);
    }
  }
  try {
    return await fn();
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

/** Atomically update a JSON file under a lock. */
export function updateJson<T>(
  file: string,
  fallback: T,
  fn: (value: T) => T | Promise<T>,
): Promise<T> {
  return withLock(file, async () => {
    const next = await fn(await readJson(file, fallback));
    await writeJsonAtomic(file, next);
    return next;
  });
}

export interface PollOptions {
  /** Give up after this many milliseconds. 0 or Infinity waits forever. */
  timeoutMs: number;
  intervalMs?: number;
  signal?: AbortSignal;
}

/**
 * Call `check` until it returns a value other than undefined, or the timeout passes
 * (then returns undefined). Polling keeps behaviour identical on every OS and filesystem,
 * including WSL's /mnt drives where file watching is unreliable.
 */
export async function poll<T>(
  check: () => Promise<T | undefined>,
  { timeoutMs, intervalMs = 150, signal }: PollOptions,
): Promise<T | undefined> {
  const deadline = timeoutMs > 0 && Number.isFinite(timeoutMs) ? Date.now() + timeoutMs : Infinity;
  for (;;) {
    const value = await check();
    if (value !== undefined) return value;
    if (signal?.aborted || Date.now() >= deadline) return undefined;
    await sleep(Math.min(intervalMs, Math.max(0, deadline - Date.now())));
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;
}

/** True if a process with this ID is running (EPERM means it exists but isn't ours). */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
