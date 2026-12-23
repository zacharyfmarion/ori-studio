/** A mouse on the canvas that is on screen, for tests that work a tool there. */
import { act } from 'react';
import { vi } from 'vitest';
import type { Point } from '../../lib/geometry';
import { overlayModelToCss } from '../annotations/annotationTransform';
import { cpOverlayViewStore } from '../cpOverlayViewStore';
import { resolveCpViewportCanvas } from '../cpViewportCanvas';

/** What the canvas needs that jsdom has not: WebGL and `size` by `size` of layout. Undone by `vi`'s own restoring and unstubbing. */
export function stubCanvas(size: number): void {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    getExtension: () => ({ loseContext: () => {} }),
  } as unknown as RenderingContext);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, size, size)
  );
}

/** `point` of the pattern, where the canvas now has it. */
export function clientOf(point: Point): { clientX: number; clientY: number } {
  const { x, y } = overlayModelToCss(cpOverlayViewStore.get()!.model, point);
  return { clientX: x, clientY: y };
}

export function send(type: string, point: Point, init: PointerEventInit = {}): Promise<void> {
  const canvas = resolveCpViewportCanvas()!;
  // The canvas captures the pointer; jsdom has no active pointer to capture.
  canvas.setPointerCapture = () => {};
  canvas.releasePointerCapture = () => {};
  canvas.hasPointerCapture = () => true;
  return act(async () => {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        bubbles: true,
        ...clientOf(point),
        ...init,
      })
    );
  });
}

/** Press at the first point, go through the rest and let go at the last: with one, a click. */
export async function gesture(path: readonly Point[], button = 0): Promise<void> {
  await send('pointermove', path[0]);
  await send('pointerdown', path[0], { button, buttons: button === 2 ? 2 : 1 });
  for (const point of path.slice(1)) await send('pointermove', point, { buttons: 1 });
  await send('pointerup', path.at(-1)!, { button });
}
