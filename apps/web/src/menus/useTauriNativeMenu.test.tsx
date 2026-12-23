import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { buildNativeMenu } = vi.hoisted(() => ({
  buildNativeMenu: vi.fn(async (..._args: unknown[]) => ({ setAsAppMenu: async () => {} })),
}));
vi.mock('./nativeMenu', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nativeMenu')>()),
  buildNativeMenu,
}));
vi.mock('../platform/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform/runtime')>()),
  usesNativeAppMenu: () => true,
}));

import type { WorkspaceCapabilities } from '../lib/workspaceCapabilities';
import { useLayoutStore } from '../store/layoutStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { openPatternDialog } from '../test/dialogPattern';
import { getMenuBarDef } from './menuDefinition';
import { nativeMenuOptions } from './nativeMenu';
import { useTauriNativeMenu } from './useTauriNativeMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function NativeMenu() {
  useTauriNativeMenu();
  return null;
}

/** Moves focus and lets the subscription, the render and the rebuild run. */
async function focusOn(element: HTMLElement) {
  await act(async () => {
    element.focus();
    await new Promise<void>((resolve) => queueMicrotask(resolve));
  });
}

/** Whether the last menu built gave the text rows to a field. */
const builtForField = () => buildNativeMenu.mock.calls.at(-1)?.[3];

describe('useTauriNativeMenu', () => {
  let root: Root;

  beforeEach(() => {
    buildNativeMenu.mockClear();
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it('rebuilds the menu when focus enters a field and when it leaves, not between fields', async () => {
    const first = document.body.appendChild(document.createElement('input'));
    const second = document.body.appendChild(document.createElement('textarea'));
    const button = document.body.appendChild(document.createElement('button'));
    await act(async () => root.render(<NativeMenu />));
    expect(buildNativeMenu).toHaveBeenCalledTimes(1);
    expect(builtForField()).toBe(false);

    await focusOn(first);
    expect(buildNativeMenu).toHaveBeenCalledTimes(2);
    expect(builtForField()).toBe(true);

    await focusOn(second);
    expect(buildNativeMenu).toHaveBeenCalledTimes(2);

    await focusOn(button);
    expect(buildNativeMenu).toHaveBeenCalledTimes(3);
    expect(builtForField()).toBe(false);
  });

  it('rebuilds the menu when a field is removed with focus in it', async () => {
    const field = document.body.appendChild(document.createElement('input'));
    await act(async () => root.render(<NativeMenu />));
    await focusOn(field);
    expect(builtForField()).toBe(true);

    await act(async () => {
      field.remove();
      await new Promise<void>((resolve) => queueMicrotask(resolve));
    });
    expect(builtForField()).toBe(false);
  });

  describe('over a dialog that edits a crease pattern', () => {
    let dialog: ReturnType<typeof openPatternDialog> | null = null;

    beforeEach(() => {
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      useLayoutStore.setState(useLayoutStore.getInitialState(), true);
      // A step selected in the Diagram, so its own Delete is on.
      useLayoutStore.getState().activateWorkspace('diagram');
      useWorkspaceStore.getState().addDiagramStep();
    });

    afterEach(() => {
      dialog?.close();
      dialog = null;
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      useLayoutStore.setState(useLayoutStore.getInitialState(), true);
    });

    /** The last menu built, as `Menu: rows`, each with whether it is on. */
    function builtMenu(label: string): Record<string, boolean> | null {
      const capabilities = buildNativeMenu.mock.calls.at(-1)?.[0] as WorkspaceCapabilities;
      const menu = nativeMenuOptions(getMenuBarDef(undefined), capabilities, undefined).find(
        (option) => option.text === label
      );
      if (!menu) return null;
      const rows: Record<string, boolean> = {};
      const walk = (items: readonly unknown[]) => {
        for (const item of items as { text?: string; enabled?: boolean; items?: unknown[] }[]) {
          if (item.items) walk(item.items);
          else if (item.text) rows[item.text] = item.enabled !== false;
        }
      };
      walk(menu.items ?? []);
      return rows;
    }

    it('shows its rows of the Edit and Crease Pattern menus, and the Diagram’s again once it closes', async () => {
      await act(async () => root.render(<NativeMenu />));
      const diagramEdit = builtMenu('Edit');
      const diagramFile = builtMenu('File');
      expect(diagramEdit).toMatchObject({ 'Delete Selected': true, Copy: false });
      expect(builtMenu('Crease Pattern')).toBeNull();

      await act(async () => {
        dialog = openPatternDialog();
      });
      expect(builtMenu('Edit')).toMatchObject({ 'Delete Selected': false, 'Select All': true });
      expect(builtMenu('Crease Pattern')).toMatchObject({ 'Make Mountain': false });
      // The other menus stay the workspace's.
      expect(builtMenu('File')).toEqual(diagramFile);

      await act(async () => dialog?.close());
      expect(builtMenu('Edit')).toEqual(diagramEdit);
      expect(builtMenu('Crease Pattern')).toBeNull();
    });

    it('is rebuilt when the dialog says its selection changed', async () => {
      await act(async () => root.render(<NativeMenu />));
      await act(async () => {
        dialog = openPatternDialog();
      });
      const built = buildNativeMenu.mock.calls.length;

      await act(async () => dialog?.select(2));

      expect(buildNativeMenu.mock.calls.length).toBe(built + 1);
      expect(builtMenu('Edit')).toMatchObject({ 'Delete Selected': true, Copy: true });
      expect(builtMenu('Crease Pattern')).toMatchObject({ 'Make Mountain': true });
    });
  });
});
