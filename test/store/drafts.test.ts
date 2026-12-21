import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createDraft,
  getDraft,
  submitDraft,
  waitForDraft,
  type DraftAnswers,
} from '../../src/store/index.js';
import { tempRepo } from '../helpers/tmp.js';

const root = await tempRepo();
const answers: DraftAnswers = {
  type: 'feature',
  title: 'Dark mode',
  requirements: 'add dark mode',
  involvement: 'key',
  maxQuestions: 5,
};

describe('drafts', () => {
  it('creates an open draft with the description prefilled', async () => {
    const { draft, reused } = await createDraft(root, { description: '  add dark mode ' });
    expect(reused).toBe(false);
    expect(draft).toMatchObject({ status: 'open', description: 'add dark mode' });
    expect(await getDraft(root, draft.id)).toEqual(draft);
  });

  it("keeps the state folder out of the user's git status", async () => {
    await createDraft(root);
    const ignore = path.join(root, '.plans', '.specter', '.gitignore');
    expect(await readFile(ignore, 'utf8')).toBe('*\n');
  });

  it('wait returns the answers within 1 second of submission and marks the draft consumed', async () => {
    const { draft } = await createDraft(root);
    const waiting = waitForDraft(root, draft.id, 10_000);
    await new Promise((r) => setTimeout(r, 300));
    const submittedAt = Date.now();
    await submitDraft(root, draft.id, answers);
    const got = await waiting;
    expect(Date.now() - submittedAt).toBeLessThan(1000);
    expect(got).toMatchObject({ status: 'consumed', answers });
  });

  it('wait returns undefined on timeout', async () => {
    const { draft } = await createDraft(root);
    const start = Date.now();
    expect(await waitForDraft(root, draft.id, 300)).toBeUndefined();
    expect(Date.now() - start).toBeGreaterThanOrEqual(280);
  });

  it('new returns a draft submitted from the Make plan button instead of creating one', async () => {
    const repo = await tempRepo();
    const { draft } = await createDraft(repo);
    await submitDraft(repo, draft.id, answers);
    const again = await createDraft(repo, { description: 'ignored' });
    expect(again).toMatchObject({ reused: true, draft: { id: draft.id, status: 'submitted' } });
    await waitForDraft(repo, draft.id, 1000);
    expect((await createDraft(repo)).reused).toBe(false);
  });

  it('rejects invalid answers and unknown drafts', async () => {
    const { draft } = await createDraft(root);
    await expect(submitDraft(root, draft.id, { ...answers, maxQuestions: 21 })).rejects.toThrow(
      /0 to 20/,
    );
    await expect(
      submitDraft(root, draft.id, { ...answers, involvement: 'some' as never }),
    ).rejects.toThrow(/involvement/);
    await expect(submitDraft(root, draft.id, { ...answers, requirements: ' ' })).rejects.toThrow(
      /requirements/,
    );
    await expect(submitDraft(root, 'd_nope', answers)).rejects.toThrow(/not found/);
    await expect(waitForDraft(root, 'd_nope', 10)).rejects.toThrow(/not found/);
  });
});
