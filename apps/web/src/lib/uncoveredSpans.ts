/**
 * What is left of a segment once stretches of it are taken out: References
 * keeps the parts of a fold a step did not crease, and a Diagram picture the
 * parts of a crease no line drawn over it covers.
 *
 * Along the segment as a parameter, 0 at one end and 1 at the other: each
 * covered stretch is an interval, its ends either way round. One reaching
 * past an end is clipped there — a stretch of the same line beyond the
 * segment is not a gap in it, and unclipped it made one from the segment's
 * end out to the stretch (markhor's step 39 drew the blank between two of
 * step 38's runs as if it were creased). The intervals are merged, and the
 * gaps between them from one end to the other are what is left; a gap no
 * longer than `epsilon`, in the same parameter, is rounding.
 *
 * Pure.
 */
export function uncoveredSpans(
  covered: readonly (readonly [number, number])[],
  epsilon: number
): [number, number][] {
  const intervals = covered
    .map(([u, v]) => [Math.max(0, Math.min(u, v)), Math.min(1, Math.max(u, v))] as const)
    .filter(([u, v]) => v > u)
    .sort((left, right) => left[0] - right[0]);
  const gaps: [number, number][] = [];
  let cursor = 0;
  for (const [start, end] of intervals) {
    if (start > cursor + epsilon) gaps.push([cursor, start]);
    cursor = Math.max(cursor, end);
  }
  if (cursor < 1 - epsilon) gaps.push([cursor, 1]);
  return gaps;
}

type PlanePoint = readonly [number, number];

/** A straight line drawn over others, ready to be tried against them. */
export interface CoveringLine {
  a: PlanePoint;
  b: PlanePoint;
  length: number;
  box: readonly [minX: number, minY: number, maxX: number, maxY: number];
}

/** A line drawn from `a` to `b`, or nothing for one no longer than the tolerance: it lies along every line through its point. */
export function coveringLine(a: PlanePoint, b: PlanePoint, tolerance: number): CoveringLine[] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(length > tolerance)) return [];
  const box = [
    Math.min(a[0], b[0]) - tolerance,
    Math.min(a[1], b[1]) - tolerance,
    Math.max(a[0], b[0]) + tolerance,
    Math.max(a[1], b[1]) + tolerance,
  ] as const;
  return [{ a, b, length, box }];
}

/**
 * What is left of the segment from `a` to `b` where none of `covering` lies
 * along it, as {@link uncoveredSpans} gives it: null where none of them does,
 * so it is whole. One lies along it where the shorter of the two is on the
 * other's line, within the tolerance, and they overlap by more than it.
 */
export function spansNotUnder(
  a: PlanePoint,
  b: PlanePoint,
  covering: readonly CoveringLine[],
  tolerance: number
): [number, number][] | null {
  const [ax, ay] = a;
  const [bx, by] = b;
  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (!(length > tolerance)) return null;
  const covered: (readonly [number, number])[] = [];
  for (const line of covering) {
    const [minX, minY, maxX, maxY] = line.box;
    if (
      Math.max(ax, bx) < minX ||
      Math.min(ax, bx) > maxX ||
      Math.max(ay, by) < minY ||
      Math.min(ay, by) > maxY
    )
      continue;
    // The shorter on the longer's line: run on past the shorter's ends, a stored point's rounding would tilt it.
    const along =
      length <= line.length
        ? offLine(a, line.a, line.b, line.length) <= tolerance &&
          offLine(b, line.a, line.b, line.length) <= tolerance
        : offLine(line.a, a, b, length) <= tolerance && offLine(line.b, a, b, length) <= tolerance;
    if (!along) continue;
    const at = ([x, y]: PlanePoint) => ((x - ax) * dx + (y - ay) * dy) / (length * length);
    const [u, v] = [at(line.a), at(line.b)];
    const overlap = (Math.min(1, Math.max(u, v)) - Math.max(0, Math.min(u, v))) * length;
    if (overlap > tolerance) covered.push([u, v]);
  }
  return covered.length === 0 ? null : uncoveredSpans(covered, tolerance / length);
}

/** How far `point` lies off the line through `a` and `b`, `length` apart. */
function offLine(
  [x, y]: PlanePoint,
  [ax, ay]: PlanePoint,
  [bx, by]: PlanePoint,
  length: number
): number {
  return Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / length;
}
