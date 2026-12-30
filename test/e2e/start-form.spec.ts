import { expect, test } from './fixtures.js';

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
