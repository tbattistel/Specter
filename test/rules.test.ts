import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  describeApplies,
  findRepoRules,
  parseFrontMatter,
  type RuleFile,
} from '../src/rules/index.js';
import { tempRepo } from './helpers/tmp.js';

// Keep git from finding a repo above the temp folders.
process.env.GIT_CEILING_DIRECTORIES = path.resolve(tmpdir());

async function put(root: string, rel: string, text = 'rule text\n') {
  await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await writeFile(path.join(root, rel), text);
}

const fm = (lines: string[], body = 'Use tabs.\n') => `---\n${lines.join('\n')}\n---\n${body}`;

async function writeRules(root: string) {
  await put(root, 'AGENTS.md');
  await put(root, 'CLAUDE.md');
  await put(root, 'CLAUDE.local.md');
  await put(root, '.claude/CLAUDE.md');
  await put(root, '.cursorrules');
  await put(root, '.cursor/rules/always.mdc', fm(['alwaysApply: true', 'globs: src/**']));
  await put(root, '.cursor/rules/tests.mdc', fm(['globs: "**/*.test.ts, test/**"']));
  await put(root, '.cursor/rules/style.mdc', fm(['description: Naming and file layout']));
  await put(root, '.cursor/rules/plain.md');
  await put(root, '.cursor/rules/broken.mdc', '---\nglobs: x\nno closing fence\n');
  await put(
    root,
    '.kiro/steering/api.md',
    fm(['inclusion: fileMatch', 'fileMatchPattern: "api/**"']),
  );
  await put(
    root,
    '.kiro/steering/manual.md',
    fm(['inclusion: manual', 'description: Release steps']),
  );
  await put(root, '.kiro/steering/tech.md', fm(['inclusion: always']));
  await put(root, 'packages/web/AGENTS.md');
  await put(root, 'packages/web/CLAUDE.md');
  await put(root, 'node_modules/dep/AGENTS.md');
  await put(root, 'dist/AGENTS.md');
  await put(root, '.plans/.specter/AGENTS.md');
  await put(root, 'docs/notes.md');
}

const EXPECTED: RuleFile[] = [
  { path: 'AGENTS.md', source: 'agents', applies: 'always' },
  { path: 'CLAUDE.md', source: 'claude', applies: 'always' },
  { path: 'CLAUDE.local.md', source: 'claude', applies: 'always' },
  { path: '.claude/CLAUDE.md', source: 'claude', applies: 'always' },
  { path: '.cursorrules', source: 'cursor', applies: 'always' },
  { path: '.cursor/rules/always.mdc', source: 'cursor', applies: 'always' },
  { path: '.cursor/rules/broken.mdc', source: 'cursor', applies: 'always' },
  { path: '.cursor/rules/plain.md', source: 'cursor', applies: 'always' },
  {
    path: '.cursor/rules/style.mdc',
    source: 'cursor',
    applies: 'on-request',
    description: 'Naming and file layout',
  },
  {
    path: '.cursor/rules/tests.mdc',
    source: 'cursor',
    applies: 'globs',
    globs: ['**/*.test.ts', 'test/**'],
  },
  { path: '.kiro/steering/api.md', source: 'kiro', applies: 'globs', globs: ['api/**'] },
  {
    path: '.kiro/steering/manual.md',
    source: 'kiro',
    applies: 'on-request',
    description: 'Release steps',
  },
  { path: '.kiro/steering/tech.md', source: 'kiro', applies: 'always' },
  { path: 'packages/web/AGENTS.md', source: 'agents', applies: 'folder', folder: 'packages/web' },
  { path: 'packages/web/CLAUDE.md', source: 'claude', applies: 'folder', folder: 'packages/web' },
];

describe('findRepoRules outside git', () => {
  let root: string;
  beforeAll(async () => {
    root = await tempRepo();
    await writeRules(root);
  });

  it('finds every source, nested files by folder, and skips build and state folders', async () => {
    expect(await findRepoRules(root)).toEqual(EXPECTED);
  });

  it('returns nothing for a repo without rules', async () => {
    expect(await findRepoRules(await tempRepo())).toEqual([]);
  });
});

describe('findRepoRules in a git repo', () => {
  let root: string;
  beforeAll(async () => {
    root = await tempRepo();
    execFileSync('git', ['init', '-q'], { cwd: root });
    await writeRules(root);
    await put(root, '.gitignore', 'CLAUDE.local.md\nignored/\n');
    await put(root, 'ignored/AGENTS.md');
  });

  it('skips files git ignores but keeps a root CLAUDE.local.md', async () => {
    const rules = await findRepoRules(root);
    expect(rules).toEqual(EXPECTED);
    expect(rules.map((r) => r.path)).not.toContain('ignored/AGENTS.md');
  });

  it('gives the same order every time', async () => {
    expect(await findRepoRules(root)).toEqual(await findRepoRules(root));
  });
});

describe('front matter', () => {
  it('reads flat keys, lists and inline arrays', () => {
    expect(
      parseFrontMatter(
        '---\nalwaysApply: false\nglobs:\n  - "src/**"\n  - test/**\ntags: [a, "b"]\n---\nbody',
      ),
    ).toEqual({ alwaysApply: 'false', globs: ['src/**', 'test/**'], tags: ['a', 'b'] });
  });

  it('returns undefined without a closed block', () => {
    expect(parseFrontMatter('no front matter')).toBeUndefined();
    expect(parseFrontMatter('---\nkey: value\n')).toBeUndefined();
  });

  it('cuts a long description', async () => {
    const root = await tempRepo();
    await put(root, '.cursor/rules/long.mdc', fm([`description: ${'x'.repeat(200)}`]));
    const [rule] = await findRepoRules(root);
    expect(rule!.description).toHaveLength(120);
  });
});

describe('describeApplies', () => {
  it('says when each kind applies', () => {
    expect(describeApplies(EXPECTED[0]!)).toBe('always');
    expect(describeApplies(EXPECTED[9]!)).toBe('files matching **/*.test.ts, test/**');
    expect(describeApplies(EXPECTED[8]!)).toBe('when relevant: Naming and file layout');
    expect(describeApplies(EXPECTED[13]!)).toBe('files under packages/web/');
    expect(describeApplies({ path: 'x', source: 'cursor', applies: 'on-request' })).toBe(
      'when relevant',
    );
  });
});
