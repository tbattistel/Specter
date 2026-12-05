import { describe, expect, it } from 'vitest';
import { addComment, plansWithInbox, readInbox } from '../../src/store/index.js';
import { tempRepo } from '../helpers/tmp.js';

const root = await tempRepo();

describe('inbox', () => {
  it('returns each comment exactly once, even with concurrent readers', async () => {
    for (let i = 0; i < 10; i++) await addComment(root, 'p1', { text: `c${i}`, target: 'R1' });
    const batches = await Promise.all(Array.from({ length: 5 }, () => readInbox(root, 'p1')));
    const texts = batches.flat().map((c) => c.text);
    expect(texts.sort()).toEqual(Array.from({ length: 10 }, (_, i) => `c${i}`).sort());
    expect(await readInbox(root, 'p1')).toEqual([]);
    await addComment(root, 'p1', { text: 'later' });
    expect((await readInbox(root, 'p1')).map((c) => [c.text, c.target])).toEqual([
      ['later', 'plan'],
    ]);
  });

  it('--peek does not mark comments read', async () => {
    await addComment(root, 'p2', { text: 'hello' });
    expect(await readInbox(root, 'p2', { peek: true })).toHaveLength(1);
    expect(await readInbox(root, 'p2')).toHaveLength(1);
    expect(await readInbox(root, 'p2')).toHaveLength(0);
  });

  it('lists plans with inbox state and rejects empty comments', async () => {
    expect(await plansWithInbox(root)).toEqual(['p1', 'p2']);
    await expect(addComment(root, 'p1', { text: '  ' })).rejects.toThrow(/empty/);
  });
});
