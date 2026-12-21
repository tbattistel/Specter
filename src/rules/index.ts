import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The agent rule files already in a repo (AGENTS.md, CLAUDE.md, Cursor rules, Kiro
 * steering). Specter lists them in task prompts and for the plan skill, so every agent
 * follows the same rules. It never copies their text: it reads only front matter, to
 * say when a file applies.
 */
export interface RuleFile {
  /** Repo-relative path with forward slashes. */
  path: string;
  source: 'agents' | 'claude' | 'cursor' | 'kiro';
  /** `folder`: files under `folder`; `globs`: files matching `globs`; `on-request`: when relevant. */
  applies: 'always' | 'folder' | 'globs' | 'on-request';
  folder?: string;
  globs?: string[];
  description?: string;
}

/** Root rule files, in the order they are listed. */
const ROOT_FILES: ReadonlyArray<[string, RuleFile['source']]> = [
  ['AGENTS.md', 'agents'],
  ['CLAUDE.md', 'claude'],
  ['CLAUDE.local.md', 'claude'],
  ['.claude/CLAUDE.md', 'claude'],
  ['.cursorrules', 'cursor'],
];
const NESTED_NAMES: Readonly<Record<string, RuleFile['source']>> = {
  'AGENTS.md': 'agents',
  'CLAUDE.md': 'claude',
};
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.specter']);
/** Depth limit for the walk used outside a git repo. */
const WALK_DEPTH = 6;
const DESCRIPTION_MAX = 120;

const isCursorRule = (p: string) => /^\.cursor\/rules\/.+\.mdc?$/.test(p);
const isKiroSteering = (p: string) => /^\.kiro\/steering\/.+\.md$/.test(p);

function skipped(p: string): boolean {
  return p.split('/').some((seg) => SKIP_DIRS.has(seg));
}

/** Files in the repo that git doesn't ignore, or undefined outside a git repo. */
function gitFiles(root: string): Promise<string[] | undefined> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { cwd: root, maxBuffer: 256 * 1024 * 1024, timeout: 15_000, windowsHide: true },
      (err, stdout) => resolve(err ? undefined : stdout.split('\0').filter(Boolean)),
    );
  });
}

async function walkFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  const visit = async (rel: string, depth: number) => {
    let entries;
    try {
      entries = await readdir(path.join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && depth < WALK_DEPTH) await visit(p, depth + 1);
      } else if (e.isFile()) {
        out.push(p);
      }
    }
  };
  await visit('', 0);
  return out;
}

/** The leading `---` block as flat keys; lists as arrays. Undefined when there is none. */
export function parseFrontMatter(text: string): Record<string, string | string[]> | undefined {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return undefined;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end < 0) return undefined;
  const out: Record<string, string | string[]> = {};
  let listKey: string | undefined;
  for (const line of lines.slice(1, end)) {
    const item = /^\s+-\s*(.*)$/.exec(line) ?? (listKey ? /^-\s*(.*)$/.exec(line) : null);
    if (item && listKey) {
      const list = out[listKey];
      (Array.isArray(list) ? list : (out[listKey] = [])).push(unquote(item[1]!));
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, key, raw] = kv as unknown as [string, string, string];
    const value = raw.trim();
    listKey = value === '' ? key : undefined;
    if (value === '') out[key] = [];
    else if (value.startsWith('[') && value.endsWith(']'))
      out[key] = value.slice(1, -1).split(',').map(unquote).filter(Boolean);
    else out[key] = unquote(value);
  }
  return out;
}

function unquote(s: string): string {
  const t = s.trim();
  return /^(["']).*\1$/.test(t) ? t.slice(1, -1) : t;
}

const asString = (v: string | string[] | undefined) =>
  Array.isArray(v) ? v.join(', ') : (v ?? '');

function asGlobs(v: string | string[] | undefined): string[] {
  const list = Array.isArray(v) ? v : (v ?? '').split(',');
  return list.map((g) => g.trim()).filter(Boolean);
}

function shortDescription(v: string | string[] | undefined): string | undefined {
  const d = asString(v).replace(/\s+/g, ' ').trim();
  if (!d) return undefined;
  return d.length > DESCRIPTION_MAX ? `${d.slice(0, DESCRIPTION_MAX - 1)}…` : d;
}

/** When a Cursor rule or Kiro steering file applies, from its front matter only. */
async function classify(root: string, rule: RuleFile): Promise<RuleFile> {
  if (rule.path === '.cursorrules') return rule;
  let fm: Record<string, string | string[]> | undefined;
  try {
    fm = parseFrontMatter(await readFile(path.join(root, rule.path), 'utf8'));
  } catch {
    return rule;
  }
  if (!fm) return rule;
  if (rule.source === 'cursor') {
    if (asString(fm.alwaysApply).toLowerCase() === 'true') return rule;
    const globs = asGlobs(fm.globs);
    if (globs.length) return { ...rule, applies: 'globs', globs };
    return { ...rule, applies: 'on-request', description: shortDescription(fm.description) };
  }
  const inclusion = asString(fm.inclusion).toLowerCase();
  if (inclusion === 'filematch') {
    const globs = asGlobs(fm.fileMatchPattern);
    return globs.length ? { ...rule, applies: 'globs', globs } : rule;
  }
  if (inclusion === 'manual') {
    return { ...rule, applies: 'on-request', description: shortDescription(fm.description) };
  }
  return rule;
}

/**
 * Find the repo's agent rule files: root AGENTS.md, CLAUDE.md, CLAUDE.local.md,
 * .claude/CLAUDE.md and .cursorrules, then .cursor/rules and .kiro/steering, then
 * AGENTS.md and CLAUDE.md in subfolders. Files git ignores are skipped, except a root
 * CLAUDE.local.md. Outside a git repo the tree is walked to depth 6.
 */
export async function findRepoRules(root: string): Promise<RuleFile[]> {
  const files = (await gitFiles(root)) ?? (await walkFiles(root));
  const present = new Set(files.map((f) => f.split(path.sep).join('/')).filter((f) => !skipped(f)));
  if (existsSync(path.join(root, 'CLAUDE.local.md'))) present.add('CLAUDE.local.md');

  const rules: RuleFile[] = [];
  for (const [p, source] of ROOT_FILES) {
    if (present.has(p)) rules.push({ path: p, source, applies: 'always' });
  }
  const sorted = [...present].sort();
  for (const p of sorted)
    if (isCursorRule(p)) rules.push({ path: p, source: 'cursor', applies: 'always' });
  for (const p of sorted)
    if (isKiroSteering(p)) rules.push({ path: p, source: 'kiro', applies: 'always' });
  for (const p of sorted) {
    const name = p.slice(p.lastIndexOf('/') + 1);
    const folder = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
    const source = NESTED_NAMES[name];
    if (source && folder && folder !== '.claude') {
      rules.push({ path: p, source, applies: 'folder', folder });
    }
  }
  return Promise.all(rules.map((r) => classify(root, r)));
}

/** When a rule applies, in a few words: "always", "files under web/", … */
export function describeApplies(rule: RuleFile): string {
  switch (rule.applies) {
    case 'folder':
      return `files under ${rule.folder}/`;
    case 'globs':
      return `files matching ${rule.globs!.join(', ')}`;
    case 'on-request':
      return rule.description ? `when relevant: ${rule.description}` : 'when relevant';
    default:
      return 'always';
  }
}
