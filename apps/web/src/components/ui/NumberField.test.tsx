import { useState } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NumberField, SCRUB_PX } from './NumberField';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
});

/** Stands in for the caller that owns the value, so a commit moves the prop. */
function Harness({
  initial,
  onCommit,
  ...props
}: {
  initial: number;
  onCommit?: (value: number) => void;
} & Partial<Parameters<typeof NumberField>[0]>) {
  const [value, setValue] = useState(initial);
  return (
    <NumberField
      label="Line width"
      min={1}
      max={8}
      normalize={(next) => Math.min(8, Math.max(1, Math.round(next)))}
      {...props}
      value={value}
      onCommit={(next) => {
        setValue(next);
        onCommit?.(next);
      }}
    />
  );
}

function render(ui: React.ReactElement) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(ui);
  });
  return container;
}

function field(view: HTMLElement) {
  const input = view.querySelector<HTMLInputElement>('input');
  const down = view.querySelector<HTMLButtonElement>('button[data-direction="down"]');
  const up = view.querySelector<HTMLButtonElement>('button[data-direction="up"]');
  if (!input) throw new Error('NumberField did not render an input');
  return { input, down, up };
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    input.focus();
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** A pointer event on the prefix, as React hears one: the type is what it listens for. */
function pointer(target: Element, type: string, init: MouseEventInit) {
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, ...init }));
  });
}

function press(input: HTMLInputElement, key: string) {
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

describe('NumberField', () => {
  it('commits on the step click rather than waiting for blur', () => {
    const onCommit = vi.fn();
    const view = render(<Harness initial={2} onCommit={onCommit} />);
    const { input, up, down } = field(view);

    act(() => up?.click());
    expect(onCommit).toHaveBeenLastCalledWith(3);
    expect(input.value).toBe('3');
    // Still focused elsewhere — the value moved without an Enter or a blur.
    expect(document.activeElement).not.toBe(input);

    act(() => down?.click());
    expect(onCommit).toHaveBeenLastCalledWith(2);
    expect(input.value).toBe('2');
  });

  it('steps from a typed but uncommitted draft', () => {
    const onCommit = vi.fn();
    const view = render(<Harness initial={2} onCommit={onCommit} />);
    const { input, up } = field(view);

    type(input, '5');
    expect(onCommit).not.toHaveBeenCalled();

    act(() => up?.click());
    expect(onCommit).toHaveBeenLastCalledWith(6);
  });

  it('disables a step button when the bound would clamp it back', () => {
    const view = render(<Harness initial={1} />);
    const { input, up, down } = field(view);

    expect(down?.disabled).toBe(true);
    expect(up?.disabled).toBe(false);

    type(input, '8');
    expect(up?.disabled).toBe(true);
    expect(down?.disabled).toBe(false);
  });

  it('steps and commits on Arrow Up/Down', () => {
    const onCommit = vi.fn();
    const view = render(<Harness initial={4} onCommit={onCommit} />);
    const { input } = field(view);

    press(input, 'ArrowUp');
    expect(onCommit).toHaveBeenLastCalledWith(5);
    expect(input.value).toBe('5');

    press(input, 'ArrowDown');
    expect(onCommit).toHaveBeenLastCalledWith(4);
  });

  it('keeps fractional steps free of float noise', () => {
    const view = render(
      <Harness initial={1} step={0.1} min={undefined} max={undefined} normalize={undefined} />
    );
    const { input, up } = field(view);

    act(() => up?.click());
    act(() => up?.click());
    act(() => up?.click());
    expect(input.value).toBe('1.3');
  });

  it('clamps a typed value on blur and reverts an unparseable one', () => {
    const onCommit = vi.fn();
    const view = render(<Harness initial={2} onCommit={onCommit} />);
    const { input } = field(view);

    type(input, '99');
    act(() => input.blur());
    expect(onCommit).toHaveBeenLastCalledWith(8);

    type(input, '');
    act(() => input.blur());
    expect(input.value).toBe('8');
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('reverts the draft on Escape without committing', () => {
    const onCommit = vi.fn();
    const view = render(<Harness initial={3} onCommit={onCommit} />);
    const { input } = field(view);

    type(input, '7');
    press(input, 'Escape');
    expect(input.value).toBe('3');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('renders a bare input when the caller has no room for steppers', () => {
    const view = render(<Harness initial={2} steppers={false} className="placed" />);
    const { input } = field(view);
    expect(view.querySelectorAll('button')).toHaveLength(0);
    // The input is the whole field, so it is what a caller's placement lands on.
    expect(view.firstElementChild).toBe(input);
    expect(input.classList.contains('placed')).toBe(true);
  });

  it('puts a caller’s class on the root, not on the input', () => {
    const view = render(<Harness initial={2} className="placed" />);
    const { input } = field(view);
    expect(view.firstElementChild?.classList.contains('placed')).toBe(true);
    expect(input.classList.contains('placed')).toBe(false);
  });

  it('marks a disabled field as one, so it can fade whole', () => {
    const view = render(<Harness initial={2} disabled />);
    expect(view.firstElementChild?.hasAttribute('data-disabled')).toBe(true);
    expect(field(view).input.disabled).toBe(true);
    // A step at a bound is not the field being disabled.
    const atBound = render(<Harness initial={1} />);
    expect(atBound.firstElementChild?.hasAttribute('data-disabled')).toBe(false);
  });

  it('marks its input, so a screen’s own input rules can leave it alone', () => {
    const stepped = render(<Harness initial={2} />);
    expect(field(stepped).input.hasAttribute('data-number-field')).toBe(true);
  });

  // A number input's own width ignores its value, so a hidden copy of the
  // draft sizes the number: the field is as wide as what it shows.
  it('sizes the number to its draft, and to two digits at least', () => {
    const view = render(
      <Harness initial={2} min={undefined} max={undefined} normalize={undefined} />
    );
    const { input } = field(view);
    const sizer = () => input.parentElement?.querySelector('[aria-hidden="true"]');
    expect(sizer()?.textContent).toBe('02');

    type(input, '4096');
    expect(sizer()?.textContent).toBe('4096');
  });

  it('makes room for minChars digits when asked', () => {
    const view = render(<Harness initial={5} minChars={4} />);
    const sizer = field(view).input.parentElement?.querySelector('[aria-hidden="true"]');
    expect(sizer?.textContent).toBe('0005');
  });

  it('shows the unit inside the field, after the number', () => {
    const view = render(<Harness initial={90} min={1} max={179} suffix="°" />);
    const { input, up } = field(view);
    const unit = input.parentElement?.nextElementSibling;
    expect(unit?.textContent).toBe('°');
    expect(unit?.nextElementSibling).toBeNull();
    // Between the lines, with the number: the increase button follows them both.
    expect(unit?.parentElement?.nextElementSibling).toBe(up);
  });

  it('reads the unit after the value', () => {
    const view = render(<Harness initial={90} min={1} max={179} suffix="°" />);
    const { input } = field(view);
    const describedBy = input.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy ?? '')?.textContent).toBe('°');
    expect(field(render(<Harness initial={2} />)).input.hasAttribute('aria-describedby')).toBe(
      false
    );
  });

  it('shows no number while it has none, keeps an empty commit empty, and steps from its minimum', () => {
    const onCommit = vi.fn();
    const view = render(<NumberField label="Size" value={null} min={4} onCommit={onCommit} />);
    const { input, up } = field(view);
    expect(input.value).toBe('');
    act(() => {
      input.focus();
      input.blur();
    });
    expect(input.value).toBe('');
    expect(onCommit).not.toHaveBeenCalled();
    act(() => up?.click());
    expect(onCommit).toHaveBeenLastCalledWith(5);
  });

  it('scrubs from its prefix: a step every few pixels, shown as it goes, committed once on release', () => {
    const onCommit = vi.fn();
    const view = render(<Harness initial={2} prefix="X" steppers={false} onCommit={onCommit} />);
    const handle = view.querySelector('[data-number-scrub]')!;
    const { input } = field(view);
    expect(handle.textContent).toBe('X');
    // Decorative: the input is named, and the keys step it.
    expect(handle.getAttribute('aria-hidden')).toBe('true');
    pointer(handle, 'pointerdown', { clientX: 100, button: 0 });
    pointer(handle, 'pointermove', { clientX: 100 + 3 * SCRUB_PX });
    expect(input.value).toBe('5');
    expect(onCommit).not.toHaveBeenCalled();
    pointer(handle, 'pointerup', { clientX: 100 + 3 * SCRUB_PX });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(5);
  });

  it('scrubs ten steps a step with Shift, within its bounds', () => {
    const onCommit = vi.fn();
    const view = render(<Harness initial={2} prefix="X" onCommit={onCommit} />);
    const handle = view.querySelector('[data-number-scrub]')!;
    pointer(handle, 'pointerdown', { clientX: 0, button: 0 });
    pointer(handle, 'pointermove', { clientX: SCRUB_PX, shiftKey: true });
    pointer(handle, 'pointerup', { clientX: SCRUB_PX });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(8);
  });

  it('commits nothing for a press on its prefix that never moved, and takes no scrub while disabled', () => {
    const onCommit = vi.fn();
    const view = render(<Harness initial={2} prefix="X" onCommit={onCommit} />);
    const handle = view.querySelector('[data-number-scrub]')!;
    pointer(handle, 'pointerdown', { clientX: 0, button: 0 });
    pointer(handle, 'pointerup', { clientX: 0 });
    expect(onCommit).not.toHaveBeenCalled();
    act(() => root?.unmount());
    container?.remove();
    const disabled = render(<Harness initial={2} prefix="X" disabled onCommit={onCommit} />);
    const still = disabled.querySelector('[data-number-scrub]')!;
    pointer(still, 'pointerdown', { clientX: 0, button: 0 });
    pointer(still, 'pointermove', { clientX: 10 * SCRUB_PX });
    pointer(still, 'pointerup', { clientX: 10 * SCRUB_PX });
    expect(field(disabled).input.value).toBe('2');
    expect(onCommit).not.toHaveBeenCalled();
  });

  describe('on a ladder of steps', () => {
    // The export's line width: quarters to 1, whole numbers from it.
    const LADDER = [0.25, 0.5, 0.75, 1, 2, 3, 4, 5, 6, 7, 8] as const;
    const quarters = (next: number) => Math.min(8, Math.max(0.25, Math.round(next * 4) / 4));
    const ladder = { min: 0.25, step: 0.25, steps: LADDER, normalize: quarters };

    it('steps down from 1 by quarters, and stops at the bottom', () => {
      const onCommit = vi.fn();
      const view = render(<Harness initial={1} {...ladder} onCommit={onCommit} />);
      const { input, down } = field(view);
      const shown: string[] = [];
      for (let press = 0; press < 3; press += 1) {
        act(() => down?.click());
        shown.push(input.value);
      }
      expect(shown).toEqual(['0.75', '0.5', '0.25']);
      expect(onCommit.mock.calls.map(([value]) => value)).toEqual([0.75, 0.5, 0.25]);
      expect(down?.disabled).toBe(true);
    });

    it('steps up through the quarters to the whole numbers, and stops at the top', () => {
      const view = render(<Harness initial={0.75} {...ladder} />);
      const { input, up } = field(view);
      act(() => up?.click());
      expect(input.value).toBe('1');
      act(() => up?.click());
      expect(input.value).toBe('2');
      act(() => root?.unmount());
      container?.remove();
      const top = render(<Harness initial={8} {...ladder} />);
      expect(field(top).up?.disabled).toBe(true);
    });

    it('moves a typed value between two steps to the next one either way', () => {
      const view = render(<Harness initial={1} {...ladder} />);
      const { input, up, down } = field(view);
      type(input, '1.5');
      act(() => down?.click());
      expect(input.value).toBe('1');
      type(input, '1.5');
      act(() => up?.click());
      expect(input.value).toBe('2');
      // A typed value keeps its quarter: the ladder is what the buttons press to.
      type(input, '2.3');
      act(() => input.blur());
      expect(input.value).toBe('2.25');
    });

    it('takes the keys and a scrub along it too', () => {
      const onCommit = vi.fn();
      const view = render(<Harness initial={1} {...ladder} prefix="W" onCommit={onCommit} />);
      const { input } = field(view);
      press(input, 'ArrowDown');
      expect(input.value).toBe('0.75');
      press(input, 'ArrowUp');
      press(input, 'ArrowUp');
      expect(input.value).toBe('2');
      const handle = view.querySelector('[data-number-scrub]')!;
      pointer(handle, 'pointerdown', { clientX: 100, button: 0 });
      pointer(handle, 'pointermove', { clientX: 100 - 3 * SCRUB_PX });
      expect(input.value).toBe('0.5');
      pointer(handle, 'pointerup', { clientX: 100 - 3 * SCRUB_PX });
      expect(onCommit).toHaveBeenLastCalledWith(0.5);
    });

    it('makes room for its longest step in digits, so the buttons stay put as it steps', () => {
      const view = render(<Harness initial={1} {...ladder} />);
      const { input, down, up } = field(view);
      const sizer = () => input.parentElement?.querySelector('[aria-hidden="true"]')?.textContent;
      const rooms = [sizer()];
      act(() => down?.click());
      rooms.push(sizer());
      act(() => up?.click());
      act(() => up?.click());
      rooms.push(sizer());
      // "1", "0.75" and "2" all sit in four digits' room: a point is narrower
      // than a digit, so "0000" holds the widest of them.
      expect(rooms).toEqual(['0000', '0000', '0000']);
      // A typed number longer than any step still widens it.
      type(input, '1.125');
      expect(sizer()).toBe('1.125');
    });
  });

  it('labels the input with the region the unit is in, so a click on the unit lands in it', () => {
    const view = render(<Harness initial={10} suffix="mm" />);
    const { input } = field(view);
    const unit = input.parentElement?.nextElementSibling ?? null;
    expect(unit?.textContent).toBe('mm');
    expect([...(input.labels ?? [])].some((label) => label.contains(unit))).toBe(true);
    // The steps stay outside it: a click on one must not also reach the input.
    for (const button of view.querySelectorAll('button')) {
      expect(button.closest('label')).toBeNull();
    }
  });
});
