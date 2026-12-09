<script lang="ts">
  import type { RunRecord } from '../lib/runApi.js';

  let {
    run,
    titles,
    busy,
    error,
    oncancel,
    onresume,
    ontranscript,
  }: {
    run: RunRecord;
    titles: Map<string, string>;
    busy: boolean;
    error: string;
    oncancel: () => void;
    onresume: () => void;
    ontranscript: (taskId: string) => void;
  } = $props();

  const ICON: Record<string, string> = {
    pending: '○',
    running: '',
    succeeded: '✓',
    failed: '✕',
    skipped: '–',
  };
  const done = $derived(
    run.tasks.filter((t) => t.status === 'succeeded' || t.status === 'skipped').length,
  );
  const canResume = $derived(
    run.status !== 'running' &&
      run.tasks.some((t) => t.status === 'pending' || t.status === 'failed'),
  );
  const heading = $derived(
    run.status === 'running'
      ? `Running ${done + 1} of ${run.tasks.length}`
      : run.status === 'paused'
        ? 'Paused'
        : 'Cancelled',
  );
</script>

<div class="queue card status-{run.status}" role="region" aria-label="Run queue">
  <div class="top">
    <span class="caps">{heading}</span>
    <span class="muted small">{run.agent}</span>
    {#if run.message && run.status !== 'running'}
      <span class="message">{run.message}</span>
    {/if}
    <span class="actions">
      {#if canResume}
        <button class="btn primary" type="button" onclick={onresume} disabled={busy}>Resume</button>
      {/if}
      {#if run.status === 'running' || run.status === 'paused'}
        <button class="btn" type="button" onclick={oncancel} disabled={busy}>Cancel</button>
      {/if}
    </span>
  </div>
  <ol class="chips">
    {#each run.tasks as t (t.id)}
      <li>
        <button
          type="button"
          class="chip st-{t.status}"
          onclick={() => ontranscript(t.id)}
          disabled={!t.attempt}
          title={t.error ?? t.summary ?? t.status}
        >
          {#if t.status === 'running'}<span class="spinner" aria-hidden="true"></span>{:else}<span
              aria-hidden="true"
            >
              {ICON[t.status]}
            </span>{/if}
          {titles.get(t.id) ?? t.id}
          <span class="sr">({t.status})</span>
        </button>
      </li>
    {/each}
  </ol>
  {#if error}<p class="error-box">{error}</p>{/if}
</div>

<style>
  .queue {
    position: sticky;
    bottom: 0.75rem;
    z-index: 10;
    display: grid;
    gap: 0.5rem;
    padding: 0.6rem 0.8rem;
    margin-top: 1rem;
    border-color: var(--status-in-progress);
  }
  .status-paused {
    border-color: var(--danger);
  }
  .status-cancelled {
    border-color: var(--status-draft);
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.8rem;
  }
  .small {
    font-size: 0.8rem;
  }
  .message {
    font-size: 0.88rem;
    color: var(--danger);
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .status-cancelled .message {
    color: var(--muted);
  }
  .actions {
    margin-left: auto;
    display: flex;
    gap: 0.5rem;
  }
  .chips {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .chip {
    --c: var(--status-draft);
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    max-width: 16rem;
    padding: 0.15rem 0.6rem;
    border: 2px solid var(--c);
    border-radius: 999px;
    background: color-mix(in srgb, var(--c) 12%, var(--surface-2));
    font-size: 0.8rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  .chip:disabled {
    cursor: default;
  }
  .st-running {
    --c: var(--status-in-progress);
  }
  .st-succeeded {
    --c: var(--ok);
  }
  .st-failed {
    --c: var(--danger);
  }
  .st-skipped {
    opacity: 0.7;
  }
  .spinner {
    width: 0.75rem;
    height: 0.75rem;
    border: 2px solid var(--c);
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
    flex: none;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .error-box {
    margin: 0;
    font-size: 0.88rem;
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }
</style>
