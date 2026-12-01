import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RotationStops } from '../../diagram/capture/rotationStops';
import { DiagramStepRotationRow } from './DiagramStepRotationRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

const STOPS: RotationStops = { straight: [-90, 0, 90, 180], upright: [45] };

type Props = Parameters<typeof DiagramStepRotationRow>[0];

function render(props: Partial<Props> = {}) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const onPreview = vi.fn();
  const onCommit = vi.fn<Props['onCommit']>();
  const onCancel = vi.fn();
  const all: Props = { turn: 30, stops: STOPS, disabled: false, onPreview, onCommit, onCancel, ...props };
  act(() => root?.render(<DiagramStepRotationRow {...all} />));
  const slider = container.querySelector<HTMLInputElement>('input[type="range"]');
  const number = container.querySelector<HTMLInputElement>('input:not([type="range"])');
  if (!slider || !number) throw new Error('no slider or number');
  return {
    view: container,
    slider,
    number,
    onPreview,
    onCommit,
    onCancel,
    rerender: (next: Partial<Props>) => act(() => root?.render(<DiagramStepRotationRow {...all} {...next} />)),
  };
}

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

/** A move of the thumb to `value`, as the browser reports it. */
function move(slider: HTMLInputElement, value: number) {
  act(() => {
    setValue?.call(slider, String(value));
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** The thumb let go: the browser's one `change`. */
function letGo(slider: HTMLInputElement) {
  act(() => {
    slider.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** A pointer event over the slider, as React hears one, Option held or not. */
function pointer(slider: HTMLInputElement, type: string, altKey: boolean) {
  act(() => {
    slider.dispatchEvent(new MouseEvent(type, { bubbles: true, altKey }));
  });
}

function press(target: HTMLInputElement, key: string, shiftKey = false) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
  });
}

describe('DiagramStepRotationRow', () => {
  it('shows the stored turn from −180° to 180°, and says which way it turns', () => {
    const { slider, number } = render({ turn: 315 });
    expect(slider.min).toBe('-180');
    expect(slider.max).toBe('180');
    expect(Number(slider.value)).toBe(-45);
    expect(number.value).toBe('-45');
    expect(slider.getAttribute('aria-valuetext')).toBe('45° counterclockwise');
    expect(slider.getAttribute('aria-label')).toBe('Rotation');
  });

  it('marks each stop under the track, an upright one taller, and the one the thumb rests on', () => {
    const { view } = render({ turn: 0 });
    const ticks = [...view.querySelectorAll<HTMLElement>('[aria-hidden="true"] > span')];
    // Four straight turns and an upright one, and 180° again at the start of the track.
    expect(ticks.map((tick) => tick.style.left)).toEqual(['0%', '25%', '50%', '62.5%', '75%', '100%']);
    expect(ticks.filter((tick) => tick.hasAttribute('data-upright')).map((tick) => tick.style.left)).toEqual(['62.5%']);
    expect(ticks.filter((tick) => tick.hasAttribute('data-on')).map((tick) => tick.style.left)).toEqual(['50%']);
  });

  it('previews each move of a drag, settles on a stop it passes near, and commits once where it is let go', () => {
    const { slider, onPreview, onCommit } = render();
    move(slider, 50);
    move(slider, 88);
    expect(onPreview.mock.calls.map(([degrees]) => degrees)).toEqual([50, 90]);
    expect(Number(slider.value)).toBe(90);
    expect(onCommit).not.toHaveBeenCalled();
    letGo(slider);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(90, 'stop');
  });

  it('turns freely with Option held, to a tenth of a degree', () => {
    const { slider, onPreview, onCommit } = render();
    pointer(slider, 'pointerdown', true);
    move(slider, 88.04);
    letGo(slider);
    expect(onPreview).toHaveBeenLastCalledWith(88);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(88, 'drag');
  });

  it('keeps the thumb at the end it was dragged to, where 180° is both ends', () => {
    const { slider, onPreview, onCommit } = render();
    move(slider, -178.5);
    expect(Number(slider.value)).toBe(-180);
    expect(onPreview).toHaveBeenLastCalledWith(180);
    letGo(slider);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(180, 'stop');
  });

  it('commits a turn the other way round as the step stores it, from 0° to 360°', () => {
    const { slider, onCommit } = render({ turn: 0 });
    move(slider, -60);
    letGo(slider);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(300, 'drag');
  });

  it('holds the thumb where it was let go until the turn lands', async () => {
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    const { slider, rerender } = render({ onCommit: () => landed });
    move(slider, 88);
    letGo(slider);
    // The step still has its old turn: the thumb stays at the new one.
    expect(Number(slider.value)).toBe(90);
    rerender({ turn: 90, onCommit: () => landed });
    await act(async () => {
      land();
      await landed;
    });
    expect(Number(slider.value)).toBe(90);
  });

  it('commits nothing for a drag let go where it began, and takes the preview down', () => {
    const { slider, onCommit, onCancel } = render();
    move(slider, 50);
    move(slider, 30);
    letGo(slider);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('turns a degree for an arrow key and 15° with Shift, each a commit of its own', () => {
    const { slider, onPreview, onCommit, rerender } = render({ turn: 0 });
    press(slider, 'ArrowRight');
    // Landed: the step has the new turn.
    rerender({ turn: 1 });
    press(slider, 'ArrowLeft', true);
    expect(onPreview.mock.calls.map(([degrees]) => degrees)).toEqual([1, -14]);
    expect(onCommit.mock.calls).toEqual([
      [1, 'key'],
      [346, 'key'],
    ]);
  });

  it('takes a typed angle, wrapped from −180° to 180°', () => {
    const { number, onCommit } = render();
    act(() => {
      number.focus();
      setValue?.call(number, '307');
      number.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => number.blur());
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(307, 'typed');
    expect(number.value).toBe('-53');
  });

  it('gets the stops ready as the pointer comes over the slider, or the focus goes into it', () => {
    const onPrepare = vi.fn();
    const { slider } = render({ onPrepare });
    act(() => {
      slider.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    expect(onPrepare).toHaveBeenCalledTimes(1);
    act(() => slider.focus());
    expect(onPrepare).toHaveBeenCalledTimes(2);
  });

  it('does nothing while held', () => {
    const { slider, number, onCommit } = render({ disabled: true });
    expect(slider.disabled).toBe(true);
    expect(number.disabled).toBe(true);
    press(slider, 'ArrowRight');
    expect(onCommit).not.toHaveBeenCalled();
  });
});
