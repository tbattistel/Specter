<script lang="ts">
  import type { PlanTask } from '../../../src/plan/types.js';
  import type { Progress } from '../../../src/store/progress.js';
  import CommentButton from '../components/CommentButton.svelte';
  import Markdown from '../components/Markdown.svelte';
  import { reqAnchor, taskAnchor } from '../lib/coverage.js';

  let {
    slug,
    tasks,
    progress,
    titles,
  }: {
    slug: string;
    tasks: PlanTask[];
    progress: Progress;
    /** Task titles by ID, for dependency links. */
    titles: Map<string, string>;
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
    <li class="task status-{st}" id={taskAnchor(t.id)} tabindex="-1">
      <header>
        <span class="num">{i + 1}</span>
        <h3>{t.title}</h3>
        <span class="state">{LABEL[st] ?? st}</span>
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
        {#if progress.tasks[t.id]?.error}
          <p class="error">{progress.tasks[t.id]?.error}</p>
        {/if}
        <CommentButton {slug} target={t.id} />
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
  .error {
    color: var(--danger);
    margin: 0;
    font-size: 0.85rem;
  }
</style>
