/**
 * Where a re-held figure sits on Edit's canvas
 * (`implementation-plans/hold-still-face.md`, D5 and build decision 7).
 *
 * Holding another face still moves the whole folded picture rigidly: the new
 * fold draws the face it holds as drawn on the crease pattern, and every other
 * face around it. So a figure's placement has to change with its fold, one of
 * two ways:
 *
 * - **The figure picked on starts its pose over** (D5): Rotation 0, Front, at
 *   the same place on the canvas ({@link placementKeepingCentre}: its box's
 *   centre stays put while its picture is replaced).
 * - **The sheet's other figures do not move** ({@link rebasedPlacement}): the
 *   rigid map from the new picture onto the old one is fitted from the two
 *   folds' paper scenes, face corner by face corner ({@link foldedPictureFit}),
 *   and the placement absorbs it, so the canvas draws the same picture. Exact
 *   for a seeded re-hold, whose faces and order are the old ones; the caller
 *   folds a face across the paper from its other side, so the map is a turn
 *   and never a mirror.
 *
 * A placement maps a picture's local user coordinates as
 * `p ↦ c + offset + R(rotation)·scale·(p − c)`, `c` its pivot
 * (`foldedFigurePivot`), `R(θ)` the turn `[[cos θ, −sin θ], [sin θ, cos θ]]`
 * (`cpFoldedToScene.ts`'s `placementAffine`).
 *
 * Pure: no store, no kernel.
 */
import type {
  FoldedFigurePlacement,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { cpModelToSvg } from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';

/** A turn and a move: `p ↦ R(angle)·p + translation`. */
export interface RigidFit {
  /** Radians, in `R(θ)`'s sense. */
  angle: number;
  translation: Point;
}

/** How far a fitted point may land from its own, relative to the picture's size, for the fit to count. */
const FIT_TOLERANCE = 1e-6;

/**
 * The placement that draws a new picture, pivot `pivotAfter`, with its box's
 * centre where the old one drew it (pivot `pivotBefore`, placement `before`),
 * turned to `rotation`. Its scale is kept.
 */
export function placementKeepingCentre(
  before: FoldedFigurePlacement,
  pivotBefore: Point,
  pivotAfter: Point,
  rotation: number
): FoldedFigurePlacement {
  return {
    offset: {
      x: pivotBefore.x + before.offset.x - pivotAfter.x,
      y: pivotBefore.y + before.offset.y - pivotAfter.y,
    },
    scale: before.scale,
    rotation,
  };
}

/**
 * The placement that draws a new picture exactly where `before` drew the old
 * one, when `fit` maps the new picture's local points onto the old one's.
 */
export function rebasedPlacement(
  before: FoldedFigurePlacement,
  pivotBefore: Point,
  pivotAfter: Point,
  fit: RigidFit
): FoldedFigurePlacement {
  // From c' + o' + R(r')·s·(q − c') = c + o + R(r)·s·(M·q + t − c) for every q:
  // R(r') = R(r)·M, and o' = c + o − c' + s·R(r)·(t − c + M·c').
  const { scale, rotation } = before;
  const turned = turn(pivotAfter, fit.angle);
  const inner = {
    x: fit.translation.x - pivotBefore.x + turned.x,
    y: fit.translation.y - pivotBefore.y + turned.y,
  };
  const outer = turn(inner, rotation);
  return {
    offset: {
      x: pivotBefore.x + before.offset.x - pivotAfter.x + scale * outer.x,
      y: pivotBefore.y + before.offset.y - pivotAfter.y + scale * outer.y,
    },
    scale,
    rotation: rotation + fit.angle,
  };
}

/**
 * The rigid map from `after`'s picture onto `before`'s, in the local user
 * coordinates a placement moves (`cpModelToSvg` of the scenes'), fitted over
 * every face corner the two scenes both draw: each face's corners are matched
 * by the wireframe point they are (`OristudioCpFoldedPaperFace.points`). Null
 * when they share too few corners, or no turn maps one onto the other (a
 * mirror: the side the caller folded the new one from is not the old
 * picture's).
 */
export function foldedPictureFit(
  before: Pick<OristudioCpFoldedPaperScene, 'faces'>,
  after: Pick<OristudioCpFoldedPaperScene, 'faces'>
): RigidFit | null {
  const pairs: Array<readonly [from: Point, to: Point]> = [];
  after.faces.forEach((face, index) => {
    const old = before.faces[index];
    if (
      !old ||
      face.points.length !== face.outline.length ||
      old.points.length !== old.outline.length
    )
      return;
    const where = new Map(old.points.map((point, k) => [point, old.outline[k]!] as const));
    face.points.forEach((point, k) => {
      const to = where.get(point);
      if (to) pairs.push([cpModelToSvg(face.outline[k]!), cpModelToSvg(to)]);
    });
  });
  return rigidFit(pairs);
}

/**
 * The least-squares turn and move taking each `from` onto its `to`, or null
 * when there are fewer than two points, they do not spread out, or some point
 * lands farther than the tolerance from its own.
 */
export function rigidFit(pairs: ReadonlyArray<readonly [from: Point, to: Point]>): RigidFit | null {
  if (pairs.length < 2) return null;
  const mean = (pick: (pair: readonly [Point, Point]) => Point) => {
    let x = 0;
    let y = 0;
    for (const pair of pairs) {
      const p = pick(pair);
      x += p.x;
      y += p.y;
    }
    return { x: x / pairs.length, y: y / pairs.length };
  };
  const from = mean(([p]) => p);
  const to = mean(([, q]) => q);
  let dot = 0;
  let cross = 0;
  let spread = 0;
  for (const [p, q] of pairs) {
    const a = { x: p.x - from.x, y: p.y - from.y };
    const b = { x: q.x - to.x, y: q.y - to.y };
    dot += a.x * b.x + a.y * b.y;
    cross += a.x * b.y - a.y * b.x;
    spread = Math.max(spread, Math.hypot(a.x, a.y), Math.hypot(b.x, b.y));
  }
  if (spread === 0) return null;
  const angle = Math.atan2(cross, dot);
  const turned = turn(from, angle);
  const fit: RigidFit = { angle, translation: { x: to.x - turned.x, y: to.y - turned.y } };
  for (const [p, q] of pairs) {
    const landed = turn(p, angle);
    const miss = Math.hypot(landed.x + fit.translation.x - q.x, landed.y + fit.translation.y - q.y);
    if (miss > FIT_TOLERANCE * spread) return null;
  }
  return fit;
}

function turn(point: Point, angle: number): Point {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: cos * point.x - sin * point.y, y: sin * point.x + cos * point.y };
}
