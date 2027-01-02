// @vitest-environment jsdom
import { expose } from 'comlink';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inWorker, WorkerCrash } from './inWorker';

/** A worker whose other end is in this thread. */
class NearWorker extends EventTarget {
  readonly terminate = vi.fn(() => this.channel.port1.close());
  private readonly channel = new MessageChannel();

  constructor(api: object) {
    super();
    expose(api, this.channel.port2);
    this.channel.port1.onmessage = ({ data }) =>
      this.dispatchEvent(new MessageEvent('message', { data }));
  }

  postMessage(message: unknown, transfer: Transferable[] = []) {
    this.channel.port1.postMessage(message, transfer);
  }
}

interface Api {
  double: (value: number) => number;
  fail: () => never;
  never: () => Promise<void>;
}
const api: Api = {
  double: (value) => 2 * value,
  fail: () => {
    throw new Error('It is not a number.');
  },
  never: () => new Promise(() => undefined),
};

function worked<Result>(
  work: Parameters<typeof inWorker<Api, Result>>[1],
  signal?: AbortSignal
): { worker: NearWorker; result: Promise<Result> } {
  const worker = new NearWorker(api);
  const start = () => worker as unknown as Worker;
  return { worker, result: inWorker<Api, Result>({ name: 'diagram-pdf', start, signal }, work) };
}

describe('work in a worker of its own', () => {
  afterEach(() => void vi.restoreAllMocks());

  it('gives what the worker answers, and ends it', async () => {
    const { worker, result } = worked((remote) => remote.double(21));
    expect(worker.terminate).not.toHaveBeenCalled();
    expect(await result).toBe(42);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('fails as the work does, and ends the worker too', async () => {
    const { worker, result } = worked((remote) => remote.fail());
    await expect(result).rejects.toThrow('It is not a number.');
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('ends the worker where it stands once it is stopped', async () => {
    const stop = new AbortController();
    const { worker, result } = worked((remote) => remote.never(), stop.signal);
    stop.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('starts no worker for what is stopped already', async () => {
    const start = vi.fn<() => Worker>();
    const asked = inWorker({ name: 'diagram-pdf', start, signal: AbortSignal.abort() }, vi.fn());
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
    expect(start).not.toHaveBeenCalled();
  });

  it('does not wait for a worker that has died', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { worker, result } = worked((remote) => remote.never());
    worker.dispatchEvent(new Event('error'));
    await expect(result).rejects.toBeInstanceOf(WorkerCrash);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
