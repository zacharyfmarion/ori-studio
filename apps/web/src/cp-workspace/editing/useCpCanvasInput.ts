/**
 * What a press on the canvas does with the tool in hand: where it lands, what it
 * shows, what it commits, and what a plain click selects. The pattern is that of
 * the editor it is under.
 */
import { useCallback, useMemo } from 'react';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import type { OristudioCpCommandPayload } from '../../engine/oristudioCpTypes';
import { selectedCpLineSegments } from '../../lib/creasePatternClipboard';
import { emptyOristudioCpSelection, ORIEDITA_PAPER_BOUNDS } from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import {
  cpCommandCommitsWebSide,
  type OristudioCpOperationId,
} from '../../lib/oristudioCpCommands';
import type { CreasePatternWebglCanvasProps } from '../CreasePatternWebglCanvas';
import { isVertexSolveOperation } from '../foldAngleSolve/useVertexSolve';
import { isCpMeasurementOperation } from '../measure';
import {
  firstPickKind,
  selectionMoveSnapSurroundings,
  snapDrawPoint,
  snapDrawPointToCrease,
  snapSelectionMove,
} from '../picking/pointerSnaps';
import { activeToolInput } from '../tools/activeToolInput';
import { cpInputModel } from '../tools/inputModelRegistry';
import {
  allowsDirectEntitySelection,
  creaseClickSelection,
  creaseTransformTool,
  isCreaseToggleMvClickTool,
  isLengthenCreaseOperation,
  isLineClickSelectionOperation,
  isLineEraseClickTool,
  isModelAlignedBoxOperation,
  isRestrictedDrawOperation,
  isSelectionCircleApplyOperation,
  isVariablePointSequenceOperation,
  toolClickAction,
} from '../tools/predicates';
import { usePickToolSelectionReset } from '../tools/usePickToolSelectionReset';
import { withShiftLatch } from '../touchModifiers/shiftLatch';
import type { CpMeasureSession } from './useCpMeasureSession';
import type { CpToolLifecycle } from './useCpToolLifecycle';
import { useCpToolPreview } from './useCpToolPreview';
import { useFoldAngleProposal } from './useFoldAngleProposal';

/** What the screen the canvas is on does with a press. */
export interface CpCanvasSurroundings {
  /** Any click on the canvas is one outside whatever else lies on it. */
  readonly releaseCanvasObjects: () => void;
  /** Take the commit of a tool that makes no crease and has no kernel command. */
  readonly commitWebSide: (operationId: OristudioCpOperationId, points: readonly Point[]) => void;
}

/** The canvas's props that say what a press does, by its own names and none left out. */
export type CpCanvasInputProps = {
  readonly [
    Prop in
      | 'onSelect'
      | 'onBoxSelect'
      | 'onTranslateSelection'
      | 'resolveMoveSnap'
      | 'activeToolInputMode'
      | 'activeToolOperationId'
      | 'activeToolStepKinds'
      | 'activeToolCommitsLoneCandidate'
      | 'onSnapDistanceChange'
      | 'activeToolLineCount'
      | 'activeToolDualMirror'
      | 'activeToolMeasureCreasePick'
      | 'activeToolConverging'
      | 'activeToolSquareBisector'
      | 'activeToolVoronoi'
      | 'activeToolDashedPreview'
      | 'activeToolTransform'
      | 'voronoiSeeds'
      | 'onVoronoiSeedsChange'
      | 'activeToolRequireSnap'
      | 'activeToolClickAction'
      | 'eraseLineType'
      | 'resolveDrawPoint'
      | 'resolveDrawPointOnCrease'
      | 'resolveFirstPickKind'
      | 'onToolCommit'
      | 'onToolPreviewInput'
      | 'onToolPickProgress'
      | 'onToolSnapKind'
      | 'toolCommandPreviewSegments'
      | 'toolCommandHighlightSegments'
      | 'toolReplacedLineIds'
      | 'toolCommandPreviewPoints'
      | 'toolPreviewColor'
      | 'activeToolModelAlignedBox'
      | 'onEraseBox'
      | 'onEraseLine'
      | 'onEraseCircle'
  ]: CreasePatternWebglCanvasProps[Prop];
};

export function useCpCanvasInput(
  tool: CpToolLifecycle,
  measure: CpMeasureSession,
  { releaseCanvasObjects, commitWebSide }: CpCanvasSurroundings
) {
  const open = useCpEditor((state) => state.document);
  const oristudioCpSelection = useCpEditor((state) => state.selection);
  const oristudioCpViewport = useCpEditor((state) => state.viewOptions);
  const {
    runCommand: executeOristudioCpCommand,
    toggleLine: toggleOristudioCpLineSelection,
    togglePoint: toggleOristudioCpPointSelection,
    toggleCircle: toggleOristudioCpCircleSelection,
    unselectLine: unselectOristudioCpLine,
    setSelection: setOristudioCpSelection,
    clearSelection: clearOristudioCpSelection,
    transformSelection: transformOristudioCpSelection,
  } = useCpEditorController();
  const {
    toolState: cpToolState,
    activeCommand: activeCpCommand,
    options: cpToolOptions,
    points: cpToolPoints,
    setPoints: setCpToolPoints,
    showProgress,
    clearInput,
    settle,
    buildPayload: buildCpCommandPayload,
    setSnapDistance,
  } = tool;
  const { take: takeMeasurement, showPicked: showMeasurePicked } = measure;
  const editableCp = open?.document ?? null;
  const editableCpBounds = ORIEDITA_PAPER_BOUNDS;
  const selectedEditableCpLines = useMemo(
    () => selectedCpLineSegments(editableCp, oristudioCpSelection),
    [editableCp, oristudioCpSelection]
  );

  const proposal = useFoldAngleProposal(tool);
  const { propagation, vertexSolve, openToolOptionWindow } = proposal;

  const handleApplyActiveContextCommand = useCallback(() => {
    // Propagation's Apply *opens* a draft rather than committing one: this is
    // the "Propagate in selection" button, the gesture that says the scope is
    // the selection — the seed click's counterpart, and the only one of the two
    // that consults it. The change itself still waits for the draft window's own
    // Apply.
    if (activeCpCommand?.operationId === 'PropagateFoldAngles') {
      if (editableCp) void propagation.beginInSelection();
      return;
    }
    if (
      !editableCp ||
      !activeCpCommand ||
      activeCpCommand.uiStatus !== 'ready' ||
      ((activeCpCommand.toolSteps?.length ?? 0) > 0 &&
        !isVariablePointSequenceOperation(activeCpCommand.operationId))
    ) {
      return;
    }
    if (activeCpCommand.operationId === 'VoronoiCreate' && cpToolPoints.length === 0) {
      return;
    }

    void (async () => {
      const selectionPayload: OristudioCpCommandPayload = {
        line_ids: oristudioCpSelection.lines,
      };
      if (
        activeCpCommand.operationId === 'CircleChangeColor' ||
        isSelectionCircleApplyOperation(activeCpCommand.operationId)
      ) {
        selectionPayload.circle_ids = oristudioCpSelection.circles;
      }
      if (activeCpCommand.operationId === 'VoronoiCreate') {
        selectionPayload.points = [...cpToolPoints];
      }
      const succeeded = await executeOristudioCpCommand(
        activeCpCommand.operationId,
        buildCpCommandPayload(activeCpCommand, selectionPayload)
      );
      if (succeeded && activeCpCommand.operationId === 'VoronoiCreate') {
        setCpToolPoints([]);
      }
      settle(activeCpCommand.operationId, succeeded);
    })();
  }, [
    activeCpCommand,
    buildCpCommandPayload,
    cpToolPoints,
    editableCp,
    executeOristudioCpCommand,
    oristudioCpSelection.circles,
    oristudioCpSelection.lines,
    propagation,
    setCpToolPoints,
    settle,
  ]);

  const handleClearActiveContextInput = useCallback(() => {
    if (!activeCpCommand || activeCpCommand.operationId !== 'VoronoiCreate') return;
    clearInput(activeCpCommand.operationId);
  }, [activeCpCommand, clearInput]);

  const selectionMoveSnapDocument = useMemo(
    () => selectionMoveSnapSurroundings(editableCp, oristudioCpSelection.lines),
    [editableCp, oristudioCpSelection.lines]
  );

  const resolveEditableMoveSnap = useCallback(
    (rawDelta: Point, toleranceModel: number) =>
      snapSelectionMove(
        selectionMoveSnapDocument,
        selectedEditableCpLines,
        rawDelta,
        editableCpBounds,
        oristudioCpViewport,
        toleranceModel
      ),
    [editableCpBounds, oristudioCpViewport, selectedEditableCpLines, selectionMoveSnapDocument]
  );

  const resolveEditableDrawModelPoint = useCallback(
    (rawPoint: Point, toleranceModel: number) =>
      snapDrawPoint(
        editableCp,
        rawPoint,
        editableCpBounds,
        oristudioCpViewport,
        toleranceModel,
        activeCpCommand?.operationId
      ),
    [activeCpCommand?.operationId, editableCp, editableCpBounds, oristudioCpViewport]
  );

  const resolveEditableDrawPointOnCrease = useCallback(
    (rawPoint: Point, toleranceModel: number) =>
      snapDrawPointToCrease(
        editableCp,
        rawPoint,
        editableCpBounds,
        oristudioCpViewport,
        toleranceModel
      ),
    [editableCp, editableCpBounds, oristudioCpViewport]
  );

  const resolveEditableFirstPickKind = useCallback(
    (rawPoint: Point, toleranceModel: number, pointPriorityModel: number) =>
      firstPickKind(
        editableCp,
        rawPoint,
        editableCpBounds,
        oristudioCpViewport,
        toleranceModel,
        pointPriorityModel
      ),
    [editableCp, editableCpBounds, oristudioCpViewport]
  );

  // WebGL draw tools: commit a tool's collected points through the kernel command
  // (creases are resolved kernel-side from the points), then keep it active.
  const handleWebglToolCommit = useCallback(
    (commit: { points?: readonly Point[]; lineIds?: readonly number[]; additive?: boolean }) => {
      const command = activeCpCommand;
      if (!command || command.uiStatus !== 'ready') return;
      const points = commit.points ?? [];
      const pickedLineIds = commit.lineIds ?? [];
      // Line-entity tools (Lengthen) commit the picked crease ids as `line_ids`
      // and carry no points; the kernel operates on those creases directly. Every
      // other tool's engine only commits once it has its full point count, so any
      // non-empty point list is valid — including 1-point tools (DrawPoint,
      // DeletePoint, tangent-through-point, …). Reject only an empty commit.
      const isLineEntityCommit = pickedLineIds.length > 0 && points.length === 0;
      if (!isLineEntityCommit && points.length === 0) return;

      // Propagation does not apply on its seed click. It can rewrite
      // hundreds of creases at once, and a change that large is looked at before
      // it lands — the draft waits for an explicit Confirm.
      if (command.operationId === 'PropagateFoldAngles') {
        const seed = points[0];
        // Scoped to the pattern the click landed in, and never to the selection:
        // a click is a statement about a place, and the selection here may be
        // minutes old and about another pattern entirely.
        if (seed) void propagation.beginAtPoint(seed);
        settle(command.operationId);
        return;
      }

      if (isVertexSolveOperation(command.operationId)) {
        void vertexSolve.begin(command.operationId, {
          line_ids: [...pickedLineIds],
          points: [...points],
        });
        settle(command.operationId);
        return;
      }

      // Web-side commits: what the tool produces is a `CanvasAnnotation`, so the
      // kernel must never see it — `executeOristudioCpCommand` would refuse an
      // operation it has never heard of. Asked through one predicate shared with
      // the preview path below, so a future web-side tool cannot be wired into
      // one and forgotten in the other. Today the only member is the suppression
      // region; `addRegion` places it under the annotation stack and records the
      // undo entry itself.
      if (cpCommandCommitsWebSide(command.operationId)) {
        commitWebSide(command.operationId, points);
        settle(command.operationId);
        return;
      }

      if (isCpMeasurementOperation(command.operationId)) {
        takeMeasurement(command, points, pickedLineIds);
        return;
      }
      void (async () => {
        const succeeded = await executeOristudioCpCommand(
          command.operationId,
          buildCpCommandPayload(command, {
            // Line-entity commits send the picked ids. Box select/unselect, flip,
            // and erase resolve their region from the box *points* kernel-side and
            // must send empty line_ids — CreaseSelect prioritises line_ids over the
            // box, so passing the prior selection would re-select it instead of the
            // new region. Other tools carry the prior selection as their input.
            line_ids: isLineEntityCommit
              ? [...pickedLineIds]
              : isCreaseToggleMvClickTool(command.operationId) ||
                  isLineEraseClickTool(command.operationId) ||
                  isLineClickSelectionOperation(command.operationId) ||
                  // Square Bisector's point mode resolves everything from its 4
                  // points; the kernel routes to line mode when line_ids has ≥3, so
                  // never leak the ambient selection into it.
                  command.operationId === 'SquareBisector' ||
                  // Lengthen commits a 3-point selection line + target; the kernel
                  // prioritises line_ids ≥ 2, so a stray ambient selection would
                  // hijack it into the click-pick path. Send its points alone.
                  isLengthenCreaseOperation(command.operationId)
                ? []
                : oristudioCpSelection.lines,
            circle_ids: oristudioCpSelection.circles,
            points: [...points],
            // A plain box/lasso/polygon select replaces the selection; holding a
            // modifier (additive) adds to it. The kernel selects are additive by
            // default, so the replace is done kernel-side when this is true.
            replace_selection:
              command.operationId === 'CreaseSelect' ||
              command.operationId === 'SelectLasso' ||
              command.operationId === 'SelectPolygon'
                ? !withShiftLatch(commit.additive)
                : undefined,
          })
        );
        settle(command.operationId, succeeded);
      })();
    },
    [
      propagation,
      activeCpCommand,
      buildCpCommandPayload,
      commitWebSide,
      executeOristudioCpCommand,
      oristudioCpSelection.circles,
      oristudioCpSelection.lines,
      vertexSolve,
      settle,
      takeMeasurement,
    ]
  );

  usePickToolSelectionReset(activeCpCommand?.operationId);

  // Drive the step prompt in lock-step with the inputs a tool has taken: creases for
  // a line-entity tool (Lengthen), placed points for a point-sequence one. Derive the
  // step from the count (reset, then advance once per input) so a multi-step tool
  // reads "Pick destination point" once its source point is down, instead of sitting
  // on step one for the whole gesture.
  const handleWebglToolPickProgress = useCallback(
    (picked: number) => {
      const command = activeCpCommand;
      if (!command || command.uiStatus !== 'ready') return;
      if (isCpMeasurementOperation(command.operationId)) showMeasurePicked(picked);
      showProgress(command.operationId, picked);
    },
    [activeCpCommand, showMeasurePicked, showProgress]
  );

  // The canvas drops a half-placed sequence when it is handed new steps, so this
  // is made again only for these three.
  const webglActiveTool = useMemo(
    () => activeToolInput(activeCpCommand, cpToolState.phase, oristudioCpSelection.circles.length),
    [activeCpCommand, cpToolState.phase, oristudioCpSelection.circles.length]
  );

  // The crease transform tools (Move / Copy, two- and four-point) preview by
  // transforming the selection on the canvas itself, so they take no kernel
  // preview — see `activeToolTransform` on the WebGL surface.
  const webglActiveToolTransform = useMemo(
    () => creaseTransformTool(activeCpCommand?.operationId),
    [activeCpCommand?.operationId]
  );
  const {
    toolPreviewColor,
    cpPreviewSegments,
    cpReplacedLineIds,
    webglToolHighlightSegments,
    webglToolPreviewPoints,
    cpToolUnavailable,
    cpToolForcedAssignment,
    handleWebglToolPreviewInput,
  } = useCpToolPreview(tool, measure, proposal, {
    mode: webglActiveTool.mode,
    transform: webglActiveToolTransform,
  });

  // WebGL Voronoi seed clicks: mirror them into `cpToolPoints` (the source the
  // contextual Apply button commits) and drive the live diagram preview. The kernel
  // snaps/toggles/rebuilds from the accumulated click list, so we just pass it along.
  const handleWebglVoronoiSeeds = useCallback(
    (seeds: readonly Point[]) => {
      setCpToolPoints([...seeds]);
      handleWebglToolPreviewInput(seeds, []);
    },
    [handleWebglToolPreviewInput, setCpToolPoints]
  );

  const handleEditableLineClick = useCallback(
    (id: number, additive = false) => {
      if (
        activeCpCommand?.uiStatus === 'ready' &&
        cpToolState.phase === 'active' &&
        isCreaseToggleMvClickTool(activeCpCommand.operationId)
      ) {
        setCpToolPoints([]);
        void (async () => {
          const succeeded = await executeOristudioCpCommand(
            activeCpCommand.operationId,
            buildCpCommandPayload(activeCpCommand, { line_ids: [id] })
          );
          settle(activeCpCommand.operationId, succeeded);
        })();
        return;
      }

      // Box Select / Lasso Select and their deselect twins: a click has no region
      // to resolve, so it applies the tool to the crease under the cursor. Select
      // takes just that crease, or with Shift adds it / takes it back out; deselect
      // removes it and leaves an unselected crease alone.
      //
      // Straight to the selection store rather than through a kernel select
      // command, which is what Box Select's click has always done and the only path
      // that composes with itself: a kernel select rebuilds the whole selection from
      // the document's own `selected` flags, and those flags never see a click.
      // Running Box Deselect's click through the kernel is why a click there used to
      // drop every crease that had been *clicked* into the selection — and mark the
      // document dirty for a change that is only a selection.
      const clickSelection = creaseClickSelection({
        activeOperationId: activeCpCommand?.operationId ?? null,
        phase: cpToolState.phase,
      });
      if (clickSelection === 'select') {
        toggleOristudioCpLineSelection(id, additive);
        return;
      }
      if (clickSelection === 'unselect') {
        unselectOristudioCpLine(id);
        return;
      }

      if (cpToolState.phase === 'active') return;
      toggleOristudioCpLineSelection(id, additive);
    },
    [
      activeCpCommand,
      buildCpCommandPayload,
      cpToolState.phase,
      executeOristudioCpCommand,
      setCpToolPoints,
      settle,
      toggleOristudioCpLineSelection,
      unselectOristudioCpLine,
    ]
  );

  const handleEditablePointClick = useCallback(
    (id: number, additive = false) => {
      if (
        cpToolState.phase === 'active' &&
        !allowsDirectEntitySelection(activeCpCommand?.operationId)
      ) {
        return;
      }
      toggleOristudioCpPointSelection(id, additive);
    },
    [activeCpCommand?.operationId, cpToolState.phase, toggleOristudioCpPointSelection]
  );

  const handleEditableCircleClick = useCallback(
    (id: number, additive = false) => {
      if (
        cpToolState.phase === 'active' &&
        !allowsDirectEntitySelection(activeCpCommand?.operationId)
      ) {
        return;
      }
      toggleOristudioCpCircleSelection(id, additive);
    },
    [activeCpCommand?.operationId, cpToolState.phase, toggleOristudioCpCircleSelection]
  );

  const canvas: CpCanvasInputProps = {
    onSelect: (hit, shiftHeld) => {
      // The canvas reports the Shift key; the rail's latch is how
      // a device with no Shift key says the same thing. Merged
      // here, at the boundary, so everything past this line sees
      // one `additive` with one meaning — and so the latch
      // inherits exactly the behaviour Shift has today, including
      // the store-ids-versus-kernel-flags split it already lives
      // with (see `implementation-plans/lasso-click-selection.md`).
      const additive = withShiftLatch(shiftHeld);
      // Any click on the canvas is a click outside every canvas
      // object — the overlay captures presses that land on one and
      // they never reach here. So deselect first, whether or not
      // the click found a crease. Taking a crease selection would
      // clear an object anyway, but a click that *deselects* the
      // last crease leaves no claim behind to do it.
      releaseCanvasObjects();
      if (!hit) {
        if (!additive) clearOristudioCpSelection();
        return;
      }
      if (hit.kind === 'line') handleEditableLineClick(hit.id, additive);
      else if (hit.kind === 'point') handleEditablePointClick(hit.id, additive);
      else handleEditableCircleClick(hit.id, additive);
    },
    onBoxSelect: (sets, shiftHeld) => {
      const additive = withShiftLatch(shiftHeld);
      const merge = (prev: number[], next: number[]) => Array.from(new Set([...prev, ...next]));
      const base = additive ? oristudioCpSelection : emptyOristudioCpSelection();
      setOristudioCpSelection({
        ...base,
        lines: additive ? merge(base.lines, sets.lines) : sets.lines,
        points: additive ? merge(base.points, sets.points) : sets.points,
        circles: additive ? merge(base.circles, sets.circles) : sets.circles,
      });
    },
    onTranslateSelection: (delta) => {
      void transformOristudioCpSelection({ kind: 'translate', delta });
    },
    resolveMoveSnap: resolveEditableMoveSnap,
    activeToolInputMode: webglActiveTool.mode,
    activeToolOperationId: activeCpCommand?.operationId ?? null,
    activeToolStepKinds: webglActiveTool.stepKinds,
    activeToolCommitsLoneCandidate:
      cpInputModel(activeCpCommand?.operationId)?.commitOnLoneCandidate ?? false,
    onSnapDistanceChange: setSnapDistance,
    activeToolLineCount: webglActiveTool.lineCount,
    activeToolDualMirror: webglActiveTool.dualMirror,
    activeToolMeasureCreasePick: measure.kind === 'distance',
    activeToolConverging: webglActiveTool.converging,
    activeToolSquareBisector: webglActiveTool.squareBisector,
    activeToolVoronoi: webglActiveTool.voronoi,
    activeToolDashedPreview: isCpMeasurementOperation(activeCpCommand?.operationId),
    activeToolTransform: webglActiveToolTransform,
    voronoiSeeds: cpToolPoints,
    onVoronoiSeedsChange: handleWebglVoronoiSeeds,
    activeToolRequireSnap: isRestrictedDrawOperation(activeCpCommand?.operationId),
    activeToolClickAction: toolClickAction(activeCpCommand?.operationId),
    eraseLineType: cpToolOptions.customLineType,
    resolveDrawPoint: resolveEditableDrawModelPoint,
    resolveDrawPointOnCrease: resolveEditableDrawPointOnCrease,
    resolveFirstPickKind: resolveEditableFirstPickKind,
    onToolCommit: handleWebglToolCommit,
    onToolPreviewInput: handleWebglToolPreviewInput,
    onToolPickProgress: handleWebglToolPickProgress,
    onToolSnapKind: isCpMeasurementOperation(activeCpCommand?.operationId)
      ? measure.showSnap
      : undefined,
    toolCommandPreviewSegments: cpPreviewSegments,
    toolCommandHighlightSegments: webglToolHighlightSegments,
    toolReplacedLineIds: cpReplacedLineIds,
    toolCommandPreviewPoints: webglToolPreviewPoints,
    toolPreviewColor,
    activeToolModelAlignedBox: isModelAlignedBoxOperation(activeCpCommand?.operationId),
    onEraseBox: (points) => {
      void executeOristudioCpCommand('LineSegmentDelete', {
        line_ids: [],
        points: [...points],
      });
    },
    onEraseLine: (id) => {
      void executeOristudioCpCommand('LineSegmentDelete', { line_ids: [id] });
    },
    onEraseCircle: (id) => {
      void executeOristudioCpCommand('LineSegmentDelete', { circle_ids: [id] });
    },
  };

  return {
    canvas,
    propagation,
    vertexSolve,
    openToolOptionWindow,
    cpToolUnavailable,
    cpToolForcedAssignment,
    handleApplyActiveContextCommand,
    handleClearActiveContextInput,
  };
}
