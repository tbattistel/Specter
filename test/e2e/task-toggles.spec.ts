import { expect, taskItem, test } from './fixtures.js';

const SLUG = 'dark-mode';
const TOKENS = 'Theme tokens';
const DESCRIPTION = 'Move every colour into CSS variables';
const CHECK = 'No hard-coded colours remain in components';

test('each task opens one panel at a time from its line of toggles', async ({ page, agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode');
  await page.goto(await agent.url(SLUG));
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
