import { describe, expect, it } from 'vitest';
import type {
  FoldCollapseOp,
  FoldPlainOp,
  FoldStepNode,
} from '../../document/foldSequenceDocument';
import {
  foldPathHoldsAngle,
  foldShowsPlaced,
  isAngledCollapseOp,
  isAngledFoldOp,
  isAngleShortOfFlat,
} from './foldShownPlaced';

const book: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
const step = (id: string, op: FoldStepNode['op']): FoldStepNode => ({ id, parent: null, op: op! });
const locked: FoldStepNode = {
  id: 'locked',
  parent: null,
  unknown: { op: { kind: 'valley', angle: 90 } },
};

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
    expect(
      foldPathHoldsAngle([step('a', book), step('b', { ...book, angle: 45, on: [0.75, 0.5] })])
    ).toBe(true);
    expect(foldPathHoldsAngle([step('a', book), locked])).toBe(false);
    expect(foldPathHoldsAngle(null)).toBe(false);
  });

  it('counts a Collapse that folds a crease short of flat, so its step is 3D while it lands', () => {
    const flat: FoldCollapseOp = {
      kind: 'collapse',
      creases: [{ a: [0.5, 0], b: [0.5, 1], to: 'valley' }],
      orderJson: '[]',
    };
    expect(isAngledCollapseOp(flat)).toBe(false);
    // An angle on a crease of the step on screen, or on a new one.
    const opened = { ...flat, creases: [{ ...flat.creases[0]!, angle: 90 }] };
    expect(isAngledCollapseOp(opened)).toBe(true);
    const drawn: FoldCollapseOp = {
      ...flat,
      newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'mountain', angle: 45 }],
    };
    expect(isAngledCollapseOp(drawn)).toBe(true);
    // An open crease folds nothing: no paper stands.
    expect(
      isAngledCollapseOp({ ...flat, creases: [{ a: [0.5, 0], b: [0.5, 1], to: 'open' }] })
    ).toBe(false);
    // A fold's angle alone is a fold's: a Collapse asks its own entries.
    expect(isAngledFoldOp(opened)).toBe(false);
    expect(foldPathHoldsAngle([step('a', book), step('b', opened)])).toBe(true);
    expect(foldPathHoldsAngle([step('a', book), step('b', flat)])).toBe(false);
  });
});

describe('an angle that leaves paper standing', () => {
  it('is short of flat either way: 180° folds flat, 0° turns nothing or opens a bend flat', () => {
    for (const angle of [1e-7, 1, 84, 90, 179, 179.9999999])
      expect(isAngleShortOfFlat(angle)).toBe(true);
    for (const angle of [0, 180, -1, 181]) expect(isAngleShortOfFlat(angle)).toBe(false);
  });
});
