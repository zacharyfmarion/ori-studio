/**
 * The rings a folded model is turned by in 3D, on screen (`implementation-plans/fold-3d-hold-still.md`,
 * section 5, L4, L5): where each ring is drawn in a frame the pane painted,
 * which ring a press grabs, and how far a drag has turned it. Fold's Rotate
 * tool draws them on a 3D state, and Pose's 3D view on a step's model: they
 * moved here from Fold's `foldRotateRings.ts` with no logic change, their
 * names losing Fold's prefix (`implementation-plans/pose-floor-rotation.md`,
 * section 3, L16).
 *
 * - **Where.** Each ring is a circle of {@link TURN_RING_RADIUS} times the
 *   frame's radius about the frame's centre, which the camera turns about,
 *   in the ring's plane ({@link turnRingFrame}), sampled
 *   {@link TURN_RING_SAMPLES} times and projected through the camera the
 *   frame was drawn with. The room — the display axes, which the rings
 *   belong to — is seen through the orbit alone (`roomRotation`), never
 *   through the turn the model is shown with, so the rings stay where they
 *   are while the model turns inside them. A sample is on the ring's near
 *   half when it is no farther from the eye than the centre, and a segment
 *   is on the half its first sample is on ({@link isTurnRingSegmentFar}),
 *   both where it is drawn and where it grabs.
 * - **Grab (L4, L5).** A press grabs the ring nearest it within
 *   {@link TURN_RING_GRAB_PX} CSS px, {@link TURN_RING_GRAB_TOUCH_PX} for a
 *   finger. A far half scores {@link TURN_RING_FAR_PX} CSS px more, so a near
 *   half wins a tie; and where the paper covers the press, a far half, drawn
 *   under the paper, is not there to grab. The paper is asked once at most,
 *   and only when a far half would win.
 * - **Drag.** The sweep about the ring's axis, measured where the line of sight
 *   through the pointer meets the ring's plane; a ring seen nearly edge-on
 *   (|eye·axis| < {@link TURN_RING_GRAZING}) is dragged along its screen
 *   tangent instead, where a plane seen edge-on would measure nothing.
 *
 * Points are in the drawn frame's device px (`CameraUniforms`), which a
 * caller reaches from the page through `pointerInDrawnFrame` (`roomCamera.ts`).
 *
 * Pure.
 */
import { projectViewPoint, type CameraUniforms, type Mat3 } from '@treemaker/origami-simulator';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../folded3dFrame';
import { applyMat3, cross, dot, type Vec3 } from '../roomCamera';
import {
  TURN_RINGS,
  turnRingFrame,
  type Turn3d,
  type TurnRing,
  type TurnRingFrame,
} from './turnGimbal';

/** Samples round a ring. */
export const TURN_RING_SAMPLES = 144;
/** A ring's radius, as a share of the frame's: just outside the model at every orbit. */
export const TURN_RING_RADIUS = 1.12;
/** How near a press must be to a ring to grab it, CSS px: a mouse or a pen (L4). */
export const TURN_RING_GRAB_PX = 6;
/** The same for a finger (L4). */
export const TURN_RING_GRAB_TOUCH_PX = 22;
/** What a far half adds to its distance, CSS px: a near half wins a tie (L5). */
export const TURN_RING_FAR_PX = 3;
/** Below this |eye·axis| a ring is seen nearly edge-on, and dragged along its tangent (L5). */
export const TURN_RING_GRAZING = 0.22;

/** A sample of a ring on screen. */
export interface TurnRingSample {
  x: number;
  y: number;
  /** On the near half: no farther from the eye than the centre. */
  front: boolean;
}

/** One ring as a frame drew it. */
export interface TurnRingDrawn {
  frame: TurnRingFrame;
  /** {@link TURN_RING_SAMPLES} + 1 samples, the last the first again. */
  samples: readonly TurnRingSample[];
}

/** The rings as one painted frame shows them. */
export interface TurnRingsDrawn {
  /** The camera the frame was drawn with. */
  camera: CameraUniforms;
  /** The display axes in view space: the orbit's turn alone (`roomRotation`). */
  room: Mat3;
  /** A ring's radius, in the camera's world units. */
  radius: number;
  /** The fields' turn the rings were drawn for: what nests them. */
  turn: Turn3d;
  rings: Readonly<Record<TurnRing, TurnRingDrawn>>;
}

/** A display direction scaled to the ring, in view space. */
function viewOf(room: Mat3, display: Vec3, radius: number): [number, number, number] {
  const v = applyMat3(room, display);
  return [v[0] * radius, v[1] * radius, v[2] * radius];
}

/** Where a ring's point at angle `t` lies in the display axes, unscaled. */
function pointOn(frame: TurnRingFrame, t: number): Vec3 {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [
    c * frame.u[0] + s * frame.w[0],
    c * frame.u[1] + s * frame.w[1],
    c * frame.u[2] + s * frame.w[2],
  ];
}

/**
 * A ring's radius for the frame `camera` drew, in its world units: for a view
 * whose framing follows its model, and so is known only once a frame is drawn.
 * The eye stands a fixed number of the frame's radii back (`cameraUniforms`),
 * which is where the radius is read from.
 */
export function turnRingRadiusIn(camera: Pick<CameraUniforms, 'camDist'>): number {
  return (TURN_RING_RADIUS * camera.camDist) / FOLDED_3D_CAMERA_DISTANCE_FACTOR;
}

/** The rings as a frame drawn with `camera` shows them, for the fields' turn `turn`. */
export function turnRingsDrawn(
  camera: CameraUniforms,
  room: Mat3,
  radius: number,
  turn: Turn3d
): TurnRingsDrawn {
  const ring = (key: TurnRing): TurnRingDrawn => {
    const frame = turnRingFrame(turn, key);
    const samples: TurnRingSample[] = [];
    for (let i = 0; i <= TURN_RING_SAMPLES; i += 1) {
      const view = viewOf(room, pointOn(frame, (i / TURN_RING_SAMPLES) * 2 * Math.PI), radius);
      const [x, y] = projectViewPoint(view, camera);
      samples.push({ x, y, front: view[2] >= -1e-9 * radius });
    }
    return { frame, samples };
  };
  return {
    camera,
    room,
    radius,
    turn,
    rings: { frontBack: ring('frontBack'), leftRight: ring('leftRight'), spin: ring('spin') },
  };
}

/**
 * Whether the segment from sample `i` to the next is on the far half. One
 * that crosses between the halves goes with its first sample, so the far and
 * near canvases each draw it or not, never both, and a press grabs it as the
 * half it is drawn on.
 */
export function isTurnRingSegmentFar(samples: readonly TurnRingSample[], i: number): boolean {
  return !samples[i]!.front;
}

function distanceToSegment(
  point: readonly [number, number],
  a: TurnRingSample,
  b: TurnRingSample
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 > 0
      ? Math.max(0, Math.min(1, ((point[0] - a.x) * dx + (point[1] - a.y) * dy) / length2))
      : 0;
  return Math.hypot(point[0] - (a.x + t * dx), point[1] - (a.y + t * dy));
}

/** A ring a press grabs, and where on it. */
export interface TurnRingHit {
  ring: TurnRing;
  /** The sample the nearest segment starts at. */
  sample: number;
}

/**
 * The ring a press at `point` grabs, within `grab` CSS px; null where it grabs
 * none, and the press orbits. `cssPx` is the drawn frame's px per CSS px, as
 * the reach and a far half's handicap are given in CSS px and `point` in the
 * frame's px. `covered` says whether the paper is drawn at `point`: asked once
 * at most, only when a far half would win.
 */
export function turnRingAt(
  drawn: TurnRingsDrawn,
  point: readonly [number, number],
  grab: number,
  cssPx: number,
  covered: () => boolean
): TurnRingHit | null {
  const reach = grab * cssPx;
  const handicap = TURN_RING_FAR_PX * cssPx;
  const best = (skipFar: boolean) => {
    let found: (TurnRingHit & { score: number; far: boolean }) | null = null;
    for (const ring of TURN_RINGS) {
      const samples = drawn.rings[ring].samples;
      for (let i = 0; i + 1 < samples.length; i += 1) {
        const far = isTurnRingSegmentFar(samples, i);
        if (skipFar && far) continue;
        const distance = distanceToSegment(point, samples[i]!, samples[i + 1]!);
        if (distance > reach) continue;
        const score = distance + (far ? handicap : 0);
        if (!found || score < found.score) found = { ring, sample: i, score, far };
      }
    }
    return found;
  };
  const any = best(false);
  if (!any) return null;
  // A far half drawn under the paper is not there where the paper covers it.
  const hit = any.far && covered() ? best(true) : any;
  return hit ? { ring: hit.ring, sample: hit.sample } : null;
}

/** The line of sight through a point of the frame, in view space: from the eye, through the frame's centre plane. */
function rayAt(
  camera: CameraUniforms,
  point: readonly [number, number]
): { origin: Vec3; direction: Vec3 } {
  const principal = camera.principal ?? [0, 0];
  // Inverse of `projectViewPoint` at depth 0, where the perspective factor is 1.
  const qx = (point[0] - camera.width / 2 - principal[0]) / camera.scale;
  const qy = -(point[1] - camera.height / 2 - principal[1]) / camera.scale;
  const origin: Vec3 = [0, 0, camera.camDist];
  return { origin, direction: [qx, qy, -camera.camDist] };
}

/** The angle about a ring's axis of where the line of sight through `point` meets the ring's plane; null edge-on. */
export function turnRingAngleAt(
  drawn: Pick<TurnRingsDrawn, 'camera' | 'room'>,
  frame: TurnRingFrame,
  point: readonly [number, number]
): number | null {
  const { origin, direction } = rayAt(drawn.camera, point);
  const normal = applyMat3(drawn.room, frame.axis);
  const along = dot(direction, normal);
  if (Math.abs(along) < 1e-9 * Math.hypot(...direction)) return null;
  const t = -dot(origin, normal) / along;
  const hit: Vec3 = [
    origin[0] + t * direction[0],
    origin[1] + t * direction[1],
    origin[2] + t * direction[2],
  ];
  // Back to the display axes, where the ring's frame is.
  const display = applyMat3(transpose(drawn.room), hit);
  return Math.atan2(dot(display, frame.w), dot(display, frame.u));
}

function transpose(m: Mat3): Mat3 {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

/** A ring in hand: what a drag measures its sweep from. */
export interface TurnRingDrag {
  ring: TurnRing;
  /** The ring's angle when the drag began, degrees. */
  start: number;
  frame: TurnRingFrame;
  camera: CameraUniforms;
  room: Mat3;
  /** Where the press was, drawn px. */
  from: readonly [number, number];
  /** The sweep so far, radians, and the angle last measured: on the ring's plane. */
  plane: { last: number; swept: number } | null;
  /** Px on screen per radian along the ring at the grab: the tangent a ring seen edge-on is dragged along. */
  tangent: readonly [number, number] | null;
}

/** Take a ring in hand at a press that grabbed it. */
export function turnRingDragStart(
  drawn: TurnRingsDrawn,
  hit: TurnRingHit,
  point: readonly [number, number],
  start: number
): TurnRingDrag {
  const { frame } = drawn.rings[hit.ring];
  const { direction } = rayAt(drawn.camera, point);
  const length = Math.hypot(...direction);
  const eye = applyMat3(transpose(drawn.room), [
    direction[0] / length,
    direction[1] / length,
    direction[2] / length,
  ]);
  const grazing = Math.abs(dot(eye, frame.axis)) < TURN_RING_GRAZING;
  const angle = grazing ? null : turnRingAngleAt(drawn, frame, point);
  const base = {
    ring: hit.ring,
    start,
    frame,
    camera: drawn.camera,
    room: drawn.room,
    from: point,
  };
  if (angle !== null) return { ...base, plane: { last: angle, swept: 0 }, tangent: null };
  // Edge-on: along the ring's screen tangent at the grab, a thousandth of a radian measured.
  const grab = pointOn(frame, (hit.sample / TURN_RING_SAMPLES) * 2 * Math.PI);
  const along = cross(frame.axis, grab);
  const step = 1e-3;
  const project = (display: Vec3) =>
    projectViewPoint(viewOf(drawn.room, display, drawn.radius), drawn.camera);
  const a = project(grab);
  const b = project([
    grab[0] + step * along[0],
    grab[1] + step * along[1],
    grab[2] + step * along[2],
  ]);
  let tangent: [number, number] = [(b[0] - a[0]) / step, (b[1] - a[1]) / step];
  if (Math.hypot(tangent[0], tangent[1]) < 1) {
    // A ring seen end-on round its grab: up the screen turns it, a ring's radius per radian.
    tangent = [0, -Math.max(40, drawn.radius * drawn.camera.scale)];
  }
  return { ...base, plane: null, tangent };
}

const DEGREE = Math.PI / 180;

/** The sweep of a drag at `point`, degrees, and the drag carried on to it. */
export function turnRingDragMove(
  drag: TurnRingDrag,
  point: readonly [number, number]
): { drag: TurnRingDrag; swept: number } {
  if (drag.plane) {
    const now = turnRingAngleAt(drag, drag.frame, point);
    if (now === null) return { drag, swept: drag.plane.swept / DEGREE };
    const step = Math.atan2(Math.sin(now - drag.plane.last), Math.cos(now - drag.plane.last));
    const swept = drag.plane.swept + step;
    return { drag: { ...drag, plane: { last: now, swept } }, swept: swept / DEGREE };
  }
  const [tx, ty] = drag.tangent ?? [0, -1];
  const radians =
    ((point[0] - drag.from[0]) * tx + (point[1] - drag.from[1]) * ty) / (tx * tx + ty * ty);
  return { drag, swept: radians / DEGREE };
}
