<script lang="ts">
  import { untrack } from 'svelte';
  import type { TaskReviewSummary } from '../../../src/store/progress.js';
  import { getTaskDiff, getTaskReview, undoTask, type TaskReview } from '../lib/runApi.js';
  import { reviewLabel, reviewLine } from '../lib/runs.js';

  let {
    slug,
    taskId,
    summary,
    running,
    dependents,
  }: {
    slug: string;
    taskId: string;
    summary: TaskReviewSummary;
    /** A run of this plan is going: Undo waits. */
    running: boolean;
    /** Titles of tasks that depend on this one and have run since. */
    dependents: string[];
  } = $props();

  let open = $state(false);
  let review = $state<TaskReview | undefined>();
  let loadError = $state('');
  let diffs = $state<Record<string, { diff: string; truncated: boolean } | string>>({});
  let shown = $state<string | undefined>();
  let confirming = $state(false);
  let undoing = $state(false);
  let undoError = $state('');

  const label = $derived(reviewLabel(summary));
  const hr = $derived(review?.humanReview);
  const key = $derived(`${taskId}/${summary.attempt}/${summary.undone ? 'u' : ''}`);
  const git = $derived(review && !('unavailable' in review.git) ? review.git : undefined);
  const added = $derived(review?.files.filter((f) => f.status === 'added').length ?? 0);
  const undoText = $derived.by(() => {
    const back = (review?.files.length ?? 0) - added;
    const parts = [];
    if (back) parts.push(`puts back the ${back} file${back === 1 ? '' : 's'} it changed`);
    if (added) parts.push(`deletes the ${added} file${added === 1 ? '' : 's'} it added`);
    return `Undo ${parts.join(' and ')}. Nothing happens if any of them changed since.`;
  });

  // A new attempt or an undo makes the loaded card stale.
  $effect(() => {
    void key;
    review = undefined;
    diffs = {};
    shown = undefined;
    confirming = false;
    if (untrack(() => open)) void load();
  });

  async function load() {
    loadError = '';
    try {
      review = await getTaskReview(slug, taskId, summary.attempt);
    } catch (e) {
      loadError = (e as Error).message;
    }
  }

  function toggle() {
    open = !open;
    if (open && !review) void load();
  }

  async function showDiff(file: string) {
    shown = shown === file ? undefined : file;
    if (!shown || diffs[file]) return;
    try {
      const d = await getTaskDiff(slug, taskId, summary.attempt, file);
      diffs = { ...diffs, [file]: d };
    } catch (e) {
      diffs = { ...diffs, [file]: (e as Error).message };
    }
  }

  async function undo() {
    undoing = true;
    undoError = '';
    try {
      review = await undoTask(slug, taskId, summary.attempt);
      confirming = false;
    } catch (e) {
      undoError = (e as Error).message;
    } finally {
      undoing = false;
    }
  }

  const lineClass = (l: string) =>
    l.startsWith('+++') || l.startsWith('---')
      ? 'meta'
      : l.startsWith('+')
        ? 'add'
        : l.startsWith('-')
          ? 'del'
          : l.startsWith('@@')
            ? 'hunk'
            : '';
  const STATUS: Record<string, string> = {
    added: 'new',
    deleted: 'deleted',
    renamed: 'renamed',
    modified: '',
  };
</script>

{#if !label}
  <p class="unavailable">{reviewLine(summary)}</p>
{:else}
  <section class="card tone-{label.tone}" aria-label="Review of this task's changes">
    <button class="head" type="button" aria-expanded={open} onclick={toggle}>
      <span class="badge">{label.text}</span>
      <span class="line">{reviewLine(summary)}</span>
      {#if summary.attempt > 1}<span class="attempt">attempt {summary.attempt}</span>{/if}
      <span class="chev" aria-hidden="true">{open ? '▾' : '▸'}</span>
    </button>

    {#if open}
      <div class="detail">
        {#if loadError}
          <p class="error">{loadError}</p>
        {:else if !review}
          <p class="muted">Loading…</p>
        {:else}
          {#if hr && (hr.flags.length || hr.weakenedTests.length || hr.mismatch)}
            <h4>Worth a look</h4>
            <ul class="flags">
              {#each hr.flags as f, i (i)}
                <li><b>{f.label}</b> <code>{f.file}</code> <span>{f.reason}</span></li>
              {/each}
              {#each hr.weakenedTests as w, i (i)}
                <li><b>Weaker tests</b> <code>{w.file}</code> <span>{w.reason}</span></li>
              {/each}
              {#if hr.mismatch}<li><b>Mismatch</b> <span>{hr.mismatch}</span></li>{/if}
            </ul>
          {/if}
          {#if review.riskError}
            <p class="error">Risk rules not applied: {review.riskError}</p>
          {/if}

          {#if hr && (hr.focus.length || hr.deviations.length || hr.testsAdded.length)}
            <h4>The agent says</h4>
            <ul class="agent">
              {#each hr.focus as f, i (i)}
                <li>Look at <code>{f.file}{f.line ? `:${f.line}` : ''}</code>: {f.why}</li>
              {/each}
              {#each hr.deviations as d, i (i)}<li>Left the design: {d}</li>{/each}
              {#if hr.testsAdded.length}
                <li>Tests: {hr.testsAdded.join(', ')}</li>
              {/if}
            </ul>
          {/if}

          {#if review.files.length}
            <h4>Files</h4>
            <ul class="files">
              {#each review.files as f (f.path)}
                <li>
                  <button
                    class="file"
                    type="button"
                    aria-expanded={shown === f.path}
                    onclick={() => showDiff(f.path)}
                  >
                    <code>{f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}</code>
                    {#if STATUS[f.status]}<span class="st">{STATUS[f.status]}</span>{/if}
                    <span class="nums">
                      {f.binary ? 'binary' : `+${f.added} −${f.removed}`}
                    </span>
                  </button>
                  {#if shown === f.path}
                    {@const d = diffs[f.path]}
                    {#if d === undefined}
                      <p class="muted">Loading…</p>
                    {:else if typeof d === 'string'}
                      <p class="error">{d}</p>
                    {:else}
                      <pre class="diff">{#each d.diff
                          .replace(/\n$/, '')
                          .split('\n') as l, i (i)}<span class={lineClass(l)}>{l || ' '}</span
                          >{/each}</pre>
                      {#if d.truncated}<p class="muted">Diff cut at 200 KB.</p>{/if}
                    {/if}
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}

          {#if review.undo}
            <p class="muted">
              Undone: put back {review.undo.restored.length} file{review.undo.restored.length === 1
                ? ''
                : 's'}{review.undo.deleted.length
                ? ` and removed ${review.undo.deleted.length} new`
                : ''}.
            </p>
          {:else if git && review.files.length}
            <div class="undo">
              {#if !confirming}
                <button
                  class="btn small"
                  type="button"
                  disabled={running}
                  title={running ? 'Wait for the run to finish first' : undefined}
                  onclick={() => (confirming = true)}
                >
                  Undo this task
                </button>
              {:else}
                <div class="confirm" role="group" aria-label="Confirm undo">
                  <p>{undoText}</p>
                  {#if git.commits}
                    <p>
                      The agent made {git.commits} commit{git.commits === 1 ? '' : 's'}. They stay;
                      the files come back as uncommitted changes.
                    </p>
                  {/if}
                  {#if dependents.length}
                    <p>These tasks build on it and ran since: {dependents.join(', ')}.</p>
                  {/if}
                  <div class="row">
                    <button
                      class="btn small danger"
                      type="button"
                      disabled={undoing || running}
                      onclick={undo}
                    >
                      Undo
                    </button>
                    <button class="btn small" type="button" onclick={() => (confirming = false)}>
                      Keep
                    </button>
                  </div>
                </div>
              {/if}
              {#if undoError}<p class="error">{undoError}</p>{/if}
            </div>
          {/if}
        {/if}
      </div>
    {/if}
  </section>
{/if}

<style>
  .card {
    --tone: var(--muted);
    border: var(--line) solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    min-width: 0;
  }
  .tone-warn {
    --tone: var(--warn);
  }
  .tone-plain {
    --tone: var(--fg);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.6rem;
    width: 100%;
    border: 0;
    background: none;
    padding: 0.35rem 0.6rem;
    font: inherit;
    font-size: 0.82rem;
    color: var(--fg);
    text-align: left;
    cursor: pointer;
  }
  .badge {
    font-weight: 700;
    color: var(--tone);
  }
  .line {
    color: var(--muted);
    flex: 1;
    min-width: 0;
  }
  .attempt,
  .chev {
    color: var(--muted);
  }
  .detail {
    border-top: 1px solid color-mix(in srgb, var(--border) 30%, transparent);
    padding: 0.4rem 0.6rem 0.6rem;
    display: grid;
    gap: 0.35rem;
    font-size: 0.85rem;
    min-width: 0;
  }
  h4 {
    margin: 0.3rem 0 0;
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
  }
  ul {
    margin: 0;
    padding-left: 1.1rem;
    display: grid;
    gap: 0.2rem;
  }
  li {
    overflow-wrap: anywhere;
  }
  code {
    font-family: var(--font-mono);
    font-size: 0.8rem;
  }
  .flags b {
    color: var(--warn);
  }
  .files {
    list-style: none;
    padding: 0;
  }
  .file {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.5rem;
    align-items: baseline;
    width: 100%;
    border: 0;
    background: none;
    padding: 0.1rem 0;
    font: inherit;
    color: var(--navy);
    text-align: left;
    cursor: pointer;
  }
  .file code {
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .st {
    font-size: 0.72rem;
    color: var(--muted);
  }
  .nums {
    margin-left: auto;
    font-size: 0.75rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .diff {
    margin: 0.25rem 0 0.4rem;
    max-height: 24rem;
    overflow: auto;
    padding: 0.4rem 0.5rem;
    background: var(--surface-2);
    border: 1px solid color-mix(in srgb, var(--border) 40%, transparent);
    border-radius: 4px;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.35;
    white-space: pre;
  }
  .diff span {
    display: block;
  }
  .diff .add {
    color: var(--ok);
  }
  .diff .del {
    color: var(--danger);
  }
  .diff .hunk,
  .diff .meta {
    color: var(--muted);
  }
  .undo {
    display: grid;
    gap: 0.35rem;
    margin-top: 0.3rem;
    justify-items: start;
  }
  .confirm {
    display: grid;
    gap: 0.3rem;
  }
  .confirm p {
    margin: 0;
  }
  .row {
    display: flex;
    gap: 0.5rem;
  }
  .btn.small {
    padding: 0.2rem 0.75rem;
    font-size: 0.72rem;
  }
  .btn.danger {
    border-color: var(--danger);
    color: var(--danger);
  }
  .muted,
  .unavailable {
    color: var(--muted);
    margin: 0;
    font-size: 0.8rem;
  }
  .error {
    color: var(--danger);
    margin: 0;
    font-size: 0.85rem;
  }
</style>
