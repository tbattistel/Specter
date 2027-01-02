import { Readable, Writable } from 'node:stream';
import {
  client as acpClient,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type SessionUpdate,
} from '@agentclientprotocol/sdk';
import { appendJsonl } from '../store/fsutil.js';
import { VERSION } from '../version.js';
import {
  agentInstalled,
  missingAgentMessage,
  signedOutMessage,
  type ResolvedAgent,
} from './config.js';
import { answerPermission } from './permissions.js';
import { killTree, spawnAgent } from './process.js';
import { classifyTurn, type ReportedResult, type RunOutcome } from './result.js';

/** One line of a task transcript (`transcripts/<taskId>/<attempt>.jsonl`). */
export type TranscriptEntry = { t: string } & (
  | { type: 'start'; agent: string; command: string; args: string[]; cwd: string; prompt: string }
  | { type: 'session'; sessionId: string }
  | { type: 'update'; update: SessionUpdate }
  | { type: 'permission'; toolCall: unknown; decision: 'allow' | 'reject'; optionId?: string }
  | { type: 'stderr'; text: string }
  | { type: 'stop'; stopReason: string }
  | {
      type: 'end';
      outcome: RunOutcome;
      error?: string;
      reported?: ReportedResult;
      exitCode?: number | null;
    }
);

type NewEntry = TranscriptEntry extends infer E
  ? E extends unknown
    ? Omit<E, 't'>
    : never
  : never;

export interface RunTaskOptions {
  agent: ResolvedAgent;
  /** The repo root; the agent process and session run here. */
  cwd: string;
  prompt: string;
  /** JSONL file every event is appended to. */
  transcript: string;
  /** Milliseconds before a run counts as hung; 0 or undefined means no limit. */
  timeoutMs?: number;
  /** Cancels the run (sends session/cancel, then stops the agent). */
  signal?: AbortSignal;
  /** Called with each transcript entry after it is written, e.g. to stream it over SSE. */
  onEntry?: (entry: TranscriptEntry) => void;
  /** Specter's own notes for the transcript, written right after the start entry. */
  notes?: string[];
  /** How long to wait for the agent to stop after session/cancel. Default 3000 ms. */
  cancelGraceMs?: number;
}

export interface RunTaskResult {
  outcome: RunOutcome;
  error?: string;
  reported?: ReportedResult;
  stopReason?: string;
  sessionId?: string;
  exitCode?: number | null;
  /** The agent's reply text, message chunks joined. */
  text: string;
  durationMs: number;
}

class RunEnded extends Error {
  constructor(
    readonly outcome: RunOutcome,
    message: string,
  ) {
    super(message);
  }
}

const STDERR_TAIL = 2000;

/** The JSON-RPC error code ACP reserves for "authentication required". */
const AUTH_REQUIRED = -32000;

/**
 * Run one task in a fresh agent process and ACP session: initialize, session/new in
 * `cwd`, one session/prompt, then stop the process. Permission requests are answered
 * by the agent's policy. Every event goes to the transcript. Never throws for agent
 * problems; they come back as the outcome.
 */
export async function runAgentTask(opts: RunTaskOptions): Promise<RunTaskResult> {
  const started = Date.now();
  const { agent, cwd } = opts;
  let writes = Promise.resolve();
  const log = (e: NewEntry) => {
    const entry = { t: new Date().toISOString(), ...e } as TranscriptEntry;
    writes = writes
      .then(() => appendJsonl(opts.transcript, entry))
      .then(
        () => opts.onEntry?.(entry),
        () => undefined,
      );
  };

  log({
    type: 'start',
    agent: agent.name,
    command: agent.command,
    args: agent.args,
    cwd,
    prompt: opts.prompt,
  });
  for (const note of opts.notes ?? []) log({ type: 'stderr', text: `specter: ${note}\n` });

  // A missing command would fail with a bare ENOENT (or, on Windows, a cmd.exe message);
  // say which command is missing and how to install it instead.
  if (!agentInstalled(agent, cwd)) {
    const error = missingAgentMessage(agent);
    log({ type: 'end', outcome: 'crashed', error });
    await writes;
    return { outcome: 'crashed', error, text: '', durationMs: Date.now() - started };
  }

  // Reply text: agent message chunks, with a line break between separate messages.
  let text = '';
  let lastMessageId: string | null | undefined;
  let lastWasMessage = false;
  const onUpdate = (update: SessionUpdate) => {
    if (update.sessionUpdate === 'agent_message_chunk') {
      const newMessage = !lastWasMessage || (update.messageId ?? null) !== (lastMessageId ?? null);
      if (newMessage && text && !text.endsWith('\n')) text += '\n';
      if (update.content.type === 'text') text += update.content.text;
      lastMessageId = update.messageId;
      lastWasMessage = true;
    } else if (update.sessionUpdate !== 'agent_thought_chunk') {
      lastWasMessage = false;
    }
  };

  let sessionId: string | undefined;
  let stopReason: string | undefined;
  let exitCode: number | null | undefined;
  let stderrTail = '';

  const child = spawnAgent(agent.command, agent.args, { cwd, env: agent.env });
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => {
    stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL);
    log({ type: 'stderr', text: chunk });
  });
  // Writes to a dead agent fail with EPIPE; the exit handler reports the crash.
  child.stdin?.on('error', () => undefined);

  let fail!: (e: RunEnded) => void;
  const ended = new Promise<never>((_, reject) => (fail = reject));
  ended.catch(() => undefined);

  child.on('error', (e) =>
    fail(
      new RunEnded(
        'crashed',
        `could not start agent "${agent.name}" (${agent.command}): ${e.message}`,
      ),
    ),
  );
  child.on('exit', (code, sig) => {
    exitCode = code;
    const tail = stderrTail.trim().split('\n').slice(-5).join('\n');
    fail(
      new RunEnded(
        'crashed',
        `agent exited before finishing (${sig ? `signal ${sig}` : `exit code ${code}`})${tail ? `: ${tail}` : ''}`,
      ),
    );
  });

  let cancelReason: RunEnded | undefined;
  const app = acpClient({ name: 'specter' })
    .onNotification(methods.client.session.update, ({ params }) => {
      onUpdate(params.update);
      log({ type: 'update', update: params.update });
    })
    .onRequest(methods.client.session.requestPermission, ({ params }) => {
      const { response, decision } = answerPermission(agent.permissions, params);
      const optionId =
        response.outcome.outcome === 'selected' ? response.outcome.optionId : undefined;
      log({ type: 'permission', toolCall: params.toolCall, decision, optionId });
      return response;
    });

  const stream = ndJsonStream(
    Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>,
  );
  const connection = app.connect(stream);
  const ctx = connection.agent;

  const timers: NodeJS.Timeout[] = [];
  const stopWith = (reason: RunEnded) => {
    if (cancelReason) return;
    cancelReason = reason;
    if (sessionId)
      void ctx.notify(methods.agent.session.cancel, { sessionId }).catch(() => undefined);
    timers.push(setTimeout(() => fail(reason), opts.cancelGraceMs ?? 3000));
  };
  if (opts.timeoutMs) {
    const ms = opts.timeoutMs;
    timers.push(
      setTimeout(
        () =>
          stopWith(
            new RunEnded(
              'timed-out',
              `no result after ${Math.round(ms / 1000)} s; the agent looks hung`,
            ),
          ),
        ms,
      ),
    );
  }
  const onAbort = () => stopWith(new RunEnded('cancelled', 'the run was cancelled'));
  if (opts.signal?.aborted) onAbort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  const work = (async () => {
    await ctx.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'specter', version: VERSION },
    });
    const session = await ctx.request(methods.agent.session.new, { cwd, mcpServers: [] });
    sessionId = session.sessionId;
    log({ type: 'session', sessionId });
    if (cancelReason) throw cancelReason;
    const res = await ctx.request(methods.agent.session.prompt, {
      sessionId,
      prompt: [{ type: 'text', text: opts.prompt }],
    });
    return res.stopReason;
  })();
  work.catch(() => undefined);

  let result: Omit<RunTaskResult, 'text' | 'durationMs' | 'sessionId' | 'exitCode'>;
  try {
    stopReason = await Promise.race([work, ended]);
    log({ type: 'stop', stopReason });
    result =
      cancelReason && stopReason === 'cancelled'
        ? { outcome: cancelReason.outcome, error: cancelReason.message, stopReason }
        : { ...classifyTurn(stopReason, text), stopReason };
  } catch (e) {
    let err = cancelReason ?? (e instanceof RunEnded ? e : undefined);
    if (!err && (e as { code?: unknown }).code === AUTH_REQUIRED) {
      err = new RunEnded('signed-out', signedOutMessage(agent, (e as Error).message));
    }
    if (!err) {
      // The connection usually closes just before the exit event; wait briefly for it so
      // a crash reports its exit code and stderr rather than "connection closed".
      const exit = await Promise.race([
        ended.catch((x: unknown) => x),
        new Promise((r) => setTimeout(r, 1000)),
      ]);
      err =
        exit instanceof RunEnded
          ? exit
          : new RunEnded('crashed', `ACP error: ${(e as Error).message}`);
    }
    result = { outcome: err.outcome, error: err.message };
  } finally {
    for (const t of timers) clearTimeout(t);
    opts.signal?.removeEventListener('abort', onAbort);
    child.removeAllListeners('exit');
    connection.close();
    killTree(child);
  }

  log({
    type: 'end',
    outcome: result.outcome,
    error: result.error,
    reported: result.reported,
    exitCode,
  });
  await writes;
  return { ...result, sessionId, exitCode, text, durationMs: Date.now() - started };
}
