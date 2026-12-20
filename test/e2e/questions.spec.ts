import { expect, questionCard, test } from './fixtures.js';

const SLUG = 'dark-mode';

test.beforeEach(async ({ agent }) => {
  await agent.writePlan(SLUG, 'feature-dark-mode', {
    status: 'interviewing',
    interview: { asked: 0, total: 5 },
  });
});

test('question card: timeout and re-run, Skip, an answer between calls, Finish early', async ({
  page,
  agent,
}) => {
  await page.goto(await agent.url(SLUG));
  const card = questionCard(page);

  // `ask` times out (exit 3) but the card stays open; the same command re-attaches.
  const q1 = ['Which themes?', ['Light and dark', 'Light, dark and system']] as const;
  const timedOut = await agent.ask(SLUG, q1[0], [...q1[1]], 1);
  expect(timedOut.code).toBe(3);
  expect(timedOut.json.status).toBe('timeout');
  await expect(card.getByRole('heading', { name: q1[0] })).toBeVisible();
  await expect(card).not.toContainText('Agent is listening');

  const again = agent.ask(SLUG, q1[0], [...q1[1]]);
  await expect(card).toContainText('Agent is listening');
  await card.getByRole('button', { name: 'Skip' }).click();
  const skipped = await again;
  expect(skipped.code).toBe(0);
  expect(skipped.json).toMatchObject({ status: 'skipped', reattached: true });
  await expect(page.getByText('Thinking about your answer…')).toBeVisible();

  // An answer given while no `ask` is running is returned by the next run of the command.
  const q2 = ['Where does the toggle go?', ['Settings page', 'Header']] as const;
  expect((await agent.ask(SLUG, q2[0], [...q2[1]], 1)).code).toBe(3);
  await card.getByRole('button', { name: 'Header' }).click();
  await expect(page.getByText('Thinking about your answer…')).toBeVisible();
  const answered = await agent.ask(SLUG, q2[0], [...q2[1]], 5);
  expect(answered.code).toBe(0);
  expect(answered.json).toMatchObject({ status: 'answered', answer: 'Header', reattached: true });

  // A typed answer.
  const typing = agent.ask(SLUG, 'Anything else?', ['No']);
  await expect(card.getByRole('heading', { name: 'Anything else?' })).toBeVisible();
  await card.getByLabel('Your own answer').fill('Keep the accent colour');
  await card.getByRole('button', { name: 'Send answer' }).click();
  expect((await typing).json).toMatchObject({
    status: 'answered',
    answer: 'Keep the accent colour',
  });

  // Finish early ends the interview.
  const finishing = agent.ask(SLUG, 'Should it animate?', ['Yes', 'No']);
  await expect(card.getByRole('heading', { name: 'Should it animate?' })).toBeVisible();
  await card.getByRole('button', { name: 'Finish early' }).click();
  expect((await finishing).json).toMatchObject({ status: 'finished' });
  await expect(card).toBeHidden();
  await expect(page.getByText('Earlier questions (4)')).toBeVisible();
});

test('a comment typed while no agent is waiting reaches `specter inbox` once', async ({
  page,
  agent,
}) => {
  await page.goto(await agent.url(SLUG));
  const overview = page.locator('#overview');
  await overview
    .getByRole('button', { name: /Comment/ })
    .first()
    .click();
  await overview.getByRole('textbox').fill('Mention the high-contrast mode too');
  await overview.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(overview.getByRole('status')).toHaveText(
    'Saved — your agent will see this next time you message it',
  );

  const comments = await agent.inbox(SLUG);
  expect(comments).toHaveLength(1);
  expect(comments[0]).toMatchObject({ plan: SLUG, text: 'Mention the high-contrast mode too' });
  expect(await agent.inbox(SLUG)).toEqual([]);
});
