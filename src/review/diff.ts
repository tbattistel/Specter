/** One file in a unified diff, with the lines it added and removed. */
export interface FileChange {
  /** Path after the change (for a deleted file, the path it had). */
  path: string;
  /** Path before a rename. */
  oldPath?: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  /** Added lines, without the leading `+`. */
  added: string[];
  /** Removed lines, without the leading `-`. */
  removed: string[];
  binary?: boolean;
}

/** Undo git's C-style quoting of a path (`"a\tb"`), used for unusual characters. */
export function unquotePath(p: string): string {
  if (!p.startsWith('"') || !p.endsWith('"')) return p;
  const bytes: number[] = [];
  const body = p.slice(1, -1);
  const ESC: Record<string, number> = { n: 10, t: 9, r: 13, b: 8, f: 12, a: 7, v: 11 };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch !== '\\') {
      for (const b of Buffer.from(ch, 'utf8')) bytes.push(b);
      continue;
    }
    const next = body[++i] ?? '';
    if (/[0-7]/.test(next)) {
      const oct = body.slice(i, i + 3);
      bytes.push(parseInt(oct, 8));
      i += 2;
    } else if (next in ESC) bytes.push(ESC[next]!);
    else for (const b of Buffer.from(next, 'utf8')) bytes.push(b);
  }
  return Buffer.from(bytes).toString('utf8');
}

/** `a/src/x.ts` → `src/x.ts`; `/dev/null` → undefined. */
function stripPrefix(raw: string): string | undefined {
  const p = unquotePath(raw.replace(/\t.*$/, '').trim());
  if (p === '/dev/null') return undefined;
  return p.replace(/^[ab]\//, '');
}

/** Paths from a `diff --git a/X b/X` header, used when there are no ---/+++ lines. */
function headerPaths(rest: string): { a?: string; b?: string } {
  const quoted = rest.match(/^("(?:[^"\\]|\\.)*")\s+("(?:[^"\\]|\\.)*")$/);
  if (quoted) return { a: stripPrefix(quoted[1]!), b: stripPrefix(quoted[2]!) };
  // Unquoted: both halves are normally the same path, so split in the middle.
  if (rest.startsWith('a/') && (rest.length - 5) % 2 === 0) {
    const len = (rest.length - 5) / 2;
    const a = rest.slice(2, 2 + len);
    const b = rest.slice(2 + len + 3);
    if (rest.slice(2 + len, 2 + len + 3) === ' b/' && a === b) return { a, b };
  }
  const m = rest.match(/^a\/(.*) b\/(.*)$/);
  return m ? { a: m[1], b: m[2] } : {};
}

/**
 * Parse unified diff text, as `git diff` or `gh pr diff` print it, into one entry per
 * file. Mode-only changes are kept as `modified` with no lines.
 */
export function parseUnifiedDiff(text: string): FileChange[] {
  const out: FileChange[] = [];
  let cur: (FileChange & { a?: string; b?: string }) | undefined;
  let inHunk = false;
  const finish = () => {
    if (!cur) return;
    const { a, b, ...change } = cur;
    if (change.status === 'renamed' || (a && b && a !== b)) {
      change.status = 'renamed';
      change.oldPath = change.oldPath ?? a;
      change.path = b ?? change.path;
    } else if (change.status === 'deleted') change.path = a ?? change.path;
    else change.path = b ?? a ?? change.path;
    if (change.path) out.push(change);
    cur = undefined;
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      finish();
      const { a, b } = headerPaths(line.slice('diff --git '.length));
      cur = { path: b ?? a ?? '', status: 'modified', added: [], removed: [], a, b };
      inHunk = false;
      continue;
    }
    if (!cur) continue;
    if (inHunk) {
      if (line.startsWith('+')) cur.added.push(line.slice(1));
      else if (line.startsWith('-')) cur.removed.push(line.slice(1));
      else if (line.startsWith(' ') || line.startsWith('\\') || line === '') continue;
      else if (line.startsWith('@@')) continue;
      else inHunk = false;
      if (inHunk) continue;
    }
    if (line.startsWith('@@')) inHunk = true;
    else if (line.startsWith('new file mode')) cur.status = 'added';
    else if (line.startsWith('deleted file mode')) cur.status = 'deleted';
    else if (line.startsWith('rename from ')) {
      cur.status = 'renamed';
      cur.a = unquotePath(line.slice('rename from '.length));
      cur.oldPath = cur.a;
    } else if (line.startsWith('rename to ')) {
      cur.status = 'renamed';
      cur.b = unquotePath(line.slice('rename to '.length));
    } else if (line.startsWith('--- ')) cur.a = stripPrefix(line.slice(4));
    else if (line.startsWith('+++ ')) cur.b = stripPrefix(line.slice(4));
    else if (/^Binary files .* differ$/.test(line) || line.startsWith('GIT binary patch'))
      cur.binary = true;
  }
  finish();
  // `--- /dev/null` marks added files and `+++ /dev/null` deleted ones even without mode lines.
  for (const c of out) {
    if (c.status === 'renamed' && c.oldPath === c.path) {
      c.status = 'modified';
      delete c.oldPath;
    }
  }
  return out;
}
