/**
 * What a 3D figure draws in red: a tint on the faces its fold proved at fault,
 * and the lines where the paper passes through itself.
 *
 * Read off the render model, so the red is there while the figure can be drawn
 * live and is never saved. The same faces on the crease pattern are
 * `foldConflictFaces.ts`.
 *
 * React-free and store-free.
 */

import { projectVertices, type CameraUniforms } from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import { toSimBasis } from '../../paper3d/folded3dMesh';
import { modelCentroid } from '../../paper3d/folded3dModelReader';
import type { SpatialFaceFills } from '../../paper3d/spatialFaceFills';
import { FOLD_CONFLICT_FILL } from './foldConflictFaces';

/**
 * How far the paper is mixed toward the red. More than the crease pattern's
 * fill, which lies on a plain background: this is laid over lit, coloured paper.
 */
const CONFLICT_TINT_MIX = 0.42;

/** The tint the faces at fault take, or null when there are none. */
export function folded3dConflictFills(
  model: OristudioCpFolded3dRenderModel
): SpatialFaceFills | null {
  const faces = model.conflict_faces;
  if (!faces?.length) return null;
  const [r, g, b] = FOLD_CONFLICT_FILL;
  return [{ faces, color: [r, g, b], mix: CONFLICT_TINT_MIX }];
}

/**
 * Where the paper passes through itself: both ends of each line, xyz, in the
 * frame the figure's mesh is drawn in ({@link toSimBasis}, about the model's
 * centroid). Null when it does not.
 */
export function folded3dConflictLines(model: OristudioCpFolded3dRenderModel): Float32Array | null {
  const points = model.conflict_lines;
  if (!points?.length) return null;
  const centre = toSimBasis(modelCentroid(model));
  const lines = new Float32Array(points.length);
  for (let at = 0; at + 2 < points.length; at += 3) {
    const sim = toSimBasis([points[at], points[at + 1], points[at + 2]]);
    lines[at] = sim[0] - centre[0];
    lines[at + 1] = sim[1] - centre[1];
    lines[at + 2] = sim[2] - centre[2];
  }
  return lines;
}

/** The lines as `camera` shows them: SVG path data, in the pixels of its frame. */
export function folded3dConflictPath(lines: Float32Array, camera: CameraUniforms): string {
  const { screen, count } = projectVertices(lines, camera);
  let path = '';
  for (let end = 0; end < count; end += 1) {
    const x = screen[end * 2].toFixed(2);
    const y = screen[end * 2 + 1].toFixed(2);
    path += `${end % 2 === 0 ? 'M' : 'L'}${x} ${y}`;
  }
  return path;
}
