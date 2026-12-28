import { onTestFinished, vi } from 'vitest';

/** Something drawn on a canvas: a stroke, or a fill, which has no width. */
export interface CanvasPaint {
  color: string;
  width: number | null;
  /** How much of it shows, of 1. */
  alpha: number;
}

/** The size of a canvas's box, and the px of the screen a browser that knows says it covers. */
export interface CanvasBox {
  width: number;
  height: number;
  covers?: { width: number; height: number };
}

/**
 * Has the canvases of a test painted that are painted once they are laid out: jsdom lays nothing out
 * and draws nothing. Every canvas has the same `box`, without `covers` in a browser that does not
 * know it, as Safari. `frame` is the browser laying the page out, and telling whoever observes a
 * canvas and has not heard of the size it has; `last` is what one was last painted with, from when it
 * was cleared. Until `vi.unstubAllGlobals()`.
 */
export function paintedCanvases(box: CanvasBox = { width: 400, height: 300 }) {
  /** Each observer's telling, what it hears of, and what it has heard. */
  const observers = new Map<() => void, { size: () => string; heard?: string }>();
  const covers = () =>
    box.covers && [{ inlineSize: box.covers.width, blockSize: box.covers.height }];
  vi.stubGlobal('ResizeObserverEntry', {
    prototype: box.covers ? { devicePixelContentBoxSize: [] } : {},
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly tell: () => void;
      constructor(callback: ResizeObserverCallback) {
        this.tell = () => {
          const entry = { contentRect: { ...box }, devicePixelContentBoxSize: covers() };
          callback([entry as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
        };
      }
      observe(_: Element, options?: ResizeObserverOptions) {
        const ofScreen = options?.box === 'device-pixel-content-box';
        if (ofScreen && !box.covers) throw new TypeError('No such box');
        observers.set(this.tell, {
          size: () => JSON.stringify(ofScreen ? box.covers : [box.width, box.height]),
        });
      }
      disconnect() {
        observers.delete(this.tell);
      }
    }
  );

  const paintings = new Map<HTMLCanvasElement, CanvasPaint[][]>();
  const paintingsOf = (canvas: HTMLCanvasElement) => {
    if (!paintings.has(canvas)) paintings.set(canvas, []);
    return paintings.get(canvas)!;
  };
  const contextOf = (canvas: HTMLCanvasElement) => {
    const now = { fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1 };
    let transform = { a: 1, d: 1 };
    const add = (color: string, width: number | null) =>
      paintingsOf(canvas).at(-1)?.push({ color, width, alpha: now.globalAlpha });
    const calls = {
      clearRect: () => paintingsOf(canvas).push([]),
      fill: () => add(now.fillStyle, null),
      stroke: () => add(now.strokeStyle, now.lineWidth),
      setTransform: (a: number, _b: number, _c: number, d: number) => {
        transform = { a, d };
      },
      getTransform: () => transform,
    };
    return new Proxy(now, {
      get: (_, key) => Reflect.get(calls, key) ?? Reflect.get(now, key) ?? (() => {}),
    });
  };
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(function (this: HTMLCanvasElement) {
      return contextOf(this) as never;
    });
  onTestFinished(() => getContext.mockRestore());

  return {
    box,
    frame: () => {
      for (const [tell, observer] of [...observers]) {
        const size = observer.size();
        if (observer.heard === size) continue;
        observer.heard = size;
        tell();
      }
    },
    last: (canvas: HTMLCanvasElement) => paintingsOf(canvas).at(-1) ?? [],
  };
}
