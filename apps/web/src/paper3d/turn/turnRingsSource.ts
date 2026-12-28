/**
 * The rings as each frame on screen shows them (`implementation-plans/fold-3d-hold-still.md`,
 * section 5): the route the 3D picks' overlays take (Fold's
 * `useFoldPlacedPane`'s `paint`), taken by the rings at every frame rather
 * than only once the camera settles, so they stay on the model while it
 * turns. It moved here from Fold's `foldRingsSource.ts` with no logic change,
 * its names losing Fold's prefix, so Pose's 3D view feeds its rings the same
 * way (`implementation-plans/pose-floor-rotation.md`, section 3, L16).
 *
 * The worker paints a frame some time after the pane asked for its camera,
 * and the pane may ask again meanwhile. So the pane says, with each camera it
 * asks for, what the rings need beyond it — the room the rings are drawn in
 * (the orbit's turn alone, `roomRotation`), the fields' turn that nests
 * them, and their radius — and when a frame is painted, the rings are drawn
 * at the camera it was painted with, from what was said with that camera
 * (matched by its rotation, to 1e-12: `askedCameras`, which the floor's
 * frames take too). A frame of a camera asked for before the rings were up
 * draws none.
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
import { askedCameras } from '../askedCameras';
import type { Turn3d, TurnRing } from './turnGimbal';
import { turnRingsDrawn, type TurnRingsDrawn } from './turnRings';

/**
 * How far out the rings stand, in the camera's world units: a number, or read
 * off the camera a frame was painted with (`turnRingRadiusIn`), for a view
 * whose framing moves between the ask and the frame.
 */
export type TurnRingsRadius = number | ((camera: CameraUniforms) => number);

/** What the rings need of a camera the pane asked for, beyond the camera. */
interface TurnRingsAsked {
  room: Mat3;
  turn: Turn3d;
  radius: TurnRingsRadius;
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
export interface TurnRingsSource {
  /** A camera was asked for, with the rings up: what they need to be drawn with it. */
  asked: (rotation: readonly number[], room: Mat3, turn: Turn3d, radius: TurnRingsRadius) => void;
  /** A frame was painted with `camera`: the rings are drawn at it, when it was asked for with them. */
  painted: (camera: CameraUniforms) => void;
  /** The rings are down: nothing asked for is drawn, and nothing is shown. */
  clear: () => void;
  /** The rings as the last frame painted with them shows them; null while none was. */
  drawn: () => TurnRingsDrawn | null;
  subscribe: (listener: () => void) => () => void;
}

export function turnRingsSource(): TurnRingsSource {
  const asks = askedCameras<TurnRingsAsked>();
  let drawn: TurnRingsDrawn | null = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  return {
    asked: (rotation, room, turn, radius) => asks.ask(rotation, { room, turn, radius }),
    painted: (camera) => {
      const asked = asks.painted(camera.rotation);
      if (!asked) return;
      const radius = typeof asked.radius === 'number' ? asked.radius : asked.radius(camera);
      // Drawn already, at this camera from this ask: drawing again would change nothing.
      if (
        drawn &&
        sameFields(drawn.camera, camera) &&
        sameValue(drawn.room, asked.room) &&
        sameFields(drawn.turn, asked.turn) &&
        drawn.radius === radius
      )
        return;
      drawn = turnRingsDrawn(camera, asked.room, radius, asked.turn);
      tell();
    },
    clear: () => {
      asks.clear();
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
 * The rings on a pane while they are up (on Fold's folded pane, while the
 * Rotate tool turns a 3D state): what they show, whether the paper covers a
 * point, and the pending turn's verbs for the picture they are up on. Stable
 * while they are up.
 */
export interface TurnRingsBinding extends Pick<TurnRingsSource, 'drawn' | 'subscribe'> {
  /** Whether the paper is drawn at `point` of the frame `drawn` was painted for, drawn px (L5). */
  covered: (drawn: TurnRingsDrawn, point: readonly [number, number]) => boolean;
  /** A ring taken in hand: its angle now, degrees, which the drag adds its sweep to. */
  take: (ring: TurnRing) => number;
  /** The ring in hand set to `degrees`. */
  turn: (ring: TurnRing, degrees: number) => void;
  /** The ring in hand let go. */
  release: () => void;
}
