/**
 * A closed outline in dots, as a white arrow under the paper is drawn: squares
 * as wide as the pen, each turned the way its side runs.
 *
 * Every corner has one dot, turned as its side toward the outline's first
 * corner, its tip. Between two corners they are as near one pen on and two off
 * as comes out even. The sides of a corner as sharp as a pointed tail run too
 * near each other for a row each, and share one down the middle until there is
 * room for two. In a pen too thick for them all, the corners have theirs.
 *
 * Pure.
 */
import { HIDDEN_STROKE_DASH, type SvgPoint } from './stepDiagramGeometry';

export interface OutlineDot {
  /** Its middle. */
  at: SvgPoint;
  /** The way it is turned, of length 1. */
  along: SvgPoint;
}

/** The least turn, in radians, that is a corner of a line to the eye; the runs of a curve turn less. */
const CORNER_TURN = (20 * Math.PI) / 180;
/** How far apart the dots of a side are, in pens: a hidden stroke's. */
const DOT_EVERY = HIDDEN_STROKE_DASH[0] + HIDDEN_STROKE_DASH[1];
/** How far apart two rows of dots are at the least, in pens: a pen between them. */
export const ROWS_APART = 2;
/** The nearest any two dots are to each other, in pens. */
const LEAST_APART = 1.6;

/** The dots of an `outline`, its corners in order from its tip, in a pen `pen` wide. */
export function outlineDots(outline: readonly SvgPoint[], pen: number): OutlineDot[] {
  const sides = sidesOf(outline).map((side) => dotsAlong(side, DOT_EVERY * pen));
  const corners = sides.map((side, i) => {
    const before = sides[(i || sides.length) - 1]!;
    const row = sharedRow([...before].reverse(), side, ROWS_APART * pen);
    if (row.length > 1) return row;
    const leadsToTip = i > 0 && 2 * i <= sides.length;
    return [leadsToTip ? before[before.length - 1]! : side[0]!];
  });
  // The corners first, out from the tip to either side, where a thick pen has not the room for every dot.
  const fromTip = corners
    .map((row, i) => ({ dot: row[0]!, far: Math.min(i, corners.length - i) }))
    .sort((a, b) => a.far - b.far)
    .map(({ dot }) => dot);
  const between = sides.flatMap((side, i) => {
    const [here, next] = [corners[i]!, corners[(i + 1) % sides.length]!];
    return [...here.slice(1), ...side.slice(here.length, side.length - next.length)];
  });
  return spaced(
    [...fromTip, ...between].map((dot) => [dot]),
    pen
  );
}

/** A dot's own outline, to be filled: a square as wide as the pen. */
export function dotOutline({ at, along }: OutlineDot, pen: number): SvgPoint[] {
  const [x, y] = [(along.x * pen) / 2, (along.y * pen) / 2];
  return [
    { x: at.x - x + y, y: at.y - y - x },
    { x: at.x + x + y, y: at.y + y - x },
    { x: at.x + x - y, y: at.y + y + x },
    { x: at.x - x - y, y: at.y - y + x },
  ];
}

/** An outline's sides, from each of its corners to the next. */
function sidesOf(outline: readonly SvgPoint[]): SvgPoint[][] {
  const at = (i: number) => outline[(i + outline.length) % outline.length]!;
  const way = (a: SvgPoint, b: SvgPoint) => ({ x: b.x - a.x, y: b.y - a.y });
  const corners = outline.flatMap((corner, i) =>
    isCorner(way(at(i - 1), corner), way(corner, at(i + 1))) ? [i] : []
  );
  return corners.map((corner, k) => {
    const next = corners[k + 1] ?? corners[0]! + outline.length;
    return Array.from({ length: next - corner + 1 }, (_, i) => at(corner + i));
  });
}

/** Whether a line that runs one way and then another has a corner there. */
export function isCorner(before: SvgPoint, after: SvgPoint): boolean {
  const turn = Math.atan2(
    before.x * after.y - before.y * after.x,
    before.x * after.x + before.y * after.y
  );
  return Math.abs(turn) > CORNER_TURN;
}

/** Dots along a side, one at each end of it and those between as near `every` apart as comes out even. */
export function dotsAlong(side: readonly SvgPoint[], every: number): OutlineDot[] {
  const reached = [0];
  for (let i = 1; i < side.length; i += 1)
    reached.push(reached[i - 1]! + apart(side[i - 1]!, side[i]!));
  const length = reached[reached.length - 1]!;
  const gaps = Math.max(1, Math.round(length / every));
  let i = 1;
  return Array.from({ length: gaps + 1 }, (_, k) => {
    const far = (length * k) / gaps;
    while (i < side.length - 1 && reached[i]! < far) i += 1;
    const [a, b] = [side[i - 1]!, side[i]!];
    const along = unit({ x: b.x - a.x, y: b.y - a.y });
    const past = far - reached[i - 1]!;
    return { at: { x: a.x + along.x * past, y: a.y + along.y * past }, along };
  });
}

/**
 * The row two sides share from the corner they meet at, their dots in turn from
 * there: the one on it, and after it one half way between each two of theirs
 * that are nearer than `least`.
 */
export function sharedRow(
  before: readonly OutlineDot[],
  after: readonly OutlineDot[],
  least: number
): OutlineDot[] {
  const row: OutlineDot[] = [];
  for (let k = 0; k < Math.min(before.length, after.length); k += 1) {
    const [a, b] = [before[k]!, after[k]!];
    if (k > 0 && apart(a.at, b.at) >= least) break;
    row.push({
      at: { x: (a.at.x + b.at.x) / 2, y: (a.at.y + b.at.y) / 2 },
      along: unit({ x: b.along.x - a.along.x, y: b.along.y - a.along.y }),
    });
  }
  return row;
}

/** Those of some dots, several of them at once, that are clear of the ones before them. */
export function spaced(dots: readonly (readonly OutlineDot[])[], pen: number): OutlineDot[] {
  return dots.reduce<OutlineDot[]>(
    (kept, some) => (some.every(({ at }) => isClear(at, kept, pen)) ? [...kept, ...some] : kept),
    []
  );
}

/** Whether a dot there would be clear of some others. */
export function isClear(at: SvgPoint, dots: readonly OutlineDot[], pen: number): boolean {
  return dots.every((dot) => apart(dot.at, at) >= LEAST_APART * pen);
}

export function apart(a: SvgPoint, b: SvgPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function unit({ x, y }: SvgPoint): SvgPoint {
  const long = Math.hypot(x, y) || 1;
  return { x: x / long, y: y / long };
}
