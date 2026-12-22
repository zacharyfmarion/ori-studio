/**
 * Where a press or a drag on a crease pattern lands: the pointer's own point,
 * moved onto the grid, a vertex or a crease within the reach the canvas gives.
 */
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import {
  cpLineSelectionMoveAnchorPoints,
  translateCpLineSegments,
} from '../../lib/creasePatternClipboard';
import {
  nearestCpJunctionTarget,
  nearestCpSnapTarget,
  nearestCpSnapTargetOfAnchors,
  nearestOrieditaDrawPointTarget,
  type CpModelBounds,
  type CpSnapTarget,
  type OristudioCpViewportOptions,
} from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { snapsToCreaseCrossings } from '../tools/predicates';

/** The pattern without the selected creases, or null while none are: what a dragged selection snaps to. */
export function selectionMoveSnapSurroundings(
  editableCp: OristudioCpDocumentSnapshot | null,
  selectedLines: readonly number[]
): OristudioCpDocumentSnapshot | null {
  if (!editableCp || selectedLines.length === 0) return null;
  const selectedLineIds = new Set(selectedLines);
  return {
    ...editableCp,
    crease_pattern: {
      ...editableCp.crease_pattern,
      line_segments: editableCp.crease_pattern.line_segments.filter(
        (_line, index) => !selectedLineIds.has(index + 1)
      ),
    },
  };
}

// Snap a move-drag delta to grid/vertices/lines for the WebGL surface. The
// caller supplies the tolerance in model units (from its own camera) so the
// snap radius stays a fixed screen distance. Mirrors the SVG snap in
// updateSelectionMovePreview, but returns the adjusted delta instead of
// driving SVG preview state.
export function snapSelectionMove(
  selectionMoveSnapDocument: OristudioCpDocumentSnapshot | null,
  selectedEditableCpLines: readonly OristudioCpLineSegment[],
  rawDelta: Point,
  editableCpBounds: CpModelBounds,
  oristudioCpViewport: OristudioCpViewportOptions,
  toleranceModel: number
): { delta: Point; snapLabel: string | null } {
  const snappingEnabled =
    oristudioCpViewport.snapToGrid ||
    oristudioCpViewport.snapToVertices ||
    oristudioCpViewport.snapToLines;
  if (!snappingEnabled || !selectionMoveSnapDocument) {
    return { delta: rawDelta, snapLabel: null };
  }
  const translated = translateCpLineSegments(selectedEditableCpLines, rawDelta);
  const best = nearestCpSnapTargetOfAnchors(
    selectionMoveSnapDocument,
    cpLineSelectionMoveAnchorPoints(translated, 0),
    editableCpBounds,
    oristudioCpViewport,
    toleranceModel
  );
  if (!best) return { delta: rawDelta, snapLabel: null };
  return {
    delta: {
      x: rawDelta.x + best.target.point.x - best.anchor.x,
      y: rawDelta.y + best.target.point.y - best.anchor.y,
    },
    snapLabel: best.target.label,
  };
}

// WebGL draw tools: snap a raw model draw point to nearby geometry (the surface
// supplies its camera-derived tolerance), mirroring resolveEditableDrawPoint.
export function snapDrawPoint(
  editableCp: OristudioCpDocumentSnapshot | null,
  rawPoint: Point,
  editableCpBounds: CpModelBounds,
  oristudioCpViewport: OristudioCpViewportOptions,
  toleranceModel: number,
  operationId: OristudioCpOperationId | undefined
): { point: Point; snapped: boolean; kind?: CpSnapTarget['kind'] } {
  if (!editableCp) return { point: rawPoint, snapped: false };
  // Insert vertex also snaps to crease crossings; every other tool keeps
  // Oriedita's point snap exactly. See `snapsToCreaseCrossings`.
  const nearestTarget = snapsToCreaseCrossings(operationId)
    ? nearestCpJunctionTarget
    : nearestOrieditaDrawPointTarget;
  const target = nearestTarget(
    editableCp,
    rawPoint,
    editableCpBounds,
    oristudioCpViewport,
    toleranceModel
  );
  // Report whether the point locked onto a grid point / vertex, so a restricted
  // draw can reject a start/end that doesn't snap — and *what* it locked onto, so
  // the measure tool can say whether an endpoint is a real vertex or a free point.
  return { point: target?.point ?? rawPoint, snapped: target !== null, kind: target?.kind };
}

// Crease steps: snap the point onto the nearest crease (forcing line/vertex
// snapping) so the kernel resolves that crease from the point.
export function snapDrawPointToCrease(
  editableCp: OristudioCpDocumentSnapshot | null,
  rawPoint: Point,
  editableCpBounds: CpModelBounds,
  oristudioCpViewport: OristudioCpViewportOptions,
  toleranceModel: number
): { point: Point; snappedToVertex: boolean } {
  if (!editableCp) return { point: rawPoint, snappedToVertex: false };
  const target = nearestCpSnapTarget(
    editableCp,
    rawPoint,
    editableCpBounds,
    { ...oristudioCpViewport, snapToLines: true, snapToVertices: true },
    toleranceModel
  );
  // Report whether we snapped to a crease *junction* (a vertex where multiple
  // creases meet). The surface highlights the single line under any other snap
  // (line interior, or a grid point that lies on a line) but suppresses the
  // highlight at a junction, where which crease is meant is ambiguous.
  return { point: target?.point ?? rawPoint, snappedToVertex: target?.kind === 'vertex' };
}

// "First click decides" classifier for the dual-mode tools (Mirror Line, Square
// Bisector). A crease's nearest point is its *perpendicular foot*, which sits
// essentially on top of its own endpoint — so comparing that foot-distance against
// the vertex distance lets a crease shadow its own vertex almost everywhere around
// it, making vertices near-impossible to grab. So a *vertex* within a tight grab
// radius wins outright (the same point-first rule `hitTest` uses for selection),
// and only when no vertex is that close do we fall back to the grid-vs-line contest:
// there the nearest snappable point (vertices + grid points, per the snapping
// setting) wins ties and a line only wins when *strictly* closer, which keeps a
// bare mid-crease click a line and lets a grid point on a crease read as a point.
export function firstPickKind(
  editableCp: OristudioCpDocumentSnapshot | null,
  rawPoint: Point,
  editableCpBounds: CpModelBounds,
  oristudioCpViewport: OristudioCpViewportOptions,
  toleranceModel: number,
  pointPriorityModel: number
): 'point' | 'line' {
  if (!editableCp) return 'point';
  // A crease endpoint / paper corner / bare point within the tight radius wins
  // outright — grid points are excluded here so a click near a grid point on a
  // crease still falls through to the line contest below.
  const vertex = nearestOrieditaDrawPointTarget(
    editableCp,
    rawPoint,
    editableCpBounds,
    { ...oristudioCpViewport, snapToVertices: true, snapToGrid: false },
    pointPriorityModel
  );
  if (vertex && vertex.distance <= pointPriorityModel) return 'point';
  const point = nearestOrieditaDrawPointTarget(
    editableCp,
    rawPoint,
    editableCpBounds,
    { ...oristudioCpViewport, snapToVertices: true },
    toleranceModel
  );
  const line = nearestCpSnapTarget(
    editableCp,
    rawPoint,
    editableCpBounds,
    { ...oristudioCpViewport, snapToLines: true, snapToVertices: false, snapToGrid: false },
    toleranceModel
  );
  if (line?.kind === 'line' && (!point || line.distance < point.distance)) return 'line';
  return 'point';
}
