/**
 * Editing one crease pattern with Edit's tools: the tool or the hand in use,
 * what a tool measures, what a press on the canvas does with it, and Escape. The
 * pattern is that of the editor it is under.
 */
import { useCallback, useState } from 'react';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import { cpSelectionSize } from '../../lib/creasePatternViewport';
import type { OristudioCpActionDefinition } from '../../lib/oristudioCpActions';
import {
  useCpCanvasInput,
  type CpCanvasInput,
  type CpCanvasSurroundings,
} from './useCpCanvasInput';
import { useCpMeasureSession, type CpMeasureSession } from './useCpMeasureSession';
import {
  useCpToolLifecycle,
  type CpToolLifecycle,
  type CpToolSurroundings,
} from './useCpToolLifecycle';

/**
 * Take the fields one by one, and those of the first three: each is a new object
 * at every render. `togglePanTool` never changes.
 */
export interface CpEditingSession {
  readonly tool: CpToolLifecycle;
  readonly measure: CpMeasureSession;
  readonly input: CpCanvasInput;

  /** The hand is out: a drag moves the view, and the tool waits. */
  readonly panToolActive: boolean;
  readonly togglePanTool: () => void;
  /** `tool.pickTool` for a button or a key: it puts the hand away too. */
  readonly pickTool: CpToolLifecycle['pickTool'];
  /** Escape: one press takes back one thing. */
  readonly cancel: () => void;
}

export function useCpEditingSession(
  surroundings: CpToolSurroundings & CpCanvasSurroundings
): CpEditingSession {
  const pattern = useCpEditor((state) => state.document?.document ?? null);
  const selectionSize = useCpEditor((state) => cpSelectionSize(state.selection));
  const { clearSelection } = useCpEditorController();
  const tool = useCpToolLifecycle(surroundings);
  const measure = useCpMeasureSession(tool);
  const input = useCpCanvasInput(tool, measure, surroundings);
  const { pickTool: takeUpTool, putDown, inputPending } = tool;
  const { turnDown: turnDownProposal } = input.proposal;

  // Hand tool: a plain drag pans the canvas instead of running the active
  // tool. Accel-drag pan stays available whether or not this is on.
  const [panToolActive, setPanToolActive] = useState(false);
  const togglePanTool = useCallback(() => setPanToolActive((active) => !active), []);

  const pickTool = useCallback(
    (action: OristudioCpActionDefinition, byName?: boolean) => {
      // The hand tool and a crease tool are mutually exclusive, so the rail
      // and the toolbar never both read as active.
      setPanToolActive(false);
      takeUpTool(action, byName);
    },
    [takeUpTool]
  );

  /**
   * A layered cancel: leave the hand tool, else drop the selection, else
   * deactivate the tool. Matches Oriedita, and fixes "select-all, Escape,
   * select-one ⇒ everything selected again" for Polygon/Lasso and friends.
   */
  const cancel = useCallback(() => {
    if (!pattern) return;
    if (panToolActive) {
      setPanToolActive(false);
      return;
    }
    // A fold-angle solve waiting for a choice is an in-progress gesture, and
    // Escape discards it — leaving the three creases exactly as they were,
    // because nothing has been applied yet.
    if (turnDownProposal()) return;
    // A selection takes priority as long as no gesture is in progress; a second
    // Escape then cancels the tool.
    if (selectionSize > 0 && !inputPending) {
      clearSelection();
      return;
    }
    if (putDown()) return;
    if (selectionSize > 0) clearSelection();
  }, [
    turnDownProposal,
    clearSelection,
    inputPending,
    pattern,
    selectionSize,
    panToolActive,
    putDown,
  ]);

  return { tool, measure, input, panToolActive, togglePanTool, pickTool, cancel };
}
