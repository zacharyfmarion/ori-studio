import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpFoldedFigureEntry } from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { CpContextTarget } from '../contextMenuTarget';
import { EditCpEditorProvider } from '../editing/EditCpEditorProvider';
import {
  useCpCanvasContextMenu,
  type CpCanvasContextMenu,
  type UseCpCanvasContextMenuOptions,
} from './useCpCanvasContextMenu';

const handleMenuAction = vi.hoisted(() => vi.fn());
vi.mock('../../commands/menuActions', async (importOriginal) => ({
  ...(await importOriginal()),
  handleMenuAction,
}));
vi.mock('../folded/foldedFigureMenuItems', () => ({
  foldedFigureMenuItemsWith: ({ id }: { id: string }) => [
    { kind: 'action', id, label: id, onSelect: () => {} },
  ],
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let menu: CpCanvasContextMenu;
const setPendingImagePoint = vi.fn();
const createTextAt = vi.fn();
const setActiveFoldedFigure = vi.fn();
const pasteClipboard = vi.fn(async () => {});

const options: UseCpCanvasContextMenuOptions = {
  bindings: { byId: () => undefined } as unknown as UseCpCanvasContextMenuOptions['bindings'],
  foldedFigures: [{ id: 'figure' }] as OristudioCpFoldedFigureEntry[],
  foldedFigureActionDeps: {} as UseCpCanvasContextMenuOptions['foldedFigureActionDeps'],
  setActiveFoldedFigure,
  annotations: { setPendingImagePoint, createTextAt },
};

function Canvas() {
  const value = useCpCanvasContextMenu(options);
  useEffect(() => {
    menu = value;
  });
  return null;
}

/** Choose a row of the menu a right-click on `target` opens. */
function choose(target: CpContextTarget, label: string) {
  act(() => menu.onCanvasContextMenu({ clientX: 40, clientY: 50, target }));
  const row = menu.controller.items.find((item) => item.kind === 'action' && item.label === label);
  if (row?.kind !== 'action') throw new Error(`no row says ${label}`);
  row.onSelect();
}

const BLANK: CpContextTarget = { kind: 'blank', modelPoint: { x: 3, y: 4 } };

beforeEach(() => {
  useWorkspaceStore.setState({ pasteClipboard, activeEditingContext: 'crease-pattern' });
  root = createRoot(document.createElement('div'));
  act(() =>
    root.render(
      <EditCpEditorProvider>
        <Canvas />
      </EditCpEditorProvider>
    )
  );
});

afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe('blank paper in Edit', () => {
  it('starts a picture at the press, through the Insert menu’s command', () => {
    choose(BLANK, 'Insert image…');
    expect(setPendingImagePoint).toHaveBeenCalledWith({ x: 40, y: 50, anchor: 'top-left' });
    expect(handleMenuAction).toHaveBeenCalledWith('insert.image');
  });

  it('puts a text box at the press, and leaves focus with it', () => {
    choose(BLANK, 'Insert text');
    expect(createTextAt).toHaveBeenCalledWith({ x: 3, y: 4 });
    const closing = new Event('close', { cancelable: true });
    menu.controller.onCloseAutoFocus(closing);
    expect(closing.defaultPrevented).toBe(true);
  });

  it('pastes at the press', () => {
    choose(BLANK, 'Paste');
    expect(pasteClipboard).toHaveBeenCalledWith({ x: 3, y: 4 });
  });
});

it('opens the menu of the folded figure that was pressed, which becomes the active one', () => {
  const press = (figureId: string) =>
    act(() =>
      menu.onCanvasContextMenu({
        clientX: 40,
        clientY: 50,
        target: { kind: 'folded-figure', figureId },
      })
    );
  press('gone');
  expect(menu.controller.open).toBe(false);
  press('figure');
  expect(menu.controller.items).toMatchObject([{ id: 'figure' }]);
  expect(setActiveFoldedFigure.mock.calls).toEqual([['figure']]);
});
