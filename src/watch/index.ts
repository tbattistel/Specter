import { watch, type FSWatcher } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { loadPlan } from '../plan/load.js';
import type { PlanIssue, PlanModel } from '../plan/types.js';
import { getDraft, type Draft } from '../store/drafts.js';
import { getListening, type Listening } from '../store/listening.js';
import { readJson, readJsonl } from '../store/fsutil.js';
import { planState, plansDir, STATE_DIR } from '../store/paths.js';
import { planDirForSlug } from '../store/plans.js';
import { getProgress, type Progress } from '../store/progress.js';
import { getQuestions, type QuestionsState } from '../store/questions.js';

/** A plan as sent to the page: the loaded model, with Sets turned into arrays. */
export interface PlanView {
  slug: string;
  json: PlanModel['json'];
  markdown: PlanModel['markdown'];
  requirements: PlanModel['requirements'];
  bug?: PlanModel['bug'];
  requirementIds: string[];
}

export function toPlanView(slug: string, model: PlanModel): PlanView {
  return {
    slug,
    json: model.json,
    markdown: model.markdown,
    requirements: model.requirements,
    ...(model.bug ? { bug: model.bug } : {}),
    requirementIds: [...model.requirementIds].sort(),
  };
}

/** The current state of one plan folder. */
export interface PlanSnapshot {
  slug: string;
  /** False when the files on disk are invalid right now (mid-edit, or a mistake). */
  ok: boolean;
  /** The plan as currently on disk if valid, else the last valid version seen (if any). */
  plan?: PlanView;
  /** True when `plan` is an older valid version because the files on disk are invalid. */
  stale: boolean;
  /** Errors and warnings for the files as currently on disk. */
  issues: PlanIssue[];
}

export type WatchEvent =
  | { type: 'plan'; slug: string; data: PlanSnapshot }
  | { type: 'plan-removed'; slug: string; data: { slug: string } }
  | { type: 'questions'; slug: string; data: QuestionsState }
  | { type: 'inbox'; slug: string; data: { unread: number } }
  | { type: 'progress'; slug: string; data: Progress }
  | { type: 'runs'; slug: string; data: { slug: string } }
  /** A run's queue state changed (published by the runner, not the file watcher). */
  | { type: 'run'; slug: string; data: unknown }
  /** One new transcript entry of a running task (published by the runner). */
  | {
      type: 'transcript';
      slug: string;
      data: { slug: string; runId: string; taskId: string; attempt: number; entry: unknown };
    }
  | { type: 'draft'; data: Draft }
  | { type: 'listening'; data: Listening };

export interface PlanWatcherOptions {
  /** Wait this long after a change before reloading, to group a burst of writes. */
  debounceMs?: number;
  /** Rescan this often even without file events (some filesystems, e.g. WSL /mnt, miss them). */
  pollMs?: number;
}

/** Signature of a file: changes whenever it is rewritten (atomic renames change the inode). */
type Sigs = Map<string, string>;

/**
 * Watches `.plans/` and reports what changed: plans (re-loaded and validated), questions,
 * inbox, progress, runs, drafts and which plans have an agent listening.
 *
 * File events only trigger a rescan; the rescan compares file signatures with the last
 * scan, so a burst of events, or an event plus the periodic poll, reports each change once.
 */
export class PlanWatcher {
  private readonly root: string;
  private readonly debounceMs: number;
  private readonly pollMs: number;
  private sigs: Sigs = new Map();
  private snapshots = new Map<string, PlanSnapshot>();
  private listening: Listening = { plans: [], drafts: [] };
  private listeners = new Set<(e: WatchEvent) => void>();
  private fsWatcher?: FSWatcher;
  /** Linux: one watcher per folder (recursive watching there can miss early changes). */
  private dirWatchers = new Map<string, FSWatcher>();
  private readonly perDir = process.platform !== 'win32' && process.platform !== 'darwin';
  private pollTimer?: NodeJS.Timeout;
  private debounceTimer?: NodeJS.Timeout;
  private scanning?: Promise<void>;
  private rescanQueued = false;
  private closed = false;

  constructor(root: string, opts: PlanWatcherOptions = {}) {
    this.root = root;
    this.debounceMs = opts.debounceMs ?? 50;
    this.pollMs = opts.pollMs ?? 1000;
  }

  /** Take the first scan (without emitting events) and start watching. */
  async start(): Promise<void> {
    await this.scan(false);
    this.watchFs();
    this.pollTimer = setInterval(() => this.schedule(0), this.pollMs);
    this.pollTimer.unref();
  }

  close(): void {
    this.closed = true;
    this.fsWatcher?.close();
    for (const w of this.dirWatchers.values()) w.close();
    this.dirWatchers.clear();
    clearInterval(this.pollTimer);
    clearTimeout(this.debounceTimer);
    this.listeners.clear();
  }

  subscribe(fn: (e: WatchEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Send an event to every subscriber (used by the runner for run and transcript events). */
  publish(e: WatchEvent): void {
    this.emit(e);
  }

  getListening(): Listening {
    return this.listening;
  }

  /** The plan's snapshot, loading it now if the watcher hasn't seen it yet. */
  async getPlan(slug: string): Promise<PlanSnapshot | undefined> {
    const known = this.snapshots.get(slug);
    if (known) return known;
    const dir = planDirForSlug(this.root, slug);
    if (!dir) return undefined;
    const exists = await stat(path.join(dir, 'plan.json')).then(
      () => true,
      () => false,
    );
    if (!exists) return undefined;
    return this.reloadPlan(slug);
  }

  /** Rescan now and wait for it to finish (used by tests and after server writes). */
  async refresh(): Promise<void> {
    await this.runScan();
  }

  private onFsEvent = (file: string | Buffer | null) => {
    if (file && /\.(tmp|lock)$|\.lock[\\/]/.test(String(file))) return;
    this.schedule(this.debounceMs);
  };

  /** Linux: watch exactly the folders the last scan found (plus `.plans/` itself). */
  private syncDirWatchers(dirs: Set<string>) {
    if (!this.perDir || this.closed) return;
    const wanted = new Set(['', ...dirs]);
    for (const [rel, w] of this.dirWatchers) {
      if (!wanted.has(rel)) {
        w.close();
        this.dirWatchers.delete(rel);
      }
    }
    for (const rel of wanted) {
      if (this.dirWatchers.has(rel)) continue;
      try {
        const w = watch(path.join(plansDir(this.root), rel), (_e, f) => this.onFsEvent(f));
        w.on('error', () => {
          w.close();
          this.dirWatchers.delete(rel);
        });
        this.dirWatchers.set(rel, w);
      } catch {
        // folder vanished; the next scan sorts it out
      }
    }
  }

  private watchFs() {
    if (this.perDir) return; // set up by syncDirWatchers after each scan
    const dir = plansDir(this.root);
    try {
      this.fsWatcher = watch(dir, { recursive: true }, (_event, file) => this.onFsEvent(file));
      this.fsWatcher.on('error', () => {
        // Fall back to polling only (e.g. the folder was removed).
        this.fsWatcher?.close();
        this.fsWatcher = undefined;
      });
    } catch {
      // Recursive watching unsupported here: polling still catches every change.
    }
  }

  private schedule(delay: number) {
    if (this.closed) return;
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => void this.runScan(), delay);
  }

  private runScan(): Promise<void> {
    if (this.scanning) {
      this.rescanQueued = true;
      return this.scanning;
    }
    this.scanning = this.scan(true)
      .catch(() => {})
      .finally(() => {
        this.scanning = undefined;
        if (this.rescanQueued && !this.closed) {
          this.rescanQueued = false;
          void this.runScan();
        }
      });
    return this.scanning;
  }

  private emit(e: WatchEvent) {
    for (const fn of this.listeners) {
      try {
        fn(e);
      } catch {
        // a broken subscriber must not stop the others
      }
    }
  }

  private async reloadPlan(slug: string): Promise<PlanSnapshot | undefined> {
    const dir = planDirForSlug(this.root, slug)!;
    const result = await loadPlan(dir);
    const prev = this.snapshots.get(slug);
    const snapshot: PlanSnapshot = result.ok
      ? {
          slug,
          ok: true,
          plan: toPlanView(slug, result.plan!),
          stale: false,
          issues: result.issues,
        }
      : { slug, ok: false, plan: prev?.plan, stale: !!prev?.plan, issues: result.issues };
    this.snapshots.set(slug, snapshot);
    return snapshot;
  }

  private async scan(emit: boolean): Promise<void> {
    const { sigs: next, dirs } = await collectSigs(this.root);
    this.syncDirWatchers(dirs);
    const changed = new Set<string>();
    for (const [file, sig] of next) if (this.sigs.get(file) !== sig) changed.add(file);
    for (const file of this.sigs.keys()) if (!next.has(file)) changed.add(file);
    this.sigs = next;

    const plans = new Set<string>();
    const state = new Map<string, Set<string>>(); // slug -> kinds
    const drafts = new Set<string>();
    for (const file of changed) {
      const parts = file.split('/');
      if (parts[0] === STATE_DIR) {
        if (parts[1] === 'drafts' && parts[2]?.endsWith('.json')) drafts.add(parts[2].slice(0, -5));
        else if (parts[1] === 'plans' && parts[2] && parts[3]) {
          const kind = parts[3] === 'runs' ? 'runs' : parts[3].replace(/(-read)?\.jsonl?$/, '');
          if (!state.has(parts[2])) state.set(parts[2], new Set());
          state.get(parts[2])!.add(kind);
        }
      } else if (parts.length >= 2) {
        plans.add(parts[0]!);
      }
    }

    for (const slug of plans) {
      const exists = next.has(`${slug}/plan.json`);
      if (!exists) {
        if (this.snapshots.delete(slug) && emit)
          this.emit({ type: 'plan-removed', slug, data: { slug } });
        continue;
      }
      const snapshot = await this.reloadPlan(slug);
      if (emit && snapshot) this.emit({ type: 'plan', slug, data: snapshot });
    }
    if (emit) {
      for (const [slug, kinds] of state) {
        if (kinds.has('questions'))
          this.emit({ type: 'questions', slug, data: await getQuestions(this.root, slug) });
        if (kinds.has('inbox'))
          this.emit({ type: 'inbox', slug, data: { unread: await unreadCount(this.root, slug) } });
        if (kinds.has('progress'))
          this.emit({ type: 'progress', slug, data: await getProgress(this.root, slug) });
        if (kinds.has('runs')) this.emit({ type: 'runs', slug, data: { slug } });
      }
      for (const id of drafts) {
        const draft = await getDraft(this.root, id).catch(() => undefined);
        if (draft) this.emit({ type: 'draft', data: draft });
      }
    }
    // Listeners also end without a file change (a killed process, an expired timeout),
    // so this is recomputed on every scan.
    const listening = await getListening(this.root);
    if (JSON.stringify(listening) !== JSON.stringify(this.listening)) {
      this.listening = listening;
      if (emit) this.emit({ type: 'listening', data: listening });
    }
  }
}

/** Number of comments in a plan's inbox that the agent hasn't read yet. */
export async function unreadCount(root: string, slug: string): Promise<number> {
  const all = await readJsonl<{ id: string }>(planState.inbox(root, slug));
  const { read } = await readJson<{ read: string[] }>(planState.inboxCursor(root, slug), {
    read: [],
  });
  const seen = new Set(read);
  return all.filter((c) => !seen.has(c.id)).length;
}

/**
 * Signatures of the files that matter, keyed by path relative to `.plans/` (with `/`):
 * plan folders' files, and the state store except transcripts and lock folders.
 */
async function collectSigs(root: string): Promise<{ sigs: Sigs; dirs: Set<string> }> {
  const base = plansDir(root);
  const sigs: Sigs = new Map();
  const dirs = new Set<string>();
  const walk = async (rel: string, depth: number): Promise<void> => {
    let entries;
    try {
      entries = await readdir(path.join(base, rel), { withFileTypes: true });
    } catch {
      return;
    }
    await Promise.all(
      entries.map(async (e) => {
        const childRel = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (depth >= 4 || e.name.endsWith('.lock') || e.name === 'transcripts') return;
          if (depth === 0 && e.name.startsWith('.') && e.name !== STATE_DIR) return;
          dirs.add(childRel);
          return walk(childRel, depth + 1);
        }
        if (!e.isFile() || /\.tmp$/.test(e.name) || depth === 0) return;
        try {
          const s = await stat(path.join(base, childRel));
          sigs.set(childRel, `${s.mtimeMs}:${s.size}:${s.ino}`);
        } catch {
          // removed while scanning
        }
      }),
    );
  };
  await walk('', 0);
  return { sigs, dirs };
}
