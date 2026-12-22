import type { MenuActionId } from '../commands/menuActions';
import type {
  OristudioCpCommandPayload,
  OristudioCpDocumentState,
} from '../engine/oristudioCpTypes';
import type { CpSelectionTransform } from '../lib/creasePatternClipboard';
import type { OristudioCpSelection } from '../lib/creasePatternViewport';
import type { Point } from '../lib/geometry';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';

/** A part of a screen that a menu command opens: the picker of a reference image, or the crease angle's popover. */
export type CpScreenSurface = 'insert-image' | 'crease-angle';

export function selectedCpDeletePoints(
  selection: OristudioCpSelection,
  documentState: OristudioCpDocumentState | null
): Point[] {
  if (!documentState) return [];

  const points: Point[] = [];
  for (const id of selection.points) {
    const point = documentState.document.crease_pattern.points[id - 1];
    if (point) points.push(point);
  }

  const seen = new Set<string>();
  return points.filter((point) => {
    const key = `${point.x}:${point.y}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const CP_OPERATION_ACTIONS: Partial<Record<MenuActionId, OristudioCpOperationId>> = {
  'cp.checkCamv': 'CheckCamv',
  'cp.check1': 'Check1',
  'cp.check2': 'Check2',
  'cp.check3': 'Check3',
  'cp.check4': 'Check4',
  'cp.fix1': 'Fix1',
  'cp.fix2': 'Fix2',
  'cp.deleteExtraVertices': 'DeleteExtraVertices',
  'cp.deleteExtraVerticesIgnoreColor': 'DeleteExtraVerticesIgnoreColor',
};

/**
 * A selected-lines entry is either a bare operation or one with extra payload.
 * Widened for the two unassign variants, which are one kernel operation
 * distinguished by a flag rather than two operations — no second descriptor, so
 * PORTING.md's origin rules need nothing.
 */
type CpSelectedLineAction =
  | OristudioCpOperationId
  | { operation: OristudioCpOperationId; payload: OristudioCpCommandPayload };

export const CP_SELECTED_LINE_ACTIONS: Partial<Record<MenuActionId, CpSelectedLineAction>> = {
  'cp.changeCreaseType': 'ChangeCreaseType',
  'cp.advanceCreaseType': 'CreaseAdvanceType',
  'cp.makeMountain': 'CreaseMakeMountain',
  'cp.makeValley': 'CreaseMakeValley',
  'cp.makeEdge': 'CreaseMakeEdge',
  'cp.makeAuxiliary': 'CreaseMakeAux',
  // Keeping the direction is the default and the common intent; forgetting it
  // as well is the explicit ask, so it is the one that names itself.
  'cp.makeUnassigned': {
    operation: 'CreaseMakeUnassigned',
    payload: { forget_direction: true },
  },
  'cp.makeUnassignedKeepDirection': 'CreaseMakeUnassigned',
  'cp.toggleMountainValley': 'CreaseToggleMv',
};

export const CP_CONTEXT_ACTIONS: Partial<Record<MenuActionId, OristudioCpOperationId>> = {
  'cp.replaceLineType': 'ReplaceLineTypeSelect',
  'cp.deleteLineType': 'DeleteLineTypeSelect',
  'cp.fixInaccurate': 'FixInaccurate',
  'cp.changeCircleColor': 'CircleChangeColor',
  // Insert > Text arms the text tool; the next canvas click places the box.
  // No new plumbing, because placing text was always a tool — the menu entry
  // just gives it a name outside the rail.
  'insert.text': 'Text',
};

/**
 * Menu entries the mounted crease-pattern panel has to handle itself, because
 * they are panel-owned UI rather than kernel operations. See
 * `OristudioCpSurfaceRequest`.
 */
export const CP_SURFACE_ACTIONS: Partial<Record<MenuActionId, CpScreenSurface>> = {
  'insert.image': 'insert-image',
  'cp.setActiveCreaseAngle': 'crease-angle',
};

export const CP_SELECTION_TRANSFORM_ACTIONS: Partial<Record<MenuActionId, CpSelectionTransform>> = {
  'cp.transformFlipHorizontal': { kind: 'flip-horizontal' },
  'cp.transformFlipVertical': { kind: 'flip-vertical' },
  'cp.transformRotateLeft': { kind: 'rotate', angleDegrees: 90 },
  'cp.transformRotateRight': { kind: 'rotate', angleDegrees: -90 },
};
