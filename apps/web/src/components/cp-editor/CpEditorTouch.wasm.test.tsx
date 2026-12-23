/** The window on touch: Edit's pills, for its own pattern. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { PHONE, stubDevice, TABLET } from '../../test/device';
import { queryByRole } from '../../test/roleQueries';
import {
  button,
  editorWindow,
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

const find = (name: string) => queryByRole(editorWindow()!, 'button', name);
const works = (name: string) => !(button(name) as HTMLButtonElement).disabled;

beforeEach(setUpWindow);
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
