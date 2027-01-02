import { Ajv, type ErrorObject } from 'ajv';
import schema from '../../schema/plan.v1.schema.json' with { type: 'json' };
import { countSentences, hasMermaid, parseDesignOutline } from './markdown.js';
import type { PlanIssue, PlanJson, PlanModel } from './types.js';

export const TASK_ID_PATTERN = /^t-[a-z0-9-]+$/;

const ajv = new Ajv({ allErrors: true, strict: true });
const validateSchema = ajv.compile<PlanJson>(schema);

/** "/tasks/2/dependsOn/0" → "tasks[2].dependsOn[0]" */
function jsonPath(instancePath: string): string {
  return instancePath
    .split('/')
    .filter(Boolean)
    .reduce(
      (acc, part) => (/^\d+$/.test(part) ? `${acc}[${part}]` : acc ? `${acc}.${part}` : part),
      '',
    );
}

function taskIdAt(json: unknown, instancePath: string): string | undefined {
  const m = /^\/tasks\/(\d+)/.exec(instancePath);
  if (!m) return undefined;
  const tasks = (json as { tasks?: unknown }).tasks;
  if (!Array.isArray(tasks)) return undefined;
  const id = (tasks[Number(m[1])] as { id?: unknown } | undefined)?.id;
  return typeof id === 'string' ? id : undefined;
}

function schemaMessage(e: ErrorObject): string {
  switch (e.keyword) {
    case 'required':
      return `missing required field "${(e.params as { missingProperty: string }).missingProperty}"`;
    case 'additionalProperties':
      return `unknown field "${(e.params as { additionalProperty: string }).additionalProperty}". Remove it.`;
    case 'enum':
      return `must be one of: ${(e.params as { allowedValues: unknown[] }).allowedValues.map((v) => JSON.stringify(v)).join(', ')}`;
    case 'const':
      return `must be ${JSON.stringify((e.params as { allowedValue: unknown }).allowedValue)}`;
    default:
      return e.message ?? 'is invalid';
  }
}

/** Check plan.json against the JSON Schema. Returns issues; an empty list means it passed. */
export function checkSchema(json: unknown): PlanIssue[] {
  if (validateSchema(json)) return [];
  return (validateSchema.errors ?? []).map((e) => {
    const field = jsonPath(e.instancePath) || undefined;
    const fieldForRequired = e.keyword === 'required' && !field ? undefined : field;
    return {
      severity: 'error' as const,
      file: 'plan.json',
      field: fieldForRequired,
      taskId: taskIdAt(json, e.instancePath),
      message: schemaMessage(e),
    };
  });
}

/** Checks that need the whole plan: task IDs, dependencies, requirement references. */
export function checkPlan(plan: PlanModel): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const { json } = plan;
  const err = (field: string, message: string, taskId?: string) =>
    issues.push({ severity: 'error', file: 'plan.json', field, taskId, message });

  // Task IDs: format and uniqueness.
  const firstIndex = new Map<string, number>();
  json.tasks.forEach((task, i) => {
    if (!TASK_ID_PATTERN.test(task.id)) {
      err(
        `tasks[${i}].id`,
        `task ID "${task.id}" must match ^t-[a-z0-9-]+$ (lowercase, starting with "t-", e.g. "t-add-toggle").`,
        task.id,
      );
    }
    const first = firstIndex.get(task.id);
    if (first !== undefined) {
      err(
        `tasks[${i}].id`,
        `task ID "${task.id}" is already used by tasks[${first}]. Task IDs must be unique.`,
        task.id,
      );
    } else {
      firstIndex.set(task.id, i);
    }
  });

  // dependsOn targets exist.
  json.tasks.forEach((task, i) => {
    task.dependsOn.forEach((dep, j) => {
      if (dep === task.id) {
        err(
          `tasks[${i}].dependsOn[${j}]`,
          `task "${task.id}" depends on itself. Remove "${dep}" from dependsOn.`,
          task.id,
        );
      } else if (!firstIndex.has(dep)) {
        err(
          `tasks[${i}].dependsOn[${j}]`,
          `unknown task "${dep}". Add a task with that ID or remove it from dependsOn.`,
          task.id,
        );
      }
    });
  });

  // No cycles.
  for (const cycle of findCycles(json.tasks)) {
    const start = cycle[0]!;
    const i = firstIndex.get(start) ?? 0;
    err(
      `tasks[${i}].dependsOn`,
      `dependency cycle: ${[...cycle, start].join(' → ')}. Remove one of these dependsOn links.`,
      start,
    );
  }

  // Requirement references exist in the markdown.
  const sourceFile = json.type === 'bugfix' ? 'bugfix.md' : 'requirements.md';
  json.tasks.forEach((task, i) => {
    task.requirements.forEach((ref, j) => {
      if (!plan.requirementIds.has(ref)) {
        err(
          `tasks[${i}].requirements[${j}]`,
          `requirement "${ref}" is not defined in ${sourceFile}. Use an existing ID or add it there.`,
          task.id,
        );
      }
    });
  });

  // Warnings: things an agent should fix but that don't break the page.
  if (plan.markdown.design !== undefined && !hasMermaid(plan.markdown.design)) {
    issues.push({
      severity: 'warning',
      file: 'design.md',
      message: 'design has no ```mermaid diagram. Add at least one (architecture or broken path).',
    });
  }
  if (plan.markdown.design !== undefined)
    issues.push(...designOutlineWarnings(plan.markdown.design));
  // Tasks come after the interview, so coverage is only checked once it's over.
  const interviewing = json.status === 'draft' || json.status === 'interviewing';
  if (json.type === 'feature' && !interviewing) {
    const covered = new Set(json.tasks.flatMap((t) => t.requirements.map((r) => r.split('.')[0])));
    for (const r of plan.requirements) {
      if (!covered.has(r.id)) {
        issues.push({
          severity: 'warning',
          file: 'plan.json',
          field: 'tasks',
          message: `no task covers requirement ${r.id} ("${r.title}").`,
        });
      }
    }
  }
  if (json.interview.asked > json.interview.total) {
    issues.push({
      severity: 'warning',
      file: 'plan.json',
      field: 'interview.asked',
      message: `interview.asked (${json.interview.asked}) is greater than interview.total (${json.interview.total}).`,
    });
  }
  return issues;
}

/** Returns each dependency cycle once, as a list of task IDs. */
export function findCycles(tasks: { id: string; dependsOn: string[] }[]): string[][] {
  const deps = new Map<string, string[]>();
  for (const t of tasks) if (!deps.has(t.id)) deps.set(t.id, t.dependsOn);
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const visit = (id: string) => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const dep of deps.get(id) ?? []) {
      if (dep === id || !deps.has(dep)) continue; // reported elsewhere
      const s = state.get(dep);
      if (s === 'visiting') cycles.push(stack.slice(stack.indexOf(dep)));
      else if (s === undefined) visit(dep);
    }
    stack.pop();
    state.set(id, 'done');
  };
  for (const id of deps.keys()) if (!state.has(id)) visit(id);
  return cycles;
}

/** One line per issue: `plan.json › tasks[2].dependsOn[0] [task t-foo]: unknown task "t-bar". …` */
export function formatIssue(issue: PlanIssue): string {
  const where = [issue.file, issue.field].filter(Boolean).join(' › ');
  const task = issue.taskId ? ` [task ${issue.taskId}]` : '';
  const prefix = issue.severity === 'warning' ? 'warning: ' : '';
  return `${prefix}${where}${task}: ${issue.message}`;
}

const NOTHING_NOTED = /nothing worth noting/i;
const OUTLINE_SECTIONS = ['Risks', 'Assumptions'] as const;

/**
 * design.md opens with a 2 to 5 sentence summary (no heading), then `## Risks` and
 * `## Assumptions` with 1 to 3 bullets each, or "Nothing worth noting". Each miss is a
 * warning, so older plans still open.
 */
export function designOutlineWarnings(design: string): PlanIssue[] {
  const out: PlanIssue[] = [];
  const warn = (message: string, field?: string) =>
    out.push({ severity: 'warning', file: 'design.md', ...(field ? { field } : {}), message });
  const { summary, sections } = parseDesignOutline(design);
  const sentences = countSentences(summary);
  if (!sentences) {
    warn(
      'no summary. Start design.md with 2 to 5 sentences that explain the plan, before any ## heading.',
    );
  } else if (sentences > 5) {
    warn(`the summary has ${sentences} sentences. Keep it to 2 to 5; move detail into sections.`);
  } else if (sentences < 2) {
    warn('the summary has 1 sentence. Write 2 to 5 that explain the plan.');
  }
  OUTLINE_SECTIONS.forEach((name, i) => {
    const field = `## ${name}`;
    const index = sections.findIndex((s) => s.title.toLowerCase() === name.toLowerCase());
    const section = sections[index];
    if (!section) {
      warn(
        `missing section "## ${name}". Add it after the summary with 1 to 3 bullets, or "Nothing worth noting".`,
        field,
      );
      return;
    }
    if (index !== i) {
      warn(`"## ${name}" should come right after ${i ? '## Risks' : 'the summary'}.`, field);
    }
    if (section.bullets > 3) {
      warn(`${section.bullets} bullets. Keep the 1 to 3 that matter most.`, field);
    } else if (!section.bullets && !NOTHING_NOTED.test(section.text)) {
      warn('no bullets. List 1 to 3, or write "Nothing worth noting".', field);
    }
  });
  return out;
}
