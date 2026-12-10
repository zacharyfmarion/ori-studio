import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FoldStateFingerprint } from '../document/foldDigest';
import {
  SQUARE_PAPER,
  type FoldLineInput,
  type FoldOp,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { withFlatScenes } from '../engine/foldFlatScenes.fixtures';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import { posesRepeatState } from '../repeat/repeatState';
import { insertedOf } from './foldReseat';
import { compareFoldSteps, samePlacement, type FoldStepComparison } from './foldSameStep';

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  return withFlatScenes({ ...createFoldEngineCalls(raw), ...createFoldEngineCompoundCalls(raw) });
}
type Engine = Awaited<ReturnType<typeof engine>>;

/** A landed state: its handle and its fingerprint. */
interface Landed {
  state: number;
  fingerprint: FoldStateFingerprint;
}

function sheet(e: Engine): Landed {
  const landed = e.sheet(SQUARE_PAPER);
  if (landed.status !== 'ok') throw new Error(JSON.stringify(landed));
  return landed;
}
function step(e: Engine, parent: Landed, op: FoldOp): Landed {
  const landed = e.step(parent.state, op);
  if (landed.status !== 'ok') throw new Error(`${op.kind}: ${JSON.stringify(landed.refusal)}`);
  return landed;
}

const free = (a: SheetPoint, b: SheetPoint): FoldLineInput => ({ via: 'free', through: [a, b] });
const fold = (kind: 'valley' | 'mountain', line: FoldLineInput, moving: SheetPoint): FoldOp => ({
  kind,
  line,
  moving,
  seed: { scope: 'all' },
});
/** The inserted precrease: x = ½, across the sheet. */
const X: FoldOp = {
  kind: 'precrease',
  direction: 'valley',
  line: free([0.5, 0], [0.5, 1]),
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
};
/** A fold along the precrease, its right half moving. */
const along = (kind: 'valley' | 'mountain') => fold(kind, free([0.5, 0], [0.5, 1]), [0.9, 0.5]);
/** A fold across it, along y = ½, its top half moving. */
const across = (kind: 'valley' | 'mountain') => fold(kind, free([0, 0.5], [1, 0.5]), [0.5, 0.9]);

describe.skipIf(!existsSync(WASM))('compareFoldSteps on folded states', () => {
  let e: Engine;
  let start: Landed;
  beforeAll(async () => {
    e = await engine();
    start = sheet(e);
  });

  /**
   * The sequence a step folds in now: on the sheet with the precrease
   * inserted after it, or on the sheet as before. Its parent, the creases the
   * insert made, and whether that parent lies as the sheet did.
   */
  function parentNow(inserted: boolean): {
    parent: Landed;
    creases: RepeatSegment[];
    placed: boolean;
  } {
    if (!inserted) return { parent: start, creases: [], placed: true };
    const x = step(e, start, X);
    const creases = insertedOf(e, x.state, X);
    const placed = compareFoldSteps(e, {
      oldParent: null,
      old: start.state,
      oldFingerprint: start.fingerprint,
      newParent: null,
      now: x.state,
      nowFingerprint: x.fingerprint,
      inserted: creases,
      parentPlaced: true,
    }).placed;
    return { parent: x, creases, placed };
  }

  function compared(
    oldParent: Landed,
    old: Landed,
    newParent: Landed,
    now: Landed,
    inserted: readonly RepeatSegment[],
    parentPlaced: boolean
  ): FoldStepComparison {
    return compareFoldSteps(e, {
      oldParent: oldParent.state,
      old: old.state,
      oldFingerprint: old.fingerprint,
      newParent: newParent.state,
      now: now.state,
      nowFingerprint: now.fingerprint,
      inserted,
      parentPlaced,
    });
  }

  it('reads the precrease itself as its parent with its creases added: placed', () => {
    const x = step(e, start, X);
    const creases = insertedOf(e, x.state, X);
    expect(
      samePlacement(
        posesRepeatState(e.poses(start.state)),
        posesRepeatState(e.poses(x.state)),
        creases
      )
    ).toEqual({ same: true });
    // Without its creases left out, it is the sheet with a crease more.
    expect(
      samePlacement(posesRepeatState(e.poses(start.state)), posesRepeatState(e.poses(x.state)), [])
    ).toEqual({ same: false, aspect: 'creases' });
  });

  describe.each([
    ['with', true],
    ['without', false],
  ])('%s a precrease after the sheet', (_, inserted) => {
    it('reads a later valley along the precrease as the same', () => {
      const old = step(e, start, along('valley'));
      const { parent, creases, placed } = parentNow(inserted);
      expect(placed).toBe(true);
      const now = step(e, parent, along('valley'));
      // Folded along, the precrease leaves nothing of its own: the state is
      // the one the valley landed before, to its fingerprint.
      expect(now.fingerprint).toBe(old.fingerprint);
      expect(compared(start, old, parent, now, creases, placed)).toEqual({
        outcome: 'same',
        placed: true,
        by: 'fingerprint',
      });
      expect(
        samePlacement(
          posesRepeatState(e.poses(old.state)),
          posesRepeatState(e.poses(now.state)),
          creases
        )
      ).toEqual({ same: true });
    });

    it('reads a later valley across it as the same', () => {
      const old = step(e, start, across('valley'));
      const { parent, creases, placed } = parentNow(inserted);
      const now = step(e, parent, across('valley'));
      expect(compared(start, old, parent, now, creases, placed)).toEqual({
        outcome: 'same',
        placed: true,
        by: inserted ? 'placement' : 'fingerprint',
      });
    });

    it.each([
      ['along', along],
      ['across', across],
    ])('reads the same step %s it made a mountain as different, by its order', (_, made) => {
      const old = step(e, start, made('valley'));
      const { parent, creases, placed } = parentNow(inserted);
      const now = step(e, parent, made('mountain'));
      expect(compared(start, old, parent, now, creases, placed)).toEqual({
        outcome: 'differs',
        placed: false,
        code: 'order',
      });
    });

    describe('after a first step that moves the model', () => {
      // The first step folds along y = ½ as before, but its bottom half moves
      // where its top half did: the model lands turned over about y = ½.
      // The second folds the left quarter over, along x = ¼ through two
      // points of the top half.
      const first = (moving: SheetPoint) => fold('valley', free([0, 0.5], [1, 0.5]), moving);
      const second = (kind: 'valley' | 'mountain') =>
        fold(kind, free([0.25, 0.6], [0.25, 0.9]), [0.1, 0.75]);

      function folded(kind: 'valley' | 'mountain') {
        const a = step(e, start, first([0.5, 0.75]));
        const b = step(e, a, second('valley'));
        const { parent, creases, placed } = parentNow(inserted);
        const aNow = step(e, parent, first([0.5, 0.25]));
        const bNow = step(e, aNow, second(kind));
        return { a, b, parent, creases, placed, aNow, bNow };
      }

      it('reads the first as different, moved whole', () => {
        const { a, parent, creases, placed, aNow } = folded('valley');
        expect(compared(start, a, parent, aNow, creases, placed)).toEqual({
          outcome: 'differs',
          placed: false,
          code: 'moved_whole',
        });
      });

      it('measures the next from its parent: the same fold there, not placed', () => {
        // Turned over, the left quarter folds to the side its valley did
        // before as a mountain.
        const { a, b, creases, aNow, bNow } = folded('mountain');
        expect(compared(a, b, aNow, bNow, creases, false)).toEqual({
          outcome: 'same',
          placed: false,
          by: 'relative',
        });
      });

      it('measures the next from its parent: the valley, folded to the other side there, differs', () => {
        const { a, b, creases, aNow, bNow } = folded('valley');
        // It lands its quarter on the other face of the stack.
        expect(compared(a, b, aNow, bNow, creases, false)).toEqual({
          outcome: 'differs',
          placed: false,
          code: 'repeat_order',
        });
      });

      it('says so where the parent was placed: the absolute answer stands', () => {
        const { a, b, creases, aNow, bNow } = folded('mountain');
        expect(compared(a, b, aNow, bNow, creases, true)).toEqual({
          outcome: 'differs',
          placed: false,
          code: 'moved_whole',
        });
      });
    });
  });

  describe('with a precrease after a first fold, its creases on two lines of the sheet', () => {
    // The sheet folded along its diagonal, its lower right half over; then
    // the precrease along x = ½ through both layers, by two points of the
    // upper one: (½, ½)–(½, 1) on that layer, (½, ½)–(1, ½) on the other.
    const diagonal = fold('valley', free([0, 0], [1, 1]), [0.9, 0.1]);
    const onFolded: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: free([0.5, 0.6], [0.5, 0.9]),
      moving: [0.2, 0.7],
      seed: { scope: 'all' },
    };
    /** A fold along the precrease, its left part moving. */
    const alongFolded = (kind: 'valley' | 'mountain') =>
      fold(kind, free([0.5, 0.6], [0.5, 0.9]), [0.2, 0.7]);
    /** A fold across it, along y = ¾, its top moving. */
    const acrossFolded = (kind: 'valley' | 'mountain') =>
      fold(kind, free([0.1, 0.75], [0.4, 0.75]), [0.3, 0.9]);

    /** The first fold; the precrease after it, with its creases and whether it lies as that fold did. */
    function insertedAfterFold() {
      const first = step(e, start, diagonal);
      const x = step(e, first, onFolded);
      const creases = insertedOf(e, x.state, onFolded);
      const { placed } = compareFoldSteps(e, {
        oldParent: null,
        old: first.state,
        oldFingerprint: first.fingerprint,
        newParent: null,
        now: x.state,
        nowFingerprint: x.fingerprint,
        inserted: creases,
        parentPlaced: true,
      });
      return { first, x, creases, placed };
    }

    it('reads the precrease as the fold with both its segments added: placed', () => {
      const { creases, placed } = insertedAfterFold();
      expect(creases).toHaveLength(2);
      expect(placed).toBe(true);
    });

    it('reads a later valley along the precrease as the same', () => {
      const { first, x, creases, placed } = insertedAfterFold();
      const old = step(e, first, alongFolded('valley'));
      const now = step(e, x, alongFolded('valley'));
      // Folded along, the precrease leaves nothing of its own here either.
      expect(now.fingerprint).toBe(old.fingerprint);
      expect(compared(first, old, x, now, creases, placed)).toEqual({
        outcome: 'same',
        placed: true,
        by: 'fingerprint',
      });
      expect(
        samePlacement(
          posesRepeatState(e.poses(old.state)),
          posesRepeatState(e.poses(now.state)),
          creases
        )
      ).toEqual({ same: true });
    });

    it('reads a later valley across it, through both its segments, as the same by placement', () => {
      const { first, x, creases, placed } = insertedAfterFold();
      const old = step(e, first, acrossFolded('valley'));
      const now = step(e, x, acrossFolded('valley'));
      expect(compared(first, old, x, now, creases, placed)).toEqual({
        outcome: 'same',
        placed: true,
        by: 'placement',
      });
    });

    it.each([
      ['along', alongFolded],
      ['across', acrossFolded],
    ])('reads the same step %s it made a mountain as different, by its order', (_, made) => {
      const { first, x, creases, placed } = insertedAfterFold();
      const old = step(e, first, made('valley'));
      const now = step(e, x, made('mountain'));
      expect(compared(first, old, x, now, creases, placed)).toEqual({
        outcome: 'differs',
        placed: false,
        code: 'order',
      });
    });
  });
});
