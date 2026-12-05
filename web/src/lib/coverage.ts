import type { PlanTask } from '../../../src/plan/types.js';

/**
 * Tasks that cover requirement `id`. A task listing a story (`R1`) covers all its criteria;
 * a task listing a criterion (`R1.2`) also counts toward its story.
 */
export function tasksCovering(tasks: PlanTask[], id: string): PlanTask[] {
  return tasks.filter((t) =>
    t.requirements.some((r) => r === id || id.startsWith(`${r}.`) || r.startsWith(`${id}.`)),
  );
}

/** Anchor for a requirement or bug item (R1, R1.2, C1, E1, U1). */
export const reqAnchor = (id: string) => `req-${id}`;
export const taskAnchor = (id: string) => `task-${id}`;

const CRITERION_LINE = /^\s*[-*]\s+\*\*R\d+\.\d+\*\*/;
const CRITERIA_HEADING = /^#{2,6}\s*acceptance criteria\s*$/i;

/** A requirement's body without its acceptance criteria, which are shown separately. */
export function storyText(body: string): string {
  return body
    .split('\n')
    .filter((l) => !CRITERION_LINE.test(l) && !CRITERIA_HEADING.test(l))
    .join('\n')
    .trim();
}
