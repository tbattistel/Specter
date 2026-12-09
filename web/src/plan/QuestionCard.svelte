<script lang="ts">
  import type { PlanStatus } from '../../../src/plan/types.js';
  import type { Question, QuestionsState } from '../../../src/store/questions.js';
  import { answerQuestion } from '../lib/planApi.js';

  let {
    slug,
    questions,
    interview,
    status,
    listening,
  }: {
    slug: string;
    questions: QuestionsState;
    interview: { asked: number; total: number };
    status: PlanStatus;
    listening: boolean;
  } = $props();

  let text = $state('');
  let sending = $state<string | undefined>();
  let error = $state('');

  const cur = $derived(questions.current);
  const open = $derived(cur?.status === 'open' ? cur : undefined);
  const thinking = $derived(
    !open && status === 'interviewing' && (cur?.status === 'answered' || cur?.status === 'skipped'),
  );
  const past = $derived(
    [...questions.history, ...(cur && cur.status !== 'open' ? [cur] : [])].filter(
      (q) => q.status !== 'superseded',
    ),
  );
  const number = $derived(Math.min(interview.asked + 1, Math.max(interview.total, 1)));

  // A new question clears the text box.
  let lastId: string | undefined;
  $effect(() => {
    if (open && open.id !== lastId) {
      lastId = open.id;
      text = '';
      error = '';
    }
  });

  async function respond(
    q: Question,
    body: { action: 'answer'; answer: string } | { action: 'skip' | 'finish' },
  ) {
    sending = body.action === 'answer' ? body.answer : body.action;
    error = '';
    try {
      await answerQuestion(slug, q.id, body);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      sending = undefined;
    }
  }

  function submitText(e: Event) {
    e.preventDefault();
    if (open && text.trim()) void respond(open, { action: 'answer', answer: text.trim() });
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submitText(e);
  }

  const outcome = (q: Question) =>
    q.status === 'answered' ? q.answer : q.status === 'skipped' ? 'Skipped' : 'Finished early';
</script>

{#if open}
  <section class="qcard" aria-labelledby="q-text" aria-live="polite">
    <div class="q-head">
      <span class="count">
        Question {number}{interview.total ? ` of up to ${interview.total}` : ''}
      </span>
      {#if listening}<span class="listening">Agent is listening</span>{/if}
    </div>
    <h2 id="q-text">{open.question}</h2>
    {#if open.options.length}
      <div class="options">
        {#each open.options as o, i (i)}
          <button
            type="button"
            class="btn option"
            disabled={!!sending}
            onclick={() => respond(open, { action: 'answer', answer: o })}
          >
            {sending === o ? 'Sending…' : o}
          </button>
        {/each}
      </div>
    {/if}
    <form class="own" onsubmit={submitText}>
      <textarea
        bind:value={text}
        onkeydown={keydown}
        rows="2"
        aria-label="Your own answer"
        placeholder="Or type your own answer…"></textarea>
      <div class="row">
        <button class="btn primary" type="submit" disabled={!text.trim() || !!sending}>
          Send answer
        </button>
        <span class="spacer"></span>
        <button
          class="btn ghost"
          type="button"
          disabled={!!sending}
          onclick={() => respond(open, { action: 'skip' })}
        >
          Skip
        </button>
        <button
          class="btn ghost"
          type="button"
          disabled={!!sending}
          onclick={() => respond(open, { action: 'finish' })}
        >
          Finish early
        </button>
      </div>
    </form>
    {#if error}<p class="err" role="alert">{error}</p>{/if}
  </section>
{:else if thinking}
  <section class="qcard thinking" aria-live="polite">
    <div class="dots" aria-hidden="true"><span></span><span></span><span></span></div>
    <div>
      <strong>Thinking about your answer…</strong>
      <p class="muted">The agent is updating the plan, then it will ask the next question.</p>
    </div>
  </section>
{/if}

{#if past.length}
  <details class="past">
    <summary>Earlier questions ({past.length})</summary>
    <ol>
      {#each past as q (q.id)}
        <li>
          <span class="pq">{q.question}</span>
          <span class="pa" class:other={q.status !== 'answered'}>{outcome(q)}</span>
        </li>
      {/each}
    </ol>
  </details>
{/if}

<style>
  .qcard {
    border: var(--line) solid var(--accent-dark);
    background: color-mix(in srgb, var(--accent) 8%, var(--surface));
    border-radius: var(--card-radius);
    box-shadow: 4px 4px 0 color-mix(in srgb, var(--accent-dark) 55%, var(--shadow));
    padding: 1rem 1.2rem 1.1rem;
    margin-bottom: 0.75rem;
    display: grid;
    gap: 0.7rem;
  }
  .q-head {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    font-size: 0.82rem;
  }
  .count {
    color: var(--accent);
    font-family: var(--font-mono);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .listening {
    color: var(--ok);
  }
  .listening::before {
    content: '● ';
  }
  h2 {
    font-size: 1.15rem;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .options {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .option {
    white-space: normal;
    text-align: left;
    background: var(--surface-2);
    font-family: inherit;
    font-size: 0.92rem;
    font-weight: 500;
    letter-spacing: normal;
    text-transform: none;
    border-radius: var(--radius);
  }
  .option:hover:not(:disabled) {
    border-color: var(--accent);
    background: #e2e2dc;
  }
  .own {
    display: grid;
    gap: 0.5rem;
  }
  textarea {
    width: 100%;
    resize: vertical;
    padding: 0.5rem 0.65rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .spacer {
    flex: 1;
  }
  .ghost {
    background: none;
  }
  .err {
    color: var(--danger);
    margin: 0;
  }
  .thinking {
    grid-template-columns: auto 1fr;
    align-items: center;
    gap: 1rem;
  }
  .thinking p {
    margin: 0.2rem 0 0;
    font-size: 0.88rem;
  }
  .dots {
    display: flex;
    gap: 5px;
  }
  .dots span {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent);
    animation: bounce 1.2s infinite ease-in-out;
  }
  .dots span:nth-child(2) {
    animation-delay: 0.15s;
  }
  .dots span:nth-child(3) {
    animation-delay: 0.3s;
  }
  @keyframes bounce {
    0%,
    80%,
    100% {
      opacity: 0.3;
      transform: translateY(0);
    }
    40% {
      opacity: 1;
      transform: translateY(-4px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dots span {
      animation: none;
    }
  }
  .past {
    margin-bottom: 1.25rem;
    font-size: 0.9rem;
  }
  .past summary {
    cursor: pointer;
    color: var(--muted);
  }
  .past ol {
    margin: 0.5rem 0 0;
    padding-left: 1.4rem;
    display: grid;
    gap: 0.4rem;
  }
  .pq {
    display: block;
    overflow-wrap: anywhere;
  }
  .pa {
    color: var(--ok);
    overflow-wrap: anywhere;
  }
  .pa.other {
    color: var(--muted);
    font-style: italic;
  }
  @media (max-width: 480px) {
    .qcard {
      padding: 0.85rem 0.85rem 0.95rem;
    }
  }
</style>
