import { describe, expect, it } from 'vitest';
import {
  askQuestion,
  getQuestions,
  respondToQuestion,
  waitForResponse,
} from '../../src/store/index.js';
import { sleep, tempRepo } from '../helpers/tmp.js';

const root = await tempRepo();
let n = 0;
const plan = () => `plan-${n++}`;

describe('questions', () => {
  it('returns the answer within 1 second and marks it delivered', async () => {
    const slug = plan();
    const { question } = await askQuestion(root, slug, {
      question: 'Who uses this?',
      options: ['Admins', 'Everyone'],
    });
    const waiting = waitForResponse(root, slug, question.id, 10_000);
    await sleep(300);
    const t = Date.now();
    await respondToQuestion(root, slug, question.id, { status: 'answered', answer: 'Admins' });
    const got = await waiting;
    expect(Date.now() - t).toBeLessThan(1000);
    expect(got).toMatchObject({ status: 'answered', answer: 'Admins', delivered: true });
  });

  it('re-asking after a timeout re-attaches to the same open question', async () => {
    const slug = plan();
    const first = await askQuestion(root, slug, { question: 'Scope?' });
    expect(await waitForResponse(root, slug, first.question.id, 200)).toBeUndefined();
    const second = await askQuestion(root, slug, { question: '  Scope? ' });
    expect(second).toMatchObject({ reattached: true, question: { id: first.question.id } });
    expect((await getQuestions(root, slug)).history).toEqual([]);
  });

  it('an answer given between two ask calls is not lost', async () => {
    const slug = plan();
    const first = await askQuestion(root, slug, { question: 'Deadline?' });
    expect(await waitForResponse(root, slug, first.question.id, 100)).toBeUndefined();
    await respondToQuestion(root, slug, first.question.id, {
      status: 'answered',
      answer: 'Friday',
    });
    const again = await askQuestion(root, slug, { question: 'Deadline?' });
    expect(again.reattached).toBe(true);
    expect(await waitForResponse(root, slug, again.question.id, 100)).toMatchObject({
      answer: 'Friday',
    });
    // Once delivered, the same text starts a new question.
    expect((await askQuestion(root, slug, { question: 'Deadline?' })).reattached).toBe(false);
  });

  it('skip and finish early are returned as statuses', async () => {
    const slug = plan();
    const a = await askQuestion(root, slug, { question: 'A?' });
    await respondToQuestion(root, slug, a.question.id, { status: 'skipped' });
    expect(await waitForResponse(root, slug, a.question.id, 100)).toMatchObject({
      status: 'skipped',
    });
    const b = await askQuestion(root, slug, { question: 'B?' });
    await respondToQuestion(root, slug, b.question.id, { status: 'finished' });
    expect(await waitForResponse(root, slug, b.question.id, 100)).toMatchObject({
      status: 'finished',
    });
    expect((await getQuestions(root, slug)).history.map((q) => q.question)).toEqual(['A?']);
  });

  it('asking a different question supersedes an open one', async () => {
    const slug = plan();
    const a = await askQuestion(root, slug, { question: 'Old?' });
    const waiting = waitForResponse(root, slug, a.question.id, 5000);
    await askQuestion(root, slug, { question: 'New?' });
    expect(await waiting).toMatchObject({ status: 'superseded' });
    await expect(
      respondToQuestion(root, slug, a.question.id, { status: 'answered', answer: 'x' }),
    ).rejects.toThrow(/no longer open/);
  });

  it('validates input', async () => {
    const slug = plan();
    await expect(askQuestion(root, slug, { question: ' ' })).rejects.toThrow(/required/);
    await expect(
      askQuestion(root, slug, { question: 'Q?', options: ['1', '2', '3', '4', '5'] }),
    ).rejects.toThrow(/at most 4/);
    const q = await askQuestion(root, slug, { question: 'Q?' });
    await respondToQuestion(root, slug, q.question.id, { status: 'skipped' });
    await expect(
      respondToQuestion(root, slug, q.question.id, { status: 'skipped' }),
    ).rejects.toThrow(/already skipped/);
  });
});
