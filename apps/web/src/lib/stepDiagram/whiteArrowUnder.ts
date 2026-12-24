/**
 * A white or solid arrow with a Depth (`WhiteArrowUnder`), as it is drawn, in
 * the projector's units.
 *
 * What of it is in front is drawn as ever, clipped by the paper over it. Under
 * the paper its outline goes on in dots, or, left out, not at all; nothing is
 * filled there, white or black.
 *
 * A tip that goes under reaches at least a quarter of its head past the edge,
 * as a fold arrow's does, and one that would stop nearer is run straight on to
 * there, so that going under always shows. Left out, the arrow is laid as
 * though its path ended there, at the size the whole arrow is drawn at: smaller
 * only where that would leave no more than a stub of its shaft in front.
 *
 * Pure.
 */
import {
  measurePath,
  pathPointAt,
  pathTangentAt,
  trimPath,
  type Cubic,
  type PathMeasure,
  type Vec2,
} from '../cubicBezier';
import {
  polylinePieces,
  projectPath,
  whiteArrowDrawn,
  whiteArrowFit,
  whiteArrowOutline,
  whiteArrowSize,
  WHITE_ARROW_FLATTEN_INK,
  type DiagramProjector,
  type SvgPoint,
} from './stepDiagramGeometry';
import type { DiagramHeadCover, StepDiagramPrimitive } from './stepDiagramModel';

/** How much of its head a tip reaches past the edge it goes under: as much as a fold arrow's (`HEAD_TUCK_MM`). */
export const WHITE_ARROW_TUCK = 0.25;
/** The least of its shaft one left out past an edge shows in front of it, in necks. */
const LEAST_STUB = 0.5;
/** The least turn, in radians, that is a corner of an outline to the eye; the runs of a curve turn less. */
const CORNER_TURN = (20 * Math.PI) / 180;

export interface WhiteArrowInk {
  /** Its outline, whole: the paper over it clips what is drawn of it. */
  outline: SvgPoint[];
  /** What of its outline is dotted, each run of it between two corners apart. */
  dotted: { points: SvgPoint[]; length: number }[];
}

/** A white arrow as it is drawn; null for a path of no length, and one left out with none of it in front. */
export function whiteArrowInk(
  { path, width, tail, under }: Extract<StepDiagramPrimitive, { kind: 'white-arrow' }>,
  project: DiagramProjector
): WhiteArrowInk | null {
  if (!under) {
    const outline = whiteArrowDrawn(path, width, tail, project);
    return outline && { outline, dotted: [] };
  }
  const whole = measurePath(projectPath(path, project));
  const size = whiteArrowSize(width, project);
  let fit = whiteArrowFit(whole.length, size);
  let end = whole.length;
  if (under.tip !== undefined) {
    const edge = under.tip * whole.length;
    const shown = (1 - WHITE_ARROW_TUCK) * size.headLength + LEAST_STUB * size.neck;
    if (under.leftOut) fit = Math.min(fit, edge / shown);
    const tucked = edge + WHITE_ARROW_TUCK * size.headLength * fit;
    end = under.leftOut ? tucked : Math.max(end, tucked);
  }
  if (!(fit > 0)) return null;
  const flatness = WHITE_ARROW_FLATTEN_INK * project.ink;
  const ring = whiteArrowOutline(pathTo(whole, end), size, tail, flatness, fit);
  if (!ring) return null;
  const outline = ring.map(([x, y]) => ({ x, y }));
  return { outline, dotted: under.leftOut ? [] : runsUnder(outline, under.cover, project) };
}

/** A path as far as `end` along it, and straight on past its own. */
function pathTo(path: PathMeasure, end: number): readonly Cubic[] {
  if (end <= path.length) return end === path.length ? path.path : trimPath(path, 0, end);
  const [x, y] = pathPointAt(path, path.length);
  const [dx, dy] = pathTangentAt(path, path.length) ?? [1, 0];
  const on = (share: number): Vec2 => [
    x + dx * (end - path.length) * share,
    y + dy * (end - path.length) * share,
  ];
  return [...path.path, [on(0), on(1 / 3), on(2 / 3), on(1)]];
}

/** The runs of an outline that are under any of the rings `cover`, each convex, cut at the outline's corners. */
function runsUnder(
  outline: readonly SvgPoint[],
  cover: DiagramHeadCover,
  project: DiagramProjector
): WhiteArrowInk['dotted'] {
  const rings = cover.map((ring) => ring.map((point) => project(point)));
  return sidesOf(outline).flatMap((side) => {
    let length = 0;
    const inside = side.slice(1).flatMap((b, i) => {
      const [a, start] = [side[i]!, length];
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      length += long;
      return rings.flatMap((ring) => {
        const run = runInside(a, b, ring);
        return run ? [[start + run[0] * long, start + run[1] * long]] : [];
      });
    });
    const shares = inside.map(([from, to]) => [from! / length, to! / length] as const);
    return polylinePieces(side, length, shares).filter(({ hidden }) => hidden);
  });
}

/** An outline's sides, from each of its corners to the next. */
function sidesOf(outline: readonly SvgPoint[]): SvgPoint[][] {
  const at = (i: number) => outline[(i + outline.length) % outline.length]!;
  const turns = (i: number) => {
    const [a, b, c] = [at(i - 1), at(i), at(i + 1)];
    const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y];
    return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) > CORNER_TURN;
  };
  const corners = outline.flatMap((_, i) => (turns(i) ? [i] : []));
  if (corners.length === 0) return [[...outline, at(0)]];
  return corners.map((corner, k) => {
    const next = corners[k + 1] ?? corners[0]! + outline.length;
    return Array.from({ length: next - corner + 1 }, (_, i) => at(corner + i));
  });
}

/** From how far to how far along `a`→`b`, as shares of it, it is inside a convex ring; null where it is not. */
function runInside(
  a: SvgPoint,
  b: SvgPoint,
  ring: readonly SvgPoint[]
): readonly [number, number] | null {
  const next = (i: number) => ring[(i + 1) % ring.length]!;
  const turn = Math.sign(ring.reduce((sum, p, i) => sum + p.x * next(i).y - next(i).x * p.y, 0));
  let [from, to] = [0, 1];
  for (const [i, p] of ring.entries()) {
    const q = next(i);
    const side = ({ x, y }: SvgPoint) => turn * ((q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x));
    const [sa, sb] = [side(a), side(b)];
    if (sa < 0 && sb < 0) return null;
    if (sa < 0) from = Math.max(from, sa / (sa - sb));
    else if (sb < 0) to = Math.min(to, sa / (sa - sb));
  }
  return to > from ? [from, to] : null;
}
