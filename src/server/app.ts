import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { agentInstalled, defaultAgentName, listAgents, loadConfig } from '../acp/index.js';
import { TASK_ID_PATTERN } from '../plan/validate.js';
import { RunError, Runner, type ExecuteTask } from '../runner/index.js';
import { getTaskReview, taskFileDiff } from '../runner/review.js';
import {
  addComment,
  createDraft,
  DraftError,
  getDraft,
  getProgress,
  getQuestions,
  listPlans,
  planDirForSlug,
  planState,
  QuestionError,
  readJsonl,
  respondToQuestion,
  submitDraft,
  updateJson,
  type DraftAnswers,
} from '../store/index.js';
import { PlanWatcher, unreadCount, type WatchEvent } from '../watch/index.js';
import { embeddedFile } from '../embedded.js';
import { VERSION } from '../version.js';

export interface AppOptions {
  /** Repo root whose `.plans/` this server serves. */
  root: string;
  /** Every request must carry this token (`?t=` or the `X-Specter-Token` header). */
  token: string;
  /** Watcher to use; by default one is created and started. */
  watcher?: PlanWatcher;
  /** Folder with the built UI (index.html, assets/). Found automatically by default. */
  webDir?: string;
  /** SSE keep-alive interval. */
  pingMs?: number;
  /** How the runner runs one task; by default a fresh ACP agent session. */
  execute?: ExecuteTask;
  /** Folder holding `.specter/config.json`; defaults to the user's home. */
  home?: string;
}

export interface ServerApp {
  app: Hono;
  watcher: PlanWatcher;
  runner: Runner;
  close: () => void;
}

const DRAFT_ID = /^d_[a-z0-9]+$/;
const RUN_ID = /^[A-Za-z0-9_-]+$/;
const APPROVABLE = new Set(['draft', 'interviewing', 'ready-for-review']);

class HttpError extends Error {
  constructor(
    readonly status: 400 | 401 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

function tokenMatches(given: string | undefined, token: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The built UI: dist/web next to the compiled server, or the repo's dist/web in development. */
function findWebDir(): string | undefined {
  for (const rel of ['../../web', '../../dist/web']) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(path.join(dir, 'index.html'))) return dir;
  }
  return undefined;
}

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

const PLACEHOLDER = `<!doctype html><meta charset="utf-8"><title>Specter</title>
<body style="font-family:system-ui;background:#111;color:#ddd;padding:2rem">
<h1>Specter</h1><p>The server is running, but the web UI hasn't been built. Run <code>npm run build</code>.</p>`;

/**
 * The HTTP app: REST endpoints for plans, drafts, questions, comments, approval,
 * progress, runs and transcripts; one SSE stream of live changes; and the UI pages.
 * Everything except static assets needs the per-server token.
 */
export function createApp(opts: AppOptions): ServerApp {
  const { root, token } = opts;
  const watcher = opts.watcher ?? new PlanWatcher(root);
  const runner = new Runner({
    root,
    execute: opts.execute,
    home: opts.home,
    onEvent: (e) => watcher.publish(e),
  });
  const started = Promise.all([opts.watcher ? undefined : watcher.start(), runner.start()]);
  // The UI comes from opts.webDir, the standalone binary's embedded files, or dist/web.
  const webDir = opts.webDir ?? (embeddedFile('web/index.html') ? undefined : findWebDir());
  const embedded = !opts.webDir && !webDir;
  const pingMs = opts.pingMs ?? 15_000;
  const app = new Hono();
  // The built UI is read once and served from memory.
  const files = new Map<string, Promise<Buffer | undefined>>();
  /** A UI file by its path under the web folder, like "index.html" or "assets/x.js". */
  const webFile = (rel: string) => {
    if (!files.has(rel))
      files.set(
        rel,
        embedded
          ? Promise.resolve(embeddedFile(`web/${rel}`))
          : readFile(path.join(webDir!, rel)).catch(() => undefined),
      );
    return files.get(rel)!;
  };
  const hasWeb = embedded ? !!embeddedFile('web/index.html') : !!webDir;

  app.onError((err, c) => {
    if (err instanceof HttpError || err instanceof RunError)
      return c.json({ error: err.message }, err.status);
    if (err instanceof DraftError || err instanceof QuestionError)
      return c.json({ error: err.message }, 400);
    if (err instanceof SyntaxError) return c.json({ error: 'request body is not valid JSON' }, 400);
    return c.json({ error: err.message }, 500);
  });

  // Built JS/CSS carry no data, and browsers fetch them without the token.
  app.get('/assets/*', async (c) => {
    if (!hasWeb) return c.notFound();
    const rel = c.req.path.slice(1);
    // Only plain names directly in assets/: no "..", backslashes or nested folders.
    if (!/^assets\/[\w.-]+$/.test(rel) || rel.includes('..')) return c.notFound();
    const body = await webFile(rel);
    if (!body) return c.notFound();
    return c.body(new Uint8Array(body), 200, {
      'content-type': MIME[path.extname(rel)] ?? 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
    });
  });

  app.use('*', async (c, next) => {
    const given = c.req.query('t') ?? c.req.header('x-specter-token');
    if (!tokenMatches(given, token)) {
      return c.req.path.startsWith('/api/')
        ? c.json({ error: 'missing or wrong token: use the URL printed by "specter open"' }, 401)
        : c.html(
            '<!doctype html><meta charset="utf-8"><title>Specter</title><p>This link is missing its access token. Run <code>specter open</code> to get a working link.</p>',
            401,
          );
    }
    await started;
    await next();
  });

  app.get('/api/health', (c) =>
    c.json({ ok: true, version: VERSION, root: path.resolve(root), pid: process.pid }),
  );

  // ---- plans
  app.get('/api/plans', async (c) => c.json({ plans: await listPlans(root) }));

  const slugOf = (c: Context) => {
    const slug = c.req.param('slug') ?? '';
    if (!planDirForSlug(root, slug)) throw new HttpError(404, `no plan "${slug}"`);
    return slug;
  };
  const snapshotOf = async (c: Context) => {
    const slug = slugOf(c);
    const snap = await watcher.getPlan(slug);
    if (!snap) throw new HttpError(404, `no plan "${slug}"`);
    return snap;
  };

  app.get('/api/plans/:slug', async (c) => {
    const snap = await snapshotOf(c);
    const { slug } = snap;
    return c.json({
      ...snap,
      progress: await getProgress(root, slug),
      questions: await getQuestions(root, slug),
      listening: watcher.getListening().plans.includes(slug),
      unread: await unreadCount(root, slug),
    });
  });

  app.post('/api/plans/:slug/approve', async (c) => {
    const snap = await snapshotOf(c);
    if (!snap.ok) throw new HttpError(409, 'the plan has validation errors; fix them first');
    const file = path.join(planDirForSlug(root, snap.slug)!, 'plan.json');
    const updated = await updateJson<Record<string, unknown>>(file, {}, (json) => {
      if (!APPROVABLE.has(String(json.status)))
        throw new HttpError(409, `the plan is already ${String(json.status)}`);
      return { ...json, status: 'approved', updatedAt: new Date().toISOString() };
    });
    await watcher.refresh();
    return c.json({ status: updated.status });
  });

  app.get('/api/plans/:slug/progress', async (c) =>
    c.json(await getProgress(root, (await snapshotOf(c)).slug)),
  );

  // ---- questions
  app.get('/api/plans/:slug/questions', async (c) =>
    c.json(await getQuestions(root, (await snapshotOf(c)).slug)),
  );

  app.post('/api/plans/:slug/questions/:id', async (c) => {
    const { slug } = await snapshotOf(c);
    const body = await c.req.json<{ action?: string; answer?: string }>();
    const id = c.req.param('id');
    let question;
    switch (body.action) {
      case 'answer':
        if (typeof body.answer !== 'string') throw new HttpError(400, 'answer is required');
        question = await respondToQuestion(root, slug, id, {
          status: 'answered',
          answer: body.answer,
        });
        break;
      case 'skip':
        question = await respondToQuestion(root, slug, id, { status: 'skipped' });
        break;
      case 'finish':
        question = await respondToQuestion(root, slug, id, { status: 'finished' });
        break;
      default:
        throw new HttpError(400, 'action must be "answer", "skip" or "finish"');
    }
    return c.json({ question });
  });

  // ---- comments
  app.post('/api/plans/:slug/comments', async (c) => {
    const { slug } = await snapshotOf(c);
    const body = await c.req.json<{ target?: string; text?: string }>();
    if (typeof body.text !== 'string' || !body.text.trim())
      throw new HttpError(400, 'text is required');
    const comment = await addComment(root, slug, { target: body.target, text: body.text });
    return c.json({ comment, listening: watcher.getListening().plans.includes(slug) }, 201);
  });

  // ---- agents, runs and transcripts
  app.get('/api/agents', async (c) => {
    const config = await loadConfig(root, { home: opts.home });
    const agents = listAgents(config).map((a) => ({
      name: a.name,
      label: a.label,
      builtIn: a.builtIn,
      command: a.command,
      installed: agentInstalled(a, root),
      installCommand: a.installCommand,
      installHelp: a.installHelp,
    }));
    return c.json({ agents, defaultAgent: defaultAgentName(config, root) });
  });

  app.get('/api/plans/:slug/runs', async (c) => {
    const { slug } = await snapshotOf(c);
    return c.json({ runs: await runner.listRuns(slug) });
  });

  app.post('/api/plans/:slug/runs', async (c) => {
    const { slug } = await snapshotOf(c);
    const body = await c.req.json<{ taskIds?: unknown; agent?: unknown }>();
    if (!Array.isArray(body.taskIds) || !body.taskIds.every((t) => typeof t === 'string'))
      throw new HttpError(400, 'taskIds must be a list of task IDs');
    if (body.agent !== undefined && typeof body.agent !== 'string')
      throw new HttpError(400, 'agent must be a string');
    const run = await runner.startRun(slug, { taskIds: body.taskIds, agent: body.agent });
    return c.json({ run }, 201);
  });

  const runIdOf = (c: Context) => {
    const runId = c.req.param('runId') ?? '';
    if (!RUN_ID.test(runId)) throw new HttpError(404, `no run "${runId}"`);
    return runId;
  };

  app.get('/api/plans/:slug/runs/:runId', async (c) => {
    const { slug } = await snapshotOf(c);
    return c.json(await runner.getRun(slug, runIdOf(c)));
  });

  app.post('/api/plans/:slug/runs/:runId/:action', async (c) => {
    const { slug } = await snapshotOf(c);
    const runId = runIdOf(c);
    const body = await c.req.json<{ taskId?: unknown }>().catch(() => ({}) as { taskId?: unknown });
    const taskId = typeof body.taskId === 'string' ? body.taskId : undefined;
    let run;
    switch (c.req.param('action')) {
      case 'retry':
        run = await runner.retry(slug, runId, taskId);
        break;
      case 'skip':
        if (!taskId) throw new HttpError(400, 'taskId is required');
        run = await runner.skip(slug, runId, taskId);
        break;
      case 'cancel':
        run = await runner.cancel(slug, runId);
        break;
      case 'resume':
        run = await runner.resume(slug, runId);
        break;
      default:
        throw new HttpError(404, `no run action "${c.req.param('action')}"`);
    }
    return c.json({ run });
  });

  app.get('/api/plans/:slug/transcripts/:taskId/:attempt', async (c) => {
    const { slug } = await snapshotOf(c);
    const taskId = c.req.param('taskId');
    const attempt = Number(c.req.param('attempt'));
    if (!TASK_ID_PATTERN.test(taskId) || !Number.isInteger(attempt) || attempt < 1)
      throw new HttpError(404, 'no such transcript');
    return c.json({
      events: await readJsonl(planState.transcript(root, slug, taskId, attempt)),
    });
  });

  // ---- task review cards
  const taskReviewOf = async (c: Context) => {
    const { slug } = await snapshotOf(c);
    const taskId = c.req.param('taskId') ?? '';
    const attempt = Number(c.req.param('attempt'));
    const review =
      TASK_ID_PATTERN.test(taskId) && Number.isInteger(attempt) && attempt >= 1
        ? await getTaskReview(root, slug, taskId, attempt)
        : null;
    if (!review) throw new HttpError(404, `no review of ${taskId} attempt ${attempt}`);
    return { slug, taskId, attempt, review };
  };

  app.get('/api/plans/:slug/tasks/:taskId/reviews/:attempt', async (c) => {
    const { review } = await taskReviewOf(c);
    return c.json({ review });
  });

  app.get('/api/plans/:slug/tasks/:taskId/reviews/:attempt/diff', async (c) => {
    const { review } = await taskReviewOf(c);
    const file = c.req.query('file') ?? '';
    const out = await taskFileDiff(root, review, file);
    if (!out) throw new HttpError(404, `"${file}" is not one of this attempt's files`);
    return c.json(out);
  });

  app.post('/api/plans/:slug/tasks/:taskId/reviews/:attempt/undo', async (c) => {
    const { slug, taskId, attempt } = await taskReviewOf(c);
    return c.json({ review: await runner.undo(slug, taskId, attempt) });
  });

  // ---- drafts (start page)
  app.post('/api/drafts', async (c) => {
    const body = await c.req.json<{ description?: string }>().catch(() => ({}));
    const { draft, reused } = await createDraft(root, {
      description: (body as { description?: string }).description,
    });
    return c.json({ draft, reused }, 201);
  });

  const draftOf = async (c: Context) => {
    const id = c.req.param('id') ?? '';
    const draft = DRAFT_ID.test(id) ? await getDraft(root, id) : undefined;
    if (!draft) throw new HttpError(404, `no draft "${id}"`);
    return draft;
  };

  app.get('/api/drafts/:id', async (c) => {
    const draft = await draftOf(c);
    return c.json({ draft, listening: watcher.getListening().drafts.includes(draft.id) });
  });

  app.post('/api/drafts/:id/submit', async (c) => {
    const draft = await draftOf(c);
    const body = await c.req.json<{ answers?: DraftAnswers }>();
    if (!body.answers || typeof body.answers !== 'object')
      throw new HttpError(400, 'answers are required');
    const saved = await submitDraft(root, draft.id, body.answers);
    return c.json({ draft: saved, listening: watcher.getListening().drafts.includes(draft.id) });
  });

  // ---- live updates
  app.get('/api/events', (c) =>
    streamSSE(c, async (stream) => {
      let seq = 0;
      const queue: WatchEvent[] = [];
      let wake: (() => void) | undefined;
      const off = watcher.subscribe((e) => {
        queue.push(e);
        wake?.();
      });
      stream.onAbort(() => {
        off();
        wake?.();
      });
      await stream.writeSSE({
        event: 'hello',
        data: JSON.stringify({ version: VERSION, listening: watcher.getListening() }),
      });
      while (!stream.aborted) {
        if (!queue.length) {
          await new Promise<void>((r) => {
            wake = r;
            setTimeout(r, pingMs).unref();
          });
          wake = undefined;
          if (!queue.length && !stream.aborted) {
            await stream.writeSSE({ event: 'ping', data: '{}' });
            continue;
          }
        }
        for (const e of queue.splice(0)) {
          // Per-plan events carry the plan's slug, so the page knows which plan changed.
          const data = 'slug' in e ? { ...e.data, slug: e.slug } : e.data;
          await stream.writeSSE({ event: e.type, data: JSON.stringify(data), id: String(++seq) });
        }
      }
      off();
    }),
  );

  app.all('/api/*', (c) => c.json({ error: `no endpoint ${c.req.method} ${c.req.path}` }, 404));

  // ---- pages: the single-page app handles /, /plans/:slug and /start/:draftId
  app.get('*', async (c) => {
    const html = hasWeb ? await webFile('index.html') : undefined;
    // Pages carry the token in their URL, so they must not be cached or sent as a referrer.
    return c.html(html ? html.toString('utf8') : PLACEHOLDER, 200, {
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    });
  });

  return {
    app,
    watcher,
    runner,
    close: () => {
      runner.close();
      watcher.close();
    },
  };
}
