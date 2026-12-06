<script lang="ts">
  import type { Snippet } from 'svelte';
  import CommentButton from './CommentButton.svelte';

  let {
    id,
    title,
    slug,
    target,
    flash = false,
    children,
  }: {
    id: string;
    title: string;
    slug: string;
    /** Comment target, e.g. "design". */
    target: string;
    /** Briefly highlight: the section just changed on disk. */
    flash?: boolean;
    children: Snippet;
  } = $props();
</script>

<section {id} class="section" class:flash aria-labelledby="{id}-title">
  <div class="section-head">
    <h2 id="{id}-title">{title}</h2>
    <CommentButton {slug} {target} />
  </div>
  {@render children()}
</section>

<style>
  .section {
    scroll-margin-top: 4.5rem;
    padding: 1.1rem 1.25rem 1.25rem;
    margin-bottom: 1.25rem;
    background: var(--surface);
    border: var(--line) solid var(--border);
    border-radius: var(--card-radius);
    box-shadow: 4px 4px 0 var(--shadow);
    min-width: 0;
  }
  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    margin-bottom: 0.6rem;
  }
  .section-head h2 {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.95rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .flash {
    animation: flash 1.6s ease-out;
  }
  @keyframes flash {
    0% {
      border-color: var(--accent);
      box-shadow: 4px 4px 0 var(--accent);
    }
    100% {
      border-color: var(--border);
      box-shadow: 4px 4px 0 var(--shadow);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .flash {
      animation: none;
      border-color: var(--accent);
    }
  }
  @media (max-width: 480px) {
    .section {
      padding: 0.9rem 0.85rem 1rem;
    }
  }
</style>
