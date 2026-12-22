/**
 * What the fold-angle tools hold back until it is accepted: an answer from Solve
 * Fold Angles, or the creases Solve Undecided Creases worked out.
 */
import { useCallback, useEffect } from 'react';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import type { OristudioCpCommandPayload } from '../../engine/oristudioCpTypes';
import { useVertexSolve } from '../foldAngleSolve/useVertexSolve';
import { usePropagationDraft } from '../foldPropagation/usePropagationDraft';
import type { CpToolLifecycle } from './useCpToolLifecycle';

export function useFoldAngleProposal(tool: CpToolLifecycle) {
  const open = useCpEditor((state) => state.document);
  const oristudioCpSelection = useCpEditor((state) => state.selection);
  const { runCommand: executeOristudioCpCommand, previewCommand: previewOristudioCpCommand } =
    useCpEditorController();
  const { activeCommand: activeCpCommand, buildPayload: buildCpCommandPayload } = tool;
  const editableCp = open?.document ?? null;

  // Both fold-angle tools hold a proposal instead of committing on their final
  // click, and both need the panel's own payload defaults to preview it. One
  // closure, because two copies of it drifting apart would mean two tools
  // previewing against different grid widths.
  const buildActiveCpCommandPayload = useCallback(
    (payload: OristudioCpCommandPayload) =>
      activeCpCommand ? buildCpCommandPayload(activeCpCommand, payload) : payload,
    [activeCpCommand, buildCpCommandPayload]
  );

  // Both vertex solve modes can return multiple answers. The hook keeps the
  // chosen preview together with the payload that produced it.
  const vertexSolve = useVertexSolve({
    activeOperation: activeCpCommand?.operationId,
    preview: previewOristudioCpCommand,
    execute: executeOristudioCpCommand,
    buildPayload: buildActiveCpCommandPayload,
    lineSegments: editableCp?.crease_pattern.line_segments,
  });

  // Propagation is the one tool whose scope is the selection *or* a click, so it
  // takes the selection separately rather than through the shared payload
  // closure above — which the three-angle solve uses too, and which must not
  // acquire one.
  const propagation = usePropagationDraft({
    preview: previewOristudioCpCommand,
    execute: executeOristudioCpCommand,
    buildPayload: buildActiveCpCommandPayload,
    documentVersion: editableCp?.crease_pattern.line_segments,
    scopeLineIds: oristudioCpSelection.lines,
  });

  // Arming one fold-angle tool disarms the other, which is the invariant the
  // shared option layer and the Enter/Escape rungs below already assume. Left
  // to itself a held proposal outlives the tool that made it: its window is
  // hidden behind the other's, while its replaced ids go on hiding creases with
  // nothing on screen to explain why.
  const activeCpOperationId = activeCpCommand?.operationId;
  useEffect(() => {
    if (activeCpOperationId !== 'PropagateFoldAngles') propagation.cancel();
  }, [activeCpOperationId, propagation]);

  /**
   * The window a solve tool is currently asking a question through, if any.
   *
   * One source of truth for two decisions: which window the single
   * `CpToolOptionLayer` renders, and whether the selection toolbar stands down.
   * The mutual-exclusion effect above guarantees at most one is ever open, so
   * the `??` is a choice between "one" and "none", never a tiebreak.
   */
  const openToolOptionWindow = propagation.option ?? vertexSolve.option;

  return { propagation, vertexSolve, openToolOptionWindow };
}

export type FoldAngleProposal = ReturnType<typeof useFoldAngleProposal>;
