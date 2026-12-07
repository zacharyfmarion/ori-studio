/**
 * Which 3D folded figures are drawn as a window rather than as a picture in
 * the crease-pattern scene. How a window draws — its camera, its appearance
 * and its worker payload — is the 3D paper core's (`paper3d/folded3dWindow.ts`).
 *
 * One module because the predicate has three consumers that must not
 * disagree —
 *
 * - the window layer, which decides which figures get a window;
 * - the crease-pattern canvas, which must stop drawing exactly those figures
 *   (drawn in both places they would overlap, at slightly different sizes);
 * - the orbit gesture, which must stop re-projecting exactly those figures,
 *   since the projection it computes is no longer what anybody draws.
 *
 * Three copies of that condition is three chances for a figure to be drawn twice
 * or not at all.
 */

import type {
  OristudioCpFolded3dRenderModel,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { FOLDED_3D_MESH_VERTEX_BUDGET, folded3dMeshExtent } from '../../paper3d/folded3dMesh';
import { isFolded3dFigure } from './foldedFigureCapabilities';
import { folded3dRenderModel } from './folded3dRenderModels';

/**
 * Whether this figure can be drawn as a live window right now.
 *
 * Four conditions, each of which sends the figure back to exactly the path it is
 * on today — its stored `PaperScene`, drawn in the crease-pattern scene:
 *
 * - **It is a 3D figure.** The flat figure does not change, in any respect.
 * - **The GPU path is available.** Without WebGL2 there is nothing to draw a
 *   mesh with, and the scene's picture is perfectly good — better than an inline
 *   simulation's answer, which is an empty box and a badge, because a folded
 *   figure has a correct picture already.
 * - **Its render model is still here.** A figure reopened from a file has
 *   `handle: null` and no geometry to mesh; making that live is Phase 5's job.
 * - **It has a frame.** Without `frameRadius` the figure's box is the bounds of
 *   whatever the projection last produced, which change on every orbit frame. As
 *   a scene primitive that only made the chrome jump; as a **window** it would
 *   be a per-frame layout write, waking the canvas's `ResizeObserver` and
 *   re-rendering — precisely the 640-bitmaps-a-second failure the placement
 *   module exists to prevent.
 *
 * The vertex budget is checked from {@link folded3dMeshExtent}, which is an
 * integer pass over the cell table rather than a mesh build, so this stays cheap
 * enough to evaluate for every figure on every document revision.
 */
export function canWindowFolded3dFigure(
  figure: OristudioCpFoldedFigureEntry,
  options: { gpuAvailable: boolean }
): boolean {
  if (!options.gpuAvailable) return false;
  if (!isFolded3dFigure(figure)) return false;
  if (figure.frameRadius == null || figure.frameRadius <= 0) return false;
  const model = folded3dRenderModel(figure.handle);
  if (!model) return false;
  return folded3dMeshExtent(model).vertexCount <= FOLDED_3D_MESH_VERTEX_BUDGET;
}

/** The figures that get a window, as a set the scene can subtract. */
export function folded3dWindowIds(
  figures: readonly OristudioCpFoldedFigureEntry[],
  options: { gpuAvailable: boolean }
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const figure of figures) {
    if (canWindowFolded3dFigure(figure, options)) ids.add(figure.id);
  }
  return ids;
}

/** The render model a figure would be meshed from, or undefined. */
export function folded3dFigureModel(
  figure: OristudioCpFoldedFigureEntry
): OristudioCpFolded3dRenderModel | undefined {
  return folded3dRenderModel(figure.handle);
}
