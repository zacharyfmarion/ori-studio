/**
 * The paper a sink pushes in, as the picture before the step shows it: what
 * Kato's and Kamiya's diagrams tone, so the reader sees how much of the point
 * goes inside. The point's paper past the sink line on its tip's side — the
 * faces that move (`FoldActionGeometry.moving`) where they lie on top as the
 * viewer sees them, as a pinch's rest of its line is drawn
 * (`uncreasedStretches`) — joined into one outline, from each side the
 * picture can be seen from.
 *
 * Pure: no React, no store, no engine.
 */

import { clipConvex, lineThrough, sideOf } from '../../fold/canvas/foldCanvasGeometry';
import type { FoldActionGeometry, FoldScene } from '../../fold/engine/foldEngineWire';
import type { Point } from '../../lib/geometry';
import { tiledOutline } from '../../lib/tiledOutline';

/** A sink's pushed-in paper, in the scene frame of the state it folds from. */
export interface FoldSunkArea {
  /** As the scene shows it: under the top of each stack. Each ring one area, in order round it. */
  front: Point[][];
  /** From the other side: under the bottom of each stack. */
  back: Point[][];
}

/**
 * Corners nearer than this share of the sheet are one: roundoff, far under
 * the engine's smallest feature.
 */
const TOLERANCE_PER_SHEET = 1e-7;

/**
 * A sink's pushed-in paper (see the module docs): null when the step has no
 * line or no push — an unsink, pulled rather than pushed, has none — or none
 * of its moving paper shows past the line.
 */
export function sunkArea(action: FoldActionGeometry, parent: FoldScene): FoldSunkArea | null {
  if (!action.line || !action.push) return null;
  const line = lineThrough(action.line[0], action.line[1]);
  if (!line) return null;
  // The tip's side: where the push comes from, beyond the tip.
  const tip = Math.sign(sideOf(line, action.push.at));
  if (tip === 0) return null;
  const moving = new Set(action.moving);
  const tolerance = TOLERANCE_PER_SHEET * (parent.sheet > 0 ? parent.sheet : 1);
  const seen = (from: 'front' | 'back'): Point[][] => {
    const pieces: Point[][] = [];
    for (const { polygon, faces_top_to_bottom: stack } of parent.subfaces) {
      const face = from === 'front' ? stack[0] : stack[stack.length - 1];
      const id = face === undefined ? undefined : parent.lineage[face]?.id;
      if (id === undefined || !moving.has(id)) continue;
      const piece = clipConvex(polygon, line, tip > 0 ? 1 : -1);
      if (piece.length >= 3) pieces.push(piece);
    }
    return tiledOutline(pieces, tolerance);
  };
  const front = seen('front');
  const back = seen('back');
  return front.length > 0 || back.length > 0 ? { front, back } : null;
}
