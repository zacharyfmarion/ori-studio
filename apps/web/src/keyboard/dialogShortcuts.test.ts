// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handleDialogShortcutKeyDown,
  registerModalHistory,
  registerModalShortcuts,
  runModalHistory,
  type DialogShortcutOptions,
  type ModalHistory,
  type ModalShortcuts,
} from './dialogShortcuts';
import { modalShortcuts } from '../test/modalShortcuts';
import { installFocusOriginTracker } from './focusOrigin';

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  document.body.innerHTML = '';
});

/** What `useModalDialog` renders for a dialog that owns every key, appended on top of any already open. */
function openDialog(): HTMLElement {
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('data-shortcut-barrier', '');
  dialog.innerHTML = '<div role="document" tabindex="-1"></div>';
  document.body.append(dialog);
  return dialog;
}

/** A history with `past` steps to undo and `future` steps to redo. */
function historyOf(past: number, future = 0) {
  const state = { past, future };
  const history = {
    undo: vi.fn(() => {
      state.past -= 1;
      state.future += 1;
    }),
    redo: vi.fn(() => {
      state.future -= 1;
      state.past += 1;
    }),
    canUndo: () => state.past > 0,
    canRedo: () => state.future > 0,
  } satisfies ModalHistory;
  return history;
}

function keep(root: Element, history: ModalHistory): void {
  cleanups.push(registerModalHistory(root, history));
}

function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

const surfaceOf = (dialog: Element) => dialog.querySelector('[role="document"]') as HTMLElement;
const undoKey = { key: 'z', metaKey: true };
const redoKey = { key: 'Z', metaKey: true, shiftKey: true };

describe('a modal history', () => {
  it('takes Undo and Redo while its dialog is on top', () => {
    const dialog = openDialog();
    const history = historyOf(2);
    keep(dialog, history);

    expect(runModalHistory('undo')).toBe(true);
    expect(history.undo).toHaveBeenCalledOnce();
    expect(runModalHistory('redo')).toBe(true);
    expect(history.redo).toHaveBeenCalledOnce();
  });

  it('takes no step it does not have', () => {
    const dialog = openDialog();
    const history = historyOf(0);
    keep(dialog, history);

    expect(runModalHistory('undo')).toBe(false);
    expect(runModalHistory('redo')).toBe(false);
    expect(history.undo).not.toHaveBeenCalled();
    expect(history.redo).not.toHaveBeenCalled();
  });

  it('is nothing with no dialog open, or a dialog that keeps none on top', () => {
    expect(runModalHistory('undo')).toBe(false);
    openDialog();
    expect(runModalHistory('undo')).toBe(false);
  });

  it('counts only for the dialog on top', () => {
    const under = openDialog();
    const underHistory = historyOf(3);
    keep(under, underHistory);

    // A dialog with no history of its own over it: Undo goes nowhere.
    const plain = openDialog();
    expect(runModalHistory('undo')).toBe(false);
    expect(underHistory.undo).not.toHaveBeenCalled();
    plain.remove();

    // One with its own: Undo goes to that one.
    const over = openDialog();
    const overHistory = historyOf(1);
    keep(over, overHistory);
    expect(runModalHistory('undo')).toBe(true);
    expect(overHistory.undo).toHaveBeenCalledOnce();
    expect(underHistory.undo).not.toHaveBeenCalled();

    // Closed: back to the one beneath.
    over.remove();
    expect(runModalHistory('undo')).toBe(true);
    expect(underHistory.undo).toHaveBeenCalledOnce();
  });

  it('goes with its unregister, which leaves a newer registration be', () => {
    const dialog = openDialog();
    const first = historyOf(1);
    const unregisterFirst = registerModalHistory(dialog, first);
    const second = historyOf(1);
    const unregisterSecond = registerModalHistory(dialog, second);

    unregisterFirst();
    expect(runModalHistory('undo')).toBe(true);
    expect(second.undo).toHaveBeenCalledOnce();
    expect(first.undo).not.toHaveBeenCalled();

    unregisterSecond();
    expect(runModalHistory('redo')).toBe(false);
  });
});

describe('keys while a barrier dialog is open', () => {
  function dispatch(
    event: KeyboardEvent,
    overrides?: Parameters<typeof handleDialogShortcutKeyDown>[1]['overrides']
  ) {
    const menu = vi.fn();
    const claimed = handleDialogShortcutKeyDown(event, { menu, overrides });
    return { claimed, menu };
  }

  it('sends ⌘Z and ⇧⌘Z to the menus’ Undo and Redo, for the dialog’s history', () => {
    const dialog = openDialog();
    keep(dialog, historyOf(1));

    const undo = press(surfaceOf(dialog), undoKey);
    expect(dispatch(undo).menu).toHaveBeenCalledWith('edit.undo');
    expect(undo.defaultPrevented).toBe(true);
    expect(dispatch(press(surfaceOf(dialog), redoKey)).menu).toHaveBeenCalledWith('edit.redo');
  });

  it('claims nothing for a dialog that keeps no history, as before', () => {
    const dialog = openDialog();
    const event = press(surfaceOf(dialog), undoKey);

    const { claimed, menu } = dispatch(event);
    expect(claimed).toBe(false);
    expect(menu).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('follows Undo’s bindings, a chord the user added included', () => {
    const dialog = openDialog();
    keep(dialog, historyOf(1));

    const added = dispatch(press(surfaceOf(dialog), { key: 'u', metaKey: true }), {
      'edit.undo': [{ primary: true, key: 'u' }],
    });
    expect(added.menu).toHaveBeenCalledWith('edit.undo');
    expect(dispatch(press(surfaceOf(dialog), { key: 'u', metaKey: true })).claimed).toBe(false);
  });

  it('leaves a focused text field inside the dialog its own undo', () => {
    const dialog = openDialog();
    keep(dialog, historyOf(1));
    const field = dialog.appendChild(document.createElement('input'));

    for (const init of [undoKey, redoKey]) {
      const event = press(field, init);
      expect(dispatch(event).claimed).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it('hands the keys to a dialog opened over it, and back when it closes', () => {
    const under = openDialog();
    keep(under, historyOf(1));

    // Settings over it, say: no history of its own, so its ⌘Z is its own.
    const over = openDialog();
    const aimedOver = press(surfaceOf(over), undoKey);
    expect(dispatch(aimedOver).claimed).toBe(false);
    expect(aimedOver.defaultPrevented).toBe(false);
    // Nor does a key aimed at the dialog beneath reach it.
    expect(dispatch(press(surfaceOf(under), undoKey)).claimed).toBe(false);

    over.remove();
    expect(dispatch(press(surfaceOf(under), undoKey)).menu).toHaveBeenCalledWith('edit.undo');
  });

  it('takes ⌘Z and ⇧⌘Z from a menu the dialog opened, and leaves the menu every other key', () => {
    const dialog = openDialog();
    keep(dialog, historyOf(1, 1));
    // A menu portalled out of the dialog, its open trigger inside it (as Radix renders one).
    const trigger = dialog.appendChild(document.createElement('button'));
    trigger.setAttribute('aria-controls', 'verb-menu');
    const menu = document.body.appendChild(document.createElement('div'));
    menu.setAttribute('role', 'menu');
    menu.id = 'verb-menu';
    const item = menu.appendChild(document.createElement('div'));
    item.setAttribute('role', 'menuitemradio');

    expect(dispatch(press(item, undoKey)).menu).toHaveBeenCalledWith('edit.undo');
    expect(dispatch(press(item, redoKey)).menu).toHaveBeenCalledWith('edit.redo');
    for (const init of [{ key: 'ArrowDown' }, { key: 'Enter' }, { key: 'Escape' }, { key: 'b' }]) {
      const event = press(item, init);
      expect(dispatch(event).claimed, init.key).toBe(false);
      expect(event.defaultPrevented, init.key).toBe(false);
    }
    // A menu no trigger of the dialog's opened keeps its keys, ⌘Z included.
    trigger.removeAttribute('aria-controls');
    expect(dispatch(press(item, undoKey)).claimed).toBe(false);
  });

  it('claims nothing else, Escape included, which is the dialog’s own', () => {
    const dialog = openDialog();
    keep(dialog, historyOf(1));

    for (const init of [
      { key: 'Escape' },
      { key: 'Delete' },
      { key: 's', metaKey: true },
      { key: 'ArrowLeft' },
    ]) {
      const event = press(surfaceOf(dialog), init);
      const { claimed, menu } = dispatch(event);
      expect(claimed, init.key).toBe(false);
      expect(menu, init.key).not.toHaveBeenCalled();
      expect(event.defaultPrevented, init.key).toBe(false);
    }
  });
});

/** A dialog that edits a crease pattern (`registerModalShortcuts`): every key Edit has, for the dialog. */
describe('a dialog that answers Edit’s keys', () => {
  const LINE = 'cp.action.draw-crease';
  const GRID_LINE = 'cp.action.draw-crease-restricted';

  /** An open dialog that registered, and what each key pressed in it reached. */
  function openEditor() {
    const dialog = openDialog();
    const cpAction = vi.fn();
    const viewport = vi.fn<ModalShortcuts['viewport']>(() => true);
    const unregister = registerModalShortcuts(dialog, modalShortcuts({ cpAction, viewport }));
    cleanups.push(unregister);
    const menu = vi.fn();
    const send = (
      target: Element,
      init: KeyboardEventInit,
      options: Omit<DialogShortcutOptions, 'menu'> = {}
    ) => {
      const event = press(target, init);
      const claimed = handleDialogShortcutKeyDown(event, { menu, ...options });
      expect(event.defaultPrevented).toBe(claimed);
      return claimed;
    };
    return { dialog, cpAction, viewport, menu, unregister, send };
  }

  const append = <K extends keyof HTMLElementTagNameMap>(
    parent: Element,
    tag: K
  ): HTMLElementTagNameMap[K] => parent.appendChild(document.createElement(tag));

  /** A sheet or a popover of the dialog's: a modal dialog of its own, and no barrier. */
  function openSheet(parent: Element): HTMLElement {
    const sheet = append(parent, 'div');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    return sheet;
  }

  it('sends each scope’s keys where Edit sends them: a tool, the view, the menu bar', () => {
    const { dialog, cpAction, viewport, menu, send } = openEditor();
    const surface = surfaceOf(dialog);

    expect(send(surface, { key: 'z' })).toBe(true);
    expect(cpAction.mock.calls).toEqual([[LINE]]);
    expect(send(surface, { key: '6' })).toBe(true);
    expect(viewport.mock.calls).toEqual([['viewport.zoomIn']]);
    expect(send(surface, { key: 'c', metaKey: true })).toBe(true);
    expect(send(surface, { key: 'z', metaKey: true })).toBe(true);
    // The dialog is asked about these too, and refuses them there. The key is claimed either way.
    expect(send(surface, { key: 'n', metaKey: true })).toBe(true);
    expect(menu.mock.calls).toEqual([['edit.copy'], ['edit.undo'], ['file.new']]);
  });

  it('claims a tool’s key over the browser’s own, though the dialog has no such tool', () => {
    const { dialog, cpAction, send } = openEditor();
    // ⌘R reloads the page when nothing claims it.
    expect(send(surfaceOf(dialog), { key: 'r', metaKey: true })).toBe(true);
    expect(cpAction).toHaveBeenCalledWith('cp.action.continuous-symmetric-draw');
  });

  it('hands a key its view declines to the next scope, or to nobody', () => {
    const { dialog, viewport, menu, send } = openEditor();
    viewport.mockReturnValue(false);

    expect(send(surfaceOf(dialog), { key: 'Delete' })).toBe(true);
    expect(viewport).toHaveBeenCalledWith('viewport.delete');
    expect(menu).toHaveBeenCalledWith('edit.delete');
    // Enter with no solve to apply: the focused button's.
    expect(send(append(dialog, 'button'), { key: 'Enter' })).toBe(false);
  });

  it('follows the Oriedita layout and the keys the user moved', () => {
    const { dialog, cpAction, send } = openEditor();
    const surface = surfaceOf(dialog);

    send(surface, { key: 'm' }, { defaultsSource: 'ori-studio' });
    send(surface, { key: 'm' }, { defaultsSource: 'oriedita' });
    send(surface, { key: 'j' }, { overrides: { [LINE]: [{ key: 'j' }] } });
    expect(cpAction.mock.calls).toEqual([
      ['cp.action.symmetric-draw'],
      ['cp.action.line-type.mountain'],
      [LINE],
    ]);
  });

  it('takes a key wherever focus is, on a button and slipped out behind it too', () => {
    const { dialog, cpAction, send } = openEditor();
    expect(send(append(dialog, 'button'), { key: 'z' })).toBe(true);
    expect(send(append(document.body, 'button'), { key: 'z' })).toBe(true);
    expect(cpAction).toHaveBeenCalledTimes(2);
  });

  it('leaves a field its typing and its ⌘ keys, but for Save', () => {
    const { dialog, cpAction, menu, send } = openEditor();
    const field = append(dialog, 'input');

    for (const init of [
      { key: 'z' },
      { key: ' ' },
      { key: 'Delete' },
      { key: 'z', metaKey: true },
      { key: 'v', metaKey: true },
      { key: 'a', metaKey: true },
    ]) {
      expect(send(field, init), init.key).toBe(false);
    }
    expect(cpAction).not.toHaveBeenCalled();
    expect(menu).not.toHaveBeenCalled();
    expect(send(field, { key: 's', metaKey: true })).toBe(true);
    expect(menu.mock.calls).toEqual([['file.save']]);
  });

  it('keeps its keys with a sheet or a popover of its own open', () => {
    const { dialog, cpAction, menu, send } = openEditor();
    const sheet = openSheet(append(dialog, 'div'));
    keep(dialog, historyOf(1));

    expect(send(append(sheet, 'button'), { key: 'c' })).toBe(true);
    expect(send(surfaceOf(dialog), { key: 'z' })).toBe(true);
    expect(cpAction.mock.calls).toEqual([['cp.action.crease-toggle-mv'], [LINE]]);
    expect(send(sheet, { key: 'z', metaKey: true })).toBe(true);
    expect(menu.mock.calls).toEqual([['edit.undo']]);
    expect(runModalHistory('undo')).toBe(true);
    // Its field still types.
    expect(send(append(sheet, 'input'), { key: 'c' })).toBe(false);
  });

  it('gives a menu it opened every key but Undo and Redo', () => {
    const { dialog, cpAction, viewport, menu, send } = openEditor();
    append(dialog, 'button').setAttribute('aria-controls', 'canvas-menu');
    const canvasMenu = append(document.body, 'div');
    canvasMenu.setAttribute('role', 'menu');
    canvasMenu.id = 'canvas-menu';
    const row = append(canvasMenu, 'div');
    row.setAttribute('role', 'menuitem');

    for (const init of [
      { key: 'b', metaKey: true },
      { key: 'v', metaKey: true },
      { key: '0', metaKey: true },
      { key: 'z' },
      { key: 'Enter' },
    ]) {
      expect(send(row, init), init.key).toBe(false);
    }
    expect(send(row, undoKey)).toBe(true);
    expect(send(row, redoKey)).toBe(true);
    // From a submenu too, which the menu's own row opened.
    row.setAttribute('aria-controls', 'canvas-submenu');
    const submenu = append(document.body, 'div');
    submenu.setAttribute('role', 'menu');
    submenu.id = 'canvas-submenu';
    expect(send(submenu, undoKey)).toBe(true);
    expect(menu.mock.calls).toEqual([['edit.undo'], ['edit.redo'], ['edit.undo']]);
    expect(cpAction).not.toHaveBeenCalled();
    expect(viewport).not.toHaveBeenCalled();
  });

  it('gives up its keys to a dialog over it, a barrier opened inside it included', () => {
    const { dialog, cpAction, viewport, menu, send } = openEditor();
    for (const parent of [document.body, dialog]) {
      const over = openSheet(parent);
      over.setAttribute('data-shortcut-barrier', '');
      for (const init of [{ key: 'z' }, { key: '6' }, { key: 'c', metaKey: true }]) {
        expect(send(over, init), init.key).toBe(false);
        expect(send(surfaceOf(dialog), init), init.key).toBe(false);
      }
      over.remove();
    }
    for (const reached of [cpAction, viewport, menu]) expect(reached).not.toHaveBeenCalled();
    expect(send(surfaceOf(dialog), { key: 'z' })).toBe(true);
  });

  it('is a dialog like any other once it unregisters, which leaves a newer registration be', () => {
    const { dialog, cpAction, unregister, send } = openEditor();
    const newer = modalShortcuts({ cpAction: vi.fn() });
    const unregisterNewer = registerModalShortcuts(dialog, newer);

    unregister();
    expect(send(surfaceOf(dialog), { key: 'z' })).toBe(true);
    expect(newer.cpAction).toHaveBeenCalledWith(LINE);
    unregisterNewer();
    expect(send(surfaceOf(dialog), { key: 'z' })).toBe(false);
    expect(cpAction).not.toHaveBeenCalled();
  });

  describe('Space on a button', () => {
    /** A button of the canvas and one of the dialog's foot, with how focus arrives tracked as the app does. */
    function openWithButtons() {
      const editor = openEditor();
      cleanups.push(installFocusOriginTracker());
      const foot = append(editor.dialog, 'div');
      foot.setAttribute('data-dialog-verbs', '');
      return { ...editor, tool: append(editor.dialog, 'button'), verb: append(foot, 'button') };
    }
    const click = (button: HTMLElement) => {
      button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      button.focus();
    };
    const tabTo = (button: HTMLElement) => {
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      button.focus();
    };

    it('draws the grid line, as in Edit, however focus came to it', () => {
      const { tool, cpAction, send } = openWithButtons();
      click(tool);
      expect(send(tool, { key: ' ' })).toBe(true);
      tool.blur();
      tabTo(tool);
      expect(send(tool, { key: ' ' })).toBe(true);
      expect(cpAction.mock.calls).toEqual([[GRID_LINE], [GRID_LINE]]);
    });

    it('presses one of the dialog’s own verbs that Tab reached, and draws after a click on it', () => {
      const { verb, cpAction, send } = openWithButtons();
      tabTo(verb);
      expect(send(verb, { key: ' ' })).toBe(false);
      expect(cpAction).not.toHaveBeenCalled();
      // Only Space: any other tool's key is the tool's.
      expect(send(verb, { key: 'z' })).toBe(true);
      verb.blur();
      click(verb);
      expect(send(verb, { key: ' ' })).toBe(true);
      expect(cpAction.mock.calls).toEqual([[LINE], [GRID_LINE]]);
    });
  });
});
