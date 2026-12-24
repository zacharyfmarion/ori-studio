import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorState, CpEditorVerbs } from '../../cp-editor/cpEditorController';
import { createCpSuppressionRegion } from '../../cp-workspace/annotations/suppressionRegion';
import { createTextAnnotation } from '../../cp-workspace/annotations/textAnnotation';
import { cpCheckSuppressionRules } from '../../cp-workspace/diagnostics/checkSuppression';
import type {
  OristudioCpCommandResult,
  OristudioCpDocumentState,
} from '../../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { editCpEditor } from './editCpEditor';
import { useWorkspaceStore } from './store';
import type { WorkspaceState } from './types';

afterEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

const region = createCpSuppressionRegion({
  id: 'region',
  center: { x: 0, y: 0 },
  width: 10,
  height: 10,
  suppress: ['maekawa'],
});
const label = createTextAnnotation({ id: 'label', center: { x: 50, y: 50 }, width: 20 });

/** Edit with something in every field a controller shows. */
function openEdit(): WorkspaceState {
  const { oristudioCpViewport } = useWorkspaceStore.getInitialState();
  useWorkspaceStore.setState({
    oristudioCpDocument: { handle: 3 } as unknown as OristudioCpDocumentState,
    oristudioCpSelection: { ...emptyOristudioCpSelection(), lines: [2] },
    oristudioCpViewport: { ...oristudioCpViewport, suppressedCheckClasses: ['kawasaki'] },
    oristudioCpCamvResult: { operation: 'CheckCamv' } as OristudioCpCommandResult,
    oristudioCpAnnotations: [region, label],
    oristudioCpActiveDiagnosticId: 'finding',
    oristudioCpCamera: { centerX: 1, centerY: 2, zoom: 3, rotation: 0 },
    projectLoadId: 7,
    oristudioCpError: 'refused',
  });
  return useWorkspaceStore.getState();
}

describe('what Edit shows the tools', () => {
  it("is its store's, field for field", () => {
    const store = openEdit();
    const { suppressionRules, ...fields } = editCpEditor.getState();
    const expected: Omit<CpEditorState, 'suppressionRules'> = {
      document: store.oristudioCpDocument,
      selection: store.oristudioCpSelection,
      viewOptions: store.oristudioCpViewport,
      checkResult: store.oristudioCpCamvResult,
      activeFinding: 'finding',
      camera: store.oristudioCpCamera,
      loadId: 7,
      error: 'refused',
    };
    expect(Object.keys(fields).sort()).toEqual(Object.keys(expected).sort());
    for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
      expect(fields[key], key).toBe(expected[key]);
    }
    expect(suppressionRules).toEqual(cpCheckSuppressionRules(['kawasaki'], [region]));
    expect(suppressionRules).toHaveLength(2);
  });

  it('is the same object until the store changes', () => {
    openEdit();
    const seen = editCpEditor.getState();
    expect(editCpEditor.getState()).toBe(seen);
    useWorkspaceStore.setState({ oristudioCpError: null });
    expect(editCpEditor.getState()).not.toBe(seen);
    expect(editCpEditor.getState().error).toBeNull();
  });

  it('keeps every field while something else on the canvas moves', () => {
    openEdit();
    const seen = editCpEditor.getState();
    useWorkspaceStore.getState().updateAnnotation('label', { center: { x: 60, y: 50 } });
    const moved = editCpEditor.getState();
    expect(moved).not.toBe(seen);
    for (const key of Object.keys(seen) as (keyof CpEditorState)[]) {
      expect(moved[key], key).toBe(seen[key]);
    }
  });

  it('follows a suppression region, and the classes hidden everywhere', () => {
    openEdit();
    const seen = editCpEditor.getState().suppressionRules;
    useWorkspaceStore.getState().updateAnnotation('region', { center: { x: 5, y: 0 } });
    const moved = editCpEditor.getState().suppressionRules;
    expect(moved).not.toBe(seen);
    expect(moved[1].scope).toMatchObject({ kind: 'region', box: { center: { x: 5, y: 0 } } });
    useWorkspaceStore.getState().setOristudioCpViewportOption('suppressedCheckClasses', []);
    expect(editCpEditor.getState().suppressionRules).toHaveLength(1);
    useWorkspaceStore.getState().removeAnnotation('region');
    expect(editCpEditor.getState().suppressionRules).toEqual([]);
  });

  it('says when it changed, until told to stop', () => {
    const changed = vi.fn();
    const stop = editCpEditor.subscribe(changed);
    useWorkspaceStore.setState({ oristudioCpError: 'refused' });
    expect(changed).toHaveBeenCalledTimes(1);
    stop();
    useWorkspaceStore.setState({ oristudioCpError: null });
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe("Edit's verbs", () => {
  const cases: {
    [Verb in keyof CpEditorVerbs]: { action: keyof WorkspaceState; args: unknown[] };
  } = {
    runCommand: {
      action: 'executeOristudioCpCommand',
      args: ['CreaseMakeUnassigned', { line_ids: [1] }],
    },
    setGridSize: { action: 'setOristudioCpGridSize', args: [16] },
    changeGrid: { action: 'updateOristudioCpGrid', args: [{ grid_angle: 30 }, 'Set angle'] },
    previewCommand: {
      action: 'previewOristudioCpCommand',
      args: ['CreaseMakeUnassigned', { line_ids: [1] }],
    },
    toggleLine: { action: 'toggleOristudioCpLineSelection', args: [4, true] },
    togglePoint: { action: 'toggleOristudioCpPointSelection', args: [4, true] },
    toggleCircle: { action: 'toggleOristudioCpCircleSelection', args: [4, true] },
    unselectLine: { action: 'unselectOristudioCpLine', args: [4] },
    setSelection: { action: 'setOristudioCpSelection', args: [emptyOristudioCpSelection()] },
    clearSelection: { action: 'clearOristudioCpSelection', args: [] },
    transformSelection: {
      action: 'transformOristudioCpSelection',
      args: [{ kind: 'translate', delta: { x: 1, y: 2 } }],
    },
    insertLines: { action: 'insertOristudioCpLineSegments', args: [[], 'Paste CP lines'] },
    setViewOption: { action: 'setOristudioCpViewportOption', args: ['gridVisible', false] },
    setActiveFinding: { action: 'setOristudioCpActiveDiagnostic', args: ['finding'] },
    setCamera: { action: 'setOristudioCpCamera', args: [null] },
  };

  it.each(Object.entries(cases))('%s is what its store does', async (verb, { action, args }) => {
    const answer = Promise.resolve(true);
    const act = vi.fn(() => answer);
    useWorkspaceStore.setState({ [action]: act });
    const run = editCpEditor[verb as keyof CpEditorVerbs] as (...given: unknown[]) => unknown;
    const answered = run(...args);
    expect(act.mock.calls).toEqual([args]);
    // A verb that can fail has to pass on whether it did.
    if (
      [
        'runCommand',
        'setGridSize',
        'changeGrid',
        'previewCommand',
        'transformSelection',
        'insertLines',
      ].includes(verb)
    )
      expect(answered).toBe(answer);
  });
});
