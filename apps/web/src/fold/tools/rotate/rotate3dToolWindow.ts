/**
 * The Rotate tool's window on a 3D state (`implementation-plans/fold-3d-hold-still.md`,
 * sections 5 and 6), as the plain descriptor the one Fold window renderer
 * draws (`components/fold/FoldToolWindow`).
 *
 * On a 3D state Rotate turns the model in 3D: three rings on the model, and
 * here a field for each — Tilt front/back, Tilt left/right and Spin — which
 * the rings set too. The window opens with no turn pending: the fields read
 * 0, and Apply waits for a turn. Its footer has Set upright beside Cancel and
 * Apply, always there, so nothing shifts as they enable. The commit says
 * Apply here, where the flat window's says Rotate (L7, the owner's words).
 *
 * React-free and store-free.
 */
import type { TFunction } from 'i18next';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import { foldToolLabel } from '../foldToolCatalog';
import {
  settingsMeta,
  type FoldToolHost,
  type FoldToolWindowModel,
  type FoldToolWindowVerbs,
  type FoldToolWindowView,
} from '../foldToolWindow';
import { FOLD_RINGS, foldTurnKept, type FoldRing } from './foldTurnGimbal';
import { FOLD_ROTATE_DEGREES_BIG_STEP, FOLD_ROTATE_DEGREES_STEP } from './rotateTool';

/** What the 3D Rotate window is drawn from, beside every tool's view. */
export interface FoldRotate3dWindowView {
  /** The fields' turn T, which the rings show and set. */
  turn: FoldTurn3d;
  /** Whether there is a turn for the commit to add (`canApplyFoldTurn`). */
  applicable: boolean;
  /** A ring is in hand: Set upright waits for the drop. */
  dragging: boolean;
  /** Set upright can read the eye: the rings are up on the picture shown, and no Apply is on its way. */
  uprightOffered: boolean;
}

/** What the 3D window sets; the folded pane binds them (`useFoldPlacedTurn`). */
export interface FoldRotate3dWindowVerbs {
  /** One ring's angle, typed or stepped, degrees. */
  setRing: (ring: FoldRing, degrees: number) => void;
  /** Take the direction pointing up on screen as the model's up (section 6). */
  setUpright: () => void;
}

/** A ring's field. */
export interface FoldRotate3dField {
  ring: FoldRing;
  label: string;
  /** What a growing angle does to the model, the field's tooltip. */
  title: string;
  value: number;
  step: number;
  /** What a step moves by with Shift held (`NumberField.bigStep`). */
  bigStep: number;
  suffix: string;
  /** Into (−180, 180], kept to a millionth of a degree, as a stored turn is (`foldTurnKept`). */
  normalize: (typed: number) => number;
  set: (degrees: number) => void;
}

/** The 3D window's own controls: a field per ring. */
export interface FoldRotate3dControls {
  fields: readonly FoldRotate3dField[];
  disabled: boolean;
}

/** A ring's name, as its field and the pill beside the pointer say it. */
export function foldRingLabel(t: TFunction, ring: FoldRing): string {
  switch (ring) {
    case 'frontBack':
      return t('tools:fold.rotate.frontBack', 'Tilt front/back');
    case 'leftRight':
      return t('tools:fold.rotate.leftRight', 'Tilt left/right');
    case 'spin':
      return t('tools:fold.rotate.spin', 'Spin');
  }
}

/** What a growing angle does, as the field's tooltip says (the gimbal's signs, `foldTurnGimbal`). */
function ringTitle(t: TFunction, ring: FoldRing): string {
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

/** The fields, bound to the pending turn. */
export function rotate3dControls(
  t: TFunction,
  turn: FoldTurn3d,
  setRing: (ring: FoldRing, degrees: number) => void,
  disabled: boolean
): FoldRotate3dControls {
  return {
    fields: FOLD_RINGS.map((ring) => ({
      ring,
      label: foldRingLabel(t, ring),
      title: ringTitle(t, ring),
      value: turn[ring],
      step: FOLD_ROTATE_DEGREES_STEP,
      bigStep: FOLD_ROTATE_DEGREES_BIG_STEP,
      suffix: '°',
      normalize: foldTurnKept,
      set: (degrees) => setRing(ring, degrees),
    })),
    disabled,
  };
}

/** The Rotate tool's window on a 3D state: its fields, how to turn, and Set upright, Cancel and Apply. */
export function rotate3dToolWindow(
  t: TFunction,
  view: FoldToolWindowView,
  rotate3d: FoldRotate3dWindowView,
  verbs: FoldToolWindowVerbs,
  host: FoldToolHost
): FoldToolWindowModel {
  const readOnly = view.readOnly !== null;
  const title = foldToolLabel(t, 'rotate');
  const apply = t('tools:fold.rotate.apply', 'Apply');
  const turnVerbs = verbs.rotate3d;
  return {
    phase: 'preview',
    title,
    meta: settingsMeta(t, 3),
    instructions: {
      heading: t('tools:fold.window.instructions', 'Instructions'),
      items: [
        t('tools:fold.steps.rotate3dTurn', 'Drag a ring, or type an angle, to turn the model.'),
        t('tools:fold.steps.rotate3dLook', 'Drag empty space to look around it.'),
        host.coarse
          ? t('tools:fold.steps.rotateCommitTouch', 'Tap {{action}} to add the turn.', {
              action: apply,
            })
          : t('tools:fold.steps.rotateCommit', 'Press Enter to add the turn.'),
      ],
      // Every choice is optional: nothing turns until a ring or a field does.
      current: 0,
      notes: [
        t('tools:fold.note.rotatePreview', 'The folded pane shows the model turned as it will be.'),
        // A finger has no keys to hold or press: none are offered.
        ...(host.coarse
          ? []
          : [
              t(
                'tools:fold.note.rotate3dSteps',
                'Rings, − / + and the arrow keys turn by whole degrees. Hold Shift to step by 15°.'
              ),
              t(
                'tools:fold.note.rotate3dCancel',
                'Esc puts the model back without adding the turn.'
              ),
            ]),
      ],
    },
    lineMode: null,
    kind: null,
    movingSide: null,
    layers: null,
    refusal: null,
    divide: null,
    rotate3d: rotate3dControls(t, rotate3d.turn, turnVerbs?.setRing ?? (() => {}), readOnly),
    footer: {
      aside: {
        icon: 'upright',
        label: t('panels:simulator.setUpright', 'Set upright'),
        title: t(
          'tools:fold.rotate.setUprightTitle',
          "Take the direction pointing up on screen as the model's up"
        ),
        shortcut: 'fold.setUpright',
        disabled: readOnly || rotate3d.dragging || !rotate3d.uprightOffered || !turnVerbs,
        run: turnVerbs?.setUpright ?? (() => {}),
      },
      cancel: {
        label: t('tools:fold.window.cancel', 'Cancel'),
        shortcut: 'viewport.cancel',
        disabled: false,
        run: verbs.cancel,
      },
      commit: {
        label: apply,
        shortcut: 'fold.commit',
        disabled: readOnly || !rotate3d.applicable,
        run: verbs.commit,
      },
    },
  };
}
