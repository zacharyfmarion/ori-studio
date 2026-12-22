/**
 * Scroll a box while a drag's pointer is held at its top or bottom edge, so
 * a drag can reach what is scrolled out of view: the Steps grid's drag of its
 * cards (`useStepsGridDrag`).
 *
 * The shape of the edge scroll the import list's drag once had (`093f5e7a8`,
 * removed with that list): a band at each edge as deep as a quarter of the box,
 * at most 40px; inside it the box scrolls faster the deeper the pointer is, and
 * at full speed past the edge, at most 0.6px a millisecond — one frame's step
 * capped as for 32ms, so a stalled frame does not leap. A
 * `requestAnimationFrame` loop, since a pointer held still sends no events.
 */

/** The deepest an edge's band is; a short box's is a quarter of its height. */
export const EDGE_SCROLL_BAND_PX = 40;
/** The fastest it scrolls: with the pointer at or past the edge. */
export const EDGE_SCROLL_SPEED_PX_PER_MS = 0.6;
/** The longest frame it scrolls for. */
const MAX_FRAME_MS = 32;

/**
 * How fast a pointer at height `y` scrolls a box spanning `top` to `bottom`:
 * from -1 (up, at full speed) through 0 (outside both bands) to 1 (down).
 */
export function edgeScrollSpeed(y: number, top: number, bottom: number): number {
  const band = Math.min(EDGE_SCROLL_BAND_PX, (bottom - top) / 4);
  if (!(band > 0)) return 0;
  if (y < top + band) return -Math.min(1, (top + band - y) / band);
  if (y > bottom - band) return Math.min(1, (y - (bottom - band)) / band);
  return 0;
}

/**
 * Scroll `scroller` by its edges until stopped: each frame reads the pointer's
 * height, and `onScroll` follows every frame that moved it — where the
 * pointer is over has changed though the pointer has not. Returns the stop.
 */
export function startEdgeScroll(
  scroller: HTMLElement,
  pointerY: () => number,
  onScroll: () => void
): () => void {
  let frame = 0;
  let last: number | null = null;
  // A slow scroll moves less than a pixel a frame, which a box rounding its
  // scroll to whole pixels would drop every frame: it is carried until whole.
  let carried = 0;
  const step = (time: number) => {
    const box = scroller.getBoundingClientRect();
    const speed = edgeScrollSpeed(pointerY(), box.top, box.bottom);
    const elapsed = last === null ? 0 : Math.min(MAX_FRAME_MS, time - last);
    last = time;
    if (speed === 0) carried = 0;
    else carried += speed * elapsed * EDGE_SCROLL_SPEED_PX_PER_MS;
    const whole = Math.trunc(carried);
    if (whole !== 0) {
      carried -= whole;
      const before = scroller.scrollTop;
      scroller.scrollTop = before + whole;
      if (scroller.scrollTop !== before) onScroll();
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
