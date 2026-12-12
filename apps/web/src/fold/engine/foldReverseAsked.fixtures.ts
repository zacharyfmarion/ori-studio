/**
 * Stand-in engine answers for what reads a reverse fold's openings: its
 * analysis as `compoundAnalysis` gives it, with only the tip and the flaps'
 * openings filled in. Shared by the tests of Insert's re-seat of an opening
 * (`foldReseatOpening.test.ts`, `foldReseat.test.ts`) and of Repeat's
 * openings behind (`repeatPreparation.test.ts`).
 */
import type { SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCompoundAnalysis } from './foldEngineCompoundWire';
import type { FoldOpening, FoldTipFlap } from './foldEngineReverseWire';
import type { FoldEngineOutcome } from './foldEngineWire';

/** An opening as the engine offers it: its blocks, and its own witnesses, one per upper face. */
export function offeredOpening(
  upper: number[],
  lower: number[],
  witnesses: SheetPoint[]
): FoldOpening {
  return {
    upper,
    lower,
    spine: null,
    across: [],
    lower_body: [],
    upper_body: [],
    stored: { upper: witnesses },
  };
}

/** A flap of the tip and the ways it opens. */
export function offeredFlap(index: number, openings: FoldOpening[]): FoldTipFlap {
  const faces = [...new Set(openings.flatMap((o) => [...o.upper, ...o.lower]))].sort();
  return { index, flap: { faces, witness: [0, 0] }, openings, truncated: false };
}

/** A reverse fold's analysis: its tip and flaps; the rest the re-seat does not read. */
export function reverseAsked(
  tip: number[],
  flaps: FoldTipFlap[]
): FoldEngineOutcome<FoldCompoundAnalysis> {
  return {
    status: 'ok',
    family: 'reverse',
    analysis: {
      line: { n: [1, 0], d: 0.5 },
      side: 'positive',
      snap: { clusters: 0, angle: 0 },
      tip,
      flaps,
    },
    kinds: [],
    opening: true,
    orders: [],
  } as unknown as FoldEngineOutcome<FoldCompoundAnalysis>;
}

/** An analysis the engine refuses. */
export const ANALYSIS_REFUSED = {
  status: 'refused',
  refusal: { code: 'stub' },
  fixes: [],
  faces: [],
  vertices: [],
} as unknown as FoldEngineOutcome<FoldCompoundAnalysis>;
