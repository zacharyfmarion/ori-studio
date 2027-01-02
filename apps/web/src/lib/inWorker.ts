/**
 * One piece of work in a worker of its own, started for it and ended after it,
 * so the memory it took goes with it. Stopping the work ends the worker where it
 * stands.
 */
import { wrap, type Remote } from 'comlink';
import { attachWorkerDiagnostics, type WorkerName } from './workerDiagnostics';

/** The worker died at its work, or never ran. */
export class WorkerCrash extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerCrash';
  }
}

export interface OwnWorker {
  name: WorkerName;
  /** Its `new Worker(new URL(…))` is the caller's to write out: the build finds a worker by that. */
  start: () => Worker;
  /** Stopped, the work rejects with an `AbortError`. */
  signal?: AbortSignal;
}

export async function inWorker<Api, Result>(
  { name, start, signal }: OwnWorker,
  work: (api: Remote<Api>) => Promise<Result>
): Promise<Result> {
  const stopped = () => new DOMException('The work was stopped.', 'AbortError');
  if (signal?.aborted) throw stopped();
  const worker = start();
  const done = new AbortController();
  try {
    return await new Promise<Result>((resolve, reject) => {
      const detach = attachWorkerDiagnostics(worker, name, ({ message }) =>
        reject(new WorkerCrash(message))
      );
      done.signal.addEventListener('abort', detach);
      signal?.addEventListener('abort', () => reject(stopped()), { signal: done.signal });
      work(wrap<Api>(worker)).then(resolve, reject);
    });
  } finally {
    done.abort();
    worker.terminate();
  }
}
