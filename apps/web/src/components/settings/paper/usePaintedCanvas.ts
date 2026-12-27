import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * A canvas as sharp as the screen at whatever size its box is, for `paint` to draw on in the box's
 * own px. It is painted again when `paint` is another one and when the box is another size: once a
 * frame, however often that is.
 */
export function usePaintedCanvas(
  paint: (context: CanvasRenderingContext2D, width: number, height: number) => void
): RefObject<HTMLCanvasElement | null> {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const context = canvas.getContext('2d');
    if (!context) return;
    // An observer that has just started says the size once the frame is laid out, before it is seen.
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width === 0 || height === 0) return;
      const density = window.devicePixelRatio || 1;
      const across = Math.round(width * density);
      const down = Math.round(height * density);
      // Setting either, to the same size too, has the browser make another canvas.
      if (canvas.width !== across) canvas.width = across;
      if (canvas.height !== down) canvas.height = down;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, across, down);
      context.scale(density, density);
      paint(context, width, height);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [paint]);
  return ref;
}
