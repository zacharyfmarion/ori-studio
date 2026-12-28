/**
 * What a step that was drawn, not folded, did to the paper
 * (`oristudio-fold/src/recognise`,
 * `implementation-plans/recognise-folds-between-patterns.md`): the step as the
 * engine is told of it, and the folds it answers with, each a step as a
 * sequence stores one.
 */

import type { FoldChoices, FoldOp } from '../document/foldSequenceDocument';
import type { FoldStepLanded } from './foldEngineWire';

/** What a line of a drawn step's crease pattern is: one of {@link FoldDrawnStep.kinds}. */
export const FOLD_DRAWN_LINE = {
  edge: 0,
  mountain: 1,
  valley: 2,
  /** A crease that lies flat, whichever way it was folded once. */
  crease: 3,
  /** A fold or a crease that the step is still to make: the paper has one there only where it was creased before. */
  toMake: 4,
  /** A crease that lies flat, and was folded behind as the picture is seen. */
  creaseBehind: 5,
} as const;

/**
 * A step by its crease pattern, and by what its picture shows of the folded
 * paper. Every place is on the pattern, in its own units, y down.
 */
export interface FoldDrawnStep {
  /** The pattern's lines: `x0, y0, x1, y1` each. */
  lines: Float64Array;
  /** What each of them is: a {@link FOLD_DRAWN_LINE}. */
  kinds: Uint8Array;
  /**
   * The faces its picture shows, five numbers each: `x, y` of a point inside
   * it; the direction the pattern's x axis runs in there, in radians
   * counter-clockwise from the right; how deep it lies, less for one nearer
   * the eye; and 1 where its front shows, 0 where its back does.
   */
  faces: Float64Array;
  /** The outlines its picture paints, back to front: `x, y` for each corner, one outline after another. Empty where that is not known. */
  painted: Float64Array;
  /** How many corners there are up to the end of each outline. */
  paintedEnds: Uint32Array;
  /**
   * Two of `faces` by their numbers, the upper first, for any two of which its
   * picture shows a part of the one lying on the other: what is known of one
   * that has only the parts that show, and has not painted them in an order.
   */
  over: Uint32Array;
}

/** One of the folds found: the step that makes it, and what landing that answered, as of any other step. */
export interface FoldRecognisedFold extends FoldStepLanded {
  op: FoldOp;
  choices: FoldChoices;
}

/** A step recognised. Every state it names is held until it is released. */
export interface FoldRecognised {
  /** The step's own crease pattern, folded: what the next step is told from. */
  state: number;
  /**
   * The state it starts from, where that is not the one given: the same to look
   * at, but turned as nobody could tell, or with layers that were hidden put as
   * this step shows them to have been. Null where it is the one given.
   */
  start: number | null;
  /**
   * What it did: nothing; folded these and unfolded them again, or only came to
   * have other creases where there are none of these; folded these; unfolded
   * these; or nobody knows what.
   */
  done: 'nothing' | 'creased' | 'folded' | 'undone' | 'unknown';
  /** The folds, each made on the one before. Those that were unfolded lead from `state` back to the start. */
  folds: readonly FoldRecognisedFold[];
  /** Where the pattern lies on the sheet, turned and scaled: `x' = a x + b y + c`, `y' = d x + e y + f`, as `[a, b, c, d, e, f]`. */
  laid: readonly [number, number, number, number, number, number];
}
