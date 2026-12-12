import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  SQUARE_PAPER,
  type FoldDirection,
  type FoldOp,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldIsometry } from '../engine/foldEngineWire';
import { withFlatScenes } from '../engine/foldFlatScenes.fixtures';
import { RepeatFailure } from './repeatGeometry';
import { posesRepeatState, type RepeatState } from './repeatState';
import { verifyMaterial, verifySameStep } from './repeatVerification';

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const IDENTITY: FoldIsometry = [1, 0, 0, 0, 1, 0];

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  return withFlatScenes({ ...createFoldEngineCalls(raw), ...createFoldEngineCompoundCalls(raw) });
}
type Engine = Awaited<ReturnType<typeof engine>>;

const precrease = (
  direction: FoldDirection,
  a: SheetPoint,
  b: SheetPoint,
  moving: SheetPoint
): FoldOp => ({
  kind: 'precrease',
  direction,
  line: { via: 'free', through: [a, b] },
  moving,
  seed: { scope: 'all' },
});

/** The Repeat failure `check` throws, or null when it passes. */
function refusal(check: () => unknown): string | null {
  try {
    check();
    return null;
  } catch (error) {
    if (error instanceof RepeatFailure) return error.code;
    throw error;
  }
}

describe.skipIf(!existsSync(WASM))('the identity map and the axis rule', () => {
  // A precrease along y = ¼ on the sheet, and the same precrease folded
  // again after another, along x = ½, was put in above it.
  let sheet: RepeatState;
  let creased: RepeatState;
  let inserted: RepeatState;
  let creasedAgain: RepeatState;
  let mountainAgain: RepeatState;
  let elsewhereAgain: RepeatState;
  beforeAll(async () => {
    const e: Engine = await engine();
    const landed = (state: number, op: FoldOp) => {
      const r = e.step(state, op);
      if (r.status !== 'ok') throw new Error(`${op.kind}: ${JSON.stringify(r.refusal)}`);
      return r.state;
    };
    const read = (state: number) => posesRepeatState(e.poses(state));
    const start = e.sheet(SQUARE_PAPER);
    if (start.status !== 'ok') throw new Error('sheet');
    const later = precrease('valley', [0, 0.25], [1, 0.25], [0.5, 0.1]);
    const x = landed(start.state, precrease('valley', [0.5, 0], [0.5, 1], [0.9, 0.5]));
    sheet = read(start.state);
    creased = read(landed(start.state, later));
    inserted = read(x);
    creasedAgain = read(landed(x, later));
    mountainAgain = read(landed(x, precrease('mountain', [0, 0.25], [1, 0.25], [0.5, 0.1])));
    elsewhereAgain = read(landed(x, precrease('valley', [0, 0.75], [1, 0.75], [0.5, 0.9])));
  });

  it('refuses a later precrease compared with itself by default, as the axis rule always did', () => {
    const check = (options?: { axisRule?: boolean }) => () =>
      verifyMaterial(sheet, creased, sheet, creased, IDENTITY, 'same', 'angles', options);
    expect(refusal(check())).toBe('repeat_creases');
    expect(refusal(check({}))).toBe('repeat_creases');
    expect(refusal(check({ axisRule: true }))).toBe('repeat_creases');
    // Every point is on the identity's "axis": it is that rule that refuses.
    expect(refusal(check({ axisRule: false }))).toBeNull();
  });

  it('refuses it folded again after the insert by default too', () => {
    expect(
      refusal(() =>
        verifyMaterial(sheet, creased, inserted, creasedAgain, IDENTITY, 'same', 'angles')
      )
    ).toBe('repeat_creases');
  });

  it('passes the later precrease with verifySameStep, on its own paper and after the insert', () => {
    expect(verifySameStep(sheet, creased, sheet, creased)).toBe('unmoved');
    expect(verifySameStep(sheet, creased, inserted, creasedAgain)).toBe('unmoved');
  });

  it('still refuses with verifySameStep a precrease folded the other way, or along another line', () => {
    expect(refusal(() => verifySameStep(sheet, creased, inserted, mountainAgain))).toBe(
      'repeat_creases'
    );
    expect(refusal(() => verifySameStep(sheet, creased, inserted, elsewhereAgain))).toBe(
      'repeat_creases'
    );
  });
});
