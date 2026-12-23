import type {
  DiagramAnnotateShortcutId,
  DiagramPathShortcutId,
  DiagramShortcutId,
} from '../../keyboard/shortcuts';
import {
  EDIT_PATH,
  LINE_TOOL,
  isEnlargeTool,
  isLineTool,
  lineTypeForShortcut,
  toolForShortcut,
  type AnnotateTool,
} from '../annotate/annotateTools';
import type { DiagramLineType } from '../annotate/lineTypes';
import { NUDGE_STEP } from '../annotate/annotationActions';

/** What the Diagram's keys act on: the steps in order, and which is selected. */
export interface DiagramKeyState {
  stepIds: readonly string[];
  /** The extra step after them, while the grid ends in it (`shownExtraStep`): the arrows go on to it. */
  extraStepId?: string | null;
  /** The selected entry, or the primary of several. */
  selectedStepId: string | null;
  /** Every selected entry, the primary among them; absent, the primary alone. */
  selectedStepIds?: readonly string[];
  /**
   * The step whose card has focus, when one does. With nothing selected the
   * arrows start from it: Tab onto a card, or Escape out of a selection, and
   * the next arrow moves on from where the user is.
   */
  focusedStepId?: string | null;
  readOnly: boolean;
  /** The step detail is open on the selected step. */
  detailOpen?: boolean;
  /** The view the Diagram shows: its steps' grid, where several may be selected, or its pages. */
  view?: 'steps' | 'pages';
  /**
   * The References browser is open (D20): a modal over the steps, whose keys
   * are its own. Escape closes it first.
   */
  browserOpen?: boolean;
  /**
   * An enlarge area's or an enlarged step's anchor is being picked on the
   * canvas (Revision 2): Escape leaves the pick mode first.
   */
  anchorPick?: boolean;
  /**
   * Turn Model is on for the step open in Pose's 3D view
   * (`implementation-plans/pose-floor-rotation.md`, L10): Escape puts it down
   * before the detail closes.
   */
  turnModel?: boolean;
  /**
   * The detail is in Annotate: its tool, its selected annotation, whether
   * that offers Flip arc, and the node Edit Path has selected on it.
   */
  annotate?: {
    tool: AnnotateTool;
    /** The line type the Line tool draws in (15a). */
    lineType?: DiagramLineType;
    selectedAnnotationId: string | null;
    canFlipArc: boolean;
    selectedPathNode?: number | null;
    /** The step is enlarged: the Enlarge tools draw nothing on it (Revision 2). */
    enlarged?: boolean;
    /** The X-Ray tool is held on the step: its picture has no layers, or needs a Refresh first (Revision 3, R3-18a A). */
    xrayHeld?: boolean;
  } | null;
}

export interface DiagramKeyActions {
  select: (stepId: string | null) => void;
  /** Move a step so it lands at a 0-based index. */
  move: (stepId: string, toIndex: number) => void;
  /** Move several selected entries, each run one place, as the batch menu's Move does. */
  moveSelection?: (direction: 'earlier' | 'later') => void;
  /**
   * Grow or shrink the selection by one entry, from its anchor
   * (`extendStepSelection`); with nothing selected, on from `from`, the
   * focused card.
   */
  extendSelection?: (direction: 'earlier' | 'later', from: string | null) => void;
  /** Open a step in detail. */
  open: (stepId: string) => void;
  /** Leave the detail for the list. */
  close: () => void;
  /** Close the References browser, back to the steps. */
  closeBrowser?: () => void;
  /** Annotate's verbs. */
  setTool?: (tool: AnnotateTool) => void;
  /** The line type the Line tool draws in: a preference, not an edit. */
  setLineType?: (type: DiagramLineType) => void;
  selectAnnotation?: (annotationId: string | null) => void;
  /** Select a node of the selected arrow in Edit Path, or none. */
  selectPathNode?: (node: number | null) => void;
  /** Move Edit Path's selected node by `delta`, in picture units. */
  nudgePathNode?: (delta: [number, number]) => void;
  flipArc?: () => void;
  /**
   * Drop the drag a view of the detail has in hand (Annotate's canvas, Pose's
   * Spread view, a ring of Turn Model's), if one has; whether it had.
   */
  cancelGesture?: () => boolean;
  /** Leave the anchor's pick mode (Revision 2). */
  endAnchorPick?: () => void;
  /** Put Turn Model down: its rings and the Step pane's angles go (L10). */
  endTurnModel?: () => void;
}

/**
 * Run one of the `diagram` scope's verbs. Returns whether it claimed the chord.
 *
 * With any steps at all the arrows always claim, at the ends too: an arrow that
 * fell through at the last step would scroll the page under a grid that had
 * just been navigating it. With none they decline — there is nothing to
 * navigate, and the key belongs to whatever else wants it.
 *
 * They move from the selected step, or the focused one, on to the extra step
 * after the last; with neither, ← starts from the last card and → from the
 * first, so either is a way in. In the detail they move it: it is open on the
 * selected step.
 *
 * Enter opens the selected (or focused) step in detail, and declines inside
 * one, where it belongs to whatever control has focus. The extra step has no
 * picture to open: Enter on its card selects it.
 *
 * Shift with an arrow grows or shrinks the selection by one entry, in the
 * Steps view's grid alone: the detail and the Pages view show one step, and
 * there they decline. Alt with an arrow moves the selection: one entry to the
 * next place, or each run of several one place.
 */
export function runDiagramShortcut(
  id: DiagramShortcutId,
  state: DiagramKeyState,
  actions: DiagramKeyActions
): boolean {
  // The browser is a modal with keys of its own: one that reaches here, with
  // focus slipped out of it, must not act on a step behind it. Moving a step
  // is claimed all the same — Alt+← is the browser's Back.
  if (state.browserOpen) return id === 'diagram.moveStepEarlier' || id === 'diagram.moveStepLater';
  const { stepIds, selectedStepId } = state;
  if (isAnnotateShortcut(id)) return runDiagramAnnotateShortcut(id, state, actions);
  if (isPathShortcut(id)) return runDiagramPathShortcut(id, state, actions);
  if (stepIds.length === 0) return false;
  const extraStepId = state.extraStepId ?? null;
  const cardIds = extraStepId === null ? stepIds : [...stepIds, extraStepId];
  const anchor = selectedStepId ?? state.focusedStepId ?? null;
  const index = anchor === null ? -1 : cardIds.indexOf(anchor);
  const last = cardIds.length - 1;
  switch (id) {
    case 'diagram.previousStep':
      actions.select(cardIds[index < 0 ? last : Math.max(0, index - 1)]);
      return true;
    case 'diagram.nextStep':
      actions.select(cardIds[index < 0 ? 0 : Math.min(last, index + 1)]);
      return true;
    case 'diagram.firstStep':
      actions.select(cardIds[0]);
      return true;
    case 'diagram.lastStep':
      actions.select(cardIds[last]);
      return true;
    case 'diagram.openStep':
      if (state.detailOpen || index < 0) return false;
      if (cardIds[index] === extraStepId) actions.select(extraStepId);
      else actions.open(cardIds[index]);
      return true;
    case 'diagram.moveStepEarlier':
    case 'diagram.moveStepLater': {
      // Claimed even when there is nothing to move: Alt+← is the browser's Back
      // on Windows and Linux, and a press meant for a step must not leave the
      // workspace because the step was already first. Only the *selected* step
      // moves: a move is an edit, and edits act on the selection — all of it,
      // when several are selected.
      const selected = selectedStepId === null ? -1 : stepIds.indexOf(selectedStepId);
      if (selected < 0 || state.readOnly) return true;
      const direction = id === 'diagram.moveStepEarlier' ? 'earlier' : 'later';
      if ((state.selectedStepIds?.length ?? 0) > 1) {
        actions.moveSelection?.(direction);
        return true;
      }
      const to = direction === 'earlier' ? selected - 1 : selected + 1;
      if (to >= 0 && to < stepIds.length) actions.move(stepIds[selected], to);
      return true;
    }
    case 'diagram.extendSelectionEarlier':
    case 'diagram.extendSelectionLater':
      if (state.detailOpen || state.view === 'pages' || !actions.extendSelection) return false;
      // From where the plain arrows would go on from: the focused card, with nothing selected.
      actions.extendSelection(
        id === 'diagram.extendSelectionEarlier' ? 'earlier' : 'later',
        state.focusedStepId ?? null
      );
      return true;
  }
  return false; // Page placement has its own executor and declines outside Pages.
}

/** Annotate's keys: a record, so a new one is a compile error here until it is listed. */
const ANNOTATE_SHORTCUT_IDS: Readonly<Record<DiagramAnnotateShortcutId, true>> = {
  'diagram.toolEditPath': true,
  'diagram.toolValleyArrow': true,
  'diagram.toolMountainArrow': true,
  'diagram.toolFoldUnfoldArrow': true,
  'diagram.toolPleatArrow': true,
  'diagram.toolPushArrow': true,
  'diagram.toolWhiteArrow': true,
  'diagram.toolSolidArrow': true,
  'diagram.toolRepeatArrow': true,
  'diagram.toolLine': true,
  'diagram.toolValleyLine': true,
  'diagram.toolMountainLine': true,
  'diagram.toolHiddenLine': true,
  'diagram.toolSolidLine': true,
  'diagram.toolLabel': true,
  'diagram.toolCircle': true,
  'diagram.toolStar': true,
  'diagram.toolEye': true,
  'diagram.toolOval': true,
  'diagram.toolRectangle': true,
  'diagram.toolShade': true,
  'diagram.toolRightAngle': true,
  'diagram.toolCallout': true,
  'diagram.toolAngleBisector': true,
  'diagram.toolDivisions': true,
  'diagram.toolCloseUp': true,
  'diagram.toolEnlarge': true,
  'diagram.toolEnlargeFrame': true,
  'diagram.toolXRay': true,
  'diagram.flipArc': true,
};

const ANNOTATE_SHORTCUTS: ReadonlySet<string> = new Set(Object.keys(ANNOTATE_SHORTCUT_IDS));

export function isAnnotateShortcut(id: DiagramShortcutId): id is DiagramAnnotateShortcutId {
  return ANNOTATE_SHORTCUTS.has(id);
}

/** Each nudge key's move, in picture units, y down. */
const NUDGES: Readonly<Record<DiagramPathShortcutId, [number, number]>> = {
  'diagram.nudgeNodeLeft': [-NUDGE_STEP.small, 0],
  'diagram.nudgeNodeRight': [NUDGE_STEP.small, 0],
  'diagram.nudgeNodeUp': [0, -NUDGE_STEP.small],
  'diagram.nudgeNodeDown': [0, NUDGE_STEP.small],
  'diagram.nudgeNodeLeftLarge': [-NUDGE_STEP.large, 0],
  'diagram.nudgeNodeRightLarge': [NUDGE_STEP.large, 0],
  'diagram.nudgeNodeUpLarge': [0, -NUDGE_STEP.large],
  'diagram.nudgeNodeDownLarge': [0, NUDGE_STEP.large],
};

export function isPathShortcut(id: DiagramShortcutId): id is DiagramPathShortcutId {
  return Object.prototype.hasOwnProperty.call(NUDGES, id);
}

/**
 * Edit Path's arrow keys (decision 6): with a node selected they nudge it —
 * Shift ten times as far — and otherwise decline, so the same arrows walk
 * the steps (`diagram-path` sits ahead of `diagram` for exactly this). On a
 * diagram that cannot change they decline too: there is nothing to nudge.
 */
export function runDiagramPathShortcut(
  id: DiagramPathShortcutId,
  state: Pick<DiagramKeyState, 'annotate' | 'readOnly'>,
  actions: Pick<DiagramKeyActions, 'nudgePathNode'>
): boolean {
  const annotate = state.annotate;
  if (!annotate || state.readOnly || annotate.tool !== EDIT_PATH) return false;
  if ((annotate.selectedPathNode ?? null) === null || !actions.nudgePathNode) return false;
  actions.nudgePathNode(NUDGES[id]);
  return true;
}

/**
 * Annotate's keys: a tool's letter picks it — pressed again, back to Select;
 * A is Edit Path's —
 * and F flips the selected annotation's arc, when it offers Flip arc
 * (`annotationActions.ts`). A line type's key (Shift+V, Shift+M, H, Shift+L) picks
 * that type, and the Line tool with it unless a tool that draws in the type
 * (Line, the Angle Bisector) is in hand — and with Line in hand on its own
 * type, back to Select, as a tool's letter is. Outside Annotate, and on a diagram
 * that cannot change, they decline: the letters are a crease-pattern tool's
 * too, and nothing here should eat them.
 */
export function runDiagramAnnotateShortcut(
  id: DiagramAnnotateShortcutId,
  state: Pick<DiagramKeyState, 'annotate' | 'readOnly'>,
  actions: Pick<DiagramKeyActions, 'setTool' | 'flipArc' | 'setLineType'>
): boolean {
  const annotate = state.annotate;
  if (!annotate || state.readOnly) return false;
  if (id === 'diagram.flipArc') {
    if (!annotate.canFlipArc || !actions.flipArc) return false;
    actions.flipArc();
    return true;
  }
  const lineType = lineTypeForShortcut(id);
  if (lineType !== undefined) {
    if (!actions.setTool || !actions.setLineType) return false;
    if (annotate.tool === LINE_TOOL && annotate.lineType === lineType) {
      actions.setTool(null);
      return true;
    }
    actions.setLineType(lineType);
    if (!isLineTool(annotate.tool)) actions.setTool(LINE_TOOL);
    return true;
  }
  const tool = toolForShortcut(id);
  if (tool === undefined || !actions.setTool) return false;
  // Claimed, and nothing picked: an enlarged step is not enlarged again yet, as the rail's held tool says.
  if (isEnlargeTool(tool) && annotate.enlarged && annotate.tool !== tool) return true;
  // Claimed, and nothing picked: an x-ray draws nothing on a picture with no layers, as the rail's held tool says.
  if (tool === 'x-ray' && annotate.xrayHeld && annotate.tool !== tool) return true;
  actions.setTool(annotate.tool === tool ? null : tool);
  return true;
}

/**
 * Escape in the Diagram: one ladder, each press undoing the innermost thing
 * (D12) — close the References browser, leave an anchor's pick mode
 * (Revision 2), drop the drag in progress, whichever view holds it; in Edit
 * Path deselect the node, then put Edit Path down, back to Select with the
 * arrow still selected; put the tool down, deselect the annotation, leave the
 * step detail, deselect the step — and then it declines, so Escape reaches
 * whatever is beneath.
 *
 * The drag is asked for above Annotate's rungs, not among them, because Pose's
 * views hold drags too (`implementation-plans/pose-floor-rotation.md`, L10):
 * the Spread view's reveal and a ring of Turn Model's go back to where they
 * began rather than the detail closing under the hand. In Annotate it is
 * still the first of its rungs. In Pose, Turn Model is put down next, before
 * the detail closes, as Annotate's tool is.
 */
export function runDiagramCancel(
  state: Pick<
    DiagramKeyState,
    'selectedStepId' | 'detailOpen' | 'annotate' | 'browserOpen' | 'anchorPick' | 'turnModel'
  >,
  actions: Pick<
    DiagramKeyActions,
    | 'select'
    | 'close'
    | 'cancelGesture'
    | 'selectAnnotation'
    | 'selectPathNode'
    | 'setTool'
    | 'closeBrowser'
    | 'endAnchorPick'
    | 'endTurnModel'
  >
): boolean {
  if (state.browserOpen && actions.closeBrowser) {
    actions.closeBrowser();
    return true;
  }
  // The anchor's pick mode, wherever the focus is: in the Layers pane's Pick, or on the canvas.
  if (state.anchorPick && actions.endAnchorPick) {
    actions.endAnchorPick();
    return true;
  }
  // The drag in hand, in Annotate or in Pose: whichever view holds one registered its cancel.
  if (actions.cancelGesture?.()) return true;
  if (state.turnModel && actions.endTurnModel) {
    actions.endTurnModel();
    return true;
  }
  if (state.annotate) {
    if (state.annotate.tool === EDIT_PATH) {
      if ((state.annotate.selectedPathNode ?? null) !== null && actions.selectPathNode) {
        actions.selectPathNode(null);
        return true;
      }
      if (actions.setTool) {
        actions.setTool(null);
        return true;
      }
    }
    // A completed drawing remains selected, but Escape always puts its tool down first.
    if (state.annotate.tool !== null && actions.setTool) {
      actions.setTool(null);
      return true;
    }
    if (state.annotate.selectedAnnotationId !== null && actions.selectAnnotation) {
      actions.selectAnnotation(null);
      return true;
    }
  }
  if (state.detailOpen) {
    actions.close();
    return true;
  }
  if (state.selectedStepId !== null) {
    actions.select(null);
    return true;
  }
  return false;
}

/** Marks the steps grid: the surface where Enter acts on the selection, opening the step. */
export const DIAGRAM_STEPS_ATTRIBUTE = 'data-diagram-steps';

/**
 * Whether Enter at this focus acts on the selection: focus on nothing, on the
 * steps grid, or on one of its cards. Anything else that holds focus — a
 * link, a tab, a button, a dock tab — keeps its own Enter.
 */
export function focusLeavesEnterToSteps(element: Element | null): boolean {
  if (element === null || element === element.ownerDocument.body) return true;
  return element.matches(
    `[${DIAGRAM_STEPS_ATTRIBUTE}], [${DIAGRAM_STEPS_ATTRIBUTE}] [role="option"]`
  );
}
