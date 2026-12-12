/**
 * Where an end of a new crease snaps while Collapse draws one
 * (`implementation-plans/fold-collapse-new-creases.md`, "Drawing a new
 * crease"), with Snap to points on:
 *
 * - **A point first**: a piece's end or a crossing (pieces are cut at every
 *   crossing, so these are their ends, new lines' included), a piece's
 *   midpoint, or a corner of the paper. The nearest within the point reach
 *   wins, as with Fold's Free line; an end listed before a midpoint before a
 *   corner where two lie in one place.
 * - **Failing those, the nearest point on a line**: a piece (a crease, a
 *   crease mark, a new line) or the paper's edge. On the folded pane, a
 *   flap's sides too, raw or folded: a line through all layers has to be able
 *   to end exactly on one, or it creases the paper beyond.
 * - **Otherwise, or with a free point asked for** (Option, or Free point on
 *   touch), where the pointer is, on the paper or off it: a line is clipped
 *   to the paper.
 *
 * The targets come from Collapse's own pieces, never the worker's pick index,
 * which is null while a preview lands. On the folded pane only what the
 * viewer sees is a target: visible images, and each side of a face only where
 * that face is on top beside it — a flap lying across the middle of an edge
 * hides that part of it, not the rest.
 *
 * Pure: no React, no store, no engine.
 */
import { LineHitIndex } from '../../cp-workspace/picking/lineHitIndex';
import type { Point } from '../../lib/geometry';
import { nearestOnSegment, toPoint } from '../canvas/foldCanvasGeometry';
import type { FoldHitRadii, FoldPaneId } from '../canvas/foldPicking';
import { collapseFacesOf, type CollapseFaces } from './creaseCollapseFaces';
import type { FoldCollapsePieceIndex } from './creaseCollapsePieces';
import { SAME } from './creaseCollapseStretches';

/** One pane's targets. */
export interface FoldCollapseSnapPane {
  points: readonly Point[];
  lines: readonly (readonly [Point, Point])[];
  pointHits: LineHitIndex;
  lineHits: LineHitIndex;
}

/** Both panes' targets, built once per piece index. */
export interface FoldCollapseSnapTargets {
  folded: FoldCollapseSnapPane;
  creasePattern: FoldCollapseSnapPane;
}

/** Where an end goes, in the pane's frame, and what it snapped to. */
export interface FoldCollapseSnap {
  at: Point;
  kind: 'point' | 'line' | 'free';
  /** The line it snapped onto, for `line`. */
  segment: readonly [Point, Point] | null;
}

/** A pane's targets from its points, best first, and its lines. */
function paneOf(
  ranked: readonly (readonly Point[])[],
  lines: readonly (readonly [Point, Point])[]
): FoldCollapseSnapPane {
  // One target per place, the best rank's: a point listed again lower down is the same point.
  const seen = new Set<string>();
  const points: Point[] = [];
  for (const rank of ranked) {
    for (const p of rank) {
      const key = `${p.x.toFixed(9)},${p.y.toFixed(9)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      points.push(p);
    }
  }
  return {
    points,
    lines,
    pointHits: new LineHitIndex(points.map((p, k) => ({ id: k + 1, a: p, b: p }))),
    lineHits: new LineHitIndex(lines.map(([a, b], k) => ({ id: k + 1, a, b }))),
  };
}

const middleOf = ([a, b]: readonly [Point, Point]): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/** The crease pattern's targets: every piece, and the paper's edge and corners. */
function creasePatternTargets(index: FoldCollapsePieceIndex): FoldCollapseSnapPane {
  const pieces = index.pieces.map(
    (piece) => [toPoint(piece.sheet[0]), toPoint(piece.sheet[1])] as const
  );
  const edges = index.borders.map(([a, b]) => [toPoint(a), toPoint(b)] as const);
  return paneOf([pieces.flat(), pieces.map(middleOf), edges.flat()], [...pieces, ...edges]);
}

const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) <= SAME;
const onSegment = ([a, b]: readonly [Point, Point], p: Point) => near(nearestOnSegment(p, a, b), p);

/**
 * The parts of the faces' raw and folded sides the viewer sees, and the
 * corners of the paper among their ends. Read off the scene's cells: a side
 * of a cell along a side of the face on top of it is that face's side, seen
 * from the paper it bounds.
 */
function visibleSides(faces: CollapseFaces) {
  const sides: (readonly [Point, Point])[] = [];
  const corners: Point[] = [];
  for (const cell of faces.stacks.cells) {
    const top = cell.stack[0];
    const face = top === undefined ? null : faces.faces[top];
    if (!face) continue;
    const ring = cell.polygon;
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (near(a, b)) continue;
      const edge = face.edges.find(
        (each) => each.kind !== 'flat' && onSegment(each.scene, a) && onSegment(each.scene, b)
      );
      if (!edge) continue;
      sides.push([a, b]);
      if (edge.kind !== 'border') continue;
      // Only a real corner: an end of the edge, not where a cell boundary cuts it.
      for (const end of [a, b]) {
        if (edge.scene.some((corner) => near(corner, end))) corners.push(end);
      }
    }
  }
  return { sides, corners };
}

/** The folded pane's targets: the visible images of the pieces, and the faces' sides where seen. */
function foldedTargets(index: FoldCollapsePieceIndex): FoldCollapseSnapPane {
  const images = index.images.flatMap((image) => (image.visible ? [image.scene] : []));
  const { sides, corners } = visibleSides(collapseFacesOf(index.shown));
  return paneOf([images.flat(), images.map(middleOf), corners], [...images, ...sides]);
}

/** Both panes' snap targets for a piece index (see the module docs). */
export function collapseSnapTargets(index: FoldCollapsePieceIndex): FoldCollapseSnapTargets {
  return { folded: foldedTargets(index), creasePattern: creasePatternTargets(index) };
}

/**
 * Where an end placed at `at` on `pane` (the pane's frame) goes: the nearest
 * point within `radii.point`, else the nearest point on a line within
 * `radii.line`, else `at` itself — at once when `free`.
 */
export function collapseSnap(
  targets: FoldCollapseSnapTargets,
  pane: FoldPaneId,
  at: Point,
  radii: FoldHitRadii,
  free: boolean
): FoldCollapseSnap {
  if (free) return { at, kind: 'free', segment: null };
  const own = pane === 'folded' ? targets.folded : targets.creasePattern;
  const point = own.points[own.pointHits.query(at.x, at.y, radii.point) - 1];
  if (point) return { at: point, kind: 'point', segment: null };
  const line = own.lines[own.lineHits.query(at.x, at.y, radii.line) - 1];
  if (line) return { at: nearestOnSegment(at, line[0], line[1]), kind: 'line', segment: line };
  return { at, kind: 'free', segment: null };
}
