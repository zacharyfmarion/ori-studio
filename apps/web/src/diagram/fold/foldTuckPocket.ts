/**
 * A tuck's pocket: where, in the state a fold lands, paper the fold leaves
 * still lies over the paper it moves — the flap gone in under it — placed as
 * the picture before the step shows the place, from each side the picture
 * can be seen from. A tuck's arrow is dotted where it is drawn over its
 * pocket (`tuckHiddenStretches`): solid until it passes under the edge of
 * the paper the flap is tucked under, dotted from there to its head.
 *
 * Only paper that stays still makes a pocket. The flap's own layers never
 * do: a fold of a flap of several layers lays some of them over others, and
 * a stack whose top is the flap's is the flap lying on top, whatever of it
 * is under its own layers there.
 *
 * Pure: no React, no store, no engine.
 */

import { applyIsometry } from '../../fold/canvas/foldCanvasGeometry';
import type { FoldIsometry, FoldScene } from '../../fold/engine/foldEngineWire';
import type { Point } from '../../lib/geometry';
import { tiledOutline } from '../../lib/tiledOutline';

/** A tuck's pocket, in the scene frame of the state the fold folds from. */
export interface FoldTuckPocket {
  /** As the scene shows it: over the flap from the top of each stack. Each ring one area, in order round it. */
  front: Point[][];
  /** From the other side: over the flap from the bottom of each stack. */
  back: Point[][];
}

/**
 * Corners nearer than this share of the sheet are one: roundoff, far under
 * the engine's smallest feature.
 */
const TOLERANCE_PER_SHEET = 1e-7;

/** A convex cell's middle, inside it: where its stack is read. */
function middleOf(polygon: readonly Point[]): Point {
  let [x, y] = [0, 0];
  for (const point of polygon) {
    x += point.x;
    y += point.y;
  }
  return { x: x / polygon.length, y: y / polygon.length };
}

/**
 * The pocket a fold tucks its flap into (see the module docs): every cell of
 * the state it lands, `child`, whose stack, as a side sees it, has a face
 * that stays still over the first face the fold moved — `still` says which
 * stay, of a face at a point of `child`'s scene — joined into one outline,
 * and carried into the frame of the state it folds from by `toParent`. Null
 * when no paper lies over the flap from either side: it lands on top.
 */
export function tuckPocket(
  child: FoldScene,
  toParent: FoldIsometry,
  still: (face: number, at: Point) => boolean
): FoldTuckPocket | null {
  const tolerance = TOLERANCE_PER_SHEET * (child.sheet > 0 ? child.sheet : 1);
  const front: Point[][] = [];
  const back: Point[][] = [];
  for (const { polygon, faces_top_to_bottom: stack } of child.subfaces) {
    if (polygon.length < 3 || stack.length < 2) continue;
    const middle = middleOf(polygon);
    const moved = stack.map((face) => !still(face, middle));
    const top = moved.indexOf(true);
    // None of the flap here: paper the fold leaves alone.
    if (top < 0) continue;
    const placed = polygon.map((point) => applyIsometry(toParent, point));
    if (top > 0) front.push(placed);
    if (moved.lastIndexOf(true) < stack.length - 1) back.push(placed);
  }
  const pocket = { front: tiledOutline(front, tolerance), back: tiledOutline(back, tolerance) };
  return pocket.front.length > 0 || pocket.back.length > 0 ? pocket : null;
}
