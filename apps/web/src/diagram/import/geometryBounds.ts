import type { CpGeometryTransport } from '../../engine/oristudioCpGeometry';
import type { IndexedBounds } from '../../lib/boundsIndex';
const coordinate = (v: number | { 0: number }) => (typeof v === 'number' ? v : v[0]);
/** A pattern's bounds. Throws for an empty one, or one with a coordinate that is not a number. */
export function geometryBounds(g: CpGeometryTransport): IndexedBounds {
  const b = contentBounds(g);
  if (!b) throw new Error('Empty crease pattern');
  return b;
}
/** The pattern's bounds, or null for one with nothing in it. */
function contentBounds(g: CpGeometryTransport): IndexedBounds | null {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const point = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Non-finite geometry');
    b.minX = Math.min(b.minX, x);
    b.maxX = Math.max(b.maxX, x);
    b.minY = Math.min(b.minY, y);
    b.maxY = Math.max(b.maxY, y);
  };
  for (const coords of [g.segEndpoints, g.auxEndpoints, g.pointCoords])
    for (let i = 0; i < coords.length; i += 2) point(coords[i]!, coords[i + 1]!);
  for (let i = 0; i < g.circleData.length; i += 3) {
    const [x, y, r] = g.circleData.subarray(i, i + 3);
    point(x! - Math.abs(r!), y! - Math.abs(r!));
    point(x! + Math.abs(r!), y! + Math.abs(r!));
  }
  for (const text of g.tail.texts) point(coordinate(text.x), coordinate(text.y));
  return Number.isFinite(b.minX) ? b : null;
}
