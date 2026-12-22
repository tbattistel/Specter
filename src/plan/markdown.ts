import type { BugAnalysis, BugItem, BugSectionKey, PlanIssue, Requirement } from './types.js';

/** `## R1: Title` (also accepts `R1.` or `R1 -`). */
const REQUIREMENT_HEADING = /^##\s+(R\d+)\s*[:.\-–—]?\s*(.*)$/;
/** Any `##` heading that looks like it meant to be a requirement. */
const LOOSE_REQUIREMENT_HEADING = /^##\s+R\d/i;
/** `- **R1.2** WHEN ... THE SYSTEM SHALL ...` */
const CRITERION_ITEM = /^\s*[-*]\s+\*\*(R\d+\.\d+)\*\*\s*(.*)$/;
/** `- **C1** WHEN ... THEN the system ...` */
const BUG_ITEM = /^\s*[-*]\s+\*\*([A-Z]\d+)\*\*\s*(.*)$/;
const FENCE = /^\s*(```|~~~)/;

interface Line {
  text: string;
  /** 1-based line number. */
  no: number;
}

/** Split into lines, skipping fenced code blocks so their content is never parsed. */
function proseLines(md: string): Line[] {
  const out: Line[] = [];
  let inFence = false;
  md.split(/\r?\n/).forEach((text, i) => {
    if (FENCE.test(text)) {
      inFence = !inFence;
      return;
    }
    if (!inFence) out.push({ text, no: i + 1 });
  });
  return out;
}

export interface ParsedRequirements {
  requirements: Requirement[];
  issues: PlanIssue[];
}

/**
 * Parse requirements.md. Conventions (see docs/plan-format.md):
 *   ## R1: <title>           one heading per user story
 *   - **R1.1** WHEN … THE SYSTEM SHALL …   EARS acceptance criteria
 */
export function parseRequirements(md: string): ParsedRequirements {
  const file = 'requirements.md';
  const issues: PlanIssue[] = [];
  const requirements: Requirement[] = [];
  const seen = new Map<string, number>();
  let current: Requirement | undefined;
  const bodyLines: string[] = [];

  const flush = () => {
    if (current) current.body = bodyLines.join('\n').trim();
    bodyLines.length = 0;
  };

  for (const { text, no } of proseLines(md)) {
    const heading = REQUIREMENT_HEADING.exec(text);
    if (heading) {
      flush();
      const id = heading[1]!;
      const title = heading[2]!.trim();
      if (seen.has(id)) {
        issues.push({
          severity: 'error',
          file,
          field: `line ${no}`,
          message: `requirement ID ${id} is used twice (first on line ${seen.get(id)}). Give each requirement a unique ID.`,
        });
      }
      seen.set(id, no);
      if (!title) {
        issues.push({
          severity: 'error',
          file,
          field: `## ${id}`,
          message: `requirement ${id} has no title. Write it as "## ${id}: <title>".`,
        });
      }
      current = { id, title, body: '', criteria: [] };
      requirements.push(current);
      continue;
    }
    if (/^##\s/.test(text)) {
      flush();
      if (LOOSE_REQUIREMENT_HEADING.test(text)) {
        issues.push({
          severity: 'error',
          file,
          field: `line ${no}`,
          message: `heading "${text.trim()}" is not a valid requirement heading. Use "## R<number>: <title>", e.g. "## R1: Theme toggle".`,
        });
      }
      current = undefined;
      continue;
    }
    if (current) bodyLines.push(text);

    const item = CRITERION_ITEM.exec(text);
    if (!item) continue;
    const id = item[1]!;
    const criterionText = item[2]!.trim();
    const parentId = id.split('.')[0]!;
    if (!current) {
      issues.push({
        severity: 'error',
        file,
        field: `line ${no}`,
        message: `acceptance criterion ${id} is not under a requirement heading. Put it under "## ${parentId}: <title>".`,
      });
      continue;
    }
    if (parentId !== current.id) {
      issues.push({
        severity: 'error',
        file,
        field: `## ${current.id}`,
        message: `acceptance criterion ${id} is under requirement ${current.id}. Renumber it as ${current.id}.<n> or move it under ${parentId}.`,
      });
    }
    if (seen.has(id)) {
      issues.push({
        severity: 'error',
        file,
        field: `line ${no}`,
        message: `acceptance criterion ID ${id} is used twice (first on line ${seen.get(id)}).`,
      });
    }
    seen.set(id, no);
    if (!/\bSHALL\b/.test(criterionText)) {
      issues.push({
        severity: 'error',
        file,
        field: `${id} (line ${no})`,
        message: `acceptance criterion ${id} is not in EARS form. Write it as "WHEN <event> THE SYSTEM SHALL <response>" (or IF / WHILE / WHERE … THE SYSTEM SHALL …).`,
      });
    }
    current.criteria.push({ id, text: criterionText });
  }
  flush();

  if (requirements.length === 0) {
    issues.push({
      severity: 'error',
      file,
      message:
        'no requirements found. Add at least one "## R1: <title>" heading with "- **R1.1** WHEN … THE SYSTEM SHALL …" criteria.',
    });
  }
  for (const r of requirements) {
    if (r.criteria.length === 0) {
      issues.push({
        severity: 'error',
        file,
        field: `## ${r.id}`,
        message: `requirement ${r.id} has no acceptance criteria. Add "- **${r.id}.1** WHEN … THE SYSTEM SHALL …".`,
      });
    }
  }
  return { requirements, issues };
}

/** bugfix.md section headings, matching Kiro's bugfix specs. */
export const BUG_SECTIONS: Record<
  BugSectionKey,
  { heading: string; prefix: string; template: string }
> = {
  current: {
    heading: 'Current Behavior (Defect)',
    prefix: 'C',
    template: 'WHEN <condition> THEN the system <incorrect behavior>',
  },
  expected: {
    heading: 'Expected Behavior (Correct)',
    prefix: 'E',
    template: 'WHEN <condition> THEN the system SHALL <correct behavior>',
  },
  unchanged: {
    heading: 'Unchanged Behavior (Regression Prevention)',
    prefix: 'U',
    template: 'WHEN <condition> THEN the system SHALL CONTINUE TO <existing behavior>',
  },
};
const REPRODUCTION_HEADING = 'Reproduction';

function sectionFor(heading: string): BugSectionKey | 'reproduction' | undefined {
  const h = heading.toLowerCase();
  if (h.startsWith('current behavior')) return 'current';
  if (h.startsWith('expected behavior')) return 'expected';
  if (h.startsWith('unchanged behavior')) return 'unchanged';
  if (h.startsWith('reproduction')) return 'reproduction';
  return undefined;
}

export interface ParsedBugfix {
  bug: BugAnalysis;
  issues: PlanIssue[];
}

/**
 * Parse bugfix.md. Conventions (see docs/plan-format.md):
 *   ## Current Behavior (Defect)                  - **C1** WHEN … THEN the system …
 *   ## Expected Behavior (Correct)                - **E1** WHEN … THEN the system SHALL …
 *   ## Unchanged Behavior (Regression Prevention) - **U1** WHEN … THEN the system SHALL CONTINUE TO …
 *   ## Reproduction                               numbered steps
 */
export function parseBugfix(md: string): ParsedBugfix {
  const file = 'bugfix.md';
  const issues: PlanIssue[] = [];
  const bug: BugAnalysis = { current: [], expected: [], unchanged: [], reproduction: '' };
  const found = new Set<string>();
  const seen = new Map<string, number>();
  const reproLines: string[] = [];
  let section: BugSectionKey | 'reproduction' | undefined;

  for (const { text, no } of proseLines(md)) {
    const h2 = /^##\s+(.*)$/.exec(text);
    if (h2) {
      section = sectionFor(h2[1]!.trim());
      if (section) found.add(section);
      continue;
    }
    if (section === 'reproduction') {
      reproLines.push(text);
      continue;
    }
    const item = BUG_ITEM.exec(text);
    if (!item) continue;
    const id = item[1]!;
    const itemText = item[2]!.trim();
    if (!section) {
      issues.push({
        severity: 'error',
        file,
        field: `line ${no}`,
        message: `behavior item ${id} is not under a Current, Expected or Unchanged Behavior heading.`,
      });
      continue;
    }
    const spec = BUG_SECTIONS[section];
    if (!id.startsWith(spec.prefix)) {
      issues.push({
        severity: 'error',
        file,
        field: `## ${spec.heading}`,
        message: `item ${id} is under "${spec.heading}", whose IDs start with ${spec.prefix} (e.g. ${spec.prefix}1). Renumber it or move it.`,
      });
    }
    if (seen.has(id)) {
      issues.push({
        severity: 'error',
        file,
        field: `line ${no}`,
        message: `item ID ${id} is used twice (first on line ${seen.get(id)}).`,
      });
    }
    seen.set(id, no);
    const needsShall = section !== 'current';
    const wellFormed =
      /\bWHEN\b/.test(itemText) &&
      /\bTHEN\b/i.test(itemText) &&
      (!needsShall || /\bSHALL\b/.test(itemText)) &&
      (section !== 'unchanged' || /\bSHALL CONTINUE TO\b/.test(itemText));
    if (!wellFormed) {
      issues.push({
        severity: 'error',
        file,
        field: `${id} (line ${no})`,
        message: `item ${id} does not follow the template "${spec.template}".`,
      });
    }
    bug[section].push({ id, section, text: itemText } satisfies BugItem);
  }
  bug.reproduction = reproLines.join('\n').trim();

  for (const key of Object.keys(BUG_SECTIONS) as BugSectionKey[]) {
    const spec = BUG_SECTIONS[key];
    if (!found.has(key)) {
      issues.push({
        severity: 'error',
        file,
        field: `## ${spec.heading}`,
        message: `missing section "## ${spec.heading}".`,
      });
    } else if (bug[key].length === 0) {
      issues.push({
        severity: 'error',
        file,
        field: `## ${spec.heading}`,
        message: `section "${spec.heading}" has no items. Add "- **${spec.prefix}1** ${spec.template}".`,
      });
    }
  }
  if (!found.has('reproduction')) {
    issues.push({
      severity: 'error',
      file,
      field: `## ${REPRODUCTION_HEADING}`,
      message: `missing section "## ${REPRODUCTION_HEADING}" (steps to reproduce the bug).`,
    });
  }
  return { bug, issues };
}

/** True when the markdown contains at least one ```mermaid block. */
export function hasMermaid(md: string): boolean {
  return /^\s*(```|~~~)\s*mermaid\b/m.test(md);
}

/** The opening of design.md: the summary before the first `##`, then Risks and Assumptions. */
export interface DesignOutline {
  /** Prose before the first `##` heading, with any `#` title removed. */
  summary: string;
  /** Every `##` heading, in order. */
  sections: { title: string; line: number; bullets: number; text: string }[];
}

export function parseDesignOutline(md: string): DesignOutline {
  const summary: string[] = [];
  const sections: DesignOutline['sections'] = [];
  for (const { text, no } of proseLines(md)) {
    const h2 = /^##\s+(.*?)\s*#*\s*$/.exec(text);
    if (h2 && !text.startsWith('###')) {
      sections.push({ title: h2[1]!, line: no, bullets: 0, text: '' });
      continue;
    }
    const current = sections.at(-1);
    if (!current) {
      if (!/^#\s/.test(text)) summary.push(text);
      continue;
    }
    if (/^[-*]\s+\S/.test(text)) current.bullets++;
    current.text += `${text}\n`;
  }
  return { summary: summary.join('\n').trim(), sections };
}

/** Sentences in a short piece of prose: ends of `.`, `!` or `?` followed by a space or the end. */
export function countSentences(prose: string): number {
  const plain = prose
    .replace(/`[^`]*`/g, 'x')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return 0;
  const ends = plain.match(/[.!?](?=\s|$)/g)?.length ?? 0;
  return Math.max(ends, 1);
}
