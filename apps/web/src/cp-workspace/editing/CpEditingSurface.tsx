/**
 * The canvas, and the layers over it that any screen with these tools has. What
 * only one screen lays over the pattern it mounts itself, after this.
 */
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
} from '../../engine/oristudioCpTypes';
import {
  DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  DEFAULT_ORISTUDIO_CP_LINE_STYLE,
  type OristudioCpSelection,
  type OristudioCpViewportOptions,
} from '../../lib/creasePatternViewport';
import { ContextMenu } from '../../components/ui/ContextMenu';
import type { CpDocumentCamera } from '../camera/useCpDocumentCamera';
import { CpMeasureLayer } from '../CpMeasureLayer';
import { CP_VIEWPORT_CANVAS_CLASS } from '../cpViewportCanvas';
import {
  CreasePatternWebglCanvas,
  type CreasePatternWebglCanvasProps,
} from '../CreasePatternWebglCanvas';
import { CpFoldAngleLayer } from '../foldAngle/CpFoldAngleLayer';
import { heldFacePick } from '../held/heldFacePick';
import { CpToolOptionLayer } from '../toolOptions/CpToolOptionLayer';
import type { CpCanvasView } from './useCpCanvasView';
import type { CpEditingSession } from './useCpEditingSession';
import type { CpPatternContextMenu } from './useCpPatternContextMenu';

type Canvas = CreasePatternWebglCanvasProps;

export function CpEditingSurface({
  editableCp,
  oristudioCpDocument,
  editableCpHandle,
  imageAnnotations,
  regionAnnotations,
  bindings,
  projectLoadId,
  editableModelToSvg,
  editableSvgToModel,
  folded,
  oristudioCpSelection,
  input,
  measure,
  cpSnapRadius,
  textToolInHand,
  annotations,
  cpDiagnosticGeometry,
  cpOperationFrameStrokes,
  cpWheelGesture,
  view,
  documentCamera,
  cpContextMenu,
  mode,
  oristudioCpViewport,
  editableCpVertexPoints,
  pinnedVertices,
  editableCircleRadiusToSvg,
  generatedFoldedFigures,
  staleFoldedFigureIds,
  cpImportedFoldedFormsGeometry,
  editableCpVisibleGrid,
  webglOverlayView,
}: {
  editableCp: OristudioCpDocumentSnapshot;
  oristudioCpDocument: OristudioCpDocumentState | null;
  editableCpHandle: number | null;
  imageAnnotations: Canvas['images'];
  regionAnnotations: Canvas['regions'];
  bindings: Pick<Canvas, 'overlayBoxes'>;
  projectLoadId: number;
  editableModelToSvg: Canvas['modelToSvg'];
  editableSvgToModel: Canvas['svgToModel'];
  folded: { orbit: Canvas['foldedOrbit']; windowIds: Canvas['windowedFoldedFigureIds'] };
  oristudioCpSelection: OristudioCpSelection;
  input: CpEditingSession['input'];
  measure: CpEditingSession['measure'];
  cpSnapRadius: number;
  textToolInHand: boolean;
  annotations: {
    createTextAt: Canvas['onTextCreate'];
    createTextBoxFromDrag: Canvas['onTextCreateBox'];
  };
  cpDiagnosticGeometry: {
    markers: Canvas['diagnosticMarkers'];
    wedges: Canvas['diagnosticWedges'];
  };
  cpOperationFrameStrokes: Canvas['operationFrame'];
  cpWheelGesture: Canvas['wheelGesture'];
  view: CpCanvasView;
  documentCamera: CpDocumentCamera;
  cpContextMenu: Pick<CpPatternContextMenu, 'controller' | 'onCanvasContextMenu'>;
  mode: Canvas['mode'];
  oristudioCpViewport: OristudioCpViewportOptions;
  editableCpVertexPoints: Canvas['vertices'];
  pinnedVertices: Canvas['pinnedVertices'];
  editableCircleRadiusToSvg: Canvas['circleRadiusToSvg'];
  generatedFoldedFigures: Canvas['foldedFigures'];
  staleFoldedFigureIds: Canvas['staleFoldedFigureIds'];
  cpImportedFoldedFormsGeometry: Canvas['importedForms'];
  editableCpVisibleGrid: Canvas['grid'];
  webglOverlayView: CpCanvasView['settled'];
}) {
  return (
    <>
      <CreasePatternWebglCanvas
        className={CP_VIEWPORT_CANVAS_CLASS}
        lineSegments={editableCp.crease_pattern.line_segments}
        geometry={oristudioCpDocument?.geometry ?? null}
        cpDocumentHandle={editableCpHandle}
        images={imageAnnotations}
        regions={regionAnnotations}
        overlayBoxes={bindings.overlayBoxes}
        framingKey={`${projectLoadId}:${editableCpHandle ?? 'none'}`}
        modelToSvg={editableModelToSvg}
        svgToModel={editableSvgToModel}
        foldedOrbit={folded.orbit}
        facePick={heldFacePick}
        selectedLineIds={oristudioCpSelection.lines}
        selectedPointIds={oristudioCpSelection.points}
        selectedCircleIds={oristudioCpSelection.circles}
        {...input.canvas}
        snapRadius={cpSnapRadius}
        onTextCreate={textToolInHand ? annotations.createTextAt : undefined}
        onTextCreateBox={textToolInHand ? annotations.createTextBoxFromDrag : undefined}
        diagnosticMarkers={cpDiagnosticGeometry.markers}
        diagnosticWedges={cpDiagnosticGeometry.wedges}
        operationFrame={cpOperationFrameStrokes}
        wheelGesture={cpWheelGesture}
        {...view.canvas}
        {...documentCamera}
        onRequestContextMenu={cpContextMenu.onCanvasContextMenu}
        mode={mode}
        lineStyle={oristudioCpViewport.lineStyle ?? DEFAULT_ORISTUDIO_CP_LINE_STYLE}
        foldAngleDisplay={
          oristudioCpViewport.foldAngleDisplay ?? DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY
        }
        lineWidth={oristudioCpViewport.lineWidth ?? 1}
        points={editableCp.crease_pattern.points}
        vertices={editableCpVertexPoints}
        pinnedVertices={pinnedVertices}
        pointSize={oristudioCpViewport.pointSize ?? 1}
        circles={editableCp.crease_pattern.circles}
        circleRadiusToSvg={editableCircleRadiusToSvg}
        foldedFigures={generatedFoldedFigures}
        staleFoldedFigureIds={staleFoldedFigureIds}
        windowedFoldedFigureIds={folded.windowIds}
        importedForms={cpImportedFoldedFormsGeometry}
        grid={editableCpVisibleGrid}
        gridVisible={oristudioCpViewport.gridVisible}
      />
      <ContextMenu
        open={cpContextMenu.controller.open}
        x={cpContextMenu.controller.x}
        y={cpContextMenu.controller.y}
        items={cpContextMenu.controller.items}
        onOpenChange={cpContextMenu.controller.onOpenChange}
        onCloseAutoFocus={cpContextMenu.controller.onCloseAutoFocus}
      />
      {webglOverlayView && measure.layer && <CpMeasureLayer {...measure.layer} />}
      {webglOverlayView && (
        <CpFoldAngleLayer
          lineSegments={editableCp?.crease_pattern.line_segments}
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
