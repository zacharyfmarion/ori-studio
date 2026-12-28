/**
 * What the picks of a fold along a line say about where the folder meant it:
 * the stretch of the line they lie along, and the paper a picked point is on.
 * The tools read these to name a flap by default where the line runs past
 * several (`topFlapSeed`, and the reverse fold's own rules in `reverse/`).
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import { insideConvex, toPoint } from '../canvas/foldCanvasGeometry';
import type { FoldPick } from '../canvas/foldPicking';
import type { SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCrossSection, FoldFlap, FoldScene } from '../engine/foldEngineWire';
import type { FoldLineModeId } from './foldToolCatalog';

/**
 * The stretch of the line its picks lie along, in the folded pane's scene
 * frame, where the section measures the line: a free line's two ends, Axiom
 * 1's two points, or the existing crease clicked. A pick on the crease
 * pattern is there as the paper under it lies folded. Null for a line mode
 * that constructs its line rather than drawing it, and until every pick is in.
 */
export function pickedStretch(
  lineMode: FoldLineModeId,
  picks: readonly FoldPick[]
): readonly [Point, Point] | null {
  if (lineMode === 'crease') {
    const crease = picks[0];
    return crease?.kind === 'segment' ? crease.scene : null;
  }
  if (lineMode !== 'free' && lineMode !== 'axiom-1') return null;
  const [a, b] = picks.map((pick) => (pick.kind === 'segment' ? null : pick.scene));
  return a && b ? [a, b] : null;
}

/**
 * The paper a picked point is on, by its sheet point. The crease pattern
 * picks the exact sheet point, buried paper included; the folded pane the
 * paper on top under it; and on a 3D state the hit carries an interior
 * point of the face under the pointer, though several corners snap to one
 * landmark. Null for a pick that names no pane (it names no paper) or no
 * point.
 */
export function pickedSheetPoint(pick: FoldPick | undefined): SheetPoint | null {
  if (pick?.kind !== 'point' || !pick.pane) return null;
  return pick.pane === 'folded' ? (pick.placed?.on ?? pick.sheet) : pick.sheet;
}

/**
 * The flaps on the moving side holding a sheet point, a vertex shared by two
 * of their faces included: by the paper, never by its picture or its depth
 * in the stack. None when the point is on no face of the moving side.
 */
export function flapsHolding(
  scene: FoldScene,
  section: Pick<FoldCrossSection, 'flaps'>,
  at: SheetPoint
): FoldFlap[] {
  const faces = new Set(
    scene.faces.flatMap((face, i) => {
      const polygon = face.points.map((v) => scene.sheet_points[v]!);
      const id = scene.lineage[i]?.id;
      return id !== undefined && polygon.length >= 3 && insideConvex(polygon, toPoint(at), 1e-8)
        ? [id]
        : [];
    })
  );
  return section.flaps.filter((flap) => flap.faces.some((face) => faces.has(face)));
}
