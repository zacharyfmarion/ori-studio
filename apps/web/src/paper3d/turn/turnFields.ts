/**
 * The turn's angle fields (`implementation-plans/fold-3d-hold-still.md`,
 * sections 5 and 6): a field per ring — Tilt front/back, Tilt left/right and
 * Spin — each with its name, the tooltip that says which way a growing angle
 * turns the model, a degree a step and 15° with Shift (L18), and a stored
 * angle's wrapping and precision. Fold's 3D Rotate window lists them, and
 * Pose's Step pane lists the same: they moved here from Fold's
 * `rotate3dToolWindow.ts` with no logic change, their names losing Fold's
 * prefix and their i18n keys kept (`implementation-plans/pose-floor-rotation.md`,
 * section 3, L16). The degree steps are the gimbal's (`turnGimbal.ts`), whose
 * Shift snap is the big one.
 *
 * React-free and store-free.
 */
import type { TFunction } from 'i18next';
import {
  TURN_DEGREES_BIG_STEP,
  TURN_DEGREES_STEP,
  TURN_RINGS,
  turnKept,
  type Turn3d,
  type TurnRing,
} from './turnGimbal';

/** A ring's field. */
export interface TurnField {
  ring: TurnRing;
  label: string;
  /** What a growing angle does to the model, the field's tooltip. */
  title: string;
  /** Empty while the host has no turn to show yet: Pose's, until its live view is up. */
  value: number | null;
  step: number;
  /** What a step moves by with Shift held (`NumberField.bigStep`). */
  bigStep: number;
  suffix: string;
  /** Into (−180, 180], kept to a millionth of a degree, as a stored turn is (`turnKept`). */
  normalize: (typed: number) => number;
  set: (degrees: number) => void;
}

/** The turn's own controls: a field per ring. */
export interface TurnControls {
  fields: readonly TurnField[];
  disabled: boolean;
}

/** A ring's name, as its field and the pill beside the pointer say it. */
export function turnRingLabel(t: TFunction, ring: TurnRing): string {
  switch (ring) {
    case 'frontBack':
      return t('tools:fold.rotate.frontBack', 'Tilt front/back');
    case 'leftRight':
      return t('tools:fold.rotate.leftRight', 'Tilt left/right');
    case 'spin':
      return t('tools:fold.rotate.spin', 'Spin');
  }
}

/** What a growing angle does, as the field's tooltip says (the gimbal's signs, `turnGimbal`). */
function ringTitle(t: TFunction, ring: TurnRing): string {
  switch (ring) {
    case 'frontBack':
      return t(
        'tools:fold.rotate.frontBackTitle',
        'Turns the top toward the front (+) or the back (−)'
      );
    case 'leftRight':
      return t(
        'tools:fold.rotate.leftRightTitle',
        'Turns the top toward the right (+) or the left (−)'
      );
    case 'spin':
      return t(
        'tools:fold.rotate.spinTitle',
        'Turns the model about the vertical: counterclockwise from above (+) or clockwise (−)'
      );
  }
}

/**
 * The fields, bound to the pending turn. No turn leaves them empty, as Pose's
 * Step pane shows them until its view is up (`DiagramPoseTurnFields`); its
 * host disables them then.
 */
export function turnControls(
  t: TFunction,
  turn: Turn3d | null,
  setRing: (ring: TurnRing, degrees: number) => void,
  disabled: boolean
): TurnControls {
  return {
    fields: TURN_RINGS.map((ring) => ({
      ring,
      label: turnRingLabel(t, ring),
      title: ringTitle(t, ring),
      value: turn ? turn[ring] : null,
      step: TURN_DEGREES_STEP,
      bigStep: TURN_DEGREES_BIG_STEP,
      suffix: '°',
      normalize: turnKept,
      set: (degrees) => setRing(ring, degrees),
    })),
    disabled,
  };
}
