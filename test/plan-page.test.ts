import { describe, expect, it } from 'vitest';
import type { PlanTask } from '../src/plan/types.js';
import { layout } from '../web/src/graph/layout.js';
import { storyText, tasksCovering } from '../web/src/lib/coverage.js';

const task = (id: string, dependsOn: string[] = [], requirements: string[] = []): PlanTask => ({
  id,
  title: `Task ${id}`,
  description: '',
  dependsOn,
  requirements,
  acceptance: [],
});

describe('task flowchart layout', () => {
  it('lays out a 20-task plan left to right without overlapping nodes', async () => {
    // A mix of chains, fan-out and fan-in.
    const tasks = Array.from({ length: 20 }, (_, i) =>
      task(
        `t-${i}`,
        i === 0 ? [] : [`t-${Math.floor((i - 1) / 2)}`, ...(i % 5 === 0 ? [`t-${i - 1}`] : [])],
      ),
    );
    const l = await layout(tasks);
    expect(l.nodes).toHaveLength(20);
    for (let i = 0; i < l.nodes.length; i++) {
      for (let j = i + 1; j < l.nodes.length; j++) {
        const a = l.nodes[i]!;
        const b = l.nodes[j]!;
        const overlap =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
    // Left to right: every dependency sits left of the task that needs it.
    const x = new Map(l.nodes.map((n) => [n.id, n.x]));
    for (const t of tasks)
      for (const d of t.dependsOn) expect(x.get(d)!).toBeLessThan(x.get(t.id)!);
  });

  it('ignores dependencies on unknown tasks', async () => {
    const l = await layout([task('t-a', ['t-missing'])]);
    expect(l.edges).toEqual([]);
  });
});

describe('requirement coverage', () => {
  const tasks = [task('t-1', [], ['R1']), task('t-2', [], ['R1.2']), task('t-3', [], ['C1'])];

  it('links stories, criteria and bug items to the tasks that cover them', () => {
    expect(tasksCovering(tasks, 'R1').map((t) => t.id)).toEqual(['t-1', 't-2']);
    expect(tasksCovering(tasks, 'R1.2').map((t) => t.id)).toEqual(['t-1', 't-2']);
    expect(tasksCovering(tasks, 'R1.3').map((t) => t.id)).toEqual(['t-1']);
    expect(tasksCovering(tasks, 'R10').map((t) => t.id)).toEqual([]);
    expect(tasksCovering(tasks, 'C1').map((t) => t.id)).toEqual(['t-3']);
  });

  it('strips acceptance criteria from a story, which are shown collapsed instead', () => {
    const body = [
      '**User story:** As a user, I want X.',
      '',
      '### Acceptance criteria',
      '',
      '- **R1.1** WHEN a THE SYSTEM SHALL b.',
      '- **R1.2** WHEN c THE SYSTEM SHALL d.',
    ].join('\n');
    expect(storyText(body)).toBe('**User story:** As a user, I want X.');
  });
});
