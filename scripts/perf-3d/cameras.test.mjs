// The bench's cameras in both orbit conventions (`cameras.mjs`): the pixels
// phases compare two checkouts at these rotations, so the conversion is
// tested here rather than trusted from a pixel run (`npm run test:scripts`).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  CAMERA_ORBITS,
  cameraAngles,
  orbitAnglesOf,
  orbitConventionOf,
  orbitRotation,
} from './cameras.mjs';
import { orbitConvention, REPO_ROOT } from './lib.mjs';

const TIE = 1e-12;
const near = (actual, expected, what) => {
  assert.equal(actual.length, expected.length, what);
  actual.forEach((value, i) =>
    assert.ok(
      Math.abs(value - expected[i]) < TIE,
      `${what}: entry ${i} is ${value}, not ${expected[i]}`
    )
  );
};
const nearAngles = (actual, expected, what) =>
  near(
    [actual.yaw, actual.pitch, actual.roll],
    [expected.yaw, expected.pitch, expected.roll],
    what
  );
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const multiply = (a, b) =>
  Array.from({ length: 9 }, (_, k) => {
    const [row, col] = [Math.floor(k / 3), k % 3];
    return a[row * 3] * b[col] + a[row * 3 + 1] * b[3 + col] + a[row * 3 + 2] * b[6 + col];
  });
const det = (m) =>
  m[0] * (m[4] * m[8] - m[5] * m[7]) -
  m[1] * (m[3] * m[8] - m[5] * m[6]) +
  m[2] * (m[3] * m[7] - m[4] * m[6]);

/** Where the eye is, in the display frame, for each convention's angles: the camera's back row, worked out by hand from its base. */
const EYE = {
  table: ({ yaw, pitch }) => [
    -Math.sin(pitch) * Math.sin(yaw),
    Math.sin(pitch) * Math.cos(yaw),
    Math.cos(pitch),
  ],
  facing: ({ yaw, pitch }) => [
    -Math.sin(pitch) * Math.sin(yaw),
    Math.cos(pitch),
    -Math.sin(pitch) * Math.cos(yaw),
  ],
};

test('the front view of the facing convention is the top view of the table convention: no turn at all', () => {
  near(
    orbitRotation({ yaw: 0, pitch: -Math.PI / 2, roll: 0 }, 'facing'),
    IDENTITY,
    'facing front view'
  );
  near(orbitRotation({ yaw: 0, pitch: 0, roll: 0 }, 'table'), IDENTITY, 'table top view');
});

test('the 12 cameras are rotations, and twelve different ones', () => {
  assert.equal(CAMERA_ORBITS.length, 12);
  for (const [i, rotation] of CAMERA_ORBITS.entries()) {
    near(multiply(rotation, transpose(rotation)), IDENTITY, `camera ${i} orthonormal`);
    assert.ok(Math.abs(det(rotation) - 1) < TIE, `camera ${i} turns without a mirror`);
  }
  for (let i = 0; i < 12; i++)
    for (let j = i + 1; j < 12; j++)
      assert.ok(
        CAMERA_ORBITS[i].some((value, k) => Math.abs(value - CAMERA_ORBITS[j][k]) > 1e-3),
        `cameras ${i} and ${j} differ`
      );
});

test('the table angles are the ones the bench has always set, exactly', () => {
  const quarter = Math.PI / 2;
  const eighth = Math.PI / 4;
  assert.deepEqual(cameraAngles('table'), [
    { yaw: 0, pitch: -0.65, roll: 0 },
    { yaw: eighth, pitch: -1.1, roll: 0 },
    { yaw: 2 * eighth, pitch: -0.65, roll: 0 },
    { yaw: 3 * eighth, pitch: -1.1, roll: 0 },
    { yaw: 4 * eighth, pitch: -0.65, roll: 0 },
    { yaw: 5 * eighth, pitch: -1.1, roll: 0 },
    { yaw: 6 * eighth, pitch: -0.65, roll: 0 },
    { yaw: 7 * eighth, pitch: -1.1, roll: 0 },
    { yaw: 0, pitch: -2.4, roll: 0 },
    { yaw: quarter, pitch: -2.4, roll: 0 },
    { yaw: 2 * quarter, pitch: -2.4, roll: 0 },
    { yaw: 3 * quarter, pitch: -2.4, roll: 0 },
  ]);
});

test('each convention’s angles draw the same 12 rotations', () => {
  for (const convention of ['table', 'facing']) {
    for (const [i, angles] of cameraAngles(convention).entries()) {
      near(orbitRotation(angles, convention), CAMERA_ORBITS[i], `camera ${i}, ${convention}`);
      // Pitch inside the turntable's range, from straight above to straight below.
      assert.ok(
        angles.pitch <= 0 && angles.pitch >= -Math.PI,
        `camera ${i}, ${convention}: pitch ${angles.pitch}`
      );
    }
  }
});

test('the facing angles look from where the table angles looked', () => {
  const table = cameraAngles('table');
  for (const [i, angles] of cameraAngles('facing').entries())
    near(EYE.facing(angles), EYE.table(table[i]), `camera ${i}'s eye`);
});

test('a camera that only tilts toward the paper’s bottom or top edge does not roll in either convention', () => {
  const facing = cameraAngles('facing');
  // Camera 0, from above the table at yaw 0: a quarter turn further down from the front view.
  nearAngles(facing[0], { yaw: 0, pitch: -0.65 - Math.PI / 2, roll: 0 }, 'camera 0');
  // Camera 10, from below the table at yaw π: from above the paper's top edge, behind it.
  nearAngles(facing[10], { yaw: Math.PI, pitch: -2.4 + Math.PI / 2, roll: 0 }, 'camera 10');
  // Every other camera rolls, which a turntable drag never does: why the bench sets the orbit itself.
  assert.deepEqual(
    facing.map((angles, i) => (Math.abs(angles.roll) > 1e-9 ? i : null)).filter((i) => i !== null),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 11]
  );
});

test('angles read back off a rotation rebuild it in both conventions, at a pole too', () => {
  for (const convention of ['table', 'facing']) {
    for (const angles of [
      { yaw: 0.4, pitch: -1.3, roll: 0.2 },
      { yaw: -2.9, pitch: -0.1, roll: -1.7 },
      { yaw: 0, pitch: 0, roll: 0.5 },
      { yaw: 0, pitch: -Math.PI, roll: -2.5 },
    ]) {
      const rotation = orbitRotation(angles, convention);
      near(
        orbitRotation(orbitAnglesOf(rotation, convention), convention),
        rotation,
        `${JSON.stringify(angles)}, ${convention}`
      );
    }
  }
});

test('a convention the bench does not know is refused', () => {
  assert.throws(
    () => orbitRotation({ yaw: 0, pitch: 0, roll: 0 }, 'sideways'),
    /unknown orbit convention/
  );
  assert.throws(() => cameraAngles('toString'), /unknown orbit convention/);
});

test('a checkout’s convention is read from its foldPlacedCamera.ts', () => {
  assert.equal(orbitConventionOf('const FACING: Mat3 = viewRotation(0, -Math.PI / 2);'), 'facing');
  assert.equal(orbitConventionOf('const FACE_ON: Mat3 = viewRotation(0, 0);'), 'table');
  assert.throws(
    () => orbitConventionOf('const FACING_UP: Mat3 = IDENTITY;'),
    /neither FACING nor FACE_ON/
  );
  // This checkout's own: main's frame again since Hold still's stage 5, its cameras reached by drags.
  assert.equal(orbitConvention(REPO_ROOT), 'table');
});

test('a checkout’s convention is read where FACE_ON is, before and after it moved to roomCamera.ts', (t) => {
  const CAMERA = 'apps/web/src/fold/canvas/placed/foldPlacedCamera.ts';
  const ROOM = 'apps/web/src/paper3d/roomCamera.ts';
  const checkout = (files) => {
    const repo = mkdtempSync(join(tmpdir(), 'perf-3d-convention-'));
    t.after(() => rmSync(repo, { recursive: true, force: true }));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    return repo;
  };
  // Main before Pose shared the room's camera: FACE_ON in foldPlacedCamera.ts, and no roomCamera.ts.
  const before = checkout({ [CAMERA]: 'const FACE_ON: Mat3 = viewRotation(0, 0);' });
  assert.equal(orbitConvention(before), 'table');
  // After: foldPlacedCamera.ts imports it from roomCamera.ts, which defines it.
  const after = checkout({
    [CAMERA]: "import { FACE_ON } from '../../../paper3d/roomCamera';",
    [ROOM]: 'export const FACE_ON: Mat3 = viewRotation(0, 0);',
  });
  assert.equal(orbitConvention(after), 'table');
  // Facing you's stages 1–4, from before the move.
  const facing = checkout({ [CAMERA]: 'const FACING: Mat3 = viewRotation(0, -Math.PI / 2);' });
  assert.equal(orbitConvention(facing), 'facing');
  assert.throws(() => orbitConvention(checkout({ [ROOM]: '' })), /is .* a checkout/);
});
