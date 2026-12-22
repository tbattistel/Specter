<script lang="ts">
  import { copyText } from '../lib/format.js';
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
    onrecheck,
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
    /** Look for the agents' commands again. */
    onrecheck?: () => void | Promise<void>;
  } = $props();

  const current = $derived(agents.find((a) => a.name === agent));
  const missing = $derived(current && !current.installed ? current : undefined);
  let copied = $state(false);
  let checking = $state(false);

  async function copy(text: string) {
    copied = await copyText(text);
    if (copied) setTimeout(() => (copied = false), 2000);
  }

  async function recheck() {
    if (checking || !onrecheck) return;
    checking = true;
    try {
      await onrecheck();
    } finally {
      checking = false;
    }
  }
</script>

<!-- Coming back from a terminal after installing the agent picks it up. -->
<svelte:window onfocus={() => missing && void recheck()} />

<div class="run-controls card">
  <label class="agent">
    <span class="caps muted">Agent</span>
    <select bind:value={agent} disabled={!agents.length}>
      {#each agents as a (a.name)}
        <option value={a.name}>{a.label ?? a.name}{a.installed ? '' : ' (not installed)'}</option>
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
    disabled={running || starting || !count || !agent || !!missing}
    title={running
      ? 'A run is in progress'
      : missing
        ? `${missing.label ?? missing.name} isn't installed`
        : count
          ? ''
          : 'Tick the tasks to run'}
  >
    {#if starting}Starting…{:else if running}Running…{:else}Run {count} task{count === 1
        ? ''
        : 's'}{/if}
  </button>
  {#if missing}
    <div class="missing" role="status">
      <p>
        <strong>{missing.label ?? missing.name} isn't installed.</strong> Specter couldn't find the
        <code>{missing.command}</code> command on its PATH.
        {#if missing.installCommand}Install it in a terminal:{:else if missing.installHelp}{missing.installHelp}{:else}Install
          it, or set its <code>command</code> in <code>specter.config.json</code>.{/if}
      </p>
      {#if missing.installCommand}
        <div class="install">
          <code>{missing.installCommand}</code>
          <button class="btn small-btn" type="button" onclick={() => copy(missing.installCommand!)}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      {/if}
      {#if onrecheck}
        <button class="btn small-btn" type="button" onclick={recheck} disabled={checking}>
          {checking ? 'Checking…' : 'Check again'}
        </button>
      {/if}
    </div>
  {/if}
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
  .missing {
    flex-basis: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.45rem;
    font-size: 0.88rem;
    padding: 0.55rem 0.7rem;
    border: var(--line) solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-2);
  }
  .missing p {
    margin: 0;
  }
  .install {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .small-btn {
    padding: 0.2rem 0.7rem;
    font-size: 0.85rem;
  }
  .install code {
    user-select: all;
  }
  .error-box {
    flex-basis: 100%;
    margin: 0;
    font-size: 0.88rem;
  }
</style>
