export type PlanType = 'feature' | 'bugfix';

/** `approved` only appears in older plans; there is no approval step, and it runs like `ready-for-review`. */
export type PlanStatus =
  'draft' | 'interviewing' | 'ready-for-review' | 'approved' | 'in-progress' | 'done';

export const PLAN_STATUSES: readonly PlanStatus[] = [
  'draft',
  'interviewing',
  'ready-for-review',
  'approved',
  'in-progress',
  'done',
];

/** One task in plan.json. */
export interface PlanTask {
  id: string;
  title: string;
  description: string;
  dependsOn: string[];
  /** Requirement IDs covered: R1 / R1.2 for features; C1, E1, U1 for bugs. */
  requirements: string[];
  acceptance: string[];
}

/** The contents of plan.json. */
export interface PlanJson {
  $schema?: string;
  version: 1;
  id: string;
  /** Reserved; only "plan" is accepted in v1. */
  kind?: 'plan' | 'project';
  /** Reserved for projects. */
  parentId?: string;
  /** The start-page draft this plan came from, so the start page can switch to it. */
  draftId?: string;
  type: PlanType;
  title: string;
  overview?: string;
  status: PlanStatus;
  interview: { asked: number; total: number };
  createdAt?: string;
  updatedAt?: string;
  tasks: PlanTask[];
}

/** A requirement (user story) from requirements.md, e.g. "R1". */
export interface Requirement {
  id: string;
  title: string;
  /** Markdown between the heading and the next requirement heading. */
  body: string;
  criteria: AcceptanceCriterion[];
}

/** An EARS acceptance criterion from requirements.md, e.g. "R1.2". */
export interface AcceptanceCriterion {
  id: string;
  text: string;
}

export type BugSectionKey = 'current' | 'expected' | 'unchanged';

/** A behavior item from bugfix.md, e.g. "C1", "E2", "U1". */
export interface BugItem {
  id: string;
  section: BugSectionKey;
  text: string;
}

export interface BugAnalysis {
  current: BugItem[];
  expected: BugItem[];
  unchanged: BugItem[];
  /** Markdown body of the Reproduction section. */
  reproduction: string;
}

/** A plan folder loaded into one model. */
export interface PlanModel {
  /** Absolute path of the plan folder. */
  dir: string;
  json: PlanJson;
  /** Raw markdown files that exist in the folder. */
  markdown: {
    requirements?: string;
    bugfix?: string;
    design?: string;
  };
  /** Parsed requirements (feature plans). */
  requirements: Requirement[];
  /** Parsed bug analysis (bug plans). */
  bug?: BugAnalysis;
  /** Every requirement-like ID defined in the markdown, for cross-references. */
  requirementIds: Set<string>;
}

export type IssueSeverity = 'error' | 'warning';

/**
 * A validation problem. Messages name the file, the field or heading and the task ID,
 * so an agent can fix the plan in one retry.
 */
export interface PlanIssue {
  severity: IssueSeverity;
  /** File name relative to the plan folder, e.g. "plan.json" or "requirements.md". */
  file: string;
  /** JSON path (tasks[2].dependsOn) or markdown heading / line ("line 12"). */
  field?: string;
  taskId?: string;
  message: string;
}
