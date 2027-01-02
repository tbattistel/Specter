<script lang="ts">
  import type { PlanTask } from '../../../src/plan/types.js';
  import type { Progress } from '../../../src/store/progress.js';
  import CommentButton from '../components/CommentButton.svelte';
  import Markdown from '../components/Markdown.svelte';
  import { reqAnchor, taskAnchor } from '../lib/coverage.js';
  import { laterDependents, type TaskRunUi } from '../lib/runs.js';
  import ReviewCard from './ReviewCard.svelte';
  import SignIn from './SignIn.svelte';

  let {
    slug,
    tasks,
    progress,
    titles,
    run,
  }: {
    slug: string;
    tasks: PlanTask[];
    progress: Progress;
    /** Task titles by ID, for dependency links. */
    titles: Map<string, string>;
    run?: TaskRunUi;
  } = $props();

  type Panel = 'description' | 'checks' | 'comment' | 'review';
  /** The one open panel of each task, by task ID. Kept across live updates. */
  let panels = $state<Record<string, Panel | undefined>>({});
  function toggle(id: string, panel: Panel) {
    panels[id] = panels[id] === panel ? undefined : panel;
  }
  /** Open every task's description; leaves the run selection alone. */
  function expandAll() {
    for (const t of tasks) panels[t.id] = 'description';
  }
  /** Close every open panel, whichever it is. */
  function collapseAll() {
    for (const id of Object.keys(panels)) panels[id] = undefined;
  }
  const anyOpen = $derived(tasks.some((t) => panels[t.id]));
  const allExpanded = $derived(
    tasks.length > 0 && tasks.every((t) => panels[t.id] === 'description'),
  );

  // A review that arrives while the page is open (a task just finished) opens by itself,
  // unless another panel of that task is open. Reviews already there on load stay closed.
  // Not reactive on purpose: it only remembers which reviews were already seen.
  let seenReviews: Record<string, true> | undefined;
  $effect(() => {
    const withReview = tasks.filter((t) => progress.tasks[t.id]?.review).map((t) => t.id);
    if (!seenReviews) {
      seenReviews = Object.fromEntries(withReview.map((id) => [id, true as const]));
      return;
    }
    for (const id of withReview) {
      if (seenReviews[id]) continue;
      seenReviews[id] = true;
      if (!panels[id]) panels[id] = 'review';
    }
  });

  const LABEL: Record<string, string> = {
    pending: 'Pending',
    running: 'Running',
    succeeded: 'Done',
    failed: 'Failed',
    skipped: 'Skipped',
  };
</script>

{#if tasks.length > 1}
  <div class="bulk">
    <button class="link" type="button" onclick={expandAll} disabled={allExpanded}>
      Expand all
    </button>
    <button class="link" type="button" onclick={collapseAll} disabled={!anyOpen}>
      Collapse all
    </button>
  </div>
{/if}
<ol class="tasks">
  {#each tasks as t, i (t.id)}
    {@const st = progress.tasks[t.id]?.status ?? 'pending'}
    {@const attempts = progress.tasks[t.id]?.attempts ?? 0}
    {@const ctl = run?.controls(t.id)}
    {@const open = panels[t.id]}
    {@const review = run && st !== 'running' ? progress.tasks[t.id]?.review : undefined}
    {@const pid = (p: Panel) => `${taskAnchor(t.id)}-${p}`}
    <li class="task status-{st}" id={taskAnchor(t.id)} tabindex="-1">
      <header>
        {#if run}
          <input
            type="checkbox"
            class="pick"
            checked={run.selected.includes(t.id)}
            disabled={!run.selectable}
            aria-label="Run {t.title}"
            onchange={(e) => run.ontoggle(t.id, e.currentTarget.checked)}
          />
        {/if}
        <span class="num">{i + 1}</span>
        <h3>{t.title}</h3>
        <span class="state">
          {#if st === 'running'}<span class="spinner" aria-hidden="true"></span>{/if}
          {#if st === 'succeeded'}<span class="check" aria-hidden="true">✓</span>{/if}
          {LABEL[st] ?? st}
        </span>
      </header>
      <div class="body">
        <div class="toggles" role="group" aria-label="{t.title} details">
          <button
            type="button"
            class="toggle"
            class:on={open === 'description'}
            aria-expanded={open === 'description'}
            aria-controls={pid('description')}
            onclick={() => toggle(t.id, 'description')}
          >
            Description
          </button>
          {#if t.acceptance.length}
            <button
              type="button"
              class="toggle"
              class:on={open === 'checks'}
              aria-expanded={open === 'checks'}
              aria-controls={pid('checks')}
              onclick={() => toggle(t.id, 'checks')}
            >
              Acceptance checks <span class="count">{t.acceptance.length}</span>
            </button>
          {/if}
          <button
            type="button"
            class="toggle"
            class:on={open === 'comment'}
            aria-expanded={open === 'comment'}
            aria-controls={pid('comment')}
            onclick={() => toggle(t.id, 'comment')}
          >
            Comment
          </button>
          {#if review}
            <button
              type="button"
              class="toggle"
              class:on={open === 'review'}
              aria-expanded={open === 'review'}
              aria-controls={pid('review')}
              onclick={() => toggle(t.id, 'review')}
            >
              Review
            </button>
          {/if}
          {#if run && attempts > 0}
            <button class="link" type="button" onclick={() => run.ontranscript(t.id)}>
              {st === 'running' ? 'Live transcript' : 'Transcript'}
            </button>
          {/if}
        </div>
        {#if progress.tasks[t.id]?.error && st === 'failed'}
          {@const login = run?.signIn(t.id)}
          <p class="error">{progress.tasks[t.id]?.error}</p>
          {#if login}<SignIn {...login} />{/if}
        {/if}
        {#if run && (ctl?.retry || ctl?.skip)}
          <div class="actions">
            {#if ctl?.retry}
              <button
                class="btn small"
                type="button"
                disabled={run.busy}
                onclick={() => run.onretry(t.id)}
              >
                Retry
              </button>
            {/if}
            {#if ctl?.skip}
              <button
                class="btn small"
                type="button"
                disabled={run.busy}
                onclick={() => run.onskip(t.id)}
              >
                Skip
              </button>
            {/if}
          </div>
        {/if}
        {#if open === 'description'}
          <div class="panel" id={pid('description')}>
            <Markdown source={t.description} />
            <div class="meta">
              <span class="tid">{t.id}</span>
              {#if t.dependsOn.length}
                <span>
                  after
                  {#each t.dependsOn as d, j (d)}{j ? ', ' : ' '}<a href="#{taskAnchor(d)}">
                      {titles.get(d) ?? d}
                    </a>{/each}
                </span>
              {/if}
              {#if t.requirements.length}
                <span class="reqs">
                  covers
                  {#each t.requirements as r (r)}
                    <a class="req-chip" href="#{reqAnchor(r)}">{r}</a>
                  {/each}
                </span>
              {/if}
            </div>
          </div>
        {:else if open === 'checks'}
          <ul class="panel checks" id={pid('checks')}>
            {#each t.acceptance as a, k (k)}<li>{a}</li>{/each}
          </ul>
        {:else if open === 'review' && review && run}
          <div class="panel" id={pid('review')}>
            <ReviewCard
              {slug}
              taskId={t.id}
              summary={review}
              running={!run.selectable}
              dependents={laterDependents(tasks, progress, t.id)}
            />
          </div>
        {/if}
        <div id={pid('comment')} class:panel={open === 'comment'}>
          <CommentButton
            {slug}
            target={t.id}
            showTrigger={false}
            bind:open={() => open === 'comment', (v) => (panels[t.id] = v ? 'comment' : undefined)}
          />
        </div>
      </div>
    </li>
  {/each}
</ol>

<style>
  .bulk {
    display: flex;
    justify-content: flex-end;
    gap: 1rem;
    margin-top: 0.75rem;
  }
  .bulk + .tasks {
    margin-top: 0.4rem;
  }
  .link:disabled {
    color: var(--muted);
    cursor: default;
    text-decoration: none;
  }
  .tasks {
    list-style: none;
    margin: 1rem 0 0;
    padding: 0;
    display: grid;
    gap: 0.6rem;
  }
  .task {
    --c: var(--status-draft);
    scroll-margin-top: 4.5rem;
    border: var(--line) solid var(--border);
    border-left: 6px solid var(--c);
    border-radius: var(--radius) var(--radius) 16px var(--radius);
    padding: 0.6rem 0.85rem 0.7rem;
    background: var(--surface-2);
    min-width: 0;
  }
  .task:target {
    outline: 2px solid var(--accent);
  }
  .status-running {
    --c: var(--status-in-progress);
  }
  .status-succeeded {
    --c: var(--ok);
  }
  .status-failed {
    --c: var(--danger);
  }
  header {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
  }
  .num {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    font-size: 0.85rem;
  }
  h3 {
    font-size: 0.98rem;
    margin: 0;
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .state {
    font-size: 0.75rem;
    color: var(--c);
    white-space: nowrap;
  }
  .body {
    display: grid;
    gap: 0.4rem;
    margin-top: 0.35rem;
    font-size: 0.93rem;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .tid {
    font-family: ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace;
  }
  .reqs {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
  }
  .req-chip {
    font-family: ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace;
    font-size: 0.75rem;
    padding: 0 0.35rem;
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent) 15%, transparent);
  }
  .toggles {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.4rem;
  }
  .toggle {
    border: var(--line) solid var(--border);
    border-radius: 999px;
    background: none;
    padding: 0.1rem 0.6rem;
    font-size: 0.8rem;
    font-weight: 500;
    cursor: pointer;
  }
  .toggle:hover:not(.on) {
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  .toggle.on {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-fg);
    font-weight: 600;
  }
  .count {
    font-variant-numeric: tabular-nums;
    opacity: 0.8;
  }
  .panel {
    display: grid;
    gap: 0.4rem;
  }
  .checks {
    margin: 0;
    padding-left: 1.3rem;
  }
  .pick {
    width: 1.05rem;
    height: 1.05rem;
    accent-color: var(--accent);
    align-self: center;
    flex: none;
  }
  .state {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .check {
    font-weight: 700;
  }
  .spinner {
    width: 0.7rem;
    height: 0.7rem;
    border: 2px solid var(--c);
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.9rem;
  }
  .btn.small {
    padding: 0.2rem 0.75rem;
    font-size: 0.72rem;
  }
  .toggles .link {
    margin-left: 0.3rem;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--navy);
    font-weight: 600;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .link:hover {
    text-decoration: underline;
  }
  .error {
    color: var(--danger);
    margin: 0;
    font-size: 0.85rem;
  }
</style>
