/**
 * The Fold angle row of the Valley and Mountain window
 * (`implementation-plans/fold-3d-folds.md`, "Setting the angle", D7), as a
 * plain descriptor `components/fold/FoldToolWindow` draws with `SliderRow`:
 * one slider, 0° to 180° in whole degrees, in the slot under the Fold row
 * that Extent fills for Precrease, once the line is located.
 *
 * - Only the angles the fold reaches have a track; past them a hairline whose
 *   hover names what is in the way, and the thumb stops where paper touches.
 * - Detents at 0°, 45°, 90°, 135° and 180°, and at the angle where the moving
 *   paper first meets other paper ("until it touches").
 * - The readout opens a field for an exact angle; arrows step 1°, Shift with
 *   an arrow 15°, Home and End go to the ends of what folds, Enter commits.
 *
 * Collapse's window has the same row for the angle a click sets a crease to
 * (`collapseAngleControl`), without the reach.
 *
 * React-free and store-free: it takes the angle's view and bound verbs and returns data.
 */
import type { TFunction } from 'i18next';
import { canonicalFoldAngle } from '../document/foldSequenceDocument';
import {
  FOLD_ANGLE_DETENTS,
  FOLD_ANGLE_MAX,
  FOLD_ANGLE_MIN,
  FOLD_ANGLE_SMALLEST_TURN,
} from './foldAngleReach';

/** What paper is in a fold's way past the angles it reaches: the paper on the table, a standing flap, or paper the row cannot place. */
export type FoldAngleBlocker = 'base' | 'standing' | 'paper';

/** A located valley's or mountain's fold angle, as the window reads it (`FoldAnglePreview`). */
export interface FoldAngleWindowView {
  /** The row's value, in degrees. */
  value: number;
  /** What the reach offers; null while it is asked, or where none came. */
  reach: {
    range: { from: number; to: number } | null;
    touch: number | null;
    standing: number | null;
    /** What is in the way below the range's start and past its end; null where nothing is. */
    below: FoldAngleBlocker | null;
    above: FoldAngleBlocker | null;
  } | null;
  /**
   * A fold along a crease of a 3D state (`FoldAnglePreview.hinge`): nothing
   * to commit while `unchanged`, the row at the angle the crease stands at;
   * `made` when the crease is folded already, flat or standing, so the
   * angle is what is set first and Precrease has nothing to make. The side
   * and the layers are chosen as along a line. Absent for any other fold.
   */
  hinge?: { unchanged: boolean; made: boolean };
}

/** A value the Fold angle snaps to, with what its tick says on hover, and whether it is the touch angle. */
export interface FoldAngleDetent {
  value: number;
  title?: string;
  strong?: boolean;
}

/** The Fold angle row: what `SliderRow` takes. */
export interface FoldAngleControl {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Shift+arrow's step. */
  bigStep: number;
  /** The angles that fold; absent until the reach is in (the row is disabled meanwhile). */
  range?: { from: number; to: number };
  blocked: { below?: string; above?: string };
  detents: readonly FoldAngleDetent[];
  format: (value: number) => string;
  /** The readout's field for an exact angle; `widest` is the angle whose text the row's widest is, which its box is sized for. */
  exact: { label: string; title: string; text: (value: number) => string; widest: number };
  disabled: boolean;
  /** The row's value, set where a drag was let go, a key stepped it or an angle was typed. */
  set: (value: number, input: 'slider' | 'typed') => void;
  /** The value under a drag as it moves; null once it is let go. */
  drag: (value: number | null) => void;
  /** Enter on the slider: the fold's commit. */
  commit: () => void;
}

/** What the row calls: the tools' angle, the drag's picture, and the commit. */
export interface FoldAngleVerbs {
  setFoldAngle?: (angle: number, input: 'slider' | 'typed') => void;
  dragFoldAngle?: (angle: number | null) => void;
  commit: () => void;
}

/** An angle as the row says it: whole degrees as they are, any other to two places. */
export function formatFoldAngleDegrees(value: number): string {
  return `${foldAngleText(value)}°`;
}

/** An angle as the exact field holds it, with no unit. */
function foldAngleText(value: number): string {
  return String(Number(value.toFixed(2)) + 0);
}

/**
 * What every Fold angle row has, whoever holds the angle: its name, its
 * span, its steps, how it says an angle, and its field for an exact one.
 */
function foldAngleRow(t: TFunction) {
  return {
    label: t('tools:fold.angle.label', 'Fold angle'),
    min: FOLD_ANGLE_MIN,
    max: FOLD_ANGLE_MAX,
    step: 1,
    bigStep: 15,
    format: formatFoldAngleDegrees,
    exact: {
      label: t('tools:fold.angle.exact', 'Exact fold angle, in degrees'),
      title: t('tools:fold.angle.exactHint', 'Type an exact angle'),
      text: foldAngleText,
      // Two places short of flat: "179.99°", the widest the row shows.
      widest: FOLD_ANGLE_MAX - 0.01,
    },
  };
}

/** What is in a fold's way, as the hairline's hover and a refusal name it. */
export function blockerWords(t: TFunction, blocker: FoldAngleBlocker): string {
  switch (blocker) {
    case 'base':
      return t('tools:fold.angle.inTheWay.base', 'The base is in the way');
    case 'standing':
      return t('tools:fold.angle.inTheWay.standing', 'A standing flap is in the way');
    case 'paper':
      return t('tools:fold.angle.inTheWay.paper', 'Paper is in the way');
  }
}

/**
 * What is in the way of a fold blocked at every angle — its reach in and no
 * angle folding — for its refusal to name; null when the fold reaches some
 * angle, the reach is not in, or it names nothing in the way (the refusal
 * says why).
 */
export function blockedEverywhere(view: FoldAngleWindowView | undefined): FoldAngleBlocker | null {
  const reach = view?.reach;
  if (!reach || reach.range) return null;
  return reach.above ?? reach.below;
}

/**
 * The row for a located valley or mountain (`view`), or for the window's
 * other folds none. Disabled read-only, while the reach is asked, and where
 * no angle folds: its hairline then names what is in the way.
 */
export function foldAngleControl(
  t: TFunction,
  view: FoldAngleWindowView,
  verbs: FoldAngleVerbs,
  readOnly: boolean
): FoldAngleControl {
  const reach = view.reach;
  // Blocked at every angle: one hairline the whole way, naming what is in the way.
  const everywhere = blockedEverywhere(view);
  const range = reach ? (reach.range ?? { from: FOLD_ANGLE_MIN, to: FOLD_ANGLE_MIN }) : undefined;
  // One tick per angle: a named one takes the place of a stock one at its angle, the touch angle's over all.
  const detents: FoldAngleDetent[] = FOLD_ANGLE_DETENTS.map((value) => ({ value }));
  const name = (detent: FoldAngleDetent) => {
    const at = detents.findIndex((each) => each.value === detent.value);
    if (at >= 0) detents[at] = detent;
    else detents.push(detent);
  };
  if (reach?.standing !== null && reach?.standing !== undefined) {
    name({
      value: reach.standing,
      title: t('tools:fold.angle.standing', 'Where it stands now: {{angle}}', {
        angle: formatFoldAngleDegrees(reach.standing),
      }),
    });
  }
  if (reach?.touch !== null && reach?.touch !== undefined) {
    name({
      value: reach.touch,
      strong: true,
      title: t('tools:fold.angle.touch', 'Until it touches: {{angle}}', {
        angle: formatFoldAngleDegrees(reach.touch),
      }),
    });
  }
  const blocked = (blocker: FoldAngleBlocker | null | undefined) =>
    blocker ? blockerWords(t, blocker) : undefined;
  const { setFoldAngle, dragFoldAngle } = verbs;
  return {
    ...foldAngleRow(t),
    value: view.value,
    ...(range ? { range } : {}),
    blocked: {
      ...(blocked(reach?.below) ? { below: blocked(reach?.below) } : {}),
      ...(blocked(everywhere ?? reach?.above)
        ? { above: blocked(everywhere ?? reach?.above) }
        : {}),
    },
    detents,
    disabled: readOnly || !reach || !reach.range || !setFoldAngle,
    set: (value, input) => {
      const angle = canonicalFoldAngle(value);
      if (angle !== null) setFoldAngle?.(angle, input);
    },
    drag: (value) => dragFoldAngle?.(value),
    commit: verbs.commit,
  };
}

/** What Collapse's row calls: the tools' angle in hand, which they round as a step stores it, and the commit. */
export interface CollapseAngleVerbs {
  setAngle?: (angle: number) => void;
  commit: () => void;
}

const COLLAPSE_DETENTS: readonly FoldAngleDetent[] = FOLD_ANGLE_DETENTS.map((value) => ({
  value,
}));

const NOTHING = () => {};

/**
 * Collapse's Fold angle row (`implementation-plans/fold-collapse-fold-angles.md`,
 * D1, D2): a valley's row — its name, ticks, exact field and keys — for the
 * angle a click sets a crease to, 1° to 180° as along a line. It has no
 * reach: a Collapse moves no one flap. A drag draws nothing, since the angle
 * in hand changes no crease already set, and Enter on it collapses.
 * Disabled when `disabled` (read-only, or Auxiliary in hand), where it stays.
 */
export function collapseAngleControl(
  t: TFunction,
  value: number,
  verbs: CollapseAngleVerbs,
  disabled: boolean
): FoldAngleControl {
  return {
    ...foldAngleRow(t),
    value,
    range: { from: FOLD_ANGLE_SMALLEST_TURN, to: FOLD_ANGLE_MAX },
    blocked: {},
    detents: COLLAPSE_DETENTS,
    disabled: disabled || !verbs.setAngle,
    set: verbs.setAngle ?? NOTHING,
    drag: NOTHING,
    commit: verbs.commit,
  };
}
