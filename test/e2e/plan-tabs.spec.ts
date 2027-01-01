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

test('Design and Tasks wait for the interview, then light up', async ({ page, agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode', {
    status: 'interviewing',
    interview: { asked: 0, total: 2 },
  });
  await page.goto(onTab(await agent.url(SLUG), 'design'));
  const design = page.getByRole('tab', { name: 'Design' });
  const tasks = page.getByRole('tab', { name: /Tasks/ });
  // Waiting is marked by more than colour: a hollow dot, a dashed border and a description.
  await expect(design).toHaveClass(/waiting/);
  await expect(design).toHaveAttribute('aria-describedby', 'tab-waiting');
  await expect(tasks).toHaveClass(/waiting/);
  await expect(page.getByRole('tab', { name: 'Requirements' })).not.toHaveClass(/waiting/);
  // The design is already written, but only the waiting message shows.
  await expect(page.getByRole('tabpanel')).toHaveText('Waiting for requirements');
  await expect(page.locator('#design')).toHaveCount(0);

  await agent.editPlan(SLUG, (p) => ({ ...p, status: 'ready-for-review' }));
  await expect(design).not.toHaveClass(/waiting/);
  await expect(tasks).not.toHaveClass(/waiting/);
  await expect(page.locator('#design')).toBeVisible();
});

test('Back returns to the previous tab and place', async ({ page, agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode');
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  const tasksTab = page.getByRole('tab', { name: /Tasks/ });

  // A requirement chip opens the requirement on its tab; Back returns to the task.
  const task = taskItem(page, 'Theme tokens');
  await task.getByRole('button', { name: 'Description' }).click();
  const chip = task.locator('a.req-chip').first();
  const reqId = (await chip.textContent())!.trim();
  await chip.click();
  await expect(page.locator(`[id="req-${reqId}"]`)).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`#req-${reqId.replace('.', '\\.')}$`));
  await page.goBack();
  await expect(tasksTab).toHaveAttribute('aria-selected', 'true');
  await expect(task).toBeVisible();

  // A tab click is a step too.
  await page.getByRole('tab', { name: 'Design' }).click();
  await expect(page.locator('#design')).toBeVisible();
  await page.goBack();
  await expect(tasksTab).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await expect(page.getByRole('tab', { name: 'Design' })).toHaveAttribute('aria-selected', 'true');

  // An old link with a #task- hash lands on the task.
  const url = new URL(await agent.url(SLUG));
  url.hash = 'task-t-settings-toggle';
  await page.goto(url.toString());
  await expect(tasksTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[id="task-t-settings-toggle"]')).toBeFocused();
});
