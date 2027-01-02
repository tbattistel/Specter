/** The marker the agent must put on its last line. */
export const RESULT_MARKER = 'SPECTER_RESULT';

/** A place the agent asks a human reviewer to look at. */
export interface ReviewFocus {
  file: string;
  line?: number;
  why: string;
}

export interface ReportedResult {
  status: 'success' | 'failure';
  summary?: string;
  /** Up to three places a human should look, and why. */
  reviewFocus?: ReviewFocus[];
  /** Where the agent departed from design.md. */
  deviations?: string[];
  /** Tests the agent added or changed. */
  testsAdded?: string[];
}

const MAX_TEXT = 300;
const text = (v: unknown, max = MAX_TEXT) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

/** Keep the strings of a list, cut to size; anything else gives undefined. */
function strings(v: unknown, limit: number): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.map((x) => text(x)).filter((x): x is string => !!x);
  return out.length ? out.slice(0, limit) : undefined;
}

function focusList(v: unknown): ReviewFocus[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: ReviewFocus[] = [];
  for (const item of v) {
    if (!item || typeof item !== 'object') continue;
    const { file, line, why } = item as Record<string, unknown>;
    const f = text(file, 500);
    const w = text(why);
    if (!f || !w) continue;
    out.push({
      file: f,
      ...(Number.isInteger(line) && (line as number) > 0 ? { line: line as number } : {}),
      why: w,
    });
  }
  return out.length ? out.slice(0, 3) : undefined;
}

/**
 * How a task run ended:
 * - `succeeded`: stopReason `end_turn` and a last line reporting success
 * - `failed`: the agent reported failure, or stopped for another reason
 * - `no-result`: the turn ended but the last line was not a valid result line
 * - `crashed`: the agent process exited or the connection broke mid-run
 * - `signed-out`: the agent refused to run because it has no usable login
 * - `timed-out`: no end of turn before the timeout (a hung agent)
 * - `cancelled`: stopped by the caller
 */
export type RunOutcome =
  'succeeded' | 'failed' | 'no-result' | 'crashed' | 'signed-out' | 'timed-out' | 'cancelled';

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
    const v = value as Record<string, unknown>;
    const { status, summary } = v;
    if (status !== 'success' && status !== 'failure') return undefined;
    const out: ReportedResult = {
      status,
      summary: typeof summary === 'string' ? summary : undefined,
    };
    // Optional notes for the reviewer: a bad field is dropped, never the whole line.
    const reviewFocus = focusList(v.reviewFocus);
    const deviations = strings(v.deviations, 10);
    const testsAdded = strings(v.testsAdded, 50);
    if (reviewFocus) out.reviewFocus = reviewFocus;
    if (deviations) out.deviations = deviations;
    if (testsAdded) out.testsAdded = testsAdded;
    return out;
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
