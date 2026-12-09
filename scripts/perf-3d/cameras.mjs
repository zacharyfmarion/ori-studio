// The 3D bench's 12 fixed cameras, defined once as what they draw: each a
// rotation of the display frame (the model as its home camera shows it),
// with the orbit angles that draw it in a checkout's own convention.
//
// A Fold orbit is a yaw, pitch and roll relative to the state's home camera
// (`foldPlacedCamera.ts`), and what the angles mean is one of two things
// (`implementation-plans/fold-3d-hold-still.md`, "Facing you" and section 15).
// Main's orbit turns from `viewRotation(0, 0)`, so angles 0 look down on the
// table ("table"). Hold still's stages 1–4 turned it from
// `FACING = viewRotation(0, −π/2)`, so pitch −π/2 was straight on, the top
// view's camera ("facing"); stage 5 went back to the table. The same angles
// are another camera in each, and in the facing convention most of the
// bench's cameras roll, which no turntable drag reaches. So the cameras are
// rotations here, and a checkout is given the angles that draw them in its
// own convention (`orbitConvention` in lib.mjs reads which): two checkouts'
// pixels compare at the same cameras. client.mjs counts a frame at each,
// records.mjs draws each through the records page's `capture`, and
// browser.mjs drags a table build to each from Top view, or sets a facing
// build to each through that build's set-orbit route (its
// `foldOrbitBenchRoute.ts`, which went with Facing you).
//
// Pure: no Node, no browser.

/** The simulator's `viewRotation(yaw, pitch)`, row-major (`packages/origami-simulator/src/webgl/camera.ts`). */
export function viewRotation(yaw, pitch) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return [cy, 0, sy, -cp * sy, -sp, cp * cy, -sp * sy, cp, sp * cy];
}

/** The simulator's `rollRotation(roll)`: the view spun about the line of sight. */
function rollRotation(roll) {
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}

/** Row-major `a · b`, as the simulator's `multiplyMat3`. */
function multiply(a, b) {
  const out = new Array(9);
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      out[row * 3 + col] =
        a[row * 3] * b[col] + a[row * 3 + 1] * b[3 + col] + a[row * 3 + 2] * b[6 + col];
    }
  }
  return out;
}

const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The camera rotation each convention's orbit turns from: its angles 0 (table), its front view (facing). */
export const ORBIT_BASES = Object.freeze({
  table: viewRotation(0, 0),
  facing: viewRotation(0, -Math.PI / 2),
});

function baseOf(convention) {
  const base = Object.hasOwn(ORBIT_BASES, convention) ? ORBIT_BASES[convention] : null;
  if (!base) throw new Error(`unknown orbit convention "${convention}": table or facing`);
  return base;
}

/**
 * The convention of a checkout's orbit angles, from the text of its
 * `foldPlacedCamera.ts`, and of the `paper3d/roomCamera.ts` that `FACE_ON`
 * later moved to (`lib.mjs`, `orbitConvention`): Facing you named the camera
 * its orbit turns from `FACING`, and main, before it and again from stage 5,
 * names it `FACE_ON`. Text that names neither is refused rather than guessed.
 */
export function orbitConventionOf(source) {
  if (/\bconst FACING\b/.test(source)) return 'facing';
  if (/\bconst FACE_ON\b/.test(source)) return 'table';
  throw new Error(
    'foldPlacedCamera.ts and roomCamera.ts name neither FACING nor FACE_ON: the bench cannot tell what its orbit angles mean'
  );
}

/**
 * An orbit as a rotation of the display frame, in a convention:
 * `Roll · viewRotation(yaw, pitch) · baseᵀ`, as `foldOrbitRotation` has it.
 * The camera draws this rotation after the home camera, whatever the
 * convention, so equal rotations are equal pictures.
 */
export function orbitRotation(angles, convention) {
  return multiply(
    multiply(rollRotation(angles.roll), viewRotation(angles.yaw, angles.pitch)),
    transpose(baseOf(convention))
  );
}

/** Below this the eye is on the yaw axis and the roll names the whole spin (`foldOrbitAnglesOf`). */
const POLE = 1e-9;

/** The angles of a rotation of the display frame in a convention: {@link orbitRotation}'s inverse, read as `foldOrbitAnglesOf` reads it. */
export function orbitAnglesOf(rotation, convention) {
  const camera = multiply(rotation, baseOf(convention));
  const eye = [camera[6], camera[7], camera[8]];
  const flat = Math.hypot(eye[0], eye[2]);
  const yaw = flat < POLE ? 0 : Math.atan2(eye[0], -eye[2]);
  const pitch = Math.atan2(-flat, eye[1]);
  const base = viewRotation(yaw, pitch);
  const right = [camera[0], camera[1], camera[2]];
  const roll = Math.atan2(
    dot(right, [base[3], base[4], base[5]]),
    dot(right, [base[0], base[1], base[2]])
  );
  return { yaw, pitch, roll };
}

/**
 * The 12 cameras as the bench first set them, angles in the table
 * convention: eight around from above at two tilts, four from below.
 */
const TABLE_ANGLES = [
  ...Array.from({ length: 8 }, (_, i) => ({
    yaw: (i * Math.PI) / 4,
    pitch: i % 2 === 0 ? -0.65 : -1.1,
    roll: 0,
  })),
  ...Array.from({ length: 4 }, (_, i) => ({ yaw: (i * Math.PI) / 2, pitch: -2.4, roll: 0 })),
];

/** The 12 fixed cameras, each a rotation of the display frame (row-major 3 × 3): what it draws, in every checkout. */
export const CAMERA_ORBITS = Object.freeze(
  TABLE_ANGLES.map((angles) => Object.freeze(orbitRotation(angles, 'table')))
);

/**
 * The orbit angles that draw the 12 cameras in a convention. The table's are
 * the angles the cameras were set with, exactly, so a table checkout is
 * driven as it always was; the facing ones are read off the rotations.
 */
export function cameraAngles(convention) {
  baseOf(convention);
  if (convention === 'table') return TABLE_ANGLES.map((angles) => ({ ...angles }));
  return CAMERA_ORBITS.map((rotation) => orbitAnglesOf(rotation, convention));
}
