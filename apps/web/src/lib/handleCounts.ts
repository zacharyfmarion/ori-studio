/**
 * References to one engine's handles, each freed as its last goes.
 *
 * A handle is only a number, and every engine numbers its own from 0, so a
 * count belongs to one engine: handles of two in one count would free each
 * other's.
 */
export interface HandleCounts {
  /** Take a reference to `handle`. No-op for a figure that has none yet. */
  retain(handle: number | null | undefined): void;
  /**
   * Drop a reference. Frees the handle when the last one goes. Releasing a handle
   * that is not held is ignored — the same figure object can legitimately appear
   * in several history entries, and a double release would free it early.
   */
  release(handle: number | null | undefined): void;
  /** Current reference count, for tests and diagnostics. */
  count(handle: number): number;
  /**
   * How many times the handle space has been torn down wholesale.
   *
   * Bumped by {@link reset} and {@link forget}. An async caller holding a handle it obtained
   * earlier — a background rehydrate, say — compares this before adopting: the
   * number changing means every handle from before, including the one it is
   * holding, belongs to a kernel document that no longer exists.
   *
   * A counter rather than a flag because the question is "is this still the same
   * space", which two loads in a row would answer wrongly with a boolean.
   */
  epoch(): number;
  /** Free every handle still held; settles once the engine has. */
  reset(): Promise<void>;
  /** Drop every reference and free nothing: the engine went, and its handles with it. */
  forget(): void;
}

/** `free` lets go of a handle no reference is left to. */
export function createHandleCounts(free: (handle: number) => Promise<void> | void): HandleCounts {
  /** Live reference count per handle. Entries reaching 0 are freed and dropped. */
  const counts = new Map<number, number>();
  let epoch = 0;

  return {
    retain(handle) {
      // Handle 0 is a valid wasm slot index; only null/undefined means "not ready".
      if (handle == null) return;
      counts.set(handle, (counts.get(handle) ?? 0) + 1);
    },
    release(handle) {
      if (handle == null) return;
      const count = counts.get(handle);
      if (count === undefined) return;
      if (count > 1) {
        counts.set(handle, count - 1);
        return;
      }
      counts.delete(handle);
      void free(handle);
    },
    count: (handle) => counts.get(handle) ?? 0,
    epoch: () => epoch,
    reset() {
      epoch += 1;
      const freed = [...counts.keys()].map((handle) => free(handle));
      counts.clear();
      return Promise.allSettled(freed).then(() => undefined);
    },
    forget() {
      epoch += 1;
      counts.clear();
    },
  };
}
