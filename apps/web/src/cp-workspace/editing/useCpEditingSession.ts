/**
 * Editing one crease pattern with Edit's tools: the tool or the hand in use,
 * what a tool measures, what a press on the canvas does with it, and Escape. The
 * pattern is that of the editor it is under.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import { cpSelectionSize } from '../../lib/creasePatternViewport';
import {
  DEFAULT_ORISTUDIO_CP_ACTION_ID,
  type OristudioCpActionDefinition,
} from '../../lib/oristudioCpActions';
import type { CreasePatternWebglCanvasProps } from '../CreasePatternWebglCanvas';
import { cpSurfaceGestures } from '../gestures/cpSurfaceGestures';
import {
  useCpCanvasInput,
  type CpCanvasInput,
  type CpCanvasInputProps,
  type CpCanvasSurroundings,
} from './useCpCanvasInput';
import { useCpMeasureSession, type CpMeasureSession } from './useCpMeasureSession';
import {
  useCpToolLifecycle,
  type CpToolLifecycle,
  type CpToolSurroundings,
} from './useCpToolLifecycle';

/** With what a press on the canvas needs, what the session itself gives the canvas. */
export type CpSessionCanvasProps = CpCanvasInputProps &
  Readonly<Required<Pick<CreasePatternWebglCanvasProps, 'panToolActive' | 'cancelInputRef'>>>;

/**
 * Take the fields one by one, and those of the first three: each is a new object
 * at every render. `togglePanTool` and `cancelOnCanvas` never change.
 */
export interface CpEditingSession {
  readonly tool: CpToolLifecycle;
  readonly measure: CpMeasureSession;
  readonly input: CpCanvasInput & { readonly canvas: CpSessionCanvasProps };

  /** The hand is out: a drag moves the view, and the tool waits. */
  readonly panToolActive: boolean;
  readonly togglePanTool: () => void;
  /** `tool.pickTool` for a button or a key: it puts the hand away too. */
  readonly pickTool: CpToolLifecycle['pickTool'];
  /** Escape: take back one thing. False when there was nothing but Box Select at rest. */
  readonly cancel: () => boolean;
  /**
   * The canvas's half of the same press: drop what is half placed there. False
   * when nothing was. The canvas hears Escape by itself wherever the key reaches
   * `window`; a dialog, where it does not, calls both halves, whatever the first
   * one answers.
   */
  readonly cancelOnCanvas: () => boolean;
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
  const boxSelectInHand = tool.toolState.activeActionId === DEFAULT_ORISTUDIO_CP_ACTION_ID;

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
  const cancel = useCallback((): boolean => {
    if (!pattern) return false;
    if (panToolActive) {
      setPanToolActive(false);
      return true;
    }
    // A fold-angle solve waiting for a choice is an in-progress gesture, and
    // Escape discards it — leaving the three creases exactly as they were,
    // because nothing has been applied yet.
    if (turnDownProposal()) return true;
    // A selection takes priority as long as no gesture is in progress; a second
    // Escape then cancels the tool.
    if (selectionSize > 0 && !inputPending) {
      clearSelection();
      return true;
    }
    // Box Select is taken up again as soon as a tool is put down.
    if (putDown()) return inputPending || !boxSelectInHand;
    if (selectionSize === 0) return false;
    clearSelection();
    return true;
  }, [
    boxSelectInHand,
    turnDownProposal,
    clearSelection,
    inputPending,
    pattern,
    selectionSize,
    panToolActive,
    putDown,
  ]);

  const cancelInputRef = useRef<() => boolean>(null);
  const cancelOnCanvas = useCallback(() => cancelInputRef.current?.() ?? false, []);

  // What is half placed on one pattern is never finished on the next, nor is a box
  // or a lasso still being drawn, which Escape leaves alone.
  const loadSerial = useCpEditor((state) => state.document?.loadSerial ?? null);
  const loadedRef = useRef(loadSerial);
  useEffect(() => {
    if (loadedRef.current === loadSerial) return;
    loadedRef.current = loadSerial;
    cpSurfaceGestures.abort('canvas');
    cancelOnCanvas();
  }, [loadSerial, cancelOnCanvas]);

  return {
    tool,
    measure,
    input: { ...input, canvas: { ...input.canvas, panToolActive, cancelInputRef } },
    panToolActive,
    togglePanTool,
    pickTool,
    cancel,
    cancelOnCanvas,
  };
}
