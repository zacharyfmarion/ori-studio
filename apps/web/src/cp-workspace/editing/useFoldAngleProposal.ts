/**
 * What the fold-angle tools hold back until it is accepted: an answer from Solve
 * Fold Angles, or the creases Solve Undecided Creases worked out. One at a time.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import type { OristudioCpCommandPayload } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { isVertexSolveOperation, useVertexSolve } from '../foldAngleSolve/useVertexSolve';
import { usePropagationDraft } from '../foldPropagation/usePropagationDraft';
import type { CpToolOptionWindow } from '../toolOptions/toolOptionWindow';
import type { ToolPreviewSegment } from '../tools/types';
import type { CpToolLifecycle } from './useCpToolLifecycle';

/** Take the fields one by one: this object is a new one at every render. */
export interface FoldAngleProposal {
  /** The window that asks the question, or null while there is none to answer. */
  readonly option: CpToolOptionWindow | null;
  /** The creases as they would be. */
  readonly segments: readonly ToolPreviewSegment[];
  /** The creases they stand in for, which are not drawn meanwhile. */
  readonly replacedLineIds: readonly number[];
  /** Work out what a tool's commit proposes. False when the tool is not one of these. */
  readonly begin: (
    operationId: OristudioCpOperationId,
    points: readonly Point[],
    pickedLineIds: readonly number[]
  ) => boolean;
  /** Work out the undecided creases among those selected. */
  readonly beginInSelection: () => void;
  /** Another answer, if there are several. False when there is none to step to. */
  readonly step: (delta: number) => boolean;
  /** False when nothing was proposed. */
  readonly accept: () => boolean;
  /**
   * False when nothing was proposed, though an answer still being worked out is
   * dropped all the same.
   */
  readonly turnDown: () => boolean;
}

export function useFoldAngleProposal(tool: CpToolLifecycle): FoldAngleProposal {
  const lineSegments = useCpEditor(
    (state) => state.document?.document.crease_pattern.line_segments
  );
  const selectedLineIds = useCpEditor((state) => state.selection.lines);
  const { runCommand, previewCommand } = useCpEditorController();
  const { activeCommand, buildPayload } = tool;
  const activeOperation = activeCommand?.operationId;

  // Both tools hold a proposal instead of committing on their final click, and
  // both need the tool's own payload defaults to preview it. One closure, because
  // two copies of it drifting apart would mean two tools previewing against
  // different grid widths.
  const buildActivePayload = useCallback(
    (payload: OristudioCpCommandPayload) =>
      activeCommand ? buildPayload(activeCommand, payload) : payload,
    [activeCommand, buildPayload]
  );

  // Both vertex solve modes can return multiple answers. The hook keeps the
  // chosen preview together with the payload that produced it.
  const vertexSolve = useVertexSolve({
    activeOperation,
    preview: previewCommand,
    execute: runCommand,
    buildPayload: buildActivePayload,
    lineSegments,
  });

  // Propagation is the one tool whose scope is the selection *or* a click, so it
  // takes the selection separately rather than through the shared payload
  // closure above — which the three-angle solve uses too, and which must not
  // acquire one.
  const propagation = usePropagationDraft({
    preview: previewCommand,
    execute: runCommand,
    buildPayload: buildActivePayload,
    documentVersion: lineSegments,
    scopeLineIds: selectedLineIds,
  });

  // Arming one fold-angle tool disarms the other, which everything below
  // assumes. Left to itself a held proposal outlives the tool that made it: its
  // window is hidden behind the other's, while its replaced ids go on hiding
  // creases with nothing on screen to explain why.
  useEffect(() => {
    if (activeOperation !== 'PropagateFoldAngles') propagation.cancel();
  }, [activeOperation, propagation]);

  // Unions rather than chains: the two tools are mutually exclusive by the
  // effect above, and a chain would silently hide one of them if that ever
  // stopped being true.
  const segments = useMemo(
    () => [...propagation.segments, ...vertexSolve.segments],
    [propagation.segments, vertexSolve.segments]
  );
  const replacedLineIds = useMemo(
    () => [...propagation.replacedLineIds, ...vertexSolve.replacedLineIds],
    [propagation.replacedLineIds, vertexSolve.replacedLineIds]
  );

  const begin = useCallback<FoldAngleProposal['begin']>(
    (operationId, points, pickedLineIds) => {
      // Propagation does not apply on its seed click. It can rewrite
      // hundreds of creases at once, and a change that large is looked at before
      // it lands — the draft waits for an explicit Confirm.
      if (operationId === 'PropagateFoldAngles') {
        const seed = points[0];
        // Scoped to the pattern the click landed in, and never to the selection:
        // a click is a statement about a place, and the selection here may be
        // minutes old and about another pattern entirely.
        if (seed) void propagation.beginAtPoint(seed);
        return true;
      }
      if (isVertexSolveOperation(operationId)) {
        void vertexSolve.begin(operationId, {
          line_ids: [...pickedLineIds],
          points: [...points],
        });
        return true;
      }
      return false;
    },
    [propagation, vertexSolve]
  );
  const beginInSelection = useCallback(() => void propagation.beginInSelection(), [propagation]);

  const step = useCallback(
    (delta: number) => {
      if (!vertexSolve.steppable) return false;
      vertexSolve.step(delta);
      return true;
    },
    [vertexSolve]
  );
  const accept = useCallback(() => {
    if (propagation.draft) {
      void propagation.apply();
      return true;
    }
    if (!vertexSolve.review) return false;
    void vertexSolve.apply();
    return true;
  }, [propagation, vertexSolve]);
  const turnDown = useCallback(() => {
    if (propagation.draft) {
      propagation.cancel();
      return true;
    }
    // Escape can also arrive between the final pick and the worker reply.
    vertexSolve.cancel();
    return vertexSolve.review !== null;
  }, [propagation, vertexSolve]);

  return {
    // At most one is ever open, so this is a choice between "one" and "none",
    // never a tiebreak.
    option: propagation.option ?? vertexSolve.option,
    segments,
    replacedLineIds,
    begin,
    beginInSelection,
    step,
    accept,
    turnDown,
  };
}
