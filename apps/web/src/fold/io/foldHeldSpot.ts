/**
 * The spot an Import CP holds still (`implementation-plans/hold-still-face.md`,
 * build decision 12), measured as Fold's engine takes it on an import's
 * target (`FoldHeldOnPaper`): fractions of the bounding box of the pattern's
 * paper, so that it names the same spot after the CP kernel's FOLD reader
 * has moved and scaled the pattern into its own frame.
 *
 * - **Edit's sheet** (`project-cp`): the sheet's picked spot where the sheet
 *   is now (`heldPointOfSheet`), on the sheet's outline box — the box of the
 *   border its FOLD export draws.
 * - **Edit's folded figure** (`edit-folded-figure`): the spot the figure is
 *   held by (its `heldAt`), on the box of its paper scene's faces — the
 *   faces the engine reads that pattern from, in the same crease-pattern
 *   coordinates.
 *
 * A sheet or a figure that holds the middle has no spot to send: the import
 * holds the face under the middle of its sheet, as Edit does (build
 * decision 2).
 *
 * Pure: no store, no kernel.
 */
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { SegmentBounds } from '../../lib/creasePatternSegmentation';
import type { Point } from '../../lib/geometry';
import type { FoldHeldOnPaper } from '../engine/foldEngineIoWire';

/**
 * `point` as fractions of `bounds`: x from its least x, y from its least y.
 * Null for a box with no area, or a point that is no number.
 */
export function foldHeldOnPaper(point: Point, bounds: SegmentBounds): FoldHeldOnPaper | null {
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  if (!(width > 0 && height > 0)) return null;
  const held: FoldHeldOnPaper = [(point.x - bounds.minX) / width, (point.y - bounds.minY) / height];
  return held.every(Number.isFinite) ? held : null;
}

/**
 * The bounding box of a paper scene's faces on the sheet, in crease-pattern
 * coordinates: every corner of every face, as the engine reads the faces of
 * Edit's figure. Null for a scene that does not say where its faces lie (an
 * older schema's), or names no point.
 */
export function foldScenePaperBounds(scene: OristudioCpFoldedPaperScene): SegmentBounds | null {
  let bounds: SegmentBounds | null = null;
  for (const face of scene.faces) {
    for (const index of face.points) {
      const point = scene.sheet_points[index];
      if (!point) continue;
      bounds = bounds
        ? {
            minX: Math.min(bounds.minX, point.x),
            minY: Math.min(bounds.minY, point.y),
            maxX: Math.max(bounds.maxX, point.x),
            maxY: Math.max(bounds.maxY, point.y),
          }
        : { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
    }
  }
  return bounds;
}
