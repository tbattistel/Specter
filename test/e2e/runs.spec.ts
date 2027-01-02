import { expect, onTab, taskItem, taskState, test } from './fixtures.js';

const SLUG = 'dark-mode';
const TOKENS = 'Theme tokens';
const STORE = 'Theme preference store';
const TOGGLE = 'Settings toggle';

test.beforeEach(async ({ agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode', { status: 'ready-for-review' });
});

test('a single run', async ({ page, agent }) => {
  await agent.useMockAgent();
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await page.getByRole('button', { name: 'None', exact: true }).click();
  await expect(page.getByText('0 of 3 selected')).toBeVisible();
  await taskItem(page, TOKENS).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Run 1 task' }).click();

  await expect(taskState(page, TOKENS)).toHaveText(/Done/);
  await expect(taskState(page, STORE)).toHaveText(/Pending/);
  await expect(page.locator('.plan-head')).toContainText('In progress');
  expect((await agent.readPlan(SLUG)).status).toBe('in-progress');

  await taskItem(page, TOKENS).getByRole('button', { name: 'Transcript' }).click();
  const drawer = page.getByRole('complementary', { name: `Transcript of ${TOKENS}` });
  await expect(drawer).toContainText('Reading the task.');
  await expect(drawer).toContainText('Edit src/theme.css');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('a batch run: a failure pauses the run, then Retry continues', async ({ page, agent }) => {
  await agent.useMockAgent({ script: { 't-theme-store': 'failure' } });
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await expect(page.getByText('3 of 3 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Run 3 tasks' }).click();

  await expect(taskState(page, STORE)).toHaveText(/Failed/);
  await expect(taskState(page, TOKENS)).toHaveText(/Done/);
  await expect(taskState(page, TOGGLE)).toHaveText(/Pending/);
  await expect(page.getByRole('region', { name: 'Run queue' })).toContainText('Paused');
  // Only the task that succeeded shows a checkmark.
  await expect(page.locator('ol.tasks .check')).toHaveCount(1);

  await agent.setScript({});
  await taskItem(page, STORE).getByRole('button', { name: 'Retry' }).click();
  await expect(taskState(page, STORE)).toHaveText(/Done/);
  await expect(taskState(page, TOGGLE)).toHaveText(/Done/);
  await expect(page.locator('.plan-head')).toContainText('Done');
  expect((await agent.readPlan(SLUG)).status).toBe('done');
});

test('signing in from a task that failed because the agent is signed out', async ({
  page,
  agent,
}) => {
  await agent.useMockAgent({
    label: 'Mock agent',
    script: { 't-theme-tokens': 'signed-out' },
    // Stands in for a real login: once it has run, the agent works.
    loginCommand: `node -e "require('fs').writeFileSync('mock-script.json', '{}')"`,
  });
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await page.getByRole('button', { name: 'None', exact: true }).click();
  await taskItem(page, TOKENS).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Run 1 task' }).click();

  const task = taskItem(page, TOKENS);
  await expect(task).toContainText("Mock agent isn't signed in");
  await expect(page.getByText('Agent not signed in')).toBeVisible();
  await page.keyboard.press('Escape');
  await task.getByRole('button', { name: 'Sign in to Mock agent' }).click();
  await expect(task).toContainText('Signed in to Mock agent');
  await task.getByRole('button', { name: 'Retry' }).click();
  await expect(taskState(page, TOKENS)).toHaveText(/Done/);
});

test('closing the tab mid-run changes nothing; reopening shows the run', async ({
  page,
  context,
  agent,
}) => {
  await agent.useMockAgent({ delayMs: 4000 });
  const url = onTab(await agent.url(SLUG), 'tasks');
  await page.goto(url);
  await page.getByRole('button', { name: 'None', exact: true }).click();
  await taskItem(page, TOKENS).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Run 1 task' }).click();
  await expect(taskState(page, TOKENS)).toHaveText(/Running/);
  await page.close();

  const again = await context.newPage();
  await again.goto(url);
  await expect(taskState(again, TOKENS)).toHaveText(/Running/);
  await expect(again.getByRole('region', { name: 'Run queue' })).toContainText('Running 1 of 1');
  await expect(
    taskItem(again, TOKENS).getByRole('button', { name: 'Live transcript' }),
  ).toBeVisible();
  await expect(taskState(again, TOKENS)).toHaveText(/Done/);
});

test('restarting the server mid-run reports the task failed; Resume finishes it', async ({
  page,
  agent,
}) => {
  await agent.useMockAgent({ script: { 't-theme-tokens': 'hang' } });
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await page.getByRole('button', { name: 'None', exact: true }).click();
  await taskItem(page, TOKENS).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Run 1 task' }).click();
  await expect(taskState(page, TOKENS)).toHaveText(/Running/);

  await agent.stop();
  await expect(page.getByText('Offline')).toBeVisible();
  await agent.setScript({});
  // A new server has a new token, so the page is opened from a fresh link.
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await expect(taskState(page, TOKENS)).toHaveText(/Failed/);
  const queue = page.getByRole('region', { name: 'Run queue' });
  await expect(queue).toContainText('Paused');
  await expect(taskItem(page, TOKENS)).toContainText(
    'the server stopped while this task was running',
  );

  await queue.getByRole('button', { name: 'Resume' }).click();
  await expect(taskState(page, TOKENS)).toHaveText(/Done/);
});

test('an agent that is not installed can be installed without restarting', async ({
  page,
  agent,
}) => {
  const install = await agent.useMissingAgent();
  await page.goto(onTab(await agent.url(SLUG), 'tasks'));
  await expect(page.getByRole('combobox')).toHaveValue('fake');
  await expect(page.getByRole('option', { name: 'Fake agent (not installed)' })).toBeAttached();
  const missing = page.getByRole('status').filter({ hasText: "isn't installed" });
  await expect(missing).toContainText("Fake agent isn't installed.");
  await expect(missing.locator('code', { hasText: 'npm i -g fake-acp' })).toBeVisible();
  await expect(missing.getByRole('button', { name: 'Copy' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Run \d+ tasks?$/ })).toBeDisabled();

  await install();
  await missing.getByRole('button', { name: 'Check again' }).click();
  await expect(missing).toBeHidden();
  await expect(page.getByRole('option', { name: 'Fake agent', exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Run 3 tasks' })).toBeEnabled();
});
