/**
 * The canvas with the pattern of the editor it is in, and the layers over it that
 * any screen with these tools has. What only one screen lays over the pattern it
 * mounts itself, after this.
 */
import { useCallback, useMemo } from 'react';
import { ContextMenu } from '../../components/ui/ContextMenu';
import { useCpEditor } from '../../cp-editor/CpEditorContext';
import { vertexPointsFromTransport } from '../../engine/oristudioCpGeometry';
import {
  CP_PAPER_RECT,
  cpModelToSvg,
  cpSvgToModel,
  DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  DEFAULT_ORISTUDIO_CP_LINE_STYLE,
  getCpVertexPoints,
  ORIEDITA_PAPER_BOUNDS,
  visibleOrieditaGridMetadata,
} from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import { useSettingsStore } from '../../store/settingsStore';
import { useThemeStore } from '../../store/themeStore';
import { useCpDocumentCamera } from '../camera/useCpDocumentCamera';
import { CpMeasureLayer } from '../CpMeasureLayer';
import { CP_VIEWPORT_CANVAS_CLASS } from '../cpViewportCanvas';
import {
  CreasePatternWebglCanvas,
  type CreasePatternWebglCanvasProps,
} from '../CreasePatternWebglCanvas';
import {
  buildCpDiagnosticMarkers,
  buildCpDiagnosticWedges,
  resolveCpDiagnosticToneColors,
} from '../diagnostics/geometry';
import { visibleCpDiagnosticEntries } from '../diagnostics/visibleEntries';
import { CpFoldAngleLayer } from '../foldAngle/CpFoldAngleLayer';
import { readCssVarColor } from '../renderer/cssColor';
import { OVERLAY_DASH_PATTERN, type StrokeGeometry } from '../renderer/types';
import { CpToolOptionLayer } from '../toolOptions/CpToolOptionLayer';
import type { CpCanvasView } from './useCpCanvasView';
import type { CpEditingSession } from './useCpEditingSession';
import type { CpPatternContextMenu } from './useCpPatternContextMenu';

/**
 * What Edit's canvas draws and takes besides a pattern. Every field is required,
 * so that one left out is an error and not a layer that silently went missing.
 */
export type CpCanvasExtras = Readonly<
  Required<
    Pick<
      CreasePatternWebglCanvasProps,
      | 'cpDocumentHandle'
      | 'images'
      | 'regions'
      | 'overlayBoxes'
      | 'foldedOrbit'
      | 'foldedFigures'
      | 'staleFoldedFigureIds'
      | 'windowedFoldedFigureIds'
      | 'importedForms'
      | 'pinnedVertices'
      | 'facePick'
      | 'onTextCreate'
      | 'onTextCreateBox'
    >
  >
>;

/** The ones the canvas cannot do without, for a screen that has none. */
const NO_EXTRAS: Pick<CpCanvasExtras, 'foldedFigures' | 'importedForms' | 'pinnedVertices'> = {
  foldedFigures: [],
  importedForms: null,
  pinnedVertices: [],
};

export interface CpEditingSurfaceProps {
  session: CpEditingSession;
  view: CpCanvasView;
  menu: Pick<CpPatternContextMenu, 'controller' | 'onCanvasContextMenu'>;
  /** Null on a screen that edits a pattern and nothing else. */
  extras: CpCanvasExtras | null;
}

export function CpEditingSurface({ session, view, menu, extras }: CpEditingSurfaceProps) {
  const { input, measure } = session;
  const cpWheelGesture = useSettingsStore((state) => state.cpWheelGesture);
  const cpSnapRadius = useSettingsStore((state) => state.cpSnapRadius);
  const currentTheme = useThemeStore((state) => state.currentTheme);
  const pattern = useCpEditor((state) => state.document);
  const selection = useCpEditor((state) => state.selection);
  const viewOptions = useCpEditor((state) => state.viewOptions);
  const checkResult = useCpEditor((state) => state.checkResult);
  const loadId = useCpEditor((state) => state.loadId);
  const editableCp = pattern?.document ?? null;

  // The document's view: what to open at, and where a moved camera is recorded.
  const documentCamera = useCpDocumentCamera(editableCp?.metadata);
  const circleRadiusToSvg = useCallback(
    (radius: number) =>
      Math.max(
        1,
        (radius / Math.max(ORIEDITA_PAPER_BOUNDS.spanX, ORIEDITA_PAPER_BOUNDS.spanY)) *
          Math.min(CP_PAPER_RECT.width, CP_PAPER_RECT.height)
      ),
    []
  );
  const visibleGrid = useMemo(
    () =>
      editableCp && viewOptions.gridVisible
        ? visibleOrieditaGridMetadata(editableCp.crease_pattern.grid)
        : null,
    [editableCp, viewOptions.gridVisible]
  );
  // Vertex dots: dedup crease-segment endpoints — the top main-thread cost after an
  // edit on dense patterns. Dedup straight from the transport's typed arrays
  // (parity-proven identical to getCpVertexPoints); the structured fallback only runs
  // for a state that carries no geometry.
  const geometry = pattern?.geometry ?? null;
  const vertexPoints = useMemo(
    () => (geometry ? vertexPointsFromTransport(geometry) : getCpVertexPoints(editableCp)),
    [editableCp, geometry]
  );

  const camvIssuesVisible = viewOptions.camvIssuesVisible !== false;
  const lastCommandResult = pattern?.lastCommandResult ?? null;
  // The same rules the foldability list takes: the markers below and the list
  // must not disagree about what is hidden.
  const cpCheckRules = useCpEditor((state) => state.suppressionRules);
  // What the canvas is showing — the same rule the store applies when it decides
  // whether a newly activated diagnostic is one the user can actually see.
  const latestDiagnosticEntries = useMemo(
    () =>
      visibleCpDiagnosticEntries(checkResult, lastCommandResult, camvIssuesVisible, cpCheckRules),
    [camvIssuesVisible, cpCheckRules, lastCommandResult, checkResult]
  );
  // WebGL diagnostic overlay geometry (vertex markers + BLB wedges). Rebuilt when
  // the entries or theme change; the tone colours read the current theme's CSS vars.
  const diagnosticGeometry = useMemo(() => {
    void currentTheme;
    const toneColors = resolveCpDiagnosticToneColors(document.documentElement);
    return {
      markers: buildCpDiagnosticMarkers(latestDiagnosticEntries, toneColors),
      wedges: buildCpDiagnosticWedges(latestDiagnosticEntries, toneColors),
    };
  }, [latestDiagnosticEntries, currentTheme]);
  // Oriedita operation-frame outline for the WebGL surface: a dashed accent-coloured
  // closed loop (SVG `.cp-operation-frame`), or null when no frame is active.
  const operationFrameStrokes = useMemo<StrokeGeometry | null>(() => {
    void currentTheme;
    const frame = editableCp?.operation_frame;
    if (!frame?.active) return null;
    const color = readCssVarColor(document.documentElement, '--accent-primary', [0.4, 0.6, 1, 1]);
    const p = frame.points;
    const edges: [Point, Point][] = [
      [p[0], p[1]],
      [p[1], p[2]],
      [p[2], p[3]],
      [p[3], p[0]],
    ];
    const count = edges.length;
    const a = new Float32Array(count * 2);
    const b = new Float32Array(count * 2);
    const colors = new Float32Array(count * 4);
    const widthMul = new Float32Array(count).fill(1);
    edges.forEach(([start, end], i) => {
      a[i * 2] = start.x;
      a[i * 2 + 1] = start.y;
      b[i * 2] = end.x;
      b[i * 2 + 1] = end.y;
      colors.set(color, i * 4);
    });
    return { a, b, color: colors, widthMul, count, dashPatterns: [OVERLAY_DASH_PATTERN] };
  }, [editableCp?.operation_frame, currentTheme]);

  if (!editableCp) return null;
  const textToolInHand = input.canvas.activeToolInputMode === 'text';

  return (
    <>
      <CreasePatternWebglCanvas
        className={CP_VIEWPORT_CANVAS_CLASS}
        {...(extras ?? NO_EXTRAS)}
        lineSegments={editableCp.crease_pattern.line_segments}
        geometry={geometry}
        framingKey={`${loadId}:${extras?.cpDocumentHandle ?? 'none'}`}
        // Not an affine made from the document: a file's saved Oriedita camera is
        // a view, and baking it in here gave the canvas two disagreeing user
        // spaces. See the note on `cpModelToSvg`.
        modelToSvg={cpModelToSvg}
        svgToModel={cpSvgToModel}
        selectedLineIds={selection.lines}
        selectedPointIds={selection.points}
        selectedCircleIds={selection.circles}
        {...input.canvas}
        snapRadius={cpSnapRadius}
        onTextCreate={textToolInHand ? extras?.onTextCreate : undefined}
        onTextCreateBox={textToolInHand ? extras?.onTextCreateBox : undefined}
        diagnosticMarkers={diagnosticGeometry.markers}
        diagnosticWedges={diagnosticGeometry.wedges}
        operationFrame={operationFrameStrokes}
        wheelGesture={cpWheelGesture}
        {...view.canvas}
        {...documentCamera}
        onRequestContextMenu={menu.onCanvasContextMenu}
        // Crease lines always use Oriedita's default M/V/flat/border coloring.
        mode="mvf"
        lineStyle={viewOptions.lineStyle ?? DEFAULT_ORISTUDIO_CP_LINE_STYLE}
        foldAngleDisplay={viewOptions.foldAngleDisplay ?? DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY}
        lineWidth={viewOptions.lineWidth ?? 1}
        points={editableCp.crease_pattern.points}
        vertices={vertexPoints}
        pointSize={viewOptions.pointSize ?? 1}
        circles={editableCp.crease_pattern.circles}
        circleRadiusToSvg={circleRadiusToSvg}
        grid={visibleGrid}
        gridVisible={viewOptions.gridVisible}
      />
      <ContextMenu
        open={menu.controller.open}
        x={menu.controller.x}
        y={menu.controller.y}
        items={menu.controller.items}
        onOpenChange={menu.controller.onOpenChange}
        onCloseAutoFocus={menu.controller.onCloseAutoFocus}
      />
      {view.settled && measure.layer && <CpMeasureLayer {...measure.layer} />}
      {view.settled && (
        <CpFoldAngleLayer
          lineSegments={editableCp.crease_pattern.line_segments}
          toolCandidates={input.canvas.toolCommandPreviewSegments}
          toolReplacedLineIds={input.canvas.toolReplacedLineIds}
        />
      )}
      {/* Subscribes to the camera itself and renders nothing without
        an option, so it needs no gate of its own. */}
      <CpToolOptionLayer option={input.proposal.option} />
    </>
  );
}
