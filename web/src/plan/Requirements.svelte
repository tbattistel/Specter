<script lang="ts">
  import type { PlanTask, Requirement } from '../../../src/plan/types.js';
  import CommentButton from '../components/CommentButton.svelte';
  import Markdown from '../components/Markdown.svelte';
  import { reqAnchor, storyText, taskAnchor, tasksCovering } from '../lib/coverage.js';

  let {
    slug,
    requirements,
    tasks,
  }: { slug: string; requirements: Requirement[]; tasks: PlanTask[] } = $props();
</script>

{#if requirements.length === 0}
  <p class="muted">No requirements yet.</p>
{/if}
<div class="reqs">
  {#each requirements as r (r.id)}
    {@const covering = tasksCovering(tasks, r.id)}
    <article class="req" id={reqAnchor(r.id)} tabindex="-1">
      <header>
        <h3><span class="rid">{r.id}</span> {r.title}</h3>
        <CommentButton {slug} target={r.id} />
      </header>
      <Markdown source={storyText(r.body)} />
      {#if r.criteria.length}
        <details>
          <summary>{r.criteria.length} acceptance criteria</summary>
          <ul class="criteria">
            {#each r.criteria as c (c.id)}
              {@const by = tasksCovering(tasks, c.id)}
              <li id={reqAnchor(c.id)} tabindex="-1">
                <span class="rid">{c.id}</span>
                <span class="ears">{c.text}</span>
                <span class="links">
                  {#each by as t (t.id)}
                    <a class="task-link" href="#{taskAnchor(t.id)}">{t.id}</a>
                  {/each}
                  <CommentButton {slug} target={c.id} label="" />
                </span>
              </li>
            {/each}
          </ul>
        </details>
      {/if}
      <p class="covered">
        {#if covering.length}
          Covered by
          {#each covering as t, i (t.id)}{i ? ', ' : ' '}<a href="#{taskAnchor(t.id)}">
              {t.title}
            </a>{/each}
        {:else}
          <span class="warn-text">Not covered by any task yet</span>
        {/if}
      </p>
    </article>
  {/each}
</div>

<style>
  .reqs {
    display: grid;
    gap: 0.9rem;
  }
  .req {
    scroll-margin-top: 4.5rem;
    border-left: 3px solid var(--border);
    padding-left: 0.9rem;
    min-width: 0;
  }
  .req:target {
    border-left-color: var(--accent);
  }
  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
  }
  h3 {
    font-size: 1rem;
    margin: 0 0 0.3rem;
  }
  .rid {
    font-family: ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace;
    font-size: 0.8rem;
    color: var(--accent);
    margin-right: 0.3rem;
  }
  details {
    margin-top: 0.5rem;
  }
  summary {
    cursor: pointer;
    color: var(--muted);
    font-size: 0.88rem;
  }
  .criteria {
    list-style: none;
    padding: 0;
    margin: 0.5rem 0 0;
    display: grid;
    gap: 0.45rem;
  }
  .criteria li {
    scroll-margin-top: 4.5rem;
    font-size: 0.92rem;
    padding: 0.35rem 0.5rem;
    border-radius: 6px;
    background: var(--surface-2);
    overflow-wrap: anywhere;
  }
  .criteria li:target {
    outline: 2px solid var(--accent);
  }
  .links {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-left: 0.35rem;
    vertical-align: middle;
  }
  .task-link {
    font-family: ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace;
    font-size: 0.75rem;
    padding: 0 0.35rem;
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent) 15%, transparent);
  }
  .covered {
    margin: 0.4rem 0 0;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .warn-text {
    color: var(--warn);
  }
</style>
