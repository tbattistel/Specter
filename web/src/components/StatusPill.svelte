<script lang="ts">
  import type { PlanStatus } from '../../../src/plan/types.js';
  import { STATUS_LABEL } from '../lib/format.js';

  let { status }: { status: PlanStatus } = $props();
</script>

<span class="pill" style:--c="var(--status-{status})">{STATUS_LABEL[status] ?? status}</span>

<style>
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.1rem 0.55rem;
    border-radius: 999px;
    font-size: 0.8rem;
    color: var(--c);
    background: color-mix(in srgb, var(--c) 14%, transparent);
    white-space: nowrap;
  }
  .pill::before {
    content: '';
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 50%;
    background: var(--c);
  }
</style>
