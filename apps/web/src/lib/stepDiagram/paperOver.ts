/**
 * The paper over a mark, in the projector's units: the faces over it, each as
 * far as the outside of the line its edge is drawn in.
 *
 * What of a mark is in front may not be drawn over that line, or it would look to
 * lie on the paper's edge, and nothing of what is under the paper may show past
 * it. Ink of the line's own colour goes a hair over it, where that cannot be
 * seen and light between the two could be (`GoingUnder.lap`).
 *
 * Pure.
 */
import { dotOutline, type OutlineDot } from './outlineDots';
import type { DiagramProjector, SheetPoint, SvgPoint } from './stepDiagramGeometry';
import type { GoingUnder, PaperCover } from './stepDiagramModel';

export interface PaperOver {
  /** Whether it has an edge: with none said, it goes on past the drawing from where a mark goes under it. */
  hasEdge: boolean;
  /** Whether it hides a mark's ink at a point: that is under it, or on the line its edge is drawn in. */
  touches(at: SvgPoint): boolean;
  /** Whether a point is under it, clear of that line. */
  covers(at: SvgPoint): boolean;
  /** Whether a line from one point to another comes under it, or onto that line. */
  crosses(from: SvgPoint, to: SvgPoint): boolean;
  /** Whether a dot there is under it, at least `gap` pens clear of that line. */
  holds(dot: OutlineDot, gap?: number): boolean;
  /** Whether nothing of a dot there would show past it. */
  hides(dot: OutlineDot): boolean;
}

/** The least gap between a dot and the line of the paper's edge, in pens. */
const DOT_FROM_EDGE = 0.3;
/** The ways out from a dot that its gap is looked for in. */
const ROUND_A_DOT = Array.from({ length: 8 }, (_, i) => {
  const angle = (i * Math.PI) / 4;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

/** How far out a corner of a flap's edge is mitred, in half widths of the pen it is drawn in. */
const EDGE_MITER = 4;

const EVERYWHERE: PaperOver = {
  hasEdge: false,
  touches: () => true,
  covers: () => true,
  crosses: () => true,
  holds: () => true,
  hides: () => true,
};

/** The paper `over` a mark whose dots are `pen` wide. */
export function paperOver(
  over: Pick<GoingUnder, 'cover'> & Partial<GoingUnder>,
  project: DiagramProjector,
  pen: number
): PaperOver {
  const { cover, edge = 0, lap = 0 } = over;
  if (cover.length === 0) return EVERYWHERE;
  const faces = facesOf(cover, project);
  const isOver = within(faces);
  const line = 2 * edge * project.scale;
  const isOverRound = ({ x, y }: SvgPoint, by: number) =>
    ROUND_A_DOT.every((way) => isOver({ x: x + by * way.x, y: y + by * way.y }));
  const hides = (dot: OutlineDot) => dotOutline(dot, pen).every(isOver);
  return {
    hasEdge: true,
    touches: lap > 0 ? within(facesOf(coverOfInk(over), project)) : isOver,
    covers: (at) => isOverRound(at, line),
    crosses: (from, to) => isOver(from) || faces.some((face) => meetsFace(from, to, face)),
    hides,
    // From the dot's middle: past its corners, the gap and the line itself.
    holds: (dot, gap = DOT_FROM_EDGE) =>
      hides(dot) && isOverRound(dot.at, (Math.SQRT1_2 + gap) * pen + line),
  };
}

/** Some paper as far as it hides a mark's ink, which goes `lap` over the line it ends in. */
export function coverOfInk({ cover, lap = 0 }: Pick<GoingUnder, 'cover' | 'lap'>): PaperCover {
  return lap > 0 ? cover.map((ring) => grown(ring, -lap)) : cover;
}

/**
 * A convex ring with each side moved out by a distance, its corners mitred as a
 * pen's are, a sharp one cut across; or moved back in by some of one it had been
 * moved out by.
 */
export function grown(ring: readonly SheetPoint[], by: number): [number, number][] {
  const corners = ring.filter(([x, y], i) => {
    const [px, py] = ring[(i || ring.length) - 1]!;
    return Math.hypot(x - px, y - py) > 1e-9;
  });
  if (by === 0 || corners.length < 3) return ring.map(([x, y]) => [x, y]);
  const next = (i: number) => corners[(i + 1) % corners.length]!;
  const turn = Math.sign(
    corners.reduce((sum, [x, y], i) => sum + x * next(i)[1] - next(i)[0] * y, 0)
  );
  const out = corners.map(([x, y], i): SheetPoint => {
    const [nx, ny] = next(i);
    const long = Math.hypot(nx - x, ny - y);
    return [(turn * (ny - y)) / long, (turn * (x - nx)) / long];
  });
  const moved = ([x, y]: SheetPoint, way: SheetPoint, far: number): [number, number] => [
    x + way[0] * far,
    y + way[1] * far,
  ];
  return corners.flatMap((corner, i) => {
    const [before, after] = [out[(i || corners.length) - 1]!, out[i]!];
    const both: SheetPoint = [before[0] + after[0], before[1] + after[1]];
    // The mitre stands `by` over the cosine of half the turn out, which is half as long as `both`.
    const cosine = Math.hypot(...both) / 2;
    return cosine * EDGE_MITER >= 1
      ? [moved(corner, both, by / (2 * cosine * cosine))]
      : [moved(corner, before, by), moved(corner, after, by)];
  });
}

/** A ring of a cover as it is drawn, and the box round it. */
interface Face {
  ring: readonly SvgPoint[];
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function facesOf(cover: PaperCover, project: DiagramProjector): Face[] {
  return cover.map((face) => {
    const ring = face.map((point) => project(point));
    const [xs, ys] = [ring.map(({ x }) => x), ring.map(({ y }) => y)];
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    return { ring, left, right, top: Math.min(...ys), bottom: Math.max(...ys) };
  });
}

/** Whether a point is in any of some faces. */
function within(faces: readonly Face[]): (at: SvgPoint) => boolean {
  return (at) =>
    faces.some(
      ({ ring, left, right, top, bottom }) =>
        at.x >= left && at.x <= right && at.y >= top && at.y <= bottom && insideRing(at, ring)
    );
}

/** Whether a line from `a` to `b` meets any side of a face. */
function meetsFace(a: SvgPoint, b: SvgPoint, { ring, left, right, top, bottom }: Face): boolean {
  if (Math.max(a.x, b.x) < left || Math.min(a.x, b.x) > right) return false;
  if (Math.max(a.y, b.y) < top || Math.min(a.y, b.y) > bottom) return false;
  const side = (p: SvgPoint, q: SvgPoint, at: SvgPoint) =>
    (q.x - p.x) * (at.y - p.y) - (q.y - p.y) * (at.x - p.x) > 0;
  return ring.some((c, i) => {
    const d = ring[(i + 1) % ring.length]!;
    return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
  });
}

/** Whether a point lies inside a ring (even-odd). */
function insideRing({ x, y }: SvgPoint, ring: readonly SvgPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [a, b] = [ring[i]!, ring[j]!];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
