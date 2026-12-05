/** Documented exit codes. */
export const EXIT = {
  OK: 0,
  /** The command ran but failed or found problems (e.g. validation errors). */
  FAILED: 1,
  /** Bad arguments or unknown command. */
  USAGE: 2,
  /** `wait` / `ask` timed out with nothing to return yet. Run the same command again. */
  TIMEOUT: 3,
} as const;

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

/** Thrown for bad arguments; reported with the command's usage line and exit code 2. */
export class UsageError extends Error {}
