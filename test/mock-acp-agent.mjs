#!/usr/bin/env node
// A scriptable ACP agent for tests. Set MOCK_ACP_SCENARIO to one of:
//   success    reply ending in a SPECTER_RESULT success line, stopReason end_turn
//   failure    reply ending in a SPECTER_RESULT failure line
//   no-result  reply with no result line
//   crash      exit with code 3 in the middle of the turn
//   signed-out  refuse the prompt with ACP's "authentication required" error
//   hang       never finish the turn and ignore session/cancel
//   cancel     wait for session/cancel, then stop with stopReason "cancelled"
// Every turn first streams a message, a tool call and a permission request (kind "edit").
// MOCK_ACP_DELAY_MS adds a pause before the result (default 0).
// MOCK_ACP_SCRIPT names a JSON file {"<taskId>": "<scenario>"}, re-read on every prompt,
// that overrides the scenario for the task named in the prompt ("## Your task: <id>:").
// A script value can also be an object {"scenario", "write", "result"}: "write" maps
// paths (relative to the session's cwd) to new contents, or null to delete, applied when
// the edit is allowed; "result" adds fields to the SPECTER_RESULT line.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import {
  agent,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
} from '@agentclientprotocol/sdk';

const defaultScenario = process.env.MOCK_ACP_SCENARIO ?? 'success';

function stepFor(prompt) {
  const file = process.env.MOCK_ACP_SCRIPT;
  if (!file) return { scenario: defaultScenario };
  const text = prompt.map((b) => (b.type === 'text' ? b.text : '')).join('');
  const taskId = /## Your task: ([^:\s]+):/.exec(text)?.[1];
  const script = JSON.parse(readFileSync(file, 'utf8'));
  const step = (taskId && script[taskId]) ?? defaultScenario;
  return typeof step === 'string' ? { scenario: step } : { scenario: defaultScenario, ...step };
}

function applyWrites(cwd, write) {
  for (const [rel, content] of Object.entries(write ?? {})) {
    const file = path.resolve(cwd, rel);
    if (content === null) rmSync(file, { force: true });
    else {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
  }
}
const delay = Number(process.env.MOCK_ACP_DELAY_MS ?? 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cancelled = new Map();
const cwds = new Map();

const app = agent({ name: 'mock-acp-agent' })
  .onRequest(methods.agent.initialize, () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: {},
    agentInfo: { name: 'mock-acp-agent', version: '1.0.0' },
  }))
  .onRequest(methods.agent.session.new, ({ params }) => {
    const sessionId = `mock-${process.pid}`;
    cwds.set(sessionId, params.cwd ?? process.cwd());
    return { sessionId };
  })
  .onNotification(methods.agent.session.cancel, ({ params }) => {
    cancelled.get(params.sessionId)?.();
  })
  .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
    const { sessionId } = params;
    const step = stepFor(params.prompt);
    const { scenario } = step;
    if (scenario === 'signed-out') throw RequestError.authRequired();
    const update = (u) => client.notify(methods.client.session.update, { sessionId, update: u });
    const say = (text) =>
      update({
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm1',
        content: { type: 'text', text },
      });

    await say('Reading the task. ');
    await update({
      sessionUpdate: 'tool_call',
      toolCallId: 'tc1',
      title: 'Edit src/theme.css',
      kind: 'edit',
      status: 'pending',
    });
    const perm = await client.request(methods.client.session.requestPermission, {
      sessionId,
      toolCall: { toolCallId: 'tc1', title: 'Edit src/theme.css', kind: 'edit' },
      options: [
        { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
        { optionId: 'once', name: 'Allow', kind: 'allow_once' },
        { optionId: 'no', name: 'Reject', kind: 'reject_once' },
      ],
    });
    const allowed = perm.outcome.outcome === 'selected' && perm.outcome.optionId !== 'no';
    if (allowed) applyWrites(cwds.get(sessionId) ?? process.cwd(), step.write);
    await update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tc1',
      status: allowed ? 'completed' : 'failed',
    });
    if (delay) await sleep(delay);

    const result = (status, summary) =>
      update({
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm2',
        content: {
          type: 'text',
          text: `All done.\nSPECTER_RESULT ${JSON.stringify({ status, summary, ...step.result })}\n`,
        },
      });

    switch (scenario) {
      case 'success':
        await result(
          allowed ? 'success' : 'failure',
          allowed ? 'Edited the theme' : 'Edit was rejected',
        );
        return { stopReason: 'end_turn' };
      case 'failure':
        await result('failure', 'Tests still fail');
        return { stopReason: 'end_turn' };
      case 'no-result':
        await say('I think it works now.');
        return { stopReason: 'end_turn' };
      case 'crash':
        process.stderr.write('mock agent: simulated crash\n');
        process.exit(3);
        break;
      case 'hang':
        return new Promise(() => {});
      case 'cancel':
        await new Promise((resolve) => cancelled.set(sessionId, resolve));
        return { stopReason: 'cancelled' };
      default:
        throw new Error(`unknown MOCK_ACP_SCENARIO "${scenario}"`);
    }
  });

const connection = app.connect(
  ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
await connection.closed;
