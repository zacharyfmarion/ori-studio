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
 *   unrelated paper in front of it, a wall's inside seen from outside.
 * - **The axis under the pointer**, read off those strokes in the pane's
 *   frame: perspective scales sheet distances, so a radius in sheet units
 *   would reach further on the screen over near paper than over far. It is
 *   the axis drawn nearest the pointer, so what lights is what the eye sees
 *   there.
 * - **A line drawn that is no axis**: a line of the first pick's plane, drawn
 *   cell by cell on the face the eye sees there (`foldPlacedLocatedLines`, the
 *   located line's rule).
 *
 * An axis's strokes are worked out once per map, which is built once per
 * settled frame (`useFoldPlacedPicking`): the overlay, made anew as the axis
 * under the pointer changes, and the hover, asked on every move, read the
 * same strokes.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import { chordOfConvex, nearestOnSegment, pointOnLine, toPoint } from '../canvas/foldCanvasGeometry';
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

/** The stretches of `line` across one face that the eye sees, in the pane's frame. */
function seenOnFace(map: FoldPlacedMap, face: number, line: FoldModelLine): Stroke[] {
  const ring = map.faceRing(face).map(toPoint);
  const chord = ring.length > 2 ? chordOfConvex(ring, line, ON_OUTLINE) : null;
  if (!chord) return [];
  const a = pointOnLine(line, chord[0]);
  const b = pointOnLine(line, chord[1]);
  const at = (t: number): SheetPoint => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
  const strokes: Stroke[] = [];
  for (const [from, to] of foldSeenRuns((t) => map.visibleOn(face, at(t)), 0, 1)) {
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
 * point (`repeatAxisLinesPlaced`), among those `offered`.
 *
 * With no map — the picture shown not read yet — the axis `hovered`: hovering
 * an axis puts its own preview on the pane, and the pointer, which has not
 * moved, is asked again before that picture can be read. Answering nothing
 * there would let go of the axis and bring the last preview back.
 */
export function repeatAxisAtPlaced(
  map: FoldPlacedMap | null,
  axes: readonly FoldModelLine[],
  at: Point,
  radius: number,
  offered: (k: number) => boolean = () => true,
  hovered = -1
): number {
  if (!map) return hovered;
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
export function repeatDrawnLinePlaced(index: FoldPickIndex | null, map: FoldPlacedMap, drawn: FoldModelLine): Stroke[] {
  return index?.placed ? (foldPlacedLocatedLines(index, map, drawn) ?? []) : [];
}
