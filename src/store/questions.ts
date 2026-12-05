import { newId, poll, readJson, updateJson } from './fsutil.js';
import { planState } from './paths.js';

/**
 * - open: shown on the page, waiting for the user
 * - answered: the user picked or typed an answer
 * - skipped: the user wants a different question
 * - finished: the user ended the interview early
 * - superseded: the agent asked a different question before this one was answered
 */
export type QuestionStatus = 'open' | 'answered' | 'skipped' | 'finished' | 'superseded';

export interface Question {
  id: string;
  question: string;
  /** 2–4 suggested answers shown as buttons. */
  options: string[];
  status: QuestionStatus;
  askedAt: string;
  answer?: string;
  respondedAt?: string;
  /** True once `specter ask` has returned the response to the agent. */
  delivered: boolean;
}

export interface QuestionsState {
  /** The question on the page now (or the last one, once delivered). */
  current?: Question;
  /** Earlier questions, oldest first. */
  history: Question[];
}

const EMPTY: QuestionsState = { history: [] };

export class QuestionError extends Error {}

export function getQuestions(root: string, slug: string): Promise<QuestionsState> {
  return readJson(planState.questions(root, slug), EMPTY);
}

const same = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');

/**
 * Put a question on the plan page. If the same question is already open (or was answered
 * but the answer hasn't reached the agent yet), re-attach to it instead of creating a new
 * one, so an `ask` that timed out can simply be run again without losing an answer.
 */
export async function askQuestion(
  root: string,
  slug: string,
  input: { question: string; options?: string[] },
): Promise<{ question: Question; reattached: boolean }> {
  const text = input.question.trim();
  if (!text) throw new QuestionError('question text is required');
  const options = (input.options ?? []).map((o) => o.trim()).filter(Boolean);
  if (options.length > 4) throw new QuestionError('at most 4 suggested answers are allowed');

  let result!: { question: Question; reattached: boolean };
  await updateJson(planState.questions(root, slug), EMPTY, (state) => {
    const cur = state.current;
    if (cur && !cur.delivered && same(cur.question, text)) {
      result = { question: cur, reattached: true };
      return state;
    }
    const history = [...state.history];
    if (cur) history.push(cur.status === 'open' ? { ...cur, status: 'superseded' } : cur);
    const question: Question = {
      id: newId('q'),
      question: text,
      options,
      status: 'open',
      askedAt: new Date().toISOString(),
      delivered: false,
    };
    result = { question, reattached: false };
    return { current: question, history };
  });
  return result;
}

/** Record the user's response from the page. Called by the server. */
export async function respondToQuestion(
  root: string,
  slug: string,
  questionId: string,
  response: { status: 'answered'; answer: string } | { status: 'skipped' | 'finished' },
): Promise<Question> {
  if (response.status === 'answered' && !response.answer.trim()) {
    throw new QuestionError('answer is empty');
  }
  let updated!: Question;
  await updateJson(planState.questions(root, slug), EMPTY, (state) => {
    const cur = state.current;
    if (!cur || cur.id !== questionId) {
      throw new QuestionError(`question ${questionId} is no longer open`);
    }
    if (cur.status !== 'open')
      throw new QuestionError(`question ${questionId} was already ${cur.status}`);
    updated = {
      ...cur,
      status: response.status,
      ...(response.status === 'answered' ? { answer: response.answer.trim() } : {}),
      respondedAt: new Date().toISOString(),
    };
    return { ...state, current: updated };
  });
  return updated;
}

/**
 * Block until the question gets a response, then mark it delivered and return it.
 * Returns undefined on timeout; the question stays open on the page.
 */
export async function waitForResponse(
  root: string,
  slug: string,
  questionId: string,
  timeoutMs: number,
): Promise<Question | undefined> {
  const file = planState.questions(root, slug);
  const done = await poll(
    async () => {
      const { current, history } = await getQuestions(root, slug);
      if (current?.id === questionId) return current.status === 'open' ? undefined : current;
      return history.find((q) => q.id === questionId) ?? ({ status: 'superseded' } as Question);
    },
    { timeoutMs },
  );
  if (!done || done.status === 'superseded' || done.delivered) return done;
  let delivered = done;
  await updateJson(file, EMPTY, (state) => {
    if (state.current?.id !== questionId) return state;
    delivered = { ...state.current, delivered: true };
    return { ...state, current: delivered };
  });
  return delivered;
}
