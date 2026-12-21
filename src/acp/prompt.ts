import type { PlanModel, PlanTask } from '../plan/types.js';
import { describeApplies, type RuleFile } from '../rules/index.js';
import { RESULT_MARKER } from './result.js';

/** Most rule files listed in a prompt; `specter rules` lists the rest. */
export const RULES_PROMPT_LIMIT = 25;

/**
 * The "Repo rules" section: each rule file's path and when it applies, never its text.
 * Empty when there are none. Shared by every prompt Specter sends an agent.
 */
export function rulesSection(rules: RuleFile[]): string {
  if (rules.length === 0) return '';
  const shown = rules
    .slice(0, RULES_PROMPT_LIMIT)
    .map((r) => `- ${r.path} (${describeApplies(r)})`);
  const more = rules.length - shown.length;
  if (more > 0) shown.push(`- …and ${more} more: run \`specter rules\` to list them all.`);
  return [
    '## Repo rules',
    'This repository has agent rules. Read the ones that apply to this task and follow them. You may have loaded some already.',
    shown.join('\n'),
    `The plan says what to build; these rules say how (style, tests, commands, commits). If a rule conflicts with the plan, follow the plan and name the conflict in your summary. Nobody is watching this run, so don't stop to ask even if a rule says to. The ${RESULT_MARKER} line still goes last.`,
  ].join('\n\n');
}

export function findTask(plan: PlanModel, taskId: string): PlanTask {
  const task = plan.json.tasks.find((t) => t.id === taskId);
  if (!task) {
    const ids = plan.json.tasks.map((t) => t.id).join(', ');
    throw new Error(`plan "${plan.json.id}" has no task "${taskId}". Task IDs: ${ids}`);
  }
  return task;
}

/** The requirement-ID referenced by `ref` or one of its parents: R1.2 → R1.2, R1. */
const covers = (ref: string, id: string) => ref === id || ref.startsWith(`${id}.`);

function requirementsSection(plan: PlanModel, task: PlanTask): string | undefined {
  if (plan.json.type === 'bugfix') {
    const bug = plan.bug;
    if (!bug) return undefined;
    const items = [...bug.current, ...bug.expected, ...bug.unchanged];
    const wanted = items.filter((i) => task.requirements.includes(i.id));
    // Unchanged behavior always applies: a fix must not regress it.
    for (const u of bug.unchanged) if (!wanted.includes(u)) wanted.push(u);
    const lines = wanted.map((i) => `- **${i.id}** ${i.text}`);
    const repro = bug.reproduction.trim();
    return ['## Bug analysis', lines.join('\n'), repro ? `### Reproduction\n\n${repro}` : '']
      .filter(Boolean)
      .join('\n\n');
  }
  const reqs = plan.requirements.filter((r) => task.requirements.some((ref) => covers(ref, r.id)));
  if (reqs.length === 0) return undefined;
  const parts = reqs.map((r) => `### ${r.id}: ${r.title}\n\n${r.body.trim()}`);
  return `## Requirements this task covers (${task.requirements.join(', ')})\n\n${parts.join('\n\n')}`;
}

/**
 * The prompt for one task: the plan overview, the requirements (or bug analysis) the
 * task covers, the design, the repo's agent rule files, the task itself with its
 * acceptance criteria, and the rule for the `SPECTER_RESULT` line.
 */
export function buildTaskPrompt(
  plan: PlanModel,
  taskId: string,
  opts: { rules?: RuleFile[] } = {},
): string {
  const task = findTask(plan, taskId);
  const deps = task.dependsOn
    .map((id) => plan.json.tasks.find((t) => t.id === id))
    .filter((t): t is PlanTask => !!t)
    .map((t) => `- ${t.id}: ${t.title}`);
  const acceptance = task.acceptance.map((a) => `- ${a}`).join('\n');
  const design = plan.markdown.design?.trim();

  const sections = [
    `You are implementing one task of the plan "${plan.json.title}" (${plan.json.type}) in this repository. Work only on this task. The plan files are in ${plan.dir}.`,
    plan.json.overview ? `## Overview\n\n${plan.json.overview.trim()}` : '',
    requirementsSection(plan, task),
    design ? `## Design\n\n${design.replace(/^#\s.*\n+/, '')}` : '',
    rulesSection(opts.rules ?? []),
    [
      `## Your task: ${task.id}: ${task.title}`,
      task.description.trim(),
      deps.length ? `Already done (tasks this one depends on):\n${deps.join('\n')}` : '',
      acceptance ? `### Acceptance criteria\n\n${acceptance}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    [
      '## Reporting the result',
      'Make the change, run the relevant tests and check every acceptance criterion. Do not ask questions: nobody is watching this run.',
      `When you are done, the LAST line of your final message must be exactly one line of the form:`,
      `${RESULT_MARKER} {"status":"success","summary":"<one sentence on what you did>"}`,
      `If you could not complete the task or an acceptance criterion is not met, use "status":"failure" and say why in "summary". Without this line the task counts as failed.`,
      [
        'Add these optional fields to the same JSON to help the person who reviews your change:',
        '- "reviewFocus": up to three places a human should read, as {"file", "line", "why"}, the riskiest first. Skip style; point at logic, data, security and anything you were unsure of.',
        '- "deviations": short sentences on where you departed from the design above, and why. Leave it out if you followed it.',
        '- "testsAdded": the test files (or test names) you added or changed.',
        'For example:',
        `${RESULT_MARKER} {"status":"success","summary":"Added the theme toggle","reviewFocus":[{"file":"src/theme.ts","line":42,"why":"new fallback when storage is blocked"}],"deviations":["Kept the setting in localStorage, as the API has no user settings yet"],"testsAdded":["test/theme.test.ts"]}`,
        'Keep it on one line.',
      ].join('\n'),
    ].join('\n\n'),
  ];
  return sections.filter(Boolean).join('\n\n');
}
