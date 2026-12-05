import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { processAlive, readJson, writeJsonAtomic } from './fsutil.js';
import { stateDir } from './paths.js';

/** What an agent is waiting on: a plan's question card (`ask`) or a start page (`wait`). */
export type WaitTarget = { kind: 'plan'; slug: string } | { kind: 'draft'; id: string };

interface Listener {
  pid: number;
  kind: WaitTarget['kind'];
  key: string;
  since: string;
  /** ISO time after which the wait has surely ended (its timeout plus a margin). */
  until?: string;
}

export interface Listening {
  /** Plan slugs with an `ask` running. */
  plans: string[];
  /** Draft IDs with a `wait` running. */
  drafts: string[];
}

export function listenersDir(root: string): string {
  return path.join(stateDir(root), 'listeners');
}

const keyOf = (t: WaitTarget) => (t.kind === 'plan' ? t.slug : t.id);

/**
 * Record that this process is waiting on `target`, so the page can show "Agent is
 * listening". Returns a function that removes the record. A record left by a killed
 * process is ignored once that process is gone or its timeout has passed.
 */
export async function startListening(
  root: string,
  target: WaitTarget,
  timeoutMs: number,
): Promise<() => Promise<void>> {
  const file = path.join(
    listenersDir(root),
    `${target.kind}.${keyOf(target)}.${process.pid}.${randomBytes(3).toString('hex')}.json`,
  );
  const listener: Listener = {
    pid: process.pid,
    kind: target.kind,
    key: keyOf(target),
    since: new Date().toISOString(),
    ...(timeoutMs > 0 && Number.isFinite(timeoutMs)
      ? { until: new Date(Date.now() + timeoutMs + 5000).toISOString() }
      : {}),
  };
  await writeJsonAtomic(file, listener);
  const cleanup = () => rmSync(file, { force: true });
  process.once('exit', cleanup);
  return async () => {
    process.off('exit', cleanup);
    await rm(file, { force: true });
  };
}

/** Which plans and drafts have an agent waiting on them right now. */
export async function getListening(root: string): Promise<Listening> {
  const result: Listening = { plans: [], drafts: [] };
  let names: string[];
  try {
    names = await readdir(listenersDir(root));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return result;
    throw e;
  }
  const now = Date.now();
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    const file = path.join(listenersDir(root), name);
    const l = await readJson<Listener | undefined>(file, undefined).catch(() => undefined);
    if (!l) continue;
    const live = processAlive(l.pid) && (!l.until || Date.parse(l.until) > now);
    if (!live) {
      await rm(file, { force: true }).catch(() => {});
      continue;
    }
    const list = l.kind === 'plan' ? result.plans : result.drafts;
    if (!list.includes(l.key)) list.push(l.key);
  }
  result.plans.sort();
  result.drafts.sort();
  return result;
}
