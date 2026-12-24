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
 * two states are not one sheet (an imported pattern), a turning crease is held
 * by paper that does not turn, no way was found that keeps the paper whole,
 * the paper would have to stretch, it would pass through itself, a layer would
 * leave or arrive on the wrong side of another, or the model is too large to
 * work out in the time a film can wait.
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
}

/** One sheet of paper on its way from one state to another, or at rest in one. */
export interface FoldMovingPaper {
  /** Every vertex on the unfolded sheet: `x, y`. */
  sheet: Float32Array;
  /** The panels' corners, counter-clockwise on the sheet, as vertices: panel `p`'s are `ring[ring_start[p]]` up to `ring[ring_start[p + 1]]`. */
  ring_start: Uint32Array;
  ring: Uint32Array;
  /** Crease marks (partial creases) on the sheet: `x0, y0, x1, y1` each, those the start has first. */
  marks: Float32Array;
  /** How many of `marks` the start has. The goal has all of them. */
  start_marks: number;
  /** The moments `places` gives, from 0 to 1, ascending; just 1 for paper at rest. */
  moments: Float32Array;
  /** Where every vertex is at every moment: `x, y, z` for each, one moment after another. */
  places: Float32Array;
  /** At every moment, how far the panel that has turned most has turned since the start, and how far the one with most left has to turn to the goal, in radians. */
  start_lean: Float32Array;
  goal_lean: Float32Array;
  /**
   * The order while the paper still lies as it did at the start, while it
   * moves, and once it lies as it will at the goal. Paper at rest has the
   * goal's alone.
   */
  start: FoldStacking | null;
  moving: FoldStacking | null;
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
  /** Where the paper's own frame lies in the landed state's: `x ↦ r x + t`. Null where they are one. */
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
  const stackings = [paper.start, paper.moving, paper.goal].filter((one) => one !== null);
  return [
    paper.sheet,
    paper.ring_start,
    paper.ring,
    paper.marks,
    paper.moments,
    paper.places,
    paper.start_lean,
    paper.goal_lean,
    ...stackings.flatMap((one) => [one.plane, one.layer, one.lead, one.orders, one.edges]),
  ].map((list) => list.buffer as ArrayBuffer);
}
