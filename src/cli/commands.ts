import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { ParseArgsConfig } from 'node:util';
import { loadConfig } from '../acp/index.js';
import { openInBrowser } from '../launch/index.js';
import { formatIssue, loadPlan } from '../plan/index.js';
import {
  ensureServer,
  isHealthy,
  readServerInfo,
  runServer,
  serverUrl,
  stopServer,
  type ServerInfo,
} from '../server/lifecycle.js';
import { isStandalone } from '../embedded.js';
import { detectAgents, installSkills, type AgentName } from '../install/index.js';
import { describeApplies, findRepoRules } from '../rules/index.js';
import { releaseBaseUrl, updateBinary } from '../update/index.js';
import { VERSION } from '../version.js';
import {
  askQuestion,
  createDraft,
  findRoot,
  listPlans,
  plansDir,
  plansWithInbox,
  readInbox,
  resolvePlan,
  startListening,
  waitForDraft,
  waitForResponse,
  type Comment,
  type Draft,
  type Involvement,
} from '../store/index.js';
import { EXIT, UsageError, type Io } from './io.js';

export interface CommandContext {
  io: Io;
  json: boolean;
  rootArg?: string;
  values: Record<string, unknown>;
  positionals: string[];
}

export interface Command {
  usage: string;
  summary: string;
  options?: ParseArgsConfig['options'];
  run: (ctx: CommandContext) => Promise<number>;
}

/** Default for `wait` and `ask`: stays under the usual agent tool-call limit of 2 minutes. */
const DEFAULT_TIMEOUT_S = 100;

const root = (ctx: CommandContext) => (ctx.rootArg ? path.resolve(ctx.rootArg) : findRoot());

function timeoutMs(ctx: CommandContext): number {
  const raw = ctx.values.timeout as string | undefined;
  if (raw === undefined) return DEFAULT_TIMEOUT_S * 1000;
  const s = Number(raw);
  if (!Number.isFinite(s) || s < 0)
    throw new UsageError(`--timeout must be a number of seconds, got "${raw}"`);
  return s * 1000;
}

function onePositional(ctx: CommandContext, name: string): string {
  if (ctx.positionals.length !== 1) throw new UsageError(`expected exactly one <${name}>`);
  return ctx.positionals[0]!;
}

function out(ctx: CommandContext, value: unknown, text: () => string) {
  ctx.io.out(ctx.json ? JSON.stringify(value, null, 2) : text());
}

/** Start (or reuse) the server, unless SPECTER_NO_SERVER=1 (tests, CI without a browser). */
async function server(r: string): Promise<ServerInfo | undefined> {
  if (process.env.SPECTER_NO_SERVER === '1') return undefined;
  return (await ensureServer(r)).info;
}

/** Run `fn` while the page shows "Agent is listening" for `target`. */
async function listeningWhile<T>(
  r: string,
  target: Parameters<typeof startListening>[1],
  ms: number,
  fn: () => Promise<T>,
): Promise<T> {
  const stop = await startListening(r, target, ms);
  try {
    return await fn();
  } finally {
    await stop();
  }
}

const INVOLVEMENT_TEXT: Record<Involvement, string> = {
  all: 'the user wants to make all the design decisions',
  key: 'the user wants to make the key design decisions',
  delegate: 'the user delegates the design decisions to you',
};

function describeDraft(d: Draft): string {
  const a = d.answers;
  if (!a) return '';
  const lines = [
    `Title: ${a.title}`,
    `Requirements (written out, or an issue key or link to look up):\n${a.requirements}`,
    `Type: ${a.type}`,
    `Involvement: ${a.involvement} (${INVOLVEMENT_TEXT[a.involvement]})`,
    `Question limit: ${a.maxQuestions} (a guideline: ask fewer when nothing important is left)`,
  ];
  const labels: Record<string, string> = {
    current: "What's happening",
    expected: 'What should happen instead',
    unchanged: 'What must keep working',
    reproduce: 'How to reproduce',
    environment: 'Where seen',
  };
  for (const [k, v] of Object.entries(a.bug ?? {})) {
    if (v?.trim()) lines.push(`${labels[k] ?? k}:\n${v.trim()}`);
  }
  return lines.join('\n\n');
}

const newCommand: Command = {
  usage: 'new [--description <text>]',
  summary: 'Create a plan draft (or return a submitted one) and print the start page URL',
  options: { description: { type: 'string', short: 'd' } },
  async run(ctx) {
    if (ctx.positionals.length) throw new UsageError('pass the description with --description');
    const r = root(ctx);
    const { draft, reused } = await createDraft(r, {
      description: ctx.values.description as string | undefined,
    });
    const info = await server(r);
    const url = info ? serverUrl(info, `/start/${draft.id}`) : undefined;
    out(ctx, { draftId: draft.id, status: draft.status, reused, url, answers: draft.answers }, () =>
      [
        url ? `Start page: ${url}` : 'Start page: (server not started)',
        `Draft: ${draft.id}`,
        reused
          ? `This draft was already submitted from the page. Run "specter wait ${draft.id}" to get the answers.`
          : `Open the URL, then run "specter wait ${draft.id}" until the form is submitted.`,
      ].join('\n'),
    );
    return EXIT.OK;
  },
};

const waitCommand: Command = {
  usage: 'wait <draftId> [--timeout <s>]',
  summary: 'Wait for the start page to be submitted and print the answers (exit 3 on timeout)',
  options: { timeout: { type: 'string' } },
  async run(ctx) {
    const id = onePositional(ctx, 'draftId');
    const r = root(ctx);
    const ms = timeoutMs(ctx);
    const draft = await listeningWhile(r, { kind: 'draft', id }, ms, () => waitForDraft(r, id, ms));
    if (!draft) {
      out(
        ctx,
        { draftId: id, status: 'timeout' },
        () =>
          `The start page hasn't been submitted yet. Run "specter wait ${id}" again to keep waiting.`,
      );
      return EXIT.TIMEOUT;
    }
    out(ctx, { draftId: id, status: 'submitted', answers: draft.answers }, () =>
      describeDraft(draft),
    );
    return EXIT.OK;
  },
};

const askCommand: Command = {
  usage: 'ask <plan> --question <text> [--option <text>]... [--timeout <s>]',
  summary: 'Show a question card on the plan page and wait for the answer (exit 3 on timeout)',
  options: {
    question: { type: 'string', short: 'q' },
    option: { type: 'string', short: 'o', multiple: true },
    timeout: { type: 'string' },
  },
  async run(ctx) {
    const r = root(ctx);
    const plan = resolvePlan(r, onePositional(ctx, 'plan'));
    const text = ctx.values.question as string | undefined;
    if (!text?.trim()) throw new UsageError('--question is required');
    const options = (ctx.values.option as string[] | undefined) ?? [];
    if (options.length > 4) throw new UsageError('at most 4 --option values are allowed');
    const ms = timeoutMs(ctx);
    await server(r);
    const { question, reattached } = await askQuestion(r, plan.slug, { question: text, options });
    const result = await listeningWhile(r, { kind: 'plan', slug: plan.slug }, ms, () =>
      waitForResponse(r, plan.slug, question.id, ms),
    );
    if (!result) {
      out(
        ctx,
        { questionId: question.id, status: 'timeout', reattached },
        () =>
          'No answer yet; the question is still open on the page. Run the same command again to keep waiting.',
      );
      return EXIT.TIMEOUT;
    }
    out(
      ctx,
      { questionId: question.id, status: result.status, answer: result.answer, reattached },
      () => {
        switch (result.status) {
          case 'answered':
            return `Answer: ${result.answer}`;
          case 'skipped':
            return 'Skipped: the user wants a different question. Ask another one.';
          case 'finished':
            return 'Finished: the user ended the interview. Set the plan status to ready-for-review.';
          default:
            return 'This question was replaced by a newer one.';
        }
      },
    );
    return EXIT.OK;
  },
};

/**
 * `inbox --all --hook`: run by the agent's prompt hook before each message. Prints unread
 * comments as context for the agent, or nothing; never fails, so it can't block a prompt.
 */
async function inboxHook(ctx: CommandContext): Promise<number> {
  try {
    const r = root(ctx);
    if (!existsSync(plansDir(r))) return EXIT.OK;
    const comments: Comment[] = [];
    for (const slug of await plansWithInbox(r)) comments.push(...(await readInbox(r, slug)));
    if (comments.length) {
      ctx.io.out(
        [
          'Comments the user left on the Specter plan page since your last turn. Act on them (edit the plan or reply), as if typed in this message:',
          ...comments.map((c) => `- [${c.plan} › ${c.target}] ${c.text}`),
        ].join('\n'),
      );
    }
  } catch {
    // never block the user's prompt
  }
  return EXIT.OK;
}

const inboxCommand: Command = {
  usage: 'inbox <plan|--all> [--peek]',
  summary: 'Print unread comments from the page and mark them read',
  options: { all: { type: 'boolean' }, peek: { type: 'boolean' }, hook: { type: 'boolean' } },
  async run(ctx) {
    if (ctx.values.hook) return inboxHook(ctx);
    const r = root(ctx);
    let slugs: string[];
    if (ctx.values.all) {
      if (ctx.positionals.length) throw new UsageError('pass either <plan> or --all');
      slugs = await plansWithInbox(r);
    } else {
      slugs = [resolvePlan(r, onePositional(ctx, 'plan')).slug];
    }
    const comments: Comment[] = [];
    for (const slug of slugs)
      comments.push(...(await readInbox(r, slug, { peek: !!ctx.values.peek })));
    out(ctx, { comments }, () =>
      comments.length
        ? comments.map((c) => `[${c.plan} › ${c.target}] ${c.text}`).join('\n')
        : 'No unread comments.',
    );
    return EXIT.OK;
  },
};

const listCommand: Command = {
  usage: 'list',
  summary: 'List the plans in this repo',
  async run(ctx) {
    if (ctx.positionals.length) throw new UsageError('list takes no arguments');
    const plans = await listPlans(root(ctx));
    out(ctx, { plans }, () =>
      plans.length
        ? plans
            .map((p) =>
              p.valid
                ? `${p.slug}  ${p.type === 'bugfix' ? 'Bug' : 'Feature'}  ${p.status}  ${p.tasks.succeeded}/${p.tasks.total} tasks  ${p.title}`
                : `${p.slug}  (invalid: run "specter validate ${p.path}")`,
            )
            .join('\n')
        : 'No plans yet. Run /make-plan in your agent to create one.',
    );
    return EXIT.OK;
  },
};

const rulesCommand: Command = {
  usage: 'rules',
  summary: "List the repo's agent rule files (AGENTS.md, CLAUDE.md, Cursor rules, Kiro steering)",
  options: { home: { type: 'string' } },
  async run(ctx) {
    if (ctx.positionals.length) throw new UsageError('rules takes no arguments');
    const r = root(ctx);
    const config = await loadConfig(r, { home: ctx.values.home as string | undefined });
    if (config.repoRules === false) {
      out(
        ctx,
        { enabled: false, rules: [] },
        () =>
          'Repo rules are turned off ("repoRules": false in the Specter config), so task prompts don\'t list them.',
      );
      return EXIT.OK;
    }
    const rules = await findRepoRules(r);
    out(ctx, { enabled: true, rules }, () => {
      if (!rules.length) return `No agent rule files found in ${r}.`;
      const width = Math.max(...rules.map((x) => x.path.length));
      return [
        'Agent rules in this repo. Read the ones that apply and follow them:',
        ...rules.map((x) => `  ${x.path.padEnd(width)}  ${describeApplies(x)}`),
      ].join('\n');
    });
    return EXIT.OK;
  },
};

const openCommand: Command = {
  usage: 'open [<plan> | --draft <draftId>] [--print-url]',
  summary: 'Open the Plans page, one plan, or a start page in the browser',
  options: { 'print-url': { type: 'boolean' }, draft: { type: 'string' } },
  async run(ctx) {
    if (ctx.positionals.length > 1) throw new UsageError('expected at most one <plan>');
    const draftId = ctx.values.draft as string | undefined;
    if (draftId !== undefined && ctx.positionals.length)
      throw new UsageError('pass either <plan> or --draft');
    if (draftId !== undefined && !/^d_[a-z0-9]+$/.test(draftId))
      throw new UsageError(`"${draftId}" is not a draft ID (they look like d_…)`);
    const r = root(ctx);
    const plan = ctx.positionals[0] ? resolvePlan(r, ctx.positionals[0]) : undefined;
    const { info } = await ensureServer(r);
    const url = serverUrl(info, draftId ? `/start/${draftId}` : plan ? `/plans/${plan.slug}` : '/');
    if (ctx.values['print-url']) {
      out(ctx, { url }, () => url);
      return EXIT.OK;
    }
    const result = await openInBrowser(url);
    if (result.reason && result.ok) ctx.io.err(`note: ${result.reason}`);
    out(ctx, { url: result.url, opened: result.ok, reason: result.reason }, () =>
      result.ok
        ? `Opened ${result.url}`
        : `Couldn't open a browser (${result.reason}). Open this URL yourself: ${result.url}`,
    );
    return EXIT.OK;
  },
};

const validateCommand: Command = {
  usage: 'validate <plan>',
  summary: 'Check a plan and print any problems',
  async run(ctx) {
    const arg = onePositional(ctx, 'plan');
    const r = root(ctx);
    let dir: string;
    try {
      dir = resolvePlan(r, arg).dir;
    } catch {
      dir = path.resolve(arg); // let the loader explain what's missing
    }
    const result = await loadPlan(dir);
    if (ctx.json) {
      ctx.io.out(JSON.stringify({ ok: result.ok, issues: result.issues }, null, 2));
    } else {
      for (const issue of result.issues) {
        (issue.severity === 'error' ? ctx.io.err : ctx.io.out)(formatIssue(issue));
      }
      const errors = result.issues.filter((i) => i.severity === 'error').length;
      const warnings = result.issues.length - errors;
      if (result.ok) {
        ctx.io.out(
          `✓ ${arg} is valid${warnings ? ` (${warnings} warning${warnings > 1 ? 's' : ''})` : ''}`,
        );
      } else {
        ctx.io.err(`✗ ${arg}: ${errors} error${errors > 1 ? 's' : ''}`);
      }
    }
    return result.ok ? EXIT.OK : EXIT.FAILED;
  },
};

const serveCommand: Command = {
  usage: 'serve [--port <n>]',
  summary: 'Run the server in the foreground (other commands start it automatically)',
  options: { port: { type: 'string' } },
  async run(ctx) {
    const r = root(ctx);
    const existing = await readServerInfo(r);
    if (existing && (await isHealthy(existing))) {
      ctx.io.err(
        `A server is already running for this repo at ${existing.url} (pid ${existing.pid}).`,
      );
      return EXIT.FAILED;
    }
    const port = ctx.values.port === undefined ? undefined : Number(ctx.values.port);
    if (port !== undefined && !Number.isInteger(port))
      throw new UsageError('--port must be a number');
    const { info, close } = await runServer(r, { port });
    out(
      ctx,
      info,
      () => `Specter server for ${info.root}\nListening on ${info.url} (pid ${info.pid})`,
    );
    await new Promise<void>((resolve) => {
      const stop = () => void close().then(resolve);
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
    return EXIT.OK;
  },
};

const stopCommand: Command = {
  usage: 'stop',
  summary: "Stop this repo's server",
  async run(ctx) {
    if (ctx.positionals.length) throw new UsageError('stop takes no arguments');
    const stopped = await stopServer(root(ctx));
    out(ctx, { stopped: !!stopped, pid: stopped?.pid }, () =>
      stopped ? `Stopped the server (pid ${stopped.pid}).` : 'No server was running.',
    );
    return EXIT.OK;
  },
};

const AGENTS: AgentName[] = ['claude', 'cursor', 'codex'];

const installSkillsCommand: Command = {
  usage: 'install-skills [--claude] [--cursor] [--codex]',
  summary: 'Install the make-plan and open-plan skills, and the inbox prompt hook',
  options: {
    claude: { type: 'boolean' },
    cursor: { type: 'boolean' },
    codex: { type: 'boolean' },
    home: { type: 'string' },
  },
  async run(ctx) {
    if (ctx.positionals.length) throw new UsageError('install-skills takes no arguments');
    const chosen = AGENTS.filter((a) => ctx.values[a]);
    const result = await installSkills({
      agents: chosen.length ? chosen : undefined,
      home: ctx.values.home as string | undefined,
    });
    out(ctx, result, () =>
      [
        ...result.agents.map((a) =>
          [
            `${a.label}:`,
            ...a.files.map((f) => `  ${f.status.padEnd(9)} ${f.path}`),
            ...a.notes.map((n) => `  note: ${n}`),
          ].join('\n'),
        ),
        ...result.notes,
      ].join('\n'),
    );
    return EXIT.OK;
  },
};

/** Run the (new) binary and collect its output. */
function runBinary(exe: string, args: string[]): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout }));
  });
}

const updateCommand: Command = {
  usage: 'update [<version>]',
  summary: 'Update the standalone binary to the latest release (or <version>), then the skills',
  async run(ctx) {
    if (ctx.positionals.length > 1) throw new UsageError('update takes at most one version');
    const version = ctx.positionals[0];
    if (!isStandalone())
      throw new Error(
        `this copy of Specter runs on Node (${process.argv[1] ?? process.execPath}), so update it the way you installed it. "specter update" replaces the standalone binary.`,
      );
    const exe = process.execPath;
    if (!ctx.json) ctx.io.err(`Checking ${releaseBaseUrl(version)} ...`);
    const result = await updateBinary({ exePath: exe, version });
    const after = await runBinary(exe, ['--version', '--json']);
    const to = (JSON.parse(after.stdout) as { version: string; commit: string }).version;
    // Like the install scripts: skills only for the agents that are installed.
    const skills = detectAgents().length
      ? await runBinary(exe, ctx.json ? ['install-skills', '--json'] : ['install-skills'])
      : { code: 0, stdout: '' };
    if (ctx.json) {
      ctx.io.out(
        JSON.stringify({
          ok: skills.code === 0,
          status: result.status,
          from: VERSION,
          to,
          asset: result.asset,
          sha256: result.sha256,
          skills: JSON.parse(skills.stdout || 'null'),
        }),
      );
    } else {
      ctx.io.out(
        result.status === 'updated'
          ? `Updated specter from ${VERSION} to ${to} (${exe}).`
          : `specter ${to} is already the newest${version ? ` ${version}` : ''} release.`,
      );
      if (skills.stdout.trim()) ctx.io.out(skills.stdout.trimEnd());
      else ctx.io.out('No Claude Code, Cursor or Codex found, so no skills were installed.');
    }
    return skills.code === 0 ? EXIT.OK : EXIT.FAILED;
  },
};

export const COMMANDS: Record<string, Command> = {
  new: newCommand,
  wait: waitCommand,
  ask: askCommand,
  inbox: inboxCommand,
  list: listCommand,
  rules: rulesCommand,
  open: openCommand,
  validate: validateCommand,
  serve: serveCommand,
  stop: stopCommand,
  'install-skills': installSkillsCommand,
  update: updateCommand,
};
