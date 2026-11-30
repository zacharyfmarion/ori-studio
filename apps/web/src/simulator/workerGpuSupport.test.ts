// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const probeGpuRender = vi.fn(async () => true);
const retain = vi.fn(() => ({ probeGpuRender }));
const release = vi.fn(() => undefined);

vi.mock('../store/workspaceStore/simulatorRuntime', () => ({
  retainSimulatorClient: retain,
  releaseSimulatorClient: release,
}));

const {
  ensureWorkerGpuSupport,
  markWorkerGpuUnsupported,
  resetWorkerGpuSupportForTests,
  useWorkerGpuSupport,
  workerGpuSupport,
} = await import('./workerGpuSupport');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A component reading the answer with `probe`, and what it read on each render. */
function mountReader(probe: boolean) {
  const read: (boolean | null)[] = [];
  const container = document.createElement('div');
  const root = createRoot(container);
  function Reader({ probe: asks }: { probe: boolean }) {
    read.push(useWorkerGpuSupport(asks));
    return null;
  }
  const render = (asks: boolean) => act(() => root.render(createElement(Reader, { probe: asks })));
  render(probe);
  return { read, render, unmount: () => act(() => root.unmount()) };
}

beforeEach(() => {
  resetWorkerGpuSupportForTests();
  probeGpuRender.mockClear();
  probeGpuRender.mockImplementation(async () => true);
  retain.mockClear();
  release.mockClear();
});

describe('workerGpuSupport', () => {
  it('is unknown until the worker has answered', async () => {
    // Not false. Every consumer commits a canvas on this answer, and rendering
    // the no-GPU state on "not yet" would show the fallback to everyone for the
    // length of a round trip.
    expect(workerGpuSupport()).toBeNull();
    await ensureWorkerGpuSupport();
    expect(workerGpuSupport()).toBe(true);
  });

  it('asks the worker once however many callers want the answer', async () => {
    const [a, b, c] = await Promise.all([
      ensureWorkerGpuSupport(),
      ensureWorkerGpuSupport(),
      ensureWorkerGpuSupport(),
    ]);

    expect([a, b, c]).toEqual([true, true, true]);
    expect(probeGpuRender).toHaveBeenCalledTimes(1);
    // And a later caller reads the cache rather than the worker.
    await ensureWorkerGpuSupport();
    expect(probeGpuRender).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the worker cannot answer', async () => {
    probeGpuRender.mockImplementation(async () => {
      throw new Error('worker terminated');
    });

    await expect(ensureWorkerGpuSupport()).resolves.toBe(false);
    expect(workerGpuSupport()).toBe(false);
  });

  it('holds a worker reference for exactly the probe', async () => {
    // Borrowing a caller's reference would let that caller unmount mid-probe and
    // terminate the worker under an outstanding comlink call, which never
    // rejects — so the cached promise would stay pending for the life of the
    // page and every later caller would await it forever.
    await ensureWorkerGpuSupport();

    expect(retain).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('lets a demonstrated failure overrule a successful probe', async () => {
    await ensureWorkerGpuSupport();
    expect(workerGpuSupport()).toBe(true);

    // A load made with preferGpu that lands on the reference solver anyway: the
    // worker has shown it cannot render, whatever it predicted a moment ago.
    markWorkerGpuUnsupported();

    expect(workerGpuSupport()).toBe(false);
    // The overrule sticks, so the retry after a canvas remount cannot commit a
    // second canvas the same way and loop.
    await expect(ensureWorkerGpuSupport()).resolves.toBe(false);
    expect(probeGpuRender).toHaveBeenCalledTimes(1);
  });
});

describe('useWorkerGpuSupport', () => {
  it('starts no worker while `probe` is false, and still reads the answer another caller cached', async () => {
    // Fold's folded pane asks only while it is 3D: flat folding must never start the simulator's worker.
    const reader = mountReader(false);
    await act(async () => undefined);
    expect(retain).not.toHaveBeenCalled();
    expect(probeGpuRender).not.toHaveBeenCalled();
    expect(reader.read.at(-1)).toBeNull();
    // Another surface probes: the answer reaches this one without it asking.
    await act(async () => {
      await ensureWorkerGpuSupport();
    });
    expect(retain).toHaveBeenCalledTimes(1);
    expect(reader.read.at(-1)).toBe(true);
    // And a demonstrated failure too.
    act(() => markWorkerGpuUnsupported());
    expect(reader.read.at(-1)).toBe(false);
    expect(retain).toHaveBeenCalledTimes(1);
    reader.unmount();
  });

  it('asks the worker once `probe` turns true, and not before', async () => {
    const reader = mountReader(false);
    await act(async () => undefined);
    expect(retain).not.toHaveBeenCalled();
    reader.render(true);
    await act(async () => undefined);
    expect(retain).toHaveBeenCalledTimes(1);
    expect(probeGpuRender).toHaveBeenCalledTimes(1);
    expect(reader.read.at(-1)).toBe(true);
    reader.unmount();
  });
});
