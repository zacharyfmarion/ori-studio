/**
 * The paper a step's marks are laid on, without the lines of it that they are
 * drawn along (`FoldVideoDrawing.lines`): through the gaps of a dashed line the
 * crease under it would show, and it would no longer read as dashed. The
 * Diagram leaves them out of its pictures too
 * (`diagram/pictures/sceneUnderMarks.ts`).
 */
import { barycentric, type Point } from '@oristudio/layer-spread';
import { coveringLine, spansNotUnder } from '../../lib/uncoveredSpans';
import { alongLine, chordOfConvex, lineThrough, toPoint } from '../canvas/foldCanvasGeometry';
import type { FoldFrameMotion } from '../canvas/placed/foldPlacedViews';
import {
  FOLD_PANEL_EDGE,
  type FoldMovingPaper,
  type FoldStacking,
} from '../engine/foldEngineMotionWire';
import type { FoldVideoDrawingPlace } from './foldVideo';

/** The shortest part of a crease mark worth keeping, as a share of it. */
const SHORTEST = 1e-4;
/** How far off a panel's corner a line may be and still go through it, in sheet units: places are single floats. */
const TOUCH = 1e-6;

/** What no mark covers of the line between two points of the flat picture, as shares of it; null where none covers any. */
type Uncovered = (a: Point, b: Point) => readonly (readonly [number, number])[] | null;

/**
 * The paper at rest as it lies at its start or, `progress` 1, at its goal;
 * null where no mark is drawn along a line of it. `lies` takes its frame to
 * the flat picture's.
 */
export function foldPaperUnderMarks(
  paper: FoldMovingPaper,
  progress: number,
  lies: FoldFrameMotion,
  { lines, reach }: Pick<FoldVideoDrawingPlace, 'lines' | 'reach'>
): FoldMovingPaper | null {
  const covering = pointsOf(lines).flatMap((from, k, ends) =>
    k % 2 === 0 ? coveringLine(from, ends[k + 1]!, reach) : []
  );
  if (covering.length === 0) return null;
  const uncovered: Uncovered = (a, b) => spansNotUnder(a, b, covering, reach);
  const standing = standingAt(paper, progress);
  const seen = seenIn(lies, standing.places);
  const outlines = cutOutlines(paper, standing.stacking, seen, uncovered);
  const marks = cutMarks(paper, standing.marks, seen, uncovered);
  if (!outlines && !marks) return null;
  const { ring_start, ring, edges, cuts } = outlines ?? {
    ...paper,
    edges: standing.stacking.edges,
    cuts: [],
  };
  const left = marks ?? standing.marks;
  return {
    sheet: withCuts(paper.sheet, 2, cuts),
    ring_start,
    ring,
    marks: left,
    start_marks: left.length / 4,
    moments: Float32Array.of(1),
    places: withCuts(standing.places, 3, cuts),
    start_lean: Float32Array.of(0),
    goal_lean: Float32Array.of(0),
    start: null,
    moving: null,
    goal: { ...standing.stacking, edges },
  };
}

/** What a paper is at one of its ends. */
function standingAt(
  { places, moments, marks, start_marks, start, goal }: FoldMovingPaper,
  progress: number
): { places: Float32Array; marks: Float32Array; stacking: FoldStacking } {
  const stride = places.length / moments.length;
  if (!start || progress >= 1)
    return { places: places.subarray(places.length - stride), marks, stacking: goal };
  return {
    places: places.subarray(0, stride),
    marks: marks.subarray(0, 4 * start_marks),
    stacking: start,
  };
}

const pointsOf = (list: Float32Array): Point[] =>
  Array.from({ length: list.length / 2 }, (_, k) => [list[2 * k]!, list[2 * k + 1]!]);

/** Where every vertex is in the flat picture. */
const seenIn = ({ r, t }: FoldFrameMotion, places: Float32Array): Point[] =>
  Array.from({ length: places.length / 3 }, (_, v) => {
    const [x, y, z] = [places[3 * v]!, places[3 * v + 1]!, places[3 * v + 2]!];
    return [r[0] * x + r[1] * y + r[2] * z + t[0], r[3] * x + r[4] * y + r[5] * z + t[1]];
  });

// ---------------------------------------------------------------------------
// The panels' own sides

/** A corner more, so far along a side from one of its corners to the other. */
interface Cut {
  from: number;
  to: number;
  share: number;
}

const withCuts = (list: Float32Array, axes: 2 | 3, cuts: readonly Cut[]): Float32Array =>
  Float32Array.from([
    ...list,
    ...cuts.flatMap(({ from, to, share }) =>
      Array.from({ length: axes }, (_, axis) => {
        const start = list[axes * from + axis]!;
        return start + share * (list[axes * to + axis]! - start);
      })
    ),
  ]);

/** A side in pieces: the corner each starts at, and whether it is still drawn. */
type Side = readonly { from: number; drawn: boolean }[];

/** The panels' outlines, cut wherever a side is covered in part; null where none is covered at all. */
function cutOutlines(
  { ring, ring_start }: FoldMovingPaper,
  { edges }: FoldStacking,
  seen: readonly Point[],
  uncovered: Uncovered
): (Pick<FoldMovingPaper, 'ring' | 'ring_start'> & { edges: Uint8Array; cuts: Cut[] }) | null {
  const cuts: Cut[] = [];
  const cutSide = (from: number, to: number): Side | null => {
    const left = uncovered(seen[from]!, seen[to]!);
    if (!left) return null;
    const side: { from: number; drawn: boolean }[] = [];
    const startAt = (share: number, drawn: boolean) => {
      if (share > 0) cuts.push({ from, to, share });
      side.push({ from: share > 0 ? seen.length + cuts.length - 1 : from, drawn });
    };
    let reached = 0;
    for (const [start, end] of left) {
      if (start > reached) startAt(reached, false);
      startAt(start, true);
      reached = end;
    }
    if (reached < 1) startAt(reached, false);
    return side;
  };
  // Two panels that meet have a side in common, and so the corners it is cut at.
  const sides = new Map<number, Side | null>();
  const sideOf = (from: number, to: number): Side => {
    const [a, b] = [Math.min(from, to), Math.max(from, to)];
    const name = a * seen.length + b;
    let side = sides.get(name);
    if (side === undefined) sides.set(name, (side = cutSide(a, b)));
    if (!side) return [{ from, drawn: true }];
    if (from === a) return side;
    const back = side.map(({ drawn }, k) => ({ from: side[k + 1]?.from ?? b, drawn }));
    return back.reverse();
  };

  const cutRing: number[] = [];
  const cutEdges: number[] = [];
  const starts = [0];
  for (let panel = 0; panel < ring_start.length - 1; panel += 1) {
    const [first, end] = [ring_start[panel]!, ring_start[panel + 1]!];
    for (let corner = first; corner < end; corner += 1) {
      const next = corner + 1 < end ? corner + 1 : first;
      for (const { from, drawn } of sideOf(ring[corner]!, ring[next]!)) {
        cutRing.push(from);
        cutEdges.push(drawn ? edges[corner]! : FOLD_PANEL_EDGE.none);
      }
    }
    starts.push(cutRing.length);
  }
  if ([...sides.values()].every((side) => !side)) return null;
  return {
    ring: Uint32Array.from(cutRing),
    ring_start: Uint32Array.from(starts),
    edges: Uint8Array.from(cutEdges),
    cuts,
  };
}

// ---------------------------------------------------------------------------
// The crease marks on them

/** What is left of the crease marks; null where none is covered. */
function cutMarks(
  paper: FoldMovingPaper,
  marks: Float32Array,
  seen: readonly Point[],
  uncovered: Uncovered
): Float32Array | null {
  if (marks.length === 0) return null;
  const panels = panelsOf(paper, seen);
  let covered = false;
  const left: number[] = [];
  for (let mark = 0; mark < marks.length; mark += 4) {
    const ends = marks.subarray(mark, mark + 4);
    const [a, b] = pointsOf(ends) as [Point, Point];
    const spans = panels.map(({ seenAt }) => uncovered(seenAt(a), seenAt(b)));
    if (spans.every((span) => span === null)) {
      left.push(...ends);
      continue;
    }
    covered = true;
    // It goes on from one panel to the next on the sheet, but they need not lie side by side.
    panels.forEach(({ outline }, panel) => {
      const [enter, leave] = partOn(outline, a, b);
      for (const [start, end] of spans[panel] ?? [[0, 1]]) {
        const [from, to] = [Math.max(start, enter), Math.min(end, leave)];
        if (to - from > SHORTEST) left.push(...partWay(a, b, from), ...partWay(a, b, to));
      }
    });
  }
  return covered ? Float32Array.from(left) : null;
}

const partWay = (a: Point, b: Point, share: number): Point => [
  a[0] + share * (b[0] - a[0]),
  a[1] + share * (b[1] - a[1]),
];

/** A panel: its outline on the sheet, and where in the flat picture it has a point of the sheet. */
interface LyingPanel {
  outline: readonly Point[];
  seenAt: (point: Point) => Point;
}

function panelsOf(
  { sheet, ring, ring_start }: FoldMovingPaper,
  seen: readonly Point[]
): LyingPanel[] {
  const corners = pointsOf(sheet);
  return Array.from({ length: ring_start.length - 1 }, (_, panel) => {
    const ids = Array.from(ring.subarray(ring_start[panel], ring_start[panel + 1]));
    const outline = ids.map((id) => corners[id]!);
    const three = widestTriangle(outline);
    const [a, b, c] = three.map((k) => outline[k]!) as [Point, Point, Point];
    return {
      outline,
      seenAt: (point) => {
        const shares = barycentric(a, b, c, point) ?? [1, 0, 0];
        const along = (axis: 0 | 1) =>
          shares.reduce((sum, share, k) => sum + share * seen[ids[three[k]!]!]![axis], 0);
        return [along(0), along(1)];
      },
    };
  });
}

/** Three corners of a convex outline that lie well off one line. */
function widestTriangle(outline: readonly Point[]): readonly [number, number, number] {
  const area = (k: number) => {
    const [a, b, c] = [outline[0]!, outline[k]!, outline[k + 1]!];
    return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  };
  let widest = 1;
  for (let k = 2; k + 1 < outline.length; k += 1) if (area(k) > area(widest)) widest = k;
  return [0, widest, widest + 1];
}

/** The part of the line from `a` to `b` that is on a panel, as shares of it: none is `[0, 0]`. */
function partOn(outline: readonly Point[], a: Point, b: Point): readonly [number, number] {
  const line = lineThrough(toPoint(a), toPoint(b));
  const chord = line && chordOfConvex(outline.map(toPoint), line, TOUCH);
  if (!chord) return [0, 0];
  const from = alongLine(line, toPoint(a));
  const shares = chord.map((at) => (at - from) / (alongLine(line, toPoint(b)) - from));
  return [Math.max(0, Math.min(...shares)), Math.min(1, Math.max(...shares))];
}
