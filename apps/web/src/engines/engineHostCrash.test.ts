// @vitest-environment jsdom
/**
 * Edit's engine when it crashes, against a made-up worker reached through
 * comlink as the real one is. The crash is caught where the call was made, so the
 * worker fires no `error` event, and its kernel stays locked behind it: what has
 * to hold is that the next call gets an engine that works.
 */
import { expose, type Endpoint } from 'comlink';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerWorkerFailureSink } from '../lib/workerDiagnostics';
import {
  connectEngine,
  isEngineConnected,
  onEngineLost,
  resetAllEngines,
  type EngineLoss,
} from './engineHost';

const invoke = vi.hoisted(() => vi.fn());
const platform = vi.hoisted(() => ({ desktop: false }));
const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('../platform/runtime', () => ({ isDesktopRuntime: () => platform.desktop }));
vi.mock('../monitoring', () => ({ reportError: monitoring.reportError }));

const uncoded = (message: string) => ({ code: 'oristudio_cp_wasm_error', message });

function madeUpKernel() {
  let locked = false;
  const change = () => {
    if (locked) throw uncoded('unreachable');
  };
  return {
    async executeCommand() {
      change();
      locked = true;
      throw uncoded('Maximum call stack size exceeded');
    },
    async freeDocument() {
      change();
      throw { code: 'invalid_handle', message: 'invalid handle' };
    },
    async exportCp() {
      change();
      throw uncoded('refused without a code');
    },
    async exportFold() {
      throw { code: 'worker_oristudio_cp', message: 'its kernel could not be fetched' };
    },
    async loadCp() {
      change();
      return 0;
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
const RESTARTED = { code: 'cp_engine_restarted' };
let losses: EngineLoss[] = [];
let stopListening = () => undefined as void;

beforeEach(() => {
  platform.desktop = false;
  MadeUpWorker.made = [];
  losses = [];
  vi.stubGlobal('Worker', MadeUpWorker);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  registerWorkerFailureSink(toast);
  stopListening = onEngineLost((loss) => losses.push(loss)) as () => void;
});
afterEach(() => {
  stopListening();
  resetAllEngines();
  registerWorkerFailureSink(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('a call that crashes the engine', () => {
  it('ends that engine, and the next call has a new one', async () => {
    const engine = await connectEngine('oristudio-cp');
    const other = engine.snapshot(0);
    const crashed = engine.executeCommand(0, 'ContinuousSymmetricDraw');
    await expect(crashed).rejects.toMatchObject(RESTARTED);
    // One it was still running can never answer, so it is told as well.
    await expect(other).rejects.toMatchObject(RESTARTED);
    await expect(engine.loadCp('')).rejects.toMatchObject(RESTARTED);

    expect(MadeUpWorker.made.map((worker) => worker.terminated)).toEqual([true]);
    expect(isEngineConnected('oristudio-cp')).toBe(false);
    const next = await connectEngine('oristudio-cp');
    expect(next).not.toBe(engine);
    await expect(next.loadCp('')).resolves.toBe(0);
  });

  it('is reported once, and told to the user by the call alone', async () => {
    const engine = await connectEngine('oristudio-cp');
    await Promise.allSettled([
      engine.executeCommand(0, 'ContinuousSymmetricDraw'),
      engine.executeCommand(0, 'ContinuousSymmetricDraw'),
    ]);
    expect(losses).toMatchObject([{ engine: 'oristudio-cp', failure: { kind: 'error' } }]);
    expect(monitoring.reportError).toHaveBeenCalledOnce();
    expect(monitoring.reportError.mock.calls[0]).toMatchObject([
      { name: 'CpEngineCrash', message: expect.stringContaining('call stack') },
      { surface: 'engine:oristudio-cp' },
    ]);
    expect(toast).not.toHaveBeenCalled();
  });

  it('is told from a call the engine refused', async () => {
    const engine = await connectEngine('oristudio-cp');
    await expect(engine.exportCp(0)).rejects.toMatchObject({ message: 'refused without a code' });
    await expect(engine.freeDocument(4)).rejects.toMatchObject({ code: 'invalid_handle' });
    await expect(engine.exportFold(0)).rejects.toMatchObject({ code: 'worker_oristudio_cp' });
    expect(losses).toEqual([]);
    expect(await connectEngine('oristudio-cp')).toBe(engine);
  });

  it('is known on the desktop by the code its bridge gives', async () => {
    platform.desktop = true;
    invoke.mockImplementation(async (command: string) => {
      if (command === 'cp_load_cp') throw { code: 'engine_task', message: 'did not complete' };
    });
    const engine = await connectEngine('oristudio-cp');
    await expect(engine.loadCp('')).rejects.toMatchObject(RESTARTED);
    expect(losses).toHaveLength(1);
    expect(await connectEngine('oristudio-cp')).not.toBe(engine);
  });
});

describe('a worker that dies', () => {
  it('settles the call it was running, which tells the user', async () => {
    const engine = await connectEngine('oristudio-cp');
    const running = engine.snapshot(0);
    MadeUpWorker.made[0].dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }));
    await expect(running).rejects.toMatchObject(RESTARTED);
    expect(losses).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it('leaves the telling to the page when nothing was running', async () => {
    await connectEngine('oristudio-cp');
    MadeUpWorker.made[0].dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }));
    expect(toast).toHaveBeenCalledOnce();
  });

  it('has not restarted when the browser could not load it', async () => {
    const engine = await connectEngine('oristudio-cp');
    const running = engine.loadCp('');
    MadeUpWorker.made[0].dispatchEvent(new Event('error'));
    await expect(running).rejects.toMatchObject({ code: 'worker_oristudio_cp' });
    expect(losses).toMatchObject([{ failure: { loadFailed: true } }]);
    expect(toast).toHaveBeenCalledOnce();
  });
});
