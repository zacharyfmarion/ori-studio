import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';

/** Hears of the screen having more px, or fewer: the window is on another one, or is zoomed. */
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
  return () => stop();
}

const densityNow = () => window.devicePixelRatio || 1;

/**
 * A canvas as sharp as the screen at whatever size its box is, for `paint` to draw on in the box's
 * own px. It is painted again when `paint` is another one, when the box is another size and when the
 * screen is another density: once a frame, however often that is. Its box is to be in whole px, with
 * `round()`: Safari has a canvas on whole ones, and blurs it by stretching it to them.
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
    const observer = new ResizeObserver(() => {
      const { left, top, right, bottom, width, height } = canvas.getBoundingClientRect();
      if (width === 0 || height === 0) return;
      // The px of the screen it covers. The browser has its edges on whole ones, and would stretch a
      // canvas of one more or fewer to fit: every line of it would be blurred.
      const across = Math.round(right * density) - Math.round(left * density);
      const down = Math.round(bottom * density) - Math.round(top * density);
      // Setting either, to the same size too, has the browser make another canvas.
      if (canvas.width !== across) canvas.width = across;
      if (canvas.height !== down) canvas.height = down;
      context.setTransform(across / width, 0, 0, down / height, 0, 0);
      context.clearRect(0, 0, width, height);
      paint(context, width, height);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [density, paint]);
  return ref;
}
