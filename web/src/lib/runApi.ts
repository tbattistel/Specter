import type { TranscriptEntry } from '../../../src/acp/client.js';
import type { RunRecord } from '../../../src/runner/index.js';
import type { TaskReview } from '../../../src/runner/review.js';
import { api } from './api.js';

export type { RunRecord, TaskReview, TranscriptEntry };

export interface AgentInfo {
  name: string;
  label?: string;
  builtIn: boolean;
  /** The command the agent starts with. */
  command: string;
  /** Whether that command was found on the server's PATH just now. */
  installed: boolean;
  /** A command that installs the agent. */
  installCommand?: string;
  /** How to install it when there's no single command. */
  installHelp?: string;
  /** A command that signs the agent in; `signIn` runs it. */
  loginCommand?: string;
}

/** One live transcript line, as the `transcript` SSE event sends it. */
export interface TranscriptEvent {
  slug: string;
  runId: string;
  taskId: string;
  attempt: number;
  entry: TranscriptEntry;
}

const plan = (slug: string) => `/api/plans/${encodeURIComponent(slug)}`;

export const getAgents = () => api<{ agents: AgentInfo[]; defaultAgent?: string }>('/api/agents');

/** Run the agent's login command; resolves once the person has signed in. */
export const signIn = (agent: string) =>
  api<{ ok: true }>(`/api/agents/${encodeURIComponent(agent)}/login`, { body: {} });

export const listRuns = (slug: string) =>
  api<{ runs: RunRecord[] }>(`${plan(slug)}/runs`).then((r) => r.runs);

export const startRun = (slug: string, taskIds: string[], agent?: string) =>
  api<{ run: RunRecord }>(`${plan(slug)}/runs`, { body: { taskIds, agent } }).then((r) => r.run);

export type RunAction = 'retry' | 'skip' | 'cancel' | 'resume';

export const runAction = (slug: string, runId: string, action: RunAction, taskId?: string) =>
  api<{ run: RunRecord }>(`${plan(slug)}/runs/${encodeURIComponent(runId)}/${action}`, {
    body: taskId ? { taskId } : {},
  }).then((r) => r.run);

export const getTranscript = (slug: string, taskId: string, attempt: number) =>
  api<{ events: TranscriptEntry[] }>(
    `${plan(slug)}/transcripts/${encodeURIComponent(taskId)}/${attempt}`,
  ).then((r) => r.events);

const review = (slug: string, taskId: string, attempt: number) =>
  `${plan(slug)}/tasks/${encodeURIComponent(taskId)}/reviews/${attempt}`;

export const getTaskReview = (slug: string, taskId: string, attempt: number) =>
  api<{ review: TaskReview }>(review(slug, taskId, attempt)).then((r) => r.review);

export const getTaskDiff = (slug: string, taskId: string, attempt: number, file: string) =>
  api<{ diff: string; truncated: boolean }>(
    `${review(slug, taskId, attempt)}/diff?file=${encodeURIComponent(file)}`,
  );

export const undoTask = (slug: string, taskId: string, attempt: number) =>
  api<{ review: TaskReview }>(`${review(slug, taskId, attempt)}/undo`, { body: {} }).then(
    (r) => r.review,
  );
