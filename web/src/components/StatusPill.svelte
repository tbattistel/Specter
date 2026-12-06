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
    border: 1.5px solid var(--c);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--c);
    background: color-mix(in srgb, var(--c) 12%, var(--surface-2));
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
