<script lang="ts">
  import StatusPill from '../components/StatusPill.svelte';
  import TypeBadge from '../components/TypeBadge.svelte';
  import { createDraft, listPlans, type PlanSummary } from '../lib/api.js';
  import { timeAgo } from '../lib/format.js';
  import { onLive } from '../lib/live.svelte.js';
  import { href, linkClick, navigate } from '../lib/router.svelte.js';

  let plans = $state<PlanSummary[] | undefined>();
  let error = $state('');
  let creating = $state(false);
  let now = $state(Date.now());

  async function load() {
    try {
      plans = await listPlans();
      error = '';
    } catch (e) {
      error = (e as Error).message;
    }
  }

  $effect(() => {
    void load();
    const offs = [
      onLive('hello', load),
      onLive('plan', load),
      onLive('plan-removed', load),
      onLive('progress', load),
    ];
    const tick = setInterval(() => (now = Date.now()), 30_000);
    return () => {
      offs.forEach((off) => off());
      clearInterval(tick);
    };
  });

  async function makePlan() {
    creating = true;
    try {
      const { draft } = await createDraft();
      navigate(`/start/${draft.id}`);
    } catch (e) {
      error = (e as Error).message;
      creating = false;
    }
  }
</script>

<div class="head">
  <h1>Plans</h1>
  <button class="btn primary" onclick={makePlan} disabled={creating}>+ Make plan</button>
</div>

{#if error}
  <p class="error-box">{error}</p>
{/if}

{#if plans === undefined && !error}
  <p class="muted">Loading…</p>
{:else if plans?.length === 0}
  <div class="empty card">
    <h2>No plans yet</h2>
    <p class="muted">
      Click <strong>Make plan</strong>, or type <code>/make-plan</code> in your agent followed by what
      you want to build or fix.
    </p>
  </div>
{:else if plans}
  <ul class="list">
    {#each plans as p (p.slug)}
      <li>
        <a class="row card" href={href(`/plans/${p.slug}`)} onclick={linkClick}>
          {#if p.valid && p.type && p.status}
            <div class="title-line">
              <TypeBadge type={p.type} />
              <span class="title">{p.title}</span>
            </div>
            <div class="meta">
              <StatusPill status={p.status} />
              <span class="progress" title="{p.tasks.succeeded} of {p.tasks.total} tasks done">
                <span class="bar">
                  <span
                    style:width="{p.tasks.total ? (100 * p.tasks.succeeded) / p.tasks.total : 0}%"
                  ></span>
                </span>
                {p.tasks.succeeded}/{p.tasks.total} tasks
              </span>
              <span class="muted when">{timeAgo(p.updatedAt, now)}</span>
            </div>
          {:else}
            <div class="title-line">
              <span class="title">{p.title ?? p.slug}</span>
            </div>
            <div class="meta">
              <span class="invalid">Has errors</span>
              <span class="muted">Run <code>specter validate {p.path}</code></span>
            </div>
          {/if}
        </a>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.25rem;
  }
  .head h1 {
    margin: 0;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.6rem;
  }
  .row {
    display: grid;
    gap: 0.4rem;
    padding: 0.85rem 1rem;
    color: var(--fg);
    text-decoration: none;
    transition:
      transform 0.08s,
      box-shadow 0.08s;
  }
  .row:hover {
    transform: translate(-2px, -2px);
    box-shadow: 6px 6px 0 var(--accent);
    text-decoration: none;
  }
  .title-line {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }
  .title {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1rem;
    font-size: 0.85rem;
  }
  .progress {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--muted);
  }
  .bar {
    width: 84px;
    height: 10px;
    border: 1.5px solid var(--border);
    border-radius: 2px;
    background: var(--screen-2);
    overflow: hidden;
  }
  /* Filled in blocks, like a retro battery meter. */
  .bar > span {
    display: block;
    height: 100%;
    background: repeating-linear-gradient(90deg, var(--screen-line) 0 6px, transparent 6px 8px);
  }
  .when {
    margin-left: auto;
  }
  .invalid {
    color: var(--danger);
  }
  .empty {
    padding: 2rem 1.25rem;
    text-align: center;
  }
</style>
