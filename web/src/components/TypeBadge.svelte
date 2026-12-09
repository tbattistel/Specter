<script lang="ts">
  import type { PlanType } from '../../../src/plan/types.js';
  import { TYPE_LABEL } from '../lib/format.js';

  let { type }: { type: PlanType } = $props();
</script>

<span class="badge" style:--c="var(--type-{type})">{TYPE_LABEL[type] ?? type}</span>

<style>
  .badge {
    display: inline-block;
    padding: 0.05rem 0.45rem;
    border-radius: 4px;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--surface-2);
    background: var(--c);
    white-space: nowrap;
  }
</style>
