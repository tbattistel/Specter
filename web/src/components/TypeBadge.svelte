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
    border-radius: 5px;
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: var(--c);
    border: 1px solid color-mix(in srgb, var(--c) 45%, transparent);
    white-space: nowrap;
  }
</style>
