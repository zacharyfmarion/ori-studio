/**
 * The Line tool's Axiom 2 mode (implementation-plans/annotate-axiom-line-mode.md):
 * the line that folds one point onto another — Huzita–Justin's second axiom,
 * Fold's `axiom-2` — worked on the folded paper under a step's picture, in
 * its marks' units, and the presses that locate it: the point to move, where
 * it lands, then the line's two ends, put down along it as the picture draws
 * it (`foldedPaper.ts`).
 *
 * The line is the two points' perpendicular bisector: through the middle of
 * them, square to the way from one to the other, so a fold along it lays each
 * point on the other.
 *
 * Pure: no DOM, no store.
 */
import type { PicturePoint } from './annotationModel';
import { PICTURE_POINT_EPSILON, type GuideLine } from './pictureGeometry';
import type { SnapTarget } from './pictureSnap';

/**
 * The line that folds `from` onto `onto`: through their middle, square to the
 * way between them. Null when they are one point, which no fold moves.
 */
export function pointOntoPointLine(from: PicturePoint, onto: PicturePoint): GuideLine | null {
  const dx = onto[0] - from[0];
  const dy = onto[1] - from[1];
  if (!(Math.hypot(dx, dy) > PICTURE_POINT_EPSILON)) return null;
  return { at: [(from[0] + onto[0]) / 2, (from[1] + onto[1]) / 2], along: [-dy, dx] };
}

/** An end put down along the line: where, what it snapped to, and whether ⌘ (Ctrl) put it down freely. */
export interface PlacedEnd {
  at: PicturePoint;
  target: SnapTarget | null;
  free: boolean;
}

/**
 * A point picked: where it was picked on the picture, and where it lies on
 * the folded paper — the same point on a picture drawn as the paper lies,
 * another under Spread layers, which draw each layer moved by its own amount.
 */
export interface PickedPoint {
  at: PicturePoint;
  paper: PicturePoint;
}

/**
 * The presses so far: the point to move, then where it lands — the two points
 * whose line the ends are put down along — and, once a click has put it
 * down, the line's first end.
 */
export interface PointOntoPointPicks {
  points: readonly PickedPoint[];
  end: PlacedEnd | null;
}

export const NO_POINT_PICKS: PointOntoPointPicks = { points: [], end: null };

/** What the next press is for, for the tool window to say. */
export type PointOntoPointStep = 'point-to-move' | 'land' | 'ends' | 'other-end';

export function pointOntoPointStep(picks: PointOntoPointPicks): PointOntoPointStep {
  if (picks.points.length === 0) return 'point-to-move';
  if (picks.points.length === 1) return 'land';
  return picks.end ? 'other-end' : 'ends';
}

/** Why a press picked nothing: where the point should land was the point itself. */
export type PointOntoPointRefusal = 'same-point';

/**
 * The picks after a press on `point`: the point to move, or where it lands —
 * refused on the point to move itself, which is kept: on the folded paper,
 * where two points picked on two layers can be one. Once both are picked a
 * press is an end, which the canvas puts down: the picks stay as they are.
 */
export function pointOntoPointPick(
  picks: PointOntoPointPicks,
  point: PickedPoint
): { picks: PointOntoPointPicks; refused?: PointOntoPointRefusal } {
  if (picks.points.length >= 2) return { picks };
  const [first] = picks.points;
  if (first && pointOntoPointLine(first.paper, point.paper) === null)
    return { picks, refused: 'same-point' };
  return { picks: { points: [...picks.points, point], end: null } };
}

/** The line the ends are put down along, on the folded paper, once both points are picked; null before. */
export function pointOntoPointGuide(picks: PointOntoPointPicks): GuideLine | null {
  const [from, onto] = picks.points;
  return from && onto ? pointOntoPointLine(from.paper, onto.paper) : null;
}

/** The picks with the line's first end put down by a click: the next press puts down the other. */
export function withFirstEnd(picks: PointOntoPointPicks, end: PlacedEnd): PointOntoPointPicks {
  return pointOntoPointGuide(picks) ? { ...picks, end } : picks;
}

/** The picks with the last taken back — Escape's step — or null when there were none. */
export function pointOntoPointUnpick(picks: PointOntoPointPicks): PointOntoPointPicks | null {
  if (picks.end) return { ...picks, end: null };
  if (picks.points.length === 0) return null;
  return { points: picks.points.slice(0, -1), end: null };
}
