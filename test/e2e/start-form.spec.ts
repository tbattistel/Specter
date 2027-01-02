import { expect, questionCard, test } from './fixtures.js';

test('the start form uses the full width and fits one screen', async ({ page, agent }) => {
  const created = await agent.newDraft('Add a dark mode to the settings page');
  expect(created.code).toBe(0);

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(created.json.url);
  const title = page.getByLabel('Title', { exact: true });
  const requirements = page.getByRole('textbox', { name: 'Requirements' });
  await expect(requirements).toBeVisible();

  // No empty label column: the boxes start where the form's content starts.
  const form = (await page.locator('form.req').boundingBox())!;
  const titleBox = (await title.boundingBox())!;
  const reqBox = (await requirements.boundingBox())!;
  expect(titleBox.x - form.x).toBeLessThan(24);
  expect(reqBox.x - form.x).toBeLessThan(24);

  // At least twice the old 4.6rem-high box at the old width (form width minus 8.25rem).
  const rem = 16;
  expect(reqBox.width * reqBox.height).toBeGreaterThanOrEqual(
    2 * (form.width - 8.25 * rem - 24) * 4.6 * rem,
  );

  // The options and Start Plan share one line.
  const controls = [
    page.getByRole('radiogroup', { name: 'Type' }),
    page.getByRole('radiogroup', { name: 'Design Involvement' }),
    page.getByLabel('Max questions'),
    page.getByRole('button', { name: 'Start Plan' }),
  ];
  const bottoms = await Promise.all(
    controls.map(async (c) => {
      const b = (await c.boundingBox())!;
      return b.y + b.height;
    }),
  );
  for (const b of bottoms) expect(Math.abs(b - bottoms[0]!)).toBeLessThan(8);

  // The whole form fits in the window.
  const startBox = (await page.getByRole('button', { name: 'Start Plan' }).boundingBox())!;
  expect(startBox.y + startBox.height).toBeLessThanOrEqual(768);

  // At 420 px nothing scrolls sideways.
  await page.setViewportSize({ width: 420, height: 800 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('a tooltip that hangs below the page content shows in full', async ({ page, agent }) => {
  const created = await agent.newDraft('Add a dark mode to the settings page');
  // Taller than the page content, so there is empty window below the form.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(created.json.url);

  for (const name of ['Ask me everything', 'Big calls only', 'You decide']) {
    const option = page.getByRole('radio', { name });
    await page.mouse.move(0, 0);
    await expect(option).toBeVisible();
    await option.hover();

    // The tooltip is a pseudo-element, so work out where its bottom edge is.
    const edge = await option.evaluate((el) => {
      const tip = getComputedStyle(el, '::after');
      const box = el.getBoundingClientRect();
      const px = (value: string) => parseFloat(value) || 0;
      const height =
        tip.boxSizing === 'border-box'
          ? px(tip.height)
          : px(tip.height) +
            px(tip.paddingTop) +
            px(tip.paddingBottom) +
            px(tip.borderTopWidth) +
            px(tip.borderBottomWidth);
      return { x: box.left + el.clientLeft + 10, y: box.top + el.clientTop + px(tip.top) + height };
    });
    expect(edge.y).toBeLessThan(900);

    // Its bottom border is drawn there, where the page was empty before.
    const clip = { x: edge.x, y: edge.y - 4, width: 40, height: 4 };
    const hovered = await page.screenshot({ clip });
    await page.mouse.move(0, 0);
    expect(hovered.equals(await page.screenshot({ clip })), `${name} is cut off`).toBe(false);
  }

  // In a narrow window, a tooltip doesn't make the page scroll sideways.
  await page.setViewportSize({ width: 420, height: 800 });
  await page.getByRole('radio', { name: 'You decide' }).hover();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the form and requirements fold away during the interview', async ({ page, agent }) => {
  const SLUG = 'dark-mode';
  const created = await agent.newDraft('Add a dark mode to the settings page');
  const { draftId, url } = created.json;
  const waiting = agent.wait(draftId);
  await page.goto(url);
  await page.getByLabel('Title', { exact: true }).fill('Dark mode');
  await page.getByLabel('Max questions').fill('2');
  await page.getByRole('button', { name: 'Start Plan' }).click();
  expect((await waiting).code).toBe(0);

  await agent.writeRequirements(SLUG, 'feature-dark-mode', {
    draftId,
    title: 'Dark mode',
    interview: { asked: 0, total: 2 },
  });
  const requirement = page.getByRole('heading', { name: /R1 Switch theme/ });
  const form = page.getByRole('textbox', { name: 'Requirements' });
  const fold = page.getByRole('button', { name: /Dark mode · / });
  await expect(requirement).toBeVisible();
  await expect(fold).toHaveCount(0);

  // The first question folds the form and the requirements into one line.
  const first = agent.ask(SLUG, 'First question?', ['Yes', 'No']);
  const card = questionCard(page);
  await expect(card.getByRole('heading', { name: 'First question?' })).toBeVisible();
  await expect(fold).toHaveText(/Dark mode · 2 requirements/);
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(form).toBeHidden();
  await expect(requirement).toBeHidden();

  // Opened again, it stays open as the next question arrives.
  await fold.click();
  await expect(form).toBeVisible();
  await expect(requirement).toBeVisible();
  await card.getByRole('button', { name: 'Yes' }).click();
  expect((await first).code).toBe(0);
  await agent.editPlan(SLUG, (p) => ({ ...p, interview: { asked: 1, total: 2 } }));
  const second = agent.ask(SLUG, 'Second question?', ['Yes', 'No']);
  await expect(card.getByRole('heading', { name: 'Second question?' })).toBeVisible();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(requirement).toBeVisible();

  // Folded by hand, it opens again when the interview is over.
  await fold.click();
  await expect(requirement).toBeHidden();
  await card.getByRole('button', { name: 'Yes' }).click();
  expect((await second).code).toBe(0);
  await agent.writePlan(SLUG, 'feature-dark-mode', {
    draftId,
    title: 'Dark mode',
    status: 'ready-for-review',
    interview: { asked: 2, total: 2 },
  });
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(requirement).toBeVisible();
});
