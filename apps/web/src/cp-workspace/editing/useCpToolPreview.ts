/**
 * What a tool shows before it is committed: the kernel's candidates for the
 * points placed so far, the creases they touch, and why there are none.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import type { OristudioCpLineSegment } from '../../engine/oristudioCpTypes';
import {
  DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  ORIEDITA_PAPER_BOUNDS,
} from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import {
  cpCommandCommitsWebSide,
  cpCommandUsesActiveCreaseAngle,
  cpCommandUsesActiveLineColor,
} from '../../lib/oristudioCpCommands';
import { resolveCpLineColor } from '../adapters/cpLineColor';
import { creaseAnglePreviewMagnitude } from '../foldAngle/activeCreaseAngle';
import {
  FOLD_ANGLE_ANCHOR_FALLBACK,
  FOLD_ANGLE_ANCHOR_VAR,
  foldAngleInk,
} from '../foldAngle/foldAngleRamp';
import { isCpMeasurementOperation } from '../measure';
import { readCssVarColor } from '../renderer/cssColor';
import type { ActiveToolInput } from '../tools/activeToolInput';
import { cpCircleRingSegments, cpCreasesUnderPreviewEndpoints } from '../tools/previewGeometry';
import type { creaseTransformTool } from '../tools/predicates';
import { resolveCpToolLineColor } from '../tools/squareTool';
import { toolPreviewSegments } from '../tools/toolPreviewSegments';
import { forcedAssignmentNotice } from '../tools/toolUnavailable';
import type { ToolPreviewSegment } from '../tools/types';
import type { CpMeasureSession } from './useCpMeasureSession';
import type { CpToolLifecycle } from './useCpToolLifecycle';
import type { FoldAngleProposal } from './useFoldAngleProposal';

/** How the canvas takes the tool's input, which decides whose preview is drawn. */
export interface CpToolPreviewInput {
  readonly mode: ActiveToolInput['mode'];
  readonly transform: ReturnType<typeof creaseTransformTool>;
}

export function useCpToolPreview(
  tool: CpToolLifecycle,
  measure: CpMeasureSession,
  { propagation, vertexSolve }: FoldAngleProposal,
  { mode: webglActiveToolMode, transform: webglActiveToolTransform }: CpToolPreviewInput
) {
  const { t } = useTranslation();
  const open = useCpEditor((state) => state.document);
  const oristudioCpSelection = useCpEditor((state) => state.selection);
  const oristudioCpViewport = useCpEditor((state) => state.viewOptions);
  const { previewCommand: previewOristudioCpCommand } = useCpEditorController();
  const {
    activeCommand: activeCpCommand,
    options: cpToolOptions,
    lineColor: effectiveCpLineColor,
    creaseAngle: activeCpCreaseAngle,
    buildPayload: buildCpCommandPayload,
  } = tool;
  const { showPoints: showMeasurePoints, showValue: showMeasureValue } = measure;
  const editableCp = open?.document ?? null;
  const editableCpHandle = open?.handle ?? null;
  const editableCpBounds = ORIEDITA_PAPER_BOUNDS;
  const mode = 'mvf' as const;

  const [cpToolUnavailable, setCpToolUnavailable] = useState<string | null>(null);

  // Only crease-drawing tools preview in the active line colour; select / toggle /
  // transform box + lasso tools preview in the neutral selection accent so a
  // "select crease" box doesn't look like a red crease.
  //
  // Keyed on the same predicate that decides the command's `line_color` payload,
  // so what you see while dragging is what gets committed. Keying on
  // `command.group === 'draw'` instead looked equivalent but is a UI taxonomy:
  // only 4 of the 34 crease-drawing operations carry that group, so the other 30
  // (Angle Restricted Line among them) previewed accent-blue and then committed
  // in the crease colour.
  // A crease is a colour *and* a fold angle, so the preview ink has to resolve
  // both. It used to resolve only the colour, which was complete while every
  // crease was a full fold and stopped being so when the active crease angle
  // arrived: dragging with the pen at 90 showed a flat 180 stroke and then
  // committed a 90 crease, which is precisely the mismatch this memo exists to
  // prevent.
  //
  // Through `foldAngleInk`, the same entry point the document's stroke builder
  // uses, so a candidate follows the View panel's fold-angle display mode rather
  // than inventing a second appearance for the same fact. And gated on
  // `cpCommandUsesActiveCreaseAngle` — the predicate that decides the *payload* —
  // so a tool whose creases are 180 by construction (the classical bases, the
  // vertex-completion tools) previews flat because it commits flat.
  const toolPreviewColor = useMemo(() => {
    const operationId = activeCpCommand?.operationId;
    if (!cpCommandUsesActiveLineColor(operationId)) {
      return readCssVarColor(document.documentElement, '--accent-primary', [
        0.4, 0.6, 1, 1,
      ] as const);
    }
    // `resolveCpToolLineColor`, not the active colour directly: Square can
    // override it, and the payload resolves through the same function.
    const ink = resolveCpLineColor(
      resolveCpToolLineColor(operationId, cpToolOptions, effectiveCpLineColor),
      mode,
      document.documentElement
    );
    if (!cpCommandUsesActiveCreaseAngle(operationId)) return ink;
    return foldAngleInk(ink, creaseAnglePreviewMagnitude(activeCpCreaseAngle), {
      display: oristudioCpViewport.foldAngleDisplay ?? DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
      anchor: readCssVarColor(
        document.documentElement,
        FOLD_ANGLE_ANCHOR_VAR,
        FOLD_ANGLE_ANCHOR_FALLBACK
      ),
    });
  }, [
    activeCpCommand?.operationId,
    cpToolOptions,
    effectiveCpLineColor,
    mode,
    activeCpCreaseAngle,
    oristudioCpViewport.foldAngleDisplay,
  ]);

  // Sequence-tool live preview for the WebGL surface: kernel-computed candidate
  // segments from the live points + picked/hovered creases, plus a highlight of
  // those creases. Picked creases show immediately; the kernel result merges in.
  const [webglToolPreviewSegments, setWebglToolPreviewSegments] = useState<
    readonly ToolPreviewSegment[]
  >([]);
  // Existing creases the tool is snapping to or has picked, kept apart from the
  // candidate segments above because they are stroked in the selection accent
  // rather than the crease colour. They shared one array until the preview colour
  // started tracking the crease colour, at which point a hovered crease read as
  // though the tool had recoloured it.
  const [webglToolHighlightSegments, setWebglToolHighlightSegments] = useState<
    readonly { a: Point; b: Point }[]
  >([]);
  // Kernel-computed candidate *points* (e.g. Converging Lines ray intersections)
  // rendered as pickable dots on the canvas, separate from candidate segments.
  const [webglToolPreviewPoints, setWebglToolPreviewPoints] = useState<readonly Point[]>([]);
  // Why the tool has nothing to offer for the points placed so far — the
  // vertex-completion solve's "no single crease closes this vertex", which is a
  // real answer and would otherwise show as an empty canvas.
  // The completion tool determines mountain/valley itself, so the crease can come
  // out the opposite colour to the one selected in the rail. Correct, and worth a
  // word: nothing else in the editor overrides the active line type.
  // While the solve is in review the three creases-as-they-would-be are the
  // preview. They ride the same channel as every other tool candidate, so the
  // fold-angle ramp and the angle badges pick them up with nothing new added.
  // A union rather than a chain: the two tools are mutually exclusive by the
  // effect above, and a chain would silently hide one of them if that ever
  // stopped being true.
  const cpPreviewSegments = useMemo(
    () =>
      propagation.segments.length === 0 && vertexSolve.segments.length === 0
        ? webglToolPreviewSegments
        : [...webglToolPreviewSegments, ...propagation.segments, ...vertexSolve.segments],
    [propagation.segments, vertexSolve.segments, webglToolPreviewSegments]
  );

  // One prop, two tools, one id space: the creases either of them is standing in
  // for. The canvas skips drawing these, which is what makes a held proposal
  // read as a proposal instead of painting over the creases it would replace.
  const cpReplacedLineIds = useMemo(
    () => [...propagation.replacedLineIds, ...vertexSolve.replacedLineIds],
    [propagation.replacedLineIds, vertexSolve.replacedLineIds]
  );

  const cpToolForcedAssignment = useMemo(
    () => forcedAssignmentNotice(t, webglToolPreviewSegments, effectiveCpLineColor),
    [t, webglToolPreviewSegments, effectiveCpLineColor]
  );
  const webglPreviewRequestRef = useRef(0);
  const handleWebglToolPreviewInput = useCallback(
    (
      points: readonly Point[],
      highlightLineIds: readonly number[],
      pickedLineIds: readonly number[] = []
    ) => {
      const command = activeCpCommand;
      // `highlightLineIds` are the hovered crease(s) — highlight only. The kernel
      // resolves creases from the points, so its payload carries the selection.
      // `pickedLineIds` are the creases a tool has actually *taken*, which do go
      // to the kernel: a tool that picks creases rather than placing points has
      // no points to preview from, and would otherwise never get a preview at all.
      const highlight = highlightLineIds
        .map((id) => editableCp?.crease_pattern.line_segments[id - 1])
        .filter((s): s is OristudioCpLineSegment => Boolean(s))
        .map((s) => ({ a: s.a, b: s.b }));
      if (isCpMeasurementOperation(command?.operationId)) showMeasurePoints(points);
      if (!command || (points.length === 0 && pickedLineIds.length === 0)) {
        webglPreviewRequestRef.current += 1;
        setWebglToolPreviewSegments([]);
        setWebglToolHighlightSegments(highlight);
        setWebglToolPreviewPoints([]);
        setCpToolUnavailable(null);
        return;
      }
      // Propagation owns its own preview channel — the hook holds the draft and
      // the canvas draws it from there. Running the generic per-move preview as
      // well would paint the entire answer under the cursor before a seed had
      // been picked, and, the draft being confluent, the same answer wherever
      // the cursor went. Cancel then reads as a no-op, because what it discards
      // is one of two copies on screen. Cleared identity-preservingly so an
      // armed tool does not re-render this panel on every pointer move.
      if (
        command.operationId === 'PropagateFoldAngles' ||
        command.operationId === 'VertexAddCreaseAdjustFold'
      ) {
        webglPreviewRequestRef.current += 1;
        setWebglToolPreviewSegments((current) => (current.length === 0 ? current : []));
        setWebglToolHighlightSegments((current) =>
          current.length === 0 && highlight.length === 0 ? current : highlight
        );
        return;
      }
      // A web-side tool has nothing to ask the kernel for — the drag box is
      // already drawn by the tool engine's own preview. Asking anyway is worse
      // than useless: `previewOristudioCpCommand` catches the refusal into
      // `oristudioCpError` instead of throwing, so an unrecognised operation
      // raises an error banner on every pointer move of the drag while the tool
      // otherwise appears to work.
      if (cpCommandCommitsWebSide(command.operationId)) return;
      // Show a hovered-crease highlight immediately, but when there is none don't blank
      // the current kernel preview while the async recompute is in flight: that
      // clear-then-repopulate on every mouse move is what makes continuous guide lines
      // (e.g. Converging Lines' rays) flicker. Leaving the last preview in place until
      // the new one arrives keeps them steady; the async result replaces it below.
      if (highlight.length > 0) setWebglToolHighlightSegments(highlight);
      const requestId = ++webglPreviewRequestRef.current;
      void previewOristudioCpCommand(
        command.operationId,
        buildCpCommandPayload(command, {
          line_ids: pickedLineIds.length > 0 ? [...pickedLineIds] : oristudioCpSelection.lines,
          circle_ids: oristudioCpSelection.circles,
          points: [...points],
        })
      ).then((preview) => {
        if (webglPreviewRequestRef.current !== requestId) return;
        const kernel = toolPreviewSegments(preview?.segments, command.operationId);
        const rings = (preview?.circles ?? []).flatMap((c) => cpCircleRingSegments(c.x, c.y, c.r));
        // Also highlight any existing crease the previewed line actually lands on
        // (its kernel-computed endpoints), so an angle-constrained draw that snaps
        // to an intersection lights up that crease even though the cursor point is
        // off it. `highlight` already covers tools whose point snaps onto the line.
        const onCreaseEps = editableCpBounds.spanX * 1e-3;
        // Exclude the already-placed points (all but the live cursor) so only the
        // crease the *active* endpoint snaps to lights up — a crease under a fixed
        // anchor must not stay pinned.
        const anchors = points.slice(0, -1);
        const snapped = editableCp
          ? cpCreasesUnderPreviewEndpoints(
              kernel,
              anchors,
              editableCp.crease_pattern.line_segments,
              onCreaseEps
            )
          : [];
        // Candidate geometry and existing-crease highlights go to separate
        // channels: the first is stroked in the crease colour the tool would
        // commit, the second in the selection accent.
        setWebglToolPreviewSegments([...kernel, ...rings]);
        setWebglToolHighlightSegments([...highlight, ...snapped]);
        setWebglToolPreviewPoints(preview?.points ?? []);
        setCpToolUnavailable(preview?.unavailable ?? null);
        // Measure: surface the kernel-computed length/angle live as points are placed
        // (Oriedita-parity math, never recomputed in JS). Only once the kernel returns
        // a value — it needs the full point count for the kind.
        if (isCpMeasurementOperation(command.operationId)) {
          showMeasureValue(preview?.measurement ?? null);
        }
      });
    },
    [
      activeCpCommand,
      buildCpCommandPayload,
      editableCp,
      editableCpBounds,
      oristudioCpSelection.circles,
      oristudioCpSelection.lines,
      previewOristudioCpCommand,
      showMeasurePoints,
      showMeasureValue,
    ]
  );

  // Clear the WebGL point-sequence preview when that mode is no longer active, or
  // when a transform tool takes over the preview channel with its own ghost — the
  // transform tools are `sequence` tools too, so without the second condition a
  // previous tool's candidate segments would linger under the ghost.
  const clearToolPreview = useCallback(() => {
    webglPreviewRequestRef.current += 1;
    setWebglToolPreviewSegments([]);
    setWebglToolHighlightSegments([]);
    setWebglToolPreviewPoints([]);
    setCpToolUnavailable(null);
  }, []);
  useEffect(() => {
    if (webglActiveToolMode !== 'sequence' || webglActiveToolTransform) clearToolPreview();
  }, [webglActiveToolMode, webglActiveToolTransform, clearToolPreview]);
  // Nor does the preview of a point placed on one pattern belong on the next.
  useEffect(clearToolPreview, [editableCpHandle, clearToolPreview]);

  return {
    toolPreviewColor,
    cpPreviewSegments,
    cpReplacedLineIds,
    webglToolHighlightSegments,
    webglToolPreviewPoints,
    cpToolUnavailable,
    cpToolForcedAssignment,
    handleWebglToolPreviewInput,
  };
}
