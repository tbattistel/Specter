<script lang="ts">
  import { untrack } from 'svelte';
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
  import QueueBar from '../plan/QueueBar.svelte';
  import RunControls from '../plan/RunControls.svelte';
  import TranscriptDrawer from '../plan/TranscriptDrawer.svelte';
  import {
    getAgents,
    getTranscript,
    listRuns,
    runAction,
    startRun,
    type AgentInfo,
    type RunAction,
    type RunRecord,
    type TranscriptEntry,
    type TranscriptEvent,
  } from '../lib/runApi.js';
  import {
    defaultSelection,
    latestRun,
    mergeEntries,
    taskControls,
    toggleTask,
    type TaskRunUi,
  } from '../lib/runs.js';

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

  // ---- runs: the newest run, the task selection, and the transcript drawer
  let run = $state<RunRecord | undefined>();
  let agents = $state<AgentInfo[]>([]);
  let agent = $state<string | undefined>();
  /** The user's own selection; until they change it, every unfinished task is ticked. */
  let picked = $state<string[] | undefined>();
  let starting = $state(false);
  let runError = $state('');
  let busy = $state(false);
  let actionError = $state('');
  let drawer = $state<{ taskId: string; attempt: number } | undefined>();
  let entries = $state<TranscriptEntry[]>([]);
  let transcriptLoading = $state(false);
  let transcriptError = $state('');
  /** The drawer follows the running task (after Run, or on opening a running task). */
  let follow = $state(false);

  async function loadRuns() {
    try {
      const [runs, a] = await Promise.all([listRuns(slug), agents.length ? null : getAgents()]);
      run = latestRun(runs);
      if (a) {
        agents = a.agents;
        agent ??= a.defaultAgent ?? a.agents[0]?.name;
      }
      // Reopening the page mid-run shows the running task's live transcript.
      if (run?.status === 'running' && run.current && !drawer) follow = true;
    } catch (e) {
      runError = (e as Error).message;
    }
  }

  /** Look for the agents' commands again, e.g. after installing one. */
  async function recheckAgents() {
    try {
      const a = await getAgents();
      agents = a.agents;
      const current = a.agents.find((x) => x.name === agent);
      // Move off an agent that still isn't installed only if the default now is.
      if (!current?.installed && a.agents.find((x) => x.name === a.defaultAgent)?.installed)
        agent = a.defaultAgent;
      runError = '';
    } catch (e) {
      runError = (e as Error).message;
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
    if (detail?.plan && ['approved', 'in-progress', 'done'].includes(detail.plan.json.status))
      await loadRuns();
    if (drawer) void openTranscript(drawer.taskId, drawer.attempt);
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
      onLive<RunRecord>('run', (r) => {
        if (r.slug !== slug) return;
        if (!run || r.id === run.id || r.createdAt >= run.createdAt) run = r;
      }),
      onLive<TranscriptEvent>('transcript', (t) => {
        if (t.slug === slug && drawer?.taskId === t.taskId && drawer.attempt === t.attempt)
          entries = mergeEntries(entries, [t.entry]);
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

  const canRun = $derived(!!plan && ['approved', 'in-progress', 'done'].includes(plan.status));
  const runRunning = $derived(run?.status === 'running');
  const progress = $derived(detail?.progress ?? { tasks: {} });
  const selected = $derived(picked ?? (plan ? defaultSelection(plan.tasks, progress) : []));

  // Approval happens while the page is open: fetch agents and runs then.
  $effect(() => {
    if (canRun && !agents.length) void loadRuns();
  });

  // Follow the running task in the drawer.
  $effect(() => {
    if (!follow || !run || run.status !== 'running' || !run.current) return;
    const t = run.tasks.find((x) => x.id === run!.current);
    const attempt = t?.attempt ?? 1;
    if (drawer?.taskId !== run.current || drawer.attempt !== attempt)
      untrack(() => void openTranscript(run!.current!, attempt));
  });

  async function openTranscript(taskId: string, attempt?: number) {
    const n = attempt ?? progress.tasks[taskId]?.attempts ?? 1;
    const same = drawer?.taskId === taskId && drawer.attempt === n;
    drawer = { taskId, attempt: n };
    if (!same) entries = [];
    transcriptError = '';
    transcriptLoading = true;
    try {
      const got = await getTranscript(slug, taskId, n);
      if (drawer?.taskId === taskId && drawer.attempt === n) entries = mergeEntries(got, entries);
    } catch (e) {
      if (drawer?.taskId === taskId) transcriptError = (e as Error).message;
    } finally {
      transcriptLoading = false;
    }
  }

  function showTranscript(taskId: string) {
    follow = run?.status === 'running' && run.current === taskId;
    void openTranscript(taskId);
  }

  function closeTranscript() {
    drawer = undefined;
    follow = false;
    entries = [];
  }

  async function run_(taskIds: string[]) {
    starting = true;
    runError = '';
    try {
      run = await startRun(slug, taskIds, agent);
      picked = undefined;
      follow = true;
    } catch (e) {
      runError = (e as Error).message;
    } finally {
      starting = false;
    }
  }

  async function act(action: RunAction, taskId?: string) {
    if (!run) return;
    busy = true;
    actionError = '';
    try {
      run = await runAction(slug, run.id, action, taskId);
      if (action === 'retry' || action === 'resume') follow = true;
    } catch (e) {
      actionError = (e as Error).message;
    } finally {
      busy = false;
    }
  }

  function toggle(id: string, on: boolean) {
    if (plan) picked = toggleTask(plan.tasks, progress, selected, id, on);
  }

  const runUi = $derived<TaskRunUi | undefined>(
    canRun && plan
      ? {
          selectable: !runRunning,
          selected,
          busy: busy || starting,
          ontoggle: toggle,
          controls: (id) => taskControls(run, progress, id),
          onretry: (id) =>
            taskControls(run, progress, id).retry === 'run' ? act('retry', id) : run_([id]),
          onskip: (id) => act('skip', id),
          ontranscript: showTranscript,
        }
      : undefined,
  );
  const showQueue = $derived(
    !!run &&
      (run.status === 'running' ||
        run.status === 'paused' ||
        (run.status === 'cancelled' &&
          run.tasks.some((t) => t.status !== 'succeeded' && t.status !== 'skipped'))),
  );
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
            {#if canRun}
              <RunControls
                {agents}
                bind:agent
                count={selected.length}
                total={plan.tasks.length}
                running={runRunning}
                {starting}
                error={runError}
                onrun={() => run_(selected)}
                onrecheck={recheckAgents}
                onselect={(w) =>
                  (picked = w === 'none' ? [] : defaultSelection(plan.tasks, progress))}
              />
            {/if}
            {#await StepGraph then m}
              <m.default
                tasks={plan.tasks}
                progress={detail.progress}
                onselect={jumpToTask}
                selection={canRun
                  ? { selected, enabled: !runRunning, ontoggle: toggle }
                  : undefined}
              />
            {/await}
            <TaskList {slug} tasks={plan.tasks} progress={detail.progress} {titles} run={runUi} />
            {#if run && showQueue}
              <QueueBar
                {run}
                {titles}
                {busy}
                error={actionError}
                oncancel={() => act('cancel')}
                onresume={() => act('resume')}
                ontranscript={showTranscript}
              />
            {/if}
          {:else}
            <p class="muted">No tasks yet.</p>
          {/if}
        </Section>
      </div>
    </div>
  {/if}
{/if}

{#if drawer}
  {@const dTask = run?.tasks.find((t) => t.id === drawer!.taskId)}
  <TranscriptDrawer
    taskId={drawer.taskId}
    title={titles.get(drawer.taskId) ?? drawer.taskId}
    attempt={drawer.attempt}
    attempts={Math.max(drawer.attempt, detail?.progress.tasks[drawer.taskId]?.attempts ?? 0)}
    {entries}
    running={runRunning && run?.current === drawer.taskId && dTask?.attempt === drawer.attempt}
    loading={transcriptLoading}
    error={transcriptError}
    onattempt={(n) => {
      follow = false;
      void openTranscript(drawer!.taskId, n);
    }}
    onclose={closeTranscript}
  />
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
