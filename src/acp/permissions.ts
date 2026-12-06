import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
  ToolKind,
} from '@agentclientprotocol/sdk';

/**
 * How permission requests are answered while a task runs unattended.
 * - `allow`: approve every tool call (the default: tasks run without a human watching)
 * - `reject`: reject every tool call
 * - `{ allow, reject }`: decide by tool kind (read, edit, delete, move, search, execute,
 *   think, fetch, switch_mode, other); kinds in neither list use `default`
 */
export type PermissionPolicy =
  'allow' | 'reject' | { allow?: ToolKind[]; reject?: ToolKind[]; default?: 'allow' | 'reject' };

export function decide(
  policy: PermissionPolicy,
  kind: ToolKind | null | undefined,
): 'allow' | 'reject' {
  if (policy === 'allow' || policy === 'reject') return policy;
  const k = kind ?? 'other';
  if (policy.reject?.includes(k)) return 'reject';
  if (policy.allow?.includes(k)) return 'allow';
  return policy.default ?? 'reject';
}

/**
 * Answer a `session/request_permission` request. Picks a one-time option over an
 * "always" one so a policy decision never outlives the session. If the agent offers no
 * option of the wanted kind, the request is cancelled.
 */
export function answerPermission(
  policy: PermissionPolicy,
  req: RequestPermissionRequest,
): { response: RequestPermissionResponse; decision: 'allow' | 'reject' } {
  const decision = decide(policy, req.toolCall.kind);
  const order =
    decision === 'allow' ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always'];
  for (const kind of order) {
    const option = req.options.find((o) => o.kind === kind);
    if (option) {
      return {
        decision,
        response: { outcome: { outcome: 'selected', optionId: option.optionId } },
      };
    }
  }
  return { decision, response: { outcome: { outcome: 'cancelled' } } };
}
