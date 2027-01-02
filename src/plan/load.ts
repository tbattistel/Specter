import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseBugfix, parseRequirements } from './markdown.js';
import type { PlanIssue, PlanJson, PlanModel } from './types.js';
import { checkPlan, checkSchema } from './validate.js';

export interface LoadResult {
  /** The plan model, present when plan.json parsed and passed the schema. */
  plan?: PlanModel;
  issues: PlanIssue[];
  /** True when there are no error-level issues. */
  ok: boolean;
}

async function readOptional(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
}

/**
 * Read a plan folder (.plans/<slug>/) into one model and validate it.
 * Never throws for problems in the plan itself; those come back as issues.
 */
export async function loadPlan(dir: string): Promise<LoadResult> {
  const abs = path.resolve(dir);
  const issues: PlanIssue[] = [];
  const done = (plan?: PlanModel): LoadResult => ({
    plan,
    issues,
    ok: !issues.some((i) => i.severity === 'error'),
  });

  const rawJson = await readOptional(path.join(abs, 'plan.json'));
  if (rawJson === undefined) {
    issues.push({
      severity: 'error',
      file: 'plan.json',
      message: `not found in ${abs}. Every plan folder needs a plan.json.`,
    });
    return done();
  }

  let json: unknown;
  try {
    json = JSON.parse(rawJson.replace(/^\uFEFF/, ''));
  } catch (e) {
    issues.push({
      severity: 'error',
      file: 'plan.json',
      message: `invalid JSON: ${(e as Error).message}`,
    });
    return done();
  }

  // Projects are reserved; give a clear message before the generic schema errors.
  if (json && typeof json === 'object' && (json as { kind?: unknown }).kind === 'project') {
    issues.push({
      severity: 'error',
      file: 'plan.json',
      field: 'kind',
      message:
        'kind "project" is reserved for a later version and not supported in v1. Remove "kind" or set it to "plan".',
    });
    return done();
  }

  const schemaIssues = checkSchema(json);
  if (schemaIssues.length) {
    issues.push(...schemaIssues);
    return done();
  }
  const planJson = json as PlanJson;

  const folderName = path.basename(abs);
  if (planJson.id !== folderName) {
    issues.push({
      severity: 'error',
      file: 'plan.json',
      field: 'id',
      message: `id "${planJson.id}" must match the folder name "${folderName}".`,
    });
  }

  const [requirementsMd, bugfixMd, designMd] = await Promise.all(
    ['requirements.md', 'bugfix.md', 'design.md'].map((f) => readOptional(path.join(abs, f))),
  );

  const plan: PlanModel = {
    dir: abs,
    json: planJson,
    markdown: { requirements: requirementsMd, bugfix: bugfixMd, design: designMd },
    requirements: [],
    requirementIds: new Set(),
  };

  const missing = (file: string, why: string) =>
    issues.push({ severity: 'error', file, message: `missing. ${why}` });

  if (planJson.type === 'feature') {
    if (requirementsMd === undefined) {
      missing(
        'requirements.md',
        'Feature plans need requirements.md with user stories and EARS acceptance criteria.',
      );
    } else {
      const parsed = parseRequirements(requirementsMd);
      issues.push(...parsed.issues);
      plan.requirements = parsed.requirements;
      for (const r of parsed.requirements) {
        plan.requirementIds.add(r.id);
        for (const c of r.criteria) plan.requirementIds.add(c.id);
      }
    }
    if (bugfixMd !== undefined) {
      issues.push({
        severity: 'warning',
        file: 'bugfix.md',
        message: 'is ignored in a feature plan. Delete it, or set "type" to "bugfix".',
      });
    }
  } else {
    if (bugfixMd === undefined) {
      missing(
        'bugfix.md',
        'Bug plans need bugfix.md with current, expected and unchanged behavior and reproduction steps.',
      );
    } else {
      const parsed = parseBugfix(bugfixMd);
      issues.push(...parsed.issues);
      plan.bug = parsed.bug;
      for (const item of [...parsed.bug.current, ...parsed.bug.expected, ...parsed.bug.unchanged]) {
        plan.requirementIds.add(item.id);
      }
    }
    if (requirementsMd !== undefined) {
      issues.push({
        severity: 'warning',
        file: 'requirements.md',
        message: 'is ignored in a bug plan. Delete it, or set "type" to "feature".',
      });
    }
  }

  // The design and tasks are written after the interview, so until then design.md may be
  // missing (an empty file is still an error: it's probably a half-written one).
  const interviewing = planJson.status === 'draft' || planJson.status === 'interviewing';
  if (designMd === undefined && !interviewing) {
    missing(
      'design.md',
      planJson.type === 'feature'
        ? 'Feature plans need design.md (architecture diagram, data flow, components, interfaces, error handling).'
        : 'Bug plans need design.md with the fix design (root cause, diagram of the broken path, the fix).',
    );
  } else if (designMd !== undefined && !designMd.trim()) {
    issues.push({ severity: 'error', file: 'design.md', message: 'is empty.' });
  }

  issues.push(...checkPlan(plan));
  return done(plan);
}
