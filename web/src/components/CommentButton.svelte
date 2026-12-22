<script lang="ts">
  import { sendComment, type CommentResult } from '../lib/planApi.js';

  let {
    slug,
    target,
    label = 'Comment',
    open = $bindable(false),
    showTrigger = true,
  }: {
    slug: string;
    target: string;
    label?: string;
    /** Whether the comment box is showing; bind it to open or close the box from outside. */
    open?: boolean;
    /** False when another control opens the box, e.g. a toggle in the task list. */
    showTrigger?: boolean;
  } = $props();
  let text = $state('');
  let sending = $state(false);
  let error = $state('');
  let result = $state<CommentResult | undefined>();
  let box = $state<HTMLTextAreaElement>();

  function toggle() {
    open = !open;
  }

  // Each time the box opens, start fresh and put the cursor in it.
  $effect(() => {
    if (open) {
      result = undefined;
      error = '';
      queueMicrotask(() => box?.focus());
    }
  });

  async function send(e?: Event) {
    e?.preventDefault();
    if (!text.trim() || sending) return;
    sending = true;
    error = '';
    try {
      result = await sendComment(slug, target, text);
      text = '';
      open = false;
    } catch (err) {
      error = (err as Error).message;
    } finally {
      sending = false;
    }
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send(e);
    if (e.key === 'Escape') open = false;
  }
</script>

<span class="comment">
  {#if showTrigger}
    <button
      type="button"
      class="trigger"
      aria-expanded={open}
      title="Comment on {target}"
      onclick={toggle}
    >
      💬 {label}
    </button>
  {/if}
  {#if result && !open}
    <span class="chip {result}" role="status">
      {result === 'listening'
        ? 'Agent is listening'
        : 'Saved — your agent will see this next time you message it'}
    </span>
  {/if}
</span>
{#if open}
  <form class="box" onsubmit={send}>
    <textarea
      bind:this={box}
      bind:value={text}
      onkeydown={keydown}
      rows="3"
      aria-label="Comment on {target}"
      placeholder="Comment on {target} for your agent…"></textarea>
    {#if error}<p class="err">{error}</p>{/if}
    <div class="actions">
      <button class="btn primary" type="submit" disabled={!text.trim() || sending}>Send</button>
      <button class="btn" type="button" onclick={() => (open = false)}>Cancel</button>
      <span class="hint">Ctrl+Enter to send</span>
    </div>
  </form>
{/if}

<style>
  .comment {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .trigger {
    border: 1px solid transparent;
    background: none;
    color: var(--muted);
    font-size: 0.78rem;
    padding: 0.1rem 0.4rem;
    border-radius: 6px;
    cursor: pointer;
  }
  .trigger:hover,
  .trigger[aria-expanded='true'] {
    color: var(--fg);
    border-color: var(--border);
  }
  .chip {
    font-size: 0.75rem;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
  }
  .chip.listening {
    color: var(--ok);
    background: color-mix(in srgb, var(--ok) 12%, transparent);
  }
  .chip.saved {
    color: var(--warn);
    background: color-mix(in srgb, var(--warn) 12%, transparent);
  }
  .box {
    display: grid;
    gap: 0.5rem;
    margin: 0.5rem 0;
  }
  textarea {
    width: 100%;
    resize: vertical;
    padding: 0.5rem 0.65rem;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .hint {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .err {
    color: var(--danger);
    margin: 0;
    font-size: 0.85rem;
  }
</style>
