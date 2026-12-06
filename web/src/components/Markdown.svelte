<script lang="ts">
  import { renderMarkdown } from '../lib/markdown.js';
  import { renderDiagrams } from '../renderers/diagrams/index.js';

  let { source }: { source: string } = $props();
  let el = $state<HTMLElement>();
  const html = $derived(renderMarkdown(source));

  $effect(() => {
    void html; // re-run when the content changes
    if (el) void renderDiagrams(el);
  });
</script>

<div class="md" bind:this={el}>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized by DOMPurify -->
  {@html html}
</div>

<style>
  .md :global(:first-child) {
    margin-top: 0;
  }
  .md :global(:last-child) {
    margin-bottom: 0;
  }
  .md :global(h1),
  .md :global(h2),
  .md :global(h3),
  .md :global(h4) {
    margin: 1.2em 0 0.5em;
  }
  .md :global(h1) {
    font-size: 1.3rem;
  }
  .md :global(h2) {
    font-size: 1.15rem;
  }
  .md :global(h3),
  .md :global(h4) {
    font-size: 1rem;
  }
  .md :global(p),
  .md :global(ul),
  .md :global(ol) {
    margin: 0.5em 0;
  }
  .md :global(ul),
  .md :global(ol) {
    padding-left: 1.4em;
  }
  .md :global(pre) {
    background: var(--screen);
    color: var(--screen-ink);
    border: var(--line) solid var(--border);
    border-radius: var(--radius);
    padding: 0.7rem 0.9rem;
    overflow-x: auto;
    font-size: 0.85rem;
  }
  .md :global(pre code) {
    background: none;
    padding: 0;
  }
  .md :global(table) {
    border-collapse: collapse;
    display: block;
    overflow-x: auto;
    max-width: 100%;
    font-size: 0.9rem;
  }
  .md :global(th),
  .md :global(td) {
    border: 1px solid var(--border);
    padding: 0.35rem 0.6rem;
    text-align: left;
    vertical-align: top;
  }
  .md :global(th) {
    background: var(--surface-2);
  }
  .md :global(blockquote) {
    margin: 0.5em 0;
    padding-left: 0.9em;
    border-left: 3px solid var(--border);
    color: var(--muted);
  }
  .md :global(.diagram) {
    margin: 0.8em 0;
    padding: 0.8rem;
    border-radius: var(--card-radius);
    background: var(--screen);
    border: var(--line) solid var(--border);
    box-shadow: inset 0 0 0 4px color-mix(in srgb, var(--screen-line) 18%, transparent);
    overflow-x: auto;
    text-align: center;
    min-height: 3rem;
  }
  .md :global(.diagram svg) {
    max-width: 100%;
    height: auto;
  }
  .md :global(.diagram-note) {
    color: var(--warn);
    font-size: 0.85rem;
    text-align: left;
  }
  .md :global(.diagram pre) {
    text-align: left;
  }
  .md {
    overflow-wrap: anywhere;
  }
</style>
