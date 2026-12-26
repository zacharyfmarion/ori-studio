/**
 * Waits for work, but only until `signal` aborts: whoever stops a reading ends
 * its studio too, and a call to a worker that was ended never comes back.
 */
export function unlessStopped(signal: AbortSignal): <T>(work: Promise<T>) => Promise<T> {
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true });
  });
  stopped.catch(() => undefined);
  // First, so that work done already does not go on once it is stopped.
  return (work) => Promise.race([stopped, work]);
}
