/**
 * Insert's refold beside the engine (`foldRebaseCalls.ts`), over stubs of
 * what it composes: each call takes the engine it is given and its input as
 * is; a Repeat recorded again re-seats each entry with that same engine; one
 * built again compares a candidate as the walk compares a step, reading the
 * mirrors once and only once a comparison is asked; and the walk reads each
 * Repeat's answer as `ok` or `refused`. The real compositions run end to end
 * in `foldRebase.wasm.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldChoices, FoldOp, FoldRepeatOp } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldRigidMotion } from '../engine/foldEngineSpatialWire';
import { runFoldSearch, type FoldSearch } from '../engine/foldSearch';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import type {
  RepeatCandidateCompare,
  RepeatRebuildInput,
  RepeatRebuilt,
} from '../repeat/repeatRebuild';
import type { RepeatRecordInput, RepeatReseat } from '../repeat/repeatRecord';
import {
  candidateCompare,
  foldRebuiltRepeat,
  foldRecordedRepeat,
  rebaseCompareIn,
  rebaseInsertedIn,
  rebaseRebuildRepeatSearch,
  rebaseRecordRepeatIn,
  rebaseRepeatRequest,
  rebaseReseatIn,
} from './foldRebaseCalls';

const stubs = vi.hoisted(() => ({
  insertedOf: vi.fn(),
  reseatFoldStep: vi.fn(),
  compareFoldSteps: vi.fn(),
  samePlacement: vi.fn(),
  recordRepeat: vi.fn(),
  rebuildSavedRepeatSearch: vi.fn(),
  repeatCarried: vi.fn(),
  posesRepeatState: vi.fn(),
}));

vi.mock('./foldReseat', () => ({
  insertedOf: stubs.insertedOf,
  reseatFoldStep: stubs.reseatFoldStep,
}));
vi.mock('./foldSameStep', () => ({
  compareFoldSteps: stubs.compareFoldSteps,
  samePlacement: stubs.samePlacement,
}));
vi.mock('../repeat/repeatRecord', () => ({ recordRepeat: stubs.recordRepeat }));
vi.mock('../repeat/repeatRebuild', () => ({
  rebuildSavedRepeatSearch: stubs.rebuildSavedRepeatSearch,
  repeatCarried: stubs.repeatCarried,
}));
vi.mock('../repeat/repeatState', () => ({ posesRepeatState: stubs.posesRepeatState }));

/** An engine whose poses name their state, and whose fingerprints are the state's number. */
function stubEngine(): FoldEngineCalls & FoldEngineCompoundCalls {
  return {
    poses: (state: number) => ({ of: state }),
    fingerprint: (state: number) => `fs1:${state}`,
  } as unknown as FoldEngineCalls & FoldEngineCompoundCalls;
}

const PRECREASE: FoldOp = {
  kind: 'precrease',
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  direction: 'valley',
  seed: { scope: 'all' },
};
const MOVED: FoldOp = { ...PRECREASE, direction: 'mountain' };
const SEGMENT: RepeatSegment = { a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } };
const MIRROR: RepeatSegment = { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 1 } };
const REPEAT: FoldRepeatOp = {
  kind: 'repeat',
  source: { first: 'fstep-a', last: 'fstep-b', revision: 'fh1:0000000000000001' },
  parentState: 'fs1:0000000000000002',
  axis: { n: [0.7071067811865476, -0.7071067811865476], d: 0 },
  steps: [{ op: PRECREASE, expect: 'fs1:0000000000000003', sourceStep: 'fstep-a' }],
};

beforeEach(() => {
  vi.resetAllMocks();
  stubs.posesRepeatState.mockImplementation((poses: { of: number }) => ({ read: poses.of }));
});

describe('the refold’s calls', () => {
  it('reads the creases, re-seats and compares through the engine it is given, with the input as is', () => {
    const engine = stubEngine();
    stubs.insertedOf.mockReturnValue([SEGMENT]);
    expect(rebaseInsertedIn(engine, 7, PRECREASE)).toEqual([SEGMENT]);
    expect(stubs.insertedOf).toHaveBeenCalledWith(engine, 7, PRECREASE);

    const reseat = { op: PRECREASE, inserted: [SEGMENT], oldParent: 1, oldResult: 2, newParent: 3 };
    const reseated = { op: MOVED, moved: 1, cut: 0, refined: 0, left: 0, reopened: 0 };
    stubs.reseatFoldStep.mockReturnValue(reseated);
    expect(rebaseReseatIn(engine, reseat)).toBe(reseated);
    expect(stubs.reseatFoldStep).toHaveBeenCalledWith(engine, reseat);

    const compare = {
      oldParent: 1,
      old: 2,
      oldFingerprint: 'fs1:2' as const,
      newParent: 3,
      now: 4,
      nowFingerprint: 'fs1:4' as const,
      inserted: [SEGMENT],
      parentPlaced: true,
    };
    const compared = { outcome: 'differs', placed: false, code: 'faces' };
    stubs.compareFoldSteps.mockReturnValue(compared);
    expect(rebaseCompareIn(engine, compare)).toBe(compared);
    expect(stubs.compareFoldSteps).toHaveBeenCalledWith(engine, compare);
  });

  it('records a Repeat again, each entry re-seated through the same engine', () => {
    const engine = stubEngine();
    const input: RepeatRecordInput = {
      parent: 5,
      oldParent: 2,
      op: REPEAT,
      revision: 'fh1:0000000000000009',
      inserted: [SEGMENT],
    };
    const entry = { op: PRECREASE, inserted: [SEGMENT], oldParent: 2, oldResult: 3, newParent: 5 };
    stubs.reseatFoldStep.mockReturnValue({
      op: MOVED,
      moved: 1,
      cut: 0,
      refined: 0,
      left: 0,
      reopened: 0,
    });
    let reseatedEntry: ReturnType<RepeatReseat> | null = null;
    stubs.recordRepeat.mockImplementation(
      (_engine: unknown, _input: unknown, reseat: RepeatReseat) => {
        reseatedEntry = reseat(entry);
        return { status: 'recorded', op: REPEAT };
      }
    );

    expect(rebaseRecordRepeatIn(engine, input)).toEqual({ status: 'recorded', op: REPEAT });
    expect(stubs.recordRepeat).toHaveBeenCalledWith(engine, input, expect.any(Function));
    expect(stubs.reseatFoldStep).toHaveBeenCalledWith(engine, entry);
    expect(reseatedEntry).toMatchObject({ op: MOVED });
  });

  it('rebuilds a Repeat as a search that compares each candidate as the walk does, its mirrors read once, when first asked', () => {
    const engine = stubEngine();
    const rebuilt: RepeatRebuilt = { status: 'rebuilt', op: REPEAT, carried: [SEGMENT, MIRROR] };
    // A search that stops once before answering, as the real one yields between engine calls.
    stubs.rebuildSavedRepeatSearch.mockImplementation(function* (): FoldSearch<RepeatRebuilt> {
      yield;
      return rebuilt;
    });
    stubs.repeatCarried.mockReturnValue([SEGMENT, MIRROR]);
    stubs.samePlacement.mockReturnValue({ same: true });
    stubs.compareFoldSteps.mockReturnValue({ outcome: 'same', placed: true, by: 'placement' });
    const input = {
      request: { parent: 9, source: REPEAT.source, steps: [], axis: REPEAT.axis },
      saved: REPEAT,
      oldParent: 2,
      inserted: [SEGMENT],
    } satisfies RepeatRebuildInput;

    const search = rebaseRebuildRepeatSearch(engine, input);
    expect(runFoldSearch(search, 1_000)).toBe(rebuilt);
    expect(stubs.rebuildSavedRepeatSearch).toHaveBeenCalledWith(
      engine,
      input,
      expect.any(Function)
    );
    // Nothing compared, nothing mirrored: a rebuild that asks no choice reads no mirrors.
    expect(stubs.repeatCarried).not.toHaveBeenCalled();

    const compare = stubs.rebuildSavedRepeatSearch.mock.calls[0]![2] as RepeatCandidateCompare;
    expect(compare({ parent: 2, result: 3 }, { parent: 9, result: 10 })).toBe(true);
    expect(compare({ parent: 2, result: 3 }, { parent: 9, result: 11 })).toBe(true);
    expect(stubs.repeatCarried).toHaveBeenCalledTimes(1);
    expect(stubs.repeatCarried).toHaveBeenCalledWith(REPEAT.axis, [SEGMENT]);
    // Told of the inserted creases and their mirrors, which the candidate's parent carries.
    expect(stubs.compareFoldSteps).toHaveBeenLastCalledWith(
      engine,
      expect.objectContaining({ inserted: [SEGMENT, MIRROR] })
    );
  });

  it('compares a candidate as the walk compares a step: its parent placed when the two parents are', () => {
    const engine = stubEngine();
    const carried = [SEGMENT, MIRROR];
    stubs.samePlacement.mockReturnValue({ same: false, aspect: 'faces' });
    stubs.compareFoldSteps.mockReturnValue({ outcome: 'same', placed: false, by: 'relative' });
    const compare = candidateCompare(engine, carried);

    expect(compare({ parent: 1, result: 2 }, { parent: 3, result: 4 })).toBe(true);
    expect(stubs.samePlacement).toHaveBeenCalledWith({ read: 1 }, { read: 3 }, carried);
    expect(stubs.compareFoldSteps).toHaveBeenCalledWith(engine, {
      oldParent: 1,
      old: 2,
      oldFingerprint: 'fs1:2',
      newParent: 3,
      now: 4,
      nowFingerprint: 'fs1:4',
      inserted: carried,
      parentPlaced: false,
    });

    stubs.samePlacement.mockReturnValue({ same: true });
    compare({ parent: 1, result: 2 }, { parent: 3, result: 4 });
    expect(stubs.compareFoldSteps).toHaveBeenLastCalledWith(
      engine,
      expect.objectContaining({ parentPlaced: true })
    );

    // Only a candidate that folds as the saved entry did counts.
    stubs.compareFoldSteps.mockReturnValue({ outcome: 'differs', placed: false, code: 'faces' });
    expect(compare({ parent: 1, result: 2 }, { parent: 3, result: 4 })).toBe(false);
    stubs.compareFoldSteps.mockReturnValue({
      outcome: 'unchecked',
      placed: false,
      code: 'no_parent',
    });
    expect(compare({ parent: 1, result: 2 }, { parent: 3, result: 4 })).toBe(false);
  });

  it('builds a rebuilt Repeat’s request from the walk’s input, as both ports send it', () => {
    const handle = (id: number) => ({ generation: 3, id });
    const turned: FoldRigidMotion = {
      r: [
        [0, 1, 0],
        [-1, 0, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
    };
    const choices: FoldChoices = { root: { n: [1, 0], d: 0.5 } };
    const input = {
      parent: handle(9),
      source: { first: 'fstep-a', last: 'fstep-b', revision: 'fh1:0000000000000004' as const },
      steps: [
        { id: 'fstep-a', before: handle(1), after: handle(2), op: PRECREASE, choices: undefined },
        { id: 'fstep-b', before: handle(2), after: handle(3), op: MOVED, choices },
      ],
      saved: REPEAT,
      baseline: 'fstep-0',
    };
    const numberOf = (state: { id: number }) => state.id;
    const rebaseOf = (state: { id: number }) => (state.id === 3 ? turned : undefined);

    // Each step's frame move and choices only where it has them, and no eye for a flat parent.
    expect(rebaseRepeatRequest(input, numberOf, rebaseOf, undefined)).toStrictEqual({
      parent: 9,
      source: input.source,
      steps: [
        { id: 'fstep-a', before: 1, after: 2, op: PRECREASE },
        { id: 'fstep-b', before: 2, after: 3, op: MOVED, choices, rebase: turned },
      ],
      axis: REPEAT.axis,
      baseline: 'fstep-0',
    });
    expect(rebaseRepeatRequest(input, numberOf, rebaseOf, [0, 0, 1])).toMatchObject({
      eye: [0, 0, 1],
    });
  });

  it('reads a Repeat recorded or built again as the walk does', () => {
    expect(foldRecordedRepeat({ status: 'recorded', op: REPEAT })).toEqual({
      status: 'ok',
      op: REPEAT,
    });
    expect(foldRecordedRepeat({ status: 'refused', code: 'repeat_step_changed', at: 0 })).toEqual({
      status: 'refused',
      code: 'repeat_step_changed',
    });
    expect(
      foldRebuiltRepeat({ status: 'rebuilt', op: REPEAT, carried: [SEGMENT, MIRROR] })
    ).toEqual({ status: 'ok', op: REPEAT, carried: [SEGMENT, MIRROR] });
    expect(foldRebuiltRepeat({ status: 'refused', code: 'repeat_choice', step: 2 })).toEqual({
      status: 'refused',
      code: 'repeat_choice',
    });
  });
});
