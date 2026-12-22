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
  cpCommandRequiresContextApply,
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
import type { ToolCommit } from '../tools/types';
import { usePickToolSelectionReset } from '../tools/usePickToolSelectionReset';
import { withShiftLatch } from '../touchModifiers/shiftLatch';
import type { CpMeasureSession } from './useCpMeasureSession';
import type { CpToolLifecycle } from './useCpToolLifecycle';
import { useCpToolPreview } from './useCpToolPreview';
import { useFoldAngleProposal, type FoldAngleProposal } from './useFoldAngleProposal';

/** What the screen the canvas is on does with a press. */
export interface CpCanvasSurroundings {
  /** Any click on the canvas is one outside whatever else lies on it. */
  readonly releaseCanvasObjects: () => void;
  /**
   * Take the commit of a tool that makes no crease and has no kernel command. The
   * same function until what it is made from changes, or the canvas's commit is
   * made again at every render.
   */
  readonly commitWebSide: (operationId: OristudioCpOperationId, points: readonly Point[]) => void;
}

/** The canvas's props that say what a press does. */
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

export interface CpCanvasInput {
  /** For the canvas, to be spread onto it. */
  readonly canvas: CpCanvasInputProps;
  /** For the tool's window, by that window's own names. */
  readonly window: {
    readonly pendingPointCount: number;
    /** Kernel code for why the tool has no answer for what is placed so far. */
    readonly unavailable: string | null;
    readonly toolNotice: string | null;
    /** Only for a tool that waits to be applied, and one with something to clear. */
    readonly onApply: (() => void) | undefined;
    readonly onClearInput: (() => void) | undefined;
  };
  /** The fold angles waiting for an answer. */
  readonly proposal: Pick<FoldAngleProposal, 'option' | 'step' | 'accept' | 'turnDown'>;
}

export function useCpCanvasInput(
  tool: CpToolLifecycle,
  measure: CpMeasureSession,
  { releaseCanvasObjects, commitWebSide }: CpCanvasSurroundings
): CpCanvasInput {
  const pattern = useCpEditor((state) => state.document?.document ?? null);
  const selection = useCpEditor((state) => state.selection);
  const viewOptions = useCpEditor((state) => state.viewOptions);
  const {
    runCommand,
    toggleLine,
    togglePoint,
    toggleCircle,
    unselectLine,
    setSelection,
    clearSelection,
    transformSelection,
  } = useCpEditorController();
  const {
    toolState: { phase },
    activeCommand,
    options,
    points: seeds,
    setPoints: setSeeds,
    showProgress,
    clearInput,
    settle,
    buildPayload,
    setSnapDistance,
  } = tool;
  const { take: takeMeasurement, showPicked: showMeasurePicked } = measure;
  const operationId = activeCommand?.operationId;

  const proposal = useFoldAngleProposal(tool);
  const { begin: beginProposal, beginInSelection: beginProposalInSelection } = proposal;

  const apply = useCallback(() => {
    // Propagation's Apply *opens* a draft rather than committing one: this is
    // the "Propagate in selection" button, the gesture that says the scope is
    // the selection — the seed click's counterpart, and the only one of the two
    // that consults it. The change itself still waits for the draft window's own
    // Apply.
    if (activeCommand?.operationId === 'PropagateFoldAngles') {
      if (pattern) beginProposalInSelection();
      return;
    }
    if (
      !pattern ||
      !activeCommand ||
      activeCommand.uiStatus !== 'ready' ||
      ((activeCommand.toolSteps?.length ?? 0) > 0 &&
        !isVariablePointSequenceOperation(activeCommand.operationId))
    ) {
      return;
    }
    if (activeCommand.operationId === 'VoronoiCreate' && seeds.length === 0) {
      return;
    }

    void (async () => {
      const selectionPayload: OristudioCpCommandPayload = {
        line_ids: selection.lines,
      };
      if (
        activeCommand.operationId === 'CircleChangeColor' ||
        isSelectionCircleApplyOperation(activeCommand.operationId)
      ) {
        selectionPayload.circle_ids = selection.circles;
      }
      if (activeCommand.operationId === 'VoronoiCreate') {
        selectionPayload.points = [...seeds];
      }
      const succeeded = await runCommand(
        activeCommand.operationId,
        buildPayload(activeCommand, selectionPayload)
      );
      if (succeeded && activeCommand.operationId === 'VoronoiCreate') {
        setSeeds([]);
      }
      settle(activeCommand.operationId, succeeded);
    })();
  }, [
    activeCommand,
    beginProposalInSelection,
    buildPayload,
    pattern,
    runCommand,
    seeds,
    selection.circles,
    selection.lines,
    setSeeds,
    settle,
  ]);

  const clear = useCallback(() => {
    if (!activeCommand || activeCommand.operationId !== 'VoronoiCreate') return;
    clearInput(activeCommand.operationId);
  }, [activeCommand, clearInput]);

  const selectedLines = useMemo(
    () => selectedCpLineSegments(pattern, selection),
    [pattern, selection]
  );
  const moveSurroundings = useMemo(
    () => selectionMoveSnapSurroundings(pattern, selection.lines),
    [pattern, selection.lines]
  );

  const resolveMoveSnap = useCallback(
    (rawDelta: Point, toleranceModel: number) =>
      snapSelectionMove(
        moveSurroundings,
        selectedLines,
        rawDelta,
        ORIEDITA_PAPER_BOUNDS,
        viewOptions,
        toleranceModel
      ),
    [viewOptions, selectedLines, moveSurroundings]
  );

  const resolveDrawPoint = useCallback(
    (rawPoint: Point, toleranceModel: number) =>
      snapDrawPoint(
        pattern,
        rawPoint,
        ORIEDITA_PAPER_BOUNDS,
        viewOptions,
        toleranceModel,
        operationId
      ),
    [operationId, pattern, viewOptions]
  );

  const resolveDrawPointOnCrease = useCallback(
    (rawPoint: Point, toleranceModel: number) =>
      snapDrawPointToCrease(pattern, rawPoint, ORIEDITA_PAPER_BOUNDS, viewOptions, toleranceModel),
    [pattern, viewOptions]
  );

  const resolveFirstPickKind = useCallback(
    (rawPoint: Point, toleranceModel: number, pointPriorityModel: number) =>
      firstPickKind(
        pattern,
        rawPoint,
        ORIEDITA_PAPER_BOUNDS,
        viewOptions,
        toleranceModel,
        pointPriorityModel
      ),
    [pattern, viewOptions]
  );

  // Commit a tool's collected points through the kernel command (creases are
  // resolved kernel-side from the points), then keep it active.
  const commit = useCallback(
    (committed: ToolCommit) => {
      const command = activeCommand;
      if (!command || command.uiStatus !== 'ready') return;
      const points = committed.points ?? [];
      const pickedLineIds = committed.lineIds ?? [];
      // Line-entity tools (Lengthen) commit the picked crease ids as `line_ids`
      // and carry no points; the kernel operates on those creases directly. Every
      // other tool's engine only commits once it has its full point count, so any
      // non-empty point list is valid — including 1-point tools (DrawPoint,
      // DeletePoint, tangent-through-point, …). Reject only an empty commit.
      const isLineEntityCommit = pickedLineIds.length > 0 && points.length === 0;
      if (!isLineEntityCommit && points.length === 0) return;

      if (beginProposal(command.operationId, points, pickedLineIds)) {
        settle(command.operationId);
        return;
      }

      // Web-side commits: what the tool produces is no crease, so the kernel must
      // never see it — it would refuse an operation it has never heard of. Asked
      // through one predicate shared with the preview, so a future web-side tool
      // cannot be wired into one and forgotten in the other.
      if (cpCommandCommitsWebSide(command.operationId)) {
        commitWebSide(command.operationId, points);
        settle(command.operationId);
        return;
      }

      if (measure.kind) {
        takeMeasurement(command, points, pickedLineIds);
        return;
      }
      void (async () => {
        const succeeded = await runCommand(
          command.operationId,
          buildPayload(command, {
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
                : selection.lines,
            circle_ids: selection.circles,
            points: [...points],
            // A plain box/lasso/polygon select replaces the selection; holding a
            // modifier (additive) adds to it. The kernel selects are additive by
            // default, so the replace is done kernel-side when this is true.
            replace_selection:
              command.operationId === 'CreaseSelect' ||
              command.operationId === 'SelectLasso' ||
              command.operationId === 'SelectPolygon'
                ? !withShiftLatch(committed.additive)
                : undefined,
          })
        );
        settle(command.operationId, succeeded);
      })();
    },
    [
      activeCommand,
      beginProposal,
      buildPayload,
      commitWebSide,
      measure.kind,
      runCommand,
      selection.circles,
      selection.lines,
      settle,
      takeMeasurement,
    ]
  );

  usePickToolSelectionReset(operationId);

  // Drive the step prompt in lock-step with the inputs a tool has taken: creases for
  // a line-entity tool (Lengthen), placed points for a point-sequence one, so a
  // multi-step tool reads "Pick destination point" once its source point is down,
  // instead of sitting on step one for the whole gesture.
  const reportProgress = useCallback(
    (picked: number) => {
      const command = activeCommand;
      if (!command || command.uiStatus !== 'ready') return;
      if (measure.kind) showMeasurePicked(picked);
      showProgress(command.operationId, picked);
    },
    [activeCommand, measure.kind, showMeasurePicked, showProgress]
  );

  // The canvas drops a half-placed sequence when it is handed new steps, so this
  // is made again only for these three.
  const input = useMemo(
    () => activeToolInput(activeCommand, phase, selection.circles.length),
    [activeCommand, phase, selection.circles.length]
  );
  // The crease transform tools (Move / Copy, two- and four-point) preview by
  // transforming the selection on the canvas itself, so they take no kernel
  // preview — see `activeToolTransform` on the WebGL surface.
  const transform = useMemo(() => creaseTransformTool(operationId), [operationId]);
  const preview = useCpToolPreview(tool, measure, input.mode, transform);
  const { follow: followPointer, segments: toolSegments } = preview;

  // A proposal rides the same channel as every other tool candidate, so the
  // fold-angle ramp and the angle badges pick it up with nothing new added.
  const previewSegments = useMemo(
    () => (proposal.segments.length === 0 ? toolSegments : [...toolSegments, ...proposal.segments]),
    [proposal.segments, toolSegments]
  );

  // Voronoi's seed clicks wait in the tool, which its Apply button commits, and
  // drive the live diagram preview. The kernel snaps/toggles/rebuilds from the
  // accumulated click list, so we just pass it along.
  const placeSeeds = useCallback(
    (placed: readonly Point[]) => {
      setSeeds([...placed]);
      followPointer(placed, []);
    },
    [followPointer, setSeeds]
  );

  const clickLine = (id: number, additive: boolean) => {
    if (
      activeCommand?.uiStatus === 'ready' &&
      phase === 'active' &&
      isCreaseToggleMvClickTool(activeCommand.operationId)
    ) {
      setSeeds([]);
      void (async () => {
        const succeeded = await runCommand(
          activeCommand.operationId,
          buildPayload(activeCommand, { line_ids: [id] })
        );
        settle(activeCommand.operationId, succeeded);
      })();
      return;
    }

    // Box Select / Lasso Select and their deselect twins: a click has no region
    // to resolve, so it applies the tool to the crease under the cursor. Select
    // takes just that crease, or with Shift adds it / takes it back out; deselect
    // removes it and leaves an unselected crease alone.
    //
    // Straight to the selection rather than through a kernel select command,
    // which is what Box Select's click has always done and the only path that
    // composes with itself: a kernel select rebuilds the whole selection from
    // the document's own `selected` flags, and those flags never see a click.
    // Running Box Deselect's click through the kernel is why a click there used to
    // drop every crease that had been *clicked* into the selection — and mark the
    // document dirty for a change that is only a selection.
    const clickSelection = creaseClickSelection({
      activeOperationId: operationId ?? null,
      phase,
    });
    if (clickSelection === 'select') {
      toggleLine(id, additive);
      return;
    }
    if (clickSelection === 'unselect') {
      unselectLine(id);
      return;
    }

    if (phase === 'active') return;
    toggleLine(id, additive);
  };
  const clicksSelect = phase !== 'active' || allowsDirectEntitySelection(operationId);

  const canvas: CpCanvasInputProps = {
    onSelect: (hit, shiftHeld) => {
      // The canvas reports the Shift key; the rail's latch is how a device with
      // no Shift key says the same thing. Merged here, at the boundary, so
      // everything past this line sees one `additive` with one meaning — and so
      // the latch inherits exactly the behaviour Shift has today, including the
      // store-ids-versus-kernel-flags split it already lives with (see
      // `implementation-plans/lasso-click-selection.md`).
      const additive = withShiftLatch(shiftHeld);
      // A press that lands on a canvas object never reaches here, so this one
      // was outside them all, whether or not it found a crease. Taking a crease
      // selection would clear an object anyway, but a click that *deselects* the
      // last crease leaves no claim behind to do it.
      releaseCanvasObjects();
      if (!hit) {
        if (!additive) clearSelection();
        return;
      }
      if (hit.kind === 'line') clickLine(hit.id, additive);
      else if (!clicksSelect) return;
      else if (hit.kind === 'point') togglePoint(hit.id, additive);
      else toggleCircle(hit.id, additive);
    },
    onBoxSelect: (sets, shiftHeld) => {
      const additive = withShiftLatch(shiftHeld);
      const merge = (prev: number[], next: number[]) => Array.from(new Set([...prev, ...next]));
      const base = additive ? selection : emptyOristudioCpSelection();
      setSelection({
        ...base,
        lines: additive ? merge(base.lines, sets.lines) : sets.lines,
        points: additive ? merge(base.points, sets.points) : sets.points,
        circles: additive ? merge(base.circles, sets.circles) : sets.circles,
      });
    },
    onTranslateSelection: (delta) => {
      void transformSelection({ kind: 'translate', delta });
    },
    resolveMoveSnap,
    resolveDrawPoint,
    resolveDrawPointOnCrease,
    resolveFirstPickKind,
    onSnapDistanceChange: setSnapDistance,

    activeToolInputMode: input.mode,
    activeToolStepKinds: input.stepKinds,
    activeToolLineCount: input.lineCount,
    activeToolDualMirror: input.dualMirror,
    activeToolConverging: input.converging,
    activeToolSquareBisector: input.squareBisector,
    activeToolVoronoi: input.voronoi,
    activeToolOperationId: operationId ?? null,
    activeToolCommitsLoneCandidate: cpInputModel(operationId)?.commitOnLoneCandidate ?? false,
    activeToolMeasureCreasePick: measure.kind === 'distance',
    activeToolDashedPreview: measure.kind !== null,
    activeToolTransform: transform,
    activeToolRequireSnap: isRestrictedDrawOperation(operationId),
    activeToolClickAction: toolClickAction(operationId),
    activeToolModelAlignedBox: isModelAlignedBoxOperation(operationId),
    eraseLineType: options.customLineType,

    onToolCommit: commit,
    onToolPreviewInput: followPointer,
    onToolPickProgress: reportProgress,
    onToolSnapKind: measure.kind ? measure.showSnap : undefined,
    voronoiSeeds: seeds,
    onVoronoiSeedsChange: placeSeeds,

    toolCommandPreviewSegments: previewSegments,
    toolCommandHighlightSegments: preview.highlights,
    toolReplacedLineIds: proposal.replacedLineIds,
    toolCommandPreviewPoints: preview.points,
    toolPreviewColor: preview.color,

    onEraseBox: (points) => {
      void runCommand('LineSegmentDelete', { line_ids: [], points: [...points] });
    },
    onEraseLine: (id) => {
      void runCommand('LineSegmentDelete', { line_ids: [id] });
    },
    onEraseCircle: (id) => {
      void runCommand('LineSegmentDelete', { circle_ids: [id] });
    },
  };

  return {
    canvas,
    window: {
      pendingPointCount: seeds.length,
      unavailable: preview.unavailable,
      toolNotice: preview.notice,
      onApply: activeCommand && cpCommandRequiresContextApply(activeCommand) ? apply : undefined,
      onClearInput: operationId === 'VoronoiCreate' && seeds.length > 0 ? clear : undefined,
    },
    proposal,
  };
}
