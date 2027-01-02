/**
 * "Show this region in Edit", asked for from a surface the crease-pattern
 * canvas is not on — the Diagram's Open in Edit. The canvas may not be mounted
 * when it is asked, so the request is latched here and taken by the canvas on
 * its first frame with a viewport to frame in, through the same framing rule
 * as a jump to a diagnostic (`frameUserCameraOnBounds`). A canvas that is
 * mounted draws only on demand, so a request also asks it for a frame.
 *
 * Send to Edit asks with `fit`: the pattern it just merged in is fitted to the
 * viewport — zooming out as well as in — rather than jumped to, because the
 * merge lands it beside whatever was already there, often off screen.
 *
 * The newest request wins; taking one clears it.
 */
import type { FoldedSourceBounds } from '../../engine/oristudioCpTypes';

export interface CpRegionFocus {
  bounds: FoldedSourceBounds;
  /**
   * Fit `bounds` to the viewport, as Fit does the document, instead of the
   * jump-to-diagnostic framing that never zooms out.
   */
  fit: boolean;
}

let pending: CpRegionFocus | null = null;
const listeners = new Set<() => void>();

export function requestCpRegionFocus(
  bounds: FoldedSourceBounds,
  options: { fit?: boolean } = {}
): void {
  pending = { bounds: { ...bounds }, fit: options.fit === true };
  for (const listener of [...listeners]) listener();
}

/** Hear a request as it is made: a mounted canvas draws, and takes it. Returns the unsubscribe. */
export function subscribeCpRegionFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The region waiting to be framed, if any; taking it clears it. */
export function takeCpRegionFocus(): CpRegionFocus | null {
  const taken = pending;
  pending = null;
  return taken;
}
