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

export function useCpToolPreview(
  tool: CpToolLifecycle,
  measure: CpMeasureSession,
  /** How the canvas takes the tool's input. */
  mode: ActiveToolInput['mode'],
  /** Set for a tool whose preview the canvas draws itself, by moving what is selected. */
  transform: ReturnType<typeof creaseTransformTool>
) {
  const { t } = useTranslation();
  const open = useCpEditor((state) => state.document);
  const selection = useCpEditor((state) => state.selection);
  const foldAngleDisplay = useCpEditor((state) => state.viewOptions.foldAngleDisplay);
  const { previewCommand } = useCpEditorController();
  const { activeCommand, options, lineColor, creaseAngle, buildPayload } = tool;
  const { showPoints: showMeasurePoints, showValue: showMeasureValue } = measure;
  const pattern = open?.document ?? null;
  const loadSerial = open?.loadSerial ?? null;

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
  const color = useMemo(() => {
    const operationId = activeCommand?.operationId;
    if (!cpCommandUsesActiveLineColor(operationId)) {
      return readCssVarColor(document.documentElement, '--accent-primary', [
        0.4, 0.6, 1, 1,
      ] as const);
    }
    // `resolveCpToolLineColor`, not the active colour directly: Square can
    // override it, and the payload resolves through the same function.
    const ink = resolveCpLineColor(
      resolveCpToolLineColor(operationId, options, lineColor),
      'mvf',
      document.documentElement
    );
    if (!cpCommandUsesActiveCreaseAngle(operationId)) return ink;
    return foldAngleInk(ink, creaseAnglePreviewMagnitude(creaseAngle), {
      display: foldAngleDisplay ?? DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
      anchor: readCssVarColor(
        document.documentElement,
        FOLD_ANGLE_ANCHOR_VAR,
        FOLD_ANGLE_ANCHOR_FALLBACK
      ),
    });
  }, [activeCommand?.operationId, options, lineColor, creaseAngle, foldAngleDisplay]);

  // Sequence-tool live preview for the WebGL surface: kernel-computed candidate
  // segments from the live points + picked/hovered creases, plus a highlight of
  // those creases. Picked creases show immediately; the kernel result merges in.
  const [segments, setSegments] = useState<readonly ToolPreviewSegment[]>([]);
  // Existing creases the tool is snapping to or has picked, kept apart from the
  // candidate segments above because they are stroked in the selection accent
  // rather than the crease colour. They shared one array until the preview colour
  // started tracking the crease colour, at which point a hovered crease read as
  // though the tool had recoloured it.
  const [highlights, setHighlights] = useState<readonly { a: Point; b: Point }[]>([]);
  // Kernel-computed candidate *points* (e.g. Converging Lines ray intersections)
  // rendered as pickable dots on the canvas, separate from candidate segments.
  const [points, setPoints] = useState<readonly Point[]>([]);
  // Why the tool has nothing to offer for the points placed so far — the
  // vertex-completion solve's "no single crease closes this vertex", which is a
  // real answer and would otherwise show as an empty canvas.
  const [unavailable, setUnavailable] = useState<string | null>(null);
  // The completion tool determines mountain/valley itself, so the crease can come
  // out the opposite colour to the one selected in the rail. Correct, and worth a
  // word: nothing else in the editor overrides the active line type.
  const notice = useMemo(
    () => forcedAssignmentNotice(t, segments, lineColor),
    [t, segments, lineColor]
  );

  const requestRef = useRef(0);
  const follow = useCallback(
    (
      placed: readonly Point[],
      highlightLineIds: readonly number[],
      pickedLineIds: readonly number[] = []
    ) => {
      const command = activeCommand;
      // `highlightLineIds` are the hovered crease(s) — highlight only. The kernel
      // resolves creases from the points, so its payload carries the selection.
      // `pickedLineIds` are the creases a tool has actually *taken*, which do go
      // to the kernel: a tool that picks creases rather than placing points has
      // no points to preview from, and would otherwise never get a preview at all.
      const highlight = highlightLineIds
        .map((id) => pattern?.crease_pattern.line_segments[id - 1])
        .filter((s): s is OristudioCpLineSegment => Boolean(s))
        .map((s) => ({ a: s.a, b: s.b }));
      if (isCpMeasurementOperation(command?.operationId)) showMeasurePoints(placed);
      if (!command || (placed.length === 0 && pickedLineIds.length === 0)) {
        requestRef.current += 1;
        setSegments([]);
        setHighlights(highlight);
        setPoints([]);
        setUnavailable(null);
        return;
      }
      // Propagation owns its own preview channel — the hook holds the draft and
      // the canvas draws it from there. Running the generic per-move preview as
      // well would paint the entire answer under the cursor before a seed had
      // been picked, and, the draft being confluent, the same answer wherever
      // the cursor went. Cancel then reads as a no-op, because what it discards
      // is one of two copies on screen. Cleared identity-preservingly so an
      // armed tool does not re-render its panel on every pointer move.
      if (
        command.operationId === 'PropagateFoldAngles' ||
        command.operationId === 'VertexAddCreaseAdjustFold'
      ) {
        requestRef.current += 1;
        setSegments((current) => (current.length === 0 ? current : []));
        setHighlights((current) =>
          current.length === 0 && highlight.length === 0 ? current : highlight
        );
        return;
      }
      // A web-side tool has nothing to ask the kernel for — the drag box is
      // already drawn by the tool engine's own preview. Asking anyway is worse
      // than useless: `previewCommand` turns the refusal into the editor's
      // `error` instead of throwing, so an unrecognised operation raises an error
      // banner on every pointer move of the drag while the tool otherwise appears
      // to work.
      if (cpCommandCommitsWebSide(command.operationId)) return;
      // Show a hovered-crease highlight immediately, but when there is none don't blank
      // the current kernel preview while the async recompute is in flight: that
      // clear-then-repopulate on every mouse move is what makes continuous guide lines
      // (e.g. Converging Lines' rays) flicker. Leaving the last preview in place until
      // the new one arrives keeps them steady; the async result replaces it below.
      if (highlight.length > 0) setHighlights(highlight);
      const requestId = ++requestRef.current;
      void previewCommand(
        command.operationId,
        buildPayload(command, {
          line_ids: pickedLineIds.length > 0 ? [...pickedLineIds] : selection.lines,
          circle_ids: selection.circles,
          points: [...placed],
        })
      ).then((preview) => {
        if (requestRef.current !== requestId) return;
        const kernel = toolPreviewSegments(preview?.segments, command.operationId);
        const rings = (preview?.circles ?? []).flatMap((c) => cpCircleRingSegments(c.x, c.y, c.r));
        // Also highlight any existing crease the previewed line actually lands on
        // (its kernel-computed endpoints), so an angle-constrained draw that snaps
        // to an intersection lights up that crease even though the cursor point is
        // off it. `highlight` already covers tools whose point snaps onto the line.
        const onCreaseEps = ORIEDITA_PAPER_BOUNDS.spanX * 1e-3;
        // Exclude the already-placed points (all but the live cursor) so only the
        // crease the *active* endpoint snaps to lights up — a crease under a fixed
        // anchor must not stay pinned.
        const anchors = placed.slice(0, -1);
        const snapped = pattern
          ? cpCreasesUnderPreviewEndpoints(
              kernel,
              anchors,
              pattern.crease_pattern.line_segments,
              onCreaseEps
            )
          : [];
        // Candidate geometry and existing-crease highlights go to separate
        // channels: the first is stroked in the crease colour the tool would
        // commit, the second in the selection accent.
        setSegments([...kernel, ...rings]);
        setHighlights([...highlight, ...snapped]);
        setPoints(preview?.points ?? []);
        setUnavailable(preview?.unavailable ?? null);
        // Measure: surface the kernel-computed length/angle live as points are placed
        // (Oriedita-parity math, never recomputed in JS). Only once the kernel returns
        // a value — it needs the full point count for the kind.
        if (isCpMeasurementOperation(command.operationId)) {
          showMeasureValue(preview?.measurement ?? null);
        }
      });
    },
    [
      activeCommand,
      buildPayload,
      pattern,
      previewCommand,
      selection.circles,
      selection.lines,
      showMeasurePoints,
      showMeasureValue,
    ]
  );

  // Clear the point-sequence preview when that mode is no longer active, or when
  // a transform tool takes over the preview channel with its own ghost — the
  // transform tools are `sequence` tools too, so without the second condition a
  // previous tool's candidate segments would linger under the ghost.
  const clear = useCallback(() => {
    requestRef.current += 1;
    setSegments([]);
    setHighlights([]);
    setPoints([]);
    setUnavailable(null);
  }, []);
  useEffect(() => {
    if (mode !== 'sequence' || transform) clear();
  }, [mode, transform, clear]);
  // Nor does the preview of a point placed on one pattern belong on the next.
  useEffect(clear, [loadSerial, clear]);

  return {
    /** What the candidates are drawn in, unless they carry a crease of their own. */
    color,
    segments,
    highlights,
    points,
    unavailable,
    notice,
    /** The pointer moved: `placed` ends with where it is now. */
    follow,
  };
}
