import type { OristudioCpCommandResult } from '../engine/oristudioCpTypes';

/** The wait before a check: it coalesces bursts (e.g. held cmd+z). */
export const CP_CHECK_DEBOUNCE_MS = 120;

export interface CpCheckRequest {
  /**
   * What the check speaks for, compared by identity: a snapshot, or a revision
   * number. Read once the wait is over and again as the answer lands; an answer
   * for anything but the latest is dropped. Null when nothing is open, which
   * runs no check.
   */
  subject(): unknown;
  /** Runs `CheckCamv` on the pattern. */
  run(): Promise<OristudioCpCommandResult>;
  landed(result: OristudioCpCommandResult | null): void;
  /** The check could not run. Not called for a pattern that has changed since. */
  failed(error: unknown): void;
}

/** One editor's background foldability check: at most one waits, and the last asked for wins. */
export interface CpCheckRunner {
  schedule(request: CpCheckRequest): void;
  /** Drop a check still waiting. One already running finishes, and its answer goes by `subject`. */
  cancel(): void;
}

export function createCpCheckRunner(): CpCheckRunner {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    cancel,
    schedule(request) {
      cancel();
      timer = setTimeout(() => {
        timer = null;
        const pending = request.subject();
        if (pending === null || pending === undefined) return;
        void request
          .run()
          .then((result) => {
            if (request.subject() !== pending) return;
            request.landed(result.operation === 'CheckCamv' ? result : null);
          })
          .catch((error: unknown) => {
            if (request.subject() === pending) request.failed(error);
          });
      }, CP_CHECK_DEBOUNCE_MS);
    },
  };
}
