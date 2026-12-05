<script lang="ts">
  // The Plan page shell: header and overview, kept live. Task 5 (s-plan-page) adds the
  // requirements or bug analysis, design, tasks, question cards and comments.
  import StatusPill from '../components/StatusPill.svelte';
  import TypeBadge from '../components/TypeBadge.svelte';
  import type { PlanSnapshot } from '../../../src/watch/index.js';
  import { getPlan, type PlanDetail } from '../lib/api.js';
  import { live, onLive } from '../lib/live.svelte.js';
  import { href, linkClick } from '../lib/router.svelte.js';

  let { slug }: { slug: string } = $props();

  let detail = $state<PlanDetail | undefined>();
  let error = $state('');
  let removed = $state(false);

  async function load() {
    try {
      detail = await getPlan(slug);
      error = '';
      removed = false;
    } catch (e) {
      error = (e as Error).message;
    }
  }

  $effect(() => {
    void load();
    const offs = [
      onLive('hello', load),
      onLive<PlanSnapshot>('plan', (snap) => {
        if (snap.slug === slug && detail) detail = { ...detail, ...snap };
        else if (snap.slug === slug) void load();
      }),
      onLive<{ slug: string }>('plan-removed', (d) => {
        if (d.slug === slug) removed = true;
      }),
    ];
    return () => offs.forEach((off) => off());
  });

  const plan = $derived(detail?.plan?.json);
  const errors = $derived(detail?.issues.filter((i) => i.severity === 'error') ?? []);
  const listening = $derived(live.listening.plans.includes(slug));
</script>

<p class="back"><a href={href('/')} onclick={linkClick}>← Plans</a></p>

{#if removed}
  <p class="error-box">This plan's folder was removed.</p>
{/if}

{#if error && !detail}
  <p class="error-box">{error}</p>
{:else if !detail}
  <p class="muted">Loading…</p>
{:else}
  {#if !detail.ok}
    <div class="warn" role="status">
      <strong>
        {detail.stale ? 'Showing the last valid version.' : "This plan can't be shown yet."}
      </strong>
      The files on disk have errors{detail.stale ? ' (probably mid-edit)' : ''}:
      <ul>
        {#each errors.slice(0, 5) as issue, i (i)}
          <li>
            <code>{issue.file}</code>{issue.field ? ` › ${issue.field}` : ''}: {issue.message}
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if plan}
    <header class="plan-head">
      <div class="badges">
        <TypeBadge type={plan.type} />
        <StatusPill status={plan.status} />
        {#if plan.interview.total > 0 && plan.status === 'interviewing'}
          <span class="muted small">Question {plan.interview.asked} of {plan.interview.total}</span>
        {/if}
        {#if listening}
          <span class="listening">Agent is listening</span>
        {/if}
      </div>
      <h1>{plan.title}</h1>
      {#if plan.overview}
        <p class="overview">{plan.overview}</p>
      {/if}
    </header>
    <p class="muted small">
      {plan.tasks.length} tasks. The full plan view arrives in the next build step.
    </p>
  {/if}
{/if}

<style>
  .back {
    margin: 0 0 1rem;
    font-size: 0.9rem;
  }
  .plan-head {
    display: grid;
    gap: 0.5rem;
    margin-bottom: 1rem;
  }
  .plan-head h1 {
    font-size: 1.7rem;
    overflow-wrap: anywhere;
  }
  .badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
  }
  .overview {
    margin: 0;
    font-size: 1.05rem;
    color: color-mix(in srgb, var(--fg) 85%, var(--muted));
  }
  .small {
    font-size: 0.85rem;
  }
  .listening {
    font-size: 0.85rem;
    color: var(--ok);
  }
  .listening::before {
    content: '● ';
  }
  .warn {
    border: 1px solid color-mix(in srgb, var(--warn) 50%, transparent);
    background: color-mix(in srgb, var(--warn) 9%, transparent);
    border-radius: 8px;
    padding: 0.6rem 0.9rem;
    margin-bottom: 1rem;
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  .warn ul {
    margin: 0.4rem 0 0;
    padding-left: 1.2rem;
  }
</style>
