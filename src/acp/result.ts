/** The marker the agent must put on its last line. */
export const RESULT_MARKER = 'SPECTER_RESULT';

export interface ReportedResult {
  status: 'success' | 'failure';
  summary?: string;
}

/**
 * How a task run ended:
 * - `succeeded`: stopReason `end_turn` and a last line reporting success
 * - `failed`: the agent reported failure, or stopped for another reason
 * - `no-result`: the turn ended but the last line was not a valid result line
 * - `crashed`: the agent process exited or the connection broke mid-run
 * - `timed-out`: no end of turn before the timeout (a hung agent)
 * - `cancelled`: stopped by the caller
 */
export type RunOutcome =
  'succeeded' | 'failed' | 'no-result' | 'crashed' | 'timed-out' | 'cancelled';

/**
 * Parse the last non-empty line of the agent's reply. Accepts
 * `SPECTER_RESULT {"status":"success","summary":"..."}`, optionally wrapped in backticks.
 */
export function parseResultLine(text: string): ReportedResult | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^`{3,}\w*$/.test(l));
  const last = lines
    .at(-1)
    ?.replace(/^`+|`+$/g, '')
    .trim();
  if (!last?.startsWith(RESULT_MARKER)) return undefined;
  try {
    const value = JSON.parse(last.slice(RESULT_MARKER.length).trim()) as unknown;
    if (!value || typeof value !== 'object') return undefined;
    const { status, summary } = value as Record<string, unknown>;
    if (status !== 'success' && status !== 'failure') return undefined;
    return { status, summary: typeof summary === 'string' ? summary : undefined };
  } catch {
    return undefined;
  }
}

/** Classify a finished turn from its stopReason and the agent's reply text. */
export function classifyTurn(
  stopReason: string,
  text: string,
): { outcome: RunOutcome; reported?: ReportedResult; error?: string } {
  if (stopReason === 'cancelled') return { outcome: 'cancelled', error: 'the turn was cancelled' };
  const reported = parseResultLine(text);
  if (stopReason !== 'end_turn') {
    return { outcome: 'failed', reported, error: `agent stopped with stopReason "${stopReason}"` };
  }
  if (!reported) {
    return {
      outcome: 'no-result',
      error: `the reply's last line was not a valid ${RESULT_MARKER} line`,
    };
  }
  if (reported.status === 'failure') {
    return { outcome: 'failed', reported, error: reported.summary ?? 'the agent reported failure' };
  }
  return { outcome: 'succeeded', reported };
}
