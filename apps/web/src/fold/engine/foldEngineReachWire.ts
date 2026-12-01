/**
 * How far a valley or mountain fold can turn each way, on the Fold engine's
 * wire (`implementation-plans/fold-3d-folds.md`, "Setting the angle" and
 * "Motion (D1′)"). Mirrors `crates/oristudio-fold-wasm/src/spatial/reach.rs`;
 * the Rust side is the truth.
 *
 * One answer per located line gives the fold angle control its whole valid
 * range, its "until it touches" detent and what is in the way: moving the
 * control never asks again. Each way is an outcome of its own, so a way that
 * cannot fold at all carries its refusal beside the other way's reach. Every
 * value is in the file's unit, 1e-7° (`lib/foldAngle.ts`).
 *
 * - Along a line, `valley` is the op as a valley and `mountain` as a
 *   mountain, read as the op reads its letter, and a value is the turn the op
 *   stores as its `angle`.
 * - Along a crease the fold is a fold that stands, with an angle or not yet:
 *   `valley` turns its crease's signed angle up, toward a valley folded flat,
 *   and `mountain` down. Each value also comes as the kind and angle the op
 *   stores to end there (`to`), and the answer says where the crease stands
 *   now (`standing`).
 *
 * Pure types: no React, no store, no wasm.
 */

// Types only: `foldEngineWire.ts` imports the spatial lists, so nothing here runs from either.
import type { FOLD_SPATIAL_REFUSAL_CODES, FoldCreaseTarget } from './foldEngineSpatialWire';
import type { FoldEngineOutcome } from './foldEngineWire';

/** What a turn past a way's detent is refused as: paper sliding onto paper in its own plane, or any other meeting. */
export type FoldReachStopCode = Extract<
  (typeof FOLD_SPATIAL_REFUSAL_CODES)[number],
  'fold_sweeps_through_paper' | 'edge_on_contact'
>;

/** Where a way first meets paper. */
export interface FoldReachStop {
  /**
   * The largest turn this way makes: a stop where the paper comes to lie
   * face on, to the nearest unit; any other, one unit short of it (the
   * plan's "The detent"). 0 when no turn is clear.
   */
  detent: number;
  code: FoldReachStopCode;
  /** The moving face and the face in its way, as the state names them. */
  faces: [number, number];
  /** Along a crease: the detent as the kind and angle the op stores. */
  to?: FoldCreaseTarget;
}

/** How far one way turns. */
export interface FoldWayReach {
  /**
   * The hinges' own limit: the largest turn before a hinge on the line would
   * fold past flat. A half turn on a fresh line; a crease standing at ρ turns
   * at most 180° − ρ one way and 180° + ρ the other.
   */
  extent: number;
  /**
   * The largest turn this way makes: the stop's detent, or the whole extent
   * when nothing is in the way. Any turn up to it is made when its landing
   * accepts it; any turn past it is refused.
   */
  limit: number;
  /** Where paper would first pass through paper within the extent; null when the whole extent is clear. */
  stop: FoldReachStop | null;
  /**
   * With the whole extent clear, the paper met at the hinges' own limit, a
   * flap standing on the hinge or a second layer that stays: what a turn
   * past `extent` is refused at, so the control can say what is in the way
   * there. It is no stop: `limit` stays `extent`, which lands. Its detent is
   * where the meeting is, the extent when the paper lies face on there and
   * one unit short of it otherwise. Absent when the way stops first, or meets
   * nothing there but the hinge's own paper.
   */
  at_limit?: FoldReachStop;
  /** Along a crease: `extent` and `limit` as the kind and angle the op stores. */
  to?: { extent: FoldCreaseTarget; limit: FoldCreaseTarget };
}

/** How far a valley or mountain op's located fold can turn, each way. */
export interface FoldReached {
  valley: FoldEngineOutcome<FoldWayReach>;
  mountain: FoldEngineOutcome<FoldWayReach>;
  /** Along a crease: the angle its crease stands at now, as an op stores it. */
  standing?: FoldCreaseTarget;
}
