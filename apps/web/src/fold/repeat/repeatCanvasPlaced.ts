/**
 * What Repeat draws on a 3D state's picture (`implementation-plans/fold-3d-repeat.md`
 * §6, R14), through the map of the frame on screen (`FoldPlacedMap`), in the
 * pane's frame, where the folded pane's overlay draws a tool's strokes:
 *
 * - **An axis on the paper, face by face**: its stretch across each face's
 *   outline on the sheet, less what nearer paper covers (`foldSeenRuns`, the
 *   rule a plane's landmark lines keep), each stretch placed where the frame
 *   drew that face (`sheetOn`), so it lies on the spread layers as drawn. A
 *   face is flat and the camera keeps straight lines straight, so a stretch
 *   is one stroke. Only what the eye sees, where the flat pane draws an axis
 *   through the flaps above it: in 3D a hidden stretch would land on
 *   unrelated paper in front of it, a wall's inside seen from outside. So
 *   the stretch is sampled between every two places where another face's
 *   outline, as drawn, crosses it (`coverBreaks`): paper does not pass
 *   through paper, so what covers it changes only there, and a flap in
 *   front narrower than the landmarks' sampling gap is left out too.
 * - **The axis under the pointer**, read off those strokes in the pane's
 *   frame: perspective scales sheet distances, so a radius in sheet units
 *   would reach further on the screen over near paper than over far. It is
 *   the axis drawn nearest the pointer, so what lights is what the eye sees
 *   there.
 * - **A line drawn that is no axis**: a line of the first pick's plane, drawn
 *   cell by cell on the face the eye sees there (`foldPlacedLocatedLines`, the
 *   located line's rule).
 *
 * An axis's strokes, and the faces' outlines as drawn, are worked out once
 * per map, which is built once per settled frame (`useFoldPlacedPicking`):
 * the overlay, made anew as the axis under the pointer changes, and the
 * hover, asked on every move, read the same strokes.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import {
  chordOfConvex,
  nearestOnSegment,
  pointOnLine,
  toPoint,
} from '../canvas/foldCanvasGeometry';
import type { FoldPickIndex } from '../canvas/foldPicking';
import type { FoldPlacedMap } from '../canvas/placed/foldPlacedMap';
import { foldPlacedLocatedLines } from '../canvas/placed/foldPlacedOverlays';
import { foldSeenRuns } from '../canvas/placed/foldSeenRuns';
import type { FoldModelLine, SheetPoint } from '../document/foldSequenceDocument';

/**
 * A corner this near an axis, in sheet units, is on it: a face's outline is
 * read through the payload's frame, with its roundoff, and an axis along a
 * crease lies on the faces either side of it (the map's own `ON_FACE`).
 */
const ON_OUTLINE = 1e-7;

type Stroke = readonly [Point, Point];

/** Each map's axes, by line: built at a settled frame, they hold while it does. */
const strokesByMap = new WeakMap<FoldPlacedMap, Map<string, readonly Stroke[]>>();

const lineKey = ({ n, d }: FoldModelLine) => `${n[0]},${n[1]},${d}`;

/** A face's outline where the frame drew it, in the pane's frame, convex: `turn` its winding (1 counterclockwise, -1 clockwise). */
interface DrawnOutline {
  face: number;
  ring: readonly Point[];
  turn: number;
  /** Its bounds: min x, min y, max x, max y. */
  box: readonly [number, number, number, number];
}

/** Each map's faces as drawn, worked out once with its first axis. */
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
 * stretch: the only places where what covers it can change (see the module
 * notes). Found on the pane, where the outlines are drawn, and taken back to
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

/** The stretches of `line` across one face that the eye sees, in the pane's frame. */
function seenOnFace(map: FoldPlacedMap, face: number, line: FoldModelLine): Stroke[] {
  const ring = map.faceRing(face).map(toPoint);
  const chord = ring.length > 2 ? chordOfConvex(ring, line, ON_OUTLINE) : null;
  if (!chord) return [];
  const a = pointOnLine(line, chord[0]);
  const b = pointOnLine(line, chord[1]);
  const at = (t: number): SheetPoint => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
  const strokes: Stroke[] = [];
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

/**
 * An axis on a 3D state's paper as the frame on screen draws it: a stroke per
 * stretch of a face the eye sees it on, in the pane's frame (see the module
 * notes). Empty where it crosses no paper the eye sees.
 */
export function repeatAxisLinesPlaced(map: FoldPlacedMap, line: FoldModelLine): readonly Stroke[] {
  let byLine = strokesByMap.get(map);
  if (!byLine) {
    byLine = new Map();
    strokesByMap.set(map, byLine);
  }
  const key = lineKey(line);
  const kept = byLine.get(key);
  if (kept) return kept;
  const strokes: Stroke[] = [];
  for (let plane = 0; plane < map.planes; plane += 1) {
    for (const face of map.planeFaces(plane)) strokes.push(...seenOnFace(map, face, line));
  }
  byLine.set(key, strokes);
  return strokes;
}

/**
 * The axis under a point of the 3D pane (`at`, in the pane's frame), within
 * `radius` of it in the pane's frame; -1 for none. The axis drawn nearest the
 * point (`repeatAxisLinesPlaced`), among those `offered`: only an axis drawn
 * under the pointer is ever there. Before the frame on screen settles there
 * is no map to read, and no axis drawn (`FoldRepeatTool.axisAt`).
 */
export function repeatAxisAtPlaced(
  map: FoldPlacedMap,
  axes: readonly FoldModelLine[],
  at: Point,
  radius: number,
  offered: (k: number) => boolean = () => true
): number {
  let best = -1;
  let nearest = radius;
  for (const [k, line] of axes.entries()) {
    if (!offered(k)) continue;
    for (const [a, b] of repeatAxisLinesPlaced(map, line)) {
      const on = nearestOnSegment(at, a, b);
      const d = Math.hypot(at.x - on.x, at.y - on.y);
      if (d <= nearest) [best, nearest] = [k, d];
    }
  }
  return best;
}

/**
 * A line drawn on the 3D pane that is no axis, on the paper as drawn: `drawn`
 * is in the frame of the plane its picks were made on, whose index `index`
 * is, and is drawn cell by cell on the face the eye sees there. Empty off the
 * paper, and without that plane's index.
 */
export function repeatDrawnLinePlaced(
  index: FoldPickIndex | null,
  map: FoldPlacedMap,
  drawn: FoldModelLine
): Stroke[] {
  return index?.placed ? (foldPlacedLocatedLines(index, map, drawn) ?? []) : [];
}
