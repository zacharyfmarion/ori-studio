/**
 * How a step's paper moves, as the engine answers it
 * (`oristudio-fold/src/spatial/transition`): what a film of a sequence plays
 * between two of its states (`implementation-plans/fold-video-export.md`).
 *
 * Places are in Fold's model frame: sheet units, y up, z up off the table.
 * Every list is a typed array, transferred between threads rather than copied.
 */

import type { FoldView } from './foldEngineWire';
import type { FoldRigidMotion } from './foldEngineSpatialWire';

/**
 * Why the paper jumps to where a step leaves it instead of moving there: the
 * two states are not one sheet, a turning crease is held by paper that does
 * not turn, no way was found that keeps the paper whole, the paper would have
 * to stretch, it would pass through itself, a layer would leave or arrive on
 * the wrong side of another, or the model is too large to work out in the time
 * a film can wait.
 */
export type FoldCutReason =
  'other_paper' | 'held' | 'no_path' | 'strain' | 'crossing' | 'order' | 'too_large';

/** What a panel's edge is drawn as: {@link FoldStacking.edges}. */
export const FOLD_PANEL_EDGE = {
  /** Paper goes on across it, and no crease shows. */
  none: 0,
  border: 1,
  mountain: 2,
  valley: 3,
  /** A crease that lies flat. */
  crease: 4,
} as const;

/**
 * Which panels lie together, and in what order. Panels of one plane are
 * ordered by `orders`; panels of two planes by how near they are.
 */
export interface FoldStacking {
  /** Each panel's plane. */
  plane: Uint32Array;
  /** Each panel's display layer, numbered over every plane: panels that are one flat piece share one. */
  layer: Uint32Array;
  /** Per plane, the panel whose front side `orders` is read from. */
  lead: Uint32Array;
  /** Pairs of panels `under, over`, one for each two layers of a plane that lie on each other. */
  orders: Uint32Array;
  /** For each corner of `ring`, what the edge to the panel's next corner is drawn as: a {@link FOLD_PANEL_EDGE}. */
  edges: Uint8Array;
  /** Which of the paper's crease marks are drawn: from the first of these two up to the second. */
  marks: Uint32Array;
}

/** An order for a part of the way: from one of the paper's moments up to where the next order takes over. */
export interface FoldMovingStacking extends FoldStacking {
  /** By its place in {@link FoldMovingPaper.moments}. The first order holds from the start. */
  from: number;
}

/** One sheet of paper on its way from one state to another, or at rest in one. */
export interface FoldMovingPaper {
  /** Every vertex on the unfolded sheet: `x, y`. */
  sheet: Float32Array;
  /** The panels' corners, counter-clockwise on the sheet, as vertices: panel `p`'s are `ring[ring_start[p]]` up to `ring[ring_start[p + 1]]`. */
  ring_start: Uint32Array;
  ring: Uint32Array;
  /** Crease marks (partial creases) on the sheet: `x0, y0, x1, y1` each. Each order says which of them are drawn. */
  marks: Float32Array;
  /** The moments `places` gives, from 0 to 1, ascending; just 1 for paper at rest. */
  moments: Float32Array;
  /** Where every vertex is at every moment: `x, y, z` for each, one moment after another. */
  places: Float32Array;
  /**
   * At every moment, the most any panel has leaned by then from how it lay at
   * the start, and will from then on from how it lies at the goal, in radians.
   */
  start_lean: Float32Array;
  goal_lean: Float32Array;
  /**
   * The order while the paper still lies as it did at the start, those while it
   * moves, and the order once it lies as it will at the goal. Paper at rest has
   * the goal's alone. Most paper keeps one order while it moves; it has more
   * where some layers part, or meet, while others are on their way.
   */
  start: FoldStacking | null;
  moving: readonly FoldMovingStacking[];
  goal: FoldStacking;
}

/** The paper as it lies in one state. */
export interface FoldStill {
  view: FoldView;
  paper: FoldMovingPaper;
}

/** One fold of a step: a Repeat is several, a precrease two (there and back), any other step one. */
export interface FoldMotionLeg {
  /** The home cameras of the states it leads from and to. */
  start_view: FoldView;
  goal_view: FoldView;
  /** Takes the frame of the state it leads from, in which its paper moves, to the landed state's: `x ↦ r x + t`. Null where they are one. */
  landing: FoldRigidMotion | null;
  /** Why the paper jumps to the goal; null where it moves, and where nothing but the view turns. */
  cut: FoldCutReason | null;
  /**
   * The paper; where `cut` says it jumps, at rest at the goal and already in
   * the landed state's frame. Null when the leg only turns the model.
   */
  paper: FoldMovingPaper | null;
}

/** The buffers of `paper`, for a transfer between threads. */
export function foldMovingPaperBuffers(paper: FoldMovingPaper): ArrayBuffer[] {
  const stackings = [paper.start, ...paper.moving, paper.goal].filter((one) => one !== null);
  return [
    paper.sheet,
    paper.ring_start,
    paper.ring,
    paper.marks,
    paper.moments,
    paper.places,
    paper.start_lean,
    paper.goal_lean,
    ...stackings.flatMap((one) => [
      ...[one.plane, one.layer, one.lead, one.orders],
      ...[one.edges, one.marks],
    ]),
  ].map((list) => list.buffer as ArrayBuffer);
}
