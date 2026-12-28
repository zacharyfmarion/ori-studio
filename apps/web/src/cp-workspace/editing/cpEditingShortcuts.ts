/**
 * What Edit's keys do on a crease pattern, on any screen that edits one. A
 * screen registers these, and passes what is its own: which verbs it has, and
 * which camera and selection they act on.
 */
import {
  FOLD_WITH_LAYER_ORDER_SHORTCUT_ID,
  type ViewportShortcutId,
} from '../../keyboard/shortcuts';
import {
  cpActionById,
  type OristudioCpActionDefinition,
  type OristudioCpActionId,
} from '../../lib/oristudioCpActions';
import type { CpCameraHandle } from '../renderer/cpCameraRegistry';
import type { FoldAngleProposal } from './useFoldAngleProposal';

/**
 * View-rotation step per button press or key: 11.25 degrees, matching
 * Oriedita's default angle-system divider (180/16). Sixteen presses make a
 * half turn, and the sequence passes through 22.5 and 45 — the angles
 * origami work is laid out along.
 */
export const VIEW_ROTATION_STEP_RADIANS = Math.PI / 16;

export interface CpToolKeyVerbs {
  /** Takes up the tool or the line type the key names. */
  readonly pickTool: (action: OristudioCpActionDefinition, byName: true) => void;
  /** Null on a screen that folds nothing: its keys do nothing there. */
  readonly folding: {
    readonly foldModel: () => unknown;
    readonly foldModelWithLayerOrder: () => unknown;
    readonly holdStill: () => unknown;
  } | null;
}

export interface CpViewKeyVerbs {
  /** Null while no canvas is mounted: the key is claimed, and does nothing. */
  readonly camera: CpCameraHandle | null;
  readonly togglePanTool: () => void;
  readonly cancel: () => unknown;
  /** What Delete takes before the selected creases. False when there is nothing of the kind. */
  readonly deleteFirst: () => boolean;
  readonly proposal: Pick<FoldAngleProposal, 'step' | 'accept'>;
  /** Null on a screen that simulates nothing: the key passes on. */
  readonly simulateSelection: (() => unknown) | null;
  /** False when it opened nothing. */
  readonly openContextMenu: () => boolean;
}

/** A key of a tool, a line type, or one of Edit's folding verbs. */
export function handleCpShortcutAction(actionId: OristudioCpActionId, verbs: CpToolKeyVerbs): void {
  // Edit's own verb, in the tools' space but no tool: on the creases selected, as G folds them.
  if (actionId === FOLD_WITH_LAYER_ORDER_SHORTCUT_ID) {
    verbs.folding?.foldModelWithLayerOrder();
    return;
  }
  const action = cpActionById(actionId);
  if (!action) return;
  // The `foldAction` chord — `G` here (`keyboard/shortcuts.ts`); `F` is
  // `colCyanAction`, the auxiliary line type — resolves to the Fold /
  // FoldingEstimate CP commands, which are still unimplemented stubs, so
  // selecting them as a tool does nothing. Route it to the real fold path
  // (the toolbar Fold button), matching Oriedita where the fold chord folds
  // the model in place.
  if (action.kind !== 'line-type') {
    const operationId = action.command.operationId;
    if (operationId === 'Fold' || operationId === 'FoldingEstimate') {
      verbs.folding?.foldModel();
      return;
    }
    // Hold still (upstream's Change standard face) is no tool: it arms the
    // selected flat figure's pick, or says why it cannot.
    if (operationId === 'ChangeStandardFace') {
      verbs.folding?.holdStill();
      return;
    }
  }
  verbs.pickTool(action, true);
}

/**
 * A key of the view. False declines it, and it goes on to the next scope.
 *
 * No `default`: the switch is exhaustive over `ViewportShortcutId`, so a new
 * viewport verb fails to compile here until this surface says whether it
 * claims the chord or hands it on.
 *
 * Which arms below can answer `false` in Edit is mirrored by
 * `DECLINING_VIEWPORT_SHORTCUTS` in `keyboard/shortcuts.ts`, which is what the
 * conflict rules read: a verb listed there is treated as transparent when
 * something else wants its chord, and one not listed is an ordinary blocker a
 * user may evict. Adding or removing a condition here without updating that
 * set makes the Settings capture UI and the Oriedita import lie about who owns
 * a key. This surface is the one the set is read from, because it is the one
 * live in the same context as the crease-pattern bindings these collide with.
 */
export function handleCpViewportShortcut(id: ViewportShortcutId, verbs: CpViewKeyVerbs): boolean {
  const { camera, proposal } = verbs;
  switch (id) {
    case 'viewport.cancel':
      verbs.cancel();
      return true;
    // Two viewport verbs share Delete, and both decline when they do not
    // apply so the chord falls through to `edit.delete` and deletes creases.
    case 'viewport.delete':
      return verbs.deleteFirst();
    case 'viewport.simulateSelectionInline':
      if (!verbs.simulateSelection) return false;
      verbs.simulateSelection();
      return true;
    // Declined unless the three-angle solve is holding answers, so the
    // arrows and Enter stay available to everything else the moment it is
    // not. Returning `true` unconditionally would swallow them app-wide for
    // a tool that is almost never in review.
    case 'viewport.solveAnglesPrevious':
      return proposal.step(-1);
    case 'viewport.solveAnglesNext':
      return proposal.step(1);
    case 'viewport.solveAnglesApply':
      return proposal.accept();
    case 'viewport.zoomIn':
      camera?.zoomIn();
      return true;
    case 'viewport.zoomOut':
      camera?.zoomOut();
      return true;
    case 'viewport.fit':
      camera?.fit();
      return true;
    case 'viewport.pan':
      verbs.togglePanTool();
      return true;
    case 'viewport.rotateCcw':
      camera?.rotateBy(-VIEW_ROTATION_STEP_RADIANS);
      return true;
    case 'viewport.rotateCw':
      camera?.rotateBy(VIEW_ROTATION_STEP_RADIANS);
      return true;
    case 'viewport.resetRotation':
      camera?.rotateReset();
      return true;
    case 'viewport.actualSize':
      camera?.setZoomPercent(100);
      return true;
    case 'viewport.contextMenu':
      return verbs.openContextMenu();
  }
}
