import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { FoldRebaseRebuildRepeatInput } from '../document/foldRebase';
import { precreaseAt, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldRepeatOp } from '../document/foldSequenceDocument';
import { foldStateLostError, type FoldEngineStateHandle } from '../engine/foldEnginePort';
import { FOLD_SEARCH_CANCELLED } from '../engine/foldSearch';
import type { FoldRigidMotion } from '../engine/foldEngineSpatialWire';
import type { FoldStateSummary } from '../engine/foldEngineWire';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import { foldDefaultEye } from '../sequence/foldSeenSides';
import type { FoldSessionRuntime, FoldSessionWorker } from './foldSession';
import type { FoldSessionEngine } from './foldSessionEngine';
import { foldRebasePort } from './foldRebasePort';
import type { FoldStateDetails } from './foldSessionState';

// The eye is the simulator's camera worked out from a scene: what is tested
// here is only that a placed parent asks for it, and a flat one does not.
vi.mock('../sequence/foldSeenSides', () => ({ foldDefaultEye: vi.fn(() => [0, 0, 1]) }));

const SAVED: FoldRepeatOp = {
  kind: 'repeat',
  source: { first: 'a', last: 'b', revision: 'fh1:old' },
  parentState: 'fs1:parent',
  axis: { n: [1, 0], d: 0.5 },
  steps: [],
};

const summary = (spatial: boolean): FoldStateSummary => ({
  step: 2,
  faces: 2,
  pairs: 1,
  creases: { border: 4, mountain: 0, valley: 1, flat: 0 },
  view: { flipped: false, rotation: 0 },
  residual: 0,
  sheet: [],
  ...(spatial ? { spatial: true } : {}),
});

const handle = (id: number, generation = 1): FoldEngineStateHandle => ({ generation, id });

/** A session engine that knows the details it is told, and folds nothing. */
function engineKnowing(details: Map<number, FoldStateDetails>): FoldSessionEngine {
  return {
    port: {
      engineVersion: 1,
      sheet: () => Promise.reject(new Error('not folded here')),
      step: () => Promise.reject(new Error('not folded here')),
      release: () => undefined,
    },
    details: (state) => details.get(state.id),
    adopt: () => () => undefined,
    releaseUnadopted: () => undefined,
    release: () => undefined,
    clear: () => undefined,
  };
}

function workerStub() {
  return {
    summary: vi.fn(async () => summary(false)),
    scene: vi.fn(async () => ({ scene: 'of the parent' })),
    rebaseInserted: vi.fn(async (): Promise<RepeatSegment[]> => []),
    rebaseCompare: vi.fn(async () => ({
      outcome: 'same' as const,
      placed: true,
      by: 'fingerprint' as const,
    })),
    rebaseRebuildRepeat: vi.fn(async () => ({
      status: 'rebuilt' as const,
      op: SAVED,
      carried: [],
    })),
    cancelSearch: vi.fn(async () => undefined),
  };
}

function rebuildInput(
  overrides: Partial<FoldRebaseRebuildRepeatInput<FoldEngineStateHandle, RepeatSegment>> = {}
): FoldRebaseRebuildRepeatInput<FoldEngineStateHandle, RepeatSegment> {
  return {
    parent: handle(10),
    parentNode: step('p', null),
    saved: SAVED,
    source: { first: 'a', last: 'b', revision: 'fh1:new' },
    steps: [
      { id: 'a', before: handle(1), after: handle(2), op: valleyAt(0.25), choices: undefined },
      { id: 'b', before: handle(2), after: handle(3), op: valleyAt(0.75), choices: undefined },
    ],
    baseline: null,
    oldParent: handle(9),
    inserted: [],
    parentPlaced: true,
    ...overrides,
  };
}

describe('foldRebasePort', () => {
  let worker: ReturnType<typeof workerStub>;
  /** Each time the port asked the engine. */
  let asked: Mock<() => void>;
  let generation: number;
  const ask: FoldSessionRuntime['ask'] = (call) => {
    asked();
    return call(worker as unknown as FoldSessionWorker);
  };

  beforeEach(() => {
    vi.mocked(foldDefaultEye).mockClear();
    worker = workerStub();
    asked = vi.fn();
    generation = 1;
  });

  const portOver = (details = new Map<number, FoldStateDetails>()) =>
    foldRebasePort(engineKnowing(details), ask, () => generation);

  it('asks the worker with the states’ numbers', async () => {
    const port = portOver();
    await port.inserted(handle(4), valleyAt(0.5));
    expect(worker.rebaseInserted).toHaveBeenCalledWith(4, valleyAt(0.5));
  });

  it('sends an inserted Repeat whole, its entries with it, so the worker takes the creases of every one (D7)', async () => {
    const port = portOver();
    const x: FoldRepeatOp = {
      kind: 'repeat',
      source: { first: 'a', last: 'b', revision: 'fh1:r' },
      parentState: 'fs1:p',
      axis: { n: [1, 0], d: 0.5 },
      steps: [
        { op: precreaseAt(0.25), expect: 'fs1:1', sourceStep: 'a' },
        { op: precreaseAt(0.75), expect: 'fs1:2', sourceStep: 'b' },
      ],
    };
    await port.inserted(handle(4), x);
    // Whole, the very op: its entries go with it, the creases of every one taken.
    expect(worker.rebaseInserted).toHaveBeenCalledExactlyOnceWith(4, x);
    expect(x.steps.map((entry) => entry.sourceStep)).toEqual(['a', 'b']);
  });

  it('rejects a call naming a state of an engine that has gone, without asking it', async () => {
    const port = portOver();
    generation = 2;
    await expect(port.inserted(handle(4), valleyAt(0.5))).rejects.toEqual(
      foldStateLostError(handle(4))
    );
    await expect(
      port.compare({
        oldParent: null,
        old: handle(5),
        oldFingerprint: 'fs1:a',
        newParent: null,
        now: handle(6, 2),
        nowFingerprint: 'fs1:b',
        inserted: [],
        parentPlaced: true,
      })
    ).rejects.toEqual(foldStateLostError(handle(5)));
    expect(asked).not.toHaveBeenCalled();
  });

  it('sends a flat parent’s rebuild no eye, and each source step’s frame move', async () => {
    const rebase: FoldRigidMotion = {
      r: [
        [0, 1, 0],
        [-1, 0, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
    };
    const details = new Map<number, FoldStateDetails>([
      [10, { summary: summary(false), report: null }],
      [3, { summary: summary(false), report: null, rebase }],
    ]);
    const result = await portOver(details).rebuildRepeat(rebuildInput());

    expect(result).toEqual({ status: 'ok', op: SAVED, carried: [] });
    expect(worker.scene).not.toHaveBeenCalled();
    expect(foldDefaultEye).not.toHaveBeenCalled();
    const [{ request, oldParent }] = worker.rebaseRebuildRepeat.mock.calls[0] as unknown as [
      {
        request: { eye?: unknown; parent: number; steps: { after: number; rebase?: unknown }[] };
        oldParent: number;
      },
    ];
    expect(request.eye).toBeUndefined();
    expect(request.parent).toBe(10);
    expect(oldParent).toBe(9);
    expect(request.steps.map((entry) => [entry.after, entry.rebase])).toEqual([
      [2, undefined],
      [3, rebase],
    ]);
  });

  it('works out a placed parent’s eye from its scene, at the turn view when a 3D turn landed it', async () => {
    const details = new Map<number, FoldStateDetails>([
      [10, { summary: summary(true), report: null }],
    ]);
    const turned = step('p', null, {
      kind: 'rotate-3d',
      turn: { frontBack: 0, leftRight: 0, spin: 90 },
    });
    await portOver(details).rebuildRepeat(rebuildInput({ parentNode: turned }));

    expect(worker.scene).toHaveBeenCalledWith(10);
    expect(foldDefaultEye).toHaveBeenCalledWith({ scene: 'of the parent' }, true);
    const [{ request }] = worker.rebaseRebuildRepeat.mock.calls[0] as unknown as [
      { request: { eye?: unknown } },
    ];
    expect(request.eye).toEqual([0, 0, 1]);
  });

  it('asks the summary of a parent whose details it does not hold — X’s own state', async () => {
    await portOver().rebuildRepeat(rebuildInput());
    expect(worker.summary).toHaveBeenCalledWith(10);
    expect(worker.scene).not.toHaveBeenCalled();
  });

  it('sends no rebuild once its searches are cancelled, though the cancel came while it asked for the eye', async () => {
    let answer: (scene: { scene: string }) => void = () => undefined;
    worker.scene.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    const port = portOver(new Map([[10, { summary: summary(true), report: null }]]));
    const rebuilding = port.rebuildRepeat(rebuildInput());
    await vi.waitFor(() => expect(worker.scene).toHaveBeenCalledWith(10));

    port.cancelSearches();
    answer({ scene: 'of the parent' });
    await expect(rebuilding).rejects.toMatchObject({ code: FOLD_SEARCH_CANCELLED });
    expect(worker.rebaseRebuildRepeat).not.toHaveBeenCalled();
  });

  it('cancels the rebuilds still searching', async () => {
    let finish: () => void = () => undefined;
    worker.rebaseRebuildRepeat.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ status: 'rebuilt', op: SAVED, carried: [] });
        })
    );
    const port = portOver(new Map([[10, { summary: summary(false), report: null }]]));
    const rebuilding = port.rebuildRepeat(rebuildInput());
    await Promise.resolve();
    await Promise.resolve();
    port.cancelSearches();
    expect(worker.cancelSearch).toHaveBeenCalledTimes(1);
    finish();
    await rebuilding;
    worker.cancelSearch.mockClear();
    port.cancelSearches();
    expect(worker.cancelSearch).not.toHaveBeenCalled();
  });
});
