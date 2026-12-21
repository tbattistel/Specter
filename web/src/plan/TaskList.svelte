<script lang="ts">
  import type { PlanTask } from '../../../src/plan/types.js';
  import type { Progress } from '../../../src/store/progress.js';
  import CommentButton from '../components/CommentButton.svelte';
  import Markdown from '../components/Markdown.svelte';
  import { reqAnchor, taskAnchor } from '../lib/coverage.js';
  import { laterDependents, type TaskRunUi } from '../lib/runs.js';
  import ReviewCard from './ReviewCard.svelte';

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

  const LABEL: Record<string, string> = {
    pending: 'Pending',
    running: 'Running',
    succeeded: 'Done',
    failed: 'Failed',
    skipped: 'Skipped',
  };
</script>

<ol class="tasks">
  {#each tasks as t, i (t.id)}
    {@const st = progress.tasks[t.id]?.status ?? 'pending'}
    {@const attempts = progress.tasks[t.id]?.attempts ?? 0}
    {@const ctl = run?.controls(t.id)}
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
        {#if t.acceptance.length}
          <details>
            <summary>
              {t.acceptance.length} acceptance check{t.acceptance.length > 1 ? 's' : ''}
            </summary>
            <ul>
              {#each t.acceptance as a, k (k)}<li>{a}</li>{/each}
            </ul>
          </details>
        {/if}
        {#if progress.tasks[t.id]?.error && st === 'failed'}
          <p class="error">{progress.tasks[t.id]?.error}</p>
        {/if}
        <div class="actions">
          {#if run && ctl?.retry}
            <button
              class="btn small"
              type="button"
              disabled={run.busy}
              onclick={() => run.onretry(t.id)}
            >
              Retry
            </button>
          {/if}
          {#if run && ctl?.skip}
            <button
              class="btn small"
              type="button"
              disabled={run.busy}
              onclick={() => run.onskip(t.id)}
            >
              Skip
            </button>
          {/if}
          {#if run && attempts > 0}
            <button class="link" type="button" onclick={() => run.ontranscript(t.id)}>
              {st === 'running' ? 'Live transcript' : 'Transcript'}
            </button>
          {/if}
          <CommentButton {slug} target={t.id} />
        </div>
        {#if run && progress.tasks[t.id]?.review && st !== 'running'}
          <ReviewCard
            {slug}
            taskId={t.id}
            summary={progress.tasks[t.id]!.review!}
            running={!run.selectable}
            dependents={laterDependents(tasks, progress, t.id)}
          />
        {/if}
      </div>
    </li>
  {/each}
</ol>

<style>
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
  summary {
    cursor: pointer;
    color: var(--muted);
    font-size: 0.85rem;
  }
  details ul {
    margin: 0.3rem 0 0;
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
