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
    border: 1px solid var(--border);
    border-radius: var(--radius);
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
    font-size: 1.2rem;
  }
  .flash {
    animation: flash 1.6s ease-out;
  }
  @keyframes flash {
    0% {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 35%, transparent);
    }
    100% {
      border-color: var(--border);
      box-shadow: 0 0 0 0 transparent;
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
