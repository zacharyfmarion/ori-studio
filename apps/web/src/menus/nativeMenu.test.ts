// @vitest-environment jsdom
import type {
  MenuItemOptions,
  PredefinedMenuItemOptions,
  SubmenuOptions,
} from '@tauri-apps/api/menu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceCapabilities } from '../lib/workspaceCapabilities';
import { getMenuBarDef } from './menuDefinition';
import { nativeMenuOptions, nativeMenuSignature } from './nativeMenu';

const { handleMenuAction } = vi.hoisted(() => ({ handleMenuAction: vi.fn(async () => true) }));
vi.mock('../commands/menuActions', () => ({ handleMenuAction }));

type Option = SubmenuOptions | MenuItemOptions | PredefinedMenuItemOptions;

/** Each Edit row a field answers while it has focus, with macOS's item and the row's label. */
const TEXT_ROWS = [
  ['edit.undo', 'Undo', 'Undo'],
  ['edit.redo', 'Redo', 'Redo'],
  ['edit.cut', 'Cut', 'Cut'],
  ['edit.copy', 'Copy', 'Copy'],
  ['edit.paste', 'Paste', 'Paste'],
  ['edit.selectAll', 'SelectAll', 'Select All'],
] as const;

const NO_CAPABILITIES = {} as WorkspaceCapabilities;

function editMenu() {
  return getMenuBarDef().filter((menu) => menu.label === 'Edit');
}

/** Every row of the native menu, submenus opened. */
function rows(options: Option[]): Option[] {
  return options.flatMap((option) =>
    'items' in option && Array.isArray(option.items)
      ? [option, ...rows(option.items as Option[])]
      : [option]
  );
}

function appRow(options: Option[], id: string): MenuItemOptions | undefined {
  return rows(options).find((row) => 'id' in row && row.id === id) as MenuItemOptions | undefined;
}

function macRows(options: Option[], item: string): Option[] {
  return rows(options).filter((row) => 'item' in row && row.item === item);
}

function focused<T extends HTMLElement>(element: T): T {
  document.body.append(element);
  element.focus();
  return element;
}

describe('native menu text editing', () => {
  afterEach(() => {
    document.body.replaceChildren();
    handleMenuAction.mockClear();
  });

  it('gives a focused field macOS’s own Undo, Redo, Cut, Copy, Paste and Select All', () => {
    const options = nativeMenuOptions(editMenu(), NO_CAPABILITIES, undefined, true);
    for (const [id, item, label] of TEXT_ROWS) {
      expect(appRow(options, id), id).toBeUndefined();
      expect(macRows(options, item), id).toEqual([{ item, text: label }]);
    }
  });

  it('keeps the rest of the Edit menu the app’s while a field has focus', () => {
    const options = nativeMenuOptions(editMenu(), NO_CAPABILITIES, undefined, true);
    for (const id of ['edit.delete', 'edit.deselectAll', 'edit.selectByIndex']) {
      expect(appRow(options, id), id).toBeDefined();
    }
  });

  it('runs the app’s commands, on their own keys, everywhere else', () => {
    const options = nativeMenuOptions(editMenu(), NO_CAPABILITIES, undefined, false);
    for (const [id, item] of TEXT_ROWS) {
      expect(appRow(options, id)?.accelerator, id).toBeTruthy();
      expect(macRows(options, item), id).toEqual([]);
    }
    expect(appRow(options, 'edit.paste')?.accelerator).toBe('CmdOrCtrl+V');
  });

  it('leaves the document alone when a row built before focus reached a field is chosen', () => {
    // The menu is rebuilt when focus moves, but a chord can arrive first.
    const options = nativeMenuOptions(editMenu(), NO_CAPABILITIES, undefined, false);
    const choose = (id: string) => appRow(options, id)?.action?.(id);

    focused(document.createElement('input'));
    choose('edit.paste');
    choose('edit.undo');
    expect(handleMenuAction).not.toHaveBeenCalled();

    // A slider types nothing: ⌘Z after a drag undoes the drag (ae2d16727).
    focused(Object.assign(document.createElement('input'), { type: 'range' }));
    choose('edit.undo');
    expect(handleMenuAction).toHaveBeenLastCalledWith('edit.undo');

    focused(document.createElement('button'));
    choose('edit.paste');
    expect(handleMenuAction).toHaveBeenLastCalledWith('edit.paste');
  });

  it('runs the other Edit rows from a field as before', () => {
    const options = nativeMenuOptions(editMenu(), NO_CAPABILITIES, undefined, false);
    focused(document.createElement('input'));
    appRow(options, 'edit.deselectAll')?.action?.('edit.deselectAll');
    expect(handleMenuAction).toHaveBeenCalledWith('edit.deselectAll');
  });

  it('changes its signature, and so the menu is rebuilt, when focus moves into or out of a field', () => {
    const def = editMenu();
    expect(nativeMenuSignature(def, NO_CAPABILITIES, undefined, true)).not.toBe(
      nativeMenuSignature(def, NO_CAPABILITIES, undefined, false)
    );
  });
});
