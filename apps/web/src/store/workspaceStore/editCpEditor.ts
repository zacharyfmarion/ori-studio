import type { CpEditorController, CpEditorState } from '../../cp-editor/cpEditorController';
import { isSuppressionRegionAnnotation } from '../../cp-workspace/annotations/annotation';
import {
  cpCheckSuppressionRules,
  NO_CP_CHECK_SUPPRESSION,
} from '../../cp-workspace/diagnostics/checkSuppression';
import { useWorkspaceStore } from './store';
import type { WorkspaceState } from './types';

/**
 * The rules for the classes and regions they were last made from. Kept because
 * `cpCheckSuppressionRules` answers with a new array each time, and an image
 * being dragged changes the annotations but no rule.
 */
let lastRules: {
  classes: WorkspaceState['oristudioCpViewport']['suppressedCheckClasses'];
  regions: WorkspaceState['oristudioCpAnnotations'];
  rules: CpEditorState['suppressionRules'];
} = { classes: undefined, regions: [], rules: NO_CP_CHECK_SUPPRESSION };

function suppressionRules(state: WorkspaceState): CpEditorState['suppressionRules'] {
  const classes = state.oristudioCpViewport.suppressedCheckClasses;
  const regions = state.oristudioCpAnnotations.filter(isSuppressionRegionAnnotation);
  const unchanged =
    classes === lastRules.classes &&
    regions.length === lastRules.regions.length &&
    regions.every((region, index) => region === lastRules.regions[index]);
  if (!unchanged) {
    lastRules = { classes, regions, rules: cpCheckSuppressionRules(classes, regions) };
  }
  return lastRules.rules;
}

/** Weak, so that a view lives no longer than the store's own state does. */
const views = new WeakMap<WorkspaceState, CpEditorState>();

function editorStateOf(state: WorkspaceState): CpEditorState {
  let view = views.get(state);
  if (!view) {
    view = {
      document: state.oristudioCpDocument,
      selection: state.oristudioCpSelection,
      viewOptions: state.oristudioCpViewport,
      checkResult: state.oristudioCpCamvResult,
      suppressionRules: suppressionRules(state),
      activeFinding: state.oristudioCpActiveDiagnosticId,
      camera: state.oristudioCpCamera,
      loadId: state.projectLoadId,
      error: state.oristudioCpError,
    };
    views.set(state, view);
  }
  return view;
}

const store = () => useWorkspaceStore.getState();

/** Edit, as the shared crease-pattern tools see it: a view of its store, which keeps nothing itself. */
export const editCpEditor: CpEditorController = {
  getState: () => editorStateOf(store()),
  subscribe: (listener) => useWorkspaceStore.subscribe(() => listener()),
  runCommand: (...args) => store().executeOristudioCpCommand(...args),
  setGridSize: (...args) => store().setOristudioCpGridSize(...args),
  changeGrid: (...args) => store().updateOristudioCpGrid(...args),
  previewCommand: (...args) => store().previewOristudioCpCommand(...args),
  toggleLine: (...args) => store().toggleOristudioCpLineSelection(...args),
  togglePoint: (...args) => store().toggleOristudioCpPointSelection(...args),
  toggleCircle: (...args) => store().toggleOristudioCpCircleSelection(...args),
  unselectLine: (...args) => store().unselectOristudioCpLine(...args),
  setSelection: (...args) => store().setOristudioCpSelection(...args),
  clearSelection: () => store().clearOristudioCpSelection(),
  transformSelection: (...args) => store().transformOristudioCpSelection(...args),
  insertLines: (...args) => store().insertOristudioCpLineSegments(...args),
  setViewOption: (...args) => store().setOristudioCpViewportOption(...args),
  setActiveFinding: (...args) => store().setOristudioCpActiveDiagnostic(...args),
  setCamera: (...args) => store().setOristudioCpCamera(...args),
};
