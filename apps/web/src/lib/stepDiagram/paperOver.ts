/**
 * The paper over a mark, in the projector's units: the faces over it, each as
 * far as the outside of the line its edge is drawn in.
 *
 * What of a mark is in front may not touch that line, or it would look to lie on
 * the paper's edge, and nothing of what is under the paper may show past it.
 *
 * Pure.
 */
import { dotOutline, type OutlineDot } from './outlineDots';
import type { DiagramProjector, SvgPoint } from './stepDiagramGeometry';
import type { PaperCover } from './stepDiagramModel';

export interface PaperOver {
  /** Whether it has an edge: with none said, it goes on past the drawing from where a mark goes under it. */
  hasEdge: boolean;
  /** Whether a point is under it, or on the line its edge is drawn in. */
  touches(at: SvgPoint): boolean;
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

const EVERYWHERE: PaperOver = {
  hasEdge: false,
  touches: () => true,
  holds: () => true,
  hides: () => true,
};

/**
 * The paper `cover`, which reaches `edge` past its edge in sheet units, over a
 * mark whose dots are `pen` wide.
 */
export function paperOver(
  { cover, edge = 0 }: { cover: PaperCover; edge?: number },
  project: DiagramProjector,
  pen: number
): PaperOver {
  if (cover.length === 0) return EVERYWHERE;
  const faces = cover.map((face) => {
    const ring = face.map((point) => project(point));
    const [xs, ys] = [ring.map(({ x }) => x), ring.map(({ y }) => y)];
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    return { ring, left, right, top: Math.min(...ys), bottom: Math.max(...ys) };
  });
  const touches = (at: SvgPoint) =>
    faces.some(
      ({ ring, left, right, top, bottom }) =>
        at.x >= left && at.x <= right && at.y >= top && at.y <= bottom && insideRing(at, ring)
    );
  const hides = (dot: OutlineDot) => dotOutline(dot, pen).every(touches);
  return {
    hasEdge: true,
    touches,
    hides,
    holds: (dot, gap = DOT_FROM_EDGE) => {
      // From the dot's middle: past its corners, the gap and the line itself.
      const clear = (Math.SQRT1_2 + gap) * pen + 2 * edge * project.scale;
      const { x, y } = dot.at;
      return (
        hides(dot) &&
        ROUND_A_DOT.every((way) => touches({ x: x + clear * way.x, y: y + clear * way.y }))
      );
    },
  };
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
