import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTopmostDialog, topmostModalDialog } from '../../keyboard/shortcutDispatcher';
import { dialogOpener, useModalDialog } from './useModalDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.replaceChildren();
});

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {}
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  document.body.append(node);
  return node;
}

describe('what a dialog gives focus back to', () => {
  it('is what has focus, or nothing for the page itself', () => {
    expect(dialogOpener()).toBeNull();
    const button = element('button');
    button.focus();
    expect(dialogOpener()).toBe(button);
  });

  it('is the button that opened a menu, for a row of that menu, which goes with it', () => {
    const trigger = element('button', { id: 'menu-trigger' });
    const menu = element('div', { role: 'menu', 'aria-labelledby': 'menu-trigger' });
    const row = document.createElement('div');
    row.setAttribute('role', 'menuitem');
    row.tabIndex = -1;
    menu.append(row);
    row.focus();
    expect(dialogOpener()).toBe(trigger);
  });

  it('is nothing for a row of a menu opened at the pointer, whose anchor cannot take focus', () => {
    element('span', { id: 'anchor', 'aria-hidden': 'true' });
    const menu = element('div', { role: 'menu', 'aria-labelledby': 'anchor' });
    const row = document.createElement('div');
    row.setAttribute('role', 'menuitem');
    row.tabIndex = -1;
    menu.append(row);
    row.focus();
    expect(dialogOpener()).toBeNull();
  });
});

describe('the dialog on top', () => {
  it('is the last modal dialog in the document', () => {
    expect(topmostModalDialog()).toBeNull();
    const first = element('div', { role: 'dialog', 'aria-modal': 'true' });
    expect(isTopmostDialog(first)).toBe(true);
    const second = element('div', { role: 'dialog', 'aria-modal': 'true' });
    element('div', { role: 'dialog' });
    expect(topmostModalDialog()).toBe(second);
    expect(isTopmostDialog(first)).toBe(false);
  });
});

describe('a modal dialog’s focus and Escape', () => {
  function Dialog({ onEscape, sheet }: { onEscape: () => void; sheet?: ReactNode }) {
    const { rootRef, documentRef, keepFocus } = useModalDialog(onEscape, null);
    return (
      <div ref={rootRef} role="dialog" aria-modal="true" data-shortcut-barrier="">
        <div ref={documentRef} role="document" tabIndex={-1} onBlur={keepFocus}>
          <button type="button">First</button>
          <input type="checkbox" aria-label="Also" />
          <input type="text" aria-label="Name" />
          <button type="button">Last</button>
        </div>
        {sheet}
      </div>
    );
  }

  function open(sheet?: ReactNode) {
    const behind = element('button');
    behind.textContent = 'Behind';
    const host = element('div');
    const root = createRoot(host);
    const onEscape = vi.fn();
    act(() => root.render(<Dialog onEscape={onEscape} sheet={sheet} />));
    const named = (name: string) =>
      [...host.querySelectorAll<HTMLElement>('button, input')].find(
        (control) => control.textContent === name || control.getAttribute('aria-label') === name
      )!;
    const surface = host.querySelector<HTMLElement>('[role="document"]')!;
    const press = (key: string, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', {
        key,
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      act(() => void document.activeElement!.dispatchEvent(event));
      return event;
    };
    return { behind, named, surface, press, onEscape, close: () => act(() => root.unmount()) };
  }

  it('takes Tab round from its last control to its first, and Shift+Tab the other way', () => {
    const { named, surface, press, close } = open();
    named('Last').focus();
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(named('First'));
    press('Tab', true);
    expect(document.activeElement).toBe(named('Last'));
    surface.focus();
    press('Tab', true);
    expect(document.activeElement).toBe(named('Last'));
    // Between, Tab is the browser's.
    named('First').focus();
    expect(press('Tab').defaultPrevented).toBe(false);
    close();
  });

  it('takes back focus that lands on the page behind it', () => {
    const { behind, surface, close } = open();
    act(() => behind.focus());
    expect(document.activeElement).toBe(surface);
    close();
  });

  it('keeps it from a field behind that takes focus again as it is focused, as Safari’s select() does', () => {
    const { behind, surface, close } = open();
    let taken = 0;
    behind.addEventListener('focusin', () => {
      taken += 1;
      if (taken < 5) behind.focus();
    });
    act(() => behind.focus());
    expect(taken).toBe(0);
    expect(document.activeElement).toBe(surface);
    close();
  });

  describe('when a control lets go of focus', () => {
    const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('rests on its surface at once', async () => {
      const { named, surface, close } = open();
      named('Name').focus();
      named('Name').blur();
      await Promise.resolve();
      expect(document.activeElement).toBe(surface);
      close();
    });

    // A browser names nothing as focus goes into a frame, and only then puts it there.
    it('leaves it to a page in a frame of the dialog that takes it', async () => {
      const { named, surface, close } = open(<iframe title="A page" />);
      const frame = document.querySelector('iframe')!;
      named('First').focus();
      named('First').blur();
      await Promise.resolve();
      frame.focus();
      await pause();
      expect(document.activeElement).toBe(frame);
      named('First').focus();
      named('First').blur();
      await pause();
      expect(document.activeElement).toBe(surface);
      close();
    });
  });

  it('keeps Alt+← and Alt+→ from going Back or Forward, but leaves them to a field', () => {
    const { named, press, close } = open();
    const alt = (key: string) => {
      const event = new KeyboardEvent('keydown', {
        key,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      act(() => void document.activeElement!.dispatchEvent(event));
      return event.defaultPrevented;
    };
    named('First').focus();
    expect([alt('ArrowLeft'), alt('ArrowRight')]).toEqual([true, true]);
    named('Name').focus();
    expect(alt('ArrowLeft')).toBe(false);
    expect(press('ArrowLeft').defaultPrevented).toBe(false);
    close();
  });

  describe('with a sheet open inside it', () => {
    const controls = (
      <>
        <button type="button">Sheet first</button>
        <button type="button">Sheet last</button>
      </>
    );
    const sheet = (
      <div role="dialog" aria-modal="true" aria-label="Tools">
        <div role="document" tabIndex={-1} data-sheet="">
          {controls}
        </div>
      </div>
    );
    const popover = (
      <div role="dialog" aria-modal="true" aria-label="Angle">
        {controls}
      </div>
    );
    const sheetSurface = () => document.querySelector('[data-sheet]');

    it('keeps Tab in the sheet, and takes it there from the dialog behind', () => {
      const { named, press, close } = open(sheet);
      named('Sheet last').focus();
      expect(press('Tab').defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(named('Sheet first'));
      press('Tab', true);
      expect(document.activeElement).toBe(named('Sheet last'));
      (sheetSurface() as HTMLElement).focus();
      press('Tab', true);
      expect(document.activeElement).toBe(named('Sheet last'));
      named('Also').focus();
      press('Tab');
      expect(document.activeElement).toBe(named('Sheet first'));
      close();
    });

    it('takes focus back into the sheet from the page behind', () => {
      const { behind, close } = open(sheet);
      act(() => behind.focus());
      expect(document.activeElement).toBe(sheetSurface());
      close();
    });

    it('takes it to the first control of one with no surface to rest on', () => {
      const { behind, named, close } = open(popover);
      act(() => behind.focus());
      expect(document.activeElement).toBe(named('Sheet first'));
      close();
    });

    it('goes into a popover whose controls left the tab order as focus left it', () => {
      const { behind, named, close } = open(popover);
      for (const name of ['Sheet first', 'Sheet last']) named(name).tabIndex = -1;
      act(() => behind.focus());
      expect(document.activeElement).toBe(named('Sheet first'));
      close();
    });

    it('leaves Escape to the sheet', () => {
      const { named, press, onEscape, close } = open(sheet);
      named('Sheet first').focus();
      expect(press('Escape').defaultPrevented).toBe(false);
      expect(onEscape).not.toHaveBeenCalled();
      close();
    });
  });

  it('leaves focus to another dialog open over it', () => {
    const { behind, close } = open();
    element('div', { role: 'dialog', 'aria-modal': 'true' });
    act(() => behind.focus());
    expect(document.activeElement).toBe(behind);
    close();
  });

  it('closes on Escape from a checkbox, which does nothing with it, but not from a field, whose Escape it is', () => {
    const { named, press, onEscape, close } = open();
    named('Also').focus();
    press('Escape');
    expect(onEscape).toHaveBeenCalledOnce();
    named('Name').focus();
    press('Escape');
    expect(onEscape).toHaveBeenCalledOnce();
    close();
  });
});
