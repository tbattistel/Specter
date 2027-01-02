import { expect, questionCard, taskItem, test } from './fixtures.js';

const SLUG = 'dark-mode';
const REQUIREMENTS = 'Add a dark mode to the settings page';

test('/make-plan: start page, requirements, three questions, then the design and tasks light up', async ({
  page,
  agent,
}) => {
  // The agent runs `specter new` with the text after /make-plan, opens the URL and waits.
  const created = await agent.newDraft(REQUIREMENTS);
  expect(created.code).toBe(0);
  const { draftId, url } = created.json;
  const waiting = agent.wait(draftId);

  await page.goto(url);
  await expect(page.getByRole('textbox', { name: 'Requirements' })).toHaveValue(REQUIREMENTS);
  await page.getByLabel('Title', { exact: true }).fill('Dark mode');
  await page.getByLabel('Max questions').fill('3');
  await page.getByRole('button', { name: 'Start Plan' }).click();

  const submitted = await waiting;
  expect(submitted.code).toBe(0);
  expect(submitted.json.answers).toMatchObject({
    type: 'feature',
    title: 'Dark mode',
    requirements: REQUIREMENTS,
    involvement: 'key',
    maxQuestions: 3,
  });
  await expect(page.getByRole('status')).toContainText('writing the requirements');

  // The agent writes the requirements first; Design and Tasks wait for the interview.
  await agent.writeRequirements(SLUG, 'feature-dark-mode', {
    draftId,
    title: 'Dark mode',
    interview: { asked: 0, total: 3 },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  await page.getByRole('tab', { name: 'Design' }).click();
  await expect(page).toHaveURL(/[?&]tab=design/);
  await expect(page.getByRole('tab', { name: 'Design' })).toHaveClass(/waiting/);
  await expect(page.getByRole('tabpanel')).toHaveText('Waiting for requirements');
  await page.getByRole('tab', { name: /Tasks/ }).click();
  await expect(page.getByRole('tabpanel')).toHaveText('Waiting for requirements');
  await expect(taskItem(page, 'Settings toggle')).toHaveCount(0);
  await page.getByRole('link', { name: /Open the full plan/ }).click();
  await expect(page).toHaveURL(new RegExp(`/plans/${SLUG}\\?`));
  await expect(page.getByRole('heading', { level: 1, name: 'Dark mode' })).toBeVisible();

  // Three questions, each answered on the page; the agent updates the plan after each.
  const answers = ['Follow the system setting', 'A three-way switch', 'Only the settings page'];
  for (const [i, answer] of answers.entries()) {
    const question = `Question number ${i + 1}?`;
    const asking = agent.ask(SLUG, question, [answer, 'Something else']);
    const card = questionCard(page);
    await expect(card.getByRole('heading', { name: question })).toBeVisible();
    await expect(card).toContainText(`Question ${i + 1} of up to 3`);
    await expect(card).toContainText('Agent is listening');
    await card.getByRole('button', { name: answer }).click();

    const result = await asking;
    expect(result.code).toBe(0);
    expect(result.json).toMatchObject({ status: 'answered', answer });
    await expect(page.getByText('Thinking about your answer…')).toBeVisible();

    await agent.editPlan(SLUG, (p) => ({ ...p, interview: { asked: i + 1, total: 3 } }));
  }

  // Only now does the agent write the design and tasks, from the answers.
  await agent.writePlan(SLUG, 'feature-dark-mode', {
    draftId,
    title: 'Dark mode',
    status: 'ready-for-review',
    interview: { asked: 3, total: 3 },
  });
  for (const [i, answer] of answers.entries())
    await agent.appendToDesign(SLUG, `## Decision ${i + 1}\n\n${answer}.`);

  // The interview is over: Design and Tasks light up without a reload.
  const designTab = page.getByRole('tab', { name: 'Design' });
  await expect(designTab).not.toHaveClass(/waiting/);
  await designTab.click();
  const design = page.locator('#design');
  for (const n of [1, 2, 3]) await expect(design).toContainText(`Decision ${n}`);
  await page.getByRole('tab', { name: 'Requirements' }).click();

  await expect(page.getByText('3 questions answered')).toBeVisible();
  await expect(page.getByText('Earlier questions (3)')).toBeVisible();
  // With the interview over, tasks can run straight away: there is no Approve button.
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await page.getByRole('tab', { name: /Tasks/ }).click();
  await expect(page.getByRole('button', { name: /^Run \d+ tasks?$/ })).toBeVisible();
  expect((await agent.readPlan(SLUG)).status).toBe('ready-for-review');
});

test('Make plan button: the draft waits for a later /make-plan', async ({ page, agent }) => {
  await page.goto(await agent.url());
  await expect(page.getByText('No plans yet')).toBeVisible();
  await page.getByRole('button', { name: '+ Make plan' }).click();
  await expect(page).toHaveURL(/\/start\/d_[a-z0-9]+\?/);
  const draftId = /\/start\/(d_[a-z0-9]+)/.exec(page.url())![1]!;

  await page.getByLabel('Title', { exact: true }).fill('Login crash');
  await page
    .getByRole('textbox', { name: 'Requirements' })
    .fill('The app crashes when the password is empty');
  await page.getByRole('button', { name: 'Start Plan' }).click();
  await expect(page.getByRole('status')).toContainText('Run /make-plan in your agent');
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();

  // Later, `/make-plan` with no text picks up the waiting draft.
  const picked = await agent.newDraft();
  expect(picked.code).toBe(0);
  expect(picked.json).toMatchObject({ draftId, status: 'submitted', reused: true });
  const submitted = await agent.wait(draftId, 5);
  expect(submitted.code).toBe(0);
  expect(submitted.json.answers).toMatchObject({
    type: 'bugfix',
    title: 'Login crash',
    requirements: 'The app crashes when the password is empty',
  });
  await expect(page.getByRole('status')).toContainText('writing the requirements');

  await agent.writePlan('login-crash', 'bug-login-crash', {
    draftId,
    title: 'Login crash',
    status: 'ready-for-review',
  });
  await expect(page.getByRole('link', { name: /Open the full plan/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Fix design' }).click();
  await expect(page.getByRole('tabpanel')).toContainText(
    'Replace the regular expression with the shared helper',
  );
});
