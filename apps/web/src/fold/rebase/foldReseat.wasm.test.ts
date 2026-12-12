import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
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
import { insertedOf, reseatFoldStep } from './foldReseat';
import { compareFoldSteps } from './foldSameStep';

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

interface Landed {
  state: number;
  fingerprint: FoldStateFingerprint;
}

const free = (a: SheetPoint, b: SheetPoint): FoldLineInput => ({ via: 'free', through: [a, b] });
/** The inserted precrease: x = ½, across the sheet. */
const X: FoldOp = {
  kind: 'precrease',
  direction: 'valley',
  line: free([0.5, 0], [0.5, 1]),
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
};
/** A valley along y = ½, its top half moving. */
const ACROSS: FoldOp = {
  kind: 'valley',
  line: free([0, 0.5], [1, 0.5]),
  moving: [0.25, 0.9],
  seed: { scope: 'all' },
};

/** Segments as sets of two points, rounded, in one order: what a test can compare. */
function segments(list: readonly RepeatSegment[]): string[] {
  const at = (p: Point) => `(${p.x.toFixed(9)}, ${p.y.toFixed(9)})`;
  return list.map(({ a, b }) => [at(a), at(b)].sort().join('–')).sort();
}
const segment = (a: SheetPoint, b: SheetPoint): RepeatSegment => ({
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
});

describe.skipIf(!existsSync(WASM))('insertedOf and reseatFoldStep on folded states', () => {
  let e: Engine;
  let start: Landed;
  beforeAll(async () => {
    e = await engine();
    const landed = e.sheet(SQUARE_PAPER);
    if (landed.status !== 'ok') throw new Error('sheet');
    start = landed;
  });
  function step(parent: Landed, op: FoldOp): Landed {
    const landed = e.step(parent.state, op);
    if (landed.status !== 'ok') throw new Error(`${op.kind}: ${JSON.stringify(landed.refusal)}`);
    return landed;
  }
  /** The engine's refusal code for `op` on `parent`, or null when it lands. */
  function refusedCode(parent: Landed, op: FoldOp): string | null {
    const landed = e.step(parent.state, op);
    return landed.status === 'ok' ? null : landed.refusal.code;
  }

  describe('insertedOf', () => {
    it('reads a precrease after the sheet as its one line', () => {
      const x = step(start, X);
      expect(segments(insertedOf(e, x.state, X))).toEqual(segments([segment([0.5, 0], [0.5, 1])]));
    });

    it('reads a precrease after a folded step as a segment on each layer it crossed', () => {
      // The sheet folded along its diagonal, its lower right half over; then
      // creased along x = ½ through both layers, by two points of the upper one.
      const diagonal: FoldOp = {
        kind: 'valley',
        line: free([0, 0], [1, 1]),
        moving: [0.9, 0.1],
        seed: { scope: 'all' },
      };
      const creased: FoldOp = {
        kind: 'precrease',
        direction: 'valley',
        line: free([0.5, 0.6], [0.5, 0.9]),
        moving: [0.2, 0.7],
        seed: { scope: 'all' },
      };
      const x = step(step(start, diagonal), creased);
      expect(segments(insertedOf(e, x.state, creased))).toEqual(
        segments([segment([0.5, 0.5], [0.5, 1]), segment([0.5, 0.5], [1, 0.5])])
      );
    });

    it('reads a part precrease by its mark: it cuts no face', () => {
      const part: FoldOp = {
        ...X,
        extent: {
          kind: 'segment',
          from: { kind: 'point', at: [0.5, 0.25] },
          to: { kind: 'point', at: [0.5, 0.75] },
        },
      };
      const x = step(start, part);
      expect(e.poses(x.state).creases.filter((c) => c.kind !== 'border')).toEqual([]);
      expect(segments(insertedOf(e, x.state, part))).toEqual(
        segments([segment([0.5, 0.25], [0.5, 0.75])])
      );
    });

    it('reads only the creases the last step made: those an earlier step made it cut are not', () => {
      const v = step(step(start, X), ACROSS);
      expect(segments(insertedOf(e, v.state, ACROSS))).toEqual(
        segments([segment([0, 0.5], [0.5, 0.5]), segment([0.5, 0.5], [1, 0.5])])
      );
    });
  });

  describe('reseatFoldStep', () => {
    it('moves a seed and a moving point off the precrease, and the step lands as it did', () => {
      const op: FoldOp = {
        kind: 'valley',
        line: free([0, 0.5], [1, 0.5]),
        moving: [0.5, 0.9],
        seed: { scope: 'depth', at: [0.5, 0.75], layers: 1 },
      };
      const old = step(start, op);
      const x = step(start, X);
      const inserted = insertedOf(e, x.state, X);
      // On the precrease, the stored points name no one face.
      expect(refusedCode(x, op)).not.toBeNull();

      const reseated = reseatFoldStep(e, {
        op,
        inserted,
        oldParent: start.state,
        oldResult: old.state,
        newParent: x.state,
      });
      expect(reseated).toMatchObject({ moved: 2, cut: 0, refined: 0, left: 0 });
      const now = step(x, reseated.op);
      expect(
        compareFoldSteps(e, {
          oldParent: start.state,
          old: old.state,
          oldFingerprint: old.fingerprint,
          newParent: x.state,
          now: now.state,
          nowFingerprint: now.fingerprint,
          inserted,
          parentPlaced: true,
        })
      ).toEqual({ outcome: 'same', placed: true, by: 'placement' });
    });

    it('moves a crease point where the precrease crosses its crease along that crease', () => {
      const unfold: FoldOp = {
        kind: 'unfold',
        crease: [0.5, 0.5],
        direction: 'valley',
        seed: { scope: 'depth', at: [0.25, 0.9], layers: 1 },
      };
      const oldParent = step(start, ACROSS);
      const old = step(oldParent, unfold);
      const x = step(start, X);
      const inserted = insertedOf(e, x.state, X);
      const newParent = step(x, ACROSS);
      // Where two creases cross, the point names neither.
      expect(refusedCode(newParent, unfold)).not.toBeNull();

      const reseated = reseatFoldStep(e, {
        op: unfold,
        inserted,
        oldParent: oldParent.state,
        oldResult: old.state,
        newParent: newParent.state,
      });
      expect(reseated).toMatchObject({ moved: 1, left: 0 });
      // The precrease cuts the crease at its middle: either half's middle,
      // as the crease runs.
      const crease = reseated.op.kind === 'unfold' ? reseated.op.crease : null;
      expect(crease?.[1]).toBe(0.5);
      expect(Math.abs((crease?.[0] ?? 0) - 0.5)).toBeCloseTo(0.25, 12);
      const now = step(newParent, reseated.op);
      expect(
        compareFoldSteps(e, {
          oldParent: oldParent.state,
          old: old.state,
          oldFingerprint: old.fingerprint,
          newParent: newParent.state,
          now: now.state,
          nowFingerprint: now.fingerprint,
          inserted,
          parentPlaced: true,
        })
      ).toMatchObject({ outcome: 'same', placed: true });
    });

    it('leaves a step whose points lie off the precrease as it is', () => {
      const old = step(start, ACROSS);
      const x = step(start, X);
      const reseated = reseatFoldStep(e, {
        op: ACROSS,
        inserted: insertedOf(e, x.state, X),
        oldParent: start.state,
        oldResult: old.state,
        newParent: x.state,
      });
      expect(reseated).toEqual({
        op: ACROSS,
        choices: undefined,
        moved: 0,
        cut: 0,
        refined: 0,
        left: 0,
        reopened: 0,
      });
    });
  });
});
