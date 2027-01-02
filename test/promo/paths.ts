import path from 'node:path';
import { REPO } from '../e2e/agent.js';

export const AUDIO = path.join(REPO, 'test', 'promo', 'audio');
export const OUTPUT = path.join(REPO, 'promo', 'specter-promo.mp4');
export const voiceFile = (sceneId: string) => path.join(AUDIO, `${sceneId}.m4a`);
