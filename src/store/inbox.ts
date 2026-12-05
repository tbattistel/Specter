import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { appendJsonl, newId, readJson, readJsonl, withLock, writeJsonAtomic } from './fsutil.js';
import { planState, stateDir } from './paths.js';

/** A comment typed on the page while no agent was waiting. */
export interface Comment {
  id: string;
  plan: string;
  /** What the comment is about: "plan", "design", "R1.2", "t-add-toggle", … */
  target: string;
  text: string;
  createdAt: string;
}

interface Cursor {
  /** IDs of comments already returned by `specter inbox`. */
  read: string[];
}

/** Save a comment to the plan's inbox. Called by the server. */
export async function addComment(
  root: string,
  slug: string,
  input: { target?: string; text: string },
): Promise<Comment> {
  const text = input.text.trim();
  if (!text) throw new Error('comment text is empty');
  const comment: Comment = {
    id: newId('c'),
    plan: slug,
    target: input.target?.trim() || 'plan',
    text,
    createdAt: new Date().toISOString(),
  };
  await withLock(planState.inbox(root, slug), () =>
    appendJsonl(planState.inbox(root, slug), comment),
  );
  return comment;
}

/**
 * Return unread comments, oldest first. Unless `peek`, they are marked read in the same
 * locked step, so each comment is returned exactly once even with concurrent readers.
 */
export async function readInbox(
  root: string,
  slug: string,
  opts: { peek?: boolean } = {},
): Promise<Comment[]> {
  const inbox = planState.inbox(root, slug);
  const cursorFile = planState.inboxCursor(root, slug);
  return withLock(inbox, async () => {
    const all = await readJsonl<Comment>(inbox);
    const cursor = await readJson<Cursor>(cursorFile, { read: [] });
    const read = new Set(cursor.read);
    const unread = all.filter((c) => !read.has(c.id));
    if (!opts.peek && unread.length) {
      await writeJsonAtomic(cursorFile, { read: [...cursor.read, ...unread.map((c) => c.id)] });
    }
    return unread;
  });
}

/** Slugs of every plan that has inbox state. */
export async function plansWithInbox(root: string): Promise<string[]> {
  try {
    const dirs = await readdir(path.join(stateDir(root), 'plans'), { withFileTypes: true });
    return dirs
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}
