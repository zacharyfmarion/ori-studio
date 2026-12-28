/**
 * A view edit captured once the view rests (Pose's orbit): only the newest
 * value is kept while a capture runs, and it is captured `delay` ms after the
 * last move.
 *
 * - **A press holds it** ({@link SettledTask.hold}). While a pointer is down
 *   nothing is captured, however long the view rests, so one drag is one
 *   capture and one undo step; letting go ({@link SettledTask.release}) starts
 *   the rest from then. A value offered with no press — a wheel, a key, a
 *   turn of the view cube — rests on its own, as it always did.
 * - **A capture no longer wanted is stopped.** A press, a newer value and a
 *   cancel each abort the running capture's `signal`, as well as making its
 *   `current` false so nothing it finishes is committed. A press puts its
 *   value back to wait for the release, unless a newer one came: the view
 *   still shows it.
 */
export interface SettledTask<T> {
  /** The view moved: `value` is captured once it has rested `delay` ms with no press. */
  offer(value: T): void;
  /** A press: nothing is captured until {@link release}, and the capture running is stopped. */
  hold(): void;
  /** The press let go: the value waiting rests from now. */
  release(): void;
  /** Drop the value waiting and stop the capture running: history moved, or the view is back where it was. */
  cancel(): void;
  /** Capture the value waiting now, held or not: the view is going. */
  flush(): Promise<void>;
}

export function settledTask<T>(
  write: (value: T, current: () => boolean, signal: AbortSignal) => Promise<unknown>,
  delay = 450
): SettledTask<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: T | undefined;
  let running: Promise<void> | null = null;
  let generation = 0;
  let held = false;
  /** The value being captured, and its stop. */
  let writing: { value: T; stop: AbortController } | null = null;

  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const drain = (): Promise<void> => {
    running ??= (async () => {
      await null;
      try {
        while (pending !== undefined && timer === null && !held) {
          const value = pending,
            epoch = generation,
            stop = new AbortController();
          pending = undefined;
          writing = { value, stop };
          try {
            await write(value, () => epoch === generation, stop.signal);
          } finally {
            writing = null;
          }
        }
      } finally {
        running = null;
      }
    })();
    return running;
  };
  /** Wait `delay` from now for the value waiting, unless a press holds it. */
  const rest = () => {
    stopTimer();
    if (held || pending === undefined) return;
    timer = setTimeout(() => {
      timer = null;
      void drain();
    }, delay);
  };

  return {
    offer(value: T) {
      generation++;
      pending = value;
      writing?.stop.abort();
      rest();
    },
    hold() {
      held = true;
      stopTimer();
      if (!writing) return;
      generation++;
      if (pending === undefined) pending = writing.value;
      writing.stop.abort();
    },
    release() {
      if (!held) return;
      held = false;
      rest();
    },
    cancel() {
      generation++;
      pending = undefined;
      stopTimer();
      writing?.stop.abort();
    },
    flush() {
      held = false;
      stopTimer();
      return drain();
    },
  };
}
