import { expect, onTab, taskItem, test } from './fixtures.js';

const SLUG = 'dark-mode';

test('the plan page shows one tab at a time, kept in the URL', async ({ page, agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode');
  await page.goto(await agent.url(SLUG));
  const tablist = page.getByRole('tablist', { name: 'Plan' });
  await expect(tablist.getByRole('tab')).toHaveText(['Requirements', 'Design', /Tasks/]);
  await expect(page.getByRole('tab', { name: 'Requirements' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('#requirements')).toBeVisible();
  await expect(page.locator('#design')).toHaveCount(0);

  // The selected tab survives a reload.
  await page.getByRole('tab', { name: 'Design' }).click();
  await expect(page).toHaveURL(/[?&]tab=design/);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Design' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#design')).toBeVisible();
  await expect(page.locator('#requirements')).toHaveCount(0);

  // The keyboard moves between tabs.
  await page.getByRole('tab', { name: 'Design' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('tab', { name: /Tasks/ })).toBeFocused();
  await expect(page.locator('#tasks')).toBeVisible();
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab', { name: 'Requirements' })).toBeFocused();

  // A requirement chip on a task opens the Requirements tab at that requirement.
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  const task = taskItem(page, 'Theme tokens');
  await task.getByRole('button', { name: 'Description' }).click();
  await task.locator('a.req-chip').first().click();
  await expect(page.getByRole('tab', { name: 'Requirements' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('#requirements')).toBeVisible();

  // Nothing scrolls sideways at 420 px.
  await page.setViewportSize({ width: 420, height: 800 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
