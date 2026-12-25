/**
 * The paper a fold proved at fault, on the crease pattern: the two faces a flat
 * fold could not put in order, or every face a 3D fold found passing through
 * another or caught in an order that contradicts itself.
 *
 * Only what is proven. A search that found no layer order, or ran out of time,
 * names no face, and nothing here is red for it.
 *
 * React-free. What the same faces look like on the 3D figure itself is
 * `folded3dConflictMarks.ts`.
 */

import type { OristudioCpFoldedFigureEntry } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import type { Rgba } from '../renderer/types';
import { folded3dRenderModel } from './folded3dRenderModels';

/**
 * The translucent red a face at fault is filled with, Oriedita's `(255,0,0,75)`.
 *
 * The ink of a *failure*, not of paper, so it belongs to neither a style nor a
 * surface: whatever draws a fold that went wrong says so in this one red.
 */
export const FOLD_CONFLICT_FILL: Rgba = [1, 0, 0, 75 / 255];

/**
 * The faces at fault, each a ring in the crease pattern's own coordinates; none
 * for a figure with nothing wrong. A 3D figure's come with its geometry, so one
 * just reopened has none until it has been folded again in the background.
 */
export function foldConflictOutlines(figure: OristudioCpFoldedFigureEntry): Point[][] {
  const flat = figure.snapshot?.contradiction_faces;
  if (flat) return [flat.upper, flat.lower];
  const model = figure.folded3d ? folded3dRenderModel(figure.handle) : undefined;
  const material = model?.material;
  if (!model?.conflict_faces || !material) return [];
  return model.conflict_faces.map((face) =>
    material.faces[face].map((vertex) => {
      const [x, y] = material.sheet[vertex];
      return { x, y };
    })
  );
}
