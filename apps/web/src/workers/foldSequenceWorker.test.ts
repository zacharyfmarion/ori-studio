/**
 * The Fold worker over a mocked bridge.
 *
 * Its start: a wasm module that failed to arrive or compile is asked for
 * again by the next call, so the session's "Try again" — which calls the same
 * live worker — can succeed without the worker being replaced.
 *
 * Its traps: a call the engine failed halfway — a `WebAssembly.RuntimeError`,
 * wasm-bindgen's "recursive use" from an instance something already broke,
 * any other throw that is not an envelope — kills the engine. That call and
 * every later one answer `fold_engine_trapped` without touching the instance
 * again, for the runtime to replace the worker; an envelope leaves it sound.
 *
 * Insert's refold: the calls that only read states are answered between a
 * Repeat rebuild's slices, and a Repeat's record, which lands entries and
 * lets them go, waits its turn behind it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Api = Record<string, (...args: unknown[]) => Promise<unknown>>;

const worker = vi.hoisted(() => ({
  api: null as Api | null,
  inits: 0,
  /** Whether the first start fails, as a fetch offline does. */
  failFirstInit: false,
  /** What the engine's next `live()` calls throw, in turn; it answers once they run out. */
  throwOnLive: [] as unknown[],
  /** Calls that reached the engine. */
  engineCalls: [] as string[],
  /** The refold's calls that ran, in order. */
  rebased: [] as string[],
}));

vi.mock('comlink', () => ({
  expose: (api: Api) => {
    worker.api = api;
  },
}));

vi.mock('../fold/rebase/foldRebaseCalls', () => ({
  rebaseInsertedIn: (_calls: unknown, state: number) => {
    worker.rebased.push(`inserted ${state}`);
    return [];
  },
  rebaseReseatIn: (_calls: unknown, input: { newParent: number }) => {
    worker.rebased.push(`reseat ${input.newParent}`);
    return { moved: 0, cut: 0, refined: 0, left: 0 };
  },
  rebaseCompareIn: (_calls: unknown, input: { now: number }) => {
    worker.rebased.push(`compare ${input.now}`);
    return { outcome: 'same', placed: true, by: 'fingerprint' };
  },
  rebaseRecordRepeatIn: (_calls: unknown, input: { parent: number }) => {
    worker.rebased.push(`record ${input.parent}`);
    return { status: 'refused', code: 'repeat_parent_changed', at: 0 };
  },
  /** A rebuild that runs until it is stopped, yielding between engine calls as the real one does. */
  rebaseRebuildRepeatSearch: function* (_calls: unknown, input: { request: { parent: number } }) {
    worker.rebased.push(`rebuild ${input.request.parent}`);
    try {
      for (;;) yield;
    } finally {
      worker.rebased.push('rebuild let go');
    }
  },
}));

vi.mock('../generated/oristudio-fold-wasm/oristudio_fold_wasm', () => ({
  default: () => {
    worker.inits += 1;
    return worker.failFirstInit && worker.inits === 1
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve();
  },
  FoldEngine: class {
    live() {
      worker.engineCalls.push('live');
      const thrown = worker.throwOnLive.shift();
      if (thrown !== undefined) throw thrown;
      return 3;
    }
    summary() {
      worker.engineCalls.push('summary');
      throw { code: 'unknown_state', message: 'no state 9' };
    }
  },
  fold_engine_version: () => 7,
}));

/** A worker module of its own, as each spawned worker has. */
async function freshWorker(): Promise<Api> {
  vi.resetModules();
  worker.api = null;
  await import('./foldSequenceWorker');
  return worker.api!;
}

beforeEach(() => {
  worker.inits = 0;
  worker.failFirstInit = false;
  worker.throwOnLive = [];
  worker.engineCalls = [];
  worker.rebased = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('the Fold worker', () => {
  it('starts the module again on the next call after a start that failed', async () => {
    worker.failFirstInit = true;
    const api = await freshWorker();

    await expect(api.engineVersion!()).rejects.toEqual({
      code: 'oristudio_fold_wasm_error',
      message: 'Failed to fetch',
    });
    await expect(api.engineVersion!()).resolves.toBe(7);
    await expect(api.engineVersion!()).resolves.toBe(7);
    // Started once more, then kept.
    expect(worker.inits).toBe(2);
  });

  it('answers a trap mid-call as fold_engine_trapped, and never calls the dead instance again', async () => {
    const api = await freshWorker();
    await expect(api.live!()).resolves.toBe(3);
    const trap = new WebAssembly.RuntimeError('unreachable');
    worker.throwOnLive.push(trap);

    const trapped = await api.live!().catch((error: unknown) => error);
    expect(trapped).toMatchObject({
      code: 'fold_engine_trapped',
      trap: 'wasm_trap',
      message: 'unreachable',
    });
    // Its own stack, for Sentry: the module's frames, not the runtime's.
    expect((trapped as { stack?: string }).stack).toBe(trap.stack);

    // The instance would answer now; it is not asked.
    const reached = worker.engineCalls.length;
    await expect(api.live!()).rejects.toBe(trapped);
    await expect(api.summary!(1)).rejects.toBe(trapped);
    await expect(api.engineVersion!()).rejects.toBe(trapped);
    expect(worker.engineCalls).toHaveLength(reached);
  });

  it('calls an instance already broken, which answers "recursive use", poisoned', async () => {
    const api = await freshWorker();
    worker.throwOnLive.push(
      new Error('recursive use of an object detected which would lead to unsafe aliasing in rust')
    );
    await expect(api.live!()).rejects.toMatchObject({
      code: 'fold_engine_trapped',
      trap: 'engine_poisoned',
    });
  });

  it('calls any other throw that is not an envelope a trap', async () => {
    const api = await freshWorker();
    worker.throwOnLive.push(new RangeError('Maximum call stack size exceeded'));
    await expect(api.live!()).rejects.toMatchObject({
      code: 'fold_engine_trapped',
      trap: 'unexpected_error',
      message: 'Maximum call stack size exceeded',
    });
  });

  it('passes an envelope through and keeps the engine', async () => {
    const api = await freshWorker();
    await expect(api.summary!(9)).rejects.toEqual({ code: 'unknown_state', message: 'no state 9' });
    await expect(api.live!()).resolves.toBe(3);
  });
});

describe('Insert’s refold in the Fold worker', () => {
  it('answers the creases, the re-seat and the comparison between a rebuild’s slices, and records a Repeat once the rebuild’s turn is over', async () => {
    const api = await freshWorker();
    const ticket = { id: 41 };
    const rebuilding = api.rebaseRebuildRepeat!({ request: { parent: 9 } }, ticket).catch(
      (error: unknown) => error
    );
    await vi.waitFor(() => expect(worker.rebased).toContain('rebuild 9'));
    const recording = api.rebaseRecordRepeat!({ parent: 5 });

    // Each only reads states: answered while the rebuild runs.
    await expect(api.rebaseInserted!(4, { kind: 'precrease' })).resolves.toEqual([]);
    await expect(api.rebaseReseat!({ newParent: 6 })).resolves.toMatchObject({ moved: 0 });
    await expect(api.rebaseCompare!({ now: 7 })).resolves.toMatchObject({ outcome: 'same' });
    // The record folds entries and lets them go: it waits its turn behind the rebuild.
    expect(worker.rebased).not.toContain('record 5');

    await api.cancelSearch!(ticket.id);
    await expect(rebuilding).resolves.toEqual({
      code: 'fold_search_cancelled',
      message: 'The search was cancelled.',
    });
    await expect(recording).resolves.toEqual({
      status: 'refused',
      code: 'repeat_parent_changed',
      at: 0,
    });
    expect(worker.rebased).toEqual([
      'rebuild 9',
      'inserted 4',
      'reseat 6',
      'compare 7',
      'rebuild let go',
      'record 5',
    ]);
  });

  it('stops a rebuild cancelled before its turn came, without starting it', async () => {
    const api = await freshWorker();
    const first = { id: 51 };
    const second = { id: 52 };
    const running = api.rebaseRebuildRepeat!({ request: { parent: 1 } }, first).catch(
      (error: unknown) => error
    );
    const waiting = api.rebaseRebuildRepeat!({ request: { parent: 2 } }, second).catch(
      (error: unknown) => error
    );
    await vi.waitFor(() => expect(worker.rebased).toContain('rebuild 1'));

    await api.cancelSearch!(second.id);
    await api.cancelSearch!(first.id);
    await expect(running).resolves.toMatchObject({ code: 'fold_search_cancelled' });
    await expect(waiting).resolves.toMatchObject({ code: 'fold_search_cancelled' });
    expect(worker.rebased).toEqual(['rebuild 1', 'rebuild let go']);
  });
});
