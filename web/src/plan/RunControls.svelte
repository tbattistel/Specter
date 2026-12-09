<script lang="ts">
  import type { AgentInfo } from '../lib/runApi.js';

  let {
    agents,
    agent = $bindable(),
    count,
    total,
    running,
    starting,
    error,
    onrun,
    onselect,
  }: {
    agents: AgentInfo[];
    agent: string | undefined;
    /** Tasks ticked. */
    count: number;
    total: number;
    /** A run is going; another can't start until it ends or is cancelled. */
    running: boolean;
    starting: boolean;
    error: string;
    onrun: () => void;
    onselect: (which: 'todo' | 'none') => void;
  } = $props();
</script>

<div class="run-controls card">
  <label class="agent">
    <span class="caps muted">Agent</span>
    <select bind:value={agent} disabled={!agents.length}>
      {#each agents as a (a.name)}
        <option value={a.name}>{a.label ?? a.name}</option>
      {:else}
        <option value={undefined}>No agents configured</option>
      {/each}
    </select>
  </label>
  <span class="pick">
    <span class="muted">{count} of {total} selected ·</span>
    <button class="link" type="button" onclick={() => onselect('todo')}>To do</button>
    <button class="link" type="button" onclick={() => onselect('none')}>None</button>
  </span>
  <button
    class="btn primary"
    type="button"
    onclick={onrun}
    disabled={running || starting || !count || !agent}
    title={running ? 'A run is in progress' : count ? '' : 'Tick the tasks to run'}
  >
    {#if starting}Starting…{:else if running}Running…{:else}Run {count} task{count === 1
        ? ''
        : 's'}{/if}
  </button>
  {#if error}<p class="error-box">{error}</p>{/if}
</div>

<style>
  .run-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
    padding: 0.6rem 0.8rem;
    margin-bottom: 0.9rem;
  }
  .agent {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }
  select {
    background: var(--surface-2);
    border: var(--line) solid var(--border);
    border-radius: var(--radius);
    padding: 0.25rem 0.4rem;
    max-width: 14rem;
  }
  .pick {
    flex: 1;
    font-size: 0.88rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: baseline;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--navy);
    font-weight: 600;
    cursor: pointer;
  }
  .link:hover {
    text-decoration: underline;
  }
  .error-box {
    flex-basis: 100%;
    margin: 0;
    font-size: 0.88rem;
  }
</style>
