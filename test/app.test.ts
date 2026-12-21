import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ServerApp } from '../src/server/app.js';
import {
  askQuestion,
  createDraft,
  getQuestions,
  readInbox,
  startListening,
  waitForDraft,
} from '../src/store/index.js';
import { sleep, tempRepo } from './helpers/tmp.js';

const root = await tempRepo();
const TOKEN = 'test-token';
const SLUG = 'feature-dark-mode';
const planDir = path.join(root, '.plans', SLUG);
let server: ServerApp;

beforeAll(async () => {
  await cp(path.resolve('examples', SLUG), planDir, { recursive: true });
  server = createApp({ root, token: TOKEN, pingMs: 60_000 });
  await server.watcher.start();
});
afterAll(() => server.close());

const req = (p: string, init: RequestInit = {}) =>
  server.app.request(`${p}${p.includes('?') ? '&' : '?'}t=${TOKEN}`, init);
const post = (p: string, body: unknown) =>
  req(p, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Read SSE events from the stream until `until` matches one (or the time runs out). */
async function collectEvents(
  res: Response,
  until: (e: { event: string; data: unknown }) => boolean,
  timeoutMs = 3000,
): Promise<{ event: string; data: unknown; at: number }[]> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const events: { event: string; data: unknown; at: number }[] = [];
  let buf = '';
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const chunk = await Promise.race([
      reader.read(),
      sleep(deadline - Date.now()).then(() => undefined),
    ]);
    if (!chunk || chunk.done) break;
    buf += decoder.decode(chunk.value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';
      const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? 'null') as unknown;
      const e = { event, data, at: Date.now() };
      events.push(e);
      if (until(e)) {
        await reader.cancel();
        return events;
      }
    }
  }
  await reader.cancel();
  return events;
}

describe('token', () => {
  it('rejects API requests and pages without the token', async () => {
    expect((await server.app.request('/api/health')).status).toBe(401);
    expect((await server.app.request('/api/plans?t=wrong')).status).toBe(401);
    expect((await server.app.request('/plans/x')).status).toBe(401);
    const ok = await server.app.request('/api/health', { headers: { 'x-specter-token': TOKEN } });
    expect(ok.status).toBe(200);
  });

  it('serves pages with the token', async () => {
    const res = await req('/plans/feature-dark-mode');
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/<html|<!doctype/i);
  });
});

describe('plans API', () => {
  it('lists plans and returns one plan with its state', async () => {
    const list = (await (await req('/api/plans')).json()) as { plans: { slug: string }[] };
    expect(list.plans.map((p) => p.slug)).toEqual([SLUG]);

    const res = await req(`/api/plans/${SLUG}`);
    const body = (await res.json()) as Record<string, unknown> & {
      plan: { json: { title: string }; requirementIds: string[] };
    };
    expect(body).toMatchObject({ slug: SLUG, ok: true, stale: false, listening: false, unread: 0 });
    expect(body.plan.json.title).toBe('Dark mode for the settings page');
    expect(body.plan.requirementIds).toContain('R1.1');
  });

  it('404s for unknown plans and unsafe slugs', async () => {
    expect((await req('/api/plans/nope')).status).toBe(404);
    expect((await req('/api/plans/..%2F..%2Fetc')).status).toBe(404);
    expect((await req('/api/nothing')).status).toBe(404);
  });

  it('saves comments to the inbox and says whether an agent is listening', async () => {
    const res = await post(`/api/plans/${SLUG}/comments`, {
      target: 'R1.2',
      text: 'Also high contrast',
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ comment: { target: 'R1.2' }, listening: false });
    expect((await post(`/api/plans/${SLUG}/comments`, { text: ' ' })).status).toBe(400);
    const comments = await readInbox(root, SLUG);
    expect(comments.map((c) => c.text)).toEqual(['Also high contrast']);
  });

  it('answers, skips and finishes questions', async () => {
    const { question } = await askQuestion(root, SLUG, { question: 'Which?', options: ['A', 'B'] });
    const res = await post(`/api/plans/${SLUG}/questions/${question.id}`, {
      action: 'answer',
      answer: 'B',
    });
    expect(await res.json()).toMatchObject({ question: { status: 'answered', answer: 'B' } });
    // answering twice is an error
    const again = await post(`/api/plans/${SLUG}/questions/${question.id}`, { action: 'skip' });
    expect(again.status).toBe(400);

    const q2 = (await askQuestion(root, SLUG, { question: 'Next?' })).question;
    await post(`/api/plans/${SLUG}/questions/${q2.id}`, { action: 'finish' });
    expect((await getQuestions(root, SLUG)).current?.status).toBe('finished');
    expect((await post(`/api/plans/${SLUG}/questions/x`, { action: 'nope' })).status).toBe(400);
  });

  it('approves a plan once', async () => {
    const res = await post(`/api/plans/${SLUG}/approve`, {});
    expect(await res.json()).toEqual({ status: 'approved' });
    const json = JSON.parse(await readFile(path.join(planDir, 'plan.json'), 'utf8')) as {
      status: string;
    };
    expect(json.status).toBe('approved');
    expect((await post(`/api/plans/${SLUG}/approve`, {})).status).toBe(409);
  });

  it('returns empty runs and transcripts until the runner writes them', async () => {
    expect(await (await req(`/api/plans/${SLUG}/runs`)).json()).toEqual({ runs: [] });
    expect((await req(`/api/plans/${SLUG}/runs/r1`)).status).toBe(404);
    expect(await (await req(`/api/plans/${SLUG}/transcripts/t-theme-store/1`)).json()).toEqual({
      events: [],
    });
    expect((await req(`/api/plans/${SLUG}/transcripts/bad/1`)).status).toBe(404);
  });
});

describe('drafts API', () => {
  it('creates, reads and submits a draft; wait returns the exact answers', async () => {
    const created = (await (await post('/api/drafts', { description: 'x' })).json()) as {
      draft: { id: string };
    };
    const id = created.draft.id;
    expect(
      ((await (await req(`/api/drafts/${id}`)).json()) as { listening: boolean }).listening,
    ).toBe(false);
    const answers = {
      type: 'bugfix',
      title: 'Crash',
      requirements: 'Crash',
      involvement: 'key',
      maxQuestions: 2,
      bug: { current: 'boom' },
    };
    const waiting = waitForDraft(root, id, 5000);
    const res = await post(`/api/drafts/${id}/submit`, { answers });
    expect(res.status).toBe(200);
    expect((await waiting)?.answers).toEqual(answers);
    expect((await post(`/api/drafts/${id}/submit`, { answers: { type: 'x' } })).status).toBe(400);
    expect((await req('/api/drafts/../x')).status).toBe(404);
  });
});

describe('live updates', () => {
  it('pushes a plan event within 300 ms of saving a file', async () => {
    const res = await req('/api/events');
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    const file = path.join(planDir, 'plan.json');
    const json = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    const pending = collectEvents(
      res,
      (e) =>
        e.event === 'plan' &&
        (e.data as { plan?: { json: { title: string } } }).plan?.json.title === 'Renamed',
    );
    await sleep(100); // let the stream start
    const savedAt = Date.now();
    await writeFile(file, JSON.stringify({ ...json, title: 'Renamed' }, null, 2));
    const events = await pending;
    const hit = events.find((e) => e.event === 'plan');
    expect(events[0]?.event).toBe('hello');
    expect(hit).toBeDefined();
    expect(hit!.at - savedAt).toBeLessThan(300);
  });

  it('reports an invalid file by name and keeps the last valid plan', async () => {
    const res = await req('/api/events');
    const pending = collectEvents(
      res,
      (e) => e.event === 'plan' && !(e.data as { ok: boolean }).ok,
    );
    await sleep(100);
    await writeFile(path.join(planDir, 'plan.json'), '{ "version": 1, "id": ');
    const events = await pending;
    // A valid plan event from the previous write can still arrive first, so pick the
    // invalid one.
    const bad = events.find((e) => e.event === 'plan' && !(e.data as { ok: boolean }).ok)?.data as {
      ok: boolean;
      stale: boolean;
      plan?: { json: { title: string } };
      issues: { file: string }[];
    };
    expect(bad).toMatchObject({ ok: false, stale: true });
    expect(bad.plan?.json.title).toBe('Renamed');
    expect(bad.issues[0]?.file).toBe('plan.json');

    const snap = (await (await req(`/api/plans/${SLUG}`)).json()) as {
      ok: boolean;
      stale: boolean;
    };
    expect(snap).toMatchObject({ ok: false, stale: true });
  });

  it('pushes question, inbox and listening changes', async () => {
    const res = await req('/api/events');
    const seen = new Set<string>();
    const pending = collectEvents(res, (e) => {
      seen.add(e.event);
      return ['questions', 'inbox', 'listening'].every((k) => seen.has(k));
    });
    await sleep(100);
    const stop = await startListening(root, { kind: 'plan', slug: SLUG }, 10_000);
    await askQuestion(root, SLUG, { question: 'Live?' });
    await post(`/api/plans/${SLUG}/comments`, { text: 'hi' });
    const events = await pending;
    await stop();
    const listening = events.find((e) => e.event === 'listening')?.data as { plans: string[] };
    expect(listening.plans).toEqual([SLUG]);
    expect(events.find((e) => e.event === 'inbox')?.data).toEqual({ unread: 1, slug: SLUG });
  });

  it('pushes draft events', async () => {
    const { draft } = await createDraft(root);
    const res = await req('/api/events');
    const pending = collectEvents(
      res,
      (e) => e.event === 'draft' && (e.data as { status: string }).status === 'submitted',
    );
    await sleep(100);
    await post(`/api/drafts/${draft.id}/submit`, {
      answers: {
        type: 'feature',
        title: 't',
        requirements: 'd',
        involvement: 'delegate',
        maxQuestions: 0,
      },
    });
    const events = await pending;
    expect(events.at(-1)?.data).toMatchObject({
      id: draft.id,
      status: 'submitted',
    });
  });
});
