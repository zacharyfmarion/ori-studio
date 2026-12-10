/**
 * A reverse fold's or a crimp's openings, as the engine offers them: the one
 * reading of `compoundAnalysis` for what stores an opening
 * ({@link isFoldOpeningOp}), shared by what reads a stored opening against
 * the ones offered — Repeat's openings behind (`repeatPreparation.ts`) and
 * Insert's re-seat of an opening (`foldReseatOpening.ts`).
 *
 * Pure: no React, no store, no wasm import (the calls are handed in).
 */

import type { FoldChoices, FoldOp } from '../document/foldSequenceDocument';
import type { FoldEngineCompoundCalls } from './foldEngineCompoundCalls';
import { isFoldOpeningOp, type FoldEngineCompoundOp } from './foldEngineCompoundWire';
import type { FoldReverseAnalysis } from './foldEngineReverseWire';

/**
 * The tip `op` folds from `state`, and how each of its flaps opens, as
 * `compoundAnalysis` answers with `choices`: a reverse fold's analysis, a
 * crimp's at its first line. Null for an op that stores no opening, and when
 * the engine refuses, as it does when `choices` name an opening that no
 * longer resolves.
 */
export function askOpeningTip(
  engine: Pick<FoldEngineCompoundCalls, 'compoundAnalysis'>,
  state: number,
  op: FoldOp,
  choices?: FoldChoices
): FoldReverseAnalysis | null {
  if (!isFoldOpeningOp(op)) return null;
  const asked = engine.compoundAnalysis(state, op as FoldEngineCompoundOp, choices);
  if (asked.status !== 'ok') return null;
  if (asked.family === 'reverse') return asked.analysis;
  if (asked.family === 'crimp') return asked.analysis.tip;
  return null;
}
