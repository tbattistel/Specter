import { test as base, expect, type Page } from '@playwright/test';
import { FakeAgent } from './agent.js';

export { expect };

/** Each test gets its own repo, Specter home and server, driven by a fake agent. */
export const test = base.extend<{ agent: FakeAgent }>({
  // Playwright needs the destructured first argument, even when no fixture is used.
  // eslint-disable-next-line no-empty-pattern
  agent: async ({}, use) => {
    const agent = await FakeAgent.create();
    await use(agent);
    await agent.dispose();
  },
});

/** A task in the plan page's task list, by its title. */
export const taskItem = (page: Page, title: string) =>
  page.locator('ol.tasks > li').filter({ has: page.getByRole('heading', { name: title }) });

/** The status label of a task in the task list. */
export const taskState = (page: Page, title: string) => taskItem(page, title).locator('.state');

/** The question card on the plan or start page. */
export const questionCard = (page: Page) => page.locator('section.qcard');

/** A plan page URL opened on one tab (`?tab=` keeps the token). */
export function onTab(url: string, tab: 'requirements' | 'design' | 'tasks'): string {
  const u = new URL(url);
  u.searchParams.set('tab', tab);
  return u.toString();
}
