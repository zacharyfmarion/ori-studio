import { onTestFinished, vi } from 'vitest';

/** Something drawn on a canvas: a stroke, or a fill, which has no width. */
export interface CanvasPaint {
  color: string;
  width: number | null;
}

/**
 * Has the canvases of a test painted that are painted once they are laid out: jsdom lays nothing out
 * and draws nothing. Every canvas has the same `box`; `frame` is the browser laying the page out, and
 * telling whoever has just started to observe a canvas; `last` is what one was last painted with, from
 * when it was cleared.
 */
export function paintedCanvases(box = { left: 0, top: 0, width: 400, height: 300 }) {
  const untold = new Set<() => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly tell: () => void) {}
      observe() {
        untold.add(this.tell);
      }
      disconnect() {
        untold.delete(this.tell);
      }
    }
  );

  const paintings = new Map<HTMLCanvasElement, CanvasPaint[][]>();
  const paintingsOf = (canvas: HTMLCanvasElement) => {
    if (!paintings.has(canvas)) paintings.set(canvas, []);
    return paintings.get(canvas)!;
  };
  const contextOf = (canvas: HTMLCanvasElement) => {
    const now = { fillStyle: '', strokeStyle: '', lineWidth: 1 };
    const add = (paint: CanvasPaint) => paintingsOf(canvas).at(-1)?.push(paint);
    const calls = {
      clearRect: () => paintingsOf(canvas).push([]),
      fill: () => add({ color: now.fillStyle, width: null }),
      stroke: () => add({ color: now.strokeStyle, width: now.lineWidth }),
    };
    return new Proxy(now, {
      get: (_, key) => Reflect.get(calls, key) ?? Reflect.get(now, key) ?? (() => {}),
    });
  };
  const spies = [
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement
    ) {
      return contextOf(this) as never;
    }),
    vi
      .spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(box.left, box.top, box.width, box.height)),
  ];
  onTestFinished(() => {
    spies.forEach((spy) => spy.mockRestore());
  });

  return {
    box,
    frame: () => {
      const told = [...untold];
      untold.clear();
      told.forEach((tell) => tell());
    },
    last: (canvas: HTMLCanvasElement) => paintingsOf(canvas).at(-1) ?? [],
    times: (canvas: HTMLCanvasElement) => paintingsOf(canvas).length,
  };
}
