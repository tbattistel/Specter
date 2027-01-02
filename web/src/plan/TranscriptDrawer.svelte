<script lang="ts">
  import type { TranscriptEntry } from '../lib/runApi.js';
  import { transcriptItems } from '../lib/runs.js';

  let {
    taskId,
    title,
    attempt,
    attempts,
    entries,
    running,
    loading,
    error,
    onattempt,
    onclose,
  }: {
    taskId: string;
    title: string;
    attempt: number;
    /** How many attempts the task has had; the picker lists them all. */
    attempts: number;
    entries: TranscriptEntry[];
    /** The agent is working on this attempt now. */
    running: boolean;
    loading: boolean;
    error: string;
    onattempt: (n: number) => void;
    onclose: () => void;
  } = $props();

  const items = $derived(transcriptItems(entries));
  let scroller = $state<HTMLElement>();
  let closeBtn = $state<HTMLButtonElement>();
  /** Keep following new output while the reader is at the bottom. */
  let stick = true;

  $effect(() => {
    closeBtn?.focus({ preventScroll: true });
  });

  $effect(() => {
    void items.length;
    void entries;
    const el = scroller;
    if (el && stick) queueMicrotask(() => (el.scrollTop = el.scrollHeight));
  });

  function onscroll() {
    const el = scroller!;
    stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  }

  const ICON: Record<string, string> = {
    pending: '…',
    in_progress: '⟳',
    completed: '✓',
    failed: '✕',
  };
  const OUTCOME: Record<string, string> = {
    succeeded: 'Succeeded',
    failed: 'Failed',
    'no-result': 'Finished without a result line',
    crashed: 'Agent crashed',
    'signed-out': 'Agent not signed in',
    'timed-out': 'Timed out',
    cancelled: 'Cancelled',
  };
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') onclose();
  }}
/>

<aside class="drawer card" aria-label="Transcript of {title}">
  <header>
    <div class="head-text">
      <span class="caps muted">Transcript {running ? '· live' : ''}</span>
      <strong title={taskId}>{title}</strong>
    </div>
    {#if attempts > 1}
      <label class="attempt">
        <span class="muted">Attempt</span>
        <select value={attempt} onchange={(e) => onattempt(Number(e.currentTarget.value))}>
          {#each Array.from({ length: attempts }, (_, i) => attempts - i) as n (n)}
            <option value={n}>{n}</option>
          {/each}
        </select>
      </label>
    {/if}
    <button class="close" bind:this={closeBtn} onclick={onclose} aria-label="Close transcript">
      ✕
    </button>
  </header>

  <div class="log" bind:this={scroller} {onscroll} aria-live="polite">
    {#if error}
      <p class="error-box">{error}</p>
    {:else if loading && !entries.length}
      <p class="muted">Loading…</p>
    {:else if !items.length}
      <p class="muted">{running ? 'Waiting for the agent…' : 'No transcript for this attempt.'}</p>
    {/if}
    {#each items as item, i (i)}
      {#if item.kind === 'start'}
        <details class="item start">
          <summary>Started <code>{item.agent}</code> — show the prompt</summary>
          <pre>{item.prompt}</pre>
        </details>
      {:else if item.kind === 'message'}
        <div class="item message">{item.text}</div>
      {:else if item.kind === 'thought'}
        <div class="item thought">{item.text}</div>
      {:else if item.kind === 'tool'}
        <div class="item tool status-{item.status}">
          <span class="icon" aria-hidden="true">{ICON[item.status] ?? '•'}</span>
          {item.title}
        </div>
      {:else if item.kind === 'permission'}
        <div class="item permission">Permission {item.decision}: {item.title}</div>
      {:else if item.kind === 'stderr'}
        <pre class="item stderr">{item.text}</pre>
      {:else if item.kind === 'end'}
        <div class="item end outcome-{item.outcome}">
          <strong>{OUTCOME[item.outcome] ?? item.outcome}</strong>
          {#if item.summary}<span>{item.summary}</span>{/if}
          {#if item.error && item.outcome !== 'succeeded' && item.error !== item.summary}<span>
              {item.error}
            </span>{/if}
        </div>
      {/if}
    {/each}
    {#if running && items.length}
      <p class="working muted" aria-hidden="true"><span class="spinner"></span> working…</p>
    {/if}
  </div>
</aside>

<style>
  .drawer {
    position: fixed;
    top: 1rem;
    right: 1rem;
    bottom: 1rem;
    width: min(560px, calc(100vw - 2rem));
    z-index: 30;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0.8rem;
    border-bottom: var(--line) solid var(--border);
  }
  .head-text {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .head-text strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .attempt {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.8rem;
  }
  .close {
    border: var(--line) solid var(--border);
    background: var(--surface-2);
    border-radius: 999px;
    width: 2rem;
    height: 2rem;
    cursor: pointer;
    flex: none;
  }
  .log {
    flex: 1;
    overflow: auto;
    padding: 0.75rem 0.9rem 1rem;
    background: var(--screen);
    color: var(--screen-ink);
    display: grid;
    align-content: start;
    gap: 0.5rem;
    font-size: 0.88rem;
  }
  .item {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .message {
    white-space: pre-wrap;
  }
  .thought {
    white-space: pre-wrap;
    font-style: italic;
    opacity: 0.75;
  }
  .tool,
  .permission {
    font-family: var(--font-mono);
    font-size: 0.8rem;
  }
  .tool .icon {
    display: inline-block;
    width: 1.1em;
  }
  .tool.status-failed {
    color: var(--danger);
  }
  .permission {
    opacity: 0.75;
  }
  pre {
    margin: 0.3rem 0 0;
    white-space: pre-wrap;
    font-family: var(--font-mono);
    font-size: 0.78rem;
  }
  .stderr {
    margin: 0;
    color: var(--muted);
    max-height: 12rem;
    overflow: auto;
  }
  .start summary {
    cursor: pointer;
    font-size: 0.8rem;
  }
  .end {
    display: grid;
    gap: 0.2rem;
    border-top: 2px solid var(--screen-line);
    padding-top: 0.4rem;
  }
  .outcome-succeeded strong {
    color: var(--ok);
  }
  .end:not(.outcome-succeeded) strong {
    color: var(--danger);
  }
  .working {
    margin: 0;
    font-size: 0.8rem;
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .spinner {
    width: 0.8rem;
    height: 0.8rem;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (max-width: 640px) {
    .drawer {
      top: auto;
      left: 0.5rem;
      right: 0.5rem;
      bottom: 0.5rem;
      width: auto;
      height: 70vh;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }
</style>
