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
  document: OristudioCpDocumentSnapshot | null,
  selectedLines: readonly number[]
): OristudioCpDocumentSnapshot | null {
  if (!document || selectedLines.length === 0) return null;
  const selectedLineIds = new Set(selectedLines);
  return {
    ...document,
    crease_pattern: {
      ...document.crease_pattern,
      line_segments: document.crease_pattern.line_segments.filter(
        (_line, index) => !selectedLineIds.has(index + 1)
      ),
    },
  };
}

/**
 * A selection's drag, moved so that whichever of its anchors is nearest lands on
 * the grid, a vertex or a crease of `surroundings`. The tolerance is in model units,
 * from the canvas's camera, so the reach stays a fixed distance on screen.
 */
export function snapSelectionMove(
  surroundings: OristudioCpDocumentSnapshot | null,
  selectedLines: readonly OristudioCpLineSegment[],
  rawDelta: Point,
  bounds: CpModelBounds,
  viewport: OristudioCpViewportOptions,
  toleranceModel: number
): { delta: Point; snapLabel: string | null } {
  const snappingEnabled = viewport.snapToGrid || viewport.snapToVertices || viewport.snapToLines;
  if (!snappingEnabled || !surroundings) {
    return { delta: rawDelta, snapLabel: null };
  }
  const translated = translateCpLineSegments(selectedLines, rawDelta);
  const best = nearestCpSnapTargetOfAnchors(
    surroundings,
    cpLineSelectionMoveAnchorPoints(translated, 0),
    bounds,
    viewport,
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

/** Where a tool that draws puts a point. */
export function snapDrawPoint(
  document: OristudioCpDocumentSnapshot | null,
  rawPoint: Point,
  bounds: CpModelBounds,
  viewport: OristudioCpViewportOptions,
  toleranceModel: number,
  operationId: OristudioCpOperationId | undefined
): { point: Point; snapped: boolean; kind?: CpSnapTarget['kind'] } {
  if (!document) return { point: rawPoint, snapped: false };
  // A crossing nothing is cut at is as good as a vertex to a tool that puts a
  // point. See `snapsToCreaseCrossings`.
  const nearestTarget = snapsToCreaseCrossings(operationId)
    ? nearestCpJunctionTarget
    : nearestOrieditaDrawPointTarget;
  const target = nearestTarget(document, rawPoint, bounds, viewport, toleranceModel);
  // Report whether the point locked onto a grid point / vertex, so a restricted
  // draw can reject a start/end that doesn't snap — and *what* it locked onto, so
  // the measure tool can say whether an endpoint is a real vertex or a free point.
  return { point: target?.point ?? rawPoint, snapped: target !== null, kind: target?.kind };
}

/**
 * Crease steps: snap the point onto the nearest crease (forcing line/vertex
 * snapping) so the kernel resolves that crease from the point.
 */
export function snapDrawPointToCrease(
  document: OristudioCpDocumentSnapshot | null,
  rawPoint: Point,
  bounds: CpModelBounds,
  viewport: OristudioCpViewportOptions,
  toleranceModel: number
): { point: Point; snappedToVertex: boolean } {
  if (!document) return { point: rawPoint, snappedToVertex: false };
  const target = nearestCpSnapTarget(
    document,
    rawPoint,
    bounds,
    { ...viewport, snapToLines: true, snapToVertices: true },
    toleranceModel
  );
  // Report whether we snapped to a crease *junction* (a vertex where multiple
  // creases meet). The surface highlights the single line under any other snap
  // (line interior, or a grid point that lies on a line) but suppresses the
  // highlight at a junction, where which crease is meant is ambiguous.
  return { point: target?.point ?? rawPoint, snappedToVertex: target?.kind === 'vertex' };
}

/**
 * "First click decides" classifier for the dual-mode tools (Mirror Line, Square
 * Bisector). A crease's nearest point is its *perpendicular foot*, which sits
 * essentially on top of its own endpoint — so comparing that foot-distance against
 * the vertex distance lets a crease shadow its own vertex almost everywhere around
 * it, making vertices near-impossible to grab. So a *vertex* within a tight grab
 * radius wins outright (the same point-first rule `hitTest` uses for selection),
 * and only when no vertex is that close do we fall back to the grid-vs-line contest:
 * there the nearest snappable point (vertices + grid points, per the snapping
 * setting) wins ties and a line only wins when *strictly* closer, which keeps a
 * bare mid-crease click a line and lets a grid point on a crease read as a point.
 */
export function firstPickKind(
  document: OristudioCpDocumentSnapshot | null,
  rawPoint: Point,
  bounds: CpModelBounds,
  viewport: OristudioCpViewportOptions,
  toleranceModel: number,
  pointPriorityModel: number
): 'point' | 'line' {
  if (!document) return 'point';
  // A crossing with no vertex counts while the click can snap to it. With that
  // off it would put a point beside the crossing instead of picking the crease.
  const nearestPointTarget = viewport.snapToVertices
    ? nearestCpJunctionTarget
    : nearestOrieditaDrawPointTarget;
  // A crease endpoint / crossing / paper corner / bare point within the tight
  // radius wins outright — grid points are excluded here so a click near a grid
  // point on a crease still falls through to the line contest below.
  const vertex = nearestPointTarget(
    document,
    rawPoint,
    bounds,
    { ...viewport, snapToVertices: true, snapToGrid: false },
    pointPriorityModel
  );
  if (vertex && vertex.distance <= pointPriorityModel) return 'point';
  const point = nearestPointTarget(
    document,
    rawPoint,
    bounds,
    { ...viewport, snapToVertices: true },
    toleranceModel
  );
  const line = nearestCpSnapTarget(
    document,
    rawPoint,
    bounds,
    { ...viewport, snapToLines: true, snapToVertices: false, snapToGrid: false },
    toleranceModel
  );
  if (line?.kind === 'line' && (!point || line.distance < point.distance)) return 'line';
  return 'point';
}
