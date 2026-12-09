<script lang="ts">
  import type { PlanSnapshot } from '../../../src/watch/index.js';
  import type { Progress } from '../../../src/store/progress.js';
  import type { QuestionsState } from '../../../src/store/questions.js';
  import Markdown from '../components/Markdown.svelte';
  import Section from '../components/Section.svelte';
  import StatusPill from '../components/StatusPill.svelte';
  import TypeBadge from '../components/TypeBadge.svelte';
  import { getPlan, type PlanDetail } from '../lib/api.js';
  import { taskAnchor } from '../lib/coverage.js';
  import { live, onLive } from '../lib/live.svelte.js';
  import { approvePlan } from '../lib/planApi.js';
  import { href, linkClick } from '../lib/router.svelte.js';
  import BugAnalysis from '../plan/BugAnalysis.svelte';
  import QuestionCard from '../plan/QuestionCard.svelte';
  import Requirements from '../plan/Requirements.svelte';
  import TaskList from '../plan/TaskList.svelte';

  let { slug }: { slug: string } = $props();

  let detail = $state<PlanDetail | undefined>();
  let error = $state('');
  let removed = $state(false);
  let approving = $state(false);
  let approveError = $state('');
  /** Sections that just changed on disk, highlighted briefly. */
  let flash = $state<Record<string, boolean>>({});

  type SectionKey = 'overview' | 'requirements' | 'design' | 'tasks';

  /** What each section shows, to tell which ones a live update changed. */
  function sectionKeys(p: PlanSnapshot['plan']): Record<SectionKey, string> {
    return {
      overview: `${p?.json.title}\n${p?.json.overview ?? ''}`,
      requirements:
        (p?.json.type === 'bugfix' ? p?.markdown.bugfix : p?.markdown.requirements) ?? '',
      design: p?.markdown.design ?? '',
      tasks: JSON.stringify(p?.json.tasks ?? []),
    };
  }

  const timers: Record<string, ReturnType<typeof setTimeout>> = {};
  function highlight(keys: SectionKey[]) {
    for (const k of keys) {
      clearTimeout(timers[k]);
      // Off, then on a moment later, so a second change restarts the animation. (A timer,
      // not requestAnimationFrame, which doesn't run while the page is in the background.)
      flash = { ...flash, [k]: false };
      timers[k] = setTimeout(() => {
        flash = { ...flash, [k]: true };
        timers[k] = setTimeout(() => (flash = { ...flash, [k]: false }), 1700);
      }, 20);
    }
  }

  async function load() {
    try {
      detail = await getPlan(slug);
      error = '';
      removed = false;
    } catch (e) {
      error = (e as Error).message;
    }
  }

  function applySnapshot(snap: PlanSnapshot) {
    if (!detail) return void load();
    const before = sectionKeys(detail.plan);
    const after = sectionKeys(snap.plan);
    detail = { ...detail, ...snap };
    highlight((Object.keys(after) as SectionKey[]).filter((k) => before[k] !== after[k]));
  }

  $effect(() => {
    void load();
    const offs = [
      onLive('hello', load),
      onLive<PlanSnapshot>('plan', (snap) => {
        if (snap.slug === slug) applySnapshot(snap);
      }),
      onLive<{ slug: string }>('plan-removed', (d) => {
        if (d.slug === slug) removed = true;
      }),
      onLive<QuestionsState & { slug: string }>('questions', (q) => {
        if (q.slug === slug && detail)
          detail = { ...detail, questions: { current: q.current, history: q.history } };
      }),
      onLive<Progress & { slug: string }>('progress', (p) => {
        if (p.slug === slug && detail) detail = { ...detail, progress: { tasks: p.tasks } };
      }),
    ];
    return () => {
      offs.forEach((off) => off());
      Object.values(timers).forEach(clearTimeout);
    };
  });

  const plan = $derived(detail?.plan?.json);
  const view = $derived(detail?.plan);
  const isBug = $derived(plan?.type === 'bugfix');
  const errors = $derived(detail?.issues.filter((i) => i.severity === 'error') ?? []);
  const listening = $derived(live.listening.plans.includes(slug));
  const canApprove = $derived(
    !!plan && ['draft', 'interviewing', 'ready-for-review'].includes(plan.status),
  );
  const titles = $derived(new Map((plan?.tasks ?? []).map((t) => [t.id, t.title])));
  const toc = $derived([
    { id: 'overview', label: 'Overview' },
    { id: 'requirements', label: isBug ? 'Bug analysis' : 'Requirements' },
    { id: 'design', label: isBug ? 'Fix design' : 'Design' },
    { id: 'tasks', label: 'Tasks' },
  ]);

  async function approve() {
    approving = true;
    approveError = '';
    try {
      await approvePlan(slug);
    } catch (e) {
      approveError = (e as Error).message;
    } finally {
      approving = false;
    }
  }

  function jumpToTask(id: string) {
    const el = document.getElementById(taskAnchor(id));
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', `#${taskAnchor(id)}`);
    el?.focus({ preventScroll: true });
  }

  const StepGraph = import('../graph/StepGraph.svelte');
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
            <code>{issue.file}</code>{issue.field ? ` › ${issue.field}` : ''}{issue.taskId
              ? ` [${issue.taskId}]`
              : ''}: {issue.message}
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if plan && view}
    <div class="layout">
      <nav class="toc" aria-label="Sections">
        {#each toc as item (item.id)}
          <a href="#{item.id}">{item.label}</a>
        {/each}
      </nav>

      <div class="content">
        <header class="plan-head">
          <div class="badges">
            <TypeBadge type={plan.type} />
            <StatusPill status={plan.status} />
            {#if plan.interview.total > 0}
              <span class="muted small">
                {plan.status === 'interviewing'
                  ? `Question ${Math.min(plan.interview.asked + 1, plan.interview.total)} of up to ${plan.interview.total}`
                  : `${plan.interview.asked} question${plan.interview.asked === 1 ? '' : 's'} answered`}
              </span>
            {/if}
            {#if listening}<span class="listening">Agent is listening</span>{/if}
          </div>
          <div class="title-row">
            <h1>{plan.title}</h1>
            {#if canApprove}
              <button
                class="btn primary"
                onclick={approve}
                disabled={approving || !detail.ok}
                title={detail.ok ? 'Approve this plan' : 'Fix the errors before approving'}
              >
                {approving ? 'Approving…' : 'Approve'}
              </button>
            {/if}
          </div>
          {#if approveError}<p class="error-box">{approveError}</p>{/if}
        </header>

        <QuestionCard
          {slug}
          questions={detail.questions}
          interview={plan.interview}
          status={plan.status}
          {listening}
        />

        <Section id="overview" title="Overview" {slug} target="plan" flash={flash.overview}>
          {#if plan.overview}
            <p class="overview">{plan.overview}</p>
          {:else}
            <p class="muted">No overview yet.</p>
          {/if}
        </Section>

        <Section
          id="requirements"
          title={isBug ? 'Bug analysis' : 'Requirements'}
          {slug}
          target={isBug ? 'bug-analysis' : 'requirements'}
          flash={flash.requirements}
        >
          {#if isBug && view.bug}
            <BugAnalysis {slug} bug={view.bug} tasks={plan.tasks} />
          {:else if isBug}
            <p class="muted">No bug analysis yet.</p>
          {:else}
            <Requirements {slug} requirements={view.requirements} tasks={plan.tasks} />
          {/if}
        </Section>

        <Section
          id="design"
          title={isBug ? 'Fix design' : 'Design'}
          {slug}
          target="design"
          flash={flash.design}
        >
          {#if view.markdown.design?.trim()}
            <Markdown source={view.markdown.design.replace(/^#\s+.*\n+/, '')} />
          {:else}
            <p class="muted">No design yet.</p>
          {/if}
        </Section>

        <Section id="tasks" title="Tasks" {slug} target="tasks" flash={flash.tasks}>
          {#if plan.tasks.length}
            {#await StepGraph then m}
              <m.default tasks={plan.tasks} progress={detail.progress} onselect={jumpToTask} />
            {/await}
            <TaskList {slug} tasks={plan.tasks} progress={detail.progress} {titles} />
          {:else}
            <p class="muted">No tasks yet.</p>
          {/if}
        </Section>
      </div>
    </div>
  {/if}
{/if}

<style>
  .back {
    margin: 0 0 1rem;
    font-size: 0.9rem;
  }
  .layout {
    display: grid;
    grid-template-columns: 170px minmax(0, 1fr);
    gap: 1.75rem;
    align-items: start;
  }
  .toc {
    position: sticky;
    top: 1rem;
    display: grid;
    gap: 0.15rem;
    font-size: 0.9rem;
  }
  .toc a {
    color: var(--muted);
    padding: 0.3rem 0.6rem;
    border-left: 3px solid var(--border);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .toc a:hover {
    color: var(--fg);
    border-left-color: var(--accent);
    background: var(--surface);
    text-decoration: none;
  }
  .content {
    min-width: 0;
  }
  .plan-head {
    display: grid;
    gap: 0.5rem;
    margin-bottom: 1rem;
  }
  .title-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }
  .title-row h1 {
    font-size: 1.7rem;
    margin: 0;
    overflow-wrap: anywhere;
    min-width: 0;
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

  @media (max-width: 1023px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
    }
    .toc {
      top: 0;
      z-index: 5;
      display: flex;
      gap: 0.25rem;
      overflow-x: auto;
      padding: 0.45rem 0;
      background: var(--bg);
      border-bottom: 1px solid var(--border);
      scrollbar-width: none;
    }
    .toc a {
      border-left: 0;
      white-space: nowrap;
      background: var(--surface);
    }
  }
  @media (max-width: 480px) {
    .title-row {
      flex-direction: column;
    }
    .title-row h1 {
      font-size: 1.4rem;
    }
  }
</style>
