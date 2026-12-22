import { expect, test } from './fixtures.js';

// Full-page screenshots of the two example plans at desktop and narrow widths. They are
// attached to the test report for a visual check; pixel baselines are not compared,
// because fonts and anti-aliasing differ across the three CI operating systems. The
// assertions cover what a screenshot comparison would catch: each tab renders its section,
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

      const noSideScroll = async () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
      // Each tab shows only its own section.
      const [reqName, designName] = plan.sections as [string, string];
      for (const [tab, heading] of [
        [reqName, reqName],
        [designName, designName],
        ['Tasks', 'Tasks'],
      ] as const) {
        await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
        await expect(
          page.getByRole('heading', { level: 2, name: heading, exact: true }),
        ).toBeVisible();
        for (const other of [reqName, designName, 'Tasks'].filter((n) => n !== heading)) {
          await expect(
            page.getByRole('heading', { level: 2, name: other, exact: true }),
          ).toHaveCount(0);
        }
        if (tab === designName) await expect(page.locator('#design svg').first()).toBeVisible();
        if (tab === 'Tasks') await expect(page.locator('.svelte-flow__node').first()).toBeVisible();
        expect(await noSideScroll(), `no horizontal scrolling on ${tab}`).toBeLessThanOrEqual(0);
        await info.attach(`${plan.slug}-${width}-${tab}.png`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        });
      }
    });
  }
}
