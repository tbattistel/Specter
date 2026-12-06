<script lang="ts">
  import type { PlanType } from '../../../src/plan/types.js';
  import type { PlanSnapshot } from '../../../src/watch/index.js';
  import {
    getDraft,
    listPlans,
    submitDraft,
    type Draft,
    type DraftAnswers,
    type Involvement,
  } from '../lib/api.js';
  import { copyText, guessType } from '../lib/format.js';
  import { live, onLive } from '../lib/live.svelte.js';
  import { href, linkClick, navigate } from '../lib/router.svelte.js';

  let { draftId }: { draftId: string } = $props();

  const DESCRIPTION_PLACEHOLDER =
    'What do you want to build or fix?\nWho is it for?\nWhat does "done" look like?';

  const BUG_PROMPTS = [
    {
      key: 'current',
      label: "What's happening?",
      placeholder: 'Current behavior, error messages',
    },
    {
      key: 'expected',
      label: 'What should happen instead?',
      placeholder: 'Expected behavior',
    },
    {
      key: 'unchanged',
      label: 'What must keep working?',
      placeholder: "Behavior the fix mustn't break",
    },
    {
      key: 'reproduce',
      label: 'How do you reproduce it?',
      placeholder: 'Steps, inputs, logs',
    },
    {
      key: 'environment',
      label: 'Where have you seen it?',
      placeholder: 'OS, browser, version, branch',
    },
  ] as const;
  type BugKey = (typeof BUG_PROMPTS)[number]['key'];

  const INVOLVEMENT_OPTIONS = [
    {
      value: 'all',
      label: 'I want to make all the design decisions',
      hint: 'The agent asks about every choice that has real alternatives.',
    },
    {
      value: 'key',
      label: 'I want to make the key design decisions',
      hint: 'The agent asks about scope, architecture and UX, and decides the details.',
    },
    {
      value: 'delegate',
      label: 'I want to delegate the design decisions',
      hint: "The agent decides everything and asks only when it's stuck.",
    },
  ] as const satisfies readonly { value: Involvement; label: string; hint: string }[];

  let draft = $state<Draft | undefined>();
  let loadError = $state('');

  // Form
  let description = $state('');
  let typeChosen = $state<PlanType | undefined>();
  let involvement = $state<Involvement>('key');
  let maxQuestions = $state(10);
  let bug = $state<Record<BugKey, string>>({
    current: '',
    expected: '',
    unchanged: '',
    reproduce: '',
    environment: '',
  });
  let submitting = $state(false);
  let submitError = $state('');
  let copied = $state(false);

  const type = $derived(typeChosen ?? guessType(description));
  const listening = $derived(live.listening.drafts.includes(draftId));
  const waiting = $derived(draft !== undefined && draft.status !== 'open');

  /** Plans that existed when the page opened; a new one after submitting is ours. */
  let knownSlugs: Set<string> | undefined;

  function goToPlanIfReady(slug: string, planDraftId: string | undefined) {
    if (
      planDraftId === draftId ||
      (draft?.status === 'consumed' && !planDraftId && knownSlugs && !knownSlugs.has(slug))
    ) {
      navigate(`/plans/${slug}`, { replace: true });
    }
  }

  async function load() {
    try {
      const res = await getDraft(draftId);
      draft = res.draft;
      if (description === '' && res.draft.description) description = res.draft.description;
      const plans = await listPlans();
      knownSlugs ??= new Set(plans.map((p) => p.slug));
      for (const p of plans) goToPlanIfReady(p.slug, p.draftId);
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
        goToPlanIfReady(snap.slug, snap.plan?.json.draftId);
      }),
    ];
    return () => offs.forEach((off) => off());
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    submitError = '';
    if (!description.trim()) {
      submitError = 'Add a description first.';
      return;
    }
    const answers: DraftAnswers = {
      type,
      description: description.trim(),
      involvement,
      maxQuestions,
      ...(type === 'bugfix'
        ? {
            bug: Object.fromEntries(
              Object.entries(bug)
                .map(([k, v]) => [k, v.trim()])
                .filter(([, v]) => v),
            ),
          }
        : {}),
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
</script>

{#if loadError}
  <h1>Start a plan</h1>
  <p class="error-box">{loadError}</p>
  <p><a href={href('/')} onclick={linkClick}>Back to the plans</a></p>
{:else if !draft}
  <p class="muted">Loading…</p>
{:else if waiting}
  <section class="waiting card">
    {#if listening || draft.status === 'consumed'}
      <div class="spinner" aria-hidden="true"></div>
      <h1>Your agent is writing the first draft</h1>
      <p class="muted">
        It's reading the repo and drafting the whole spec. This page switches to the plan when the
        draft is ready.
      </p>
    {:else}
      <h1>Saved. Now continue in your agent</h1>
      <p>Run this in your agent's chat to continue:</p>
      <div class="cmd">
        <code>/make-plan</code>
        <button class="btn" onclick={copyCommand}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <p class="muted small">
        It picks up these answers, writes the first draft, and this page switches to the plan.
      </p>
    {/if}
    {#if draft.answers}
      <dl class="summary">
        <dt>Type</dt>
        <dd>{draft.answers.type === 'bugfix' ? 'Bug' : 'Feature'}</dd>
        <dt>Decisions</dt>
        <dd>
          {INVOLVEMENT_OPTIONS.find((o) => o.value === draft?.answers?.involvement)?.label ?? ''}
        </dd>
        <dt>Questions</dt>
        <dd>
          {draft.answers.maxQuestions === 0 ? 'None' : `Up to ${draft.answers.maxQuestions}`}
        </dd>
        <dt>Description</dt>
        <dd class="desc">{draft.answers.description}</dd>
      </dl>
    {/if}
  </section>
{:else}
  <form class="start" onsubmit={submit}>
    <div class="title-row">
      <h1>Start a plan</h1>
      {#if listening}
        <span class="listening">Agent is listening</span>
      {/if}
    </div>

    <label class="field">
      <span class="label">Description</span>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea bind:value={description} rows="4" autofocus placeholder={DESCRIPTION_PLACEHOLDER}
      ></textarea>
    </label>

    <div class="row">
      <div class="field">
        <span class="label" id="type-label">Type</span>
        <div class="segmented" role="radiogroup" aria-labelledby="type-label">
          {#each [['feature', 'Feature'], ['bugfix', 'Bug']] as const as [value, label] (value)}
            <button
              type="button"
              role="radio"
              aria-checked={type === value}
              class:selected={type === value}
              onclick={() => (typeChosen = value)}
            >
              {label}
            </button>
          {/each}
        </div>
        {#if !typeChosen && description.trim()}
          <span class="hint">Guessed from the description</span>
        {/if}
      </div>

      <label class="field length">
        <span class="label">Question limit</span>
        <span class="range">
          <input type="range" min="0" max="20" bind:value={maxQuestions} />
          <output>{maxQuestions}</output>
        </span>
        <span class="hint">
          {maxQuestions === 0
            ? 'No questions: the agent writes the plan and stops'
            : `Up to ${maxQuestions}, one at a time. A guideline: the agent stops sooner if nothing important is left`}
        </span>
      </label>
    </div>

    <div class="field">
      <span class="label" id="involvement-label">Involvement</span>
      <div class="involvement" role="radiogroup" aria-labelledby="involvement-label">
        {#each INVOLVEMENT_OPTIONS as o (o.value)}
          <label class="choice" class:selected={involvement === o.value}>
            <input type="radio" name="involvement" value={o.value} bind:group={involvement} />
            <span class="choice-label">{o.label}</span>
            <span class="hint">{o.hint}</span>
          </label>
        {/each}
      </div>
    </div>

    {#if type === 'bugfix'}
      <fieldset class="bug">
        <legend>About the bug <span class="muted">(all optional)</span></legend>
        <div class="bug-grid">
          {#each BUG_PROMPTS as p (p.key)}
            <label class="field">
              <span class="label">{p.label}</span>
              <textarea bind:value={bug[p.key]} rows="2" placeholder={p.placeholder}></textarea>
            </label>
          {/each}
        </div>
      </fieldset>
    {/if}

    {#if submitError}
      <p class="error-box">{submitError}</p>
    {/if}

    <div class="actions">
      <button class="btn primary" type="submit" disabled={submitting}>
        {submitting ? 'Submitting…' : 'Submit'}
      </button>
      <a href={href('/')} onclick={linkClick}>Cancel</a>
    </div>
  </form>
{/if}

<style>
  .start {
    display: grid;
    gap: 0.9rem;
  }
  .title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }
  .title-row h1 {
    margin: 0;
  }
  .listening {
    font-size: 0.85rem;
    color: var(--ok);
  }
  .listening::before {
    content: '● ';
  }
  .field {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .label {
    font-weight: 600;
    font-size: 0.9rem;
  }
  .hint {
    font-size: 0.8rem;
    color: var(--muted);
  }
  textarea {
    width: 100%;
    resize: vertical;
    padding: 0.55rem 0.7rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
  }
  textarea:focus {
    border-color: var(--accent);
    outline: none;
  }
  textarea::placeholder {
    color: color-mix(in srgb, var(--muted) 75%, transparent);
  }
  .row {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 1rem 2.5rem;
    align-items: start;
  }
  .segmented {
    display: inline-flex;
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
    width: max-content;
  }
  .segmented button {
    border: 0;
    background: var(--surface);
    padding: 0.45rem 1.1rem;
    cursor: pointer;
  }
  .segmented button + button {
    border-left: 1px solid var(--border);
  }
  .segmented button.selected {
    background: var(--accent);
    color: var(--accent-fg);
    font-weight: 600;
  }
  .range {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    max-width: 420px;
  }
  .range input {
    flex: 1;
    accent-color: var(--accent);
    min-width: 0;
  }
  .range output {
    min-width: 2ch;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .involvement {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.6rem;
  }
  .choice {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.15rem 0.5rem;
    align-items: start;
    padding: 0.55rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    cursor: pointer;
  }
  .choice:hover {
    border-color: var(--muted);
  }
  .choice.selected {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  }
  .choice input {
    margin: 0.2rem 0 0;
    accent-color: var(--accent);
  }
  .choice-label {
    font-size: 0.9rem;
    font-weight: 600;
  }
  .choice .hint {
    grid-column: 2;
  }
  .bug {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.5rem 1rem 1rem;
    margin: 0;
    min-width: 0;
  }
  .bug legend {
    padding: 0 0.4rem;
    font-weight: 600;
  }
  .bug-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem 1rem;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 1.25rem;
  }

  .waiting {
    padding: 2rem 1.5rem;
    display: grid;
    gap: 0.6rem;
    justify-items: start;
  }
  .waiting h1 {
    font-size: 1.4rem;
  }
  .cmd {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .cmd code {
    font-size: 1.05rem;
    padding: 0.4rem 0.7rem;
  }
  .small {
    font-size: 0.85rem;
  }
  .summary {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 1rem;
    margin: 1rem 0 0;
    padding-top: 1rem;
    border-top: 1px solid var(--border);
    width: 100%;
    font-size: 0.9rem;
  }
  .summary dt {
    color: var(--muted);
  }
  .summary dd {
    margin: 0;
    min-width: 0;
  }
  .desc {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .spinner {
    width: 28px;
    height: 28px;
    border: 3px solid var(--surface-2);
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

  @media (max-width: 640px) {
    .row,
    .involvement,
    .bug-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
