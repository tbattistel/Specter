// Everything the promo draws on top of the Specter pages: the cursor, captions, the opening
// terminal and the end card. It lives in a shadow root, so page styles don't reach it.
import type { Locator, Page } from '@playwright/test';
import { SCALE } from './story.js';

interface PromoOverlay {
  move(x: number, y: number, ms: number): void;
  press(): void;
  caption(text: string): void;
  type(text: string): void;
  reply(text: string): void;
  hideTerminal(): void;
  endCard(): void;
}

declare global {
  interface Window {
    promo: PromoOverlay;
  }
}

// Runs in the page. It can't use anything from outside the function.
function install(scale: number) {
  const setup = () => {
    // On a short page, the body's edge cuts off tooltips that hang below it.
    document.body.style.minHeight = '100vh';
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
    // Undo the browser's scale, so sizes here are pixels of the video.
    host.style.setProperty('zoom', String(1 / scale));
    document.documentElement.append(host);
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        :host { font-family: system-ui, 'Segoe UI', Roboto, Arial, sans-serif; }
        .mono { font-family: ui-monospace, 'Cascadia Mono', 'SF Mono', Menlo, Consolas, monospace; }
        .layer { position: absolute; inset: 0; transition: opacity 350ms ease; }
        .hidden { opacity: 0; }

        .terminal { background: #b4b4ae; display: grid; place-items: center; padding-bottom: 70px; }
        .window { width: 900px; height: 330px; background: #1d1d29; color: #dde5c4;
          border: 3px solid #2a2a36; border-radius: 10px 10px 34px 10px;
          box-shadow: 8px 8px 0 #8a8a84; padding: 26px 34px; font-size: 30px; line-height: 1.6; }
        .dots { display: flex; gap: 10px; margin-bottom: 26px; }
        .dots i { width: 14px; height: 14px; border-radius: 50%; background: #55556a; }
        .dots i:first-child { background: #9c2a5f; }
        .prompt { color: #e58bb4; }
        .caret { display: inline-block; width: 15px; height: 32px; background: #dde5c4;
          vertical-align: -6px; margin-left: 3px; }
        .reply { color: #a9b48a; font-size: 25px; margin-top: 14px; }

        .caption { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%);
          background: #1d1d29; color: #fbeef4; font-size: 32px; font-weight: 700;
          padding: 10px 30px 12px; border-radius: 8px 8px 24px 8px; white-space: nowrap;
          border-bottom: 5px solid #9c2a5f; transition: opacity 250ms ease; }

        .end { background: #1d1d29; color: #fbeef4; display: grid; place-content: center;
          justify-items: center; gap: 22px; text-align: center; }
        .name { font-size: 104px; font-weight: 800; font-style: italic; letter-spacing: 8px; }
        .bars { width: 620px; height: 14px; border-top: 5px solid #c43d7c; border-bottom: 5px solid #5468d4; }
        .tag { font-size: 34px; }
        .repo { font-size: 28px; color: #dde5c4; margin-top: 18px; }

        .cursor { position: absolute; left: 0; top: 0; width: 34px; height: 34px;
          transform: translate(1040px, 560px); filter: drop-shadow(0 2px 2px rgb(0 0 0 / 45%)); }
        .ripple { position: absolute; width: 56px; height: 56px; margin: -28px 0 0 -28px;
          border-radius: 50%; border: 5px solid #9c2a5f; opacity: 0; }
      </style>
      <div class="layer terminal">
        <div class="window mono">
          <div class="dots"><i></i><i></i><i></i></div>
          <div><span class="prompt">&gt; </span><span class="typed"></span><span class="caret"></span></div>
          <div class="reply"></div>
        </div>
      </div>
      <div class="caption hidden"></div>
      <div class="ripple"></div>
      <svg class="cursor" viewBox="0 0 24 24"><path d="M4 2v17l4.6-4.2 2.9 6.7 3-1.3-2.9-6.5H18z"
        fill="#fff" stroke="#1d1d29" stroke-width="1.6" stroke-linejoin="round"/></svg>
      <div class="layer end hidden">
        <div class="name mono">SPECTER</div>
        <div class="bars"></div>
        <div class="tag">Spec-driven plans for any coding agent</div>
        <div class="repo mono">github.com/tbattistel/Specter</div>
      </div>`;
    const get = (selector: string) => root.querySelector(selector) as HTMLElement;
    const cursor = get('.cursor');
    const ripple = get('.ripple');
    const caption = get('.caption');

    window.promo = {
      move(pageX, pageY, ms) {
        const [x, y] = [pageX * scale, pageY * scale];
        cursor.style.transition = `transform ${ms}ms cubic-bezier(0.4, 0, 0.2, 1)`;
        cursor.style.transform = `translate(${x - 5}px, ${y - 3}px)`;
        ripple.style.left = `${x}px`;
        ripple.style.top = `${y}px`;
      },
      press() {
        ripple.animate(
          [
            { opacity: 0.9, transform: 'scale(0.3)' },
            { opacity: 0, transform: 'scale(1.2)' },
          ],
          { duration: 450, easing: 'ease-out' },
        );
      },
      caption(text) {
        caption.classList.toggle('hidden', !text);
        if (text) caption.textContent = text;
      },
      type(text) {
        get('.typed').textContent = text;
      },
      reply(text) {
        get('.reply').textContent = text;
      },
      hideTerminal() {
        get('.terminal').classList.add('hidden');
      },
      endCard() {
        cursor.style.display = 'none';
        get('.end').classList.remove('hidden');
      },
    };
  };
  if (document.body) setup();
  else document.addEventListener('DOMContentLoaded', setup);
}

/** Draw the overlay on every page this tab opens. Call before the first navigation. */
export async function addOverlay(page: Page): Promise<void> {
  // esbuild wraps named functions in a helper that doesn't exist in the page.
  await page.addInitScript({ content: 'globalThis.__name = (f) => f;' });
  await page.addInitScript(install, SCALE);
}

/** Move the drawn cursor to an element, then the real mouse, so hover styles match. */
async function pointAt(page: Page, target: Locator, ms = 550): Promise<void> {
  await target.waitFor({ state: 'visible' });
  const box = await target.boundingBox();
  if (!box) throw new Error(`${String(target)} isn't on screen`);
  const x = box.x + Math.min(box.width / 2, 160);
  const y = box.y + box.height / 2;
  await page.evaluate(([x, y, ms]) => window.promo.move(x, y, ms), [x, y, ms] as const);
  await page.waitForTimeout(ms);
  await page.mouse.move(x, y);
}

/** Move to an element and click it, with a ripple. */
export async function clickOn(page: Page, target: Locator, ms?: number): Promise<void> {
  await pointAt(page, target, ms);
  await page.evaluate(() => window.promo.press());
  await target.click();
}
