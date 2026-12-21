import { describe, expect, it } from 'vitest';
import { mergeConfigs } from '../../src/acp/config.js';
import { parseUnifiedDiff, unquotePath } from '../../src/review/diff.js';
import { flagRisk, isTestFile, weakenedTests } from '../../src/review/risk.js';

const DIFF = `diff --git a/db/migrations/002_users.sql b/db/migrations/002_users.sql
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/db/migrations/002_users.sql
@@ -0,0 +1,2 @@
+ALTER TABLE users ADD COLUMN plan text;
+UPDATE users SET plan = 'free';
diff --git a/package.json b/package.json
index 2222222..3333333 100644
--- a/package.json
+++ b/package.json
@@ -10,3 +10,4 @@
   "dependencies": {
+    "left-pad": "^1.3.0",
     "hono": "^4.13.23"
diff --git a/test/theme.test.ts b/test/theme.test.ts
index 4444444..5555555 100644
--- a/test/theme.test.ts
+++ b/test/theme.test.ts
@@ -1,9 +1,7 @@
-it('stores the theme', () => {
+it.skip('stores the theme', () => {
   const t = load();
-  expect(t.mode).toBe('dark');
-  expect(t.saved).toBe(true);
-  expect(t.source).toBe('storage');
+  expect(t.mode).toBe('dark');
 });
diff --git a/src/old name.ts b/src/new name.ts
similarity index 90%
rename from src/old name.ts
rename to src/new name.ts
index 6666666..7777777 100644
--- a/src/old name.ts
+++ b/src/new name.ts
@@ -1 +1 @@
-export const a = 1;
+export const a = 2;
diff --git a/assets/logo.png b/assets/logo.png
index 8888888..9999999 100644
Binary files a/assets/logo.png and b/assets/logo.png differ
diff --git a/test/old.test.ts b/test/old.test.ts
deleted file mode 100644
index aaaaaaa..0000000
--- a/test/old.test.ts
+++ /dev/null
@@ -1,2 +0,0 @@
-it('works', () => {
-  expect(1).toBe(1);
`;

describe('parseUnifiedDiff', () => {
  const files = parseUnifiedDiff(DIFF);

  it('reads every file with its status', () => {
    expect(files.map((f) => [f.path, f.status])).toEqual([
      ['db/migrations/002_users.sql', 'added'],
      ['package.json', 'modified'],
      ['test/theme.test.ts', 'modified'],
      ['src/new name.ts', 'renamed'],
      ['assets/logo.png', 'modified'],
      ['test/old.test.ts', 'deleted'],
    ]);
  });

  it('keeps added and removed lines, old paths and binary files', () => {
    expect(files[0]!.added).toHaveLength(2);
    expect(files[1]!.added).toEqual(['    "left-pad": "^1.3.0",']);
    expect(files[3]!.oldPath).toBe('src/old name.ts');
    expect(files[4]!.binary).toBe(true);
    expect(files[5]!.removed).toHaveLength(2);
  });

  it('unquotes paths git quoted', () => {
    expect(unquotePath('"caf\\303\\251 \\"x\\".md"')).toBe('café "x".md');
    const quoted = parseUnifiedDiff(
      'diff --git "a/caf\\303\\251.md" "b/caf\\303\\251.md"\nnew file mode 100644\n--- /dev/null\n+++ "b/caf\\303\\251.md"\n@@ -0,0 +1 @@\n+hi\n',
    );
    expect(quoted[0]).toMatchObject({ path: 'café.md', status: 'added', added: ['hi'] });
  });

  it('handles a mode-only change with no hunks', () => {
    const f = parseUnifiedDiff('diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n');
    expect(f).toEqual([{ path: 'run.sh', status: 'modified', added: [], removed: [] }]);
  });
});

describe('flagRisk', () => {
  const files = parseUnifiedDiff(DIFF);

  it('flags the migration, the dependency and nothing in plain files', () => {
    const flags = flagRisk(files);
    const by = (f: string) => flags.filter((x) => x.file === f).map((x) => x.category);
    expect(by('db/migrations/002_users.sql')).toEqual(['schema']);
    expect(by('package.json')).toEqual(['dependencies']);
    expect(by('assets/logo.png')).toEqual([]);
    expect(flags.find((x) => x.category === 'schema')!.reason).toMatch(/migration/);
  });

  it('flags line matches with the text that matched', () => {
    const flags = flagRisk(
      parseUnifiedDiff(
        'diff --git a/src/api.ts b/src/api.ts\n--- a/src/api.ts\n+++ b/src/api.ts\n@@ -1 +1,2 @@\n+app.post("/users", h);\n+await db.users.deleteMany({});\n',
      ),
    );
    expect(flags.map((f) => f.category)).toEqual(['data-deletion', 'public-api']);
    expect(flags[1]!.reason).toContain('app.post(');
  });

  it('does not apply line rules to test files', () => {
    const flags = flagRisk(
      parseUnifiedDiff(
        'diff --git a/test/a.test.ts b/test/a.test.ts\n--- a/test/a.test.ts\n+++ b/test/a.test.ts\n@@ -1 +1 @@\n+const password = "x";\n',
      ),
    );
    expect(flags).toEqual([]);
  });

  it('honours reviewRisk: categories off and extra rules', () => {
    const off = flagRisk(files, { off: ['dependencies'] });
    expect(off.some((f) => f.category === 'dependencies')).toBe(false);
    const extra = flagRisk(files, {
      rules: [{ category: 'assets', label: 'Brand assets', paths: ['^assets/'], reason: 'logo' }],
    });
    expect(extra.find((f) => f.file === 'assets/logo.png')).toMatchObject({
      category: 'assets',
      label: 'Brand assets',
      reason: 'logo',
    });
  });

  it('reports a bad pattern clearly', () => {
    expect(() => flagRisk(files, { rules: [{ category: 'x', paths: ['('] }] })).toThrow(
      /reviewRisk: rule "x" has an invalid pattern/,
    );
  });

  it('merges reviewRisk from user and repo config', () => {
    const cfg = mergeConfigs(
      { reviewRisk: { off: ['money'] } },
      { reviewRisk: { off: ['auth'], rules: [{ category: 'x', paths: ['x'] }] } },
    );
    expect(cfg.reviewRisk).toEqual({
      off: ['money', 'auth'],
      rules: [{ category: 'x', paths: ['x'] }],
    });
  });
});

describe('weakenedTests', () => {
  it('flags deleted, newly skipped and weaker test files', () => {
    expect(weakenedTests(parseUnifiedDiff(DIFF))).toEqual([
      { file: 'test/theme.test.ts', reason: '1 test newly skipped' },
      { file: 'test/theme.test.ts', reason: '2 fewer assertions' },
      { file: 'test/old.test.ts', reason: 'test file deleted' },
    ]);
  });

  it('knows common test file names', () => {
    for (const f of [
      'src/a.test.ts',
      'test/x.ts',
      'pkg/a_test.go',
      'tests/test_a.py',
      'e2e/run.spec.js',
    ])
      expect(isTestFile(f), f).toBe(true);
    for (const f of ['src/testing.ts', 'src/contest.ts', 'latest/a.ts'])
      expect(isTestFile(f), f).toBe(false);
  });
});
