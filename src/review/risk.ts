import type { FileChange } from './diff.js';

/**
 * Risk rules that say which changed files need a human's eyes. They are computed from
 * the diff alone, never from what an agent says. Shared by the per-task review card and
 * the Review tab.
 */

export const BUILT_IN_CATEGORIES = {
  auth: 'Auth and permissions',
  money: 'Money',
  'data-deletion': 'Data deletion',
  schema: 'Schema and migrations',
  'public-api': 'Public APIs',
  dependencies: 'New dependencies',
  'ci-secrets': 'CI and secrets',
} as const;

export type BuiltInCategory = keyof typeof BUILT_IN_CATEGORIES;

/**
 * One rule. `paths` and `lines` are regular expressions (case-insensitive). With only
 * `paths`, a changed file whose path matches is flagged. With only `lines`, a file with
 * an added or removed line that matches is flagged. With both, the line must be in a
 * file whose path matches.
 */
export interface RiskRule {
  category: string;
  /** Shown instead of the category name; defaults to the built-in label or the category. */
  label?: string;
  paths?: string[];
  lines?: string[];
  /** Why the rule exists, shown with each flag. */
  reason?: string;
}

/** `reviewRisk` in `~/.specter/config.json` or `.plans/specter.config.json`. */
export interface ReviewRiskConfig {
  /** Built-in (or custom) categories to turn off. */
  off?: string[];
  /** Extra rules, added to the built-in ones. */
  rules?: RiskRule[];
}

export interface RiskFlag {
  file: string;
  category: string;
  label: string;
  reason: string;
}

export interface WeakenedTest {
  file: string;
  reason: string;
}

/** What needs a human, shared by the task review card and the Review tab. */
export interface HumanReview {
  level: 'needs-human' | 'low-risk';
  flags: RiskFlag[];
  weakenedTests: WeakenedTest[];
  /** The agent's own pointers: where to look and why. */
  focus: { file: string; line?: number; why: string }[];
  /** Where the agent says it departed from the design. */
  deviations: string[];
  /** Tests the agent says it added or changed. */
  testsAdded: string[];
  /** The agent's claims don't match the diff (e.g. tests claimed, none changed). */
  mismatch?: string;
}

const DEPENDENCY_FILES =
  '(^|/)(package\\.json|package-lock\\.json|npm-shrinkwrap\\.json|pnpm-lock\\.yaml|yarn\\.lock|bun\\.lockb?|requirements[^/]*\\.txt|Pipfile(\\.lock)?|poetry\\.lock|uv\\.lock|pyproject\\.toml|go\\.(mod|sum)|Cargo\\.(toml|lock)|Gemfile(\\.lock)?|composer\\.(json|lock)|pom\\.xml|build\\.gradle(\\.kts)?)$';

export const BUILT_IN_RULES: RiskRule[] = [
  {
    category: 'auth',
    paths: ['(^|[/._-])(auth|session|permission|middleware)'],
    reason: 'auth, session or permission code',
  },
  {
    category: 'auth',
    lines: [
      '\\b(password|passwd|jwt|authori[sz]e|role)s?\\b',
      '\\b(access|refresh|auth)[_-]?token',
    ],
    reason: 'changes a line about credentials or access',
  },
  {
    category: 'money',
    paths: ['(billing|payment|invoice|checkout)'],
    reason: 'billing or payment code',
  },
  {
    category: 'money',
    lines: ['\\b(price|amount|currency|refund)s?\\b'],
    reason: 'changes a line about prices or amounts',
  },
  {
    category: 'data-deletion',
    lines: [
      '\\bdelete\\s+from\\b',
      '\\bdrop\\s+(table|database|schema|index|column)\\b',
      '\\btruncate\\s+(table\\s+)?\\w',
      '\\brm\\s+-[a-z]*r[a-z]*f?\\b',
      '\\.delete(many|all)?\\(',
      '\\b(unlink|rmdir)(sync)?\\(',
      '\\brm(sync)?\\(',
    ],
    reason: 'deletes data or files',
  },
  {
    category: 'schema',
    paths: ['(^|/)migrations?/', '\\.sql$', '\\.prisma$', '(^|/)schema/'],
    reason: 'schema or migration file',
  },
  {
    category: 'schema',
    lines: ['\\b(alter|create)\\s+table\\b'],
    reason: 'changes a table definition',
  },
  {
    category: 'public-api',
    paths: ['(^|/)(openapi|swagger)[^/]*\\.(ya?ml|json)$', '(^|/)routes?/'],
    reason: 'API definition or route file',
  },
  {
    category: 'public-api',
    lines: ['\\b(app|router)\\.(get|post|put|patch|delete|use|route)\\('],
    reason: 'changes an HTTP route',
  },
  {
    category: 'public-api',
    paths: ['(^|/)(src/)?index\\.[cm]?[jt]sx?$'],
    lines: ['^\\s*export\\b'],
    reason: "changes an export of the package's entry point",
  },
  {
    category: 'dependencies',
    paths: [DEPENDENCY_FILES],
    reason: 'dependency manifest or lock file',
  },
  {
    category: 'ci-secrets',
    paths: [
      '(^|/)\\.github/workflows/',
      '(^|/)\\.gitlab-ci\\.yml$',
      '(^|/)\\.circleci/',
      '(^|/)\\.env($|\\.)',
      '\\.(pem|key|p12|pfx)$',
      '(^|/)Dockerfile[^/]*$',
    ],
    reason: 'CI, deployment or secrets file',
  },
  {
    category: 'ci-secrets',
    lines: ['\\b(secret|api[_-]?key|private[ _-]key|client[_-]secret)\\b'],
    reason: 'changes a line that mentions a secret',
  },
];

/** Test files by common naming conventions. */
export function isTestFile(file: string): boolean {
  return (
    /(^|\/)(tests?|__tests__|specs?|e2e)\//i.test(file) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/i.test(file) ||
    /_test\.(go|py|rb|exs?)$/i.test(file) ||
    /(^|\/)test_[^/]*\.py$/i.test(file) ||
    /_spec\.rb$/i.test(file) ||
    /Tests?\.(java|kt|cs|swift)$/.test(file)
  );
}

const SKIP =
  /\b(it|test|describe|context)\.(skip|todo)\s*\(|\bx(it|test|describe|context)\s*\(|@pytest\.mark\.(skip|xfail)|\bt\.Skip(Now|f)?\(|@(Disabled|Ignore)\b|\bpending\s*\(/;
const ASSERTION =
  /\bexpect\s*\(|\bassert\w*\s*[(.!]|\bassert\s|\.should\b|\bt\.(Error|Fatal|Fail)\w*\(/g;

const countAssertions = (lines: string[]) =>
  lines.reduce((n, l) => n + (l.match(ASSERTION)?.length ?? 0), 0);

/** Deleted test files, newly skipped tests and test files with fewer assertions. */
export function weakenedTests(changes: FileChange[]): WeakenedTest[] {
  const out: WeakenedTest[] = [];
  for (const c of changes) {
    if (!isTestFile(c.path) && !(c.oldPath && isTestFile(c.oldPath))) continue;
    if (c.status === 'deleted') {
      out.push({ file: c.path, reason: 'test file deleted' });
      continue;
    }
    const skipped =
      c.added.filter((l) => SKIP.test(l)).length - c.removed.filter((l) => SKIP.test(l)).length;
    if (skipped > 0)
      out.push({
        file: c.path,
        reason: `${skipped} test${skipped > 1 ? 's' : ''} newly skipped`,
      });
    const lost = countAssertions(c.removed) - countAssertions(c.added);
    if (lost > 0)
      out.push({
        file: c.path,
        reason: `${lost} fewer assertion${lost > 1 ? 's' : ''}`,
      });
  }
  return out;
}

interface Compiled {
  category: string;
  label: string;
  reason: string;
  paths?: RegExp[];
  lines?: RegExp[];
}

function compile(pattern: string, where: string): RegExp {
  try {
    return new RegExp(pattern, 'i');
  } catch (e) {
    throw new Error(
      `reviewRisk: ${where} has an invalid pattern "${pattern}": ${(e as Error).message}`,
      { cause: e },
    );
  }
}

/** The rules in effect: built-ins minus `off`, plus the configured rules. */
export function compileRules(config: ReviewRiskConfig = {}): Compiled[] {
  const off = new Set(config.off ?? []);
  const rules = [...BUILT_IN_RULES, ...(config.rules ?? [])];
  return rules
    .filter((r) => !off.has(r.category))
    .map((r, i) => {
      if (!r || typeof r.category !== 'string' || !r.category)
        throw new Error(`reviewRisk: rule ${i + 1} needs a "category"`);
      if (!r.paths?.length && !r.lines?.length)
        throw new Error(`reviewRisk: rule "${r.category}" needs "paths" or "lines"`);
      return {
        category: r.category,
        label: r.label ?? BUILT_IN_CATEGORIES[r.category as BuiltInCategory] ?? r.category,
        reason: r.reason ?? 'matches a review rule',
        paths: r.paths?.map((p) => compile(p, `rule "${r.category}"`)),
        lines: r.lines?.map((p) => compile(p, `rule "${r.category}"`)),
      };
    });
}

const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Flag changed files by path and by added or removed lines. One flag per file and
 * category: the first rule that matches gives the reason. Line rules skip test files,
 * whose fixtures mention passwords and prices all the time.
 */
export function flagRisk(changes: FileChange[], config: ReviewRiskConfig = {}): RiskFlag[] {
  const rules = compileRules(config);
  const flags: RiskFlag[] = [];
  for (const c of changes) {
    const seen = new Set<string>();
    const paths = [c.path, c.oldPath].filter((p): p is string => !!p);
    const test = paths.some(isTestFile);
    for (const r of rules) {
      if (seen.has(r.category)) continue;
      const pathOk = r.paths ? paths.some((p) => r.paths!.some((re) => re.test(p))) : true;
      if (!pathOk) continue;
      let hit: string | undefined;
      if (r.lines) {
        if (test && !r.paths) continue;
        for (const l of [...c.added, ...c.removed]) {
          const m = r.lines.map((re) => l.match(re)).find(Boolean);
          if (m) {
            hit = m[0];
            break;
          }
        }
        if (hit === undefined) continue;
      }
      seen.add(r.category);
      flags.push({
        file: c.path,
        category: r.category,
        label: r.label,
        reason: hit ? `${r.reason}: “${clip(hit.trim())}”` : r.reason,
      });
    }
  }
  return flags;
}

/** Merge `reviewRisk` from several configs, later ones adding to earlier ones. */
export function mergeReviewRisk(
  ...configs: (ReviewRiskConfig | undefined)[]
): ReviewRiskConfig | undefined {
  const present = configs.filter((c): c is ReviewRiskConfig => !!c);
  if (!present.length) return undefined;
  return {
    off: [...new Set(present.flatMap((c) => c.off ?? []))],
    rules: present.flatMap((c) => c.rules ?? []),
  };
}
