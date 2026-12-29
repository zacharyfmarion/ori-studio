import { dropCollinear, type Point } from './coplanarRuns.js';

/** Points nearer than this are one, in px: past the rounding of a cut, and far below a page's precision. */
const SAME = 1e-6;

/** A ring no wider than this on average is what rounding leaves between two pieces, in px. */
const SLIVER = 1e-5;

/**
 * The outline of pieces that tile a region, as rings of one even-odd path.
 *
 * Unlike `outlineOf`, for pieces each cut on its own: a side two of them share may
 * match only to rounding, and one piece's corner may lie along another's side. The
 * web app traces its folded faces by the same rule (`apps/web/src/lib/tiledOutline.ts`),
 * which this package cannot import: to a tolerance its caller gives, and with each
 * hole joined to the ring round it.
 */
export function tiledOutline(pieces: ReadonlyArray<readonly Point[]>): Point[][] {
  const { points, idOf } = distinctPoints();
  const rings = pieces.map((piece) => piece.map(idOf));
  // Each side in the direction it is walked, less the ones two pieces share.
  const sides = new Map<string, { from: number; to: number; count: number }>();
  for (const ring of rings) {
    ring.forEach((start, i) => {
      const stops = [start, ...cornersAlong(points, start, ring[(i + 1) % ring.length]!)];
      for (let k = 0; k + 1 < stops.length; k += 1) {
        const [from, to] = [stops[k]!, stops[k + 1]!];
        if (from === to) continue;
        const back = sides.get(`${to}>${from}`);
        if (back && back.count > 0) {
          back.count -= 1;
          continue;
        }
        const key = `${from}>${to}`;
        const side = sides.get(key);
        if (side) side.count += 1;
        else sides.set(key, { from, to, count: 1 });
      }
    });
  }
  // As many sides leave a point as arrive, so a walk that takes each once closes.
  const leaving = new Map<number, number[]>();
  for (const { from, to, count } of sides.values()) {
    const list = leaving.get(from) ?? [];
    for (let i = 0; i < count; i += 1) list.push(to);
    if (list.length > 0) leaving.set(from, list);
  }
  const outline: Point[][] = [];
  for (const start of leaving.keys()) {
    for (
      let next = leaving.get(start)!.pop();
      next !== undefined;
      next = leaving.get(start)!.pop()
    ) {
      const ring = [points[start]!];
      while (next !== start && next !== undefined) {
        ring.push(points[next]!);
        next = leaving.get(next)?.pop();
      }
      if (!isSliver(ring)) outline.push(dropCollinear(ring));
    }
  }
  return outline;
}

/** Points numbered as they come, one number for all that lie in one place. */
function distinctPoints() {
  const points: Point[] = [];
  const cells = new Map<string, number[]>();
  const idOf = (point: Point): number => {
    const column = Math.floor(point[0] / SAME);
    const row = Math.floor(point[1] / SAME);
    for (let c = column - 1; c <= column + 1; c += 1) {
      for (let r = row - 1; r <= row + 1; r += 1) {
        for (const id of cells.get(`${c},${r}`) ?? []) {
          const [x, y] = points[id]!;
          if (Math.abs(x - point[0]) <= SAME && Math.abs(y - point[1]) <= SAME) return id;
        }
      }
    }
    const id = points.push(point) - 1;
    const key = `${column},${row}`;
    const cell = cells.get(key);
    if (cell) cell.push(id);
    else cells.set(key, [id]);
    return id;
  };
  return { points, idOf };
}

/** The points along the side from one to another, in order, and the other last. */
function cornersAlong(points: readonly Point[], from: number, to: number): number[] {
  const [ax, ay] = points[from]!;
  const [bx, by] = points[to]!;
  const [dx, dy] = [bx - ax, by - ay];
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return [to];
  const [minX, maxX] = [Math.min(ax, bx) - SAME, Math.max(ax, bx) + SAME];
  const [minY, maxY] = [Math.min(ay, by) - SAME, Math.max(ay, by) + SAME];
  const along: Array<{ id: number; at: number }> = [];
  points.forEach(([x, y], id) => {
    if (id === from || id === to || x < minX || x > maxX || y < minY || y > maxY) return;
    if (Math.abs((x - ax) * dy - (y - ay) * dx) > SAME * length) return;
    const at = ((x - ax) * dx + (y - ay) * dy) / length;
    if (at > 0 && at < length) along.push({ id, at });
  });
  return [...along.sort((l, r) => l.at - r.at).map(({ id }) => id), to];
}

function isSliver(ring: readonly Point[]): boolean {
  if (ring.length < 3) return true;
  let area = 0;
  let around = 0;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]!;
    area += (ax * by - bx * ay) / 2;
    around += Math.hypot(bx - ax, by - ay);
  });
  return Math.abs(area) <= SLIVER * around;
}
