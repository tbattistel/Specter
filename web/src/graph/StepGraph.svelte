<script lang="ts">
  // The live task flowchart. Svelte Flow and ELK.js are used only here and in layout.ts,
  // and this component is loaded lazily, so they stay out of the main bundle.
  import { Position, SvelteFlow, type Edge, type Node, type Viewport } from '@xyflow/svelte';
  import '@xyflow/svelte/dist/style.css';
  import { untrack } from 'svelte';
  import type { PlanTask } from '../../../src/plan/types.js';
  import type { Progress } from '../../../src/store/progress.js';
  import { layout, NODE_HEIGHT } from './layout.js';
  import TaskNode from './TaskNode.svelte';

  let {
    tasks,
    progress,
    onselect,
    selection,
  }: {
    tasks: PlanTask[];
    progress: Progress;
    onselect: (taskId: string) => void;
    /** Checkboxes on the nodes, once the plan can run. */
    selection?: {
      selected: string[];
      enabled: boolean;
      ontoggle: (id: string, on: boolean) => void;
    };
  } = $props();

  const nodeTypes = { task: TaskNode };

  let nodes = $state.raw<Node[]>([]);
  let edges = $state.raw<Edge[]>([]);
  /** Size of the laid-out graph, and of the box it's shown in. */
  let graph = $state({ w: 0, h: 0 });
  let boxWidth = $state(0);
  let viewport = $state<Viewport>({ x: 0, y: 0, zoom: 1 });

  const PAD = 16;
  // Fit the width, but never shrink below a readable size: wide graphs can be panned.
  const zoom = $derived(
    boxWidth && graph.w ? Math.max(0.6, Math.min(1, (boxWidth - 2 * PAD) / graph.w)) : 1,
  );
  const height = $derived(
    Math.min(600, Math.max(NODE_HEIGHT + 2 * PAD, Math.ceil(graph.h * zoom) + 2 * PAD)),
  );

  $effect(() => {
    const z = zoom;
    const extraX = Math.max(0, boxWidth - 2 * PAD - graph.w * z) / 2;
    viewport = { x: PAD + extraX, y: PAD, zoom: z };
  });

  const statusOf = (id: string) => progress.tasks[id]?.status ?? 'pending';

  function nodeData(id: string, label: string) {
    const sel = selection;
    return {
      label,
      status: statusOf(id),
      checked: sel ? sel.selected.includes(id) : undefined,
      selectable: sel?.enabled,
      ontoggle: (on: boolean) => sel?.ontoggle(id, on),
    };
  }

  // Re-layout only when the graph's shape changes, not on every progress update.
  const shape = $derived(JSON.stringify(tasks.map((t) => [t.id, t.title, t.dependsOn])));

  $effect(() => {
    void shape;
    const snapshot = tasks;
    void layout(snapshot).then((l) => {
      nodes = l.nodes.map((n) => {
        const t = snapshot.find((x) => x.id === n.id)!;
        return {
          id: n.id,
          type: 'task',
          position: { x: n.x, y: n.y },
          data: untrack(() => nodeData(n.id, t.title)),
          width: n.width,
          height: n.height,
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          class: `task-node status-${statusOf(n.id)}`,
          draggable: false,
          connectable: false,
          selectable: false,
          ariaLabel: `${t.title} (${statusOf(n.id)}). Jump to the task.`,
        };
      });
      edges = l.edges.map((e) => ({ ...e, type: 'smoothstep', selectable: false }));
      graph = { w: l.width, h: l.height };
    });
  });

  // Progress and selection changes update nodes in place.
  $effect(() => {
    const p = progress;
    void selection?.selected;
    void selection?.enabled;
    const current = untrack(() => nodes);
    if (!current.length) return;
    nodes = current.map((n) => ({
      ...n,
      class: `task-node status-${p.tasks[n.id]?.status ?? 'pending'}`,
      data: nodeData(n.id, (n.data as { label: string }).label),
    }));
  });
</script>

<div class="graph" style:height="{height}px" bind:clientWidth={boxWidth}>
  <SvelteFlow
    {nodes}
    {edges}
    {nodeTypes}
    bind:viewport
    nodesDraggable={false}
    nodesConnectable={false}
    elementsSelectable={false}
    zoomOnScroll={false}
    preventScrolling={false}
    panOnDrag
    minZoom={0.3}
    maxZoom={1.5}
    proOptions={{ hideAttribution: true }}
    onnodeclick={({ node }) => onselect(node.id)}
  />
</div>

<style>
  .graph {
    width: 100%;
    border: var(--line) solid var(--border);
    border-radius: var(--card-radius);
    background: var(--screen);
    box-shadow: inset 0 0 0 4px color-mix(in srgb, var(--screen-line) 18%, transparent);
    overflow: hidden;
  }
  .graph :global(.svelte-flow) {
    /* Svelte Flow asks for "light dark", which draws checkboxes dark on a dark-mode OS. */
    color-scheme: light;
    --xy-background-color: var(--screen);
    --xy-edge-stroke: var(--screen-line);
    --xy-edge-stroke-width: 2;
  }
  .graph :global(.task-node) {
    --c: var(--status-draft);
    background: color-mix(in srgb, var(--c) 14%, var(--screen-2));
    border: 2px solid var(--c);
    border-radius: 4px 4px 12px 4px;
    color: var(--screen-ink);
    font-weight: 600;
    font-size: 12.5px;
    line-height: 1.25;
    padding: 6px 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    cursor: pointer;
    overflow: hidden;
  }
  .graph :global(.task-node:hover) {
    filter: brightness(1.06);
  }
  .graph :global(.status-pending) {
    --c: var(--screen-line);
  }
  .graph :global(.status-running) {
    --c: var(--status-in-progress);
    animation: pulse 1.4s ease-in-out infinite;
  }
  .graph :global(.status-succeeded) {
    --c: var(--ok);
  }
  .graph :global(.status-failed) {
    --c: var(--danger);
  }
  .graph :global(.status-skipped) {
    --c: #6f7a63;
    opacity: 0.7;
  }
  @keyframes pulse {
    50% {
      box-shadow: 0 0 0 5px color-mix(in srgb, var(--status-in-progress) 35%, transparent);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .graph :global(.status-running) {
      animation: none;
    }
  }
</style>
