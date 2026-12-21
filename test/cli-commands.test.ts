import { cp } from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { EXIT, main } from '../src/cli/main.js';
import { addComment, getQuestions, respondToQuestion, submitDraft } from '../src/store/index.js';
import { sleep, tempRepo } from './helpers/tmp.js';

const examples = path.resolve(import.meta.dirname, '../examples');
const root = await tempRepo();

async function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main([...args, '--root', root], {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

beforeAll(async () => {
  process.env.SPECTER_NO_SERVER = '1';
  for (const ex of ['feature-dark-mode', 'bug-login-crash']) {
    await cp(path.join(examples, ex), path.join(root, '.plans', ex), { recursive: true });
  }
});

describe('new + wait', () => {
  it('creates a draft, times out with exit 3, then returns the submitted answers', async () => {
    const created = await run('new', '--description', 'add dark mode', '--json');
    expect(created.code).toBe(EXIT.OK);
    const { draftId } = JSON.parse(created.out) as { draftId: string };

    const timedOut = await run('wait', draftId, '--timeout', '0.2');
    expect(timedOut.code).toBe(EXIT.TIMEOUT);
    expect(timedOut.out).toMatch(/Run "specter wait/);

    await submitDraft(root, draftId, {
      type: 'bugfix',
      title: 'Login crash',
      requirements: 'crash on login',
      involvement: 'all',
      maxQuestions: 3,
      bug: { current: 'blank page', reproduce: '1. log in' },
    });
    const got = await run('wait', draftId);
    expect(got.code).toBe(EXIT.OK);
    expect(got.out).toContain('Type: bugfix');
    expect(got.out).toContain('Title: Login crash');
    expect(got.out).toContain("What's happening:\nblank page");
  });
});

describe('ask', () => {
  it('returns the answer typed on the page', async () => {
    const asking = run(
      'ask',
      'feature-dark-mode',
      '-q',
      'Who is this for?',
      '-o',
      'Me',
      '-o',
      'Team',
      '--json',
    );
    let id: string | undefined;
    while (!id) {
      await sleep(50);
      id = (await getQuestions(root, 'feature-dark-mode')).current?.id;
    }
    await respondToQuestion(root, 'feature-dark-mode', id, { status: 'answered', answer: 'Team' });
    const r = await asking;
    expect(r.code).toBe(EXIT.OK);
    expect(JSON.parse(r.out)).toMatchObject({
      status: 'answered',
      answer: 'Team',
      reattached: false,
    });
  });

  it('exits 3 on timeout and re-attaches on the next call', async () => {
    const first = await run(
      'ask',
      '.plans/bug-login-crash',
      '-q',
      'Which browsers?',
      '--timeout',
      '0.1',
      '--json',
    );
    expect(first.code).toBe(EXIT.TIMEOUT);
    const again = await run(
      'ask',
      'bug-login-crash',
      '-q',
      'Which browsers?',
      '--timeout',
      '0.1',
      '--json',
    );
    expect(JSON.parse(again.out)).toMatchObject({ status: 'timeout', reattached: true });
  });

  it('reports usage errors and unknown plans', async () => {
    expect((await run('ask', 'feature-dark-mode')).code).toBe(EXIT.USAGE);
    const missing = await run('ask', 'nope', '-q', 'x');
    expect(missing.code).toBe(EXIT.FAILED);
    expect(missing.err).toMatch(/no plan found at "nope"/);
  });
});

describe('inbox, list, validate', () => {
  it('inbox prints unread comments once', async () => {
    await addComment(root, 'feature-dark-mode', {
      target: 'R1.2',
      text: 'Check contrast on charts too',
    });
    const r = await run('inbox', 'feature-dark-mode');
    expect(r.out).toBe('[feature-dark-mode › R1.2] Check contrast on charts too');
    expect((await run('inbox', '--all')).out).toBe('No unread comments.');
  });

  it('list shows every plan with type, status and task progress', async () => {
    const r = await run('list', '--json');
    const { plans } = JSON.parse(r.out) as {
      plans: { slug: string; valid: boolean; tasks: unknown }[];
    };
    expect(plans.map((p) => p.slug).sort()).toEqual(['bug-login-crash', 'feature-dark-mode']);
    expect(plans.every((p) => p.valid)).toBe(true);
    expect((await run('list')).out).toMatch(
      /feature-dark-mode {2}Feature {2}ready-for-review {2}0\/3 tasks/,
    );
  });

  it('validate accepts a slug', async () => {
    expect((await run('validate', 'bug-login-crash')).code).toBe(EXIT.OK);
  });
});

describe('rules', () => {
  it('says when the repo has no rule files', async () => {
    const r = await run('rules', '--home', path.join(root, 'home'));
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toMatch(/^No agent rule files found in /);
  });

  it('lists each rule file and when it applies, as text and JSON', async () => {
    const { mkdir, writeFile } = await import('node:fs/promises');
    await writeFile(path.join(root, 'AGENTS.md'), 'Run npm test.\n');
    await mkdir(path.join(root, '.cursor', 'rules'), { recursive: true });
    await writeFile(
      path.join(root, '.cursor', 'rules', 'tests.mdc'),
      '---\nglobs: test/**\n---\nUse vitest.\n',
    );
    const text = await run('rules', '--home', path.join(root, 'home'));
    expect(text.code).toBe(EXIT.OK);
    expect(text.out).toMatch(/AGENTS\.md\s+always/);
    expect(text.out).toMatch(/\.cursor\/rules\/tests\.mdc\s+files matching test\/\*\*/);
    expect(text.out).not.toContain('Use vitest');

    const json = await run('rules', '--json', '--home', path.join(root, 'home'));
    expect(JSON.parse(json.out)).toEqual({
      enabled: true,
      rules: [
        { path: 'AGENTS.md', source: 'agents', applies: 'always' },
        { path: '.cursor/rules/tests.mdc', source: 'cursor', applies: 'globs', globs: ['test/**'] },
      ],
    });
  });

  it('says rules are off when the config turns them off', async () => {
    const { writeFile } = await import('node:fs/promises');
    const config = path.join(root, '.plans', 'specter.config.json');
    await writeFile(config, JSON.stringify({ repoRules: false }));
    try {
      const r = await run('rules', '--json', '--home', path.join(root, 'home'));
      expect(JSON.parse(r.out)).toEqual({ enabled: false, rules: [] });
      const text = await run('rules', '--home', path.join(root, 'home'));
      expect(text.out).toMatch(/turned off/);
    } finally {
      const { rm } = await import('node:fs/promises');
      await rm(config);
    }
  });
});
