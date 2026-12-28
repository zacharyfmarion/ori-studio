/**
 * What a crease-pattern command is sent besides what was picked on the canvas:
 * the line type, the crease angle, the grid width, the reach and the tool's options.
 */
import type {
  OristudioCpCommandPayload,
  OristudioCpLineColor,
  OristudioCpSnapCandidates,
} from '../../engine/oristudioCpTypes';
import {
  cpCommandSnapsKernelSide,
  cpCommandUsesActiveCreaseAngle,
  cpCommandUsesActiveLineColor,
  type OristudioCpCommandDefinition,
} from '../../lib/oristudioCpCommands';
import {
  cpToolSettingGroupsForCommand,
  evaluateOrieditaRatioExpression,
  type OristudioCpToolOptions,
} from '../../lib/oristudioCpToolSettings';
import { creaseAnglePayloadDegrees } from '../foldAngle/activeCreaseAngle';
import { resolveCpToolLineColor, squareCommandPayload } from './squareTool';

export function cpCommandPayloadDefaults(
  command: OristudioCpCommandDefinition,
  gridWidth: number | undefined,
  lineColor: OristudioCpLineColor,
  snapDistance: number,
  toolOptions: OristudioCpToolOptions,
  snapCandidates: OristudioCpSnapCandidates | undefined,
  creaseAngle: number
): OristudioCpCommandPayload {
  const payload: OristudioCpCommandPayload = {};
  const operationId = command.operationId;

  if ((command.toolSteps?.length ?? 0) > 0 || command.inputMode === 'drag-path') {
    payload.selection_distance = snapDistance;
  }

  // Only the tools that snap inside the kernel; everything else arrives with a
  // point the canvas already resolved.
  if (snapCandidates && cpCommandSnapsKernelSide(operationId)) {
    payload.snap_candidates = snapCandidates;
  }

  // Upstream closes this loop at the release point, against the pointer radius
  // (`MouseHandlerFlatFoldableCheck.java:68`). Our kernel instead re-derives
  // closure from the finished point list, so the radius has to be stated: its own
  // fallback is a 1e-6 geometry epsilon, seven orders tighter, which no hand-drawn
  // path would ever satisfy.
  if (operationId === 'FlatFoldableCheck') {
    payload.boundary_close_distance = snapDistance;
  }

  if (cpCommandUsesActiveLineColor(operationId)) {
    // Not `lineColor` directly: Square can override it with its own line-type
    // param. `toolPreviewColor` resolves through the same function, which is
    // what stops the preview and the commit disagreeing.
    payload.line_color = resolveCpToolLineColor(operationId, toolOptions, lineColor);
  }

  // A separate predicate, not the branch above: a tool can draw in the colour
  // the user picked and still owe its creases a full fold — the classical bases
  // and the vertex-completion tools are flat-foldable by construction. The
  // field is omitted entirely at 180, so an ordinary classic draw sends exactly
  // what it sent before the pen existed.
  if (cpCommandUsesActiveCreaseAngle(operationId)) {
    const pen = creaseAnglePayloadDegrees(creaseAngle);
    if (pen !== undefined) payload.active_fold_magnitude_degrees = pen;
  }

  if (
    operationId === 'FishBoneDraw' ||
    operationId === 'VertexMakeAngularlyFlatFoldable' ||
    operationId === 'FoldableLineInput' ||
    operationId === 'FoldableLineDraw'
  ) {
    payload.grid_width = gridWidth;
  }

  // Where a completion candidate may stop. The ray extension happens in the
  // kernel, so the setting has to travel with the command.
  if (
    operationId === 'VertexMakeAngularlyFlatFoldable' ||
    operationId === 'VertexAddCreaseAdjustFold' ||
    operationId === 'FoldableLineDraw'
  ) {
    payload.stop_on_auxiliary = toolOptions.foldableLineStopsOnAux;
  }

  if (
    operationId === 'AngleSystem' ||
    operationId === 'DrawCreaseAngleRestricted' ||
    operationId === 'DrawCreaseAngleRestricted3' ||
    operationId === 'DrawCreaseAngleRestricted5'
  ) {
    payload.angle_system_divider = toolOptions.angleSystemDivider;
    payload.angles = toolOptions.angleSystemAngles;
  }

  if (operationId === 'LineSegmentDivision') {
    payload.division_count = toolOptions.divisionCount;
  }

  if (operationId === 'LineSegmentRatioSet') {
    const ratio = evaluateOrieditaRatioExpression(toolOptions.divisionRatio);
    payload.ratio_s = ratio.ratioS;
    payload.ratio_t = ratio.ratioT;
  }

  if (operationId === 'PolygonSetNoCorners') {
    payload.polygon_corners = toolOptions.polygonCorners;
  }

  if (operationId === 'SquareGenerate') {
    // Units and enum spelling are `squareTool`'s job; the kernel takes model
    // units and knows nothing about cells or paper edges.
    Object.assign(payload, squareCommandPayload(toolOptions, gridWidth));
  }

  if (operationId === 'CircleChangeColor') {
    payload.custom_circle_color = toolOptions.customCircleColor;
  }

  if (operationId === 'ParallelDrawWidth') {
    payload.width = toolOptions.parallelWidth;
  }

  if (
    toolOptions.candidateIndex !== null &&
    cpToolSettingGroupsForCommand(command).includes('candidate-choice')
  ) {
    payload.candidate_index = toolOptions.candidateIndex;
  }

  if (operationId === 'ReplaceLineTypeSelect') {
    payload.custom_from_line_type = toolOptions.customFromLineType;
    payload.custom_to_line_type = toolOptions.customToLineType;
  }

  if (operationId === 'DeleteLineTypeSelect') {
    payload.custom_line_type = toolOptions.customLineType;
  }

  if (operationId === 'LineSegmentDelete') {
    payload.custom_line_type = toolOptions.customLineType;
  }

  if (operationId === 'FixInaccurate') {
    payload.fix_precision = toolOptions.fixPrecision;
    payload.fix_precision_use_bp = toolOptions.fixPrecisionUseBp;
    payload.fix_precision_use_22_5 = toolOptions.fixPrecisionUse22_5;
  }

  return payload;
}
