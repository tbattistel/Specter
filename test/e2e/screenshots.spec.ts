import { expect, test } from './fixtures.js';

// Full-page screenshots of the two example plans at desktop and narrow widths. They are
// attached to the test report for a visual check; pixel baselines are not compared,
// because fonts and anti-aliasing differ across the three CI operating systems. The
// assertions cover what a screenshot comparison would catch: every section renders,
// diagrams draw, and nothing scrolls sideways.
const PLANS = [
  { slug: 'feature-dark-mode', example: 'feature-dark-mode', sections: ['Requirements', 'Design'] },
  { slug: 'bug-login-crash', example: 'bug-login-crash', sections: ['Bug analysis', 'Fix design'] },
];
const WIDTHS = [1280, 420];

for (const plan of PLANS) {
  for (const width of WIDTHS) {
    test(`${plan.slug} at ${width} px`, async ({ page, agent }, info) => {
      await agent.writePlan(plan.slug, plan.example);
      await page.setViewportSize({ width, height: 800 });
      await page.goto(await agent.url(plan.slug));

      for (const name of ['Overview', ...plan.sections, 'Tasks']) {
        await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
      }
      // The Mermaid diagram in the design and the task flowchart are drawn.
      await expect(page.locator('#design svg').first()).toBeVisible();
      await expect(page.locator('.svelte-flow__node').first()).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, 'no horizontal scrolling').toBeLessThanOrEqual(0);

      await info.attach(`${plan.slug}-${width}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
    });
  }
}
