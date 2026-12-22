// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EditingContext } from '../workspaces/editingContext';
import { registerModalHistory, registerModalShortcuts } from '../keyboard/dialogShortcuts';
import {
  registerCpActionShortcutExecutor,
  registerViewportShortcutExecutor,
} from '../keyboard/shortcutRuntime';
import type { ShortcutDefaultsSource, ShortcutOverrides } from '../keyboard/shortcuts';
import { modalShortcuts } from '../test/modalShortcuts';
import { handleAppKeyDown, installAppKeyboardListener } from './appKeyboard';
import { createSampleProject, type Selection } from './sampleProject';
import { selectEverything } from './selection';

function createActions(
  selection: Selection,
  options: {
    activeEditingContext?: EditingContext;
  } = {}
) {
  return {
    getActiveEditingContext: vi.fn(() => options.activeEditingContext ?? 'treemaker-tree'),
    getSelection: vi.fn(() => selection),
    handleMenuAction: vi.fn(),
    selectNone: vi.fn(),
  };
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

describe('app keyboard shortcuts', () => {
  it('clears the active selection on Escape', () => {
    const actions = createActions(selectEverything(createSampleProject()));
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(true);

    expect(event.defaultPrevented).toBe(true);
    expect(actions.selectNone).toHaveBeenCalledOnce();
  });

  it('ignores Escape when nothing is selected', () => {
    const actions = createActions({ kind: 'tree' });
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(false);

    expect(event.defaultPrevented).toBe(false);
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('keeps text input Escape available to the focused control', () => {
    const actions = createActions(selectEverything(createSampleProject()));
    const input = document.createElement('input');
    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    let handled = true;
    input.addEventListener('keydown', (keyboardEvent) => {
      handled = handleAppKeyDown(keyboardEvent, actions);
    });

    input.dispatchEvent(event);

    expect(handled).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('hands Escape to the crease-pattern viewport instead of a plain deselect', () => {
    // Deselecting is only the first rung of the CP ladder (hand tool, then
    // selection, then the active tool), and only the panel knows which applies —
    // so the app layer must not answer Escape itself in that context.
    // Claims whatever it is asked, as the real crease-pattern executor does for
    // Escape. A viewport that answers nothing declines and the chord moves on.
    const viewport = vi.fn(() => true);
    cleanups.push(registerViewportShortcutExecutor('crease-pattern', viewport));
    const actions = createActions(selectEverything(createSampleProject()), {
      activeEditingContext: 'crease-pattern',
    });
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(true);

    expect(event.defaultPrevented).toBe(true);
    expect(viewport).toHaveBeenCalledWith('viewport.cancel');
    expect(actions.selectNone).not.toHaveBeenCalled();
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
  });

  it('reaches the crease-pattern viewport with a toolbar button focused', () => {
    // The regression this replaces: Escape was scoped to the panel container and
    // skipped for any focused button, so it did nothing right after clicking a
    // tool in the rail or a control on a floating toolbar.
    // Claims whatever it is asked, as the real crease-pattern executor does for
    // Escape. A viewport that answers nothing declines and the chord moves on.
    const viewport = vi.fn(() => true);
    cleanups.push(registerViewportShortcutExecutor('crease-pattern', viewport));
    const actions = createActions({ kind: 'tree' }, { activeEditingContext: 'crease-pattern' });
    const button = document.body.appendChild(document.createElement('button'));
    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });

    Object.defineProperty(event, 'target', { value: button });
    expect(handleAppKeyDown(event, actions)).toBe(true);
    expect(viewport).toHaveBeenCalledWith('viewport.cancel');
    button.remove();
  });

  it('leaves Escape to a focused text editor rather than the viewport', () => {
    // Claims whatever it is asked, as the real crease-pattern executor does for
    // Escape. A viewport that answers nothing declines and the chord moves on.
    const viewport = vi.fn(() => true);
    cleanups.push(registerViewportShortcutExecutor('crease-pattern', viewport));
    const actions = createActions({ kind: 'tree' }, { activeEditingContext: 'crease-pattern' });
    const editor = document.body.appendChild(document.createElement('div'));
    // jsdom does not implement `isContentEditable`, which is what the dispatcher
    // reads; setting the `contentEditable` attribute alone leaves it undefined.
    Object.defineProperty(editor, 'isContentEditable', { value: true });
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    Object.defineProperty(event, 'target', { value: editor });
    expect(handleAppKeyDown(event, actions)).toBe(false);
    expect(viewport).not.toHaveBeenCalled();
    editor.remove();
  });

  it('preserves Select All routing through the shared command layer', () => {
    const actions = createActions({ kind: 'tree' });
    const event = new KeyboardEvent('keydown', {
      key: 'a',
      metaKey: true,
      cancelable: true,
    });

    expect(handleAppKeyDown(event, actions)).toBe(true);

    expect(event.defaultPrevented).toBe(true);
    expect(actions.handleMenuAction).toHaveBeenCalledWith('edit.selectAll');
  });

  it('routes global file, build, folded-preview, and CAMV shortcuts through the menu layer', () => {
    const actions = createActions({ kind: 'tree' });
    const shortcuts = [
      [new KeyboardEvent('keydown', { key: 's', metaKey: true, cancelable: true }), 'file.save'],
      [
        new KeyboardEvent('keydown', {
          key: 's',
          metaKey: true,
          shiftKey: true,
          cancelable: true,
        }),
        'file.saveAs',
      ],
      [new KeyboardEvent('keydown', { key: 'o', metaKey: true, cancelable: true }), 'file.open'],
      [new KeyboardEvent('keydown', { key: 'n', metaKey: true, cancelable: true }), 'file.new'],
      [new KeyboardEvent('keydown', { key: 'z', metaKey: true, cancelable: true }), 'edit.undo'],
      [
        new KeyboardEvent('keydown', {
          key: 'z',
          metaKey: true,
          shiftKey: true,
          cancelable: true,
        }),
        'edit.redo',
      ],
      [new KeyboardEvent('keydown', { key: 'b', metaKey: true, cancelable: true }), 'cp.build'],
      [
        new KeyboardEvent('keydown', {
          key: 'm',
          metaKey: true,
          shiftKey: true,
          cancelable: true,
        }),
        'cp.checkCamv',
      ],
    ] as const;

    for (const [event, command] of shortcuts) {
      expect(handleAppKeyDown(event, actions)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(actions.handleMenuAction).toHaveBeenLastCalledWith(command);
    }
  });

  it('acts on nothing while a command dialog is open', () => {
    // The dialog is modal: Delete behind "Discard unsaved changes?" must not
    // delete, and Escape belongs to the dialog's own listener.
    const actions = {
      ...createActions(selectEverything(createSampleProject())),
      isCommandDialogOpen: () => true,
    };
    for (const key of ['Delete', 'Escape', 'ArrowLeft']) {
      const event = new KeyboardEvent('keydown', { key, cancelable: true });
      expect(handleAppKeyDown(event, actions), key).toBe(false);
      expect(event.defaultPrevented, key).toBe(false);
    }
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('acts on nothing behind a dialog that owns every key, though the key was aimed outside it', () => {
    // The References browser over a Diagram step: focus slipped out to the
    // page behind must not let Delete remove the step the browser fills.
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('data-shortcut-barrier', '');
    document.body.append(dialog);
    cleanups.push(() => dialog.remove());
    const outside = document.createElement('button');
    document.body.append(outside);
    cleanups.push(() => outside.remove());
    const actions = createActions(selectEverything(createSampleProject()));
    for (const init of [
      { key: 'Delete' },
      { key: 'Backspace' },
      { key: 'Escape' },
      { key: 'z', metaKey: true },
    ]) {
      const event = new KeyboardEvent('keydown', { ...init, cancelable: true, bubbles: true });
      Object.defineProperty(event, 'target', { value: outside });
      expect(handleAppKeyDown(event, actions), init.key).toBe(false);
      expect(event.defaultPrevented, init.key).toBe(false);
    }
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('routes Delete through the menu layer so CP mode can delete selected lines', () => {
    const actions = createActions({ kind: 'tree' });
    const event = new KeyboardEvent('keydown', { key: 'Delete', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(true);

    expect(actions.handleMenuAction).toHaveBeenCalledWith('edit.delete');
  });

  it('routes Backspace through the menu layer as a Delete alias', () => {
    const actions = createActions({ kind: 'tree' });
    const event = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(true);

    expect(actions.handleMenuAction).toHaveBeenCalledWith('edit.delete');
  });

  it('honors user shortcut overrides', () => {
    const actions = {
      ...createActions({ kind: 'tree' }),
      getShortcutOverrides: vi.fn(() => ({
        'file.save': [{ primary: true, alt: true, key: 's' }],
      })),
    };
    const original = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      cancelable: true,
    });
    const rebound = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      altKey: true,
      cancelable: true,
    });

    expect(handleAppKeyDown(original, actions)).toBe(false);
    expect(handleAppKeyDown(rebound, actions)).toBe(true);

    expect(actions.handleMenuAction).toHaveBeenCalledWith('file.save');
  });

  it('captures app shortcuts before focused controls can stop propagation', () => {
    const actions = createActions({ kind: 'tree' });
    const target = document.createElement('button');
    document.body.append(target);
    target.addEventListener('keydown', (event) => event.stopPropagation());
    const uninstall = installAppKeyboardListener(actions);

    try {
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'z',
          metaKey: true,
          bubbles: true,
          cancelable: true,
        })
      );

      expect(actions.handleMenuAction).toHaveBeenCalledWith('edit.undo');
    } finally {
      uninstall();
      target.remove();
    }
  });

  it('lets window capture handlers preempt app shortcuts for modal capture flows', () => {
    const actions = createActions({ kind: 'tree' });
    const target = document.createElement('button');
    document.body.append(target);
    const stopAtWindow = (event: KeyboardEvent) => event.stopPropagation();
    window.addEventListener('keydown', stopAtWindow, true);
    const uninstall = installAppKeyboardListener(actions);

    try {
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'z',
          metaKey: true,
          bubbles: true,
          cancelable: true,
        })
      );

      expect(actions.handleMenuAction).not.toHaveBeenCalled();
    } finally {
      uninstall();
      window.removeEventListener('keydown', stopAtWindow, true);
      target.remove();
    }
  });
});

/**
 * Who gets asked about Escape first.
 *
 * This used to be: the project-selection deselect, for every context except the
 * one named in an `!== 'crease-pattern'` test — with the shortcut runtime asked
 * only afterwards. A surface with a selection of its own therefore had Escape
 * eaten here, where the *project* selection was empty, so it did nothing at all
 * and the surface's own `viewport.cancel` was never reached. That is what "Escape
 * should deselect the node in explori" was.
 *
 * The runtime goes first now, and the workspace deselect is the fallback for
 * whatever nothing claimed. Both halves are asserted, because the fix is only
 * right if it did not simply swap which one is broken.
 */
describe('app keyboard — Escape reaches the surface that owns it', () => {
  function withViewportExecutor(surface: 'tree', onCancel: () => void) {
    const cleanup = registerViewportShortcutExecutor(surface, (id) => {
      if (id !== 'viewport.cancel') return false;
      onCancel();
      return true;
    });
    cleanups.push(cleanup);
  }

  it('hands Escape to the viewport surface, not the project deselect', () => {
    const onCancel = vi.fn();
    withViewportExecutor('tree', onCancel);
    // A project selection is present, which is what the old branch keyed on.
    const actions = createActions(selectEverything(createSampleProject()), {
      activeEditingContext: 'explori-tree',
    });
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(true);
    expect(onCancel).toHaveBeenCalledOnce();
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('still falls back to the project deselect when nothing claims it', () => {
    const actions = createActions(selectEverything(createSampleProject()), {
      activeEditingContext: 'explori-tree',
    });
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(true);
    expect(actions.selectNone).toHaveBeenCalledOnce();
  });
});

/**
 * An open layer owns the keys aimed at it.
 *
 * Radix's Escape listener is capture-phase on the document, like the app's, but
 * it is registered when the layer opens — after the app's — and it stands down
 * once the chord is `defaultPrevented`. So with a canvas object selected, Escape
 * on its context menu ran `viewport.cancel` (the object deselected, the inline
 * simulation window blurred) and the menu stayed open. The runtime has to
 * decline the chord before the layer sees it.
 */
describe('app keyboard — an open layer owns the keys aimed at it', () => {
  /** A crease-pattern surface that claims every viewport verb, as the real one does for Escape. */
  function claimingViewport() {
    const viewport = vi.fn(() => true);
    cleanups.push(registerViewportShortcutExecutor('crease-pattern', viewport));
    return viewport;
  }

  function withObjectSelected() {
    return createActions(selectEverything(createSampleProject()), {
      activeEditingContext: 'crease-pattern',
    });
  }

  /** What Radix mounts for an open dropdown or context menu: a `role="menu"` inside the popper wrapper. */
  function mountMenu() {
    const wrapper = document.body.appendChild(document.createElement('div'));
    wrapper.setAttribute('data-radix-popper-content-wrapper', '');
    const menu = wrapper.appendChild(document.createElement('div'));
    menu.setAttribute('role', 'menu');
    menu.tabIndex = -1;
    const item = menu.appendChild(document.createElement('div'));
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    cleanups.push(() => wrapper.remove());
    return { menu, item };
  }

  /** What Radix mounts for an open Select: a listbox in the popper wrapper, no `role="menu"` anywhere. */
  function mountListbox() {
    const wrapper = document.body.appendChild(document.createElement('div'));
    wrapper.setAttribute('data-radix-popper-content-wrapper', '');
    const listbox = wrapper.appendChild(document.createElement('div'));
    listbox.setAttribute('role', 'listbox');
    const option = listbox.appendChild(document.createElement('div'));
    option.setAttribute('role', 'option');
    option.tabIndex = -1;
    cleanups.push(() => wrapper.remove());
    return option;
  }

  function keyOn(target: EventTarget, init: KeyboardEventInit) {
    const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
    Object.defineProperty(event, 'target', { value: target });
    return event;
  }

  it('lets the layer dismiss on Escape with a canvas object selected', () => {
    const viewport = claimingViewport();
    const actions = withObjectSelected();
    const { menu } = mountMenu();
    cleanups.push(installAppKeyboardListener(actions));
    // Radix's `DismissableLayer`: registered after the app's listener because
    // the layer mounted later, and silent once someone upstream claimed the key.
    const dismiss = vi.fn();
    const layer = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) dismiss();
    };
    document.addEventListener('keydown', layer, true);
    cleanups.push(() => document.removeEventListener('keydown', layer, true));

    // Focus sits on the menu itself right after a right-click opens it.
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );

    expect(dismiss).toHaveBeenCalledOnce();
    expect(viewport).not.toHaveBeenCalled();
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('declines Escape on a menu item without preventing it', () => {
    const viewport = claimingViewport();
    const actions = withObjectSelected();
    const { item } = mountMenu();
    const event = keyOn(item, { key: 'Escape' });

    expect(handleAppKeyDown(event, actions)).toBe(false);

    expect(event.defaultPrevented).toBe(false);
    expect(viewport).not.toHaveBeenCalled();
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('declines Escape on an open Select the same way', () => {
    // No `role="menu"` in this tree — the popper wrapper is what reaches it.
    const viewport = claimingViewport();
    const actions = withObjectSelected();
    const event = keyOn(mountListbox(), { key: 'Escape' });

    expect(handleAppKeyDown(event, actions)).toBe(false);

    expect(event.defaultPrevented).toBe(false);
    expect(viewport).not.toHaveBeenCalled();
  });

  it('still cancels on the canvas while a layer is open elsewhere', () => {
    // The predicate reads the key's target, not the document. A global "is any
    // layer open" would also stand down for a tooltip — a popper layer that
    // holds no focus — so Escape would stop deselecting whenever the pointer
    // happened to rest on a toolbar button.
    const viewport = claimingViewport();
    const actions = withObjectSelected();
    mountMenu();
    const canvas = document.body.appendChild(document.createElement('div'));
    canvas.tabIndex = 0;
    cleanups.push(() => canvas.remove());
    const event = keyOn(canvas, { key: 'Escape' });

    expect(handleAppKeyDown(event, actions)).toBe(true);

    expect(event.defaultPrevented).toBe(true);
    expect(viewport).toHaveBeenCalledWith('viewport.cancel');
  });

  it('leaves the rest of the keys to the menu as well', () => {
    // A menu owns its keys the way an input does, not only Escape: Delete on a
    // row must not delete the object the menu is about, and a letter is the
    // menu's typeahead, not a tool.
    const viewport = claimingViewport();
    const cpAction = vi.fn();
    cleanups.push(registerCpActionShortcutExecutor(cpAction));
    const actions = withObjectSelected();
    const { item } = mountMenu();

    for (const event of [keyOn(item, { key: 'Delete' }), keyOn(item, { key: 'm' })]) {
      expect(handleAppKeyDown(event, actions)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    }

    expect(viewport).not.toHaveBeenCalled();
    expect(cpAction).not.toHaveBeenCalled();
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
  });
});

/**
 * A barrier dialog that keeps a history of its own (`registerModalHistory`),
 * through the app's one capture listener: no listener of the dialog's own.
 */
describe('app keyboard — a dialog with a history of its own', () => {
  function openDialog(): HTMLElement {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('data-shortcut-barrier', '');
    const surface = dialog.appendChild(document.createElement('div'));
    surface.setAttribute('role', 'document');
    surface.tabIndex = -1;
    document.body.append(dialog);
    cleanups.push(() => dialog.remove());
    return dialog;
  }

  function withHistory(dialog: HTMLElement): void {
    cleanups.push(
      registerModalHistory(dialog, {
        undo: vi.fn(),
        redo: vi.fn(),
        canUndo: () => true,
        canRedo: () => true,
      })
    );
  }

  function listen(overrides?: ShortcutOverrides) {
    const actions = {
      ...createActions(selectEverything(createSampleProject()), {
        activeEditingContext: 'crease-pattern',
      }),
      getShortcutOverrides: () => overrides ?? {},
    };
    cleanups.push(installAppKeyboardListener(actions));
    return actions;
  }

  function press(target: HTMLElement, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  const surfaceOf = (dialog: HTMLElement) =>
    dialog.querySelector('[role="document"]') as HTMLElement;

  it('sends ⌘Z and ⇧⌘Z from inside it to the menus’ Undo and Redo, and nothing else', () => {
    const dialog = openDialog();
    withHistory(dialog);
    const actions = listen();

    expect(press(surfaceOf(dialog), { key: 'z', metaKey: true }).defaultPrevented).toBe(true);
    expect(
      press(surfaceOf(dialog), { key: 'Z', metaKey: true, shiftKey: true }).defaultPrevented
    ).toBe(true);
    for (const init of [{ key: 'Delete' }, { key: 'Escape' }, { key: 's', metaKey: true }]) {
      expect(press(surfaceOf(dialog), init).defaultPrevented, init.key).toBe(false);
    }
    expect(actions.handleMenuAction.mock.calls).toEqual([['edit.undo'], ['edit.redo']]);
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('follows a chord the user added to Undo', () => {
    const dialog = openDialog();
    withHistory(dialog);
    const actions = listen({ 'edit.undo': [{ primary: true, alt: true, key: 'z' }] });

    expect(
      press(surfaceOf(dialog), { key: 'z', metaKey: true, altKey: true }).defaultPrevented
    ).toBe(true);
    expect(actions.handleMenuAction).toHaveBeenCalledWith('edit.undo');
  });

  it('leaves a text field inside it its own undo', () => {
    const dialog = openDialog();
    withHistory(dialog);
    const actions = listen();
    const field = dialog.appendChild(document.createElement('input'));
    field.focus();

    expect(press(field, { key: 'z', metaKey: true }).defaultPrevented).toBe(false);
    expect(press(field, { key: 'Z', metaKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
  });

  it('gives ⌘Z to nothing while a dialog with no history is open over it', () => {
    const dialog = openDialog();
    withHistory(dialog);
    const over = openDialog();
    const actions = listen();

    expect(press(surfaceOf(over), { key: 'z', metaKey: true }).defaultPrevented).toBe(false);
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
  });

  it('gives one that edits a crease pattern Edit’s keys, and the crease pattern behind it none', () => {
    const behind = vi.fn(() => true);
    cleanups.push(registerCpActionShortcutExecutor(behind));
    cleanups.push(registerViewportShortcutExecutor('crease-pattern', behind));
    const dialog = openDialog();
    const shortcuts = { cpAction: vi.fn(), viewport: vi.fn(() => true) };
    cleanups.push(registerModalShortcuts(dialog, modalShortcuts(shortcuts)));
    const field = dialog.appendChild(document.createElement('input'));
    const actions = listen();

    press(surfaceOf(dialog), { key: 'z' });
    press(document.body, { key: '6' });
    press(field, { key: 's', metaKey: true });
    expect(press(field, { key: 'z' }).defaultPrevented).toBe(false);

    expect(shortcuts.cpAction.mock.calls).toEqual([['cp.action.draw-crease']]);
    expect(shortcuts.viewport.mock.calls).toEqual([['viewport.zoomIn']]);
    expect(actions.handleMenuAction.mock.calls).toEqual([['file.save']]);
    expect(behind).not.toHaveBeenCalled();
  });

  it('leaves the workspace its keys once the dialog is gone', () => {
    const dialog = openDialog();
    withHistory(dialog);
    dialog.remove();
    const actions = listen();

    expect(press(document.body, { key: 'z', metaKey: true }).defaultPrevented).toBe(true);
    expect(press(document.body, { key: 'Delete' }).defaultPrevented).toBe(true);
    expect(actions.handleMenuAction.mock.calls).toEqual([['edit.undo'], ['edit.delete']]);
  });
});

describe('the defaults source reaches a real keypress', () => {
  // The one path a keypress actually takes. Everything else — the Settings list,
  // the "Default" column, the native menu — reads the source through its own
  // call, so all of them can be right while this one is wrong, and the toggle
  // then looks like it worked and changes nothing you can press.
  function pressM(defaultsSource: ShortcutDefaultsSource | undefined) {
    const fired: string[] = [];
    cleanups.push(registerCpActionShortcutExecutor((id) => fired.push(id)));
    const actions = {
      ...createActions(selectEverything(createSampleProject()), {
        activeEditingContext: 'crease-pattern',
      }),
      getShortcutDefaultsSource: () => defaultsSource,
    } as Parameters<typeof handleAppKeyDown>[1];
    handleAppKeyDown(new KeyboardEvent('keydown', { key: 'm', cancelable: true }), actions);
    return fired;
  }

  it('fires Mirror Line on the Ori Studio layout', () => {
    expect(pressM('ori-studio')).toEqual(['cp.action.symmetric-draw']);
  });

  it('fires Mountain on the Oriedita layout', () => {
    expect(pressM('oriedita')).toEqual(['cp.action.line-type.mountain']);
  });

  it('treats an absent source as Ori Studio', () => {
    expect(pressM(undefined)).toEqual(['cp.action.symmetric-draw']);
  });
});

/**
 * The reader owns the keyboard on a site page.
 *
 * `edit.copy` is a registered chord and a paragraph is not an editing target, so the
 * runtime claimed ⌘C on `/faq/` and `preventDefault`ed it — text selected but would not
 * copy, because the browser's own copy never ran (measured 2026-09-22: no `copy` event
 * fired at all). Every other chord was swallowed there too, with no workspace mounted to
 * act on any of them.
 */
describe('on a site page', () => {
  const copyChord = () =>
    new KeyboardEvent('keydown', { key: 'c', metaKey: true, cancelable: true });

  it('claims nothing, so the browser’s own copy runs', () => {
    const actions = {
      ...createActions(selectEverything(createSampleProject())),
      isReadingSitePage: () => true,
    };
    const event = copyChord();

    expect(handleAppKeyDown(event, actions)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('does not even take Escape, which has no selection to clear there', () => {
    const actions = {
      ...createActions(selectEverything(createSampleProject())),
      isReadingSitePage: () => true,
    };
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(false);
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('still claims Escape in a workspace, which is the case it exists for', () => {
    const actions = {
      ...createActions(selectEverything(createSampleProject())),
      isReadingSitePage: () => false,
    };
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });

    expect(handleAppKeyDown(event, actions)).toBe(true);
    expect(actions.selectNone).toHaveBeenCalledOnce();
  });
});

/**
 * A form control keeps the keys it uses, but ⌘S is not one of them. Left
 * unclaimed, the browser answers it with Save Page As: a "save as a new file"
 * dialog over the app. Simulate's fold slider is where that was hit, because it
 * keeps focus after a drag, while Edit, focused on its canvas, saved the file.
 *
 * Through the installed listener and a focused element, the way a real keypress
 * arrives: the earlier checks dispatched on the document and never met a control.
 */
describe('in a focused form control', () => {
  const controls: Array<[string, () => HTMLElement]> = [
    ['a range slider', () => Object.assign(document.createElement('input'), { type: 'range' })],
    ['a number field', () => Object.assign(document.createElement('input'), { type: 'number' })],
    ['a text field', () => document.createElement('input')],
    ['a textarea', () => document.createElement('textarea')],
    ['a select', () => document.createElement('select')],
  ];

  function focusIn(
    control: HTMLElement,
    overrides?: ShortcutOverrides,
    activeEditingContext: EditingContext = 'simulate'
  ) {
    const actions = {
      ...createActions(selectEverything(createSampleProject()), { activeEditingContext }),
      getShortcutOverrides: () => overrides ?? {},
    };
    cleanups.push(installAppKeyboardListener(actions));
    document.body.append(control);
    cleanups.push(() => control.remove());
    control.focus();
    return actions;
  }

  function press(control: HTMLElement, init: KeyboardEventInit) {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    control.dispatchEvent(event);
    return event;
  }

  for (const [name, make] of controls) {
    it(`saves on ⌘S and saves as on ⌘⇧S from ${name}`, () => {
      const control = make();
      const actions = focusIn(control);

      expect(press(control, { key: 's', metaKey: true }).defaultPrevented).toBe(true);
      expect(press(control, { key: 'S', metaKey: true, shiftKey: true }).defaultPrevented).toBe(
        true
      );
      expect(actions.handleMenuAction.mock.calls).toEqual([['file.save'], ['file.saveAs']]);
    });
  }

  it('leaves a text field the keys it types and edits with', () => {
    const control = document.createElement('input');
    const actions = focusIn(control);

    for (const init of [
      { key: 's' },
      { key: 'Escape' },
      { key: 'a', metaKey: true },
      { key: 'c', metaKey: true },
      { key: 'v', metaKey: true },
      { key: 'x', metaKey: true },
      { key: 'z', metaKey: true },
      { key: 'z', metaKey: true, shiftKey: true },
    ]) {
      expect(press(control, init).defaultPrevented, JSON.stringify(init)).toBe(false);
    }
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
    expect(actions.selectNone).not.toHaveBeenCalled();
  });

  it('leaves a slider its arrows', () => {
    const control = Object.assign(document.createElement('input'), { type: 'range' });
    const actions = focusIn(control);

    for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
      expect(press(control, { key }).defaultPrevented, key).toBe(false);
    }
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
  });

  // A slider keeps focus after its drag, so ⌘Z there undid nothing: Pose's
  // spread sliders on #436 (Zach, 2026-10-14). It has no text to undo.
  for (const type of ['range', 'checkbox', 'radio']) {
    it(`undoes on ⌘Z and redoes on ⌘⇧Z from a focused ${type} input, which types nothing`, () => {
      const control = Object.assign(document.createElement('input'), { type });
      const actions = focusIn(control, undefined, 'diagram');

      expect(press(control, { key: 'z', metaKey: true }).defaultPrevented).toBe(true);
      expect(press(control, { key: 'Z', metaKey: true, shiftKey: true }).defaultPrevented).toBe(
        true
      );
      expect(press(control, { key: 'z', ctrlKey: true }).defaultPrevented).toBe(true);
      expect(actions.handleMenuAction.mock.calls).toEqual([
        ['edit.undo'],
        ['edit.redo'],
        ['edit.undo'],
      ]);
    });
  }

  it('still types a letter that Save was rebound to', () => {
    const control = document.createElement('input');
    const actions = focusIn(control, { 'file.save': [{ key: 'q' }] });

    expect(press(control, { key: 'q' }).defaultPrevented).toBe(false);
    expect(actions.handleMenuAction).not.toHaveBeenCalled();
  });
});
