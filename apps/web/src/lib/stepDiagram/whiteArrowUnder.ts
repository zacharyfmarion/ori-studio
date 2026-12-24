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
 * though its path ended there, and drawn smaller where what is in front is too
 * short for it, as any short one is ({@link whiteArrowFit}).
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
import { outlineDots, type OutlineDot } from './outlineDots';
import { paperOver } from './paperOver';
import {
  projectPath,
  whiteArrowDrawn,
  whiteArrowFit,
  whiteArrowOutline,
  whiteArrowSize,
  WHITE_ARROW_FLATTEN_INK,
  type DiagramProjector,
  type SvgPoint,
} from './stepDiagramGeometry';
import type { StepDiagramPrimitive, WhiteArrowUnder } from './stepDiagramModel';

/** How much of its head a tip reaches past the edge it goes under: as much as a fold arrow's (`HEAD_TUCK_MM`). */
export const WHITE_ARROW_TUCK = 0.25;

/**
 * A white arrow's outline as it is drawn, whole: the paper over it clips what
 * shows of it. Null for a path of no length, and for one left out with none of
 * it in front.
 */
export function whiteArrowLaid(
  { path, width, tail, under }: Extract<StepDiagramPrimitive, { kind: 'white-arrow' }>,
  project: DiagramProjector
): SvgPoint[] | null {
  if (!under) return whiteArrowDrawn(path, width, tail, project);
  const whole = measurePath(projectPath(path, project));
  const size = whiteArrowSize(width, project);
  let fit = whiteArrowFit(whole.length, size);
  let end = whole.length;
  if (under.tip !== undefined) {
    const edge = under.tip * whole.length;
    if (under.leftOut) {
      const shown = { ...size, headLength: (1 - WHITE_ARROW_TUCK) * size.headLength };
      fit = Math.min(fit, whiteArrowFit(edge, shown));
    }
    const tucked = edge + WHITE_ARROW_TUCK * size.headLength * fit;
    end = under.leftOut ? tucked : Math.max(end, tucked);
  }
  if (!(fit > 0)) return null;
  const flatness = WHITE_ARROW_FLATTEN_INK * project.ink;
  const ring = whiteArrowOutline(pathTo(whole, end), size, tail, flatness, fit);
  return ring && ring.map(([x, y]) => ({ x, y }));
}

/**
 * The dots of a white arrow's `outline` under the paper, in a pen `pen` wide:
 * whole ones, clear of the line the paper's edge is drawn in.
 */
export function whiteArrowDots(
  outline: readonly SvgPoint[],
  under: WhiteArrowUnder,
  project: DiagramProjector,
  pen: number
): OutlineDot[] {
  if (under.leftOut) return [];
  const paper = paperOver(under, project, pen);
  return outlineDots(outline, pen).filter((dot) => paper.holds(dot));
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
