/** The window on touch: Edit's pills and their sheets, for its own pattern. */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { gesture } from '../../cp-workspace/editing/canvasGestures.testSupport';
import { cpCamera } from '../../cp-workspace/renderer/cpCameraRegistry';
import { CP_DEFAULT_FAVORITE_ACTION_IDS } from '../../cp-workspace/toolCatalog/cpToolFavorites';
import { isShiftLatched } from '../../cp-workspace/touchModifiers/shiftLatch';
import i18n from '../../i18n';
import { cpActionLabel } from '../../i18n/cpVocab';
import type { Point } from '../../lib/geometry';
import { cpActionById } from '../../lib/oristudioCpActions';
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

const p = (x: number, y: number): Point => ({ x, y });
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

describe.skipIf(!wasmAvailable)('the tools of a phone', () => {
  it('are in a sheet, without those that only Edit has', async () => {
    stubDevice(PHONE);
    await openOnSquare();
    await press('Tools');
    const tools = sheet('Tools')!;
    expect(tools.closest('[data-modal-layer]')).not.toBeNull();
    // Each row says what the tool does, too.
    expect(allByRole(tools, 'button').map(accessibleName).join()).not.toMatch(/Text|Pin/);
    act(() => byRole(tools, 'button', /^Line Drag a crease/).click());
    expect(sheet('Tools')).toBeNull();
    expect(document.activeElement).toBe(button('Tools'));
    expect(track).toHaveBeenCalledWith('cp tool picker opened', { surface: 'pattern-editor' });
    const drawn = lines().length;
    await gesture([p(-200, -200), p(200, 200)]);
    await until(() => expect(lines()).toHaveLength(drawn + 1));
  });

  it('are on the bar too, as they are starred', async () => {
    stubDevice(PHONE);
    await openOnSquare();
    // The rail is in the page as well, where no style sheet hides it.
    const bar = document.querySelector('[data-viewport-toolbar]')!;
    for (const id of CP_DEFAULT_FAVORITE_ACTION_IDS) {
      const name = cpActionLabel(i18n.t.bind(i18n), cpActionById(id)!);
      expect(queryByRole(bar, 'button', name)).not.toBeNull();
    }
  });

  it('keep their window low, and have a button in it for what Escape takes back', async () => {
    const turn = stubDevice(PHONE);
    await openOnSquare();
    await press('Tools');
    act(() => byRole(sheet('Tools')!, 'button', /^Rabbit Ear/).click());
    const options = () => byRole(document, 'region', 'Crease pattern tool options');
    expect(options().dataset.height).toBe('capped');
    act(() => turn(TABLET));
    expect(options().dataset.height).toBeUndefined();
    expect(find('Cancel this step')).toBeNull();
    await gesture([p(-200, -200)]);
    await press('Cancel this step');
    expect(queryByRole(document, 'button', 'Cancel this step')).toBeNull();
    expect(editorWindow()).not.toBeNull();
  });

  it('leave no Shift behind for Edit', async () => {
    stubDevice(PHONE);
    await openOnSquare();
    await press('Tools');
    await press('Add to selection');
    expect(isShiftLatched()).toBe(true);
    await key('Escape');
    await press('Cancel');
    expect(editorWindow()).toBeNull();
    expect(isShiftLatched()).toBe(false);
  });

  it('are the rail’s on a tablet, and a sheet left open goes as a phone is turned into one', async () => {
    const turn = stubDevice(PHONE);
    await openOnSquare();
    await press('Tools');
    act(() => turn(TABLET));
    expect(sheet('Tools')).toBeNull();
    expect(find('Tools')).toBeNull();
    expect(document.activeElement).toBe(stage());
  });
});

describe.skipIf(!wasmAvailable)('a finding that is picked from the list', () => {
  it.each([
    ['clear of what is over the pattern by touch', PHONE, { top: 0, right: 0, bottom: 0, left: 0 }],
    ['in the middle for a mouse', { ...TABLET, pointer: 'fine' as const }, undefined],
  ])('is shown %s', async (_where, device, inset) => {
    stubDevice(device);
    await openOnSquare();
    await act(
      async () =>
        void (await editor!.runCommand('DrawCreaseFree', { points: [p(-200, -200), p(0, 0)] }))
    );
    await until(() => button(/Foldability Error/));
    const framed = vi.spyOn(cpCamera()!, 'frameModelBounds');
    act(() => editor!.setActiveFinding(editor!.getState().checkResult!.diagnostic_entries![0].id));
    expect(framed.mock.lastCall?.[1]).toEqual(inset);
    expect(framed).toHaveBeenCalledOnce();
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
