import type { TFunction } from 'i18next';
import type { DiagramCpRender } from '../document/diagramDocument';
import { diagramStepLayerOrderGate } from './diagramStepLayerOrderActions';

/**
 * A linked step's Held face row in the Step pane's Pose section
 * (`implementation-plans/hold-still-face.md`, P6): which face its fold holds
 * still — Auto, the same face as Edit (its sheet's), or Picked, a face
 * picked for this step alone — and its verbs. Pick opens the step's Layer
 * order dialog with the Hold still pin pressed, and is held exactly as the
 * Layer order row's Edit… is; Reset, while picked, puts the step back on its
 * sheet's face. Drawn by the Diagram's Picked/Auto row (`DiagramAnchorRow`).
 *
 * Read from the step's saved source alone, as the Layer order row is.
 * React-free and store-free; `useDiagramStepHeldFace` binds it.
 */
export interface DiagramStepHeldFaceState {
  render: DiagramCpRender;
  /** The step holds a face picked for it alone (`isOwnHeld`). */
  picked: boolean;
  /** The step owns its pattern: Edit holds no face for it, so its automatic one is the middle of the paper. */
  ownPattern?: boolean;
  readOnly: boolean;
  /** A capture of the step is running: both verbs wait for it. */
  busy: boolean;
  /** The step's flat fold is its see-through development: no layer order was found for it, so no dialog opens. */
  seeThrough: boolean;
}

export type DiagramStepHeldFaceActionId = 'pick-held-face' | 'reset-held-face';

/** One of the row's verbs, as its button draws it (`DiagramZoomVerb`). */
export interface DiagramStepHeldFaceAction {
  id: DiagramStepHeldFaceActionId;
  label: string;
  /** What its tooltip says: what it does, or why it cannot. */
  hint: string;
  disabled: boolean;
  /** A capture is running: it does nothing until that lands, but keeps the focus a press gave it. */
  waiting: boolean;
  run: () => void;
}

export interface DiagramStepHeldFaceRow {
  picked: boolean;
  /** Pick, and Reset while picked. */
  actions: readonly DiagramStepHeldFaceAction[];
  /** Whether the row reads as one that can change: not on a read-only diagram. */
  editable: boolean;
}

export interface DiagramStepHeldFaceDeps {
  t: TFunction;
  /** Open the step's Layer order dialog with the Hold still pin pressed. */
  pick: () => void;
  /** Hold the same face as Edit again: one capture of the step. */
  reset: () => void;
}

/**
 * The Held face row for a step shown folded flat; null for any other way of
 * showing it — a 3D step's pose is its camera, a crease pattern is not folded,
 * and a simulation is drawn from the simulator's own model. Pick is always
 * there, so nothing moves when it is held; Reset only while a face is picked.
 */
export function buildDiagramStepHeldFaceRow(
  state: DiagramStepHeldFaceState,
  deps: DiagramStepHeldFaceDeps
): DiagramStepHeldFaceRow | null {
  const { t } = deps;
  if (state.render.mode !== 'folded-flat') return null;
  const gate = diagramStepLayerOrderGate(state, t);
  const pick: DiagramStepHeldFaceAction = {
    id: 'pick-held-face',
    label: t('panels:diagram.pose.heldFacePick', 'Pick'),
    hint:
      gate.hint ??
      t(
        'panels:diagram.pose.heldFacePickHint',
        'Choose the face that stays put, in the Layer order dialog'
      ),
    disabled: gate.disabled,
    waiting: gate.waiting,
    run: () => {
      if (!gate.disabled && !gate.waiting) deps.pick();
    },
  };
  if (!state.picked) return { picked: false, actions: [pick], editable: !state.readOnly };
  // A reset is a capture: held as the pane's other verbs are, and nothing else.
  const waiting = !state.readOnly && state.busy;
  const reset: DiagramStepHeldFaceAction = {
    id: 'reset-held-face',
    label: t('panels:diagram.pose.heldFaceReset', 'Reset'),
    hint: state.readOnly
      ? t(
          'panels:diagram.actions.readOnlyHint',
          'This diagram was made with a newer Ori Studio and opens read-only'
        )
      : waiting
        ? t('panels:diagram.actions.capturingHint', 'Its picture is being captured')
        : state.ownPattern
          ? t(
              'panels:diagram.pose.heldFaceResetOwnHint',
              'Hold the face at the middle of the paper again'
            )
          : t('panels:diagram.pose.heldFaceResetHint', 'Hold the same face as Edit again'),
    disabled: state.readOnly,
    waiting,
    run: () => {
      if (!state.readOnly && !waiting) deps.reset();
    },
  };
  return { picked: true, actions: [pick, reset], editable: !state.readOnly };
}
