// `npm run promo`: play a short scripted story on the real Specter pages and save it as
// promo/specter-promo.mp4. The coding agent is the scripted one from the end-to-end tests.
// Needs a build, and `npm run promo:setup` once.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { FakeAgent } from '../e2e/agent.js';
import checkBuild from '../e2e/global-setup.js';
import { capture } from './capture.js';
import { problems } from './check.js';
import { checkVoice, encode, type Cut } from './encode.js';
import { describeFile } from './ffmpeg.js';
import { addOverlay, clickOn } from './overlay.js';
import { OUTPUT } from './paths.js';
import { HEIGHT, SCALE, SCENES, WIDTH, type SceneId } from './story.js';

const SLUG = 'dark-mode';
const IDEA = 'add a dark mode to the settings page';
const QUESTIONS = [
  {
    question: 'How should people switch themes?',
    options: ['A Light / Dark / System control', 'A simple on/off switch'],
  },
  {
    question: 'What should the theme be at first?',
    options: ['Follow the system setting', 'Always light'],
  },
];

type Story = Record<SceneId, () => Promise<void>>;

function story(page: Page, agent: FakeAgent, draftId: string): Story {
  const draft = agent.wait(draftId);
  // If a scene fails, these are stopped unfinished. The scene's own error is the one to show.
  draft.catch(() => {});
  const tab = (name: string | RegExp) => page.getByRole('tab', { name });
  const ask = (i: number) => {
    const answer = agent.ask(SLUG, QUESTIONS[i]!.question, QUESTIONS[i]!.options);
    answer.catch(() => {});
    return answer;
  };
  let asking: ReturnType<typeof ask>;

  return {
    async idea() {
      const command = `/make-plan ${IDEA}`;
      await page.waitForTimeout(350);
      for (let i = 1; i <= command.length; i++) {
        await page.evaluate((text) => window.promo.type(text), command.slice(0, i));
        await page.waitForTimeout(28);
      }
      await page.waitForTimeout(250);
      await page.evaluate(() => window.promo.reply('Opening the start page…'));
    },

    async start() {
      await page.evaluate(() => window.promo.hideTerminal());
      await clickOn(page, page.getByLabel('Title', { exact: true }));
      await page.keyboard.type('Dark mode', { delay: 45 });
      await clickOn(page, page.getByRole('radio', { name: 'Big calls only' }));
      await page.waitForTimeout(450);
      await clickOn(page, page.getByRole('button', { name: 'Start Plan' }));
    },

    async interview() {
      await draft;
      const now = new Date().toISOString();
      await agent.writePlan(SLUG, 'feature-dark-mode', {
        draftId,
        title: 'Dark mode',
        status: 'interviewing',
        interview: { asked: 0, total: 2 },
        createdAt: now,
        updatedAt: now,
      });
      asking = ask(0);
      const card = page.locator('section.qcard');
      for (const [i, { question, options }] of QUESTIONS.entries()) {
        await card.getByRole('heading', { name: question }).waitFor();
        // High enough on the screen that the caption doesn't cover it.
        await card.evaluate((el) =>
          window.scrollTo({
            top: el.getBoundingClientRect().top + window.scrollY - 90,
            behavior: 'smooth',
          }),
        );
        await page.waitForTimeout(600);
        await clickOn(page, card.getByRole('button', { name: options[0] }));
        await asking;
        const last = i === QUESTIONS.length - 1;
        await agent.editPlan(SLUG, (plan) => ({
          ...plan,
          interview: { asked: i + 1, total: QUESTIONS.length },
          ...(last ? { status: 'ready-for-review' } : {}),
        }));
        if (!last) asking = ask(i + 1);
      }
    },

    async plan() {
      await clickOn(page, page.getByRole('link', { name: /Open the full plan/ }), 450);
      await page.locator('#requirements').waitFor();
      await page.waitForTimeout(700);
      await clickOn(page, tab('Design'), 450);
      await page.locator('#design').waitFor();
      await page.waitForTimeout(1100);
      await clickOn(page, tab(/Tasks/), 350);
      await page.locator('#tasks').waitFor();
    },

    async run() {
      await clickOn(page, page.getByRole('button', { name: /^Run 3 tasks$/ }), 450);
      // The live transcript opens by itself. Close it, to show the tasks finishing.
      const drawer = page.getByRole('complementary', { name: /^Transcript of/ });
      await drawer.waitFor();
      await page.waitForTimeout(500);
      await clickOn(page, drawer.getByRole('button', { name: /close/i }), 350);
      await page.locator('ol.tasks .check').nth(2).waitFor();
    },

    async end() {
      await page.evaluate(() => window.promo.endCard());
    },
  };
}

/** Play every scene for exactly its time, and return when each one started. */
async function play(page: Page, scenes: Story): Promise<{ cuts: Cut[]; end: number }> {
  const cuts: Cut[] = [];
  let end = Date.now();
  for (const scene of SCENES) {
    cuts.push({ scene, at: end });
    end += scene.seconds * 1000;
    try {
      await page.evaluate((text) => window.promo.caption(text), scene.caption);
      await scenes[scene.id]();
    } catch (error) {
      throw new Error(`Scene "${scene.id}" failed: ${(error as Error).message}`, { cause: error });
    }
    const left = end - Date.now();
    console.log(`${scene.id}: ${(left / 1000).toFixed(1)}s spare of ${scene.seconds}s`);
    if (left < 0) throw new Error(`Scene "${scene.id}" took longer than ${scene.seconds}s`);
    await page.waitForTimeout(left);
  }
  return { cuts, end };
}

async function record(): Promise<void> {
  checkBuild();
  await checkVoice(SCENES);
  const temp = await mkdtemp(path.join(tmpdir(), 'specter-promo-'));
  const agent = await FakeAgent.create();
  // The browser itself is scaled, not the page: zooming the page with CSS misplaces the task
  // graph's arrows, and Playwright's deviceScaleFactor doesn't reach the screencast.
  const browser = await chromium.launch({
    args: [
      `--force-device-scale-factor=${SCALE}`,
      `--window-size=${WIDTH / SCALE},${HEIGHT / SCALE}`,
      '--hide-scrollbars',
    ],
  });
  try {
    await agent.useMockAgent({ delayMs: 500, name: 'your-agent', label: 'Your agent' });
    const page = await browser.newPage({ viewport: null });
    page.setDefaultTimeout(8000);
    await addOverlay(page);
    const { url, draftId } = (await agent.newDraft(IDEA[0]!.toUpperCase() + IDEA.slice(1))).json;
    await page.goto(url);
    await page.getByRole('button', { name: 'Start Plan' }).waitFor();

    const dir = path.join(temp, 'frames');
    await mkdir(dir);
    const stop = await capture(page, dir);
    await page.waitForTimeout(300);
    const { cuts, end } = await play(page, story(page, agent, draftId));
    const frames = await stop();

    await encode({ frames, cuts, end, temp, output: OUTPUT });
    const found = problems(await describeFile(OUTPUT));
    if (found.length) throw new Error(`The video failed its checks:\n- ${found.join('\n- ')}`);
    console.log(`Saved ${path.relative(process.cwd(), OUTPUT)} (${frames.length} frames)`);
  } finally {
    await browser.close();
    await agent.dispose();
    await rm(temp, { recursive: true, force: true, maxRetries: 5 });
  }
}

try {
  await record();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
