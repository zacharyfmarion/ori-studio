import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIXED, type Shared } from '../../diagram/annotate/sharedValue';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramColorWell } from './DiagramColorWell';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

const AUTO = { front: '#404040', back: '#8a8a8a' };

function render(
  value: Shared<string | null>,
  onChange = vi.fn(),
  {
    disabled = false,
    variant = 'row',
    several = false,
  }: { disabled?: boolean; variant?: 'row' | 'hint'; several?: boolean } = {}
) {
  if (!container) {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  }
  act(() =>
    root!.render(
      <TooltipProvider>
        <DiagramColorWell
          variant={variant}
          label="Color"
          value={value}
          several={several}
          auto={AUTO}
          disabled={disabled}
          onChange={onChange}
        />
      </TooltipProvider>
    )
  );
  return onChange;
}

const well = () => container!.querySelector<HTMLButtonElement>('button[aria-label^="Color:"]')!;
const reset = () =>
  container!.querySelector<HTMLButtonElement>('button[aria-label="Reset Color to default"]');
const picker = () => {
  const input = container!.querySelector<HTMLInputElement>('input[type="color"]')!;
  input.showPicker ??= () => undefined;
  return input;
};
const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
/** A colour the engine's picker moved to. */
const move = (value: string) =>
  act(() => {
    setter.call(picker(), value);
    picker().dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('DiagramColorWell', () => {
  it('shows Auto by name, with no reset, and opens the picker at the tone Auto lays', () => {
    render(null);
    expect(well().getAttribute('aria-label')).toBe('Color: Auto');
    expect(well().textContent).toBe('Auto');
    expect(reset()).toBeNull();
    expect(picker().value).toBe(AUTO.front);
  });

  it('opens the engine’s picker from the well, the focus kept there, every move of one pick one change and a new pick another', () => {
    const onChange = render(null);
    const shown = vi.fn();
    picker().showPicker = shown;
    well().focus();
    act(() => well().click());
    expect(shown).toHaveBeenCalledTimes(1);
    // The hidden input never takes the focus: it would own every key.
    expect(document.activeElement).toBe(well());
    move('#102030');
    move('#405060');
    const [[, first], [, again]] = onChange.mock.calls as [string, number][];
    expect(onChange.mock.calls).toEqual([
      ['#102030', first],
      ['#405060', first],
    ]);
    expect(again).toBe(first);
    act(() => well().click());
    move('#708090');
    const next = onChange.mock.calls.at(-1)![1] as number;
    expect(next).not.toBe(first);
  });

  it('shows a colour picked by hand by its hex, opens the picker on it, and its reset goes back to Auto, the focus to the well', () => {
    const onChange = render('#c0d8ff');
    expect(well().getAttribute('aria-label')).toBe('Color: #c0d8ff');
    expect(well().textContent).toBe('#c0d8ff');
    expect(picker().value).toBe('#c0d8ff');
    reset()!.focus();
    act(() => reset()!.click());
    expect(onChange.mock.calls).toEqual([[null]]);
    expect(document.activeElement).toBe(well());
  });

  it('puts its reset before it in a Layers row, its room held while Auto; after it in the tool hint', () => {
    const order = () =>
      [...container!.firstElementChild!.children].map((each) =>
        each === reset()
          ? 'reset'
          : each.contains(well())
            ? 'well'
            : each.hasAttribute('data-reset-slot')
              ? 'room'
              : 'other'
      );
    render('#c0d8ff');
    expect(order()).toEqual(['reset', 'well']);
    render(null);
    expect(order()).toEqual(['room', 'well']);
    render('#c0d8ff', vi.fn(), { variant: 'hint' });
    expect(order()).toEqual(['well', 'reset']);
    render(null, vi.fn(), { variant: 'hint' });
    expect(order()).toEqual(['well']);
  });

  it('reads “Mixed” for shades whose colours differ, its swatch empty, and its reset puts them back to Auto', () => {
    const onChange = render(MIXED, vi.fn(), { several: true });
    expect(well().getAttribute('aria-label')).toBe('Color: Mixed');
    expect(well().querySelector<HTMLElement>('[style]')!.style.background).toBe('none');
    // The picker has no one colour to start on: Auto's.
    expect(picker().value).toBe(AUTO.front);
    act(() => reset()!.click());
    expect(onChange.mock.calls).toEqual([[null]]);
  });

  it('is still while it cannot be changed', () => {
    const onChange = render('#c0d8ff', vi.fn(), { disabled: true });
    expect(well().disabled).toBe(true);
    expect(reset()!.disabled).toBe(true);
    act(() => reset()!.click());
    expect(onChange).not.toHaveBeenCalled();
  });
});
