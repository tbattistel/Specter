<script lang="ts">
  import type { PlanType } from '../../../src/plan/types.js';
  import type { Progress } from '../../../src/store/progress.js';
  import type { QuestionsState } from '../../../src/store/questions.js';
  import type { PlanSnapshot } from '../../../src/watch/index.js';
  import Markdown from '../components/Markdown.svelte';
  import PlanTabs from '../components/PlanTabs.svelte';
  import { interviewOver } from '../lib/tabs.js';
  import {
    getDraft,
    getPlan,
    listPlans,
    submitDraft,
    type Draft,
    type DraftAnswers,
    type Involvement,
    type PlanDetail,
  } from '../lib/api.js';
  import { taskAnchor } from '../lib/coverage.js';
  import { copyText, guessType } from '../lib/format.js';
  import { live, onLive } from '../lib/live.svelte.js';
  import { href, linkClick } from '../lib/router.svelte.js';
  import BugAnalysis from '../plan/BugAnalysis.svelte';
  import QuestionCard from '../plan/QuestionCard.svelte';
  import Requirements from '../plan/Requirements.svelte';
  import TaskList from '../plan/TaskList.svelte';

  let { draftId }: { draftId: string } = $props();

  const INVOLVEMENT_OPTIONS = [
    {
      value: 'all',
      label: 'Ask me everything',
      tip: 'I want to make all the design decisions. The agent asks about every choice that has real alternatives.',
    },
    {
      value: 'key',
      label: 'Big calls only',
      tip: 'I want to make the key design decisions: scope, architecture and UX. The agent decides the details.',
    },
    {
      value: 'delegate',
      label: 'You decide',
      tip: "I'm delegating the design decisions. The agent asks only if it's stuck.",
    },
  ] as const satisfies readonly { value: Involvement; label: string; tip: string }[];

  const LIMIT_TIP =
    'Most questions the agent may ask. A guideline: it stops sooner when nothing important is left. 0 skips the interview.';

  let draft = $state<Draft | undefined>();
  let loadError = $state('');

  // Form
  let title = $state('');
  let requirements = $state('');
  let typeChosen = $state<PlanType | undefined>();
  let involvement = $state<Involvement>('key');
  let maxQuestions = $state(10);
  let submitting = $state(false);
  let submitError = $state('');
  let copied = $state(false);

  // The plan the agent writes from this draft, shown in the Design and Tasks tabs.
  let slug = $state<string | undefined>();
  let detail = $state<PlanDetail | undefined>();

  const type = $derived(typeChosen ?? guessType(requirements));
  const listening = $derived(live.listening.drafts.includes(draftId));
  const started = $derived(draft !== undefined && draft.status !== 'open');
  const plan = $derived(detail?.plan?.json);
  const design = $derived(detail?.plan?.markdown.design?.replace(/^#\s+.*\n+/, '').trim() ?? '');
  const titles = $derived(new Map((plan?.tasks ?? []).map((t) => [t.id, t.title])));
  const planListening = $derived(!!slug && live.listening.plans.includes(slug));

  /** Plans that existed when the page opened; a new one after starting is ours. */
  let knownSlugs: Set<string> | undefined;

  function isOurs(planSlug: string, planDraftId: string | undefined) {
    return (
      planDraftId === draftId ||
      (draft?.status === 'consumed' && !planDraftId && !!knownSlugs && !knownSlugs.has(planSlug))
    );
  }

  async function loadPlan() {
    if (!slug) return;
    try {
      detail = await getPlan(slug);
    } catch {
      // The plan may be mid-write; the next live update brings it.
    }
  }

  function adopt(planSlug: string) {
    if (slug) return;
    slug = planSlug;
    void loadPlan();
  }

  async function load() {
    try {
      const res = await getDraft(draftId);
      draft = res.draft;
      const a = res.draft.answers;
      if (a) {
        title = a.title;
        requirements = a.requirements;
        typeChosen = a.type;
        involvement = a.involvement;
        maxQuestions = a.maxQuestions;
      } else if (requirements === '' && res.draft.description) {
        requirements = res.draft.description;
      }
      const plans = await listPlans();
      knownSlugs ??= new Set(plans.map((p) => p.slug));
      for (const p of plans) if (isOurs(p.slug, p.draftId)) adopt(p.slug);
      if (slug) void loadPlan();
    } catch (e) {
      loadError = (e as Error).message;
    }
  }

  $effect(() => {
    void load();
    const offs = [
      onLive('hello', load),
      onLive<Draft>('draft', (d) => {
        if (d.id === draftId) draft = d;
      }),
      onLive<PlanSnapshot>('plan', (snap) => {
        if (snap.slug === slug && detail) detail = { ...detail, ...snap };
        else if (isOurs(snap.slug, snap.plan?.json.draftId)) adopt(snap.slug);
      }),
      onLive<QuestionsState & { slug: string }>('questions', (q) => {
        if (q.slug === slug && detail)
          detail = { ...detail, questions: { current: q.current, history: q.history } };
      }),
      onLive<Progress & { slug: string }>('progress', (p) => {
        if (p.slug === slug && detail) detail = { ...detail, progress: { tasks: p.tasks } };
      }),
    ];
    return () => offs.forEach((off) => off());
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    submitError = '';
    if (!title.trim()) {
      submitError = 'Add a title first.';
      return;
    }
    if (!requirements.trim()) {
      submitError = 'Add the requirements, or an issue key or link.';
      return;
    }
    const answers: DraftAnswers = {
      type,
      title: title.trim(),
      requirements: requirements.trim(),
      involvement,
      maxQuestions,
    };
    submitting = true;
    try {
      draft = (await submitDraft(draftId, answers)).draft;
    } catch (err) {
      submitError = (err as Error).message;
    } finally {
      submitting = false;
    }
  }

  async function copyCommand() {
    copied = await copyText('/make-plan');
    if (copied) setTimeout(() => (copied = false), 2000);
  }

  function jumpToTask(id: string) {
    const el = document.getElementById(taskAnchor(id));
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el?.focus({ preventScroll: true });
  }

  const isBug = $derived((plan?.type ?? type) === 'bugfix');
  // Design and Tasks wait until the interview is over, even if the agent has written them.
  const waiting = $derived(!interviewOver(plan?.status));
  const tabs = $derived([
    { id: 'requirements' as const, label: isBug ? 'Bug analysis' : 'Requirements' },
    { id: 'design' as const, label: isBug ? 'Fix design' : 'Design', waiting },
    {
      id: 'tasks' as const,
      label: 'Tasks',
      count: waiting ? undefined : plan?.tasks.length,
      waiting,
    },
  ]);

  // Once the first question arrives, the form and the written requirements fold into one
  // line so the question card is in view. Folding happens once: if the user opens them
  // again they stay open through later questions, and they open again when the interview
  // is over.
  const questionAsked = $derived(!!detail?.questions.current);
  const interviewDone = $derived(interviewOver(plan?.status));
  let reqOpen = $state(true);
  let folded = $state(false);
  let wasDone: boolean | undefined;
  $effect(() => {
    if (!folded && questionAsked && !interviewDone) {
      folded = true;
      reqOpen = false;
    }
  });
  $effect(() => {
    if (interviewDone && wasDone === false) reqOpen = true;
    wasDone = interviewDone;
  });
  const reqCount = $derived.by(() => {
    const m = detail?.plan;
    if (!m) return 0;
    if (plan?.type === 'bugfix' && m.bug)
      return m.bug.current.length + m.bug.expected.length + m.bug.unchanged.length;
    return m.requirements.length;
  });
  const reqSummary = $derived(
    `${plan?.title || title} · ${reqCount} ${
      isBug ? (reqCount === 1 ? 'item' : 'items') : reqCount === 1 ? 'requirement' : 'requirements'
    }`,
  );

  const StepGraph = import('../graph/StepGraph.svelte');
</script>

{#if loadError}
  <p class="error-box">{loadError}</p>
  <p><a href={href('/')} onclick={linkClick}>Back to the plans</a></p>
{:else if !draft}
  <p class="muted">Loading…</p>
{:else}
  {#if slug && plan}
    <!-- On every tab: where the plan stands and the way to its own page. -->
    <div class="status top">
      {#if planListening}<span class="listening">Agent is listening</span>{/if}
      <a href={href(`/plans/${slug}`)} onclick={linkClick}>Open the full plan →</a>
    </div>
  {/if}
  <PlanTabs {tabs}>
    {#snippet children(tab)}
      {#if tab === 'requirements'}
        {#if folded}
          <button
            type="button"
            class="fold"
            aria-expanded={reqOpen}
            aria-controls="start-form start-spec"
            onclick={() => (reqOpen = !reqOpen)}
          >
            <span class="chev" aria-hidden="true">{reqOpen ? '▾' : '▸'}</span>
            <span class="fold-text">{reqSummary}</span>
          </button>
        {/if}
        <form id="start-form" class="req card" onsubmit={submit} hidden={!reqOpen}>
          <label class="row">
            <span class="label">Title</span>
            <!-- svelte-ignore a11y_autofocus -->
            <input class="title" bind:value={title} disabled={started} maxlength="200" autofocus />
          </label>
          <label class="row">
            <span class="label">Requirements</span>
            <textarea
              bind:value={requirements}
              disabled={started}
              rows="7"
              placeholder="Provide an issue key/link or write requirements yourself"></textarea>
          </label>

          <div class="footer">
            <div class="opt">
              <span class="opt-label" id="type-label">Type</span>
              <div class="seg" role="radiogroup" aria-labelledby="type-label">
                {#each [['feature', 'Feature'], ['bugfix', 'Bug']] as const as [value, label] (value)}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={type === value}
                    class:selected={type === value}
                    disabled={started}
                    data-tip={!typeChosen && requirements.trim() && type === value
                      ? 'Guessed from the requirements'
                      : undefined}
                    onclick={() => (typeChosen = value)}
                  >
                    {label}
                  </button>
                {/each}
              </div>
            </div>

            <div class="opt">
              <span class="opt-label" id="involvement-label">Design Involvement</span>
              <div class="seg" role="radiogroup" aria-labelledby="involvement-label">
                {#each INVOLVEMENT_OPTIONS as o (o.value)}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={involvement === o.value}
                    aria-describedby="tip-{o.value}"
                    class:selected={involvement === o.value}
                    disabled={started}
                    data-tip={o.tip}
                    onclick={() => (involvement = o.value)}
                  >
                    {o.label}
                  </button>
                {/each}
              </div>
            </div>

            <label class="opt" data-tip={LIMIT_TIP}>
              <span class="opt-label">Max questions</span>
              <input
                class="limit"
                type="number"
                min="0"
                max="20"
                bind:value={maxQuestions}
                disabled={started}
                aria-describedby="tip-limit"
              />
            </label>

            <button class="btn primary start" type="submit" disabled={submitting || started}>
              {started ? 'Started' : submitting ? 'Starting…' : 'Start Plan'}
            </button>
          </div>
          {#if submitError}<p class="error-box small">{submitError}</p>{/if}
        </form>

        {#if started && !slug}
          <div class="status" role="status">
            {#if listening || draft?.status === 'consumed'}
              <span class="spinner" aria-hidden="true"></span>
              Your agent is reading the repo and writing the requirements…
            {:else}
              Saved. Run <code>/make-plan</code> in your agent to continue.
              <button class="btn small-btn" onclick={copyCommand}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            {/if}
          </div>
        {:else if slug && plan}
          {#if detail}
            <QuestionCard
              {slug}
              questions={detail.questions}
              interview={plan.interview}
              status={plan.status}
              listening={planListening}
            />
          {/if}
        {/if}
        {#if slug && detail?.plan}
          <section id="start-spec" class="spec" hidden={!reqOpen}>
            {#if plan?.type === 'bugfix' && detail.plan.bug}
              <BugAnalysis {slug} bug={detail.plan.bug} tasks={plan.tasks} />
            {:else if plan?.type !== 'bugfix'}
              <Requirements
                {slug}
                requirements={detail.plan.requirements}
                tasks={plan?.tasks ?? []}
              />
            {/if}
          </section>
        {/if}
      {:else if tab === 'design'}
        <div class="panel">
          {#if design}
            <Markdown source={design} />
          {:else}
            <p class="empty">
              {started
                ? 'The design appears here as your agent writes it.'
                : 'The design appears here after you start the plan.'}
            </p>
          {/if}
        </div>
      {:else}
        <div class="panel">
          {#if slug && plan?.tasks.length && detail}
            {#await StepGraph then m}
              <m.default tasks={plan.tasks} progress={detail.progress} onselect={jumpToTask} />
            {/await}
            <TaskList {slug} tasks={plan.tasks} progress={detail.progress} {titles} />
          {:else}
            <p class="empty">
              {started
                ? 'Tasks appear here as your agent writes them.'
                : 'Tasks appear here after you start the plan.'}
            </p>
          {/if}
        </div>
      {/if}
    {/snippet}
  </PlanTabs>

  <!-- Tooltip text for screen readers -->
  {#each INVOLVEMENT_OPTIONS as o (o.value)}<span id="tip-{o.value}" hidden>{o.tip}</span>{/each}
  <span id="tip-limit" hidden>{LIMIT_TIP}</span>
{/if}

<style>
  .req {
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem 0.9rem;
  }
  /* Labels sit above their boxes, so the boxes use the full width. */
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.25rem;
  }
  .label {
    font-family: var(--font-mono);
    font-weight: 700;
    font-size: 0.75rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  input.title,
  textarea {
    width: 100%;
    padding: 0.4rem 0.65rem;
    font-size: 0.92rem;
  }
  input.title {
    font-weight: 600;
  }
  textarea {
    resize: vertical;
    min-height: 9.5rem;
    line-height: 1.45;
  }
  input:disabled,
  textarea:disabled {
    opacity: 0.75;
  }

  /* The options and Start Plan share one line, each option's label above its control. */
  .footer {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.5rem 1rem;
    margin-top: 0.15rem;
    font-size: 0.8rem;
  }
  .opt {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.2rem;
  }
  .opt-label {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .seg {
    display: inline-flex;
    border: var(--line) solid var(--border);
    border-radius: 999px;
    background: var(--surface-2);
  }
  .seg button {
    white-space: nowrap;
    border: 0;
    background: none;
    padding: 0.15rem 0.6rem;
    border-radius: 999px;
    font-weight: 500;
    cursor: pointer;
  }
  .seg button:hover:not(:disabled):not(.selected) {
    background: #e2e2dc;
  }
  .seg button.selected {
    background: var(--accent);
    color: var(--accent-fg);
    font-weight: 600;
  }
  .seg button:disabled {
    cursor: default;
  }
  .seg button:disabled:not(.selected) {
    opacity: 0.6;
  }
  .limit {
    width: 3.4rem;
    padding: 0.15rem 0.35rem;
    font-family: var(--font-mono);
    font-weight: 700;
  }
  .start {
    margin-left: auto;
    padding: 0.35rem 1rem;
  }

  /* Hover and focus tooltips for text there's no room for. */
  [data-tip] {
    position: relative;
  }
  [data-tip]:hover,
  [data-tip]:focus-within {
    z-index: 30;
  }
  [data-tip]:hover::after,
  [data-tip]:focus-visible::after,
  label[data-tip]:focus-within::after {
    content: attr(data-tip);
    position: absolute;
    left: 0;
    top: calc(100% + 6px);
    z-index: 20;
    width: max-content;
    max-width: 260px;
    padding: 0.4rem 0.6rem;
    border: var(--line) solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--fg);
    font-size: 0.8rem;
    font-weight: 400;
    line-height: 1.4;
    white-space: normal;
    text-align: left;
    pointer-events: none;
    box-shadow: 3px 3px 0 var(--shadow);
  }

  .status {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin: 0.75rem 0 0;
    font-size: 0.9rem;
  }
  .status a {
    margin-left: auto;
  }
  .status.top {
    margin: 0 0 0.75rem;
  }
  .small-btn {
    padding: 0.2rem 0.7rem;
    font-size: 0.85rem;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .listening {
    font-size: 0.85rem;
    color: var(--ok);
  }
  .listening::before {
    content: '● ';
  }
  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid var(--surface-2);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }

  .spec {
    margin-top: 1rem;
  }
  .req[hidden],
  .spec[hidden] {
    display: none;
  }
  .panel {
    padding: 1rem 1.25rem;
    min-width: 0;
    background: var(--surface);
    border: var(--line) solid var(--border);
    border-radius: var(--card-radius);
    box-shadow: 4px 4px 0 var(--shadow);
  }
  .fold {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    margin-bottom: 12px;
    padding: 10px 14px;
    border: var(--line) solid var(--border);
    border-radius: var(--card-radius);
    background: var(--surface);
    box-shadow: 4px 4px 0 var(--shadow);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .fold:hover {
    background: var(--surface-2);
  }
  .fold-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chev {
    width: 1em;
    color: var(--muted);
  }

  /* Empty tabs look like a switched-on screen waiting for input. */
  .empty {
    margin: 0;
    padding: 2.5rem 1rem;
    text-align: center;
    background: var(--screen);
    color: var(--screen-ink);
    border: var(--line) solid var(--border);
    border-radius: var(--card-radius);
    box-shadow: inset 0 0 0 4px color-mix(in srgb, var(--screen-line) 18%, transparent);
    font-family: var(--font-mono);
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .empty::after {
    content: '_';
    animation: blink 1s steps(1) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .empty::after {
      animation: none;
    }
  }

  @media (max-width: 640px) {
    .seg {
      flex-wrap: wrap;
      border-radius: var(--radius);
    }
    .start {
      margin-left: 0;
    }
  }
</style>
