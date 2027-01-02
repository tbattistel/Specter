import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findCycles, formatIssue, loadPlan, type PlanJson } from '../../src/plan/index.js';

const root = path.resolve(import.meta.dirname, '../..');
const FEATURE = path.join(root, 'examples/feature-dark-mode');
const BUG = path.join(root, 'examples/bug-login-crash');

const tmpRoot = await mkdtemp(path.join(tmpdir(), 'specter-test-'));
afterAll(() => rm(tmpRoot, { recursive: true, force: true }));

let n = 0;
/**
 * Copy an example plan into a temp folder (named after its id), apply a change to plan.json,
 * write it back, then apply any change to the files.
 */
async function fixture(
  example: string,
  mutateJson: (json: PlanJson) => void,
  mutateFiles?: (dir: string) => Promise<unknown>,
): Promise<string> {
  const dir = path.join(tmpRoot, String(n++), path.basename(example));
  await cp(example, dir, { recursive: true });
  const file = path.join(dir, 'plan.json');
  const json = JSON.parse(await readFile(file, 'utf8')) as PlanJson;
  mutateJson(json);
  await writeFile(file, JSON.stringify(json, null, 2));
  await mutateFiles?.(dir);
  return dir;
}
const noJsonChange = () => {};

async function errorsOf(dir: string) {
  const result = await loadPlan(dir);
  expect(result.ok).toBe(false);
  return result.issues.filter((i) => i.severity === 'error');
}

describe('example plans', () => {
  it.each([FEATURE, BUG])('%s passes validation with no issues', async (dir) => {
    const result = await loadPlan(dir);
    expect(result.issues.map(formatIssue)).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('loads the feature plan into one model', async () => {
    const { plan } = await loadPlan(FEATURE);
    expect(plan?.json.type).toBe('feature');
    expect(plan?.requirements.map((r) => r.id)).toEqual(['R1', 'R2']);
    expect(plan?.requirements[0]?.criteria.map((c) => c.id)).toEqual(['R1.1', 'R1.2', 'R1.3']);
    expect(plan?.requirementIds.has('R2.2')).toBe(true);
    expect(plan?.markdown.design).toContain('```mermaid');
  });

  it('loads the bug plan into one model', async () => {
    const { plan } = await loadPlan(BUG);
    expect(plan?.bug?.current.map((i) => i.id)).toEqual(['C1']);
    expect(plan?.bug?.expected.map((i) => i.id)).toEqual(['E1', 'E2']);
    expect(plan?.bug?.unchanged.map((i) => i.id)).toEqual(['U1', 'U2']);
    expect(plan?.bug?.reproduction).toContain('ana+work@example.com');
  });
});

/**
 * One fixture per kind of error. Each message must name the file, the field or heading
 * and (for task errors) the task ID.
 */
describe('validation errors', () => {
  it('missing plan.json', async () => {
    const dir = await fixture(FEATURE, noJsonChange, (d) => rm(path.join(d, 'plan.json')));
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toMatch(/^plan\.json: not found/);
  });

  it('invalid JSON', async () => {
    const dir = await fixture(FEATURE, noJsonChange, (d) =>
      writeFile(path.join(d, 'plan.json'), '{ "status": ,'),
    );
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toMatch(/^plan\.json: invalid JSON/);
  });

  it('schema: bad enum value on a task field names file, field and task', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.status = 'finished' as never;
      (j.tasks[1] as unknown as Record<string, unknown>).dependsOn = 'nope';
    });
    const msgs = (await errorsOf(dir)).map(formatIssue);
    expect(msgs).toContain(
      'plan.json › status: must be one of: "draft", "interviewing", "ready-for-review", "approved", "in-progress", "done"',
    );
    expect(msgs).toContain('plan.json › tasks[1].dependsOn [task t-theme-store]: must be array');
  });

  it('schema: missing required task field', async () => {
    const dir = await fixture(FEATURE, (j) => {
      delete (j.tasks[0] as Partial<PlanJson['tasks'][0]>).acceptance;
    });
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toBe(
      'plan.json › tasks[0] [task t-theme-tokens]: missing required field "acceptance"',
    );
  });

  it('kind "project" is rejected with a clear message', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.kind = 'project';
    });
    const errs = await errorsOf(dir);
    expect(errs).toHaveLength(1);
    expect(formatIssue(errs[0]!)).toMatch(
      /^plan\.json › kind: kind "project" is reserved .* not supported in v1/,
    );
  });

  it('id must match the folder name', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.id = 'something-else';
    });
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toBe(
      'plan.json › id: id "something-else" must match the folder name "feature-dark-mode".',
    );
  });

  it('task ID format', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.tasks[0]!.id = 'Theme_Tokens';
      j.tasks[2]!.dependsOn = ['Theme_Tokens', 't-theme-store'];
    });
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toMatch(
      /^plan\.json › tasks\[0\]\.id \[task Theme_Tokens\]: task ID "Theme_Tokens" must match \^t-\[a-z0-9-\]\+\$/,
    );
  });

  it('duplicate task IDs', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.tasks[1]!.id = 't-theme-tokens';
      j.tasks[2]!.dependsOn = ['t-theme-tokens'];
    });
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toBe(
      'plan.json › tasks[1].id [task t-theme-tokens]: task ID "t-theme-tokens" is already used by tasks[0]. Task IDs must be unique.',
    );
  });

  it('unknown dependsOn target', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.tasks[2]!.dependsOn = ['t-theme-tokens', 't-missing'];
    });
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toBe(
      'plan.json › tasks[2].dependsOn[1] [task t-settings-toggle]: unknown task "t-missing". Add a task with that ID or remove it from dependsOn.',
    );
  });

  it('self dependency', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.tasks[0]!.dependsOn = ['t-theme-tokens'];
    });
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toMatch(
      /^plan\.json › tasks\[0\]\.dependsOn\[0\] \[task t-theme-tokens\]: task "t-theme-tokens" depends on itself/,
    );
  });

  it('dependency cycle', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.tasks[0]!.dependsOn = ['t-settings-toggle'];
    });
    const errs = await errorsOf(dir);
    expect(errs).toHaveLength(1);
    expect(formatIssue(errs[0]!)).toBe(
      'plan.json › tasks[0].dependsOn [task t-theme-tokens]: dependency cycle: t-theme-tokens → t-settings-toggle → t-theme-tokens. Remove one of these dependsOn links.',
    );
  });

  it('task references an unknown requirement (feature)', async () => {
    const dir = await fixture(FEATURE, (j) => {
      j.tasks[1]!.requirements = ['R2.1', 'R9.1'];
    });
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toBe(
      'plan.json › tasks[1].requirements[1] [task t-theme-store]: requirement "R9.1" is not defined in requirements.md. Use an existing ID or add it there.',
    );
  });

  it('task references an unknown requirement (bug)', async () => {
    const dir = await fixture(BUG, (j) => {
      j.tasks[2]!.requirements = ['U1', 'U3'];
    });
    const [e] = await errorsOf(dir);
    expect(formatIssue(e!)).toMatch(
      /^plan\.json › tasks\[2\]\.requirements\[1\] \[task t-check-unchanged\]: requirement "U3" is not defined in bugfix\.md/,
    );
  });

  it.each([
    [FEATURE, 'requirements.md'],
    [FEATURE, 'design.md'],
    [BUG, 'bugfix.md'],
    [BUG, 'design.md'],
  ])('missing markdown file for the plan type: %s / %s', async (example, file) => {
    const dir = await fixture(example, noJsonChange, (d) => rm(path.join(d, file)));
    const errs = await errorsOf(dir);
    expect(errs.map(formatIssue)).toContainEqual(
      expect.stringMatching(new RegExp(`^${file.replace('.', '\\.')}: missing\\.`)),
    );
  });

  it('requirements.md: criterion not in EARS form, under the wrong requirement, duplicated', async () => {
    const dir = await fixture(FEATURE, noJsonChange, async (d) => {
      const f = path.join(d, 'requirements.md');
      let md = await readFile(f, 'utf8');
      md = md.replace('THE SYSTEM SHALL apply that theme', 'the theme changes');
      md = md.replace('- **R2.2**', '- **R1.2**');
      md += '\n## R3 Missing criteria\n\nSome text.\n';
      await writeFile(f, md);
    });
    const msgs = (await errorsOf(dir)).map(formatIssue);
    expect(msgs).toContainEqual(
      expect.stringMatching(
        /^requirements\.md › R1\.1 \(line \d+\): acceptance criterion R1\.1 is not in EARS form/,
      ),
    );
    expect(msgs).toContainEqual(
      'requirements.md › ## R2: acceptance criterion R1.2 is under requirement R2. Renumber it as R2.<n> or move it under R1.',
    );
    expect(msgs).toContainEqual(
      expect.stringMatching(
        /^requirements\.md › line \d+: acceptance criterion ID R1\.2 is used twice/,
      ),
    );
    expect(msgs).toContainEqual(
      'requirements.md › ## R3: requirement R3 has no acceptance criteria. Add "- **R3.1** WHEN … THE SYSTEM SHALL …".',
    );
  });

  it('bugfix.md: missing section and malformed item', async () => {
    const dir = await fixture(BUG, noJsonChange, async (d) => {
      const f = path.join(d, 'bugfix.md');
      let md = await readFile(f, 'utf8');
      md = md.replace(/## Unchanged Behavior[\s\S]*?(?=## Reproduction)/, '');
      md = md.replace('THEN the system SHALL sign them in like', 'THEN sign them in like');
      await writeFile(f, md);
    });
    const msgs = (await errorsOf(dir)).map(formatIssue);
    expect(msgs).toContain(
      'bugfix.md › ## Unchanged Behavior (Regression Prevention): missing section "## Unchanged Behavior (Regression Prevention)".',
    );
    expect(msgs).toContainEqual(
      expect.stringMatching(
        /^bugfix\.md › E1 \(line \d+\): item E1 does not follow the template "WHEN <condition> THEN the system SHALL <correct behavior>"/,
      ),
    );
    // Tasks that referenced the removed U items are reported too, by task ID.
    expect(msgs).toContainEqual(
      expect.stringMatching(
        /\[task t-check-unchanged\]: requirement "U1" is not defined in bugfix\.md/,
      ),
    );
  });

  it('IDs inside fenced code blocks are ignored', async () => {
    const dir = await fixture(FEATURE, noJsonChange, async (d) => {
      const f = path.join(d, 'requirements.md');
      await writeFile(
        f,
        (await readFile(f, 'utf8')) + '\n```md\n## R7: example\n- **R7.1** not parsed\n```\n',
      );
    });
    const result = await loadPlan(dir);
    expect(result.ok).toBe(true);
    expect(result.plan?.requirementIds.has('R7')).toBe(false);
  });
});

describe('warnings', () => {
  it('design without a diagram and uncovered requirement are warnings, not errors', async () => {
    const dir = await fixture(
      FEATURE,
      (j) => {
        j.tasks[1]!.requirements = [];
      },
      (d) => writeFile(path.join(d, 'design.md'), '# Design\n\nNo diagram yet.\n'),
    );
    const result = await loadPlan(dir);
    expect(result.ok).toBe(true);
    expect(result.issues.map(formatIssue)).toEqual([
      'warning: design.md: design has no ```mermaid diagram. Add at least one (architecture or broken path).',
      'warning: design.md: the summary has 1 sentence. Write 2 to 5 that explain the plan.',
      'warning: design.md › ## Risks: missing section "## Risks". Add it after the summary with 1 to 3 bullets, or "Nothing worth noting".',
      'warning: design.md › ## Assumptions: missing section "## Assumptions". Add it after the summary with 1 to 3 bullets, or "Nothing worth noting".',
      'warning: plan.json › tasks: no task covers requirement R2 ("Remember the choice").',
    ]);
  });

  const designWarnings = async (design: string) => {
    const dir = await fixture(FEATURE, noJsonChange, (d) =>
      writeFile(path.join(d, 'design.md'), design),
    );
    const result = await loadPlan(dir);
    expect(result.ok).toBe(true);
    return result.issues
      .filter((i) => i.file === 'design.md' && !i.message.includes('mermaid'))
      .map(formatIssue);
  };

  it('accepts a summary, Risks and Assumptions, with "Nothing worth noting"', async () => {
    expect(
      await designWarnings(
        '# Design\n\nOne. Two `a.b` three.\n\n## Risks\n\n- A risk.\n\n## Assumptions\n\nNothing worth noting.\n\n## Details\n\n- x\n- y\n- z\n- w\n',
      ),
    ).toEqual([]);
  });

  it('warns about a missing summary, an overlong one and too many bullets', async () => {
    expect(await designWarnings('# Design\n\n## Risks\n\n- a\n\n## Assumptions\n\n- b\n')).toEqual([
      'warning: design.md: no summary. Start design.md with 2 to 5 sentences that explain the plan, before any ## heading.',
    ]);
    expect(
      await designWarnings(
        'A. B. C. D. E. F.\n\n## Assumptions\n\n## Risks\n\n- 1\n- 2\n- 3\n- 4\n```\n- not a bullet\n```\n',
      ),
    ).toEqual([
      'warning: design.md: the summary has 6 sentences. Keep it to 2 to 5; move detail into sections.',
      'warning: design.md › ## Risks: "## Risks" should come right after the summary.',
      'warning: design.md › ## Risks: 4 bullets. Keep the 1 to 3 that matter most.',
      'warning: design.md › ## Assumptions: "## Assumptions" should come right after ## Risks.',
      'warning: design.md › ## Assumptions: no bullets. List 1 to 3, or write "Nothing worth noting".',
    ]);
  });
});

describe('during the interview', () => {
  const requirementsOnly = (status: string) =>
    fixture(
      FEATURE,
      (j) => {
        j.status = status as PlanJson['status'];
        j.tasks = [];
      },
      (d) => rm(path.join(d, 'design.md')),
    );

  it('validates with only plan.json and the requirements', async () => {
    const result = await loadPlan(await requirementsOnly('interviewing'));
    expect(result.issues.map(formatIssue)).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('needs design.md and covered requirements once the interview is over', async () => {
    const result = await loadPlan(await requirementsOnly('ready-for-review'));
    expect(result.ok).toBe(false);
    expect(result.issues.map(formatIssue)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^design\.md: missing\./),
        expect.stringMatching(/no task covers requirement R1/),
      ]),
    );
  });
});

describe('findCycles', () => {
  it('reports each cycle once and ignores unknown targets', () => {
    const cycles = findCycles([
      { id: 't-a', dependsOn: ['t-b'] },
      { id: 't-b', dependsOn: ['t-c', 't-x'] },
      { id: 't-c', dependsOn: ['t-a'] },
      { id: 't-d', dependsOn: ['t-a'] },
    ]);
    expect(cycles).toEqual([['t-a', 't-b', 't-c']]);
  });
});
