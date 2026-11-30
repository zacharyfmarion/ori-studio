import { describe, expect, it } from 'vitest';
import type { FoldPlainOp, FoldStepNode } from '../../document/foldSequenceDocument';
import {
  FOLD_PLACED_UNLATCHED,
  foldPathHoldsAngle,
  foldPlacedLatch,
  foldShowsPlaced,
  isAngledFoldOp,
} from './foldShownPlaced';

const book: FoldPlainOp = {
  kind: 'valley',
  line: { via: 'free', through: [[0.5, 0], [0.5, 1]] },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
const step = (id: string, op: FoldStepNode['op']): FoldStepNode => ({ id, parent: null, op: op! });
const locked: FoldStepNode = { id: 'locked', parent: null, unknown: { op: { kind: 'valley', angle: 90 } } };

const landing = (holdsAngle: boolean) => ({ holdsAngle, landing: true });

describe('the one predicate: is the folded pane 3D?', () => {
  it('asks the state’s summary once it has one: a 3D state says so, a flat one does not', () => {
    expect(foldShowsPlaced({ spatial: true }, landing(false))).toBe(true);
    expect(foldShowsPlaced({}, landing(true))).toBe(false);
  });

  it('asks the step’s path while the state loads, so a file never flashes flat as it replays', () => {
    expect(foldShowsPlaced(null, landing(true))).toBe(true);
    expect(foldShowsPlaced(null, landing(false))).toBe(false);
  });

  it('is not 3D for a step that can have no state (broken, locked), whatever its path holds', () => {
    expect(foldShowsPlaced(null, { holdsAngle: true, landing: false })).toBe(false);
  });

  it('counts an angled valley or mountain on the path, never a flat one, a precrease or a locked step', () => {
    expect(isAngledFoldOp({ ...book, angle: 90, on: [0.75, 0.5] })).toBe(true);
    expect(isAngledFoldOp({ ...book, kind: 'mountain', angle: 1, on: [0.75, 0.5] })).toBe(true);
    // 0 turns nothing, or opens a crease flat: no paper stands.
    expect(isAngledFoldOp({ ...book, kind: 'mountain', angle: 0, on: [0.75, 0.5] })).toBe(false);
    expect(isAngledFoldOp({ ...book, angle: 180, on: [0.75, 0.5] })).toBe(false);
    expect(isAngledFoldOp(book)).toBe(false);
    expect(isAngledFoldOp({ kind: 'turn', axis: 'vertical' })).toBe(false);
    expect(foldPathHoldsAngle([step('a', book), step('b', { ...book, angle: 45, on: [0.75, 0.5] })])).toBe(true);
    expect(foldPathHoldsAngle([step('a', book), locked])).toBe(false);
    expect(foldPathHoldsAngle(null)).toBe(false);
  });
});

describe('the latch: a preview that went 3D stays 3D until the tool commits or cancels', () => {
  it('holds 3D while the same preview is in flight, past a flat answer', () => {
    let latch = FOLD_PLACED_UNLATCHED;
    const run = (previewPlaced: boolean, previewing: string | null) => {
      const answer = foldPlacedLatch(latch, previewPlaced, previewing);
      latch = answer.latch;
      return answer.held;
    };
    expect(run(false, 's1|valley')).toBe(false);
    expect(run(true, 's1|valley')).toBe(true);
    // The slider back past 180°: the preview lands flat, the pane stays 3D.
    expect(run(false, 's1|valley')).toBe(true);
    expect(run(true, 's1|valley')).toBe(true);
    // Committed or cancelled: nothing in flight, and the state shown decides again.
    expect(run(false, null)).toBe(false);
    expect(run(false, 's2|valley')).toBe(false);
  });

  it('is set only by a preview landing 3D: a flat preview from a 3D step never holds the pane', () => {
    // Unfold to step from a 3D step to the flat sheet: the step on screen is 3D while the
    // preview is on its way (`previewPlaced` false: nothing has landed), then it lands flat.
    let latch = FOLD_PLACED_UNLATCHED;
    for (const previewPlaced of [false, false]) {
      const answer = foldPlacedLatch(latch, previewPlaced, 's2|unfold-to');
      latch = answer.latch;
      expect(answer.held).toBe(false);
    }
    expect(latch).toEqual(FOLD_PLACED_UNLATCHED);
  });

  it('lets go when another tool session takes over, and never latches without a preview', () => {
    const latched = foldPlacedLatch(FOLD_PLACED_UNLATCHED, true, 's1|valley').latch;
    expect(foldPlacedLatch(latched, false, 's1|mountain').held).toBe(false);
    expect(foldPlacedLatch(FOLD_PLACED_UNLATCHED, true, null)).toEqual({ latch: FOLD_PLACED_UNLATCHED, held: false });
  });
});
