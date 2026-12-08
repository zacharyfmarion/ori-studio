/**
 * The cameras the pane asked the 3D layer for and the worker has not painted
 * yet, each with what a layer drawn with its frame needs beyond the camera
 * (the Rotate tool's rings, the floor). The worker paints a frame some time
 * after the pane asked for its camera, and the pane may ask again meanwhile;
 * a frame painted is matched to its ask by the camera's rotation, to 1e-12,
 * the newest ask first, so what is drawn with it is what was asked with it.
 *
 * Outside React: the frames come in at the worker's rate.
 */

/** How many cameras asked for, not yet painted, are kept: the worker is never more than a few behind. */
const KEPT = 8;

const SAME_ROTATION = 1e-12;

function sameRotation(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!(Math.abs(a[i]! - b[i]!) <= SAME_ROTATION)) return false;
  }
  return true;
}

export interface FoldAskedCameras<T> {
  /** A camera was asked for: `asked` is what a frame painted with it is drawn with. */
  ask: (rotation: readonly number[], asked: T) => void;
  /**
   * A frame was painted with a camera of `rotation`: what was asked with it,
   * or undefined for a camera never asked for (or asked before the last
   * {@link clear}). The cameras asked for before it are dropped, as they are
   * never painted now; it is kept, as it may be painted again (a pan).
   */
  painted: (rotation: readonly number[]) => T | undefined;
  /** Nothing asked for is drawn. */
  clear: () => void;
}

export function foldAskedCameras<T>(): FoldAskedCameras<T> {
  let queue: { rotation: readonly number[]; asked: T }[] = [];
  return {
    ask: (rotation, asked) => {
      queue.push({ rotation: [...rotation], asked });
      if (queue.length > KEPT) queue = queue.slice(queue.length - KEPT);
    },
    painted: (rotation) => {
      for (let i = queue.length - 1; i >= 0; i -= 1) {
        if (sameRotation(queue[i]!.rotation, rotation)) {
          const { asked } = queue[i]!;
          queue = queue.slice(i);
          return asked;
        }
      }
      return undefined;
    },
    clear: () => {
      queue = [];
    },
  };
}
