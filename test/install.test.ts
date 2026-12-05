import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/cli/main.js';
import { HOOK_COMMAND, installSkills } from '../src/install/index.js';
import { addComment } from '../src/store/index.js';
import { tempRepo } from './helpers/tmp.js';

let home: string;
beforeAll(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'specter-install-'));
  delete process.env.CODEX_HOME;
});
afterAll(() => rm(home, { recursive: true, force: true, maxRetries: 5 }));

describe('install-skills', () => {
  it('installs skills and hooks, keeps other settings, and is idempotent', async () => {
    await mkdir(path.join(home, '.claude'), { recursive: true });
    await writeFile(
      path.join(home, '.claude', 'settings.json'),
      JSON.stringify({
        model: 'x',
        hooks: { Stop: [{ hooks: [{ type: 'command', command: 'a' }] }] },
      }),
    );
    const first = await installSkills({ agents: ['claude', 'cursor', 'codex'], home });
    const statuses = first.agents.flatMap((a) => a.files.map((f) => f.status));
    expect(statuses).toEqual([
      'created',
      'created',
      'updated',
      'created',
      'created',
      'created',
      'created',
      'created',
    ]);

    const files = first.agents.flatMap((a) =>
      a.files.map((f) => path.relative(home, f.path).split(path.sep).join('/')),
    );
    expect(files).toEqual([
      '.claude/skills/make-plan/SKILL.md',
      '.claude/skills/open-plan/SKILL.md',
      '.claude/settings.json',
      '.cursor/skills/make-plan/SKILL.md',
      '.cursor/skills/open-plan/SKILL.md',
      '.agents/skills/make-plan/SKILL.md',
      '.agents/skills/open-plan/SKILL.md',
      '.codex/hooks.json',
    ]);

    const settings = JSON.parse(
      await readFile(path.join(home, '.claude', 'settings.json'), 'utf8'),
    ) as {
      model: string;
      hooks: Record<string, { hooks: { command: string }[] }[]>;
    };
    expect(settings.model).toBe('x');
    expect(settings.hooks.Stop).toHaveLength(1);
    expect(settings.hooks.UserPromptSubmit).toEqual([
      { hooks: [{ type: 'command', command: HOOK_COMMAND }] },
    ]);

    const second = await installSkills({ agents: ['claude', 'cursor', 'codex'], home });
    expect(
      second.agents.flatMap((a) => a.files.map((f) => f.status)).every((s) => s === 'unchanged'),
    ).toBe(true);
  });

  it('refuses to overwrite a settings file that is not valid JSON', async () => {
    const other = await mkdtemp(path.join(tmpdir(), 'specter-install-'));
    await mkdir(path.join(other, '.claude'));
    await writeFile(path.join(other, '.claude', 'settings.json'), '{ nope');
    await expect(installSkills({ agents: ['claude'], home: other })).rejects.toThrow(
      /not valid JSON/,
    );
    expect(await readFile(path.join(other, '.claude', 'settings.json'), 'utf8')).toBe('{ nope');
    await rm(other, { recursive: true, force: true });
  });

  it('the CLI prints where it wrote files', async () => {
    const out: string[] = [];
    const code = await main(['install-skills', '--claude', '--home', home], {
      out: (l) => out.push(l),
      err: () => {},
    });
    expect(code).toBe(0);
    expect(out.join('\n')).toMatch(/Claude Code:\n\s+unchanged .*SKILL\.md/);
  });
});

describe('inbox --hook', () => {
  it('prints unread comments once, and nothing when there are none', async () => {
    const root = await tempRepo();
    await mkdir(path.join(root, '.plans', 'p'));
    await writeFile(path.join(root, '.plans', 'p', 'plan.json'), '{}');
    await addComment(root, 'p', { target: 'R1', text: 'Make it blue' });
    const run = async () => {
      const out: string[] = [];
      const code = await main(['inbox', '--all', '--hook', '--root', root], {
        out: (l) => out.push(l),
        err: () => {},
      });
      return { code, out: out.join('\n') };
    };
    const first = await run();
    expect(first.code).toBe(0);
    expect(first.out).toMatch(/plan page/);
    expect(first.out).toContain('- [p › R1] Make it blue');
    expect(await run()).toEqual({ code: 0, out: '' });
  });

  it('stays silent outside a repo with plans', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'specter-empty-'));
    const out: string[] = [];
    const code = await main(['inbox', '--all', '--hook', '--root', dir], {
      out: (l) => out.push(l),
      err: () => {},
    });
    expect({ code, out }).toEqual({ code: 0, out: [] });
    await rm(dir, { recursive: true, force: true });
  });
});
