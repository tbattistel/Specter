import { expect, onTab, taskItem, test } from './fixtures.js';

const SLUG = 'dark-mode';
const TOKENS = 'Theme tokens';
const DESCRIPTION = 'Move every colour into CSS variables';
const CHECK = 'No hard-coded colours remain in components';

test('each task opens one panel at a time from its line of toggles', async ({ page, agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode');
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  const task = taskItem(page, TOKENS);
  const description = task.getByRole('button', { name: 'Description' });
  const checks = task.getByRole('button', { name: /Acceptance checks/ });
  const comment = task.getByRole('button', { name: 'Comment', exact: true });

  // Closed by default: the heading, the status and the toggles only.
  await expect(description).toHaveAttribute('aria-expanded', 'false');
  await expect(task).not.toContainText(DESCRIPTION);
  await expect(task).not.toContainText(CHECK);

  await description.click();
  await expect(description).toHaveAttribute('aria-expanded', 'true');
  await expect(task).toContainText(DESCRIPTION);
  await expect(task).toContainText('t-theme-tokens');

  // Another toggle switches panels.
  await checks.click();
  await expect(checks).toHaveAttribute('aria-expanded', 'true');
  await expect(description).toHaveAttribute('aria-expanded', 'false');
  await expect(task).toContainText(CHECK);
  await expect(task).not.toContainText(DESCRIPTION);

  // A live update keeps the open panel open.
  await agent.writePlan(SLUG, 'feature-dark-mode', { title: 'Dark mode, renamed' });
  await expect(page.locator('.plan-head')).toContainText('Dark mode, renamed');
  await expect(task).toContainText(CHECK);

  // The same toggle closes it; the keyboard works too.
  await checks.focus();
  await page.keyboard.press('Enter');
  await expect(checks).toHaveAttribute('aria-expanded', 'false');
  await expect(task).not.toContainText(CHECK);

  await comment.click();
  await expect(comment).toHaveAttribute('aria-expanded', 'true');
  await expect(task.getByRole('textbox', { name: 'Comment on t-theme-tokens' })).toBeFocused();
  await task.getByRole('button', { name: 'Cancel' }).click();
  await expect(comment).toHaveAttribute('aria-expanded', 'false');
});

test('Expand all and Collapse all open and close every task', async ({ page, agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode', { status: 'in-progress' });
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await expect(page.getByText('3 of 3 selected')).toBeVisible();
  const descriptions = page.locator('ol.tasks').getByRole('button', { name: 'Description' });
  await expect(descriptions).toHaveCount(3);

  await page.getByRole('button', { name: 'Expand all' }).click();
  for (const d of await descriptions.all())
    await expect(d).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Expand all' })).toBeDisabled();

  // Collapse all also closes a panel that isn't the description.
  await taskItem(page, TOKENS)
    .getByRole('button', { name: /Acceptance checks/ })
    .click();
  await page.getByRole('button', { name: 'Collapse all' }).click();
  await expect(taskItem(page, TOKENS)).not.toContainText(CHECK);
  for (const d of await descriptions.all())
    await expect(d).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Collapse all' })).toBeDisabled();

  // The run selection is untouched.
  await expect(page.getByText('3 of 3 selected')).toBeVisible();
});
