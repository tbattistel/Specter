import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * A small wrapper around the git CLI. Every command runs in `root`, so paths are relative
 * to it (diffs use `--relative`), even when `root` is a folder inside a bigger repo.
 */

export class GitError extends Error {}

/** Specter's own identity for snapshot commits, so repos with no user.name still work. */
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Specter',
  GIT_AUTHOR_EMAIL: 'specter@localhost',
  GIT_COMMITTER_NAME: 'Specter',
  GIT_COMMITTER_EMAIL: 'specter@localhost',
};

export interface GitOptions {
  env?: Record<string, string>;
  timeoutMs?: number;
  /** Treat pathspecs literally (no globs or magic). */
  literal?: boolean;
}

export function git(root: string, args: string[], opts: GitOptions = {}): Promise<string> {
  const pre = ['-c', 'core.quotePath=false', ...(opts.literal ? ['--literal-pathspecs'] : [])];
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [...pre, ...args],
      {
        cwd: root,
        env: { ...process.env, ...opts.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
        timeout: opts.timeoutMs ?? 120_000,
        maxBuffer: 256 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = (stderr || err.message).trim().split('\n').slice(-3).join(' ');
          reject(new GitError(`git ${args[0]} failed: ${msg}`, { cause: err }));
        } else resolve(stdout);
      },
    );
  });
}

/** True when `root` is inside a git work tree. */
export async function isRepo(root: string): Promise<boolean> {
  try {
    return (await git(root, ['rev-parse', '--is-inside-work-tree'])).trim() === 'true';
  } catch {
    return false;
  }
}

/** The commit HEAD points to, or undefined in a repo with no commits yet. */
export async function head(root: string): Promise<string | undefined> {
  try {
    return (await git(root, ['rev-parse', '--verify', '-q', 'HEAD'])).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Commits reachable from `to` but not from `from`. */
export async function countCommits(root: string, from: string | undefined, to: string | undefined) {
  if (!to || from === to) return 0;
  const range = from ? `${from}..${to}` : to;
  return Number((await git(root, ['rev-list', '--count', range])).trim()) || 0;
}

/**
 * Save the working tree under `root` (tracked files and untracked files git doesn't
 * ignore) as a commit stored at `ref`, without touching the branch, the index or any
 * file. It works on a private copy of the index. `exclude` paths (absolute) are left out.
 */
export async function snapshot(
  root: string,
  opts: { ref: string; message: string; exclude?: string[] },
): Promise<string> {
  const tmp = await mkdtemp(path.join(tmpdir(), 'specter-index-'));
  const index = path.join(tmp, 'index');
  try {
    const real = path.resolve(root, (await git(root, ['rev-parse', '--git-path', 'index'])).trim());
    // Starting from the real index lets git reuse its stat cache: fast on big repos. The
    // copy keeps the original's timestamps, or git's check for "racily clean" entries
    // (files changed in the same second the index was written) would trust stale stat data.
    try {
      await copyFile(real, index);
      const st = await stat(real);
      await utimes(index, st.atime, st.mtime);
    } catch {
      await rm(index, { force: true });
    }
    const env = { ...IDENTITY, GIT_INDEX_FILE: index };
    const excludes: string[] = [];
    for (const abs of opts.exclude ?? []) {
      const rel = path.relative(root, abs);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const posix = rel.split(path.sep).join('/');
      // git refuses to name an ignored path, even to exclude it; it's left out anyway.
      if (await isIgnored(root, posix)) continue;
      excludes.push(`:(exclude)${posix}`);
    }
    await git(root, ['add', '-A', '--', '.', ...excludes], { env });
    const tree = (await git(root, ['write-tree'], { env })).trim();
    const parent = await head(root);
    const commit = (
      await git(
        root,
        ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', opts.message],
        {
          env,
        },
      )
    ).trim();
    await git(root, ['update-ref', opts.ref, commit]);
    return commit;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

/** True when git ignores `rel` (a path relative to `root`). */
async function isIgnored(root: string, rel: string): Promise<boolean> {
  try {
    await git(root, ['check-ignore', '-q', '--no-index', '--', rel]);
    return true;
  } catch {
    return false;
  }
}

/** Unified diff between two commits, limited to `root` (paths relative to it). */
export function diff(root: string, from: string, to: string, paths?: string[]): Promise<string> {
  return git(
    root,
    [
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '-M',
      '--relative',
      from,
      to,
      ...(paths ? ['--', ...paths] : []),
    ],
    { literal: !!paths },
  );
}

/** Files that differ between two commits (paths relative to `root`). */
export async function changedPaths(
  root: string,
  from: string,
  to: string,
  paths?: string[],
): Promise<string[]> {
  const out = await git(
    root,
    [
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      '--relative',
      from,
      to,
      ...(paths ? ['--', ...paths] : []),
    ],
    { literal: !!paths },
  );
  return out.split('\0').filter(Boolean);
}

/** True when `commit` exists in the repo. */
export async function hasCommit(root: string, commit: string): Promise<boolean> {
  try {
    await git(root, ['cat-file', '-e', `${commit}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** Refs under a prefix, e.g. `refs/specter/plan/t-a/`. */
export async function listRefs(root: string, prefix: string): Promise<string[]> {
  const out = await git(root, ['for-each-ref', '--format=%(refname)', prefix]);
  return out.split('\n').filter(Boolean);
}

export async function deleteRefs(root: string, refs: string[]): Promise<void> {
  for (const ref of refs) await git(root, ['update-ref', '-d', ref]);
}

/** Resolve a ref to its commit, or undefined when it doesn't exist. */
export async function resolveRef(root: string, ref: string): Promise<string | undefined> {
  try {
    return (
      (await git(root, ['rev-parse', '--verify', '-q', `${ref}^{commit}`])).trim() || undefined
    );
  } catch {
    return undefined;
  }
}

/**
 * Write `paths` in the working tree as they are in `source`, leaving the index alone
 * (`git restore --worktree`, git 2.23 or later).
 */
export async function restoreFiles(root: string, source: string, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 200) {
    await git(
      root,
      ['restore', `--source=${source}`, '--worktree', '--', ...paths.slice(i, i + 200)],
      {
        literal: true,
      },
    );
  }
}
