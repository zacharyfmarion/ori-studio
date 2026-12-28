/**
 * A sheet of a canvas cut out as a document of its own.
 *
 * The sheet index gives each whole line to the sheet its midpoint is in, so a
 * border line longer than its edge, or one drawn along two sheets, can belong
 * to neither, and a sheet copied by its lines alone can load with no sheet at
 * all. So the cut also takes every border line that runs along the sheet's
 * outline, and ends each where the sheet does. The author's lines are clipped,
 * never the border redrawn from the outline, which leaves out the points that
 * only split a straight edge.
 *
 * Pure: no store, no kernel. What it is given is never changed, and a cut
 * shares what it did not have to change.
 */
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { BoundsIndex, type IndexedBounds } from '../../lib/boundsIndex';
import type { Point } from '../../lib/geometry';
import { distanceToSegment } from '../picking/lineHitIndex';
import { insideEvenOdd } from '../picking/polygonContains';

const BORDER = 'Black0';

/** Points this close are one to the kernel (`Epsilon::POINT`). */
const SAME_POINT = 0.00025;

/**
 * How far from the outline a border line that makes it can be: each end was
 * welded to a point that close, and that point left out of an edge as close.
 */
const ALONG = 2 * SAME_POINT;

export interface CutSheets {
  /** One for each sheet, in the index's order. */
  documents: OristudioCpDocumentSnapshot[];
  /** How many of the canvas's lines are in none of them, whole or clipped. */
  leftOut: number;
}

/** Every sheet of a canvas, each as a document of its own. */
export function cutSheets(document: OristudioCpDocumentSnapshot, index: CpSheetIndex): CutSheets {
  const sheets = Array.from({ length: index.sheetCount }, (_, sheet) => sheet);
  const borders = bordersAlong(document, index, sheets);
  const alongSome = new Set(borders.flatMap((lines) => [...lines.keys()]));
  let leftOut = 0;
  document.crease_pattern.line_segments.forEach((_, at) => {
    if (index.sheetOfLine(at + 1) < 0 && !alongSome.has(at + 1)) leftOut += 1;
  });
  return {
    documents: sheets.map((sheet) => sheetDocument(document, index, sheet, borders[sheet]!)),
    leftOut,
  };
}

/** One sheet of a canvas as a document of its own. */
export function cutSheet(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  sheet: number
): OristudioCpDocumentSnapshot {
  const [borders] = bordersAlong(document, index, [sheet]);
  return sheetDocument(document, index, sheet, borders!);
}

/** Lines by their 1-based ids. */
type LinesById = ReadonlyMap<number, OristudioCpLineSegment>;

function sheetDocument(
  { crease_pattern: pattern }: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  sheet: number,
  borders: LinesById
): OristudioCpDocumentSnapshot {
  const ids = [...new Set([...index.lines(sheet), ...borders.keys()])].sort((a, b) => a - b);
  // With several sheets, nothing says which one a circle or a helper line belongs to.
  const alone = index.sheetCount === 1;
  return {
    crease_pattern: {
      line_segments: ids.map((id) => unselected(borders.get(id) ?? pattern.line_segments[id - 1]!)),
      aux_line_segments: alone ? pattern.aux_line_segments.map(unselected) : [],
      circles: alone ? pattern.circles : [],
      points: alone ? pattern.points : [],
      grid: pattern.grid,
      texts: [],
    },
    metadata: {},
  };
}

function unselected(line: OristudioCpLineSegment): OristudioCpLineSegment {
  return { ...line, selected: 0 };
}

interface OutlineEdge {
  /** Its sheet's place in the list asked for. */
  at: number;
  a: Point;
  b: Point;
}

/**
 * For each of `sheets`, the border lines along its outline, clipped to it. Each
 * line is held only against the edges near it, so all the sheets of a canvas
 * cost about what one does.
 */
function bordersAlong(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  sheets: readonly number[]
): LinesById[] {
  const outlines = sheets.map((sheet) => index.outline(sheet));
  const edges = outlines.flatMap((outline, at) =>
    outline.map((a, corner): OutlineEdge => ({
      at,
      a,
      b: outline[(corner + 1) % outline.length]!,
    }))
  );
  const edgesIn = new BoundsIndex(edges.map(({ a, b }) => boundsAround(a, b, ALONG)));
  const borders = sheets.map(() => new Map<number, OristudioCpLineSegment>());
  document.crease_pattern.line_segments.forEach((line, lineAt) => {
    if (line.color !== BORDER) return;
    const near = new Map<number, OutlineEdge[]>();
    for (const found of edgesIn.intersecting(boundsAround(line.a, line.b, 0))) {
      const edge = edges[found]!;
      const ofSheet = near.get(edge.at);
      if (ofSheet) ofSheet.push(edge);
      else near.set(edge.at, [edge]);
    }
    for (const [at, ofSheet] of near) {
      const clipped = clippedToSheet(line, outlines[at]!, ofSheet);
      if (clipped) borders[at]!.set(lineAt + 1, clipped);
    }
  });
  return borders;
}

function boundsAround(a: Point, b: Point, margin: number): IndexedBounds {
  return {
    minX: Math.min(a.x, b.x) - margin,
    minY: Math.min(a.y, b.y) - margin,
    maxX: Math.max(a.x, b.x) + margin,
    maxY: Math.max(a.y, b.y) + margin,
  };
}

/** Where a line meets an outline: how far along the line, and the outline's point there. */
interface Meeting {
  along: number;
  point: Point;
}

/**
 * The part of a border line in the sheet, or null when no part of it runs along
 * the outline. `edges` are the outline's edges near the line.
 */
function clippedToSheet(
  line: OristudioCpLineSegment,
  outline: readonly Point[],
  edges: readonly OutlineEdge[]
): OristudioCpLineSegment | null {
  const length = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
  if (!(length > SAME_POINT)) return null;
  const meetings = meetingsOf(line, length, edges);
  const pointAt = (along: number): Point => ({
    x: line.a.x + ((line.b.x - line.a.x) * along) / length,
    y: line.a.y + ((line.b.y - line.a.y) * along) / length,
  });
  const runsAlong = (from: Meeting, to: Meeting): boolean => {
    const ends = [pointAt(from.along), pointAt(to.along)];
    return edges.some(({ a, b }) => ends.every((p) => distanceToSegment(p.x, p.y, a, b) <= ALONG));
  };
  const pieces = meetings.slice(1).map((to, at) => runsAlong(meetings[at]!, to));
  let first = pieces.indexOf(true);
  if (first < 0) return null;
  let last = pieces.lastIndexOf(true) + 1;
  // Past an inward corner of the outline, the line goes on in the sheet as a wall.
  const inside = (from: number) =>
    insideEvenOdd(
      outline,
      pointAt((meetings[from]!.along + meetings[from + 1]!.along) / 2),
      SAME_POINT
    );
  while (first > 0 && inside(first - 1)) first -= 1;
  while (last < pieces.length && inside(last)) last += 1;
  return { ...line, a: meetings[first]!.point, b: meetings[last]!.point };
}

/** The line's ends and everywhere it meets the outline between them, in order along it, no two the same point. */
function meetingsOf(
  { a, b }: OristudioCpLineSegment,
  length: number,
  edges: readonly OutlineEdge[]
): Meeting[] {
  const towards = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const alongOf = (p: Point) => (p.x - a.x) * towards.x + (p.y - a.y) * towards.y;
  const sideOf = (p: Point) => (p.x - a.x) * towards.y - (p.y - a.y) * towards.x;
  const met: Meeting[] = [];
  for (const { a: corner, b: next } of edges) {
    if (distanceToSegment(corner.x, corner.y, a, b) <= ALONG) {
      met.push({ along: alongOf(corner), point: corner });
    }
    const side = sideOf(corner);
    const nextSide = sideOf(next);
    if (Math.abs(side) <= ALONG || Math.abs(nextSide) <= ALONG || side > 0 === nextSide > 0) {
      continue;
    }
    const share = side / (side - nextSide);
    const point = {
      x: corner.x + (next.x - corner.x) * share,
      y: corner.y + (next.y - corner.y) * share,
    };
    met.push({ along: alongOf(point), point });
  }
  const between = met
    .filter(({ along }) => along > SAME_POINT && along < length - SAME_POINT)
    .sort((one, other) => one.along - other.along);
  const meetings: Meeting[] = [{ along: 0, point: a }];
  for (const meeting of between) {
    if (meeting.along - meetings.at(-1)!.along > SAME_POINT) meetings.push(meeting);
  }
  return [...meetings, { along: length, point: b }];
}
