// @vitest-environment jsdom
/**
 * The held session against a made-up worker, reached through comlink as the
 * real one is, over a kernel that locks as the real one does: a crash while it
 * changes something stops every later call, a crash while it reads stops only
 * the later changes.
 */
import { expose, type Endpoint } from 'comlink';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerWorkerFailureSink } from '../lib/workerDiagnostics';
import { openCpLongSession } from './cpLongSession';
import { createCpTaskSession } from './cpTaskSession';

const invoke = vi.hoisted(() => vi.fn());
const platform = vi.hoisted(() => ({ desktop: false }));
const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('../platform/runtime', () => ({ isDesktopRuntime: () => platform.desktop }));
vi.mock('../monitoring', () => ({ reportError: monitoring.reportError }));

const uncoded = (message: string) => ({ code: 'oristudio_cp_wasm_error', message });

function madeUpKernel() {
  let crashedWhile: 'reading' | 'changing' | null = null;
  const read = () => {
    if (crashedWhile === 'changing') throw uncoded('already mutably borrowed');
  };
  const change = () => {
    if (crashedWhile) throw uncoded('already borrowed');
  };
  return {
    async summary() {
      read();
      return { line_segments: 4 };
    },
    async documentGeometry() {
      read();
      crashedWhile ??= 'reading';
      throw uncoded('unreachable');
    },
    async exportCp() {
      read();
      throw uncoded('refused without a code');
    },
    async deselectAll() {
      change();
      crashedWhile = 'changing';
      throw uncoded('unreachable');
    },
    async freeDocument() {
      change();
      throw { code: 'invalid_handle', message: 'invalid handle' };
    },
    async loadCp() {
      change();
      throw { code: 'parse_error', message: 'not a crease pattern' };
    },
    /** Never answers. */
    async snapshot() {
      return new Promise(() => undefined);
    },
  };
}

/** One end of a channel that delivers a task later, as a worker's does. */
class FakePort extends EventTarget {
  other: FakePort | null = null;
  postMessage(message: unknown): void {
    const data: unknown = structuredClone(message);
    setTimeout(() => this.other?.dispatchEvent(new MessageEvent('message', { data })), 0);
  }
}

class MadeUpWorker extends FakePort {
  static made: MadeUpWorker[] = [];
  terminated = false;
  constructor() {
    super();
    const inside = new FakePort();
    this.other = inside;
    inside.other = this;
    expose(madeUpKernel(), inside as unknown as Endpoint);
    MadeUpWorker.made.push(this);
  }
  terminate(): void {
    this.terminated = true;
    this.other = null;
  }
}

/** The page's own say about a dead worker: a toast. */
const toast = vi.fn();
/** Whether a promise has settled by now. */
const settled = async (promise: Promise<unknown>) => {
  await new Promise((resolve) => setTimeout(resolve, 10));
  return Promise.race([promise.then(() => true), Promise.resolve(false)]);
};
const lostAs = (reason: string) => ({ code: 'cp_engine_lost', reason });
const never = () => new AbortController().signal;

beforeEach(() => {
  platform.desktop = false;
  MadeUpWorker.made = [];
  vi.stubGlobal('Worker', MadeUpWorker);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  registerWorkerFailureSink(toast);
});
afterEach(() => {
  registerWorkerFailureSink(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('a refused call', () => {
  it('rejects with the refusal and loses nothing', async () => {
    const session = await openCpLongSession();
    await expect(session.client.loadCp('')).rejects.toMatchObject({ code: 'parse_error' });
    await expect(session.client.exportCp(0)).rejects.toMatchObject({
      message: 'refused without a code',
    });

    expect(await session.client.summary(0)).toEqual({ line_segments: 4 });
    expect(session.isOpen()).toBe(true);
    expect(await settled(session.lost)).toBe(false);
    expect(monitoring.reportError).not.toHaveBeenCalled();
  });
});

describe('a crash', () => {
  it('of the worker leaves no call waiting and is told once', async () => {
    const session = await openCpLongSession();
    const told = vi.fn();
    void session.lost.then(told);
    const first = session.client.snapshot(0);
    const second = session.client.snapshot(1);

    const [worker] = MadeUpWorker.made;
    worker.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }));
    worker.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }));

    await expect(first).rejects.toMatchObject(lostAs('crashed'));
    await expect(second).rejects.toMatchObject(lostAs('crashed'));
    await expect(session.client.summary(0)).rejects.toMatchObject(lostAs('crashed'));
    expect(told.mock.calls).toEqual([[expect.objectContaining(lostAs('crashed'))]]);
    expect(session.isOpen()).toBe(false);
    expect(worker.terminated).toBe(true);
    expect(monitoring.reportError).toHaveBeenCalledOnce();
    expect(toast).not.toHaveBeenCalled();
  });

  it('of the worker reaches the work inside run as the same loss', async () => {
    const session = await openCpLongSession();
    const work = session.run(() => session.client.snapshot(0), never(), null);
    MadeUpWorker.made[0].dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }));

    await expect(work).rejects.toMatchObject(lostAs('crashed'));
    await expect(session.run(async () => 1, never())).rejects.toMatchObject(lostAs('crashed'));
  });

  it.each([
    ['changes the pattern', 'deselectAll'],
    ['reads it, after which it still answers reads', 'documentGeometry'],
  ] as const)('of the kernel while it %s ends the session', async (_when, call) => {
    const session = await openCpLongSession();
    const waiting = session.client.snapshot(0);
    await expect(session.client[call](0)).rejects.toMatchObject(lostAs('crashed'));

    await expect(waiting).rejects.toMatchObject(lostAs('crashed'));
    await expect(session.lost).resolves.toMatchObject(lostAs('crashed'));
    expect(MadeUpWorker.made[0].terminated).toBe(true);
    expect(monitoring.reportError).toHaveBeenCalledOnce();
  });

  it('of a plain task session is still the page’s to say, and closes it', async () => {
    const session = await createCpTaskSession();
    const work = session.run(() => session.client.snapshot(0), never());
    MadeUpWorker.made[0].dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }));

    await expect(work).rejects.toThrow('out of memory');
    expect(session.isOpen()).toBe(false);
    expect(toast).toHaveBeenCalledOnce();
  });

  it('is not reported when the worker never loaded', async () => {
    const session = await openCpLongSession();
    const waiting = session.client.summary(0);
    MadeUpWorker.made[0].dispatchEvent(new Event('error'));

    await expect(waiting).rejects.toMatchObject(lostAs('unloaded'));
    await expect(session.lost).resolves.toMatchObject(lostAs('unloaded'));
    expect(monitoring.reportError).not.toHaveBeenCalled();
  });
});

describe('an engine that does not start', () => {
  /** Answers with what the start rejects with, once `end` has been done to its worker. */
  const startThenEnd = async (end: (worker: MadeUpWorker) => void, signal?: AbortSignal) => {
    // Only then does a start wait for its worker.
    vi.stubGlobal('crossOriginIsolated', true);
    const starting = openCpLongSession(signal).catch((error: unknown) => error);
    end(MadeUpWorker.made[0]);
    return starting;
  };

  it('is reported once when it crashed', async () => {
    const error = await startThenEnd((worker) =>
      worker.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }))
    );

    expect(error).toMatchObject({ message: 'out of memory' });
    expect(monitoring.reportError).toHaveBeenCalledOnce();
  });

  it('is not when its worker never loaded, or its owner closed it', async () => {
    await startThenEnd((worker) => worker.dispatchEvent(new Event('error')));
    MadeUpWorker.made = [];
    const stop = new AbortController();
    const error = await startThenEnd(() => stop.abort(), stop.signal);

    expect(error).toMatchObject({ name: 'AbortError' });
    expect(monitoring.reportError).not.toHaveBeenCalled();
  });
});

describe('closing', () => {
  it('leaves no call waiting, and is no loss', async () => {
    const session = await openCpLongSession();
    const waiting = session.client.snapshot(0);
    await session.close();

    await expect(waiting).rejects.toMatchObject(lostAs('closed'));
    await expect(session.client.summary(0)).rejects.toMatchObject(lostAs('closed'));
    expect(MadeUpWorker.made[0].terminated).toBe(true);
    expect(await settled(session.lost)).toBe(false);
  });

  it('by a stopped fold does the same, and the fold reads as stopped', async () => {
    const session = await openCpLongSession();
    const stop = new AbortController();
    const fold = session.run(() => session.client.snapshot(0), stop.signal, null);
    const waiting = session.client.snapshot(1);
    stop.abort();

    await expect(fold).rejects.toMatchObject({ name: 'AbortError' });
    await expect(waiting).rejects.toMatchObject(lostAs('closed'));
    expect(session.isOpen()).toBe(false);
    expect(await settled(session.lost)).toBe(false);
  });
});

describe('in the desktop app', () => {
  const answers = (failure: { code: string; message: string }) =>
    invoke.mockImplementation(async (command: string) => {
      if (command === 'cp_create_session') return 17;
      if (command === 'cp_document_summary') throw failure;
      return undefined;
    });
  beforeEach(() => {
    platform.desktop = true;
  });

  it.each(['engine_task', 'engine_poisoned'])(
    'a call that comes back as %s ends the session and gives back its place',
    async (code) => {
      answers({ code, message: 'CP engine' });
      const session = await openCpLongSession();
      await expect(session.client.summary(0)).rejects.toMatchObject(lostAs('crashed'));
      await expect(session.lost).resolves.toMatchObject(lostAs('crashed'));
      await session.close();
      expect(invoke).toHaveBeenCalledWith('cp_close_session', { sessionId: 17 });
    }
  );

  it('a refused call loses nothing', async () => {
    answers({ code: 'invalid_handle', message: 'invalid handle' });
    const session = await openCpLongSession();
    await expect(session.client.summary(9)).rejects.toMatchObject({ code: 'invalid_handle' });
    expect(session.isOpen()).toBe(true);
    expect(invoke).not.toHaveBeenCalledWith('cp_close_session', expect.anything());
  });
});

it('hands its client through a promise without asking the engine', async () => {
  const session = await openCpLongSession();
  const client = await Promise.resolve(session.client);
  expect(await client.summary(0)).toEqual({ line_segments: 4 });
});
