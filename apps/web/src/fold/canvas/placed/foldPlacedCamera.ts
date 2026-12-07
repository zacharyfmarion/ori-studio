/**
 * The folded pane's 3D camera (`implementation-plans/fold-3d-folds.md`, "The
 * pane turns 3D" and "The 3D paper core", Fold's side): the pane's own 2D
 * camera — pan, zoom, Fit — with the orbit's rotation, as the 3D paper
 * core's `CameraUniforms` take them.
 *
 * Four frames, every map between them a function here:
 *
 * - **model**: Fold's model frame, sheet units, y up, z off the plane the
 *   paper that stayed lies in (Edit's table);
 * - **display**: the model as its home camera shows it (`foldHomeRotation`,
 *   the step's view: turned over is seen from −z, then rotated about z), so
 *   its x and y are the flat scene's and its z points at the eye at rest;
 * - **kernel**: Edit's model units, y down, where the spatial payload and so
 *   the mesh live (`FoldSpatialScene.model_to_kernel`);
 * - **sim**: the mesh's own basis, `(x, y, z) ↦ (x, z, −y)` of the kernel
 *   frame about the payload's centroid (`toSimBasis`), which the worker's
 *   camera turns.
 *
 * The orbit is a {@link SimulatorOrbitView} whose `orient` is the home
 * camera in the sim basis ({@link foldHomeOrient}). The held face stands
 * upright, facing you, as the flat sheet does
 * (`implementation-plans/fold-3d-hold-still.md`, "Facing you"; owner,
 * 2026-12-03): yaw 0, pitch −π/2 and roll 0 is the front view
 * ({@link FOLD_FRONT_VIEW}), the 2D pane's picture and the view cube's
 * Front; the cube's Top looks down from above the paper's top edge and its
 * Bottom up from below it. It turns as a turntable about the display's y,
 * the paper's up on screen ({@link FOLD_TURNTABLE}). Its zoom is never read:
 * the pane zooms with its 2D camera, and {@link foldPlacedCamera} turns that
 * into the orbit's zoom, corrected so paper in the held face's plane holds
 * its place at the front view under the core's perspective (D15).
 *
 * Pure: no React, no DOM, no worker.
 */
import {
  cameraUniforms,
  fitExtent,
  multiplyMat3,
  transposeMat3,
  viewRotation,
  type CameraUniforms,
  type Mat3,
  type OrbitView,
} from '@treemaker/origami-simulator';
import type { UserBounds } from '../../../cp-workspace/renderer/camera';
import type { ViewTransform, Viewport } from '../../../cp-workspace/renderer/types';
import {
  FOLDED_3D_CAMERA_DISTANCE_FACTOR,
  FOLDED_3D_SILHOUETTE_FACTOR,
} from '../../../paper3d/folded3dFrame';
import {
  clampTurntablePitch,
  type OrbitTurntable,
  type SimulatorOrbitView,
} from '../../../paper3d/orbit/simulatorOrbit';
import type { FoldView } from '../../engine/foldEngineWire';
import type { FoldSpatialScene, FoldVec3 } from '../../engine/foldEngineSpatialWire';
import { FOLD_USER_PER_UNIT } from '../foldCanvasGeometry';

export type Vec3 = readonly [number, number, number];

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The mesh basis (`toSimBasis`): kernel `(x, y, z)` to `(x, z, −y)`. */
const SIM_BASIS: Mat3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];

/**
 * The camera's rotation at the front view ({@link FOLD_FRONT_VIEW}): diag(1,
 * 1, −1) to rounding, what every orbit turns from. The orbit at the front
 * view turns nothing, so its picture is the flat pane's (D15, D16): the
 * hand-off between 2D and 3D, the zoom correction and the flat homography
 * all meet the flat painter there.
 */
const FACING: Mat3 = viewRotation(0, -Math.PI / 2);

export function applyMat3(m: Mat3, v: Vec3): [number, number, number] {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function normalize(v: Vec3): [number, number, number] | null {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 1e-12 ? [v[0] / length, v[1] / length, v[2] / length] : null;
}

/** The rotation by `angle` radians about the unit `axis`, right-handed (Rodrigues). */
export function rotationAbout(axis: Vec3, angle: number): Mat3 {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = 1 - c;
  return [
    c + x * x * k,
    x * y * k - z * s,
    x * z * k + y * s,
    y * x * k + z * s,
    c + y * y * k,
    y * z * k - x * s,
    z * x * k - y * s,
    z * y * k + x * s,
    c + z * z * k,
  ];
}

/**
 * The home camera: Fold's model frame to the display frame, the 3D reading of
 * the step's view (`oristudio-fold/src/view.rs`, `View::transform`): turned
 * over is the model seen from −z, a half turn about y, then the rotation
 * about z. Its x and y on the table are the flat scene's (`view_transform`),
 * and it is a proper rotation, so it turns paper rather than mirroring it.
 * A state turned in 3D adds its tilt first (`FoldView.tilt`), so the home is
 * that untilted turn after the tilt, as the engine's `SpatialParts::home`
 * reads it for `fs1`'s `v:` key.
 */
export function foldHomeRotation(view: FoldView): Mat3 {
  const untilted = foldUntiltedHomeRotation(view);
  const { tilt } = view;
  return tilt ? multiplyMat3(untilted, [...tilt[0], ...tilt[1], ...tilt[2]]) : untilted;
}

/**
 * The home camera without a 3D state's tilt: the step's view alone, turned
 * over and rotated (`foldHomeRotation` before the tilt). The pane places its
 * camera frame by it, so a 3D turn turns the model in place rather than
 * moving the frame (`implementation-plans/fold-3d-hold-still.md`, L14).
 */
export function foldUntiltedHomeRotation(view: FoldView): Mat3 {
  const c = Math.cos(view.rotation);
  const s = Math.sin(view.rotation);
  const turn: Mat3 = [c, -s, 0, s, c, 0, 0, 0, 1];
  return view.flipped ? multiplyMat3(turn, [-1, 0, 0, 0, 1, 0, 0, 0, -1]) : turn;
}

/** Fold's model frame in the kernel's: `x ↦ scale · linear · x + offset`, `linear` orthogonal. */
export interface FoldKernelFrame {
  /** Kernel units per sheet unit. */
  scale: number;
  linear: Mat3;
  offset: Vec3;
}

/** The kernel frame the payload is in, read from `model_to_kernel`. */
export function foldKernelFrame(
  spatial: Pick<FoldSpatialScene, 'model_to_kernel'>
): FoldKernelFrame {
  const [r0, r1, r2] = spatial.model_to_kernel;
  const raw: Mat3 = [r0[0], r0[1], r0[2], r1[0], r1[1], r1[2], r2[0], r2[1], r2[2]];
  const determinant =
    raw[0] * (raw[4] * raw[8] - raw[5] * raw[7]) -
    raw[1] * (raw[3] * raw[8] - raw[5] * raw[6]) +
    raw[2] * (raw[3] * raw[7] - raw[4] * raw[6]);
  const scale = Math.cbrt(Math.abs(determinant)) || 1;
  return {
    scale,
    linear: raw.map((value) => value / scale) as unknown as Mat3,
    offset: [r0[3], r1[3], r2[3]],
  };
}

/** A kernel point in Fold's model frame. */
export function kernelToModel(frame: FoldKernelFrame, point: Vec3): [number, number, number] {
  const shifted: Vec3 = [
    point[0] - frame.offset[0],
    point[1] - frame.offset[1],
    point[2] - frame.offset[2],
  ];
  const back = applyMat3(transposeMat3(frame.linear), shifted);
  return [back[0] / frame.scale, back[1] / frame.scale, back[2] / frame.scale];
}

/** A kernel direction (a face's normal) in Fold's model frame, unit length kept. */
export function kernelDirectionToModel(
  frame: FoldKernelFrame,
  direction: Vec3
): [number, number, number] {
  return applyMat3(transposeMat3(frame.linear), direction);
}

/**
 * The orbit's `orient` for a home camera: the sim basis turned so that the
 * front view ({@link FOLD_FRONT_VIEW}) draws the display frame face on —
 * view x along display x, view y along display y, depth toward the eye. In
 * the frame the camera's angles turn in, the display direction `(x, y, z)` is
 * `(x, y, −z)` ({@link displayToOrbitDirection}), so the cube's Front looks
 * down the display's z, the step's own view, and its Top looks down the
 * display's y, from above the paper's top edge.
 */
export function foldHomeOrient(home: Mat3, kernel: FoldKernelFrame): Mat3 {
  // view = H · L̂⁻¹ · S⁻¹ · p_sim at rest, and the camera draws FACING · orient · p_sim at the front view.
  const toDisplay = multiplyMat3(
    home,
    multiplyMat3(transposeMat3(kernel.linear), transposeMat3(SIM_BASIS))
  );
  return multiplyMat3(transposeMat3(FACING), toDisplay);
}

/**
 * A display-frame direction in the frame the orbit's angles turn in: what
 * `lookFrom` takes. `(x, y, z)` is `(x, y, −z)`, so display +z, straight at
 * the eye at rest, is the view cube's Front.
 */
export function displayToOrbitDirection(direction: Vec3): [number, number, number] {
  return applyMat3(transposeMat3(FACING), direction);
}

/** The angles of an orbit, relative to its home camera: what the per-sequence store keeps. */
export interface FoldOrbitAngles {
  yaw: number;
  pitch: number;
  roll: number;
}

/**
 * The front view: the held face upright and facing you, straight on, as the
 * flat pane draws it, and the view cube's Front. Its camera is
 * {@link FACING}, so the orbit there turns nothing.
 */
export const FOLD_FRONT_VIEW: FoldOrbitAngles = { yaw: 0, pitch: -Math.PI / 2, roll: 0 };

/**
 * The pane's orbit is a turntable (owner, 2026-11-30: "the 'up' direction
 * should be handled properly"; the held face facing you, 2026-12-03): yaw
 * spins the model about the display's y, the paper's up on screen as the
 * home camera presents it, a positive yaw moving the eye toward display +x;
 * pitch is how far the eye has come down from straight above the paper's
 * top edge — 0 is the view cube's Top, −π/2 the front view, −π straight up
 * from below (the cube's Bottom). The eye never goes over either pole and
 * nothing rolls, so the paper's up stays up on screen however the model is
 * turned. Turn over and Rotate turn the home camera, and the turntable turns
 * about the display's y under the new one.
 */
export const FOLD_TURNTABLE: OrbitTurntable = { minPitch: -Math.PI, maxPitch: 0 };

/**
 * The turntable view with the same eye as `angles`: the roll dropped, the
 * pitch held in {@link FOLD_TURNTABLE}'s bounds. What a camera that had to
 * keep a picture exactly (a re-base followed) turns on to.
 */
export function foldTurntableAngles(angles: FoldOrbitAngles): FoldOrbitAngles {
  return { yaw: angles.yaw, pitch: clampTurntablePitch(angles.pitch, FOLD_TURNTABLE), roll: 0 };
}

/**
 * Below this a roll is rounding: a picture kept across a re-base reads its
 * roll off a product of rotations (`foldOrbitAnglesOf`), a few 1e-16 rad off
 * none where it has none.
 */
const ROLL_TIE = 1e-9;

/** Whether `angles` is a turntable view: no roll past rounding, the pitch inside the bounds. */
export function isFoldTurntableView(angles: FoldOrbitAngles): boolean {
  return (
    Math.abs(angles.roll) <= ROLL_TIE &&
    angles.pitch >= FOLD_TURNTABLE.minPitch &&
    angles.pitch <= FOLD_TURNTABLE.maxPitch
  );
}

function rollMatrix(roll: number): Mat3 {
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}

/**
 * The orbit as a rotation of the display frame: what it does to the picture
 * at rest. Identity at the front view.
 */
export function foldOrbitRotation(angles: FoldOrbitAngles): Mat3 {
  return multiplyMat3(
    multiplyMat3(rollMatrix(angles.roll), viewRotation(angles.yaw, angles.pitch)),
    transposeMat3(FACING)
  );
}

/** Below this, the eye is on the yaw axis and the roll names the whole spin. */
const POLE = 1e-9;

/**
 * The orbit angles of a rotation of the display frame: the inverse of
 * {@link foldOrbitRotation}, exact for every rotation. The eye direction
 * names yaw and pitch as the view cube's `simulatorViewLookingFrom` solves
 * them, and the roll is what is left, so the picture keeps the rotation's
 * spin on screen as well as its eye.
 */
export function foldOrbitAnglesOf(rotation: Mat3): FoldOrbitAngles {
  const camera = multiplyMat3(rotation, FACING);
  const eye: Vec3 = [camera[6], camera[7], camera[8]];
  const flat = Math.hypot(eye[0], eye[2]);
  const yaw = flat < POLE ? 0 : Math.atan2(eye[0], -eye[2]);
  const pitch = Math.atan2(-flat, eye[1]);
  const base = viewRotation(yaw, pitch);
  const right: Vec3 = [camera[0], camera[1], camera[2]];
  const roll = Math.atan2(
    dot(right, [base[3], base[4], base[5]]),
    dot(right, [base[0], base[1], base[2]])
  );
  return { yaw, pitch, roll };
}

/** The orbit camera's view for these angles under a home camera's `orient`. Zoom is the 2D camera's, never this one's. */
export function foldOrbitView(angles: FoldOrbitAngles, orient: Mat3): SimulatorOrbitView {
  return { yaw: angles.yaw, pitch: angles.pitch, roll: angles.roll, zoom: 1, orient };
}

export function foldOrbitAnglesOfView(view: SimulatorOrbitView): FoldOrbitAngles {
  return { yaw: view.yaw, pitch: view.pitch, roll: view.roll ?? 0 };
}

/**
 * What the camera turns about, for one mesh: the payload's centroid (the
 * mesh's own centre, `modelCentroid`) in the display frame, and the scales
 * the worker's camera is built from.
 */
export interface FoldPlacedPivot {
  /** The centroid in the display frame, sheet units, its z the height above the table. */
  display: Vec3;
  /** Kernel units per sheet unit. */
  kernelPerUnit: number;
  /** The mesh's bounding radius, kernel units (`Folded3dMesh.radius`). */
  radius: number;
}

/** The pivot of a mesh whose centroid is `kernelCentroid`, under a home camera. */
export function foldPlacedPivot(
  kernel: FoldKernelFrame,
  home: Mat3,
  kernelCentroid: Vec3,
  radius: number
): FoldPlacedPivot {
  return {
    display: applyMat3(home, kernelToModel(kernel, kernelCentroid)),
    kernelPerUnit: kernel.scale,
    radius,
  };
}

/** The 2D camera's frame of one paint, as `useCpSurface` reports it: the pane's frame to device px. */
export interface FoldPaneFrame {
  view: ViewTransform;
  viewport: Viewport;
}

/** The eye's distance, kernel units, as `cameraUniforms` puts it. */
function eyeDistance(radius: number): number {
  return Math.max(1e-3, radius) * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
}

/**
 * How much the core's perspective shrinks paper in the held face's plane (the
 * table of the model frame, display z = 0) at the front view: that plane lies
 * the pivot's height behind the pivot, which the camera's scale is measured
 * at. Dividing the scale by it is D15's zoom correction.
 */
export function foldTableShrink(pivot: FoldPlacedPivot): number {
  const distance = eyeDistance(pivot.radius);
  return distance / (distance + pivot.kernelPerUnit * pivot.display[2]);
}

/** Device px per sheet unit of the 2D camera, and its turn on screen. */
function paneScale(frame: FoldPaneFrame): { scale: number; turn: number } {
  const [ex, ey] = frame.view.ex;
  return { scale: Math.hypot(ex, ey), turn: Math.atan2(ey, ex) };
}

function paneDevice(frame: FoldPaneFrame, x: number, y: number): [number, number] {
  const { origin, ex, ey } = frame.view;
  return [origin[0] + x * ex[0] + y * ey[0], origin[1] + x * ex[1] + y * ey[1]];
}

/** What the worker's camera is asked for: `Folded3dMeshRuntime.setCamera`'s arguments. */
export interface FoldPlacedCameraRequest {
  view: OrbitView;
  width: number;
  height: number;
  principal: readonly [number, number];
}

/**
 * The worker's camera for one paint of the pane: the 2D camera's pan and zoom
 * and the orbit's turn, on the mesh whose pivot this is.
 *
 * - The pivot is drawn where the 2D camera draws its point in the held face's
 *   plane at the front view (the principal point, `CameraUniforms.principal`),
 *   and the orbit turns the paper about it, so a pan slides the picture and
 *   never turns it.
 * - The scale is the 2D camera's, divided by the perspective's shrink at that
 *   plane ({@link foldTableShrink}), so at the front view paper in it is drawn
 *   exactly where and as large as the flat painter draws it (D15, D16).
 * - A turn of the 2D camera on screen is a roll.
 *
 * `pivotAt` overrides where the pivot is drawn, in device px: a camera that
 * follows a re-base keeps the picture where the step before it left it.
 */
export function foldPlacedCamera(
  frame: FoldPaneFrame,
  pivot: FoldPlacedPivot,
  orbit: SimulatorOrbitView,
  pivotAt?: readonly [number, number] | null
): FoldPlacedCameraRequest {
  const { width, height } = frame.viewport;
  const { scale, turn } = paneScale(frame);
  const at = pivotAt ?? paneDevice(frame, pivot.display[0], pivot.display[1]);
  const kernelScale = scale / (pivot.kernelPerUnit * foldTableShrink(pivot));
  const radius = Math.max(1e-3, pivot.radius);
  const zoom = (kernelScale * 2 * radius) / fitExtent(width, height);
  return {
    view: {
      yaw: orbit.yaw,
      pitch: orbit.pitch,
      roll: (orbit.roll ?? 0) + turn,
      zoom,
      ...(orbit.orient ? { orient: orbit.orient } : {}),
    },
    width,
    height,
    principal: [at[0] - width / 2, at[1] - height / 2],
  };
}

/**
 * The camera a request draws `mesh` with, as the worker builds it from
 * `setCamera`'s arguments when it draws the whole frame asked for
 * (`simulatorSession.ts`, `drawnCamera`): what the main-thread picture of a
 * 3D state is built at where the worker cannot draw, so it is the frame the
 * GPU would have drawn.
 */
export function foldPlacedCameraUniforms(
  request: FoldPlacedCameraRequest,
  mesh: { center: [number, number, number]; radius: number }
): CameraUniforms {
  return cameraUniforms(
    request.view,
    mesh.center,
    mesh.radius,
    request.width,
    request.height,
    request.principal
  );
}

/**
 * Where a pointer is in the frame the worker drew, whose pixels can be fewer
 * than the pane asked for (`Folded3dMeshRuntime`'s `onFrame`, a clamped
 * shared buffer): the bitmap is stretched over the pane's box, so a client
 * point's share of the box is its share of the drawn frame. What a CPU query
 * on the picture (`pickSpatialMesh`) takes.
 */
export function foldPointerInDrawnFrame(
  client: { x: number; y: number },
  box: { left: number; top: number; width: number; height: number },
  drawn: Pick<CameraUniforms, 'width' | 'height'>
): { x: number; y: number } | null {
  if (!(box.width > 0) || !(box.height > 0)) return null;
  return {
    x: ((client.x - box.left) / box.width) * drawn.width,
    y: ((client.y - box.top) / box.height) * drawn.height,
  };
}

/**
 * What the pane fits on a 3D state: the circle the model's bounding sphere
 * draws inside at the corrected scale, in user space, at the pane's display
 * offset. It is the same at every orbit, so turning the model never refits.
 * `reach`, kernel units, is how far the paper lies from the pivot when the
 * camera's frame was taken from another state's mesh (`foldCameraFrame`):
 * a sphere of that radius about the pivot, seen from the eye's distance.
 */
export function foldPlacedBounds(
  pivot: FoldPlacedPivot,
  offset: { x: number; y: number },
  reach = pivot.radius
): UserBounds {
  const distance = eyeDistance(pivot.radius);
  const sphere = Math.max(1e-3, reach);
  // A sphere of radius r seen from distance d draws inside r · d / √(d² − r²): the tangent cone.
  const silhouette =
    reach === pivot.radius
      ? pivot.radius * FOLDED_3D_SILHOUETTE_FACTOR
      : (sphere * distance) / Math.sqrt(Math.max(1e-12, distance * distance - sphere * sphere));
  const radius = ((silhouette / pivot.kernelPerUnit) * FOLD_USER_PER_UNIT) / foldTableShrink(pivot);
  const x = (pivot.display[0] + offset.x) * FOLD_USER_PER_UNIT;
  const y = -(pivot.display[1] + offset.y) * FOLD_USER_PER_UNIT;
  return { minX: x - radius, minY: y - radius, maxX: x + radius, maxY: y + radius };
}

/** A projective map of the plane, row-major: `[x, y, 1] ↦ [X·w, Y·w, w]`. */
export type FoldHomography = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * A flat state's picture under the orbit camera: the homography that carries
 * the flat painter's device px at the front view to where the 3D camera draws
 * the same paper. Exact, because every face of a flat state lies in one plane,
 * and a plane seen in perspective is a projective image of itself.
 *
 * This is how the hand-off back to 2D draws: the flat painter's own picture,
 * turned by the camera as it eases to the front view, where the map is the
 * identity and the flat painter takes over unchanged.
 */
export function foldFlatHomography(
  frame: FoldPaneFrame,
  pivot: FoldPlacedPivot,
  orbit: SimulatorOrbitView,
  pivotAt?: readonly [number, number] | null
): FoldHomography {
  const camera = foldPlacedCamera(frame, pivot, orbit, pivotAt);
  const { origin, ex, ey } = frame.view;
  const det = ex[0] * ey[1] - ex[1] * ey[0];
  // The display point on the table under a device px: the 2D map's inverse, affine.
  const inv = [ey[1] / det, -ey[0] / det, -ex[1] / det, ex[0] / det];
  const back = (qx: number, qy: number): [number, number] => [
    inv[0]! * (qx - origin[0]) + inv[1]! * (qy - origin[1]),
    inv[2]! * (qx - origin[0]) + inv[3]! * (qy - origin[1]),
  ];
  // Each display coordinate as an affine function of (qx, qy, 1).
  const [x0, y0] = back(0, 0);
  const [x1, y1] = back(1, 0);
  const [x2, y2] = back(0, 1);
  const kappa = pivot.kernelPerUnit;
  const d: [Vec3, Vec3, Vec3] = [
    [x1 - x0, x2 - x0, x0 - pivot.display[0]],
    [y1 - y0, y2 - y0, y0 - pivot.display[1]],
    [0, 0, -pivot.display[2]],
  ];
  // View space: v = κ · R · (d − pivot), each row affine in (qx, qy, 1).
  const rotation = foldOrbitRotation({ ...foldOrbitAnglesOfView(camera.view) });
  const row = (i: number): [number, number, number] =>
    [0, 1, 2].map(
      (k) =>
        kappa *
        (rotation[i * 3]! * d[0][k]! +
          rotation[i * 3 + 1]! * d[1][k]! +
          rotation[i * 3 + 2]! * d[2][k]!)
    ) as [number, number, number];
  const vx = row(0);
  const vy = row(1);
  const vz = row(2);
  const distance = eyeDistance(pivot.radius);
  const radius = Math.max(1e-3, pivot.radius);
  const scale = (fitExtent(camera.width, camera.height) / (2 * radius)) * camera.view.zoom;
  const cx = camera.width / 2 + camera.principal[0];
  const cy = camera.height / 2 + camera.principal[1];
  // w = camDist − v.z; X·w = cx·w + scale·camDist·v.x; Y·w = cy·w − scale·camDist·v.y.
  const w = [-vz[0], -vz[1], distance - vz[2]];
  const k = scale * distance;
  const h: number[] = [
    cx * w[0]! + k * vx[0],
    cx * w[1]! + k * vx[1],
    cx * w[2]! + k * vx[2],
    cy * w[0]! - k * vy[0],
    cy * w[1]! - k * vy[1],
    cy * w[2]! - k * vy[2],
    w[0]!,
    w[1]!,
    w[2]!,
  ];
  const norm = h[8]!;
  return h.map((value) => value / norm) as unknown as FoldHomography;
}

/** A homography applied to a point. */
export function applyHomography(h: FoldHomography, x: number, y: number): [number, number] {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

/** Whether a homography moves nothing more than `epsilon` px over a box: the front view's. */
export function isIdentityHomography(
  h: FoldHomography,
  width: number,
  height: number,
  epsilon = 1e-3
): boolean {
  for (const [x, y] of [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ] as const) {
    const [X, Y] = applyHomography(h, x, y);
    if (Math.abs(X - x) > epsilon || Math.abs(Y - y) > epsilon) return false;
  }
  return true;
}

/**
 * The CSS transform that applies a device-px homography to an element drawn
 * at `dpr` device px per CSS px, with its origin at the element's top left:
 * the same map in CSS px, as a `matrix3d`.
 */
export function foldHomographyCss(h: FoldHomography, dpr: number): string {
  // D⁻¹ · H · D, D = diag(dpr, dpr, 1).
  const m = [h[0], h[1], h[2] / dpr, h[3], h[4], h[5] / dpr, h[6] * dpr, h[7] * dpr, h[8]];
  const [a, b, c, d, e, f, g, i, j] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return `matrix3d(${a}, ${d}, 0, ${g}, ${b}, ${e}, 0, ${i}, 0, 0, 1, 0, ${c}, ${f}, 0, ${j})`;
}

export type { FoldVec3 };
