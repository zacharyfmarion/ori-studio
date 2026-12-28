/**
 * A shade's outline as it is painted (Zach, 2026-12-15): its corners, with
 * each edge that a line is drawn along pushed out to that line's far side, so
 * the tone sits behind the whole line rather than stopping at its middle —
 * across a dashed line's gaps it reaches as far as the dashes do. An edge with
 * no line along it stays where its corners put it, so there a corner is the
 * point it was snapped to.
 *
 * At a corner the pushed edges are joined as the lines' square ends are: a
 * corner turned out is cut flat from one end's outer corner to the other's
 * (`bevel`), which the tone fills and no further; a corner turned in takes the
 * point where the pushed edges cross, when both are pushed.
 *
 * Pure geometry, in the drawing's px.
 */

/** A line drawn on the step: its ends and how far its ink reaches to each side. */
export interface InkedLine {
  a: readonly [number, number];
  b: readonly [number, number];
  /** Half its pen. */
  halfWidth: number;
}

type Point = readonly [number, number];

const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const minus = (a: Point, b: Point): [number, number] => [a[0] - b[0], a[1] - b[1]];
const along = (at: Point, direction: Point, by: number): [number, number] => [
  at[0] + direction[0] * by,
  at[1] + direction[1] * by,
];

/**
 * `corners` as painted: each edge pushed out by half the widest pen of the
 * lines in `lines` that lie along it — within `tolerance` of its line at both
 * ends, and running beside it for more than `tolerance` — and the corners
 * joined as the module says. The corners as they are where no line lies along
 * any edge, and for an outline that crosses itself, which has no outside to
 * push to.
 */
export function shadeOutline(
  corners: readonly Point[],
  lines: readonly InkedLine[],
  tolerance: number
): [number, number][] {
  const asLaid = corners.map(([x, y]): [number, number] => [x, y]);
  // A corner laid twice over is one corner: its edge has no direction to push along.
  const points = asLaid.filter((point, index) => {
    const next = asLaid[(index + 1) % asLaid.length]!;
    return Math.hypot(next[0] - point[0], next[1] - point[1]) > tolerance;
  });
  const count = points.length;
  if (count < 3 || lines.length === 0) return asLaid;
  let twiceArea = 0;
  for (let index = 0; index < count; index += 1)
    twiceArea += cross(points[index]!, points[(index + 1) % count]!);
  if (Math.abs(twiceArea) <= tolerance * tolerance || crossesItself(points)) return asLaid;
  const turning = Math.sign(twiceArea);
  // Each edge: its direction, its outward side, and how far a line along it reaches out.
  const edges = points.map((from, index) => {
    const to = points[(index + 1) % count]!;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const direction: Point = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    // The inside is to the left of each edge as the outline turns positively, to the right otherwise.
    const outward: Point = [direction[1] * turning, -direction[0] * turning];
    return { direction, outward, reach: reachAlong(from, direction, length, lines, tolerance) };
  });
  if (edges.every((edge) => edge.reach === 0)) return asLaid;
  const outline: [number, number][] = [];
  const put = (point: [number, number]) => {
    const last = outline[outline.length - 1];
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > tolerance)
      outline.push(point);
  };
  points.forEach((corner, index) => {
    const before = edges[(index + count - 1) % count]!;
    const after = edges[index]!;
    const turn = cross(before.direction, after.direction) * turning;
    if (turn < -1e-9 && before.reach > 0 && after.reach > 0) {
      // Turned in, both edges pushed: where they cross, unless they meet so nearly head on that it is far away.
      const met = crossing(
        along(corner, before.outward, before.reach),
        before.direction,
        along(corner, after.outward, after.reach),
        after.direction
      );
      const far = 4 * Math.max(before.reach, after.reach);
      if (met && Math.hypot(met[0] - corner[0], met[1] - corner[1]) <= far) {
        put(met);
        return;
      }
    }
    put(along(corner, before.outward, before.reach));
    put(along(corner, after.outward, after.reach));
  });
  // The first point put may be the last one again, where the outline closes.
  if (outline.length > 1) {
    const [first, last] = [outline[0]!, outline[outline.length - 1]!];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= tolerance) outline.pop();
  }
  return outline;
}

/** Half the widest pen among `lines` lying along the edge from `from`, `length` long in `direction`; 0 for none. */
function reachAlong(
  from: Point,
  direction: Point,
  length: number,
  lines: readonly InkedLine[],
  tolerance: number
): number {
  let reach = 0;
  for (const line of lines) {
    if (line.halfWidth <= reach) continue;
    const [a, b] = [minus(line.a, from), minus(line.b, from)];
    if (Math.abs(cross(direction, a)) > tolerance || Math.abs(cross(direction, b)) > tolerance)
      continue;
    const [start, end] = [dot(direction, a), dot(direction, b)];
    const beside = Math.min(length, Math.max(start, end)) - Math.max(0, Math.min(start, end));
    if (beside > tolerance) reach = line.halfWidth;
  }
  return reach;
}

/** Where the line through `p` along `u` crosses the one through `q` along `v`; null for parallel lines. */
function crossing(p: Point, u: Point, q: Point, v: Point): [number, number] | null {
  const denominator = cross(u, v);
  if (Math.abs(denominator) < 1e-12) return null;
  return along(p, u, cross(minus(q, p), v) / denominator);
}

/** Whether two edges of the closed outline through `points` that share no corner cross. */
function crossesItself(points: readonly Point[]): boolean {
  const count = points.length;
  for (let i = 0; i < count; i += 1) {
    const [a, b] = [points[i]!, points[(i + 1) % count]!];
    for (let j = i + 2; j < count; j += 1) {
      if (i === 0 && j === count - 1) continue;
      const [c, d] = [points[j]!, points[(j + 1) % count]!];
      const [ab, cd] = [minus(b, a), minus(d, c)];
      const d1 = cross(ab, minus(c, a));
      const d2 = cross(ab, minus(d, a));
      const d3 = cross(cd, minus(a, c));
      const d4 = cross(cd, minus(b, c));
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    }
  }
  return false;
}
