import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  answerPermission,
  BUILT_IN_AGENTS,
  buildTaskPrompt,
  classifyTurn,
  decide,
  listAgents,
  loadConfig,
  parseResultLine,
  resolveAgent,
  RULES_PROMPT_LIMIT,
  rulesSection,
  signedOutMessage,
} from '../../src/acp/index.js';
import type { RuleFile } from '../../src/rules/index.js';
import { loadPlan } from '../../src/plan/load.js';
import { tempRepo } from '../helpers/tmp.js';

const examples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'examples');

describe('result line', () => {
  it('parses the last line', () => {
    expect(parseResultLine('done\nSPECTER_RESULT {"status":"success","summary":"ok"}\n')).toEqual({
      status: 'success',
      summary: 'ok',
    });
    expect(parseResultLine('`SPECTER_RESULT {"status":"failure"}`')).toEqual({
      status: 'failure',
      summary: undefined,
    });
    expect(parseResultLine('```\nSPECTER_RESULT {"status":"success"}\n```')).toMatchObject({
      status: 'success',
    });
  });

  it('rejects a result that is not on the last line, or is malformed', () => {
    expect(parseResultLine('SPECTER_RESULT {"status":"success"}\nmore text')).toBeUndefined();
    expect(parseResultLine('SPECTER_RESULT {status:success}')).toBeUndefined();
    expect(parseResultLine('SPECTER_RESULT {"status":"maybe"}')).toBeUndefined();
    expect(parseResultLine('')).toBeUndefined();
  });

  it('needs end_turn to succeed', () => {
    const ok = 'SPECTER_RESULT {"status":"success"}';
    expect(classifyTurn('end_turn', ok).outcome).toBe('succeeded');
    expect(classifyTurn('max_tokens', ok).outcome).toBe('failed');
    expect(classifyTurn('refusal', ok).outcome).toBe('failed');
    expect(classifyTurn('cancelled', ok).outcome).toBe('cancelled');
    expect(classifyTurn('end_turn', 'no line').outcome).toBe('no-result');
  });
});

describe('permission policy', () => {
  const req = (kind: 'edit' | 'execute', kinds: string[]) => ({
    sessionId: 's',
    toolCall: { toolCallId: 't', kind },
    options: kinds.map((k) => ({ optionId: k, name: k, kind: k as 'allow_once' })),
  });

  it('decides by kind', () => {
    const policy = { allow: ['read', 'edit'] as const, reject: ['delete'] as const };
    expect(
      decide({ ...policy, allow: [...policy.allow], reject: [...policy.reject] }, 'edit'),
    ).toBe('allow');
    expect(decide({ allow: ['edit'] }, 'execute')).toBe('reject');
    expect(decide({ allow: ['edit'], default: 'allow' }, 'execute')).toBe('allow');
    expect(decide({ reject: ['execute'], default: 'allow' }, 'execute')).toBe('reject');
    expect(decide('allow', null)).toBe('allow');
  });

  it('prefers one-time options and cancels when none fits', () => {
    expect(
      answerPermission('allow', req('edit', ['allow_always', 'allow_once'])).response.outcome,
    ).toEqual({
      outcome: 'selected',
      optionId: 'allow_once',
    });
    expect(answerPermission('allow', req('edit', ['allow_always'])).response.outcome).toMatchObject(
      {
        optionId: 'allow_always',
      },
    );
    expect(answerPermission('reject', req('edit', ['allow_once'])).response.outcome).toEqual({
      outcome: 'cancelled',
    });
  });
});

describe('agent config', async () => {
  const root = await tempRepo();
  const home = path.join(root, 'home');

  it('has Codex, Cursor and Claude Code built in', async () => {
    const cfg = await loadConfig(root, { home });
    const agents = listAgents(cfg);
    expect(agents.map((a) => a.name)).toEqual(['codex', 'cursor', 'claude']);
    expect(resolveAgent(cfg, 'claude')).toMatchObject({
      command: 'claude-agent-acp',
      args: [],
      builtIn: true,
    });
    expect(resolveAgent(cfg, 'cursor')).toMatchObject({
      command: 'agent',
      args: ['acp'],
      builtIn: true,
    });
    expect(resolveAgent(cfg, 'codex')).toMatchObject({
      command: 'codex-acp',
      permissions: 'allow',
    });
  });

  it('merges user and repo config, repo winning', async () => {
    await mkdir(path.join(home, '.specter'), { recursive: true });
    await writeFile(
      path.join(home, '.specter', 'config.json'),
      JSON.stringify({
        defaultAgent: 'codex',
        permissions: 'reject',
        agents: {
          mine: { command: 'my-agent', args: ['--acp'], env: { A: '1' } },
          cursor: { command: 'cursor-agent' },
        },
      }),
    );
    await writeFile(
      path.join(root, '.plans', 'specter.config.json'),
      JSON.stringify({ defaultAgent: 'mine', agents: { mine: { env: { B: '2' } } } }),
    );
    const cfg = await loadConfig(root, { home });
    expect(resolveAgent(cfg)).toMatchObject({
      name: 'mine',
      command: 'my-agent',
      args: ['--acp'],
      env: { B: '2' },
      permissions: 'reject',
      builtIn: false,
    });
    expect(resolveAgent(cfg, 'cursor')).toMatchObject({ command: 'cursor-agent', args: ['acp'] });
  });

  it('names the configured agents when one is unknown', async () => {
    const cfg = await loadConfig(root, { home });
    expect(() => resolveAgent(cfg, 'nope')).toThrow(
      /unknown agent "nope".*codex, cursor, claude, mine/,
    );
  });

  it('names the file when config is invalid JSON', async () => {
    await writeFile(path.join(root, '.plans', 'specter.config.json'), '{oops');
    await expect(loadConfig(root, { home })).rejects.toThrow(/specter\.config\.json/);
  });
});

describe('signed-out message', () => {
  it('names the login command of every built-in agent', () => {
    for (const [name, login] of [
      ['claude', 'claude auth login'],
      ['codex', 'codex login'],
      ['cursor', 'agent login'],
    ] as const) {
      const agent = resolveAgent({ agents: { ...BUILT_IN_AGENTS } }, name);
      expect(signedOutMessage(agent)).toContain(`Run \`${login}\``);
    }
  });

  it("works without a login command and keeps the agent's own reason", () => {
    const agent = resolveAgent({ agents: { mine: { command: 'mine' } } }, 'mine');
    expect(signedOutMessage(agent, 'Authentication required: key revoked')).toBe(
      "mine isn't signed in, or its login has expired. Sign in to it in a terminal, then retry the task. The agent said: key revoked",
    );
  });
});

describe('task prompt', () => {
  it('includes the overview, covered requirements, design, task, acceptance and result rule', async () => {
    const { plan } = await loadPlan(path.join(examples, 'feature-dark-mode'));
    const prompt = buildTaskPrompt(plan!, 't-settings-toggle');
    expect(prompt).toContain('## Overview');
    expect(prompt).toContain('R1: Switch theme from Settings');
    expect(prompt).not.toContain('R2: Remember the choice');
    expect(prompt).toContain('## Design');
    expect(prompt).toContain('## Your task: t-settings-toggle: Settings toggle');
    expect(prompt).toContain('- t-theme-tokens: Theme tokens');
    expect(prompt).toContain('- The control is keyboard accessible');
    expect(prompt).toContain('SPECTER_RESULT {"status":"success"');
  });

  it('includes referenced bug items, unchanged behavior and reproduction for bug plans', async () => {
    const { plan } = await loadPlan(path.join(examples, 'bug-login-crash'));
    const task = plan!.json.tasks[0]!;
    const prompt = buildTaskPrompt(plan!, task.id);
    expect(prompt).toContain('## Bug analysis');
    expect(prompt).toContain('**U1**');
    expect(prompt).toContain('### Reproduction');
  });

  it('lists the repo rules after the design, by path and when each applies', async () => {
    const { plan } = await loadPlan(path.join(examples, 'feature-dark-mode'));
    const rules: RuleFile[] = [
      { path: 'AGENTS.md', source: 'agents', applies: 'always' },
      { path: 'web/AGENTS.md', source: 'agents', applies: 'folder', folder: 'web' },
      { path: '.cursor/rules/t.mdc', source: 'cursor', applies: 'globs', globs: ['**/*.test.ts'] },
    ];
    const prompt = buildTaskPrompt(plan!, 't-settings-toggle', { rules });
    expect(prompt).toContain('## Repo rules');
    expect(prompt).toContain('- AGENTS.md (always)');
    expect(prompt).toContain('- web/AGENTS.md (files under web/)');
    expect(prompt).toContain('- .cursor/rules/t.mdc (files matching **/*.test.ts)');
    expect(prompt).toContain('follow the plan and name the conflict in your summary');
    expect(prompt.indexOf('## Design')).toBeLessThan(prompt.indexOf('## Repo rules'));
    expect(prompt.indexOf('## Repo rules')).toBeLessThan(prompt.indexOf('## Your task'));
  });

  it('leaves the rules section out when there are none', async () => {
    const { plan } = await loadPlan(path.join(examples, 'feature-dark-mode'));
    expect(buildTaskPrompt(plan!, 't-settings-toggle')).not.toContain('## Repo rules');
    expect(buildTaskPrompt(plan!, 't-settings-toggle', { rules: [] })).not.toContain(
      '## Repo rules',
    );
  });

  it('lists at most the limit and points to specter rules for the rest', () => {
    const rules: RuleFile[] = Array.from({ length: RULES_PROMPT_LIMIT + 3 }, (_, i) => ({
      path: `p${i}/AGENTS.md`,
      source: 'agents',
      applies: 'folder',
      folder: `p${i}`,
    }));
    const section = rulesSection(rules);
    expect(section).toContain(`p${RULES_PROMPT_LIMIT - 1}/AGENTS.md`);
    expect(section).not.toContain(`p${RULES_PROMPT_LIMIT}/AGENTS.md`);
    expect(section).toContain('…and 3 more: run `specter rules`');
  });

  it('names the task IDs when the task is unknown', async () => {
    const { plan } = await loadPlan(path.join(examples, 'feature-dark-mode'));
    expect(() => buildTaskPrompt(plan!, 'nope')).toThrow(/no task "nope".*t-theme-tokens/);
  });
});
