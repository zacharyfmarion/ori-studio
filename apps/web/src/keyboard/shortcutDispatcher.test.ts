// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handleShortcutKeyDown,
  isOpenLayerTarget,
  isShortcutBarrierTarget,
  usesEscape,
} from './shortcutDispatcher';
import { SHORTCUT_DEFINITIONS } from './shortcuts';

describe('shortcut dispatcher', () => {
  it.each([
    [' ', 'diagram.toolLine'],
    ['t', 'diagram.toolLabel'],
  ] as const)('routes %s through Diagram shortcuts while leaving text fields alone', (key, id) => {
    const diagram = vi.fn(() => true);
    const press = () => new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    const options: Parameters<typeof handleShortcutKeyDown>[1] = {
      scopeStack: ['diagram', 'viewport', 'global'],
      executors: { diagram },
    };
    expect(handleShortcutKeyDown(press(), options)).toBe(true);
    expect(diagram).toHaveBeenCalledWith(id);
    diagram.mockClear();
    const input = document.createElement('input');
    document.body.append(input);
    const event = press();
    input.dispatchEvent(event);
    expect(handleShortcutKeyDown(event, options)).toBe(false);
    expect(diagram).not.toHaveBeenCalled();
    input.remove();
  });

  it('lets Escape out of a slider, a checkbox and a radio, which do nothing with it, and keeps their other keys and a field’s Escape', () => {
    const viewport = vi.fn(() => true);
    const fold = vi.fn(() => true);
    const options: Parameters<typeof handleShortcutKeyDown>[1] = {
      scopeStack: ['fold', 'viewport', 'global'],
      executors: { viewport, fold },
    };
    const pressOn = (target: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      return event;
    };
    for (const type of ['range', 'checkbox', 'radio']) {
      const control = Object.assign(document.createElement('input'), { type });
      document.body.append(control);
      const escape = pressOn(control, 'Escape');
      expect(handleShortcutKeyDown(escape, options)).toBe(true);
      expect(viewport).toHaveBeenLastCalledWith('viewport.cancel');
      expect(escape.defaultPrevented).toBe(true);
      viewport.mockClear();
      // Its own keys stay its own: the arrows, Enter, and Escape with a modifier.
      for (const [key, init] of [
        ['ArrowRight', {}],
        ['Enter', {}],
        ['a', {}],
        ['Escape', { shiftKey: true }],
      ] as const) {
        expect(handleShortcutKeyDown(pressOn(control, key, init), options)).toBe(false);
      }
      expect(viewport).not.toHaveBeenCalled();
      expect(fold).not.toHaveBeenCalled();
      control.remove();
    }
    // A field uses Escape: it keeps it.
    for (const field of [document.createElement('input'), document.createElement('textarea')]) {
      document.body.append(field);
      expect(handleShortcutKeyDown(pressOn(field, 'Escape'), options)).toBe(false);
      field.remove();
    }
    expect(viewport).not.toHaveBeenCalled();
  });

  it('runs scoped CP shortcuts before global shortcuts', () => {
    const cpAction = vi.fn();
    const menu = vi.fn();
    const event = new KeyboardEvent('keydown', {
      key: 'b',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });

    expect(
      handleShortcutKeyDown(event, {
        scopeStack: ['crease-pattern', 'global'],
        executors: { cpAction, menu },
      })
    ).toBe(true);

    expect(cpAction).toHaveBeenCalledWith('cp.action.inward');
    expect(menu).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it('runs nothing for ⌘ or Ctrl pressed alone, held or repeating: Annotate’s free placement holds it mid-drag', () => {
    const diagram = vi.fn().mockReturnValue(true);
    const viewport = vi.fn().mockReturnValue(true);
    const menu = vi.fn();
    for (const init of [
      { key: 'Meta', metaKey: true },
      { key: 'Control', ctrlKey: true },
      { key: 'Meta', metaKey: true, repeat: true },
    ]) {
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      expect(
        handleShortcutKeyDown(event, {
          scopeStack: ['diagram-path', 'diagram', 'viewport', 'global'],
          executors: { diagram, viewport, menu },
        })
      ).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(diagram).not.toHaveBeenCalled();
    expect(viewport).not.toHaveBeenCalled();
    expect(menu).not.toHaveBeenCalled();
  });

  // The reason `viewport.delete` can share Delete with `edit.delete`: the
  // viewport is asked first and answers whether it owns this particular press.
  describe('viewport decline', () => {
    function pressDelete() {
      return new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
    }

    it('falls through to the global scope when the viewport declines', () => {
      const viewport = vi.fn().mockReturnValue(false);
      const menu = vi.fn();
      const event = pressDelete();

      expect(
        handleShortcutKeyDown(event, {
          scopeStack: ['viewport', 'global'],
          executors: { viewport, menu },
        })
      ).toBe(true);

      expect(viewport).toHaveBeenCalledWith('viewport.delete');
      expect(menu).toHaveBeenCalledWith('edit.delete');
    });

    it('stops at the viewport when it claims the chord', () => {
      const viewport = vi.fn().mockReturnValue(true);
      const menu = vi.fn();

      handleShortcutKeyDown(pressDelete(), {
        scopeStack: ['viewport', 'global'],
        executors: { viewport, menu },
      });

      expect(viewport).toHaveBeenCalledWith('viewport.delete');
      expect(menu).not.toHaveBeenCalled();
    });

    // This used to assert the opposite -- a void return was read as a claim, so
    // that executors predating the decline protocol "were unaffected". They were
    // not: the BP and design viewports implement only the camera verbs, so
    // `viewport.delete` fell out of their switch, returned `undefined`, and ate
    // the press. Delete did nothing at all on those canvases. Only an explicit
    // claim counts now, and the executor type is a required boolean so the gap
    // is a compile error rather than a dead key.
    it('treats a void return as a decline, not a silent claim', () => {
      const viewport = vi.fn().mockReturnValue(undefined);
      const menu = vi.fn();

      handleShortcutKeyDown(pressDelete(), {
        scopeStack: ['viewport', 'global'],
        executors: { viewport, menu },
      });

      expect(menu).toHaveBeenCalledWith('edit.delete');
    });
  });

  it('skips disabled shortcuts', () => {
    const cpAction = vi.fn();
    // `a` is the mountain line type; clearing its override leaves the key unbound.
    const event = new KeyboardEvent('keydown', {
      key: 'a',
      bubbles: true,
      cancelable: true,
    });

    expect(
      handleShortcutKeyDown(event, {
        scopeStack: ['crease-pattern'],
        overrides: { 'cp.action.line-type.mountain': null },
        executors: { cpAction },
      })
    ).toBe(false);

    expect(cpAction).not.toHaveBeenCalled();
  });
});

describe('defaults source', () => {
  // The switch has to reach the dispatcher, not just the settings list: the
  // failure it guards against is a toggle that renames the keys on screen while
  // the ones that actually fire stay put. So these press a real key and check
  // which action ran, rather than asking the resolver what it would say.
  function press(key: string) {
    return new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  }

  it.each([
    // Ori Studio puts Mirror Line on M and Auxiliary on F; upstream puts
    // Mountain on M and Fold on F.
    ['m', 'cp.action.symmetric-draw', 'cp.action.line-type.mountain'],
    ['f', 'cp.action.line-type.auxiliary', 'cp.action.folding-estimate'],
    ['l', undefined, 'cp.action.line-type.edge'],
  ])('sends %s to %s by default and %s under Oriedita', (key, oriStudio, oriedita) => {
    const ours = vi.fn();
    handleShortcutKeyDown(press(key), {
      scopeStack: ['crease-pattern'],
      executors: { cpAction: ours },
    });
    // L is unbound here and Edge upstream, so one row also covers a key the
    // switch hands out rather than moves.
    if (oriStudio) expect(ours).toHaveBeenCalledWith(oriStudio);
    else expect(ours).not.toHaveBeenCalled();

    const theirs = vi.fn();
    handleShortcutKeyDown(press(key), {
      scopeStack: ['crease-pattern'],
      defaultsSource: 'oriedita',
      executors: { cpAction: theirs },
    });
    expect(theirs).toHaveBeenCalledWith(oriedita);
  });

  it('leaves an overridden binding alone when the source changes', () => {
    // Overrides are the user's own choice and survive the switch, so J stays on
    // Valley whichever layout sits underneath it.
    const overrides = { 'cp.action.line-type.valley': [{ key: 'j' }] };
    for (const defaultsSource of ['ori-studio', 'oriedita'] as const) {
      const cpAction = vi.fn();
      handleShortcutKeyDown(press('j'), {
        scopeStack: ['crease-pattern'],
        overrides,
        defaultsSource,
        executors: { cpAction },
      });
      expect(cpAction).toHaveBeenCalledWith('cp.action.line-type.valley');
    }
  });
});

describe('simulator scope', () => {
  // A focused simulation and the crease-pattern tools want the same keys. The
  // scope stack is what arbitrates: `simulator` sits ahead of `crease-pattern`,
  // and is only present while a simulation actually holds the keyboard.
  const scopedStack = ['simulator', 'viewport', 'crease-pattern', 'global'] as const;
  const editStack = ['viewport', 'crease-pattern', 'global'] as const;

  function press(key: string, opts: Partial<KeyboardEventInit> = {}) {
    return new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts });
  }

  it.each([
    ['f', 'simulator.toggleFaces'],
    ['c', 'simulator.toggleCreases'],
    ['r', 'simulator.replay'],
    ['l', 'simulator.toggleLighting'],
    [' ', 'simulator.playPause'],
  ])('routes %s to the simulation while it is focused', (key, expected) => {
    const simulator = vi.fn(() => true);
    const cpAction = vi.fn();

    expect(
      handleShortcutKeyDown(press(key), {
        scopeStack: [...scopedStack],
        executors: { simulator, cpAction },
      })
    ).toBe(true);

    expect(simulator).toHaveBeenCalledWith(expected);
    expect(cpAction).not.toHaveBeenCalled();
  });

  /** What the crease-pattern scope binds a bare key to, per the live registry. */
  function cpActionFor(key: string): string | undefined {
    return SHORTCUT_DEFINITIONS.find(
      (definition) =>
        definition.scope === 'crease-pattern' &&
        definition.defaultChords.some(
          (chord) => chord.key === key && !chord.primary && !chord.shift && !chord.alt
        )
    )?.id;
  }

  it.each([' ', 'f', 'c', 'r'])(
    'leaves %s to the crease-pattern tool when no simulation is focused',
    (key) => {
      const cpAction = vi.fn();
      // Chords normalize the space bar to the name, not the character.
      const expected = cpActionFor(key === ' ' ? 'space' : key);
      expect(expected, `${key} should still be a CP binding`).toBeDefined();

      handleShortcutKeyDown(press(key), {
        scopeStack: [...editStack],
        executors: { cpAction },
      });

      expect(cpAction).toHaveBeenCalledWith(expected);
    }
  );

  it('falls through when the simulator scope is present but nothing claimed it', () => {
    const cpAction = vi.fn();

    // The scope can outlive its executor for a frame. Falling through means the
    // CP tools merely stop being shadowed, rather than going dead.
    handleShortcutKeyDown(press('f'), {
      scopeStack: [...scopedStack],
      executors: { cpAction },
    });

    expect(cpAction).toHaveBeenCalledWith(cpActionFor('f'));
  });

  // The simulator's tool verbs share Escape with `viewport.cancel`, and an inline
  // window on the Edit canvas has no tools to exit.
  describe('decline', () => {
    it('hands a declined chord to the next scope', () => {
      const simulator = vi.fn(() => false);
      const viewport = vi.fn(() => true);
      const event = press('Escape');

      expect(
        handleShortcutKeyDown(event, {
          scopeStack: [...scopedStack],
          executors: { simulator, viewport },
        })
      ).toBe(true);

      expect(simulator).toHaveBeenCalledWith('simulator.tool.exit');
      expect(viewport).toHaveBeenCalledWith('viewport.cancel');
      expect(event.defaultPrevented).toBe(true);
    });

    it('keeps a claimed chord from the scopes beneath', () => {
      const simulator = vi.fn(() => true);
      const viewport = vi.fn(() => true);

      handleShortcutKeyDown(press('Escape'), {
        scopeStack: [...scopedStack],
        executors: { simulator, viewport },
      });

      expect(viewport).not.toHaveBeenCalled();
    });

    it('treats anything but an explicit claim as a decline', () => {
      // The executor contract is a boolean; an untyped one returning nothing
      // must fail to handle a chord rather than silently eat it.
      const simulator = vi.fn(() => undefined as unknown as boolean);
      const viewport = vi.fn(() => true);

      handleShortcutKeyDown(press('Escape'), {
        scopeStack: [...scopedStack],
        executors: { simulator, viewport },
      });

      expect(viewport).toHaveBeenCalledWith('viewport.cancel');
    });

    it('leaves an unclaimed tool letter unhandled, so the page keeps it', () => {
      // Nothing beneath the simulator binds O or P, so a decline is a no-op that
      // must not preventDefault a key no one used.
      const simulator = vi.fn(() => false);
      const event = press('p');

      expect(
        handleShortcutKeyDown(event, {
          scopeStack: [...scopedStack],
          executors: { simulator },
        })
      ).toBe(false);
      expect(simulator).toHaveBeenCalledWith('simulator.tool.pin');
      expect(event.defaultPrevented).toBe(false);
    });
  });
});

describe('what uses Escape itself', () => {
  function input(type: string, value = ''): HTMLInputElement {
    const field = document.createElement('input');
    field.type = type;
    field.value = value;
    return field;
  }

  it('is a field that takes typing, and no slider or checkbox', () => {
    const typed = [input('text'), input('number'), document.createElement('textarea')];
    expect(typed.map(usesEscape)).toEqual([true, true, true]);
    expect([input('range'), input('checkbox')].map(usesEscape)).toEqual([false, false]);
  });

  it('is a search field only while it has something to clear', () => {
    expect(usesEscape(input('search', 'fold'))).toBe(true);
    expect(usesEscape(input('search'))).toBe(false);
  });
});

describe('an open layer owns its keys', () => {
  function mount(html: string) {
    const host = document.body.appendChild(document.createElement('div'));
    host.innerHTML = html;
    return host;
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('reads the ancestry of the target, not the document', () => {
    const host = mount(
      '<div role="menu"><div role="menuitem" id="item"></div></div>' +
        '<div data-radix-popper-content-wrapper=""><div role="option" id="option"></div></div>' +
        '<div id="canvas" tabindex="0"></div>'
    );

    expect(isOpenLayerTarget(host.querySelector('#item'))).toBe(true);
    expect(isOpenLayerTarget(host.querySelector('#option'))).toBe(true);
    // A layer is open somewhere, but this key is not aimed at it.
    expect(isOpenLayerTarget(host.querySelector('#canvas'))).toBe(false);
    expect(isOpenLayerTarget(document.body)).toBe(false);
  });

  it('answers no for a non-element target', () => {
    expect(isOpenLayerTarget(window)).toBe(false);
    expect(isOpenLayerTarget(document)).toBe(false);
    expect(isOpenLayerTarget(null)).toBe(false);
  });

  it('declines a chord typed into an open menu', () => {
    const host = mount('<div role="menu"><div role="menuitem" tabindex="-1"></div></div>');
    const item = host.querySelector('[role="menuitem"]') as HTMLElement;
    const cpAction = vi.fn();
    const event = new KeyboardEvent('keydown', {
      key: 'b',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, 'target', { value: item });

    expect(
      handleShortcutKeyDown(event, {
        scopeStack: ['crease-pattern', 'global'],
        executors: { cpAction },
      })
    ).toBe(false);

    expect(cpAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves every key inside a shortcut barrier to the dialog that holds it', () => {
    const host = mount(
      '<div data-shortcut-barrier=""><button id="export">Export</button></div>' +
        '<button id="outside">Outside</button>'
    );
    const inside = host.querySelector('#export') as HTMLElement;
    expect(isShortcutBarrierTarget(inside)).toBe(true);
    expect(isShortcutBarrierTarget(host.querySelector('#outside'))).toBe(false);
    expect(isShortcutBarrierTarget(document.body)).toBe(false);

    // Space on a focused button is not typing and not a menu; the barrier is
    // what keeps it from playing a fold behind the dialog.
    const references = vi.fn();
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    Object.defineProperty(event, 'target', { value: inside });
    expect(
      handleShortcutKeyDown(event, {
        scopeStack: ['references', 'global'],
        executors: { references },
      })
    ).toBe(false);
    expect(references).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

/**
 * `insideBarrier`: a barrier dialog resolving its own keys through the same
 * registry, rather than having every key aimed into it dropped.
 */
describe('a barrier dialog resolves its keys through the registry', () => {
  afterEach(() => {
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

  function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, 'target', { value: target });
    return event;
  }

  function dispatchFor(
    dialog: Element,
    event: KeyboardEvent,
    overrides?: Parameters<typeof handleShortcutKeyDown>[1]['overrides']
  ) {
    const menu = vi.fn();
    const claimed = handleShortcutKeyDown(event, {
      scopeStack: ['global'],
      overrides,
      executors: { menu },
      insideBarrier: dialog,
    });
    return { claimed, menu };
  }

  const surfaceOf = (dialog: Element) => dialog.querySelector('[role="document"]') as HTMLElement;

  it('takes ⌘Z and ⇧⌘Z inside it, as Undo and Redo', () => {
    const dialog = openDialog();

    const undo = press(surfaceOf(dialog), { key: 'z', metaKey: true });
    const first = dispatchFor(dialog, undo);
    expect(first.claimed).toBe(true);
    expect(first.menu).toHaveBeenCalledWith('edit.undo');
    expect(undo.defaultPrevented).toBe(true);

    const redo = press(surfaceOf(dialog), { key: 'Z', metaKey: true, shiftKey: true });
    const second = dispatchFor(dialog, redo);
    expect(second.claimed).toBe(true);
    expect(second.menu).toHaveBeenCalledWith('edit.redo');
  });

  it('takes a chord the user added to Undo, from the same overrides the workspace reads', () => {
    const dialog = openDialog();
    const overrides = { 'edit.undo': [{ primary: true, key: 'u' }] };

    const added = dispatchFor(
      dialog,
      press(surfaceOf(dialog), { key: 'u', metaKey: true }),
      overrides
    );
    expect(added.menu).toHaveBeenCalledWith('edit.undo');
    // Undo keeps its defaults: an override adds a chord, never moves ⌘Z away.
    const kept = dispatchFor(
      dialog,
      press(surfaceOf(dialog), { key: 'z', metaKey: true }),
      overrides
    );
    expect(kept.menu).toHaveBeenCalledWith('edit.undo');
    // Without the override, the added chord is nothing in the dialog.
    const without = dispatchFor(dialog, press(surfaceOf(dialog), { key: 'u', metaKey: true }));
    expect(without.claimed).toBe(false);
  });

  it('takes nothing else the global scope binds: those stay the dialog’s', () => {
    const dialog = openDialog();
    for (const init of [
      { key: 's', metaKey: true },
      { key: 'Delete' },
      { key: ' ' },
      { key: 'Escape' },
    ]) {
      const event = press(surfaceOf(dialog), init);
      const { claimed, menu } = dispatchFor(dialog, event);
      expect(claimed, JSON.stringify(init)).toBe(false);
      expect(menu, JSON.stringify(init)).not.toHaveBeenCalled();
      expect(event.defaultPrevented, JSON.stringify(init)).toBe(false);
    }
  });

  it('leaves a text field inside it its own undo', () => {
    const dialog = openDialog();
    for (const field of [document.createElement('input'), document.createElement('textarea')]) {
      dialog.append(field);
      for (const init of [
        { key: 'z', metaKey: true },
        { key: 'Z', metaKey: true, shiftKey: true },
      ]) {
        const event = press(field, init);
        const { claimed, menu } = dispatchFor(dialog, event);
        expect(claimed).toBe(false);
        expect(menu).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
      }
    }
  });

  it('still undoes from a slider inside it, which has no text to undo', () => {
    const dialog = openDialog();
    const slider = Object.assign(document.createElement('input'), { type: 'range' });
    dialog.append(slider);

    const { claimed, menu } = dispatchFor(dialog, press(slider, { key: 'z', metaKey: true }));
    expect(claimed).toBe(true);
    expect(menu).toHaveBeenCalledWith('edit.undo');
  });

  it('takes nothing while another dialog is open over it, and its keys again once that closes', () => {
    const dialog = openDialog();
    const over = openDialog();

    const under = dispatchFor(dialog, press(surfaceOf(dialog), { key: 'z', metaKey: true }));
    expect(under.claimed).toBe(false);
    expect(under.menu).not.toHaveBeenCalled();
    const top = dispatchFor(over, press(surfaceOf(over), { key: 'z', metaKey: true }));
    expect(top.menu).toHaveBeenCalledWith('edit.undo');

    over.remove();
    const again = dispatchFor(dialog, press(surfaceOf(dialog), { key: 'z', metaKey: true }));
    expect(again.menu).toHaveBeenCalledWith('edit.undo');
  });

  it('leaves a key aimed into another barrier to that one', () => {
    // A popover that holds every key, portalled beside the dialog it opened from.
    const dialog = openDialog();
    const popover = document.body.appendChild(document.createElement('div'));
    popover.setAttribute('data-shortcut-barrier', '');
    const link = popover.appendChild(document.createElement('a'));

    const { claimed, menu } = dispatchFor(dialog, press(link, { key: 'z', metaKey: true }));
    expect(claimed).toBe(false);
    expect(menu).not.toHaveBeenCalled();
  });

  it('takes a key that slipped out of it with focus: nothing behind it may act', () => {
    const dialog = openDialog();
    const behind = document.body.appendChild(document.createElement('button'));

    const { menu } = dispatchFor(dialog, press(behind, { key: 'z', metaKey: true }));
    expect(menu).toHaveBeenCalledWith('edit.undo');
  });

  it('changes nothing for a dispatch that names no barrier', () => {
    const dialog = openDialog();
    const menu = vi.fn();
    const inside = press(surfaceOf(dialog), { key: 'z', metaKey: true });
    expect(handleShortcutKeyDown(inside, { scopeStack: ['global'], executors: { menu } })).toBe(
      false
    );
    expect(menu).not.toHaveBeenCalled();

    dialog.remove();
    const save = press(document.body, { key: 's', metaKey: true });
    expect(handleShortcutKeyDown(save, { scopeStack: ['global'], executors: { menu } })).toBe(true);
    expect(menu).toHaveBeenCalledWith('file.save');
  });
});
