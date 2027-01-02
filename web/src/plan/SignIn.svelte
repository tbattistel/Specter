<script lang="ts">
  import { signIn } from '../lib/runApi.js';

  let { agent, label }: { agent: string; label: string } = $props();

  let phase = $state<'idle' | 'waiting' | 'done'>('idle');
  let error = $state('');
  /** Only the newest click counts; clicking again restarts the sign-in. */
  let latest = 0;

  async function start() {
    const mine = ++latest;
    phase = 'waiting';
    error = '';
    try {
      await signIn(agent);
      if (mine === latest) phase = 'done';
    } catch (e) {
      if (mine !== latest) return;
      phase = 'idle';
      error = (e as Error).message;
    }
  }
</script>

<div class="sign-in">
  {#if phase !== 'done'}
    <button class="btn small" type="button" onclick={start}>
      {phase === 'waiting' ? 'Open sign-in again' : `Sign in to ${label}`}
    </button>
  {/if}
  <span role="status">
    {#if phase === 'waiting'}Finish signing in in your browser…{/if}
    {#if phase === 'done'}Signed in to {label}. Retry the task.{/if}
  </span>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .sign-in {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.9rem;
    font-size: 0.85rem;
  }
  .btn.small {
    padding: 0.2rem 0.75rem;
    font-size: 0.72rem;
  }
  .error {
    flex-basis: 100%;
    margin: 0;
    color: var(--danger);
    overflow-wrap: anywhere;
  }
</style>
