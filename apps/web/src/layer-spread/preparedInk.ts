import { faceLineSegments, faceWeights, type Point3, type Triangle } from '@oristudio/layer-spread';
import {
  sourcePoint,
  type ConnectedSpreadSource,
} from '../cp-workspace/folded/connectedSpreadSource';
import type { PaperItem, PaperLineItem, ScenePoint } from '../lib/paper/paperScene';
import { creaseJoins, type CreaseJoins } from '../lib/paper/wholeCreases';
interface Sample {
  ids: Triangle;
  weights: Point3;
}
interface PreparedInk {
  /** The piece, its ends where the fold has them. */
  line: PaperLineItem;
  face: number;
  ids: Triangle;
  a: Point3;
  b: Point3;
  wholeA: Sample | null;
  wholeB: Sample | null;
  /** Where this piece's ends sit along its whole crease, 0 at the crease's
   * start and 1 at its end. Null without a crease longer than the piece. */
  span: [number, number] | null;
  joined: [boolean, boolean];
}
const cache = new WeakMap<ConnectedSpreadSource, WeakMap<readonly PaperItem[], PreparedInk[]>>();

/** Ink's material-space interpolation never changes with amount, reveal or
 * camera. Split and locate it once, then only interpolate during a frame. */
export function preparedInk(
  source: ConnectedSpreadSource,
  items: readonly PaperItem[]
): PreparedInk[] {
  let byInk = cache.get(source);
  if (!byInk) {
    byInk = new WeakMap();
    cache.set(source, byInk);
  }
  const cached = byInk.get(items);
  if (cached) return cached;
  const result: PreparedInk[] = [];
  for (const line of items) {
    if (line.kind !== 'line' || line.face === undefined) continue;
    const { face, whole } = line;
    const at = (p: readonly number[]) =>
      faceWeights(source.input, face, sourcePoint(source, { x: p[0]!, y: p[1]! }));
    const wholeA = whole ? at(whole.a) : null,
      wholeB = whole ? at(whole.b) : null;
    const from = sourcePoint(source, { x: line.a[0], y: line.a[1] }),
      to = sourcePoint(source, { x: line.b[0], y: line.b[1] });
    // A crease can run on into faces this piece is not in, where no triangle
    // of this face holds its ends. Its share of the crease is still known.
    const start = whole ? sourcePoint(source, { x: whole.a[0], y: whole.a[1] }) : null,
      end = whole ? sourcePoint(source, { x: whole.b[0], y: whole.b[1] }) : null;
    const length2 = start && end ? (end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2 : 0;
    const along = (t: number): number =>
      ((from[0] + t * (to[0] - from[0]) - start![0]) * (end![0] - start![0]) +
        (from[1] + t * (to[1] - from[1]) - start![1]) * (end![1] - start![1])) /
      length2;
    const onLine = (t: number): ScenePoint => [
      line.a[0] + t * (line.b[0] - line.a[0]),
      line.a[1] + t * (line.b[1] - line.a[1]),
    ];
    for (const segment of faceLineSegments(source.input, face, from, to))
      result.push({
        line: {
          ...line,
          a: onLine(segment.lo),
          b: onLine(segment.hi),
          onBoundary: [
            segment.lo === 0 && line.onBoundary[0],
            segment.hi === 1 && line.onBoundary[1],
          ],
        },
        face,
        ids: segment.ids,
        a: segment.wa,
        b: segment.wb,
        wholeA,
        wholeB,
        span: length2 > 0 ? [along(segment.lo), along(segment.hi)] : null,
        joined: [
          segment.lo > 0 || line.joined?.[0] === true,
          segment.hi < 1 || line.joined?.[1] === true,
        ],
      });
  }
  byInk.set(items, result);
  return result;
}

const joinsCache = new WeakMap<readonly PreparedInk[], CreaseJoins>();

/**
 * How the pieces of `ink`'s aux creases join, in their order in it: as fixed
 * as the pieces are, so found once. Ends within `near` of each other, in the
 * fold's units, are one place.
 */
export function preparedAuxJoins(
  { input }: ConnectedSpreadSource,
  ink: readonly PreparedInk[],
  near: number
): CreaseJoins {
  let joins = joinsCache.get(ink);
  if (!joins) {
    const pieces = ink.flatMap(({ line: { role, a, b, onBoundary }, face }) =>
      role === 'aux' ? [{ a, b, onBoundary, layer: input.planeGroups?.[face] ?? face }] : []
    );
    joins = creaseJoins(pieces, near);
    joinsCache.set(ink, joins);
  }
  return joins;
}
