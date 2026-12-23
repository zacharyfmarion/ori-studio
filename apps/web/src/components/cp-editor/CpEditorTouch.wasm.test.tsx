/** The window on touch: Edit's pills and their sheets, for its own pattern. */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { PHONE, stubDevice, TABLET } from '../../test/device';
import { engines } from '../../cp-editor/privateCpEditor.testSupport';
import { accessibleName, allByRole, byRole, queryByRole } from '../../test/roleQueries';
import {
  button,
  editor,
  editorWindow,
  key,
  lines,
  press,
  setUpWindow,
  tearDownWindow,
  until,
} from './cpEditorWindow.testSupport';
import { drawDiagonal, openOnNothing, openOnSquare } from './openCpEditor.testSupport';

vi.mock('../../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('../../cp-editor/privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
vi.mock('../../monitoring', () => ({ reportError: vi.fn() }));
vi.mock('../../cp-workspace/renderer/reglRenderer', async () => ({
  createReglRenderer: (await import('./cpEditorWindow.testSupport')).testRenderer,
}));
vi.mock('../../cp-workspace/renderer/webglSupport', async (original) => ({
  ...(await original<typeof import('../../cp-workspace/renderer/webglSupport')>()),
  cpWebglSupport: () => ({ supported: true }),
}));
const track = vi.hoisted(() => vi.fn());
vi.mock('../../analytics', async (original) => ({
  ...(await original<typeof import('../../analytics')>()),
  track,
}));
const picker = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('../../platform/fileService', async (original) => ({
  ...(await original<typeof import('../../platform/fileService')>()),
  getFileService: () => ({ openBinaryFiles: picker.open }),
}));

const find = (name: string) => queryByRole(editorWindow()!, 'button', name);
const works = (name: string) => !(button(name) as HTMLButtonElement).disabled;
const sheet = (name: string) => queryByRole(document, 'dialog', name);
const stage = () => document.querySelector('[data-cp-editor-stage]');

beforeEach(() => {
  setUpWindow();
  track.mockClear();
  picker.open.mockReset().mockResolvedValue(null);
});
afterEach(() => {
  tearDownWindow();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe.skipIf(!wasmAvailable)('undo and redo by touch', () => {
  it('take back and give back what is drawn', async () => {
    stubDevice(PHONE);
    await openOnSquare();
    expect([works('Undo'), works('Redo')]).toEqual([false, false]);
    await drawDiagonal();
    expect([works('Undo'), works('Redo')]).toEqual([true, false]);
    await press('Undo');
    await until(() => expect(lines()).toHaveLength(4));
    expect([works('Undo'), works('Redo')]).toEqual([false, true]);
    await press('Redo');
    await until(() => expect(lines()).toHaveLength(5));
  });

  it('are there and do nothing until there is a pattern', async () => {
    stubDevice(TABLET);
    openOnNothing();
    await until(() => button('Start with a blank square'));
    expect([works('Undo'), works('Redo')]).toEqual([false, false]);
  });

  it('are not there for a mouse, which has the keys', async () => {
    await openOnSquare();
    expect(find('Undo')).toBeNull();
  });
});

describe.skipIf(!wasmAvailable)('the View sheet', () => {
  const openView = async (device = PHONE) => {
    const turn = stubDevice(device);
    await openOnSquare();
    await press('View');
    return turn;
  };

  it('has the pattern’s view options, and Import CP… first, which the title bar then has not', async () => {
    stubDevice(TABLET);
    await openOnSquare();
    expect(find('Import CP…')).toBeNull();
    expect(find('Grid')).toBeNull();
    await press('View');
    expect(sheet('View options')).not.toBeNull();
    const named = allByRole(sheet('View options')!, 'button').map(accessibleName);
    expect(named.slice(0, 2)).toEqual(['Close view options', 'Import CP…']);
    expect(queryByRole(document, 'switch', 'Foldability issues')).toBeNull();
    act(() => byRole(document, 'switch', 'Grid').click());
    expect(editor!.getState().viewOptions.gridVisible).toBe(false);
    expect(track.mock.calls.filter(([event]) => event === 'view drawer opened')).toEqual([
      [
        'view drawer opened',
        { workspace: 'diagram', pane: 'cp-view-controls', surface: 'pattern-editor' },
      ],
    ]);
  });

  it('is in the title bar for a mouse, with no pill', async () => {
    await openOnSquare();
    expect(find('View')).toBeNull();
    expect(find('Import CP…')).not.toBeNull();
    expect(find('Grid')).not.toBeNull();
  });

  it('waits for a pattern', async () => {
    stubDevice(PHONE);
    openOnNothing();
    await until(() => button('Start with a blank square'));
    expect(find('View')).toBeNull();
  });

  it('is over the canvas and not among its pills, which let a tap through', async () => {
    await openView();
    expect(sheet('View options')!.closest('[data-modal-layer]')).not.toBeNull();
  });

  it('closes on Escape before anything of the window does, and gives the focus back to its pill', async () => {
    await openView();
    await key('Escape');
    expect(sheet('View options')).toBeNull();
    expect(editorWindow()).not.toBeNull();
    expect(document.activeElement).toBe(button('View'));
  });

  it('goes as a file is picked, inside the press', async () => {
    await openView();
    picker.open.mockImplementation(async () => {
      expect(sheet('View options')).not.toBeNull();
      return null;
    });
    await press('Import CP…');
    expect(picker.open).toHaveBeenCalledOnce();
    expect(sheet('View options')).toBeNull();
    expect(document.activeElement).toBe(button('View'));
  });

  it('goes with the pattern, and the focus is on what is left', async () => {
    await openView();
    act(() => engines.at(-1)!.crash());
    await until(() => expect(sheet('View options')).toBeNull());
    expect(find('View')).toBeNull();
    expect(document.activeElement).toBe(stage());
  });
});
