/**
 * A one-way arc arrow drawn going under the paper (Behind: Hidden), measured
 * as its drawing paints it, for the tests of where a tuck's head goes under:
 * the head the painter lays (`tuckedOneWayArrow`), where its stroke goes under
 * (the start of its last stretch behind), and the rings the head is clipped
 * by, all in the drawing's units.
 */
import { HOOK_INK_MM } from '../../lib/stepDiagram/hookedArrowGeometry';
import {
  arcEndPoint,
  arcExtent,
  oneWayArrowDrawn,
  type Arrowhead,
  type SvgPoint,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { shareGoingUnder, tuckedOneWayArrow } from '../../lib/stepDiagram/tuckedArrowGeometry';
import type { AnnotationDrawing } from './annotationPrimitives';

export interface TuckedArcHead {
  head: Arrowhead;
  /** Where its stroke goes under, which the head's point is laid past. */
  goesUnder: SvgPoint;
  /** The rings its head is clipped by. */
  cover: SvgPoint[][];
  /** A millimetre as it prints, in the drawing's units. */
  mm: number;
}

/** The first mark of a drawing, a one-way arc arrow whose head is tucked under the paper; null for any other. */
export function tuckedArcHead(drawing: AnnotationDrawing): TuckedArcHead | null {
  const primitive = drawing.primitives[0];
  if (primitive?.kind !== 'one-way-arrow' || !primitive.leftOut) return null;
  const { project, marks } = drawing.context;
  const { out, hidden } = primitive;
  const constant = primitive.constantHead === true;
  const share = shareGoingUnder(hidden);
  if (!hidden || share === null) return null;
  const left = tuckedOneWayArrow(
    out,
    oneWayArrowDrawn(out, project, marks, constant),
    project,
    hidden,
    primitive.headCover,
    constant
  );
  if (!left) return null;
  const turned = share * arcExtent(out) * (out.ccw ? 1 : -1);
  return {
    head: left.head,
    goesUnder: project(arcEndPoint({ ...out, to: out.from + turned })),
    cover: (primitive.headCover ?? []).map((ring) => ring.map((point) => project(point))),
    mm: project.ink / HOOK_INK_MM,
  };
}

/** Whether a point is inside a ring (even-odd). */
function insideRing({ x, y }: SvgPoint, ring: readonly SvgPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [a, b] = [ring[i]!, ring[j]!];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Whether a point is under any of the rings. */
export function underAny(point: SvgPoint, rings: readonly (readonly SvgPoint[])[]): boolean {
  return rings.some((ring) => insideRing(point, ring));
}

/**
 * The share of a head under none of the rings — what of it shows — sampled on
 * a grid over its outline: its tip, a barb, its notch and the other barb.
 */
export function shareShown(head: Arrowhead, rings: readonly (readonly SvgPoint[])[]): number {
  const outline = [head.tip, head.barbs[0], head.notch, head.barbs[1]];
  const xs = outline.map((point) => point.x);
  const ys = outline.map((point) => point.y);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const steps = 200;
  let inHead = 0;
  let shown = 0;
  for (let i = 0; i <= steps; i += 1) {
    for (let j = 0; j <= steps; j += 1) {
      const point = {
        x: minX + ((maxX - minX) * i) / steps,
        y: minY + ((maxY - minY) * j) / steps,
      };
      if (!insideRing(point, outline)) continue;
      inHead += 1;
      if (!underAny(point, rings)) shown += 1;
    }
  }
  return inHead > 0 ? shown / inHead : 0;
}

/** How far a point is from the nearest edge of any of the rings. */
export function distanceToEdge(point: SvgPoint, rings: readonly (readonly SvgPoint[])[]): number {
  let nearest = Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      nearest = Math.min(nearest, distanceToSegment(point, ring[i]!, ring[(i + 1) % ring.length]!));
    }
  }
  return nearest;
}

function distanceToSegment(point: SvgPoint, a: SvgPoint, b: SvgPoint): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const squared = dx * dx + dy * dy;
  const t =
    squared > 0
      ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared))
      : 0;
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}
