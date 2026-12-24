import { act, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byRole, queryByRole } from '../../test/roleQueries';
import { ModalFrame } from './ModalFrame';
import { useFloatingLayer } from './modalLayer';
import { ViewSheet } from './ViewSheet';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

function sheet(close: () => void = vi.fn(), tabs?: ReactNode) {
  return (
    <ViewSheet
      sheetId="view"
      title="View options"
      closeLabel="Close view options"
      close={close}
      tabs={tabs}
    >
      <input aria-label="Grid size" defaultValue="8" />
      <button type="button">Reset</button>
    </ViewSheet>
  );
}

const dialog = () => byRole(document, 'dialog', 'View options');
const surface = () => dialog().querySelector<HTMLElement>('[role="document"]')!;
const fire = (element: Element, type: string) =>
  act(() => {
    element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
  });

describe('the View sheet', () => {
  it('is a modal dialog named by its title, on the id its trigger points at', () => {
    act(() => root.render(sheet()));
    expect(dialog().id).toBe('view');
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    expect(dialog().querySelector('header')?.textContent).toBe('View options');
  });

  it('takes focus itself as it opens, not its first control', () => {
    act(() => root.render(sheet()));
    expect(document.activeElement).toBe(surface());
  });

  it('gives the title’s place to its tabs, and keeps the name', () => {
    act(() => root.render(sheet(undefined, <button type="button">Properties</button>)));
    expect(dialog().querySelector('header')?.textContent).toBe('Properties');
  });

  it('closes on its close button and on a backdrop press, but not on a press inside', () => {
    const close = vi.fn();
    act(() => root.render(sheet(close)));

    fire(surface(), 'click');
    expect(close).not.toHaveBeenCalled();

    fire(dialog(), 'click');
    expect(close).toHaveBeenCalledTimes(1);

    fire(byRole(dialog(), 'button', 'Close view options'), 'click');
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('does not dismiss on pointerdown, so a backdrop tap cannot retarget behind it', () => {
    // Dismissing on `pointerdown` unmounts the backdrop inside the same commit,
    // and the browser retargets the rest of the gesture to whatever is newly
    // under the finger. Measured on an iPad: a backdrop tap over the tool rail
    // closed the drawer *and* switched the active tool to Eraser, leaving the
    // next canvas tap to delete a crease nobody aimed at. `click` fires only
    // after the press has resolved against this element, so there is nothing
    // left to retarget — this pins that.
    const close = vi.fn();
    act(() => root.render(sheet(close)));

    fire(dialog(), 'pointerdown');
    fire(dialog(), 'mousedown');

    expect(close).not.toHaveBeenCalled();
  });

  it('keeps Tab to itself, open in a dialog, and leaves the dialog where it is as it closes', () => {
    const onClose = vi.fn();
    const close = vi.fn();
    function InLayer() {
      const layer = useFloatingLayer();
      return layer && createPortal(sheet(close), layer);
    }
    act(() =>
      root.render(
        <ModalFrame title="Crease pattern" onClose={onClose} returnFocus={null}>
          <button type="button">Behind</button>
          <InLayer />
        </ModalFrame>
      )
    );
    const tab = (shiftKey = false) => {
      const key = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      act(() => void document.activeElement!.dispatchEvent(key));
    };
    const first = byRole(dialog(), 'button', 'Close view options');
    const last = byRole(dialog(), 'button', 'Reset');
    expect(document.activeElement).toBe(surface());

    act(() => last.focus());
    tab();
    expect(document.activeElement).toBe(first);
    tab(true);
    expect(document.activeElement).toBe(last);
    act(() => byRole(document, 'button', 'Behind').focus());
    tab();
    expect(document.activeElement).toBe(first);

    fire(dialog(), 'mousedown');
    fire(dialog(), 'click');
    expect(close).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    expect(queryByRole(document, 'dialog', 'Crease pattern')).not.toBeNull();
  });
});
