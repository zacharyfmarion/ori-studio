/**
 * The pattern's menus over Edit and over an editor in a dialog of its own, on
 * the real kernel: the same rows, and the same creases after the same choices.
 */
import { act, useEffect, useMemo, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleMenuAction, type MenuActionId } from '../../commands/menuActions';
import { copyFromPattern, pasteIntoPattern } from '../../components/cp-editor/cpEditorClipboard';
import type { CpEditorDeskHandle } from '../../components/cp-editor/CpEditorDesk';
import { useCpEditorShortcuts } from '../../components/cp-editor/useCpEditorShortcuts';
import { ContextMenu } from '../../components/ui/ContextMenu';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import type { CpEditorController } from '../../cp-editor/cpEditorController';
import {
  inProcessClient,
  startCpKernel,
  wasmAvailable,
} from '../../cp-editor/inProcessCpKernel.testSupport';
import { createPrivateCpEditor, type PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { resetTestEngines, settled, square } from '../../cp-editor/privateCpEditor.testSupport';
import { registerModalShortcuts } from '../../keyboard/dialogShortcuts';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { editCpEditor } from '../../store/workspaceStore/editCpEditor';
import { restoreOristudioCpDocument } from '../../store/workspaceStore/oristudioCpRuntime';
import { patternEditorPorts } from '../../store/workspaceStore/patternEditorPorts';
import { useCpPatternContextMenu, type CpPatternContextMenu } from './useCpPatternContextMenu';

const edit = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('../../engines/engineHost', async (original) => ({
  ...(await original<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => edit.client,
  isEngineConnected: () => edit.client !== null,
}));
vi.mock('../../engines/cpTaskSession', async () => {
  const { testTaskSession } = await import('../../cp-editor/privateCpEditor.testSupport');
  return { createCpTaskSession: testTaskSession };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PATTERN = square(['Red1', -100, 0, 0, 0], ['Red1', 0, 0, 100, 0]);
const p = (x: number, y: number): Point => ({ x, y });
const store = () => useWorkspaceStore.getState();

let menu: CpPatternContextMenu;
function Canvas({ pasteAt }: { pasteAt: (point: Point) => unknown }) {
  const value = useCpPatternContextMenu({ surface: 'crease-pattern', pasteAt });
  useEffect(() => {
    menu = value;
  });
  const { open, x, y, items, onOpenChange, onCloseAutoFocus } = value.controller;
  return <ContextMenu {...{ open, x, y, items, onOpenChange, onCloseAutoFocus }} />;
}

/** The dialog's canvas, which has the menus' commands and rows while it is open. */
function OwnCanvas({ editor, dialog }: { editor: PrivateCpEditor; dialog: Element }) {
  const screen = useMemo(
    () =>
      ({
        copy: () => copyFromPattern(editor),
        paste: () => pasteIntoPattern(editor),
      }) as CpEditorDeskHandle,
    [editor]
  );
  const shortcuts = useCpEditorShortcuts(editor, useRef(screen));
  useEffect(() => registerModalShortcuts(dialog, shortcuts), [dialog, shortcuts]);
  return <Canvas pasteAt={(point) => pasteIntoPattern(editor, point)} />;
}

let root: Root;
let box: HTMLDivElement;
let own: PrivateCpEditor | null = null;
async function overEdit(): Promise<CpEditorController> {
  const source = { format: 'cp' as const, filename: 'pattern.cp', path: null };
  useWorkspaceStore.setState({
    activePanelId: 'crease-pattern',
    oristudioCpDocument: await restoreOristudioCpDocument(PATTERN, source),
    status: 'crease_pattern_ready',
  });
  act(() =>
    root.render(
      <CpEditorProvider controller={editCpEditor}>
        <Canvas pasteAt={(point) => store().pasteClipboard(point)} />
      </CpEditorProvider>
    )
  );
  return editCpEditor;
}

async function overDialog(): Promise<CpEditorController> {
  useWorkspaceStore.setState({ activePanelId: 'diagram' });
  const editor = (own = createPrivateCpEditor(PATTERN, patternEditorPorts));
  await settled(editor, ({ opening }) => !opening);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('data-shortcut-barrier', '');
  act(() =>
    root.render(
      <CpEditorProvider controller={editor}>
        <OwnCanvas editor={editor} dialog={box} />
      </CpEditorProvider>
    )
  );
  return editor;
}

beforeAll(async () => {
  if (wasmAvailable) edit.client = inProcessClient(await startCpKernel());
});
beforeEach(() => {
  resetTestEngines();
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
});
afterEach(async () => {
  act(() => root.unmount());
  box.remove();
  await own?.close();
  own = null;
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const shown = () =>
  rows().map((row) => `${row.textContent}${row.getAttribute('aria-disabled') ? ', greyed' : ''}`);
const choose = (name: string) =>
  act(async () =>
    rows()
      .find((row) => row.textContent!.startsWith(name))!
      .click()
  );
const rightClick = (target: Parameters<CpPatternContextMenu['onCanvasContextMenu']>[0]['target']) =>
  act(() => menu.onCanvasContextMenu({ clientX: 1, clientY: 1, target }));
const run = (id: MenuActionId) => act(() => handleMenuAction(id));

/** The same choices over one editor, and what each left. */
async function choices(editor: CpEditorController) {
  const lines = () => editor.getState().document!.document.crease_pattern.line_segments;
  const left: Record<string, unknown> = {};
  const blank = { kind: 'blank', modelPoint: p(40, 60) } as const;
  rightClick(blank);
  left['blank paper, nothing copied'] = shown();
  act(() => menu.controller.close());
  act(() => editor.setSelection({ ...emptyOristudioCpSelection(), lines: [5, 6] }));
  rightClick({ kind: 'selection' });
  left['the selection'] = shown();
  await choose('Copy');
  left['copied'] = [store().clipboard, store().clipboardPasteCount];
  act(() => editor.clearSelection());
  rightClick(blank);
  left['blank paper'] = shown();
  await choose('Paste');
  await act(() => vi.waitFor(() => expect(lines()).toHaveLength(8)));
  left['pasted there'] = lines().slice(6);
  // From the keyboard there is no place, so each lands a little off the last.
  expect([await run('edit.paste'), await run('edit.paste')]).toEqual([true, true]);
  left['pasted twice more'] = lines().slice(8);
  left['selected'] = editor.getState().selection.lines;
  left['the count of pastes'] = store().clipboardPasteCount;
  return left;
}

describe.skipIf(!wasmAvailable)('the pattern’s menus', () => {
  it('have the same rows over Edit and over a dialog, and do the same', async () => {
    const inEdit = await choices(await overEdit());
    act(() => root.unmount());
    root = createRoot(box);
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    const inDialog = await choices(await overDialog());
    // Cut is a row Edit greys out: a crease pattern has none.
    const [cut, ...rest] = inEdit['the selection'] as string[];
    expect(cut).toBe('CutCtrl+X, greyed');
    expect(inDialog).toEqual({ ...inEdit, 'the selection': rest });
    const [first, second] = inEdit['pasted there'] as { a: Point; b: Point }[];
    expect([first!.a, second!.b]).toEqual([p(40, 60), p(240, 60)]);
    expect(inEdit['blank paper, nothing copied']).not.toEqual(inEdit['blank paper']);
  });

  it('run none of the commands a dialog has not, in Edit behind it either', async () => {
    const editor = await overDialog();
    act(() => editor.setSelection({ ...emptyOristudioCpSelection(), lines: [5, 6] }));
    const before = store();
    const { document } = editor.getState();
    for (const id of ['edit.selectByIndex', 'edit.cut', 'cp.build', 'cp.exactSolve'] as const) {
      expect([id, await run(id)]).toEqual([id, false]);
    }
    expect(store()).toBe(before);
    expect(editor.getState().document).toBe(document);
  });
});
