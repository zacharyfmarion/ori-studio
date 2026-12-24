/**
 * The paper over a mark, which hides what of it is under there: the faces of the
 * flaps it goes under, each as far as the outside of the line its edge is drawn
 * in, so that nothing in front is drawn over that line, but for a hair that
 * keeps light from showing between them. Where it goes under at a fold line the
 * paper ends there, as far as the outside of that.
 *
 * In rings, each convex. In the whole picture's units.
 *
 * Pure.
 */
import { convexHull } from '../../lib/geometry';
import type { PicturePoint } from './annotationModel';
import { crossing } from './behindFlaps';
import { convexPieces, isConvexRing, piecesWithin } from './faceOverlap';
import type { Run, Side } from './markDepth';
import { pictureCover } from './pictureFlaps';
import type { PictureCover } from './pictureGeometry';

/** A fold line of a step, and half the pen it is drawn in. */
export type FoldLine = readonly [from: PicturePoint, to: PicturePoint, half?: number];

type Ring = readonly PicturePoint[];

/** The least angle at which a mark is cut along the fold line it crosses, as its sine. */
const CUT_ALONG_FOLD = Math.sin(Math.PI / 6);
/** How much of half the pen a flap's edge is drawn in goes over what is in front there. */
const LAP = 0.2;
/** How far out a corner of a flap's edge is mitred, in half widths of the pen it is drawn in. */
const EDGE_MITER = 4;
/** Longer than any picture. */
const FAR = 10;

/** The point `by` off from another, the way `way` runs. */
export function aside([x, y]: PicturePoint, way: PicturePoint, by: number): PicturePoint {
  return [x + way[0] * by, y + way[1] * by];
}

/** Some faces as far as they lie on the paper `reached`, a convex ring, each with the line `edge` to either side of its edge. */
export function facesWithin(
  faces: readonly PictureCover[],
  reached: Ring,
  edge: number
): PicturePoint[][] {
  const [minX, minY, maxX, maxY] = pictureCover(reached, 0).box;
  return faces.flatMap(({ box: [x0, y0, x1, y1], ring }) =>
    x0 < maxX && x1 > minX && y0 < maxY && y1 > minY
      ? piecesWithin(convexParts(ring), reached).map((part) => grown(part, (1 - LAP) * edge))
      : []
  );
}

/**
 * The paper along a run of a line, `wide` to either side of it and past the
 * line's own ends, in convex rings. Where the run starts or ends at `cut`, it is
 * trimmed along the fold line there, or, with none or one too nearly in line
 * with the way it runs, square across. `edge` is what the faces on it get round
 * them, for which a fold line's own pen is made up.
 */
export function paperAlong(
  line: readonly Side[],
  wide: number,
  { cut, edge }: { cut?: { at: number; fold: FoldLine | null }; edge: number }
): (run: Run) => Ring[] {
  const sides = line.filter(({ run }) => run > 0);
  const last = sides[sides.length - 1]!;
  const far = last.start + last.run;
  const between = (one: number, other: number): PicturePoint[] => {
    const [from, to] = [Math.min(one, other), Math.max(one, other)];
    const corners = sides.flatMap((side, i) => {
      const { a, b, start, run } = side;
      const begins = i === 0 ? from : Math.max(from, start);
      const ends = side === last ? to : Math.min(to, start + run);
      if (ends < begins) return [];
      const way = wayOf(side);
      return [begins, ends].flatMap((at) => {
        const share = (at - start) / run;
        const middle: PicturePoint = [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
        return [wide, -wide].map((by) => aside(middle, [-way[1], way[0]], by));
      });
    });
    return convexHull(corners.map(([x, y]) => ({ x, y }))).map(({ x, y }) => [x, y]);
  };
  const beside = (at: number, way: 1 | -1) => {
    if (!cut?.fold) return null;
    const [dx, dy] = wayOf(sides.find(({ start, run }) => start + run >= at) ?? last);
    return besideFold(cut.fold, [way * dx, way * dy], (cut.fold[2] ?? edge) - edge);
  };
  /** How far along the line a fold line it is cut along can take to cross it. */
  const slant = (wide * Math.sqrt(1 - CUT_ALONG_FOLD ** 2)) / CUT_ALONG_FOLD;
  return ([start, end]) => {
    const [from, to] = [start > 0 ? start : -wide, end < far ? end : far + wide];
    const way = start === cut?.at ? 1 : end === cut?.at ? -1 : null;
    const [first, other] = way === -1 ? [to, from] : [from, to];
    const side = way && beside(first, way);
    if (!side) return [between(from, to)];
    // Trimmed only near by: a line that bends back over the fold line is still under the paper.
    const at = (past: number) => first + way * past;
    const long = Math.abs(other - first);
    const near = between(at(-slant), at(Math.min(long, slant + wide)));
    const rest = long > slant ? [between(at(slant), other)] : [];
    return [...piecesWithin([near], side), ...rest];
  };
}

/**
 * All the paper to the side of a fold line that `toward`, of length 1, points
 * to, and `past` over it. Null for a line too nearly in line with that to cut a
 * mark along.
 */
function besideFold([a, b]: FoldLine, toward: PicturePoint, past: number): Ring | null {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const along: PicturePoint = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const steep = along[0] * toward[1] - along[1] * toward[0];
  if (!(Math.abs(steep) >= CUT_ALONG_FOLD)) return null;
  const over: PicturePoint = [-along[1] * Math.sign(steep), along[0] * Math.sign(steep)];
  const start = aside(a, over, -past);
  const [c, d] = [aside(start, along, -FAR), aside(start, along, FAR)];
  return [c, d, aside(d, over, FAR), aside(c, over, FAR)];
}

/** The way a side of a line runs, of length 1. */
function wayOf({ a, b }: Side): PicturePoint {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
}

/** A face in convex parts, one a Layer Spread drew crossing itself too. */
function convexParts(ring: Ring): readonly Ring[] {
  return isConvexRing(ring) ? [ring] : uncrossed(ring).flatMap(convexPieces);
}

/** A ring that crosses itself as the ones it goes round between its crossings. */
function uncrossed(ring: Ring): Ring[] {
  const side = (i: number) => [ring[i]!, ring[(i + 1) % ring.length]!] as const;
  for (let i = 0; i < ring.length; i += 1) {
    for (let j = i + 2; j < ring.length - (i === 0 ? 1 : 0); j += 1) {
      const [[a, b], [c, d]] = [side(i), side(j)];
      const met = crossing(a, b, c, d);
      if (!met || met.t <= 0 || met.t >= 1 || met.u <= 0 || met.u >= 1) continue;
      const at: PicturePoint = [a[0] + (b[0] - a[0]) * met.t, a[1] + (b[1] - a[1]) * met.t];
      return [
        ...uncrossed([at, ...ring.slice(i + 1, j + 1)]),
        ...uncrossed([...ring.slice(0, i + 1), at, ...ring.slice(j + 1)]),
      ];
    }
  }
  return [ring];
}

/** A convex ring with each side moved out by a distance, its corners mitred as a pen's are, a sharp one cut across. */
function grown(ring: Ring, by: number): PicturePoint[] {
  const corners = ring.filter(([x, y], i) => {
    const [px, py] = ring[(i || ring.length) - 1]!;
    return Math.hypot(x - px, y - py) > 1e-9;
  });
  if (!(by > 0) || corners.length < 3) return [...ring];
  const next = (i: number) => corners[(i + 1) % corners.length]!;
  const turn = Math.sign(
    corners.reduce((sum, [x, y], i) => sum + x * next(i)[1] - next(i)[0] * y, 0)
  );
  const out = corners.map(([x, y], i): PicturePoint => {
    const [nx, ny] = next(i);
    const long = Math.hypot(nx - x, ny - y);
    return [(turn * (ny - y)) / long, (turn * (x - nx)) / long];
  });
  return corners.flatMap((corner, i) => {
    const [before, after] = [out[(i || corners.length) - 1]!, out[i]!];
    const both: PicturePoint = [before[0] + after[0], before[1] + after[1]];
    // The mitre stands `by` over the cosine of half the turn out, which is half as long as `both`.
    const cosine = Math.hypot(...both) / 2;
    return cosine * EDGE_MITER >= 1
      ? [aside(corner, both, by / (2 * cosine * cosine))]
      : [aside(corner, before, by), aside(corner, after, by)];
  });
}
