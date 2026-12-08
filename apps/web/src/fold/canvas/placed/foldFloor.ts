/**
 * The floor in Fold's 3D pane (`implementation-plans/fold-3d-hold-still.md`,
 * L31–L34; owner, 2026-12-08: "can you actually render a semi-transparent
 * floor plane?"): a square in the room, under the model, drawn as a DOM layer
 * of its own between the pane's ground and the paper and placed by the
 * homography that carries it onto the frame on screen, as
 * `foldFlatHomography` carries the flat picture. It is never in the mesh, so
 * no paper pixel, no pick and no capture changes.
 *
 * - **Height (L32).** The paper's lowest point as drawn: the least height
 *   over the posed mesh's vertices, the shown turn composed. That is the
 *   table, z = 0, wherever no paper hangs below the held face. Every point of
 *   the paper is on it or above it, so from an eye above it, drawing it under
 *   the paper is the true depth order.
 * - **Extent (L33).** A square of half-side 1.6 r about the point under the
 *   pivot, r the camera frame's radius, showing a disc as wide (its look is
 *   the module's). A corner within a tenth of the eye's distance of the eye
 *   draws no floor, so the map is never drawn wrapped.
 * - **Fade (L33),** from the camera alone: none within 5° of straight down,
 *   full from 20°; none while the eye is 1° or less above the floor's plane
 *   as seen from its centre, full from 6°. So it is not drawn at the top
 *   view, and never from below, where it would be in front of the paper.
 *
 * Lengths are the camera's (kernel units), about the camera's centre, the
 * pivot; the room is the display frame as the orbit turns it
 * (`foldOrbitRotation`), z up off the table.
 *
 * Pure: no React, no DOM, no worker.
 */
import { transposeMat3, type CameraUniforms, type Mat3 } from '@treemaker/origami-simulator';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../../paper3d/folded3dFrame';
import type { Folded3dMesh } from '../../../paper3d/folded3dMesh';
import { foldAskedCameras } from './foldAskedCameras';
import {
  applyMat3,
  displayToOrbitDirection,
  foldHomographyMatrix3d,
  type FoldHomography,
  type Vec3,
} from './foldPlacedCamera';

/** The square's half-side, and the disc's radius, in the camera frame's radii (L33). */
export const FOLD_FLOOR_EXTENT = 1.6;

/** A corner nearer the eye than this share of the eye's distance draws no floor (L33). */
export const FOLD_FLOOR_NEAREST = 0.1;

/** Degrees off straight down: no floor up to the first, all of it from the second (L33). */
export const FOLD_FLOOR_OFF_DOWN: readonly [number, number] = [5, 20];

/** Degrees the eye is above the floor's plane, seen from its centre: none up to the first, all from the second (L33). */
export const FOLD_FLOOR_ABOVE: readonly [number, number] = [1, 6];

const DEGREES = 180 / Math.PI;

/** Below this an angle off an end of a fade is rounding, degrees: the eye at 5° is at 5°. */
const ANGLE_TIE = 1e-9;

/** 0 up to `from`, 1 from `to`, linear between. */
function ramp(value: number, [from, to]: readonly [number, number]): number {
  if (!(value > from + ANGLE_TIE)) return 0;
  if (value >= to - ANGLE_TIE) return 1;
  return (value - from) / (to - from);
}

/** The room's up, the display's z, in the mesh's own basis under the camera's `orient` (`foldHomeOrient`). */
export function foldFloorUp(orient: Mat3): Vec3 {
  return applyMat3(transposeMat3(orient), displayToOrbitDirection([0, 0, 1]));
}

/**
 * The floor's height (L32): how far above the camera's centre the lowest
 * point of the paper as drawn lies, in the mesh's units — the least
 * `up · (p − center)` over its vertices `p`, `up` from {@link foldFloorUp}.
 * Null for a mesh with no vertices: no paper, no floor.
 */
export function foldFloorHeight(
  mesh: Pick<Folded3dMesh, 'positions' | 'center'>,
  up: Vec3
): number | null {
  const { positions, center } = mesh;
  const [cx, cy, cz] = center;
  const [ux, uy, uz] = up;
  let least = Infinity;
  for (let at = 0; at + 2 < positions.length; at += 3) {
    const height =
      ux * (positions[at]! - cx) + uy * (positions[at + 1]! - cy) + uz * (positions[at + 2]! - cz);
    if (height < least) least = height;
  }
  return least === Infinity ? null : least;
}

/** What of a frame's camera places the floor: as `CameraUniforms` has it. */
export type FoldFloorCamera = Pick<
  CameraUniforms,
  'camDist' | 'scale' | 'width' | 'height' | 'principal'
>;

/** Where the floor is drawn in one frame. */
export interface FoldFloorPlacement {
  /**
   * The square onto the frame, px: the unit square, (0, 0) its corner at the
   * room's −x and +y and (1, 1) at +x and −y, so it is the right way up at the
   * top view (row-major, as {@link FoldHomography}).
   */
  homography: FoldHomography;
  /** The frame's size, px: the box it is stretched over is the floor's. */
  width: number;
  height: number;
  /** The fade (L33): above 0, at most 1. */
  opacity: number;
}

/** How opaque the floor is (L33), from where the eye is in the room; `floor` as {@link foldFloorHeight}. */
export function foldFloorOpacity(room: Mat3, distance: number, floor: number): number {
  // The eye, seen from the pivot: the room's direction the view's depth axis points along.
  const eye: Vec3 = [room[6], room[7], room[8]];
  const offDown = Math.acos(Math.min(1, Math.max(-1, eye[2]))) * DEGREES;
  // The eye's elevation above the floor's plane, seen from the floor's centre (0, 0, floor).
  const above =
    Math.atan2(distance * eye[2] - floor, Math.hypot(distance * eye[0], distance * eye[1])) *
    DEGREES;
  return ramp(offDown, FOLD_FLOOR_OFF_DOWN) * ramp(above, FOLD_FLOOR_ABOVE);
}

/**
 * The floor in a frame drawn with `camera`, turned in `room` (the orbit's
 * turn, the 2D camera's roll included: `foldOrbitRotation`), `floor` above
 * the camera's centre ({@link foldFloorHeight}); null where none is drawn:
 * faded out, a corner too near the eye, or no paper.
 *
 * A point `q` of the room, about the pivot, is drawn as the core draws a
 * vertex (`projectViewPoint`): `v = room · q`, `w = d − v.z`, and the point
 * at `c + scale · d · (v.x, −v.y) / w`, `c` where the pivot is drawn. The
 * floor's points are affine in the square's `(u, v)`, so the map is a
 * homography.
 */
export function foldFloorPlacement(
  camera: FoldFloorCamera,
  room: Mat3,
  floor: number | null
): FoldFloorPlacement | null {
  if (floor === null || !Number.isFinite(floor)) return null;
  const distance = camera.camDist;
  const opacity = foldFloorOpacity(room, distance, floor);
  if (!(opacity > 0)) return null;
  // The frame's radius: the eye stands this many of them back (`cameraUniforms`).
  const half = (FOLD_FLOOR_EXTENT * distance) / FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  // The square's point (u, v) is q = (half · (2u − 1), half · (1 − 2v), floor); each view coordinate affine in (u, v, 1).
  const row = (i: number): Vec3 => {
    const x = room[i * 3]!;
    const y = room[i * 3 + 1]!;
    const z = room[i * 3 + 2]!;
    return [2 * half * x, -2 * half * y, half * (y - x) + floor * z];
  };
  const vx = row(0);
  const vy = row(1);
  const vz = row(2);
  const w: Vec3 = [-vz[0], -vz[1], distance - vz[2]];
  // The corner guard, at (0, 0), (1, 0), (0, 1) and (1, 1): w is affine, so it is least at one of them.
  const nearest = Math.min(w[2], w[0] + w[2], w[1] + w[2], w[0] + w[1] + w[2]);
  if (!(nearest >= FOLD_FLOOR_NEAREST * distance)) return null;
  const cx = camera.width / 2 + (camera.principal?.[0] ?? 0);
  const cy = camera.height / 2 + (camera.principal?.[1] ?? 0);
  const k = camera.scale * distance;
  const h = [
    cx * w[0] + k * vx[0],
    cx * w[1] + k * vx[1],
    cx * w[2] + k * vx[2],
    cy * w[0] - k * vy[0],
    cy * w[1] - k * vy[1],
    cy * w[2] - k * vy[2],
    w[0],
    w[1],
    w[2],
  ];
  const norm = h[8]!;
  return {
    homography: h.map((value) => value / norm) as unknown as FoldHomography,
    width: camera.width,
    height: camera.height,
    opacity,
  };
}

/**
 * The CSS transform that draws a placement on a square element `side` CSS px
 * wide, origin at its top left, in a box `box` CSS px that the frame is
 * stretched over, as the paper's bitmap is.
 */
export function foldFloorTransform(
  placement: FoldFloorPlacement,
  box: { width: number; height: number },
  side: number
): string {
  const { homography: h, width, height } = placement;
  const sx = box.width / width;
  const sy = box.height / height;
  // S · H · N⁻¹: the element's px to the unit square, the square onto the frame, the frame's px to the box's.
  return foldHomographyMatrix3d([
    (sx * h[0]) / side,
    (sx * h[1]) / side,
    sx * h[2],
    (sy * h[3]) / side,
    (sy * h[4]) / side,
    sy * h[5],
    h[6] / side,
    h[7] / side,
    h[8],
  ]);
}

function samePlacement(a: FoldFloorPlacement | null, b: FoldFloorPlacement | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.opacity === b.opacity &&
    a.homography.every((value, k) => value === b.homography[k])
  );
}

/**
 * What a frame draws that sets the floor's height besides its camera: the
 * mesh, by identity, and the spread it is posed at. Two frames of one
 * rotation can differ in it (a step at an unchanged orbit, another spread),
 * so a frame that says it is matched to the camera asked for with it.
 */
export interface FoldFloorScene {
  mesh: object;
  amount: number | undefined;
}

/** What a frame painted with a camera asked for shows the floor with. */
interface FoldFloorAsked {
  room: Mat3;
  floor: number | null;
  scene: FoldFloorScene | null;
}

/**
 * The floor as the frame on screen shows it (L31): fed by the pane, read by
 * the floor's layer. On the worker's drawer the pane says, with each camera
 * it asks for, the room, the floor's height a frame painted with it shows and
 * the scene it is drawn from, and the floor follows each frame painted, at
 * the camera it was painted with, from the ask of that camera and scene
 * (`foldAskedCameras`, as the rings do): never ahead of the paper, nor at the
 * next state's height under the last state's frame. A picture on screen at
 * once (the main-thread picture, a flat picture turned) places it at once.
 * The layer is told only when the floor moves.
 *
 * Outside React: the frames come in at the worker's rate.
 */
export interface FoldFloorSource {
  /**
   * A camera was asked of the worker: a frame painted with it from `scene`
   * shows the floor in `room`, `floor` above its centre.
   */
  asked: (
    rotation: readonly number[],
    room: Mat3,
    floor: number | null,
    scene?: FoldFloorScene | null
  ) => void;
  /**
   * A frame was painted with `camera`, from `scene` when the worker says: the
   * floor at it, from what was asked with that camera for that scene.
   */
  painted: (camera: CameraUniforms, scene?: FoldFloorScene | null) => void;
  /** A picture on screen now, drawn at `camera`: the floor with it. */
  placed: (camera: FoldFloorCamera, room: Mat3, floor: number | null) => void;
  /** No picture over the floor: none is shown, and nothing asked for is drawn. */
  clear: () => void;
  /** The floor as the frame on screen shows it; null while none is drawn. */
  shown: () => FoldFloorPlacement | null;
  subscribe: (listener: () => void) => () => void;
}

/** What the floor's layer reads: the floor as the frame on screen shows it. */
export type FoldFloorBinding = Pick<FoldFloorSource, 'shown' | 'subscribe'>;

/** Whether a frame drawn from `drawn` is one asked for from `asked`: the same mesh, at the same spread. */
const sameFloorScene = (asked: FoldFloorScene, drawn: FoldFloorScene) =>
  asked.mesh === drawn.mesh && asked.amount === drawn.amount;

export function foldFloorSource(): FoldFloorSource {
  const asks = foldAskedCameras<FoldFloorAsked>();
  let shown: FoldFloorPlacement | null = null;
  const listeners = new Set<() => void>();
  const show = (next: FoldFloorPlacement | null) => {
    if (samePlacement(shown, next)) return;
    shown = next;
    for (const listener of listeners) listener();
  };
  return {
    asked: (rotation, room, floor, scene = null) => asks.ask(rotation, { room, floor, scene }),
    painted: (camera, scene = null) => {
      // A frame that says what it was drawn from takes only an ask for that, or one that named nothing.
      const asked = asks.painted(
        camera.rotation,
        scene ? (ask) => ask.scene === null || sameFloorScene(ask.scene, scene) : undefined
      );
      if (asked) show(foldFloorPlacement(camera, asked.room, asked.floor));
    },
    placed: (camera, room, floor) => show(foldFloorPlacement(camera, room, floor)),
    clear: () => {
      asks.clear();
      show(null);
    },
    shown: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
