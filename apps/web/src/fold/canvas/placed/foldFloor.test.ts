import {
  cameraUniforms,
  multiplyMat3,
  projectViewPoint,
  toViewSpace,
  transposeMat3,
  type CameraUniforms,
  type Mat3,
} from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { toSimBasis, type Folded3dMesh } from '../../../paper3d/folded3dMesh';
import {
  FOLD_FLOOR_EXTENT,
  foldFloorHeight,
  foldFloorOpacity,
  foldFloorPlacement,
  foldFloorSource,
  foldFloorTransform,
  foldFloorUp,
} from './foldFloor';
import {
  FOLD_FRONT_VIEW,
  FOLD_TOP_VIEW,
  IDENTITY,
  applyHomography,
  applyMat3,
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitRotation,
  rotationAbout,
  type FoldKernelFrame,
  type FoldOrbitAngles,
  type Vec3,
} from './foldPlacedCamera';
import { foldPosedMesh } from './foldPlacedSpread';

/**
 * The floor in Fold's 3D pane (`implementation-plans/fold-3d-hold-still.md`,
 * L31–L34, section 15's "Proof"): its height at the paper's lowest point as
 * drawn, its square onto the frame exactly where the core's camera draws the
 * room, the corner guard, the fade, and none at the top view.
 */

const KERNEL: FoldKernelFrame = {
  scale: 400,
  linear: [1, 0, 0, 0, -1, 0, 0, 0, 1],
  offset: [-200, 200, 0],
};
const DISTANCE_FACTOR = 3.2;
const RADIUS = 260;
const CAM_DIST = RADIUS * DISTANCE_FACTOR;

/** A sim-basis point back in the kernel frame: `toSimBasis`'s inverse. */
const fromSim = ([x, y, z]: Vec3): Vec3 => [x, -z, y];

/** A camera as the core builds one (`cameraUniforms`), and the room its orbit turns (`foldOrbitRotation`). */
function cameraAt(angles: FoldOrbitAngles, orient: Mat3 = IDENTITY, zoom = 1.3) {
  const camera = cameraUniforms(
    { ...angles, zoom, orient },
    [0, 0, 0],
    RADIUS,
    1600,
    1200,
    [37, -21]
  );
  return { camera, room: foldOrbitRotation(angles) };
}

/** Where the core draws a point of the room about the pivot (`projectViewPoint` of `room · q`). */
const drawn = (camera: CameraUniforms, room: Mat3, q: Vec3) =>
  projectViewPoint(applyMat3(room, q), camera);

/** The room that has the eye `offDown` degrees off straight down, in front of the step. */
const eyeOffDown = (offDown: number): Mat3 =>
  foldOrbitRotation({ yaw: 0, pitch: (-offDown * Math.PI) / 180, roll: 0 });

describe('the floor (L31–L33)', () => {
  // A hinge raised and a flap hanging below the held face, in the kernel frame; then spread and turned.
  const points: Vec3[] = [
    [-200, 200, 0],
    [200, 200, 0],
    [200, -200, 0],
    [-200, -200, 0],
    [0, 0, 180],
    [120, -60, -90],
    [-40, 80, 30],
  ];
  const displacement: Vec3[] = points.map((_, i) => [3 * i, -2 * i, i % 2 === 0 ? 7 : -11]);
  const centre: Vec3 = [10, -20, 15];
  const mesh = {
    positions: Float32Array.from(
      points.flatMap((p) => toSimBasis([p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]]))
    ),
    displacement: Float32Array.from(displacement.flatMap((d) => toSimBasis([d[0], d[1], d[2]]))),
    center: [0, 0, 0],
    radius: RADIUS,
  } as unknown as Folded3dMesh;
  const posed = foldPosedMesh(mesh, 0.5);
  const home = foldHomeRotation({ flipped: true, rotation: 0.4 });
  const turned = multiplyMat3(rotationAbout([1, 0, 0], 0.5), home);
  const orient = foldHomeOrient(turned, KERNEL);

  it('lies at the lowest point of the paper as drawn: the posed, spread, turned mesh', () => {
    expect(posed).not.toBe(mesh);
    // By hand: each posed vertex back in the kernel frame, seen through the shown home, its height off the table.
    let least = Infinity;
    for (let at = 0; at < posed.positions.length; at += 3) {
      const kernelPoint = fromSim([
        posed.positions[at]!,
        posed.positions[at + 1]!,
        posed.positions[at + 2]!,
      ]);
      const display = applyMat3(turned, applyMat3(transposeMat3(KERNEL.linear), kernelPoint));
      least = Math.min(least, display[2]);
    }
    const height = foldFloorHeight(posed, foldFloorUp(orient))!;
    expect(Math.abs(height - least)).toBeLessThan(1e-9);
    // Spread and turned, it is not the rest mesh's.
    expect(Math.abs(height - foldFloorHeight(mesh, foldFloorUp(orient))!)).toBeGreaterThan(1);
    // A frame taken from another mesh moves the centre the height is measured from, as the camera's.
    const framed = { ...posed, center: [5, 6, -7] as [number, number, number] };
    const up = foldFloorUp(orient);
    expect(foldFloorHeight(framed, up)! - height).toBeCloseTo(
      -(5 * up[0] + 6 * up[1] - 7 * up[2]),
      9
    );
    expect(foldFloorHeight({ positions: new Float32Array(), center: [0, 0, 0] }, up)).toBeNull();
  });

  it('is the table at the top view’s up when nothing hangs below the held face', () => {
    const flat = {
      positions: Float32Array.from(
        points.slice(0, 5).flatMap((p) => toSimBasis([p[0], p[1], p[2] - 60]))
      ),
      center: [0, 0, 0] as [number, number, number],
    };
    // The table, z = 0, is 60 kernel units under the centre.
    expect(foldFloorHeight(flat, foldFloorUp(foldHomeOrient(IDENTITY, KERNEL)))).toBeCloseTo(
      -60,
      9
    );
  });

  it('draws its square onto the frame where the core’s camera draws the room, to a billionth of a px', () => {
    const angles = { yaw: 0.7, pitch: -0.9, roll: 0.2 };
    const { camera, room } = cameraAt(angles, orient);
    const floor = foldFloorHeight(posed, foldFloorUp(orient))!;
    const placement = foldFloorPlacement(camera, room, floor)!;
    expect(placement).not.toBeNull();
    expect([placement.width, placement.height]).toEqual([1600, 1200]);
    const half = (FOLD_FLOOR_EXTENT * CAM_DIST) / DISTANCE_FACTOR;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
      [0.3, 0.7],
    ] as const) {
      const [x, y] = applyHomography(placement.homography, u, v);
      const [ex, ey] = drawn(camera, room, [half * (2 * u - 1), half * (1 - 2 * v), floor]);
      expect(Math.abs(x - ex)).toBeLessThan(1e-9);
      expect(Math.abs(y - ey)).toBeLessThan(1e-9);
    }
    // The paper's lowest vertex is drawn on the floor, at the floor's own point under it.
    const up = foldFloorUp(orient);
    let lowest = 0;
    for (let at = 0; at < posed.positions.length; at += 3) {
      const h = (k: number) =>
        up[0] * posed.positions[k]! +
        up[1] * posed.positions[k + 1]! +
        up[2] * posed.positions[k + 2]!;
      if (h(at) < h(lowest)) lowest = at;
    }
    const vertex: Vec3 = [
      posed.positions[lowest]!,
      posed.positions[lowest + 1]!,
      posed.positions[lowest + 2]!,
    ];
    const inRoom = applyMat3(transposeMat3(room), toViewSpace(...vertex, camera));
    expect(Math.abs(inRoom[2] - floor)).toBeLessThan(1e-9);
    const [x, y] = applyHomography(
      placement.homography,
      (inRoom[0] / half + 1) / 2,
      (1 - inRoom[1] / half) / 2
    );
    const [vx, vy] = projectViewPoint(toViewSpace(...vertex, camera), camera);
    expect(Math.abs(x - vx)).toBeLessThan(1e-9);
    expect(Math.abs(y - vy)).toBeLessThan(1e-9);
  });

  it('is not drawn at the top view, rolled or not, nor where the fade has it at none', () => {
    for (const roll of [0, 0.4, -2]) {
      const { camera, room } = cameraAt({ ...FOLD_TOP_VIEW, roll });
      expect(foldFloorPlacement(camera, room, -100)).toBeNull();
    }
    const { camera } = cameraAt(FOLD_TOP_VIEW);
    expect(foldFloorPlacement(camera, eyeOffDown(40), null)).toBeNull();
    expect(foldFloorPlacement(camera, eyeOffDown(40), -100)).not.toBeNull();
  });

  it('fades in from 5° off straight down to 20°', () => {
    const below = -0.3 * CAM_DIST;
    expect(foldFloorOpacity(eyeOffDown(4.9), CAM_DIST, below)).toBe(0);
    expect(foldFloorOpacity(eyeOffDown(5), CAM_DIST, below)).toBe(0);
    expect(foldFloorOpacity(eyeOffDown(12.5), CAM_DIST, below)).toBeCloseTo(0.5, 9);
    expect(foldFloorOpacity(eyeOffDown(20), CAM_DIST, below)).toBe(1);
    expect(foldFloorOpacity(eyeOffDown(40), CAM_DIST, below)).toBe(1);
    const { camera } = cameraAt(FOLD_TOP_VIEW);
    expect(foldFloorPlacement(camera, eyeOffDown(5), below)).toBeNull();
    expect(foldFloorPlacement(camera, eyeOffDown(20), below)?.opacity).toBe(1);
  });

  it('fades in from 1° above its plane, seen from its centre, to 6°; none from below', () => {
    const level = foldOrbitRotation(FOLD_FRONT_VIEW);
    // The eye level with the pivot: a floor d · tan(a) under it is seen a° below level.
    const under = (degrees: number) => -CAM_DIST * Math.tan((degrees * Math.PI) / 180);
    expect(foldFloorOpacity(level, CAM_DIST, under(0.9))).toBe(0);
    expect(foldFloorOpacity(level, CAM_DIST, under(1))).toBe(0);
    expect(foldFloorOpacity(level, CAM_DIST, under(3.5))).toBeCloseTo(0.5, 9);
    expect(foldFloorOpacity(level, CAM_DIST, under(6))).toBe(1);
    // From below, it would be in front of the paper.
    expect(foldFloorOpacity(level, CAM_DIST, under(-3))).toBe(0);
    const { camera } = cameraAt(FOLD_FRONT_VIEW);
    expect(foldFloorPlacement(camera, level, under(1))).toBeNull();
    // Set upright with the floor a quarter radius under the pivot: seen 4.5° below level, 69% of full.
    expect(foldFloorOpacity(level, CAM_DIST, -RADIUS / 4)).toBeCloseTo(0.693, 3);
  });

  it('draws no floor whose corner comes within a tenth of the eye’s distance of the eye', () => {
    // The eye 20.7° off straight down, along the square's diagonal: its far-side corner swings toward the eye
    // as the floor rises above the pivot (a frame kept from another mesh can put the paper there).
    const offDown = (20.7 * Math.PI) / 180;
    const room = foldOrbitRotation({ yaw: Math.PI / 4, pitch: -offDown, roll: 0 });
    const eye: Vec3 = [room[6], room[7], room[8]];
    const half = (FOLD_FLOOR_EXTENT * CAM_DIST) / DISTANCE_FACTOR;
    // The floor height at which the nearest corner is exactly a tenth of the eye's distance away.
    const reach = half * (Math.abs(eye[0]) + Math.abs(eye[1]));
    const tie = (0.9 * CAM_DIST - reach) / eye[2];
    const { camera } = cameraAt(FOLD_TOP_VIEW);
    // Seen from well above either way: the fade alone would draw it.
    expect(foldFloorOpacity(room, CAM_DIST, tie + 1e-6)).toBe(1);
    expect(foldFloorPlacement(camera, room, tie - 1e-6)).not.toBeNull();
    expect(foldFloorPlacement(camera, room, tie + 1e-6)).toBeNull();
    // The square as designed never comes near: any eye above a floor up to the frame's reach below the pivot.
    for (let pitch = 0; pitch >= -Math.PI; pitch -= Math.PI / 90) {
      for (const height of [0, -0.25 * RADIUS, -RADIUS, -1.5 * RADIUS]) {
        const r = foldOrbitRotation({ yaw: 0.3, pitch, roll: 0 });
        if (foldFloorOpacity(r, CAM_DIST, height) > 0) {
          expect(foldFloorPlacement(camera, r, height)).not.toBeNull();
        }
      }
    }
  });

  it('carries the square onto a box of CSS px the frame is stretched over: matrix3d, origin top left', () => {
    const { camera, room } = cameraAt({ yaw: -0.4, pitch: -1.1, roll: 0 });
    const placement = foldFloorPlacement(camera, room, -0.4 * CAM_DIST)!;
    const box = { width: 801.5, height: 600.25 };
    const side = 1024;
    const css = foldFloorTransform(placement, box, side);
    const m = css
      .slice('matrix3d('.length, -1)
      .split(',')
      .map((value) => Number(value));
    expect(m).toHaveLength(16);
    // Column-major: x' = m0·x + m4·y + m12, y' = m1·x + m5·y + m13, w = m3·x + m7·y + m15.
    for (const [x, y] of [
      [0, 0],
      [side, 0],
      [0, side],
      [side, side],
      [300, 700],
    ] as const) {
      const w = m[3]! * x + m[7]! * y + m[15]!;
      const cssX = (m[0]! * x + m[4]! * y + m[12]!) / w;
      const cssY = (m[1]! * x + m[5]! * y + m[13]!) / w;
      const [px, py] = applyHomography(placement.homography, x / side, y / side);
      expect(Math.abs(cssX - (px * box.width) / placement.width)).toBeLessThan(1e-9);
      expect(Math.abs(cssY - (py * box.height) / placement.height)).toBeLessThan(1e-9);
    }
  });
});

describe('the floor with each frame painted (L31)', () => {
  const at = (angles: FoldOrbitAngles) => cameraAt(angles);
  const A = at({ yaw: 0.2, pitch: -0.8, roll: 0 });
  const B = at({ yaw: 0.5, pitch: -0.9, roll: 0 });

  it('follows each frame painted, at its camera, from what was asked with it: never ahead of the paper', () => {
    const source = foldFloorSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    source.asked(A.camera.rotation, A.room, -100);
    source.asked(B.camera.rotation, B.room, -50);
    expect(source.shown()).toBeNull();
    // The worker is a frame behind: the first camera's frame comes in after the second was asked for.
    source.painted(A.camera);
    expect(source.shown()).toEqual(foldFloorPlacement(A.camera, A.room, -100));
    source.painted(B.camera);
    expect(source.shown()).toEqual(foldFloorPlacement(B.camera, B.room, -50));
    expect(told).toBe(2);
    // A camera asked for before the one painted is never painted now; one never asked for draws nothing.
    source.painted(A.camera);
    source.painted(at({ yaw: 1, pitch: -1, roll: 0 }).camera);
    expect(source.shown()).toEqual(foldFloorPlacement(B.camera, B.room, -50));
    expect(told).toBe(2);
    // The same camera painted again, moved by a pan: drawn at it.
    const panned = { ...B.camera, principal: [90, 40] as const };
    source.painted(panned);
    expect(source.shown()).toEqual(foldFloorPlacement(panned, B.room, -50));
    expect(told).toBe(3);
  });

  it('tells two asks of one camera apart by the mesh and spread drawn: the earlier frame at the earlier height', () => {
    const source = foldFloorSource();
    const mesh = {};
    const other = {};
    // One camera, asked for at one spread, then at another (the paper reaches lower), then for the next step's mesh.
    source.asked(A.camera.rotation, A.room, -100, { mesh, amount: 1 });
    source.asked(A.camera.rotation, A.room, -140, { mesh, amount: 2 });
    source.asked(A.camera.rotation, A.room, -60, { mesh: other, amount: 2 });
    // The worker was a frame behind: the first spread's frame comes in after both were asked for.
    source.painted(A.camera, { mesh, amount: 1 });
    expect(source.shown()).toEqual(foldFloorPlacement(A.camera, A.room, -100));
    source.painted(A.camera, { mesh, amount: 2 });
    expect(source.shown()).toEqual(foldFloorPlacement(A.camera, A.room, -140));
    source.painted(A.camera, { mesh: other, amount: 2 });
    expect(source.shown()).toEqual(foldFloorPlacement(A.camera, A.room, -60));
    // A frame of a scene never asked for at that camera moves nothing.
    source.painted(A.camera, { mesh, amount: 1 });
    expect(source.shown()).toEqual(foldFloorPlacement(A.camera, A.room, -60));
    // A frame that says nothing of its scene takes the newest ask of its camera, as before.
    const unsaid = foldFloorSource();
    unsaid.asked(A.camera.rotation, A.room, -100, { mesh, amount: 1 });
    unsaid.asked(A.camera.rotation, A.room, -140, { mesh, amount: 2 });
    unsaid.painted(A.camera);
    expect(unsaid.shown()).toEqual(foldFloorPlacement(A.camera, A.room, -140));
  });

  it('tells no one when a frame shows the floor where it is, and goes with the 3D picture', () => {
    const source = foldFloorSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    source.asked(A.camera.rotation, A.room, -100);
    source.painted(A.camera);
    source.painted({ ...A.camera });
    expect(told).toBe(1);
    // A picture on screen at once (the main-thread one, a flat picture turned): placed with it.
    source.placed(B.camera, B.room, -50);
    expect(source.shown()).toEqual(foldFloorPlacement(B.camera, B.room, -50));
    source.placed(B.camera, B.room, -50);
    expect(told).toBe(2);
    source.clear();
    expect(source.shown()).toBeNull();
    expect(told).toBe(3);
    // Nothing asked before it is drawn after it.
    source.painted(A.camera);
    expect(source.shown()).toBeNull();
    source.clear();
    expect(told).toBe(3);
  });
});
