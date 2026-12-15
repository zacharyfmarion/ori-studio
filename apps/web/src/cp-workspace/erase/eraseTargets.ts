import type { OristudioCpCustomLineType } from '../../engine/oristudioCpTypes';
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

/** Whether an erase would take anything. */
export function cpEraseTakesAny(targets: CpEraseTargets): boolean {
  return targets.lineIds.length > 0 || targets.circleIds.length > 0;
}
