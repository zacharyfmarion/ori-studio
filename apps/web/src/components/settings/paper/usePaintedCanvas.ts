import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';

/** Hears of the screen having more px, or fewer: the window is on another one, or the page is zoomed. */
function onDensityChange(onChange: () => void): () => void {
  let stop = () => {};
  // A query is of the one density: another is asked for each it comes to.
  const ask = () => {
    const list = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`);
    const changed = () => {
      stop();
      ask();
      onChange();
    };
    list?.addEventListener('change', changed);
    stop = () => list?.removeEventListener('change', changed);
  };
  ask();
  // Safari tells no query of a zoom, but it is one of the window's size too.
  window.addEventListener('resize', onChange);
  return () => {
    stop();
    window.removeEventListener('resize', onChange);
  };
}

const densityNow = () => window.devicePixelRatio || 1;

/**
 * Has an observer hear of a box covering other px of the screen, as it does by moving too. Safari has
 * no such thing, and throws if it is asked for it.
 */
const coveringPx = (): ResizeObserverOptions | undefined =>
  'devicePixelContentBoxSize' in ResizeObserverEntry.prototype
    ? { box: 'device-pixel-content-box' }
    : undefined;

/**
 * The px of the screen along a side of a box. A canvas of one more or fewer is stretched to fit, and
 * every line of it is blurred: where the browser says how many they are, it is not worked out.
 * Chrome says the box's own, though, while it imitates another screen (its device mode).
 */
function pxAlong(side: number, density: number, said: number | undefined): number {
  const worked = side * density;
  return said !== undefined && Math.abs(said - worked) < 1 ? said : Math.round(worked);
}

/**
 * A canvas as sharp as the screen at whatever size its box is, for `paint` to draw on in the box's
 * own px. It is painted again when `paint` is another one, when the box covers more px of the screen
 * or fewer, and when the screen is of another density: once a frame, however often that is. Its box
 * is to be in whole px, with `round()`: Safari has a canvas on whole ones, and stretches it to them.
 */
export function usePaintedCanvas(
  paint: (context: CanvasRenderingContext2D, width: number, height: number) => void
): RefObject<HTMLCanvasElement | null> {
  const ref = useRef<HTMLCanvasElement>(null);
  const density = useSyncExternalStore(onDensityChange, densityNow);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const context = canvas.getContext('2d');
    if (!context) return;
    // An observer that has just started says the size once the frame is laid out, before it is seen.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width === 0 || height === 0) return;
      const said = entry.devicePixelContentBoxSize?.[0];
      const across = pxAlong(width, density, said?.inlineSize);
      const down = pxAlong(height, density, said?.blockSize);
      // Setting either, to the same size too, has the browser make another canvas.
      if (canvas.width !== across) canvas.width = across;
      if (canvas.height !== down) canvas.height = down;
      context.setTransform(across / width, 0, 0, down / height, 0, 0);
      context.clearRect(0, 0, width, height);
      paint(context, width, height);
    });
    observer.observe(canvas, coveringPx());
    return () => observer.disconnect();
  }, [density, paint]);
  return ref;
}
