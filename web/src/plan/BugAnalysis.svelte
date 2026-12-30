<script lang="ts">
  import type { BugAnalysis, PlanTask } from '../../../src/plan/types.js';
  import CommentButton from '../components/CommentButton.svelte';
  import Markdown from '../components/Markdown.svelte';
  import { reqAnchor, taskAnchor, tasksCovering } from '../lib/coverage.js';

  let { slug, bug, tasks }: { slug: string; bug: BugAnalysis; tasks: PlanTask[] } = $props();

  const groups = $derived([
    { key: 'current', title: 'Current behavior (defect)', items: bug.current },
    { key: 'expected', title: 'Expected behavior (correct)', items: bug.expected },
    { key: 'unchanged', title: 'Unchanged behavior (must keep working)', items: bug.unchanged },
  ]);
</script>

{#each groups as g (g.key)}
  <div class="group {g.key}">
    <h3>{g.title}</h3>
    <ul>
      {#each g.items as item (item.id)}
        {@const by = tasksCovering(tasks, item.id)}
        <li id={reqAnchor(item.id)} tabindex="-1">
          <span class="rid">{item.id}</span>
          <span>{item.text}</span>
          <span class="links">
            {#each by as t (t.id)}
              <a class="task-link" href="#{taskAnchor(t.id)}">{t.id}</a>
            {/each}
            <CommentButton {slug} target={item.id} label="" />
          </span>
        </li>
      {/each}
    </ul>
  </div>
{/each}

{#if bug.reproduction.trim()}
  <details class="repro">
    <summary>Reproduction</summary>
    <Markdown source={bug.reproduction} />
  </details>
{/if}

<style>
  .group {
    margin-bottom: 0.9rem;
    --c: var(--muted);
  }
  .group.current {
    --c: var(--danger);
  }
  .group.expected {
    --c: var(--ok);
  }
  .group.unchanged {
    --c: var(--status-in-progress);
  }
  h3 {
    font-size: 0.95rem;
    color: var(--c);
    margin: 0 0 0.4rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  li {
    scroll-margin-top: 4.5rem;
    padding: 0.4rem 0.6rem;
    border-left: 3px solid var(--c);
    background: var(--surface-2);
    border-radius: 0 6px 6px 0;
    font-size: 0.93rem;
    overflow-wrap: anywhere;
  }
  li:target {
    outline: 2px solid var(--accent);
  }
  .rid {
    font-family: ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace;
    font-size: 0.8rem;
    color: var(--c);
    margin-right: 0.35rem;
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
  .repro summary {
    cursor: pointer;
    color: var(--muted);
    margin-bottom: 0.4rem;
  }
</style>
