/**
 * The rings as each frame on screen shows them (`implementation-plans/fold-3d-hold-still.md`,
 * section 5): the route the 3D picks' overlays take (`useFoldPlacedPane`'s
 * `paint`), taken by the rings at every frame rather than only once the
 * camera settles, so they stay on the model while it turns.
 *
 * The worker paints a frame some time after the pane asked for its camera,
 * and the pane may ask again meanwhile. So the pane says, with each camera it
 * asks for, what the rings need beyond it — the room the rings are drawn in
 * (the orbit's turn alone, `foldOrbitRotation`), the fields' turn that nests
 * them, and their radius — and when a frame is painted, the rings are drawn
 * at the camera it was painted with, from what was said with that camera
 * (matched by its rotation, to 1e-12). A frame of a camera asked for before
 * the rings were up draws none.
 *
 * The rings are told only when they would be drawn differently: a frame
 * painted at the camera they were drawn at, from an ask equal to theirs, tells
 * no one. With every camera it asks for, the pane says the frame on screen
 * was painted again, so the rings come up at once and follow a Set upright;
 * during an orbit that frame is the one they are drawn at already. Chromium
 * flushes a 2D canvas to the GPU process after every task that draws on it,
 * and the two rings canvases drawn again the same at every pointer move made
 * the main thread wait on that process while the simulator kept it busy
 * (`implementation-plans/fold-3d-hold-still.md`, stage 4).
 *
 * Outside React: the frames come in at the worker's rate.
 */
import type { CameraUniforms, Mat3 } from '@treemaker/origami-simulator';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import type { FoldRing } from './foldTurnGimbal';
import { foldRingsDrawn, type FoldRingsDrawn } from './foldRotateRings';

/** What the rings need of a camera the pane asked for, beyond the camera. */
interface FoldRingsAsked {
  /** The camera's rotation, as the frame painted with it reports it. */
  rotation: readonly number[];
  room: Mat3;
  turn: FoldTurn3d;
  radius: number;
}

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

/** Equal exactly: a number, or an array of numbers element for element. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Equal exactly, field for field, every field a number or an array of them (a
 * camera, a turn): drawn from either, the rings are the same. Every field, so
 * one the projection reads later cannot be missed.
 */
function sameFields(a: object, b: object): boolean {
  if (a === b) return true;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

/** The rings' frames, as the pane feeds them and the rings read them. */
export interface FoldRingsSource {
  /** A camera was asked for, with the rings up: what they need to be drawn with it. */
  asked: (rotation: readonly number[], room: Mat3, turn: FoldTurn3d, radius: number) => void;
  /** A frame was painted with `camera`: the rings are drawn at it, when it was asked for with them. */
  painted: (camera: CameraUniforms) => void;
  /** The rings are down: nothing asked for is drawn, and nothing is shown. */
  clear: () => void;
  /** The rings as the last frame painted with them shows them; null while none was. */
  drawn: () => FoldRingsDrawn | null;
  subscribe: (listener: () => void) => () => void;
}

export function foldRingsSource(): FoldRingsSource {
  let queue: FoldRingsAsked[] = [];
  let drawn: FoldRingsDrawn | null = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  return {
    asked: (rotation, room, turn, radius) => {
      queue.push({ rotation: [...rotation], room, turn, radius });
      if (queue.length > KEPT) queue = queue.slice(queue.length - KEPT);
    },
    painted: (camera) => {
      let at = -1;
      for (let i = queue.length - 1; i >= 0; i -= 1) {
        if (sameRotation(queue[i]!.rotation, camera.rotation)) {
          at = i;
          break;
        }
      }
      if (at < 0) return;
      const asked = queue[at]!;
      // Cameras asked for before this one are never painted now; this one may be again (a pan).
      queue = queue.slice(at);
      // Drawn already, at this camera from this ask: drawing again would change nothing.
      if (
        drawn &&
        sameFields(drawn.camera, camera) &&
        sameValue(drawn.room, asked.room) &&
        sameFields(drawn.turn, asked.turn) &&
        drawn.radius === asked.radius
      )
        return;
      drawn = foldRingsDrawn(camera, asked.room, asked.radius, asked.turn);
      tell();
    },
    clear: () => {
      queue = [];
      if (drawn === null) return;
      drawn = null;
      tell();
    },
    drawn: () => drawn,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * The rings on the folded pane, while the Rotate tool turns a 3D state: what
 * they show, whether the paper covers a point, and the pending turn's verbs
 * for the picture they are up on. Stable while they are up.
 */
export interface FoldRingsBinding extends Pick<FoldRingsSource, 'drawn' | 'subscribe'> {
  /** Whether the paper is drawn at `point` of the frame `drawn` was painted for, drawn px (L5). */
  covered: (drawn: FoldRingsDrawn, point: readonly [number, number]) => boolean;
  /** A ring taken in hand: its angle now, degrees, which the drag adds its sweep to. */
  take: (ring: FoldRing) => number;
  /** The ring in hand set to `degrees`. */
  turn: (ring: FoldRing, degrees: number) => void;
  /** The ring in hand let go. */
  release: () => void;
}
