<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { tabForAnchor, tabFromSearch, withTab, type PlanTab } from '../lib/tabs.js';

  let {
    tabs,
    label = 'Plan',
    children,
  }: {
    /** `waiting`: the tab isn't relevant yet; it opens on "Waiting for requirements". */
    tabs: { id: PlanTab; label: string; count?: number; waiting?: boolean }[];
    label?: string;
    /** The selected tab's content. */
    children: Snippet<[PlanTab]>;
  } = $props();

  let selected = $state<PlanTab>(tabFromSearch(location.search));

  /**
   * Show `tab`. A click or a link adds a history entry, so Back returns to the previous tab
   * and place; arrow keys only replace the current one.
   */
  function select(tab: PlanTab, opts: { focus?: boolean; push?: boolean; hash?: string } = {}) {
    const url = withTab(location.href.split('#')[0]!, tab) + (opts.hash ? `#${opts.hash}` : '');
    if (opts.push && (tab !== selected || opts.hash)) {
      // Remember where this entry was scrolled to, for Back.
      history.replaceState({ ...(history.state ?? {}), scrollY: window.scrollY }, '');
      history.pushState({ scrollY: 0 }, '', url);
    } else {
      history.replaceState(history.state, '', url);
    }
    selected = tab;
    if (opts.focus) document.getElementById(`tab-${tab}`)?.focus();
  }

  // Back and Forward restore the tab, then the target or the scroll position.
  async function popstate(e: PopStateEvent) {
    const tab = tabFromSearch(location.search);
    if (!tabs.some((t) => t.id === tab)) return;
    selected = tab;
    await tick();
    const scrollY = (e.state as { scrollY?: number } | null)?.scrollY;
    if (typeof scrollY === 'number') window.scrollTo(0, scrollY);
    else {
      const id = decodeURIComponent(location.hash.slice(1));
      if (id) document.getElementById(id)?.scrollIntoView({ block: 'start' });
    }
  }

  /** Arrow keys, Home and End move between tabs, as in any tab list. */
  function keydown(e: KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === selected);
    const last = tabs.length - 1;
    const next =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? i === last
          ? 0
          : i + 1
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? i === 0
            ? last
            : i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : -1;
    if (next < 0) return;
    e.preventDefault();
    select(tabs[next]!.id, { focus: true });
  }

  /** Open the tab that holds `id`, then scroll to it and focus it. */
  async function reveal(id: string, push = true) {
    const tab = tabForAnchor(id);
    if (!tab || !tabs.some((t) => t.id === tab)) return false;
    select(tab, { push, hash: id });
    await tick();
    const el = document.getElementById(id);
    if (!el) return false;
    // An acceptance criterion sits in a closed <details>: open it so the target shows.
    for (let p = el.parentElement; p; p = p.parentElement)
      if (p instanceof HTMLDetailsElement) p.open = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
    return true;
  }

  // A link to an anchor on another tab (a requirement chip on a task, a task link on a
  // requirement) opens that tab first.
  function click(e: MouseEvent) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
    const id = a?.getAttribute('href')?.slice(1);
    if (!id || document.getElementById(id)) return;
    if (tabForAnchor(id)) {
      e.preventDefault();
      void reveal(id);
    }
  }

  // An old link with a #task-… or #req-… hash lands on the right tab.
  $effect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id && !document.getElementById(id)) void reveal(id, false);
  });
</script>

<svelte:document onclick={click} />
<svelte:window onpopstate={popstate} />

<div class="plan-tabs">
  <div class="tablist" role="tablist" aria-label={label} aria-orientation="vertical">
    {#each tabs as t (t.id)}
      <button
        type="button"
        role="tab"
        id="tab-{t.id}"
        aria-selected={selected === t.id}
        aria-controls="panel-{t.id}"
        tabindex={selected === t.id ? 0 : -1}
        class:selected={selected === t.id}
        class:waiting={t.waiting}
        title={t.waiting ? 'Waiting for requirements' : undefined}
        aria-describedby={t.waiting ? 'tab-waiting' : undefined}
        onclick={() => select(t.id, { push: true })}
        onkeydown={keydown}
      >
        <span class="text">{t.label}</span>
        {#if t.count}<span class="count" aria-label="{t.count} items">{t.count}</span>{/if}
      </button>
    {/each}
  </div>
  <span id="tab-waiting" hidden>Waiting for requirements</span>
  <div class="panel" role="tabpanel" id="panel-{selected}" aria-labelledby="tab-{selected}">
    {#if tabs.find((t) => t.id === selected)?.waiting}
      <p class="waiting-box" role="status">Waiting for requirements</p>
    {:else}
      {@render children(selected)}
    {/if}
  </div>
</div>

<style>
  .plan-tabs {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 1.25rem;
    align-items: start;
  }
  .tablist {
    position: sticky;
    top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  [role='tab'] {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.4rem;
    padding: 0.8rem 0.35rem;
    border: var(--line) solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--muted);
    cursor: pointer;
  }
  [role='tab'] .text {
    /* Small vertical text, read bottom to top. */
    writing-mode: vertical-rl;
    transform: rotate(180deg);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  /* Lit or waiting shows in the shape of the dot, not only in colour. */
  /* The dot is decoration: an empty alternative keeps it out of the tab's name. */
  [role='tab']::before {
    content: '●';
    content: '●' / '';
    font-size: 0.6rem;
    line-height: 1;
  }
  [role='tab'].waiting::before {
    content: '○';
    content: '○' / '';
  }
  [role='tab'].waiting:not(.selected) {
    opacity: 0.6;
    border-style: dashed;
  }
  .waiting-box {
    margin: 0;
    padding: 2.5rem 1rem;
    text-align: center;
    background: var(--screen);
    color: var(--screen-ink);
    border: var(--line) solid var(--border);
    border-radius: var(--card-radius);
    font-family: var(--font-mono);
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  [role='tab']:hover:not(.selected) {
    color: var(--fg);
    border-color: var(--accent);
  }
  [role='tab'].selected {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-fg);
  }
  .count {
    font-size: 0.65rem;
    font-variant-numeric: tabular-nums;
  }
  .panel {
    min-width: 0;
  }
  @media (max-width: 480px) {
    .plan-tabs {
      gap: 0.6rem;
    }
    [role='tab'] {
      padding: 0.6rem 0.2rem;
    }
  }
</style>
