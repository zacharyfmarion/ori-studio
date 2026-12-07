/** Visible stretches of a material segment on a particular face, in the folded pane. */
import type { Point } from '../../../lib/geometry';
import type { SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldPlacedMap } from './foldPlacedMap';
import { foldSeenRuns } from './foldSeenRuns';

/** A face's outline where the frame drew it, in the pane's frame, convex: `turn` its winding (1 counterclockwise, -1 clockwise). */
interface DrawnOutline {
  face: number;
  ring: readonly Point[];
  turn: number;
  /** Its bounds: min x, min y, max x, max y. */
  box: readonly [number, number, number, number];
}

/** Cache the projected face outlines for all segments drawn on this camera frame. */
const outlinesByMap = new WeakMap<FoldPlacedMap, readonly DrawnOutline[]>();

/**
 * Every face's outline where the frame drew it. A face drawn edge on covers
 * no width, and one partly behind the eye is not drawn whole: neither has
 * an outline here, and only the even samples meet them.
 */
function drawnOutlines(map: FoldPlacedMap): readonly DrawnOutline[] {
  const kept = outlinesByMap.get(map);
  if (kept) return kept;
  const outlines: DrawnOutline[] = [];
  for (let plane = 0; plane < map.planes; plane += 1) {
    for (const face of map.planeFaces(plane)) {
      const corners = map.faceRing(face);
      const ring = corners
        .map((corner) => map.sheetOn(face, corner))
        .filter((drawn): drawn is Point => drawn !== null);
      if (ring.length < 3 || ring.length !== corners.length) continue;
      let twice = 0;
      ring.forEach((p, k) => {
        const q = ring[(k + 1) % ring.length]!;
        twice += p.x * q.y - q.x * p.y;
      });
      if (!(Math.abs(twice) > 0)) continue;
      const xs = ring.map((p) => p.x);
      const ys = ring.map((p) => p.y);
      outlines.push({
        face,
        ring,
        turn: Math.sign(twice),
        box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      });
    }
  }
  outlinesByMap.set(map, outlines);
  return outlines;
}

/**
 * Where the line through `from` along `(dx, dy)` runs inside a convex
 * outline, as parameters along it (`from` at 0, `from + (dx, dy)` at 1);
 * null where it misses it.
 */
function spanInside(
  from: Point,
  dx: number,
  dy: number,
  { ring, turn }: DrawnOutline
): [number, number] | null {
  let lo = -Infinity;
  let hi = Infinity;
  for (let k = 0; k < ring.length; k += 1) {
    const a = ring[k]!;
    const b = ring[(k + 1) % ring.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    // Inside an edge, its side of the outline: turn · cross(edge, point − a) ≥ 0, along the line `start + s · across`.
    const start = turn * (ex * (from.y - a.y) - ey * (from.x - a.x));
    const across = turn * (ex * dy - ey * dx);
    if (across === 0) {
      if (start < 0) return null;
      continue;
    }
    const s = -start / across;
    if (across > 0) lo = Math.max(lo, s);
    else hi = Math.min(hi, s);
    if (lo >= hi) return null;
  }
  return [lo, hi];
}

/**
 * Where, along the stretch `at(0) → at(1)` of `face` (sheet points), the
 * outline of another face as drawn crosses it, as parameters along the
 * stretch: the only places where what covers it can change (in the camera's projection). Found on the pane, where the outlines are drawn, and taken back to
 * the sheet through the perspective along the stretch: its middle as drawn
 * says how much deeper one end is than the other.
 */
function coverBreaks(map: FoldPlacedMap, face: number, at: (t: number) => SheetPoint): number[] {
  const p = map.sheetOn(face, at(0));
  const q = map.sheetOn(face, at(1));
  const middle = map.sheetOn(face, at(0.5));
  if (!p || !q || !middle) return [];
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const length2 = dx * dx + dy * dy;
  if (!(length2 > 0)) return [];
  // A point `t` of the way along the stretch on the sheet is drawn `s` of the way along it, for `depth` the depth of
  // its end (t = 1) over that of its start: s = t · depth / (1 − t + t · depth), so its middle is drawn at depth / (1 + depth).
  const drawnMiddle = ((middle.x - p.x) * dx + (middle.y - p.y) * dy) / length2;
  const depth = drawnMiddle > 0 && drawnMiddle < 1 ? drawnMiddle / (1 - drawnMiddle) : 1;
  const onSheet = (s: number) => s / (s + depth * (1 - s));
  const [x0, x1] = dx < 0 ? [q.x, p.x] : [p.x, q.x];
  const [y0, y1] = dy < 0 ? [q.y, p.y] : [p.y, q.y];
  const breaks: number[] = [];
  for (const outline of drawnOutlines(map)) {
    const [minX, minY, maxX, maxY] = outline.box;
    if (outline.face === face || minX > x1 || maxX < x0 || minY > y1 || maxY < y0) continue;
    const span = spanInside(p, dx, dy, outline);
    if (!span) continue;
    for (const s of span) if (s > 0 && s < 1) breaks.push(onSheet(s));
  }
  return breaks;
}

/** Clip a finite segment to the parts of this face the current camera can see. */
export function foldPlacedVisibleSegment(
  map: FoldPlacedMap,
  face: number,
  a: Point,
  b: Point
): [Point, Point][] {
  const at = (t: number): SheetPoint => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
  const strokes: [Point, Point][] = [];
  for (const [from, to] of foldSeenRuns(
    (t) => map.visibleOn(face, at(t)),
    0,
    1,
    coverBreaks(map, face, at)
  )) {
    const p = map.sheetOn(face, at(from));
    const q = map.sheetOn(face, at(to));
    if (p && q) strokes.push([p, q]);
  }
  return strokes;
}
