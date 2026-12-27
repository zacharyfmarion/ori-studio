import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Slider } from './Slider';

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
  host.remove();
});

function render(props: Partial<Parameters<typeof Slider>[0]> = {}) {
  const onChange = vi.fn();
  act(() =>
    root.render(
      <Slider aria-label="Width" min={1} max={5} value={2} onChange={onChange} {...props} />
    )
  );
  return { slider: host.querySelector<HTMLInputElement>('input[aria-label="Width"]')!, onChange };
}

describe('a slider', () => {
  it('gives its caller a number as it is dragged', () => {
    const { slider, onChange } = render();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '4');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(4);
  });

  it('fills its track up to its value, or with the paint its caller draws under it', () => {
    expect(render().slider.style.getPropertyValue('--track')).toContain('0% 25%');
    // One with nowhere to go has nothing to fill.
    expect(render({ max: 1 }).slider.style.getPropertyValue('--track')).toContain('0% 0%');
    const { slider } = render({ background: 'transparent' });
    expect(slider.style.getPropertyValue('--track')).toBe('transparent');
  });

  it('is its usual size unless it is asked for a finger’s', () => {
    expect(render().slider.dataset.size).toBeUndefined();
    expect(render({ size: 'lg' }).slider.dataset.size).toBe('lg');
  });
});
