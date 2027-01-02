// The promo's script: what each scene says, and how long it may take.

export interface Scene {
  id: string;
  /** Shown along the bottom of the screen. At most 8 words. */
  caption: string;
  /** The voiceover line. It must end before the scene does. */
  line: string;
  /** How long the scene lasts. */
  seconds: number;
}

export const SCENES = [
  {
    id: 'idea',
    caption: 'Start with an idea',
    line: 'Got an idea? Type make plan in your coding agent.',
    seconds: 4,
  },
  {
    id: 'start',
    caption: 'Choose how much you decide',
    line: 'Say what you want, and how much you want to decide.',
    seconds: 4.5,
  },
  {
    id: 'interview',
    caption: 'Your agent asks. You choose.',
    line: 'Your agent asks a few questions, and you pick the answers.',
    seconds: 5,
  },
  {
    id: 'plan',
    caption: 'Get a full plan, live',
    line: 'You get requirements, a design and tasks, all on one live page.',
    seconds: 5.5,
  },
  {
    id: 'run',
    caption: 'Run the tasks with your agent',
    line: 'Then run the tasks, each in a fresh agent session.',
    seconds: 5,
  },
  {
    id: 'end',
    caption: '',
    line: 'Specter. Plan first, with the agent you already use.',
    seconds: 4.5,
  },
] as const satisfies readonly Scene[];

export type SceneId = (typeof SCENES)[number]['id'];

export const WIDTH = 1280;
export const HEIGHT = 720;
/** How much larger than normal the pages are drawn, so small text is readable. */
export const SCALE = 1.25;
export const MAX_SECONDS = 30;
