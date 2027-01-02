import type { TranscriptEntry } from '../../../src/acp/client.js';
import type { PlanTask } from '../../../src/plan/types.js';
import type { Progress, TaskReviewSummary, TaskRunStatus } from '../../../src/store/progress.js';
import type { RunRecord } from '../../../src/runner/index.js';

const FINISHED = new Set<TaskRunStatus>(['succeeded', 'skipped']);

export const statusOf = (progress: Progress, id: string): TaskRunStatus =>
  progress.tasks[id]?.status ?? 'pending';

/** The newest run, which is the one the page shows. */
export function latestRun(runs: RunRecord[]): RunRecord | undefined {
  return runs.reduce<RunRecord | undefined>(
    (a, r) => (!a || r.createdAt >= a.createdAt ? r : a),
    undefined,
  );
}

/** Tasks still to do: everything not succeeded or skipped. */
export function defaultSelection(tasks: PlanTask[], progress: Progress): string[] {
  return tasks.filter((t) => !FINISHED.has(statusOf(progress, t.id))).map((t) => t.id);
}

/**
 * Tick or untick a task. Ticking also ticks the unfinished tasks it depends on; unticking
 * also unticks the tasks that depend on it. The server needs every unfinished dependency
 * in the same run.
 */
export function toggleTask(
  tasks: PlanTask[],
  progress: Progress,
  selected: string[],
  id: string,
  on: boolean,
): string[] {
  const out = new Set(selected);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    if (on) {
      if (out.has(cur) && cur !== id) continue;
      out.add(cur);
      for (const d of byId.get(cur)?.dependsOn ?? [])
        if (byId.has(d) && !FINISHED.has(statusOf(progress, d)) && !out.has(d)) stack.push(d);
    } else {
      if (!out.has(cur)) continue;
      out.delete(cur);
      for (const t of tasks) if (t.dependsOn.includes(cur) && out.has(t.id)) stack.push(t.id);
    }
  }
  return tasks.map((t) => t.id).filter((t) => out.has(t));
}

/** What a failed task's Retry and Skip buttons do. */
export interface TaskControls {
  /** `run`: retry inside the stopped run; `new`: start a new run of this task. */
  retry?: 'run' | 'new';
  skip: boolean;
}

export function taskControls(
  run: RunRecord | undefined,
  progress: Progress,
  taskId: string,
): TaskControls {
  if (statusOf(progress, taskId) !== 'failed') return { skip: false };
  if (run?.status === 'running') return { skip: false };
  const inRun = run?.tasks.find((t) => t.id === taskId);
  if (run && (run.status === 'paused' || run.status === 'cancelled') && inRun?.status === 'failed')
    return { retry: 'run', skip: true };
  return { retry: 'new', skip: false };
}

/** Run controls the task list shows once the interview is over. */
export interface TaskRunUi {
  /** Checkboxes are enabled (no run is going). */
  selectable: boolean;
  selected: string[];
  busy: boolean;
  ontoggle: (id: string, on: boolean) => void;
  controls: (id: string) => TaskControls;
  /** The agent to sign in to, when that's why the task failed. */
  signIn: (id: string) => { agent: string; label: string } | undefined;
  onretry: (id: string) => void;
  onskip: (id: string) => void;
  ontranscript: (id: string) => void;
}

/** One block of the transcript drawer. */
export type TranscriptItem =
  | { kind: 'start'; agent: string; prompt: string }
  | { kind: 'message'; text: string }
  | { kind: 'thought'; text: string }
  | { kind: 'tool'; id: string; title: string; status: string }
  | { kind: 'permission'; title: string; decision: string }
  | { kind: 'stderr'; text: string }
  | { kind: 'end'; outcome: string; error?: string; summary?: string };

function toolTitle(toolCall: unknown): string {
  const t = toolCall as { title?: unknown } | undefined;
  return typeof t?.title === 'string' && t.title ? t.title : 'a tool';
}

/**
 * Turn raw transcript entries into readable blocks: message chunks joined, tool calls
 * updated in place, stderr lines merged.
 */
export function transcriptItems(entries: TranscriptEntry[]): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const tools = new Map<string, Extract<TranscriptItem, { kind: 'tool' }>>();
  const last = () => items[items.length - 1];
  for (const e of entries) {
    switch (e.type) {
      case 'start':
        items.push({ kind: 'start', agent: e.agent, prompt: e.prompt });
        break;
      case 'update': {
        const u = e.update;
        if (
          u.sessionUpdate === 'agent_message_chunk' ||
          u.sessionUpdate === 'agent_thought_chunk'
        ) {
          const kind = u.sessionUpdate === 'agent_message_chunk' ? 'message' : 'thought';
          const text = u.content.type === 'text' ? u.content.text : '';
          const prev = last();
          if (prev?.kind === kind) prev.text += text;
          else items.push({ kind, text });
        } else if (u.sessionUpdate === 'tool_call') {
          const item = {
            kind: 'tool' as const,
            id: u.toolCallId,
            title: u.title || 'tool call',
            status: u.status ?? 'pending',
          };
          tools.set(u.toolCallId, item);
          items.push(item);
        } else if (u.sessionUpdate === 'tool_call_update') {
          const item = tools.get(u.toolCallId);
          if (item) {
            if (u.status) item.status = u.status;
            if (u.title) item.title = u.title;
          }
        }
        break;
      }
      case 'permission':
        items.push({
          kind: 'permission',
          title: toolTitle(e.toolCall),
          decision: e.decision === 'allow' ? 'allowed' : 'rejected',
        });
        break;
      case 'stderr': {
        const prev = last();
        if (prev?.kind === 'stderr') prev.text += e.text;
        else items.push({ kind: 'stderr', text: e.text });
        break;
      }
      case 'end':
        items.push({
          kind: 'end',
          outcome: e.outcome,
          error: e.error,
          summary: e.reported?.summary,
        });
        break;
    }
  }
  return items;
}

/** Live transcript entries can race the first fetch; this drops the repeats. */
export function mergeEntries(have: TranscriptEntry[], add: TranscriptEntry[]): TranscriptEntry[] {
  const seen = new Set(have.map((e) => JSON.stringify(e)));
  const out = [...have];
  for (const e of add) {
    const k = JSON.stringify(e);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  return out;
}

/** The review card's label: never "approved", at best "Low risk". */
export function reviewLabel(
  s: TaskReviewSummary,
): { text: string; tone: 'warn' | 'muted' | 'plain' } | undefined {
  if (s.unavailable) return undefined;
  if (s.undone) return { text: 'Undone', tone: 'plain' };
  if (s.level === 'needs-human') return { text: 'Needs a look', tone: 'warn' };
  return { text: 'Low risk', tone: 'muted' };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One line under the label: files, lines and flags. */
export function reviewLine(s: TaskReviewSummary): string {
  if (s.unavailable) return `No review card: ${s.unavailable}`;
  if (!s.files) return 'No files changed';
  const parts = [plural(s.files, 'file'), `+${s.added} −${s.removed}`];
  if (s.flags) parts.push(plural(s.flags, 'flag'));
  return parts.join(' · ');
}

/** Tasks that depend on `taskId` and have run since, named in the undo confirmation. */
export function laterDependents(tasks: PlanTask[], progress: Progress, taskId: string): string[] {
  return tasks
    .filter((t) => t.dependsOn.includes(taskId) && (progress.tasks[t.id]?.attempts ?? 0) > 0)
    .map((t) => t.title);
}
