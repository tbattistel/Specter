import { cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  resolveAgent,
  runAgentTask,
  runPlanTask,
  type ResolvedAgent,
  type TranscriptEntry,
} from '../../src/acp/index.js';
import { readJsonl } from '../../src/store/fsutil.js';
import { planState } from '../../src/store/paths.js';
import { tempRepo } from '../helpers/tmp.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MOCK = path.join(here, '..', 'mock-acp-agent.mjs');

function mockAgent(scenario: string, extra: Partial<ResolvedAgent> = {}): ResolvedAgent {
  return resolveAgent(
    {
      agents: {
        mock: {
          command: process.execPath,
          args: [MOCK],
          env: { MOCK_ACP_SCENARIO: scenario },
          ...extra,
        },
      },
    },
    'mock',
  );
}

describe('runAgentTask against the mock agent', async () => {
  const root = await tempRepo();
  let n = 0;
  const run = (
    scenario: string,
    opts: { timeoutMs?: number; signal?: AbortSignal; agent?: ResolvedAgent } = {},
  ) => {
    const transcript = path.join(root, 'transcripts', `${scenario}-${++n}.jsonl`);
    return runAgentTask({
      agent: opts.agent ?? mockAgent(scenario),
      cwd: root,
      prompt: 'Do the task',
      transcript,
      timeoutMs: opts.timeoutMs ?? 15_000,
      signal: opts.signal,
      cancelGraceMs: 500,
    }).then(async (result) => ({ result, entries: await readJsonl<TranscriptEntry>(transcript) }));
  };

  it('classifies a reported success', async () => {
    const { result } = await run('success');
    expect(result.outcome).toBe('succeeded');
    expect(result.stopReason).toBe('end_turn');
    expect(result.reported).toEqual({ status: 'success', summary: 'Edited the theme' });
    expect(result.sessionId).toMatch(/^mock-/);
  });

  it('classifies a reported failure', async () => {
    const { result } = await run('failure');
    expect(result.outcome).toBe('failed');
    expect(result.error).toBe('Tests still fail');
  });

  it('classifies a missing result line', async () => {
    const { result } = await run('no-result');
    expect(result.outcome).toBe('no-result');
    expect(result.error).toMatch(/SPECTER_RESULT/);
  });

  it('names a missing command and how to install it, not ENOENT', async () => {
    const agent = resolveAgent(
      {
        agents: {
          claude: {
            label: 'Claude Code',
            command: 'specter-test-missing-agent',
            installCommand: 'npm i -g @agentclientprotocol/claude-agent-acp',
          },
        },
      },
      'claude',
    );
    const { result, entries } = await run('success', { agent });
    expect(result.outcome).toBe('crashed');
    expect(result.error).toMatch(/"specter-test-missing-agent" isn't installed/);
    expect(result.error).toMatch(/npm i -g @agentclientprotocol\/claude-agent-acp/);
    expect(result.error).not.toMatch(/ENOENT/);
    expect(entries.at(-1)).toMatchObject({ type: 'end', outcome: 'crashed' });
  });

  it('classifies a crash', async () => {
    const { result, entries } = await run('crash');
    expect(result.outcome).toBe('crashed');
    expect(result.exitCode).toBe(3);
    expect(result.error).toMatch(/exit code 3.*simulated crash/s);
    expect(entries.at(-1)).toMatchObject({ type: 'end', outcome: 'crashed' });
  });

  it('says how to sign in when the agent has no login, rather than calling it a crash', async () => {
    const { result, entries } = await run('signed-out', {
      agent: mockAgent('signed-out', { label: 'Claude Code', loginCommand: 'claude auth login' }),
    });
    expect(result.outcome).toBe('signed-out');
    expect(result.error).toBe(
      "Claude Code isn't signed in, or its login has expired. Run `claude auth login` in a terminal to sign in, then retry the task.",
    );
    expect(entries.at(-1)).toMatchObject({ type: 'end', outcome: 'signed-out' });
  });

  it('classifies a hang as timed out and stops the agent', async () => {
    const t0 = Date.now();
    const { result } = await run('hang', { timeoutMs: 1500 });
    expect(result.outcome).toBe('timed-out');
    expect(Date.now() - t0).toBeLessThan(8000);
  });

  it('cancels a run through session/cancel', async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 1000);
    const { result } = await run('cancel', { signal: ac.signal });
    expect(result.outcome).toBe('cancelled');
    expect(result.stopReason).toBe('cancelled');
  });

  it('reports an agent command that does not exist', async () => {
    const agent = resolveAgent(
      { agents: { nope: { command: 'specter-no-such-agent-xyz' } } },
      'nope',
    );
    const { result } = await run('success', { agent });
    expect(result.outcome).toBe('crashed');
  });

  it('appends every session update, the permission decision and the end to the transcript', async () => {
    const { entries } = await run('success');
    expect(entries[0]).toMatchObject({ type: 'start', agent: 'mock', prompt: 'Do the task' });
    const updates = entries
      .filter((e) => e.type === 'update')
      .map((e) => (e.type === 'update' ? e.update.sessionUpdate : ''));
    expect(updates).toEqual([
      'agent_message_chunk',
      'tool_call',
      'tool_call_update',
      'agent_message_chunk',
    ]);
    expect(entries.find((e) => e.type === 'permission')).toMatchObject({
      decision: 'allow',
      optionId: 'once',
    });
    expect(entries.map((e) => e.type)).toContain('session');
    expect(entries.at(-2)).toMatchObject({ type: 'stop', stopReason: 'end_turn' });
    expect(entries.at(-1)).toMatchObject({ type: 'end', outcome: 'succeeded' });
  });

  it('applies the permission policy', async () => {
    const { result, entries } = await run('success', {
      agent: mockAgent('success', { permissions: 'reject' }),
    });
    expect(entries.find((e) => e.type === 'permission')).toMatchObject({
      decision: 'reject',
      optionId: 'no',
    });
    expect(result.outcome).toBe('failed');
  });
});

describe('runPlanTask', async () => {
  const root = await tempRepo();
  await cp(
    path.join(here, '..', '..', 'examples', 'feature-dark-mode'),
    path.join(root, '.plans', 'dark-mode'),
    {
      recursive: true,
    },
  );
  const home = path.join(root, 'home');

  it('runs a plan task with an agent from the repo config and writes the attempt transcript', async () => {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(
      path.join(root, '.plans', 'specter.config.json'),
      JSON.stringify({
        defaultAgent: 'mock',
        agents: {
          mock: { command: process.execPath, args: [MOCK], env: { MOCK_ACP_SCENARIO: 'success' } },
        },
      }),
    );
    const result = await runPlanTask({
      root,
      plan: 'dark-mode',
      taskId: 't-theme-store',
      attempt: 2,
      home,
    });
    expect(result.outcome).toBe('succeeded');
    expect(result.agent).toBe('mock');
    expect(result.transcript).toBe(planState.transcript(root, 'dark-mode', 't-theme-store', 2));
    const entries = await readJsonl<TranscriptEntry>(result.transcript);
    const start = entries[0];
    expect(start?.type === 'start' && start.prompt).toMatch(
      /t-theme-store: Theme preference store/,
    );
  });
  it("lists the repo's agent rule files in the prompt without their text", async () => {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path.join(root, 'AGENTS.md'), 'SENTINEL-RULE-TEXT\n');
    const result = await runPlanTask({
      root,
      plan: 'dark-mode',
      taskId: 't-theme-store',
      attempt: 3,
      home,
    });
    const [start] = await readJsonl<TranscriptEntry>(result.transcript);
    const prompt = start?.type === 'start' ? start.prompt : '';
    expect(prompt).toContain('## Repo rules');
    expect(prompt).toContain('- AGENTS.md (always)');
    expect(prompt).not.toContain('SENTINEL-RULE-TEXT');
  });

  it('leaves the rules out when repoRules is false', async () => {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(
      path.join(root, '.plans', 'specter.config.json'),
      JSON.stringify({
        defaultAgent: 'mock',
        repoRules: false,
        agents: {
          mock: { command: process.execPath, args: [MOCK], env: { MOCK_ACP_SCENARIO: 'success' } },
        },
      }),
    );
    const result = await runPlanTask({
      root,
      plan: 'dark-mode',
      taskId: 't-theme-store',
      attempt: 4,
      home,
    });
    const [start] = await readJsonl<TranscriptEntry>(result.transcript);
    expect(start?.type === 'start' && start.prompt).not.toContain('## Repo rules');
  });
});
