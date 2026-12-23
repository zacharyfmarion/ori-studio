import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextMenu } from '../../components/ui/ContextMenu';
import { copyCpLines } from '../../cp-editor/cpClipboard';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import { fakeCpEditor } from '../../cp-editor/cpEditorController.testSupport';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { openPatternDialog } from '../../test/dialogPattern';
import type { CpContextTarget } from '../contextMenuTarget';
import {
  useCpPatternContextMenu,
  type CpPatternContextMenu,
  type UseCpPatternContextMenuOptions,
} from './useCpPatternContextMenu';

const track = vi.hoisted(() => vi.fn());
vi.mock('../../analytics', async (importOriginal) => ({ ...(await importOriginal()), track }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A pattern edited in a dialog over the workspace, whose own store has none open. */
let dialog: ReturnType<typeof openPatternDialog>;
let container: HTMLDivElement;
let root: Root;
let menu: CpPatternContextMenu;
const pasteAt = vi.fn();

function Canvas(options: Partial<UseCpPatternContextMenuOptions>) {
  const value = useCpPatternContextMenu({ surface: 'crease-pattern', pasteAt, ...options });
  useEffect(() => {
    menu = value;
  });
  const { open, x, y, items, onOpenChange, onCloseAutoFocus } = value.controller;
  return (
    <>
      <button type="button">The canvas</button>
      <ContextMenu
        open={open}
        x={x}
        y={y}
        items={items}
        onOpenChange={onOpenChange}
        onCloseAutoFocus={onCloseAutoFocus}
      />
    </>
  );
}

function mount(options: Partial<UseCpPatternContextMenuOptions> = {}, editor = fakeCpEditor()) {
  act(() =>
    root.render(
      <CpEditorProvider controller={editor}>
        <Canvas {...options} />
      </CpEditorProvider>
    )
  );
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const names = () => rows().map((row) => row.firstElementChild?.textContent);

function choose(name: string) {
  const row = rows().find((candidate) => candidate.firstElementChild?.textContent === name);
  if (!row) throw new Error(`no row says ${name}`);
  act(() => row.click());
}

const rightClick = (target: CpContextTarget) =>
  act(() => menu.onCanvasContextMenu({ clientX: 40, clientY: 50, target }));

const BLANK: CpContextTarget = { kind: 'blank', modelPoint: { x: 3, y: 4 } };

beforeEach(() => {
  const copied = copyCpLines({
    document: { document: createStarterOristudioCpDocument() } as OristudioCpDocumentState,
    selection: { ...emptyOristudioCpSelection(), lines: [1] },
  });
  useWorkspaceStore.setState({ clipboard: copied?.clipboard });
  dialog = openPatternDialog();
  dialog.select(1);
  container = document.createElement('div');
  document.querySelector('[role="dialog"]')?.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  dialog.close();
  pasteAt.mockReset();
  track.mockReset();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe('blank paper', () => {
  it('pastes where it was pressed, by the screen’s own paste', () => {
    const editsPaste = vi.fn();
    useWorkspaceStore.setState({ pasteClipboard: editsPaste });
    mount();
    rightClick(BLANK);
    choose('Paste');
    expect(pasteAt.mock.calls).toEqual([[{ x: 3, y: 4 }]]);
    expect(editsPaste).not.toHaveBeenCalled();
  });

  it('has no Insert rows on a screen that cannot insert', () => {
    mount();
    rightClick(BLANK);
    expect(names()).toEqual(['Paste', 'Select All']);
  });

  it('inserts where it was pressed on a screen that can', () => {
    // Insert is Edit's, so its rows are live only with a pattern open there.
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        document: createStarterOristudioCpDocument(),
      } as OristudioCpDocumentState,
      status: 'crease_pattern_ready',
    });
    const image = vi.fn();
    const insertAt = vi.fn((_press: unknown, deferFocus: () => void) => ({
      image,
      text: deferFocus,
    }));
    mount({ insertAt });
    rightClick(BLANK);
    expect(names()).toEqual(['Insert image…', 'Insert text', 'Paste', 'Select All']);
    choose('Insert image…');
    expect(image).toHaveBeenCalledTimes(1);
    expect(insertAt.mock.calls[0][0]).toEqual({
      clientX: 40,
      clientY: 50,
      modelPoint: { x: 3, y: 4 },
    });
  });
});

describe('the selection', () => {
  it('has its verbs, and there is nothing for a target that is not the pattern’s', () => {
    mount();
    rightClick({ kind: 'folded-figure', figureId: 'figure' });
    rightClick({ kind: 'empty' });
    expect(names()).toEqual([]);
    rightClick({ kind: 'selection' });
    expect(names()).toEqual(expect.arrayContaining(['Copy', 'Crease type', 'Transform']));
  });

  it('opens from the keyboard, and says whether this editor has anything selected', () => {
    const editor = fakeCpEditor();
    mount({}, editor);
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 20,
      width: 100,
      height: 200,
    } as DOMRect);
    const open = () => act(() => void expect(menu.openFromKeyboard(container)).toBe(true));
    open();
    expect(menu.controller).toMatchObject({ open: true, x: 60, y: 120 });
    editor.setState({ selection: { ...emptyOristudioCpSelection(), circles: [1] } });
    open();
    expect(track.mock.calls.map(([, properties]) => properties.has_selection)).toEqual([
      false,
      true,
    ]);
  });

  it('does not open over a canvas that is not there', () => {
    mount();
    expect(menu.openFromKeyboard(null)).toBe(false);
  });
});

it('gives focus back where the screen says', async () => {
  mount({ returnFocusTo: () => container.querySelector('button') });
  rightClick(BLANK);
  choose('Paste');
  await act(async () => {
    await vi.waitFor(() => expect(document.activeElement).toBe(container.querySelector('button')));
  });
});
