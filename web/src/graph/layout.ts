import * as elkModule from 'elkjs/lib/elk.bundled.js';
import type { ELK as ElkApi, ElkNode } from 'elkjs/lib/elk-api.js';
import type { PlanTask } from '../../../src/plan/types.js';

export const NODE_WIDTH = 210;
export const NODE_HEIGHT = 58;

export interface LaidOutNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  nodes: LaidOutNode[];
  edges: { id: string; source: string; target: string }[];
  width: number;
  height: number;
}

// elkjs is CommonJS; its default export arrives as the module or as `.default`.
type ElkCtor = new () => ElkApi;
const mod = elkModule as unknown as { default: ElkCtor | { default: ElkCtor } };
const ELK: ElkCtor = 'default' in mod.default ? mod.default.default : mod.default;

let elk: ElkApi | undefined;

/**
 * Lay out the task graph left to right (ELK layered), with an edge from each dependency to
 * the task that needs it. Dependencies on unknown tasks are ignored.
 */
export async function layout(tasks: PlanTask[]): Promise<Layout> {
  elk ??= new ELK();
  const ids = new Set(tasks.map((t) => t.id));
  const edges = tasks.flatMap((t) =>
    t.dependsOn
      .filter((d) => ids.has(d))
      .map((d) => ({ id: `${d}->${t.id}`, source: d, target: t.id })),
  );
  const graph: ElkNode = await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.spacing.nodeNode': '20',
      'elk.layered.spacing.nodeNodeBetweenLayers': '56',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
    },
    children: tasks.map((t) => ({ id: t.id, width: NODE_WIDTH, height: NODE_HEIGHT })),
    edges: edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  });
  return {
    nodes: (graph.children ?? []).map((n: ElkNode) => ({
      id: n.id,
      x: n.x ?? 0,
      y: n.y ?? 0,
      width: n.width ?? NODE_WIDTH,
      height: n.height ?? NODE_HEIGHT,
    })),
    edges,
    width: graph.width ?? 0,
    height: graph.height ?? 0,
  };
}
