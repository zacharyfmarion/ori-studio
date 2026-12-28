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

const STOPS: RotationStops = { straight: [0, 90, 180, 270], upright: [45] };

type Props = Parameters<typeof DiagramStepRotationRow>[0];

function render(props: Partial<Props> = {}) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const onPreview = vi.fn();
  const onCommit = vi.fn<Props['onCommit']>();
  const onCancel = vi.fn();
  const all: Props = {
    turn: 30,
    stops: STOPS,
    disabled: false,
    onPreview,
    onCommit,
    onCancel,
    ...props,
  };
  act(() => root?.render(<DiagramStepRotationRow {...all} />));
  const slider = container.querySelector<HTMLInputElement>('input[type="range"]');
  if (!slider) throw new Error('no slider');
  return {
    view: container,
    slider,
    readout: () => container!.querySelector<HTMLElement>('[data-slider-exact]'),
    onPreview,
    onCommit,
    onCancel,
    rerender: (next: Partial<Props>) =>
      act(() => root?.render(<DiagramStepRotationRow {...all} {...next} />)),
  };
}

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

/** A press on the slider, then a move of the thumb to each value, as the browser reports a drag. */
function drag(slider: HTMLInputElement, ...values: number[]) {
  act(() => {
    slider.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  });
  for (const value of values) {
    act(() => {
      setValue?.call(slider, String(value));
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
}

/** The thumb let go: the browser's one `change`. */
function letGo(slider: HTMLInputElement) {
  act(() => {
    slider.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** Open the readout into its field, type `text` and press Enter. */
function type(readout: HTMLElement, text: string, view: HTMLElement) {
  act(() => readout.click());
  const field = view.querySelector<HTMLInputElement>('[data-slider-exact="field"]');
  if (!field) throw new Error('no field');
  act(() => {
    setValue?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
}

describe('DiagramStepRotationRow', () => {
  it('shows the turn on the shared slider, as the Fold angle does, from 0° to 360°', () => {
    const { slider, readout } = render({ turn: 315 });
    expect([slider.min, slider.max]).toEqual(['0', '360']);
    expect(Number(slider.value)).toBe(315);
    expect(slider.getAttribute('aria-label')).toBe('Rotation');
    expect(slider.getAttribute('aria-valuetext')).toBe('315° clockwise');
    // The readout is the Fold angle's: a button that opens a field for an exact angle.
    expect(readout()?.tagName).toBe('BUTTON');
    expect(readout()?.textContent).toBe('315°');
    expect(readout()?.getAttribute('title')).toBe('Type an exact angle');
  });

  it('takes a straight stop a few thousandths from an upright one as it, as kept faces measure them', () => {
    const { view } = render({ stops: { straight: [45.001, 135.001], upright: [45.004] } });
    const ticks = [...view.querySelectorAll<HTMLElement>('[data-slider-detent]')];
    expect(ticks.map((tick) => tick.getAttribute('data-slider-detent'))).toEqual([
      '45.004',
      '135.001',
    ]);
    expect(ticks[0]!.hasAttribute('data-strong')).toBe(true);
  });

  it('marks each stop with a tick on the track, an upright one strong, each named on hover', () => {
    const { view } = render();
    const ticks = [...view.querySelectorAll<HTMLElement>('[data-slider-detent]')];
    // 0° is both ends of the track, where no tick is drawn.
    expect(ticks.map((tick) => tick.getAttribute('data-slider-detent'))).toEqual([
      '45',
      '90',
      '180',
      '270',
    ]);
    expect(
      ticks.filter((tick) => tick.hasAttribute('data-strong')).map((tick) => tick.title)
    ).toEqual(['Upright: 45°']);
    expect(ticks[1]!.title).toBe('Straight: 90°');
  });

  it('previews each move of a drag, snaps to a stop near it, and commits once where it is let go', () => {
    const { slider, onPreview, onCommit } = render();
    // Within a sixtieth of the track, as the Fold angle's: 6° of a turn.
    drag(slider, 60, 85);
    expect(onPreview.mock.calls.map(([degrees]) => degrees)).toEqual([60, 90]);
    expect(Number(slider.value)).toBe(90);
    expect(onCommit).not.toHaveBeenCalled();
    letGo(slider);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(90, 'stop');
  });

  it('commits a turn away from every stop as the slider’s', () => {
    const { slider, onCommit } = render();
    drag(slider, 120);
    letGo(slider);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(120, 'slider');
  });

  it('holds the thumb where it was let go until the turn lands', async () => {
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    const { slider, rerender } = render({ onCommit: () => landed });
    drag(slider, 87);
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
    drag(slider, 50, 30);
    letGo(slider);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('takes an exact angle typed into its readout, to a tenth, coming round past either end', () => {
    const { view, readout, onCommit } = render();
    type(readout()!, '-90', view);
    expect(onCommit).toHaveBeenLastCalledWith(270, 'typed');
    type(readout()!, '157.54', view);
    expect(onCommit).toHaveBeenLastCalledWith(157.5, 'typed');
    type(readout()!, '370', view);
    expect(onCommit).toHaveBeenLastCalledWith(10, 'typed');
  });

  it('turns 15° with Shift and an arrow, coming round past 360°', () => {
    const { slider, onCommit } = render({ turn: 350 });
    act(() => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowRight',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(5, 'slider');
  });

  it('gets the stops ready as the pointer comes over the row, or the focus goes into it', () => {
    const onPrepare = vi.fn();
    const { slider } = render({ onPrepare });
    act(() => {
      slider.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    });
    expect(onPrepare).toHaveBeenCalledTimes(1);
    act(() => slider.focus());
    expect(onPrepare).toHaveBeenCalledTimes(2);
  });

  it('is held, slider and readout alike, on a diagram that cannot change', () => {
    const { slider, readout } = render({ disabled: true });
    expect(slider.disabled).toBe(true);
    expect((readout() as HTMLButtonElement).disabled).toBe(true);
  });
});
