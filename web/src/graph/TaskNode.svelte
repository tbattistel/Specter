<script lang="ts">
  // A flowchart node: the task title, a status mark, and a checkbox once the plan can run.
  import { Handle, Position } from '@xyflow/svelte';

  let {
    data,
  }: {
    data: {
      label: string;
      status: string;
      /** Undefined hides the checkbox. */
      checked?: boolean;
      selectable?: boolean;
      ontoggle?: (on: boolean) => void;
    };
  } = $props();
</script>

<Handle type="target" position={Position.Left} isConnectable={false} />
<div class="inner">
  {#if data.checked !== undefined}
    <input
      type="checkbox"
      class="nodrag nopan"
      checked={data.checked}
      disabled={!data.selectable}
      aria-label="Run {data.label}"
      onclick={(e) => e.stopPropagation()}
      onchange={(e) => data.ontoggle?.(e.currentTarget.checked)}
    />
  {/if}
  {#if data.status === 'running'}
    <span class="spinner" aria-hidden="true"></span>
  {:else if data.status === 'succeeded'}
    <span class="mark" aria-hidden="true">✓</span>
  {:else if data.status === 'failed'}
    <span class="mark" aria-hidden="true">✕</span>
  {/if}
  <span class="label">{data.label}</span>
</div>
<Handle type="source" position={Position.Right} isConnectable={false} />

<style>
  .inner {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  input {
    flex: none;
    margin: 0;
    width: 15px;
    height: 15px;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .mark {
    flex: none;
    font-weight: 800;
    color: var(--c);
  }
  .spinner {
    flex: none;
    width: 11px;
    height: 11px;
    border: 2px solid var(--c);
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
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
  :global(.task-node .svelte-flow__handle) {
    opacity: 0;
    pointer-events: none;
  }
</style>
