import { expect, onTab, taskItem, taskState, test } from './fixtures.js';

const SLUG = 'dark-mode';
const TOKENS = 'Theme tokens';
const MIGRATION = 'db/migrations/001_theme.sql';

test.beforeEach(async ({ agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode', { status: 'ready-for-review' });
  await agent.useMockAgent({
    script: {
      't-theme-tokens': {
        write: { [MIGRATION]: 'ALTER TABLE users ADD COLUMN theme text;\n' },
        result: {
          reviewFocus: [{ file: MIGRATION, line: 1, why: 'new column with no default' }],
          testsAdded: ['test/theme.test.ts'],
        },
      },
    },
  });
  agent.initGit();
});

test('a finished task shows its review card, a diff and an undo', async ({ page, agent }) => {
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await page.getByRole('button', { name: 'None', exact: true }).click();
  await taskItem(page, TOKENS).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Run 1 task' }).click();
  await expect(taskState(page, TOKENS)).toHaveText(/Done/);

  const card = taskItem(page, TOKENS).getByRole('region', {
    name: "Review of this task's changes",
  });
  await expect(card).toContainText('Needs a look');
  await expect(card).toContainText('1 file · +1 −0 · 2 flags');
  await card.getByRole('button', { name: /Needs a look/ }).click();
  await expect(card).toContainText('Schema and migrations');
  await expect(card).toContainText('no test file changed');
  await expect(card).toContainText('new column with no default');

  await card.getByRole('button', { name: new RegExp(MIGRATION) }).click();
  await expect(card.locator('pre.diff')).toContainText('+ALTER TABLE users ADD COLUMN theme text;');

  await card.getByRole('button', { name: 'Undo this task' }).click();
  await expect(card.getByRole('group', { name: 'Confirm undo' })).toContainText(
    'deletes the 1 file it added',
  );
  await card.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(card).toContainText('Undone');
  await expect(taskState(page, TOKENS)).toHaveText(/Pending/);
  expect(agent.fileExists(MIGRATION)).toBe(false);
});

test('the review card fits a 420 px wide browser', async ({ page, agent }) => {
  await page.setViewportSize({ width: 420, height: 900 });
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await page.getByRole('button', { name: 'None', exact: true }).click();
  await taskItem(page, TOKENS).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Run 1 task' }).click();
  await expect(taskState(page, TOKENS)).toHaveText(/Done/);
  // Run opens the transcript drawer, which covers a narrow page; close it first.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: `Transcript of ${TOKENS}` })).toBeHidden();
  const card = taskItem(page, TOKENS).getByRole('region', {
    name: "Review of this task's changes",
  });
  await card.getByRole('button', { name: /Needs a look/ }).click();
  await card.getByRole('button', { name: new RegExp(MIGRATION) }).click();
  await expect(card.locator('pre.diff')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
