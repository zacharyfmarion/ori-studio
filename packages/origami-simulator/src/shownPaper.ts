// What shows of folded paper at a camera, worked out rather than ordered.
//
// The eye sees one layer at each point, so a picture that keeps no buried paper
// needs no painter's order: only which piece of each triangle shows, and which
// stretch of each line. Those stretches do need one among themselves, since the ink
// of a line reaches onto the lines beside it.

import { SpreadComplexityError, visibleFragments } from '@oristudio/layer-spread';
import type { Vec3 } from './bsp.js';
import { boxGrid, type Box, type BoxGrid } from './boxGrid.js';
import type { Point } from './coplanarRuns.js';
import { hasRing } from './orderedMesh.js';

/** A triangle on the page, each corner's third number nearer the eye as it grows (`screenDepth`). */
export type PaperTriangle = readonly [Vec3, Vec3, Vec3];

/** Triangles, and per triangle the ones drawn over it whatever their depths (`coveringTriangles`). */
export interface FoldedPaper {
  triangles: readonly PaperTriangle[];
  covering: ReadonlyArray<readonly number[]>;
}

export interface ShownPiece {
  /** The triangle it is a piece of. */
  triangle: number;
  polygon: readonly Point[];
}

/** The pieces that show, none over another; null when they are too many to work out. */
export function shownPieces({ triangles, covering }: FoldedPaper): ShownPiece[] | null {
  try {
    return visibleFragments({
      positions: triangles.flat(),
      triangles: triangles.map((_, i) => [i * 3, i * 3 + 1, i * 3 + 2]),
      triangleFaces: triangles.map((_, i) => i),
      visibility: {
        ranks: null,
        // Most of the work is looking for places where layers cover each other in a ring.
        ...(hasRing(covering) ? {} : { cyclic: false }),
        above: covering as number[][],
      },
    });
  } catch (error) {
    if (error instanceof SpreadComplexityError) return null;
    throw error;
  }
}

/** A stretch of a line, as shares of its length. */
export type Span = readonly [from: number, to: number];

/** A line on the paper. */
export interface PaperLine {
  a: Vec3;
  b: Vec3;
  /** The triangles it lies on, along a side or across. */
  on: readonly number[];
}

/**
 * How far to either side of a line its paper is looked at, in px. Two layers' edges
 * nearer each other than this read as one line, and a stretch shorter than this is
 * where the paper over a line meets along a fold: nothing shows there.
 */
const BESIDE = 0.05;

/** Paper that reaches no further to one side of a line than this, in px, is not on that side. */
const REACHES = 1e-6;

/** The most of its way to a triangle's corner a line is moved onto it, where the triangle is thin. */
const DEEPEST = 0.25;

/**
 * Paper that reaches no further off a line than this, in px, is seen edge on, and says
 * nothing of a line that has wider paper: the line itself hides it.
 */
const EDGE_ON = 0.25;

/**
 * What shows of each line, in order: where the paper beside it does, on either side,
 * as the live view asks it of the paper (`webgl/seenPaper.ts`). The line itself cannot
 * be asked, being the edge of what hides it as often as not. Paper nearer by no more
 * than `tie` hides nothing.
 */
export function shownSpans(lines: readonly PaperLine[], paper: FoldedPaper, tie: number): Span[][] {
  const near = boxFinder(paper.triangles.map(boxOf));
  const order = { coveringOf: sharedSets(paper.covering), ring: hasRing(paper.covering) };
  return lines.map((line) => {
    const length = Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1]);
    if (!(length > 0)) return [];
    const shown = strips(line, length, paper.triangles, order.coveringOf).flatMap((strip) => {
      const others = near(lookedAt(strip)).filter((triangle) => !line.on.includes(triangle));
      // A speck is nothing, whether that is all that shows on the strip or all of it that is beside the line.
      return shownOf(strip, others, paper.triangles, order, tie)
        .filter(([from, to]) => (to - from) * strip.share * length > BESIDE)
        .map(([from, to]): Span => [onLine(strip, from), onLine(strip, to)])
        .filter(([from, to]) => (to - from) * length > BESIDE);
    });
    return union(shown);
  });
}

/** The rest of a line, outside spans in order and apart. */
export function outside(spans: readonly Span[]): Span[] {
  const rest: Span[] = [];
  let at = 0;
  for (const [from, to] of spans) {
    if (from > at) rest.push([at, from]);
    at = Math.max(at, to);
  }
  if (at < 1) rest.push([at, 1]);
  return rest;
}

/** A stretch of a line as a pen draws it. */
export interface DrawnLine {
  a: Vec3;
  b: Vec3;
  pen: string;
}

/**
 * How near each other two lines may run and still touch, in px. No pen is asked: a picture
 * keeps its lines' order whatever draws them, and at whatever size. The default pens are as
 * wide as this on one printed 4 cm across.
 */
const TOUCHING = 4;

/**
 * Lines in the order to draw them. Of two in different pens that may touch
 * ({@link TOUCHING}) the one nearer the eye there goes over the other, as the GPU's depth
 * test has it; the one that comes later does where neither is nearer by more than `tie`.
 */
export function farToNear<Line extends DrawnLine>(lines: readonly Line[], tie: number): Line[] {
  const boxes = lines.map(({ a, b }) => boxOf([a, b]));
  const near = boxFinder(boxes);
  // Per line, those that go over it, and how far each runs beside it.
  const over = lines.map((): Array<{ line: number; run: number }> => []);
  // How far each runs beside lines that go under it and are not drawn yet.
  const waits = new Float64Array(lines.length);
  lines.forEach((line, index) => {
    for (const other of near(grown(boxes[index]!, TOUCHING))) {
      if (other <= index || lines[other]!.pen === line.pen) continue;
      const here = runBeside(line, lines[other]!);
      const there = runBeside(lines[other]!, line);
      // In whole thousandths of a px, so that taking it away again leaves nothing.
      const run = Math.ceil(1000 * Math.max(here.length, there.length));
      if (run === 0) continue;
      const [under, above] = here.nearer - there.nearer > tie ? [other, index] : [index, other];
      over[under]!.push({ line: above, run });
      waits[above]! += run;
    }
  });
  const order: Line[] = [];
  let next = 0;
  while (order.length < lines.length) {
    while (next < lines.length && waits[next]! > 0) next += 1;
    // Some lie over one another in a ring, and the rest over those: the one it shows least of goes.
    if (next === lines.length) next = waits.indexOf(waits.reduce((l, r) => Math.min(l, r)));
    order.push(lines[next]!);
    waits[next] = Infinity;
    for (const { line, run } of over[next]!) {
      waits[line]! -= run;
      if (waits[line] === 0) next = Math.min(next, line);
    }
  }
  return order;
}

/** How far a line runs near enough another to touch it, and how much nearer the eye it is halfway along that. */
function runBeside({ a, b }: DrawnLine, other: DrawnLine): { length: number; nearer: number } {
  const [dx, dy] = [other.b[0] - other.a[0], other.b[1] - other.a[1]];
  const length = Math.hypot(dx, dy);
  // How far a point is past the start of the other line and short of its end, and inside
  // either side of what is in reach of it.
  const at = (point: Vec3) => {
    const along = (dx * (point[0] - other.a[0]) + dy * (point[1] - other.a[1])) / length;
    const off = cross(other.a, other.b, point) / length;
    return [along, length - along, TOUCHING - off, TOUCHING + off] as const;
  };
  const [start, end] = [at(a), at(b)];
  let run: Span | null = [0, 1];
  for (let i = 0; i < 4 && run; i += 1) run = wherePositive(start[i]!, end[i]!, run);
  if (!run) return { length: 0, nearer: 0 };
  const halfway = (run[0] + run[1]) / 2;
  const beside = (start[0] + (end[0] - start[0]) * halfway) / length;
  return {
    length: (run[1] - run[0]) * Math.hypot(b[0] - a[0], b[1] - a[1]),
    nearer: mix(a, b, halfway)[2] - mix(other.a, other.b, beside)[2],
  };
}

/** A line moved a hair onto the paper beside it, or the line itself where it has none there. */
interface Strip {
  from: Vec3;
  to: Vec3;
  /**
   * How far to the side of it other paper is looked for, in px: past the edge of the
   * line's own. Its depth is still compared at the line, or paper that slopes down
   * past the edge would seem to be behind it.
   */
  aside: Point;
  /** The triangle whose layer it is on; -1 for none. */
  layer: number;
  /** Where on the line its start is, and its length, as shares of the line's. */
  start: number;
  share: number;
}

/**
 * The place on its line beside one on a strip. On a sliver, whose corner is far along the
 * line, a strip is moved along it as well: what of the strip is past an end of the line is
 * beside nothing of it, and what of the line has no strip beside it goes with the strip's end.
 */
function onLine({ start, share }: Strip, at: number): number {
  return at <= 0 ? 0 : at >= 1 ? 1 : Math.min(1, Math.max(0, start + at * share));
}

/** A line on each side of itself: on the paper on top there, or past the edge of its paper. */
function strips(
  { a, b, on }: PaperLine,
  length: number,
  triangles: readonly PaperTriangle[],
  coveringOf: ReadonlyArray<ReadonlySet<number>>
): Strip[] {
  const [dx, dy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  /** How far a point is off the line, to its left. */
  const off = (point: Vec3) => dx * (point[1] - a[1]) - dy * (point[0] - a[0]);
  const wide = on.filter((layer) =>
    triangles[layer]!.some((corner) => Math.abs(off(corner)) > EDGE_ON)
  );

  const onPaper = (side: number): Strip | null => {
    const papers = (wide.length > 0 ? wide : on).flatMap((layer) => {
      let corner: Vec3 | null = null;
      let reach = REACHES;
      for (const point of triangles[layer]!) {
        if (side * off(point) > reach) [corner, reach] = [point, side * off(point)];
      }
      if (!corner) return [];
      const along = (dx * (corner[0] - a[0]) + dy * (corner[1] - a[1])) / length;
      // How much nearer the eye it gets, per px off the line.
      const rises = (corner[2] - a[2] - along * (b[2] - a[2])) / reach;
      return [{ layer, corner, reach, along, rises }];
    });
    if (papers.length === 0) return null;
    const { layer, corner, reach, along } = papers.reduce((top, next) => {
      if (coveringOf[next.layer]!.has(top.layer)) return top;
      return coveringOf[top.layer]!.has(next.layer) || next.rises > top.rises ? next : top;
    });
    const by = Math.min(DEEPEST, BESIDE / reach);
    const [from, to] = [mix(a, corner, by), mix(b, corner, by)];
    return { from, to, aside: [0, 0], layer, start: by * along, share: 1 - by };
  };
  /** Of the layer that ends there. */
  const past = (side: number, layer: number): Strip => {
    const aside: Point = [-dy * BESIDE * side, dx * BESIDE * side];
    return { from: a, to: b, aside, layer, start: 0, share: 1 };
  };
  const [left, right] = [onPaper(1), onPaper(-1)];
  return [left ?? past(1, right?.layer ?? -1), right ?? past(-1, left?.layer ?? -1)];
}

/**
 * Where a strip shows: where nothing is over its layer, nor any paper nearer that
 * nothing is over. Where all the paper there has other paper over it, as it can in an
 * order with a `ring`, the nearest shows.
 */
function shownOf(
  strip: Strip,
  near: readonly number[],
  triangles: readonly PaperTriangle[],
  { coveringOf, ring }: { coveringOf: ReadonlyArray<ReadonlySet<number>>; ring: boolean },
  tie: number
): Span[] {
  const { layer } = strip;
  const there = near.flatMap((triangle) => {
    const spans = overStrip(triangles[triangle]!, strip, tie);
    return spans ? [{ triangle, ...spans }] : [];
  });
  /** Where nothing there is over a triangle. */
  const clear = (triangle: number): Span[] => {
    const over = coveringOf[triangle];
    if (!over?.size) return [[0, 1]];
    if (over.has(layer)) return [];
    const covered = there.flatMap((other) => (over.has(other.triangle) ? [other.present] : []));
    return outside(union(covered));
  };
  /** Spans without those of the paper there, where that is clear. */
  const without = (spans: Span[], spanOf: (other: (typeof there)[number]) => Span | null) =>
    there.reduce((left, other) => {
      const span = spanOf(other);
      if (!span || within(left, span).length === 0) return left;
      return outside(union([...outside(left), ...within(clear(other.triangle), span)]));
    }, spans);

  const own = clear(layer);
  const shown = without(own, ({ nearer }) => nearer);
  if (!ring) return shown;
  const nearer = there.flatMap((other) => (other.nearer ? [other.nearer] : []));
  const nearest = outside(union([...own, ...nearer]));
  return [...shown, ...without(nearest, ({ present }) => present)];
}

/** Where a triangle is over or under a strip, and where it is nearer by more than `tie`; null where it is neither. */
function overStrip(
  [p, q, r]: PaperTriangle,
  { from, to, aside }: Strip,
  tie: number
): { present: Span; nearer: Span | null } | null {
  const area = cross(p, q, r);
  if (area === 0) return null;
  // The corners' weights at a point of the page.
  const weights = (x: number, y: number) => {
    const point: Vec3 = [x, y, 0];
    return [
      cross(q, r, point) / area,
      cross(r, p, point) / area,
      cross(p, q, point) / area,
    ] as const;
  };
  // Those beside an end of the strip, and how much nearer than that end the triangle is.
  const at = ([x, y, depth]: Vec3) => {
    const [u, v, w] = weights(x, y);
    const nearer = u * p[2] + v * q[2] + w * r[2] - depth - tie;
    return [...weights(x + aside[0], y + aside[1]), nearer] as const;
  };
  const [start, end] = [at(from), at(to)];
  let present: Span | null = [0, 1];
  for (let i = 0; i < 3 && present; i += 1) present = wherePositive(start[i]!, end[i]!, present);
  return present && { present, nearer: wherePositive(start[3], end[3], present) };
}

/** The part of a span where a number is positive that runs evenly between two along the line. */
function wherePositive(start: number, end: number, [from, to]: Span): Span | null {
  if (!(start > 0) && !(end > 0)) return null;
  const lo = start > 0 ? from : Math.max(from, start / (start - end));
  const hi = end > 0 ? to : Math.min(to, start / (start - end));
  return hi > lo ? [lo, hi] : null;
}

/** Twice the signed area of a triangle on the page. */
function cross(a: Vec3, b: Vec3, c: Vec3): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function mix(a: Vec3, b: Vec3, by: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * by, a[1] + (b[1] - a[1]) * by, a[2] + (b[2] - a[2]) * by];
}

/** The spans joined where they meet, in order. */
function union(spans: Span[]): Span[] {
  const joined: Array<[number, number]> = [];
  for (const [from, to] of spans.sort((l, r) => l[0] - r[0])) {
    const last = joined.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else joined.push([from, to]);
  }
  return joined;
}

/** The parts of spans that lie in another. */
function within(spans: readonly Span[], [from, to]: Span): Span[] {
  return spans.flatMap(([lo, hi]): Span[] => {
    const [start, end] = [Math.max(lo, from), Math.min(hi, to)];
    return end > start ? [[start, end]] : [];
  });
}

/** One set for each list, however many triangles share it. */
function sharedSets(lists: ReadonlyArray<readonly number[]>): ReadonlyArray<ReadonlySet<number>> {
  const sets = new Map<readonly number[], ReadonlySet<number>>();
  return lists.map((list) => {
    const set = sets.get(list) ?? new Set(list);
    sets.set(list, set);
    return set;
  });
}

/** Finds the boxes that touch another, each once. */
function boxFinder(boxes: readonly Box[]): (box: Box) => number[] {
  const grid: BoxGrid | null = boxGrid(boxes);
  const asked = new Int32Array(boxes.length);
  let query = 0;
  return (box) => {
    query += 1;
    const found: number[] = [];
    grid?.visit(box, (index) => {
      if (asked[index] === query) return;
      asked[index] = query;
      if (touch(boxes[index]!, box)) found.push(index);
    });
    return found;
  };
}

/** Where a strip looks for other paper. */
function lookedAt({ from, to, aside: [x, y] }: Strip): Box {
  return boxOf([from, to].map((end): Vec3 => [end[0] + x, end[1] + y, 0]));
}

function grown({ minX, minY, maxX, maxY }: Box, by: number): Box {
  return { minX: minX - by, minY: minY - by, maxX: maxX + by, maxY: maxY + by };
}

function boxOf(points: readonly Vec3[]): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of points) {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  }
  return box;
}

function touch(a: Box, b: Box): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}
