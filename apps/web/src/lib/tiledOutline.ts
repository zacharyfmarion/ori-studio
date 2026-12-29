/**
 * The outline of polygons that tile a region edge to edge without
 * overlapping — the cells of one arrangement, as a folded state's subfaces
 * are — as rings that a nonzero fill tones the region by, and nothing else.
 *
 * Every piece's edges, turned counter-clockwise, are split wherever another
 * piece's corner lies on them, so an edge two pieces share runs both ways
 * and cancels; what is left is the region's boundary, chained into rings —
 * round the region counter-clockwise, round a hole in it clockwise — and a
 * hole joined to the ring round it by a cut there and back, so each ring is
 * one polygon. Corners within `tolerance` of each other are one, and a corner
 * on a straight run is dropped.
 *
 * The simulator package outlines what shows of its faces by the same rule
 * (`packages/origami-simulator/src/tiledOutline.ts`), which it cannot import from
 * here, as the rings of one even-odd path.
 *
 * Pure.
 */
import { twiceSignedArea, type Point } from './geometry';

const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });

/**
 * How far along `a` → `b` the point `p` lies, from 0 to 1, when it lies on
 * the segment within `tolerance` and clear of both ends; null otherwise.
 */
function strictlyOn(a: Point, b: Point, p: Point, tolerance: number): number | null {
  const ab = minus(b, a);
  const length = Math.hypot(ab.x, ab.y);
  if (!(length > tolerance)) return null;
  const t = dot(minus(p, a), ab) / (length * length);
  if (t * length <= tolerance || (1 - t) * length <= tolerance) return null;
  return Math.abs(cross(ab, minus(p, a))) / length <= tolerance ? t : null;
}

/** Whether `p` lies on one of `ring`'s edges, within `tolerance`. */
function onRing(ring: readonly Point[], p: Point, tolerance: number): boolean {
  return ring.some((a, i) => {
    const ab = minus(ring[(i + 1) % ring.length]!, a);
    const length2 = dot(ab, ab);
    const t = length2 > 0 ? Math.min(1, Math.max(0, dot(minus(p, a), ab) / length2)) : 0;
    return Math.hypot(p.x - (a.x + ab.x * t), p.y - (a.y + ab.y * t)) <= tolerance;
  });
}

/** Whether `p` lies inside `ring`, whichever way round it runs (even–odd). */
function insideRing(ring: readonly Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Whether `p` lies inside `ring` or on it, within `tolerance`. */
function insideOrOn(ring: readonly Point[], p: Point, tolerance: number): boolean {
  return onRing(ring, p, tolerance) || insideRing(ring, p);
}

/** Whether the open segments p–q and r–s cross at a point inside both. */
function segmentsCross(p: Point, q: Point, r: Point, s: Point): boolean {
  const d1 = cross(minus(q, p), minus(r, p));
  const d2 = cross(minus(q, p), minus(s, p));
  const d3 = cross(minus(s, r), minus(p, r));
  const d4 = cross(minus(s, r), minus(q, r));
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** `ring` with every corner on a straight run between its neighbours dropped. */
function withoutStraightCorners(ring: readonly Point[], tolerance: number): Point[] {
  const points = [...ring];
  let dropped = true;
  while (dropped && points.length > 3) {
    dropped = false;
    for (let i = 0; i < points.length; i += 1) {
      const before = points[(i + points.length - 1) % points.length]!;
      const at = points[i]!;
      const after = points[(i + 1) % points.length]!;
      const run = minus(after, before);
      const length = Math.hypot(run.x, run.y);
      if (!(length > 0)) continue;
      const between = dot(minus(at, before), run) > 0 && dot(minus(at, after), run) < 0;
      if (between && Math.abs(cross(run, minus(at, before))) / length <= tolerance) {
        points.splice(i, 1);
        dropped = true;
        break;
      }
    }
  }
  return points;
}

/**
 * `hole` joined to `outer` by the shortest cut between a corner of each that
 * crosses no edge of either, nor of `others`: the outer ring run to the cut,
 * across it, round the hole, and back. Null when no cut is clear.
 */
function bridged(
  outer: readonly Point[],
  hole: readonly Point[],
  others: readonly (readonly Point[])[],
  tolerance: number
): Point[] | null {
  const rings = [outer, hole, ...others];
  const pairs: { o: number; h: number; apart: number }[] = [];
  for (let o = 0; o < outer.length; o += 1) {
    for (let h = 0; h < hole.length; h += 1) {
      const apart = Math.hypot(outer[o]!.x - hole[h]!.x, outer[o]!.y - hole[h]!.y);
      pairs.push({ o, h, apart });
    }
  }
  pairs.sort((a, b) => a.apart - b.apart);
  for (const { o, h } of pairs) {
    const from = outer[o]!;
    const to = hole[h]!;
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    // Through the region: not out of the outer ring, nor into the hole.
    if (!insideOrOn(outer, middle, tolerance)) continue;
    if (insideRing(hole, middle) && !onRing(hole, middle, tolerance)) continue;
    const clear = rings.every((ring) =>
      ring.every((a, i) => !segmentsCross(from, to, a, ring[(i + 1) % ring.length]!))
    );
    if (!clear) continue;
    const round = [...hole.slice(h), ...hole.slice(0, h)];
    return [...outer.slice(0, o + 1), ...round, to, from, ...outer.slice(o + 1)];
  }
  return null;
}

/** An edge, from one corner to another. */
type Edge = readonly [number, number];

/** `edges` without the ones that run back along each other, pair by pair. */
function uncancelled(edges: readonly Edge[]): Edge[] {
  const count = new Map<string, number>();
  const key = (a: number, b: number) => `${a} ${b}`;
  for (const [a, b] of edges) {
    const back = count.get(key(b, a)) ?? 0;
    if (back > 0) count.set(key(b, a), back - 1);
    else count.set(key(a, b), (count.get(key(a, b)) ?? 0) + 1);
  }
  return edges.filter(([a, b]) => {
    const left = count.get(key(a, b)) ?? 0;
    count.set(key(a, b), left - 1);
    return left > 0;
  });
}

/**
 * The boundary of the region `pieces` tile edge to edge without overlapping (see
 * the module docs): counter-clockwise round each part of it, and clockwise round
 * each hole in one.
 */
export function tiledLoops(pieces: readonly (readonly Point[])[], tolerance: number): Point[][] {
  const corners: Point[] = [];
  // The corners pieces share are mostly one to the bit, and found by that.
  const met = new Map<string, number>();
  const cornerOf = (p: Point): number => {
    const key = `${p.x},${p.y}`;
    const before = met.get(key);
    if (before !== undefined) return before;
    let corner = corners.findIndex(
      (q) => Math.abs(q.x - p.x) <= tolerance && Math.abs(q.y - p.y) <= tolerance
    );
    if (corner < 0) corner = corners.push({ x: p.x, y: p.y }) - 1;
    met.set(key, corner);
    return corner;
  };
  // Each piece's corners counter-clockwise, a corner repeated dropped.
  const rings: number[][] = [];
  for (const piece of pieces) {
    if (piece.length < 3 || !(Math.abs(twiceSignedArea(piece)) > tolerance * tolerance)) continue;
    const ordered = twiceSignedArea(piece) < 0 ? [...piece].reverse() : piece;
    const ring: number[] = [];
    for (const p of ordered) {
      const corner = cornerOf(p);
      if (ring[ring.length - 1] !== corner) ring.push(corner);
    }
    while (ring.length > 1 && ring[0] === ring[ring.length - 1]) ring.pop();
    if (ring.length >= 3) rings.push(ring);
  }
  // An edge two pieces share runs both ways, and the pair cancels: each shared whole first, which leaves few to split.
  const whole = uncancelled(
    rings.flatMap((ring) => ring.map((a, i): Edge => [a, ring[(i + 1) % ring.length]!]))
  );
  // The rest split where another piece's corner lies on them.
  const edges = whole.flatMap(([a, b]) => {
    const splits: { corner: number; t: number }[] = [];
    for (let corner = 0; corner < corners.length; corner += 1) {
      if (corner === a || corner === b) continue;
      const t = strictlyOn(corners[a]!, corners[b]!, corners[corner]!, tolerance);
      if (t !== null) splits.push({ corner, t });
    }
    splits.sort((x, y) => x.t - y.t);
    const along = [a, ...splits.map(({ corner }) => corner), b];
    return along.slice(1).map((to, i): Edge => [along[i]!, to]);
  });
  const outgoing = new Map<number, number[]>();
  for (const [a, b] of uncancelled(edges)) {
    const list = outgoing.get(a) ?? [];
    list.push(b);
    outgoing.set(a, list);
  }
  // Chained into rings: at a corner two parts of the region meet at, the
  // sharpest turn left, which keeps to the part it came round.
  const loops: Point[][] = [];
  for (;;) {
    const start = [...outgoing.entries()].find(([, list]) => list.length > 0)?.[0];
    if (start === undefined) break;
    const loop = [start];
    let previous = start;
    let current = outgoing.get(start)!.pop()!;
    let closed = false;
    for (let guard = 0; guard <= edges.length; guard += 1) {
      if (current === start) {
        closed = true;
        break;
      }
      loop.push(current);
      const options = outgoing.get(current);
      if (!options || options.length === 0) break;
      const incoming = minus(corners[current]!, corners[previous]!);
      let best = 0;
      let bestTurn = -Infinity;
      for (const [index, option] of options.entries()) {
        const outgoingRun = minus(corners[option]!, corners[current]!);
        const turn =
          option === previous
            ? -Math.PI
            : Math.atan2(cross(incoming, outgoingRun), dot(incoming, outgoingRun));
        if (turn > bestTurn) {
          bestTurn = turn;
          best = index;
        }
      }
      previous = current;
      current = options.splice(best, 1)[0]!;
    }
    if (!closed) continue;
    const points = withoutStraightCorners(
      loop.map((corner) => corners[corner]!),
      tolerance
    );
    if (points.length >= 3 && Math.abs(twiceSignedArea(points)) > tolerance * tolerance) {
      loops.push(points);
    }
  }
  return loops;
}

/**
 * The outline of `pieces`, which tile a region edge to edge without
 * overlapping (see the module docs): one ring per part of the region that
 * touches no other but at a corner, a hole in it joined to it by a cut there
 * and back. Each ring is the region's way round, counter-clockwise; none for
 * pieces that close no area.
 */
export function tiledOutline(pieces: readonly (readonly Point[])[], tolerance: number): Point[][] {
  const loops = tiledLoops(pieces, tolerance);
  // Each hole joined to the smallest ring round it.
  const outers = loops.filter((loop) => twiceSignedArea(loop) > 0);
  const holes = loops.filter((loop) => twiceSignedArea(loop) < 0);
  const joined = outers.map((outer) => ({ ring: outer, area: twiceSignedArea(outer) }));
  for (const [index, hole] of holes.entries()) {
    const round = joined
      .filter(({ ring }) => hole.every((p) => insideOrOn(ring, p, tolerance)))
      .sort((a, b) => a.area - b.area)[0];
    if (!round) continue;
    const rest = holes.slice(index + 1);
    const ring = bridged(round.ring, hole, rest, tolerance);
    if (ring) round.ring = ring;
  }
  return joined.map(({ ring }) => ring);
}
