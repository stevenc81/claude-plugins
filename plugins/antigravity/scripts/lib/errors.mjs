// One failure of `antigravity exec`. `reason` is the `reason` of the
// `turn.failed` line. `stderr` holds agy's stderr, when agy ran.
const EXIT_CODES = { usage: 2, thread: 2, hooks: 2, usage_limit: 3 };
const SIGNAL_EXIT_CODES = { SIGINT: 130, SIGTERM: 143 };

export class ExecError extends Error {
  constructor(reason, message, { stderr = "", signal = null } = {}) {
    super(message);
    this.name = "ExecError";
    this.reason = reason;
    this.stderr = stderr;
    this.exitCode = (reason === "interrupted" ? SIGNAL_EXIT_CODES[signal] : EXIT_CODES[reason]) ?? 1;
  }
}

export const usageError = (message) => new ExecError("usage", message);
export const interruptedError = (signal) => new ExecError("interrupted", `Stopped by ${signal}.`, { signal });
