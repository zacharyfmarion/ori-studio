/**
 * What the menu bar's crease-pattern commands do, over any editor and on any
 * screen. Whether a command is offered at all is `getWorkspaceCapabilities`'s
 * answer, which the caller asks first.
 */
import type { MenuActionId } from '../commands/menuActions';
import type {
  OristudioCpCommandPayload,
  OristudioCpDocumentState,
} from '../engine/oristudioCpTypes';
import type { CpSelectionTransform } from '../lib/creasePatternClipboard';
import type { OristudioCpSelection } from '../lib/creasePatternViewport';
import type { Point } from '../lib/geometry';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';
import type { CpEditorState, CpEditorVerbs } from './cpEditorController';

/** A part of a screen that a menu command opens: the picker of a reference image, or the crease angle's popover. */
export type CpScreenSurface = 'insert-image' | 'crease-angle';

/** As much of an editor as the commands use. A `CpEditorController` is one. */
export interface CpCommandEditor extends Pick<
  CpEditorVerbs,
  'runCommand' | 'setSelection' | 'clearSelection' | 'transformSelection'
> {
  readonly getState: () => Pick<CpEditorState, 'document' | 'selection'>;
}

/** What only the screen around the pattern can do. Each says whether it did it. */
export interface CpCommandScreen {
  /** Take the tool that runs `operationId` in hand. False on a screen that does not offer it. */
  readonly pickTool: (operationId: OristudioCpOperationId) => boolean;
  /** False on a screen that has no such surface. */
  readonly openSurface: (surface: CpScreenSurface) => boolean;
  readonly copy: () => boolean;
  readonly paste: () => Promise<boolean>;
}

function selectedCpDeletePoints(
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

const CP_OPERATION_ACTIONS: Partial<Record<MenuActionId, OristudioCpOperationId>> = {
  'cp.checkCamv': 'CheckCamv',
  'cp.check1': 'Check1',
  'cp.check2': 'Check2',
  'cp.check3': 'Check3',
  'cp.check4': 'Check4',
  'cp.fix1': 'Fix1',
  'cp.fix2': 'Fix2',
  'cp.deleteExtraVertices': 'DeleteExtraVertices',
  'cp.deleteExtraVerticesIgnoreColor': 'DeleteExtraVerticesIgnoreColor',
  'cp.organizeCircles': 'OrganizeCircles',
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

const CP_SELECTED_LINE_ACTIONS: Partial<Record<MenuActionId, CpSelectedLineAction>> = {
  'cp.deleteSelectedLines': 'LineSegmentDelete',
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

const CP_CONTEXT_ACTIONS: Partial<Record<MenuActionId, OristudioCpOperationId>> = {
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
 * Menu entries the screen has to handle itself, because they open its own UI
 * rather than run a kernel operation. Edit's panel is asked through the store
 * (`OristudioCpSurfaceRequest`).
 */
const CP_SURFACE_ACTIONS: Partial<Record<MenuActionId, CpScreenSurface>> = {
  'insert.image': 'insert-image',
  'cp.setActiveCreaseAngle': 'crease-angle',
};

const CP_SELECTION_TRANSFORM_ACTIONS: Partial<Record<MenuActionId, CpSelectionTransform>> = {
  'cp.transformFlipHorizontal': { kind: 'flip-horizontal' },
  'cp.transformFlipVertical': { kind: 'flip-vertical' },
  'cp.transformRotateLeft': { kind: 'rotate', angleDegrees: 90 },
  'cp.transformRotateRight': { kind: 'rotate', angleDegrees: -90 },
};

async function runOnSelectedLines(
  action: CpSelectedLineAction,
  { getState, runCommand }: CpCommandEditor
): Promise<boolean> {
  const lineIds = getState().selection.lines;
  if (lineIds.length === 0) return false;
  const operation = typeof action === 'string' ? action : action.operation;
  const extra = typeof action === 'string' ? {} : action.payload;
  return runCommand(operation, { line_ids: lineIds, ...extra });
}

/** Take a tool in hand that acts on what is selected, unless nothing it could act on is. */
function pickContextTool(
  operation: OristudioCpOperationId,
  selection: OristudioCpSelection,
  screen: CpCommandScreen
): boolean {
  if (
    (operation === 'ReplaceLineTypeSelect' ||
      operation === 'DeleteLineTypeSelect' ||
      operation === 'FixInaccurate') &&
    selection.lines.length === 0
  ) {
    return false;
  }
  if (
    operation === 'CircleChangeColor' &&
    selection.lines.length === 0 &&
    selection.circles.length === 0
  ) {
    return false;
  }
  return screen.pickTool(operation);
}

/** Delete the selected creases, circles and points. */
async function deleteSelected({ getState, runCommand }: CpCommandEditor): Promise<boolean> {
  const { document, selection } = getState();
  const { lines: lineIds, circles: circleIds } = selection;
  const points = selectedCpDeletePoints(selection, document);
  let succeeded = false;
  // Lines and circles go in one command so a mixed selection produces a
  // single history entry. Oriedita has no circle selection at all, so this
  // is an Ori Studio addition rather than ported behavior.
  if (lineIds.length > 0 || circleIds.length > 0) {
    succeeded = await runCommand('LineSegmentDelete', {
      line_ids: lineIds,
      circle_ids: circleIds,
    });
  }
  for (const point of points) {
    succeeded =
      (await runCommand('DeletePoint', {
        points: [point],
        // Not the snap radius, and it must never become it: these are the
        // exact stored coordinates of an already-selected point, so this
        // only has to cover float noise. At the user's snap radius a wide
        // setting would delete a *neighbouring* point instead.
        selection_distance: 1,
      })) || succeeded;
  }
  return succeeded;
}

function selectAllLines({ getState, setSelection }: CpCommandEditor): boolean {
  const lineCount = getState().document?.document.crease_pattern.line_segments.length ?? 0;
  setSelection({
    lines: Array.from({ length: lineCount }, (_value, index) => index + 1),
    points: [],
    circles: [],
    texts: [],
    faces: [],
  });
  return true;
}

/**
 * Run a command of the menu bar on the pattern `editor` has open: a promise of
 * whether it did anything, or null, at once, for a command that is not a crease
 * pattern's. Undo and Redo are not here: a screen's history is its own.
 */
export function runCpMenuCommand(
  id: MenuActionId,
  editor: CpCommandEditor,
  screen: CpCommandScreen
): Promise<boolean> | null {
  const operation = CP_OPERATION_ACTIONS[id];
  if (operation) return editor.runCommand(operation);

  const onSelectedLines = CP_SELECTED_LINE_ACTIONS[id];
  if (onSelectedLines) return runOnSelectedLines(onSelectedLines, editor);

  const tool = CP_CONTEXT_ACTIONS[id];
  if (tool) return Promise.resolve(pickContextTool(tool, editor.getState().selection, screen));

  const surface = CP_SURFACE_ACTIONS[id];
  if (surface) return Promise.resolve(screen.openSurface(surface));

  const transform = CP_SELECTION_TRANSFORM_ACTIONS[id];
  if (transform) return editor.transformSelection(transform);

  switch (id) {
    case 'edit.copy':
      return Promise.resolve(screen.copy());
    case 'edit.paste':
      return screen.paste();
    case 'edit.delete':
      return deleteSelected(editor);
    case 'edit.selectAll':
      return Promise.resolve(selectAllLines(editor));
    case 'edit.deselectAll':
      editor.clearSelection();
      return Promise.resolve(true);
    default:
      return null;
  }
}
