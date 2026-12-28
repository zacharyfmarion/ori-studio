import type { OristudioCpLineSegment } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { distanceToSegment } from '../picking/lineHitIndex';

/**
 * Segment count for a preview circle of model radius `r`: scales with the
 * circumference (larger circles get more sides) with a high floor/cap, so the
 * preview reads as a smooth circle rather than a faceted polygon even zoomed in.
 */
function cpCircleRingSideCount(r: number): number {
  return Math.min(512, Math.max(128, Math.round(Math.abs(r) * 6)));
}

/** Approximate a circle (model coords) as ring segments, for the WebGL preview. */
export function cpCircleRingSegments(
  x: number,
  y: number,
  r: number,
  sides = cpCircleRingSideCount(r)
): { a: Point; b: Point }[] {
  const out: { a: Point; b: Point }[] = [];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    out.push({
      a: { x: x + Math.cos(a0) * r, y: y + Math.sin(a0) * r },
      b: { x: x + Math.cos(a1) * r, y: y + Math.sin(a1) * r },
    });
  }
  return out;
}

/**
 * Existing creases the *active* end of a previewed crease lands on: for each
 * endpoint of the kernel preview geometry that is not one of the already-placed
 * points (`anchors`), the single crease it lies on (skipping junctions, where more
 * than one crease meets and which is meant would be ambiguous). This lets the
 * surface highlight a crease the new line snaps to even when the cursor point is
 * constrained off it — e.g. angle-restricted draw ending at an intersection, which
 * the point-under-cursor highlight can't see — without lighting up (and pinning) a
 * crease that merely happens to pass through a fixed anchor. Matches the vertex
 * rule of the live snap highlight: a lone crease lights up, a junction does not.
 */
export function cpCreasesUnderPreviewEndpoints(
  previewSegments: readonly { a: Point; b: Point }[],
  anchors: readonly Point[],
  lineSegments: readonly OristudioCpLineSegment[],
  eps: number
): { a: Point; b: Point }[] {
  const nearAnchor = (p: Point) => anchors.some((a) => Math.hypot(p.x - a.x, p.y - a.y) <= eps);
  const endpoints: Point[] = [];
  for (const s of previewSegments) {
    if (!nearAnchor(s.a)) endpoints.push(s.a);
    if (!nearAnchor(s.b)) endpoints.push(s.b);
  }
  const found = new Set<number>();
  for (const p of endpoints) {
    let onlyHit = -1;
    let count = 0;
    for (let i = 0; i < lineSegments.length && count < 2; i += 1) {
      const seg = lineSegments[i];
      if (distanceToSegment(p.x, p.y, seg.a, seg.b) <= eps) {
        count += 1;
        onlyHit = i;
      }
    }
    if (count === 1) found.add(onlyHit);
  }
  return [...found].map((i) => ({ a: lineSegments[i].a, b: lineSegments[i].b }));
}
