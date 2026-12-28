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
import type { TurnRing } from '../../../paper3d/turn/turnGimbal';
import { turnControls, type TurnControls } from '../../../paper3d/turn/turnFields';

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
  setRing: (ring: TurnRing, degrees: number) => void;
  /** Take the direction pointing up on screen as the model's up (section 6). */
  setUpright: () => void;
}

/**
 * The 3D window's own controls, a field per ring: the turn's fields, which
 * Pose's Step pane shows too (`paper3d/turn/turnFields.ts`), under the name
 * the window's model gives them (L16).
 */
export type { TurnControls as FoldRotate3dControls };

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
    rotate3d: turnControls(t, rotate3d.turn, turnVerbs?.setRing ?? (() => {}), readOnly),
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
