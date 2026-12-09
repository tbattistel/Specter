import { token } from './api.js';

export type LiveEventType =
  | 'hello'
  | 'plan'
  | 'plan-removed'
  | 'questions'
  | 'inbox'
  | 'progress'
  | 'runs'
  | 'run'
  | 'transcript'
  | 'draft'
  | 'listening';

export interface Listening {
  plans: string[];
  drafts: string[];
}

/** Connection state and the latest "agent is listening" sets, shared by every page. */
export const live = $state({
  connected: false,
  listening: { plans: [], drafts: [] } as Listening,
});

type Handler = (data: unknown) => void;
// Subscriber bookkeeping, deliberately not reactive.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const handlers = new Map<LiveEventType, Set<Handler>>();
const TYPES: LiveEventType[] = [
  'hello',
  'plan',
  'plan-removed',
  'questions',
  'inbox',
  'progress',
  'runs',
  'run',
  'transcript',
  'draft',
  'listening',
];

let source: EventSource | undefined;

function connect() {
  source = new EventSource(`/api/events?t=${encodeURIComponent(token)}`);
  source.onopen = () => (live.connected = true);
  // EventSource reconnects by itself; this just shows the state.
  source.onerror = () => (live.connected = false);
  for (const type of TYPES) {
    source.addEventListener(type, (e) => {
      const data = JSON.parse((e as MessageEvent<string>).data) as unknown;
      if (type === 'hello') {
        live.connected = true;
        live.listening = (data as { listening: Listening }).listening;
      }
      if (type === 'listening') live.listening = data as Listening;
      for (const fn of handlers.get(type) ?? []) fn(data);
    });
  }
}

/**
 * Call `fn` for each live event of `type`; returns an unsubscribe function, so it can be
 * returned from `$effect`. Subscribe to `hello` to refetch after a reconnect, since
 * changes may have been missed while disconnected.
 */
export function onLive<T = unknown>(type: LiveEventType, fn: (data: T) => void): () => void {
  if (!source) connect();
  const wrapped = fn as Handler;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  if (!handlers.has(type)) handlers.set(type, new Set());
  handlers.get(type)!.add(wrapped);
  return () => handlers.get(type)!.delete(wrapped);
}
