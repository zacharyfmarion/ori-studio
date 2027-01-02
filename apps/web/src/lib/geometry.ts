export interface Point {
  x: number;
  y: number;
}

export interface PlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest rect holding both. */
export function unionPlotRect(a: PlotRect, b: PlotRect): PlotRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

export function paperToSvg(point: Point, rect: PlotRect): Point {
  return {
    x: rect.x + point.x * rect.width,
    y: rect.y + (1 - point.y) * rect.height,
  };
}

export function svgToPaper(point: Point, rect: PlotRect): Point {
  return {
    x: (point.x - rect.x) / rect.width,
    y: 1 - (point.y - rect.y) / rect.height,
  };
}

export function clampPaperPoint(point: Point): Point {
  return {
    x: Math.min(1, Math.max(0, point.x)),
    y: Math.min(1, Math.max(0, point.y)),
  };
}

/**
 * A turn about the origin by `degrees`, clockwise on a y-down page (the
 * canvas's, and an SVG's): the identity for a whole number of turns.
 */
export function turnClockwise(degrees: number): (point: Point) => Point {
  if (degrees % 360 === 0) return (point) => point;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return ({ x, y }) => ({ x: x * cos - y * sin, y: x * sin + y * cos });
}

/** How far `point` is from the segment `a`–`b`, each an `[x, y]` pair. */
export function distanceToSegment(
  point: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number]
): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t =
    length > 0
      ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length))
      : 0;
  return Math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dy));
}

export function formatNumber(value: number, digits = 3): string {
  return value.toFixed(digits).replace(/\.?0+$/, '');
}

/** Twice the signed area a ring closes: positive when it runs counter-clockwise (x right, y up). */
export function twiceSignedArea(ring: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return twice;
}

/** The convex hull of `points`, counter-clockwise (Andrew's monotone chain). */
export function convexHull(points: readonly Point[]): Point[] {
  if (points.length < 3) return [...points];
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (source: readonly Point[]) => {
    const out: Point[] = [];
    for (const p of source) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out;
  };
  const lower = half(sorted);
  const upper = half([...sorted].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
