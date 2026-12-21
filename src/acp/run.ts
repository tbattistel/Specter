import { loadPlan } from '../plan/load.js';
import { findRepoRules, type RuleFile } from '../rules/index.js';
import { planState, resolvePlan } from '../store/paths.js';
import { runAgentTask, type RunTaskOptions, type RunTaskResult } from './client.js';
import { DEFAULT_TIMEOUT_SECONDS, loadConfig, resolveAgent } from './config.js';
import { buildTaskPrompt } from './prompt.js';

export interface RunPlanTaskOptions {
  root: string;
  /** Plan slug or folder. */
  plan: string;
  taskId: string;
  /** 1-based attempt number; names the transcript file. */
  attempt: number;
  /** Agent name; defaults to the configured default agent. */
  agent?: string;
  /** Overrides the configured timeout. */
  timeoutMs?: number;
  signal?: AbortSignal;
  onEntry?: RunTaskOptions['onEntry'];
  /** Folder holding `.specter/config.json`; defaults to the user's home. */
  home?: string;
}

export interface PlanTaskResult extends RunTaskResult {
  agent: string;
  transcript: string;
}

/**
 * Run one plan task: load the plan, build the prompt (with the repo's agent rule files
 * unless `repoRules` is false), pick the agent, run it in the repo root and write the transcript to `transcripts/<taskId>/<attempt>.jsonl`.
 * Progress bookkeeping is left to the caller (the run queue).
 */
export async function runPlanTask(opts: RunPlanTaskOptions): Promise<PlanTaskResult> {
  const ref = resolvePlan(opts.root, opts.plan);
  const loaded = await loadPlan(ref.dir);
  if (!loaded.plan) {
    const first = loaded.issues[0];
    throw new Error(
      `plan "${ref.slug}" could not be loaded: ${first ? `${first.file}: ${first.message}` : 'unknown error'}`,
    );
  }
  const config = await loadConfig(opts.root, { home: opts.home });
  let rules: RuleFile[] = [];
  const notes: string[] = [];
  if (config.repoRules !== false) {
    try {
      rules = await findRepoRules(opts.root);
    } catch (e) {
      notes.push(`could not list the repo's agent rules: ${(e as Error).message}`);
    }
  }
  const prompt = buildTaskPrompt(loaded.plan, opts.taskId, { rules });
  const agent = resolveAgent(config, opts.agent);
  const transcript = planState.transcript(opts.root, ref.slug, opts.taskId, opts.attempt);
  const timeoutMs = opts.timeoutMs ?? (config.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS) * 1000;
  const result = await runAgentTask({
    agent,
    cwd: opts.root,
    prompt,
    notes,
    transcript,
    timeoutMs,
    signal: opts.signal,
    onEntry: opts.onEntry,
  });
  return { ...result, agent: agent.name, transcript };
}
