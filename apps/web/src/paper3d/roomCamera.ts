/**
 * The room a folded model is shown in, and the camera's turn of it: what a
 * layer drawn with a 3D frame (the floor, the Rotate tool's rings) needs of
 * the camera beyond the worker's own uniforms.
 *
 * The room is the display frame: the model as its home camera shows it, x and
 * y on the table, z up off it, toward the eye at the top view. An orbit's
 * angles turn it ({@link roomRotation}), and the orbit view's `orient` carries
 * the model into it.
 *
 * Moved out of Fold's `foldPlacedCamera.ts`, which re-exports each name under
 * its old one (`foldOrbitRotation`, `FoldOrbitAngles`, `FoldHomography`,
 * `foldHomographyMatrix3d`, `foldPointerInDrawnFrame`), so Pose's 3D view
 * places them with the same code (`implementation-plans/pose-floor-rotation.md`,
 * section 3, L16).
 *
 * Pure: no React, no DOM, no worker.
 */
import {
  multiplyMat3,
  transposeMat3,
  viewRotation,
  type CameraUniforms,
  type Mat3,
} from '@treemaker/origami-simulator';

export type Vec3 = readonly [number, number, number];

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The camera's rotation at yaw 0 and pitch 0: the y/z swap every orbit view starts from. */
export const FACE_ON: Mat3 = viewRotation(0, 0);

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

/** A display-frame direction in the frame the orbit's angles turn in: what `lookFrom` takes. */
export function displayToOrbitDirection(direction: Vec3): [number, number, number] {
  return applyMat3(transposeMat3(FACE_ON), direction);
}

/** The angles of an orbit, relative to its home camera: what Fold's per-sequence store keeps. */
export interface OrbitAngles {
  yaw: number;
  pitch: number;
  roll: number;
}

function rollMatrix(roll: number): Mat3 {
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}

/**
 * The orbit as a rotation of the display frame: what it does to the picture
 * at rest. Identity at the top view.
 */
export function roomRotation(angles: OrbitAngles): Mat3 {
  return multiplyMat3(
    multiplyMat3(rollMatrix(angles.roll), viewRotation(angles.yaw, angles.pitch)),
    transposeMat3(FACE_ON)
  );
}

/** A projective map of the plane, row-major: `[x, y, 1] ↦ [X·w, Y·w, w]`. */
export type Homography = readonly [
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

/** A homography of CSS px as the `matrix3d` that applies it to an element, origin at its top left. */
export function homographyMatrix3d(m: Homography): string {
  const [a, b, c, d, e, f, g, i, j] = m;
  return `matrix3d(${a}, ${d}, 0, ${g}, ${b}, ${e}, 0, ${i}, 0, 0, 1, 0, ${c}, ${f}, 0, ${j})`;
}

/**
 * Where a pointer is in the frame the worker drew, whose pixels can be fewer
 * than the pane asked for (`Folded3dMeshRuntime`'s `onFrame`, a clamped
 * shared buffer): the bitmap is stretched over the pane's box, so a client
 * point's share of the box is its share of the drawn frame. What a CPU query
 * on the picture (`pickSpatialMesh`) takes.
 */
export function pointerInDrawnFrame(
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
