// The scripted fake agent for the end-to-end tests: it drives the built `specter` CLI and
// edits plan files the way a coding agent following the make-plan skill would.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CLI = path.join(REPO, 'dist', 'src', 'cli', 'index.js');
/** Set to a standalone binary (from npm run build:binary) to run the tests against it. */
export const BINARY = process.env.SPECTER_E2E_BINARY
  ? path.resolve(process.env.SPECTER_E2E_BINARY)
  : undefined;
/** How to start the CLI: the standalone binary, or Node with the built CLI. */
export const specterCommand = (args: string[]): [string, string[]] =>
  BINARY ? [BINARY, args] : [process.execPath, [CLI, ...args]];
export const EXAMPLES = path.join(REPO, 'examples');
const MOCK_AGENT = path.join(REPO, 'test', 'mock-acp-agent.mjs');

export interface CliResult<T> {
  code: number;
  json: T;
  stdout: string;
  stderr: string;
}

export interface NewResult {
  draftId: string;
  status: string;
  reused: boolean;
  url: string;
}

export interface WaitResult {
  draftId: string;
  status: 'submitted' | 'timeout';
  answers?: Record<string, unknown>;
}

export interface AskResult {
  questionId: string;
  status: 'answered' | 'skipped' | 'finished' | 'superseded' | 'timeout';
  answer?: string;
  reattached: boolean;
}

export interface Comment {
  plan: string;
  target: string;
  text: string;
}

type Json = Record<string, unknown>;

/** A temp repo with its own SPECTER_HOME, and the CLI commands an agent would run there. */
export class FakeAgent {
  /** Commands that haven't finished, such as a `wait` nobody answered. */
  private readonly running = new Set<ChildProcess>();

  private constructor(
    readonly root: string,
    readonly home: string,
  ) {}

  static async create(): Promise<FakeAgent> {
    const base = await mkdtemp(path.join(tmpdir(), 'specter-e2e-'));
    const root = path.join(base, 'repo');
    const home = path.join(base, 'home');
    await mkdir(path.join(root, '.plans'), { recursive: true });
    await mkdir(home, { recursive: true });
    return new FakeAgent(root, home);
  }

  /** Run `specter <args> --root <repo> --json` and parse its output. */
  cli<T = Json>(args: string[]): Promise<CliResult<T>> {
    const env: NodeJS.ProcessEnv = { ...process.env, SPECTER_HOME: this.home };
    delete env.SPECTER_NO_SERVER;
    return new Promise((resolve, reject) => {
      const [command, argv] = specterCommand([...args, '--root', this.root, '--json']);
      const child = spawn(command, argv, {
        cwd: this.root,
        env,
        windowsHide: true,
      });
      this.running.add(child);
      child.on('close', () => this.running.delete(child));
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
      child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
      child.on('error', reject);
      child.on('close', (code) => {
        let json: T;
        try {
          json = JSON.parse(stdout) as T;
        } catch {
          reject(new Error(`specter ${args.join(' ')} printed no JSON (exit ${code}): ${stderr}`));
          return;
        }
        resolve({ code: code ?? -1, json, stdout, stderr });
      });
    });
  }

  /** The URL of a page on this repo's server (starting the server if needed). */
  async url(plan?: string): Promise<string> {
    const r = await this.cli<{ url: string }>(['open', ...(plan ? [plan] : []), '--print-url']);
    if (r.code !== 0) throw new Error(`specter open failed: ${r.stderr}`);
    return r.json.url;
  }

  newDraft(description?: string) {
    return this.cli<NewResult>(['new', ...(description ? ['--description', description] : [])]);
  }

  wait(draftId: string, timeoutS = 60) {
    return this.cli<WaitResult>(['wait', draftId, '--timeout', String(timeoutS)]);
  }

  ask(slug: string, question: string, options: string[], timeoutS = 60) {
    return this.cli<AskResult>([
      'ask',
      slug,
      '--question',
      question,
      ...options.flatMap((o) => ['--option', o]),
      '--timeout',
      String(timeoutS),
    ]);
  }

  async inbox(slug: string): Promise<Comment[]> {
    const r = await this.cli<{ comments: Comment[] }>(['inbox', slug]);
    if (r.code !== 0) throw new Error(`specter inbox failed: ${r.stderr}`);
    return r.json.comments;
  }

  stop() {
    return this.cli(['stop']);
  }

  planDir(slug: string) {
    return path.join(this.root, '.plans', slug);
  }

  /** Write a plan from one of the example plans, with `plan.json` fields replaced. */
  async writePlan(slug: string, example: string, fields: Json = {}): Promise<void> {
    const dir = this.planDir(slug);
    await mkdir(dir, { recursive: true });
    const src = path.join(EXAMPLES, example);
    for (const file of ['requirements.md', 'bugfix.md', 'design.md']) {
      await cp(path.join(src, file), path.join(dir, file)).catch(() => {});
    }
    const json = JSON.parse(await readFile(path.join(src, 'plan.json'), 'utf8')) as Json;
    delete json.$schema;
    await this.writeJson(path.join(dir, 'plan.json'), { ...json, id: slug, ...fields });
  }

  /** Write only the requirements of an example plan, as the agent does before its interview. */
  async writeRequirements(slug: string, example: string, fields: Json = {}): Promise<void> {
    await this.writePlan(slug, example, { status: 'interviewing', tasks: [], ...fields });
    await rm(path.join(this.planDir(slug), 'design.md'), { force: true });
  }

  async readPlan(slug: string): Promise<Json> {
    return JSON.parse(await readFile(path.join(this.planDir(slug), 'plan.json'), 'utf8')) as Json;
  }

  /** Change `plan.json` the way an agent edits it after an answer. */
  async editPlan(slug: string, change: (json: Json) => Json): Promise<void> {
    const json = await this.readPlan(slug);
    await this.writeJson(path.join(this.planDir(slug), 'plan.json'), {
      ...change(json),
      updatedAt: new Date().toISOString(),
    });
  }

  async appendToDesign(slug: string, text: string): Promise<void> {
    const file = path.join(this.planDir(slug), 'design.md');
    await this.writeText(file, `${await readFile(file, 'utf8')}\n${text}\n`);
  }

  /**
   * Register the mock ACP agent as this repo's default agent. `script` maps task IDs to
   * scenarios (see test/mock-acp-agent.mjs) and can be changed between runs.
   */
  async useMockAgent(
    opts: {
      delayMs?: number;
      name?: string;
      label?: string;
      loginCommand?: string;
      script?: Record<string, unknown>;
    } = {},
  ) {
    await this.setScript(opts.script ?? {});
    const name = opts.name ?? 'mock';
    const env: Record<string, string> = { MOCK_ACP_SCRIPT: this.scriptFile };
    if (opts.delayMs) env.MOCK_ACP_DELAY_MS = String(opts.delayMs);
    await this.writeJson(path.join(this.root, '.plans', 'specter.config.json'), {
      defaultAgent: name,
      agents: {
        [name]: {
          ...(opts.label ? { label: opts.label } : {}),
          command: process.execPath,
          args: [MOCK_AGENT],
          env,
          ...(opts.loginCommand ? { loginCommand: opts.loginCommand } : {}),
        },
      },
    });
  }

  /**
   * Configure only an agent whose command doesn't exist yet. Returns a function that
   * "installs" it: writes a runnable file at that path, as an npm install would.
   */
  async useMissingAgent(): Promise<() => Promise<void>> {
    const command = path.join(this.root, 'bin', 'fake-acp');
    await this.writeJson(path.join(this.root, '.plans', 'specter.config.json'), {
      defaultAgent: 'fake',
      agents: {
        fake: { label: 'Fake agent', command, installCommand: 'npm i -g fake-acp' },
      },
    });
    return async () => {
      const isWindows = process.platform === 'win32';
      const file = isWindows ? `${command}.cmd` : command;
      await mkdir(path.dirname(file), { recursive: true });
      await this.writeText(file, isWindows ? '@echo off\r\n' : '#!/bin/sh\n');
      if (!isWindows) await chmod(file, 0o755);
    };
  }

  setScript(script: Record<string, unknown>) {
    return this.writeText(this.scriptFile, JSON.stringify(script));
  }

  /** Make the repo a git repo with one commit, so task runs get review cards. */
  initGit(): void {
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: this.root,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com',
        },
      });
    writeFileSync(path.join(this.root, '.gitignore'), '.plans/.specter/\nmock-script.json\n');
    git('init', '-q');
    git('config', 'core.autocrlf', 'false');
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'initial');
  }

  fileExists(rel: string): boolean {
    return existsSync(path.join(this.root, rel));
  }

  private get scriptFile() {
    return path.join(this.root, 'mock-script.json');
  }

  /** Stop the server and delete the temp folders. */
  async dispose(): Promise<void> {
    await this.stop().catch(() => {});
    // They run in the temp folder, and Windows can't delete a folder that is in use.
    await Promise.all(
      [...this.running].map(
        (child) =>
          new Promise((resolve) => {
            child.once('close', resolve);
            child.kill();
          }),
      ),
    );
    await rm(path.dirname(this.root), { recursive: true, force: true, maxRetries: 5 });
  }

  private writeJson(file: string, value: unknown) {
    return this.writeText(file, `${JSON.stringify(value, null, 2)}\n`);
  }

  /** Write atomically, so the page never sees a half-written file. */
  private async writeText(file: string, text: string) {
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, text);
    await rename(tmp, file);
  }
}
