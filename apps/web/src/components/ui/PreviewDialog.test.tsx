import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byRole } from '../../test/roleQueries';
import { NumberField } from './NumberField';
import { PreviewDialog } from './PreviewDialog';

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

function render(props: Partial<ComponentProps<typeof PreviewDialog>> = {}) {
  const onClose = vi.fn();
  act(() =>
    root.render(
      <PreviewDialog
        title="Export"
        icon={null}
        onClose={onClose}
        onSubmit={() => undefined}
        busy={false}
        returnFocus={null}
        preview={<p>The picture</p>}
        options={<button type="button">An option</button>}
        footer={<button type="submit">Export</button>}
        {...props}
      />
    )
  );
  return { onClose };
}

const dialog = () => byRole(document, 'dialog', 'Export');
const pressBeside = () =>
  act(() => dialog().dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));

function press(target: EventTarget, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe('PreviewDialog', () => {
  it('closes on a press beside it, unless that would cost something', () => {
    const { onClose } = render();
    pressBeside();
    expect(onClose).toHaveBeenCalledOnce();

    const kept = render({ closeOnBackdrop: false });
    pressBeside();
    expect(kept.onClose).not.toHaveBeenCalled();
    press(window, 'Escape');
    expect(kept.onClose).toHaveBeenCalledOnce();
  });

  it('hears its own keys wherever focus is, and before the control they were aimed at', () => {
    const heard: string[] = [];
    render({ onKeyDown: ({ key }) => heard.push(`dialog ${key}`) });
    const option = byRole(dialog(), 'button', 'An option');
    option.addEventListener('keydown', ({ key }) => heard.push(`option ${key}`));
    press(option, ' ');
    press(document.body, 'ArrowRight');
    expect(heard).toEqual(['dialog  ', 'option  ', 'dialog ArrowRight']);
  });

  it('submits with a number that lies between two steps of its field', () => {
    const onSubmit = vi.fn();
    const field = { label: 'Speed', value: 1.33, min: 0.25, max: 4, step: 0.05 };
    render({ onSubmit, options: <NumberField {...field} onCommit={() => undefined} /> });
    act(() => byRole(dialog(), 'button', 'Export').click());
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('leaves the keys to a dialog opened over it', () => {
    const onKeyDown = vi.fn();
    render({ onKeyDown });
    const over = document.createElement('div');
    over.setAttribute('role', 'dialog');
    over.setAttribute('aria-modal', 'true');
    document.body.append(over);
    press(over, ' ');
    expect(onKeyDown).not.toHaveBeenCalled();
    over.remove();
    press(document.body, ' ');
    expect(onKeyDown).toHaveBeenCalledOnce();
  });
});
