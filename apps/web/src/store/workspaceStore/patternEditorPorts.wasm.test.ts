import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { createPrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { resetTestEngines, settled, square } from '../../cp-editor/privateCpEditor.testSupport';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { patternEditorPorts } from './patternEditorPorts';
import { useWorkspaceStore } from './store';

vi.mock('../../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('../../cp-editor/privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reportError: vi.fn(),
}));

const store = () => useWorkspaceStore.getState();

/** A project just opened, with something hidden in Edit. */
beforeEach(() => {
  resetTestEngines();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  store().installDiagram(null);
  store().setOristudioCpViewportOption('lineWidth', 4);
  store().setOristudioCpViewportOption('camvIssuesVisible', false);
  store().setOristudioCpViewportOption('suppressedCheckClasses', ['kawasaki']);
});

describe('the view options an editor opens with', () => {
  it("are Edit's, but for what hides a finding", () => {
    expect(patternEditorPorts.viewOptions()).toEqual({
      ...store().oristudioCpViewport,
      camvIssuesVisible: true,
      suppressedCheckClasses: [],
    });
  });

  it('are what the last opening left, whatever Edit does meanwhile', () => {
    const first = patternEditorPorts.viewOptions();
    store().setOristudioCpViewportOption('lineWidth', 5);
    expect(patternEditorPorts.viewOptions()).toBe(first);
    patternEditorPorts.keepViewOptions({ ...first, gridVisible: false });
    // As a blank sheet does, made for Edit when it is first shown.
    useWorkspaceStore.setState({ projectLoadId: store().projectLoadId + 1 });
    expect(patternEditorPorts.viewOptions()).toMatchObject({ gridVisible: false, lineWidth: 4 });
  });

  it("are Edit's again in another project", () => {
    patternEditorPorts.keepViewOptions({ ...patternEditorPorts.viewOptions(), lineWidth: 2 });
    store().installDiagram(null);
    expect(patternEditorPorts.viewOptions().lineWidth).toBe(4);
  });
});

describe.skipIf(!wasmAvailable)("an editor beside Edit's pattern", () => {
  it('leaves everything in the store as it was', async () => {
    useWorkspaceStore.setState({
      oristudioCpDocument: { handle: 0 } as unknown as OristudioCpDocumentState,
    });
    const before = store();
    const editor = createPrivateCpEditor(
      square(['Red1', -200, -200, 200, 200]),
      patternEditorPorts
    );
    await settled(editor, ({ opening }) => !opening);
    expect(editor.getState().document!.handle).toBe(0);
    await editor.runCommand('CreaseMakeValley', { line_ids: [5] });
    await editor.setGridSize(16);
    await editor.putPattern(square(['Red1', -200, -200, 0, 0]), 'Import');
    await editor.undo();
    await editor.redo();
    editor.clearSelection();
    editor.setViewOption('lineWidth', 7);
    editor.setCamera({ centerX: 1, centerY: 2, zoom: 3, rotation: 0 });
    await settled(editor, ({ examined, revision }) => examined?.check.revision === revision);
    editor.setActiveFinding(editor.getState().checkResult!.diagnostic_entries![0]!.id);
    const { release } = (await editor.hold())!;
    release();
    await editor.close();
    // The store makes a new state for any change at all.
    expect(store()).toBe(before);
  });
});
