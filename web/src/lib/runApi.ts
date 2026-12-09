import type { TranscriptEntry } from '../../../src/acp/client.js';
import type { RunRecord } from '../../../src/runner/index.js';
import { api } from './api.js';

export type { RunRecord, TranscriptEntry };

export interface AgentInfo {
  name: string;
  label?: string;
  builtIn: boolean;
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
