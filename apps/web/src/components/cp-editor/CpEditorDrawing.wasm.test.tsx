/** Edit's tools in the window, worked on its own engine as a mouse works them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorRequest } from '../../cp-editor/cpEditorGateway';
import { wasmAvailable } from '../../cp-editor/inProcessCpKernel.testSupport';
import { gesture } from '../../cp-workspace/editing/canvasGestures.testSupport';
import type { Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { queryByRole } from '../../test/roleQueries';
import { CpEditorMount } from './CpEditorMount';
import {
  button,
  canvas,
  editor,
  EditorOnScreen,
  editorWindow,
  open,
  press,
  setUpWindow,
  show,
  tearDownWindow,
  until,
} from './cpEditorWindow.testSupport';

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

const p = (x: number, y: number): Point => ({ x, y });
const lines = () => editor!.getState().document?.document.crease_pattern.line_segments ?? [];
/** The rail's tool in hand: its line type is on besides. */
const inHand = () =>
  document.querySelector('aside [aria-disabled][data-active]')?.getAttribute('aria-label');
const toolWindow = () => queryByRole(document, 'region', 'Crease pattern tool options');
const near = ({ x, y }: Point) => ({ x: expect.closeTo(x), y: expect.closeTo(y) });

function openOnNothing(given: Partial<CpEditorRequest> = {}) {
  show(
    <>
      <CpEditorMount />
      <EditorOnScreen />
    </>
  );
  return open(given);
}
async function openOnSquare(given: Partial<CpEditorRequest> = {}) {
  const opened = openOnNothing(given);
  await until(() => expect(button('Start with a blank square')).toBeTruthy());
  await press('Start with a blank square');
  await until(() => expect(canvas()).not.toBeNull());
  return opened;
}

beforeEach(setUpWindow);
afterEach(() => {
  tearDownWindow();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe.skipIf(!wasmAvailable)('drawing in the crease pattern editor’s window', () => {
  it('draws with a tool of the rail, and adds what is drawn', async () => {
    const commit = vi.fn<CpEditorRequest['commit']>(async () => ({ status: 'committed' }));
    const opened = await openOnSquare({ commit });
    await press('Line');
    await gesture([p(-200, -200), p(200, 200)]);
    await until(() => expect(lines()).toHaveLength(5));
    const drawn = { a: near(p(-200, -200)), b: near(p(200, 200)), color: 'Red1' };
    expect(lines()[4]).toMatchObject(drawn);
    await until(() => expect(button('Add step').getAttribute('aria-disabled')).toBeNull());
    await press('Add step');
    await until(() => expect(opened.outcome).toBe('committed'));
    expect(commit.mock.lastCall![0].document.crease_pattern.line_segments).toHaveLength(5);
  });

  it('leaves everything of Edit’s as it was, but for the tool last picked', async () => {
    const edit = useWorkspaceStore.getState();
    await openOnSquare();
    await press('Line');
    await gesture([p(-200, -200), p(200, 200)]);
    await until(() => expect(lines()).toHaveLength(5));
    await press('Box Select');
    await gesture([p(-190, -190), p(190, 190)]);
    await gesture([p(100, 100)]);
    await press('Cancel');
    expect(useWorkspaceStore.getState()).toEqual({
      ...edit,
      oristudioCpActiveToolId: 'cp.action.crease-select',
    });
  });

  it('has the tools from the start, which do nothing until there is a pattern', async () => {
    openOnNothing();
    await until(() => expect(button('Start with a blank square')).toBeTruthy());
    expect(button('Line').getAttribute('aria-disabled')).toBe('true');
    await press('Line');
    await press('Start with a blank square');
    await until(() => expect(canvas()).not.toBeNull());
    expect(button('Line').getAttribute('aria-disabled')).toBe('false');
    expect(inHand()).toBe('Box Select');
  });

  it('shows what the tool in hand asks for, inside the window', async () => {
    await openOnSquare();
    expect(toolWindow()).toBeNull();
    await press('Rabbit Ear');
    expect(toolWindow()!.textContent).toContain('Rabbit Ear');
    expect(editorWindow()!.contains(toolWindow())).toBe(true);
  });
});

describe.skipIf(!wasmAvailable)('the view tools in the title bar', () => {
  const pressed = (name: string) => button(name).getAttribute('aria-pressed') === 'true';
  const inert = (name: string) => (button(name) as HTMLButtonElement).disabled;
  const size = () => document.querySelector<HTMLInputElement>('input[aria-label="Grid size"]')!;
  const options = () => editor!.getState().viewOptions;

  it('do nothing until there is a pattern', async () => {
    openOnNothing();
    expect([inert('Grid'), inert('Snapping'), size().disabled]).toEqual([true, true, true]);
    await until(() => expect(button('Start with a blank square')).toBeTruthy());
    await press('Start with a blank square');
    await until(() => expect(inert('Grid')).toBe(false));
    expect([inert('Snapping'), size().disabled]).toEqual([false, false]);
  });

  it('set the grid and the snapping of this window, and none of Edit’s', async () => {
    const edit = useWorkspaceStore.getState();
    await openOnSquare();
    expect([pressed('Grid'), pressed('Snapping'), size().value]).toEqual([true, true, '8']);
    await press('Grid');
    expect([pressed('Grid'), options().gridVisible]).toEqual([false, false]);
    await press('Snapping');
    expect(pressed('Snapping')).toBe(false);
    expect(options()).toMatchObject({
      snapToGrid: false,
      snapToVertices: false,
      snapToLines: false,
    });
    await press('Increase Grid size');
    await until(() =>
      expect(editor!.getState().document!.document.crease_pattern.grid.grid_size).toBe(9)
    );
    expect(useWorkspaceStore.getState()).toBe(edit);
  });
});

describe.skipIf(!wasmAvailable)('the tool last picked', () => {
  const lastPicked = () => useWorkspaceStore.getState().oristudioCpActiveToolId;

  it('is one for this window and for Edit', async () => {
    useWorkspaceStore.setState({ oristudioCpActiveToolId: 'cp.action.draw-crease' });
    await openOnSquare();
    expect(inHand()).toBe('Line');
    await press('Rabbit Ear');
    expect(lastPicked()).toBe('cp.action.inward');
  });

  it('is not taken up here when only Edit has it, and is still Edit’s', async () => {
    useWorkspaceStore.setState({ oristudioCpActiveToolId: 'cp.action.text' });
    await openOnSquare();
    expect(inHand()).toBe('Box Select');
    await press('Cancel');
    expect(lastPicked()).toBe('cp.action.text');
  });
});
