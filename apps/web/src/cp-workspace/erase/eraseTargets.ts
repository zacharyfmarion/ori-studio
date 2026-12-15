import type { OristudioCpCustomLineType } from '../../engine/oristudioCpTypes';
import {
  circleRingIntersectsConvexQuad,
  pointInConvexQuad,
  segmentIntersectsConvexQuad,
  type ConvexQuad,
} from '../picking/convexQuad';
import type { ModelPoint } from '../renderer/types';
import { lineColorMatchesCustomType } from '../tools/predicates';

// What an erase will take, worked out where the pointer is so the canvas can
// act on exactly that. The kernel still does the erasing; this decides what to
// ask it for, the way Oriedita's `MouseHandlerLineSegmentDelete` collects its
// targets before deleting them.

/** What an erase takes, by one-based id. */
export interface CpEraseTargets {
  readonly lineIds: readonly number[];
  readonly circleIds: readonly number[];
}

export const NO_ERASE_TARGETS: CpEraseTargets = { lineIds: [], circleIds: [] };

/** What a click landed on, as the canvas's hit test reports it. */
export interface CpEraseHit {
  readonly kind: 'line' | 'point' | 'circle';
  readonly id: number;
}

/** A line as the eraser sees it: its two ends and its colour. */
export interface CpErasableLine {
  readonly a: ModelPoint;
  readonly b: ModelPoint;
  readonly color: string;
}

/** A circle as the eraser sees it, in the lines' space. */
export interface CpErasableCircle {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/**
 * What a click erases. The line under the cursor only when it is of the
 * `lineType` it erases: a click whose nearest line is of another type erases
 * nothing, rather than reaching past it to one that is, which is what
 * Oriedita's per-type eraser does (`highlightSingleLineOrCircle`). A circle only
 * under `Any`, the one type that erases circles (`BOTH_4`); a point never
 * (`deleteSingleLineOrCircle`).
 *
 * Every line counts, shown or not: the Aux lines switch changes what is drawn,
 * never what an erase reaches.
 */
export function cpEraseClickTargets(
  hit: CpEraseHit | null,
  lines: readonly CpErasableLine[],
  lineType: OristudioCpCustomLineType
): CpEraseTargets {
  if (hit?.kind === 'line') {
    const line = lines[hit.id - 1];
    return line !== undefined && lineColorMatchesCustomType(line.color, lineType)
      ? { lineIds: [hit.id], circleIds: [] }
      : NO_ERASE_TARGETS;
  }
  if (hit?.kind === 'circle' && lineType === 'Any') return { lineIds: [], circleIds: [hit.id] };
  return NO_ERASE_TARGETS;
}

/**
 * What a box erases: every line of the `lineType` it erases that the box
 * touches, and under `Any` every circle it touches. The kernel's
 * `line_indices_in_box` and `circle_indices_in_box`, which are Oriedita's
 * `lineSegmentsInside` and `circlesInside`: a line counts when it crosses the
 * box or lies inside it, a circle when its ring crosses the box or its centre
 * lies inside it, a box wholly inside the ring included.
 */
export function cpEraseBoxTargets(
  box: ConvexQuad,
  lines: readonly CpErasableLine[],
  circles: readonly CpErasableCircle[],
  lineType: OristudioCpCustomLineType
): CpEraseTargets {
  const lineIds: number[] = [];
  lines.forEach((line, index) => {
    if (
      lineColorMatchesCustomType(line.color, lineType) &&
      segmentIntersectsConvexQuad(line.a, line.b, box)
    ) {
      lineIds.push(index + 1);
    }
  });
  const circleIds: number[] = [];
  if (lineType === 'Any') {
    circles.forEach((circle, index) => {
      if (
        circleRingIntersectsConvexQuad(circle.x, circle.y, circle.r, box) ||
        pointInConvexQuad({ x: circle.x, y: circle.y }, box)
      ) {
        circleIds.push(index + 1);
      }
    });
  }
  return lineIds.length === 0 && circleIds.length === 0 ? NO_ERASE_TARGETS : { lineIds, circleIds };
}

/** Whether an erase would take anything. */
export function cpEraseTakesAny(targets: CpEraseTargets): boolean {
  return targets.lineIds.length > 0 || targets.circleIds.length > 0;
}

/** Whether two erases take the same things. */
export function sameEraseTargets(a: CpEraseTargets, b: CpEraseTargets): boolean {
  const same = (x: readonly number[], y: readonly number[]) =>
    x.length === y.length && x.every((id, i) => id === y[i]);
  return same(a.lineIds, b.lineIds) && same(a.circleIds, b.circleIds);
}
