import { describe, expect, it } from 'vitest';
import {
  cameraUniforms,
  multiplyMat3,
  projectViewPoint,
  toViewSpace,
  transposeMat3,
  viewRotation,
  viewRotationFor,
  type CameraUniforms,
  type Mat3,
} from '@treemaker/origami-simulator';
import { toSimBasis } from '../../../paper3d/folded3dMesh';
import { drawnCamera } from '../../../simulator/simulatorSession';
import { FOLDED_3D_SILHOUETTE_FACTOR } from '../../../paper3d/folded3dFrame';
import { FOLD_USER_PER_UNIT } from '../foldCanvasGeometry';
import {
  FOLD_FRONT_VIEW,
  applyHomography,
  applyMat3,
  displayToOrbitDirection,
  foldFlatHomography,
  foldHomeOrient,
  foldHomeRotation,
  foldHomographyCss,
  foldKernelFrame,
  foldOrbitAnglesOf,
  foldOrbitRotation,
  foldOrbitView,
  foldPlacedBounds,
  foldPlacedCamera,
  foldPlacedCameraUniforms,
  foldPlacedPivot,
  foldPointerInDrawnFrame,
  foldTableShrink,
  foldUntiltedHomeRotation,
  isIdentityHomography,
  kernelToModel,
  rotationAbout,
  type FoldOrbitAngles,
  type FoldPaneFrame,
  type Vec3,
} from './foldPlacedCamera';

/**
 * The folded pane's 3D camera adapter (`foldPlacedCamera.ts`): the 2D camera
 * and the orbit, to the worker's camera. Every projection here is the
 * worker's own — `cameraUniforms` at the mesh's centre and radius, then the
 * shader's CPU mirror (`toViewSpace`, `projectViewPoint`) — so what is pinned
 * is where a vertex is drawn, not pixels (D16).
 */

/** The kernel frame of a unit-square sheet, as `KernelFrame::affine` writes it: 400 units, y down. */
const MODEL_TO_KERNEL: [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
] = [
  [400, 0, 0, -200],
  [0, -400, 0, 200],
  [0, 0, 400, 0],
];
const kernel = foldKernelFrame({ model_to_kernel: MODEL_TO_KERNEL });
const modelToKernel = (m: Vec3): Vec3 =>
  MODEL_TO_KERNEL.map(
    (row) => row[0] * m[0] + row[1] * m[1] + row[2] * m[2] + row[3]
  ) as unknown as Vec3;

/** A mesh centroid above the table, as a raised flap puts it. */
const CENTROID_MODEL: Vec3 = [0.4, 0.55, 0.18];
const CENTROID = modelToKernel(CENTROID_MODEL);
const RADIUS = 260;

/** A mesh vertex for a model point: kernel, about the centroid, in the sim basis. */
const simVertex = (m: Vec3): Vec3 => {
  const k = modelToKernel(m);
  return toSimBasis([k[0] - CENTROID[0], k[1] - CENTROID[1], k[2] - CENTROID[2]]);
};

/** A 2D frame: the pane's frame to device px, panned, zoomed and (optionally) turned on screen. */
function frameOf(
  zoom: number,
  origin: [number, number],
  turn = 0,
  viewport = { width: 900, height: 600, dpr: 2 }
): FoldPaneFrame {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return { view: { origin, ex: [zoom * c, zoom * s], ey: [zoom * s, -zoom * c] }, viewport };
}

const paneDevice = (frame: FoldPaneFrame, x: number, y: number): [number, number] => [
  frame.view.origin[0] + x * frame.view.ex[0] + y * frame.view.ey[0],
  frame.view.origin[1] + x * frame.view.ex[1] + y * frame.view.ey[1],
];

/** The worker's camera for a request (`drawnCamera`): the mesh centred, the radius it was sized from. */
const workerCamera = (request: ReturnType<typeof foldPlacedCamera>): CameraUniforms =>
  cameraUniforms(request.view, [0, 0, 0], RADIUS, request.width, request.height, request.principal);

const project = (camera: CameraUniforms, v: Vec3): [number, number] =>
  projectViewPoint(toViewSpace(v[0], v[1], v[2], camera), camera);

const HOMES = [
  { flipped: false, rotation: 0 },
  { flipped: true, rotation: 0 },
  { flipped: false, rotation: Math.PI / 2 },
  { flipped: true, rotation: -0.7 },
];

const TABLE: Vec3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0.25, 0.8, 0],
  [0.5, 0.5, 0],
];

describe('the home camera', () => {
  it('is the step view on the table, and turns paper rather than mirroring it', () => {
    for (const home of HOMES) {
      const h = foldHomeRotation(home);
      // The flat scene's view: the mirror x ↦ −x when turned over, then the rotation.
      const c = Math.cos(home.rotation);
      const s = Math.sin(home.rotation);
      for (const [x, y] of [
        [0.3, 0.9],
        [1, 0],
        [-0.2, 0.4],
      ] as const) {
        const mx = home.flipped ? -x : x;
        const seen = applyMat3(h, [x, y, 0]);
        expect(seen[0]).toBeCloseTo(c * mx - s * y, 12);
        expect(seen[1]).toBeCloseTo(s * mx + c * y, 12);
        expect(seen[2]).toBe(0);
      }
      // Turned over is seen from −z: a point above the table is below it on screen.
      expect(applyMat3(h, [0, 0, 1])[2]).toBe(home.flipped ? -1 : 1);
      const det =
        h[0] * (h[4] * h[8] - h[5] * h[7]) -
        h[1] * (h[3] * h[8] - h[5] * h[6]) +
        h[2] * (h[3] * h[7] - h[4] * h[6]);
      expect(det).toBeCloseTo(1, 12);
    }
  });

  it('turns a 3D state’s tilt first, then the view, and is the view alone, bit for bit, with none', () => {
    const tilt = multiplyMat3(rotationAbout([0, 1, 0], 0.9), rotationAbout([1, 0, 0], -0.4));
    const rows = [
      [tilt[0], tilt[1], tilt[2]],
      [tilt[3], tilt[4], tilt[5]],
      [tilt[6], tilt[7], tilt[8]],
    ] as const;
    for (const home of HOMES) {
      expect(foldHomeRotation(home)).toEqual(foldUntiltedHomeRotation(home));
      const tilted = { ...home, tilt: rows };
      // The view's own turn is the untilted home, whatever the tilt.
      expect(foldUntiltedHomeRotation(tilted)).toEqual(foldUntiltedHomeRotation(home));
      // A model point is tilted, then seen as the view sees it.
      const h = foldHomeRotation(tilted);
      for (const point of [...TABLE, CENTROID_MODEL, [0.2, -0.3, 0.6] as const]) {
        const seen = applyMat3(h, point);
        const expected = applyMat3(foldHomeRotation(home), applyMat3(tilt, point));
        seen.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 12));
      }
    }
  });

  it('reads the kernel frame back: scale, orthogonal linear part, offset', () => {
    expect(kernel.scale).toBeCloseTo(400, 9);
    const m: Vec3 = [0.3, 0.7, 0.2];
    const back = kernelToModel(kernel, modelToKernel(m));
    back.forEach((value, i) => expect(value).toBeCloseTo(m[i]!, 12));
  });
});

describe('the orbit camera at the front view', () => {
  it('draws the display frame face on: view x and y are the display x and y, depth toward the eye', () => {
    for (const home of HOMES) {
      const h = foldHomeRotation(home);
      const orient = foldHomeOrient(h, kernel);
      const rotation = viewRotationFor(foldOrbitView(FOLD_FRONT_VIEW, orient));
      for (const m of [
        [0.9, 0.1, 0.3],
        [0.2, 0.6, -0.4],
      ] as Vec3[]) {
        const view = applyMat3(rotation, simVertex(m));
        const display = applyMat3(h, [
          m[0] - CENTROID_MODEL[0],
          m[1] - CENTROID_MODEL[1],
          m[2] - CENTROID_MODEL[2],
        ]);
        view.forEach((value, i) => expect(value).toBeCloseTo(400 * display[i]!, 9));
      }
    }
  });

  it('names the display z as the cube’s Front and the display y as its Top: the frame the camera’s angles turn in', () => {
    const close = (got: Vec3, want: Vec3) =>
      got.forEach((value, i) => expect(Math.abs(value - want[i]!)).toBeLessThan(1e-15));
    close(displayToOrbitDirection([0, 0, 1]), [0, 0, -1]);
    close(displayToOrbitDirection([0, 1, 0]), [0, 1, 0]);
    close(displayToOrbitDirection([1, 0, 0]), [1, 0, 0]);
  });
});

/**
 * Main's camera before the held face stood up facing you
 * (`implementation-plans/fold-3d-hold-still.md`, "Facing you"), copied in so
 * the two are compared rather than one with itself: the orbit turned from
 * `FACE_ON = viewRotation(0, 0)`, the y/z swap, and its top view was yaw 0,
 * pitch 0 and roll 0.
 */
const MAIN_FACE_ON: Mat3 = [1, 0, 0, 0, 0, 1, 0, 1, 0];
const SIM_BASIS: Mat3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];
const mainOrient = (h: Mat3): Mat3 =>
  multiplyMat3(
    transposeMat3(MAIN_FACE_ON),
    multiplyMat3(h, multiplyMat3(transposeMat3(kernel.linear), transposeMat3(SIM_BASIS)))
  );
const mainOrbitRotation = (angles: FoldOrbitAngles): Mat3 => {
  const c = Math.cos(angles.roll);
  const s = Math.sin(angles.roll);
  return multiplyMat3(
    multiplyMat3([c, s, 0, -s, c, 0, 0, 0, 1], viewRotation(angles.yaw, angles.pitch)),
    transposeMat3(MAIN_FACE_ON)
  );
};

describe('the front view is main’s top view’s camera', () => {
  const frames = [
    frameOf(1.3, [450, 300]),
    frameOf(0.62, [-120, 940], -1.1),
    frameOf(2.4, [700, 120], 0.35),
    frameOf(5, [10, 20], Math.PI, { width: 1800, height: 1000, dpr: 2 }),
  ];
  const centroids: Vec3[] = [
    CENTROID,
    modelToKernel([0.1, 0.9, -0.3]),
    modelToKernel([0.5, 0.5, 0]),
  ];

  it('draws with main’s camera at {0, 0, 0} to 1e-12, over frames, pivots, zooms and 2D turns', () => {
    for (const home of HOMES) {
      const h = foldHomeRotation(home);
      for (const centroid of centroids) {
        for (const radius of [RADIUS, 37]) {
          const pivot = foldPlacedPivot(kernel, h, centroid, radius);
          for (const frame of frames) {
            const now = foldPlacedCamera(
              frame,
              pivot,
              foldOrbitView(FOLD_FRONT_VIEW, foldHomeOrient(h, kernel))
            );
            const main = foldPlacedCamera(
              frame,
              pivot,
              foldOrbitView({ yaw: 0, pitch: 0, roll: 0 }, mainOrient(h))
            );
            const a = cameraUniforms(
              now.view,
              [0, 0, 0],
              radius,
              now.width,
              now.height,
              now.principal
            );
            const b = cameraUniforms(
              main.view,
              [0, 0, 0],
              radius,
              main.width,
              main.height,
              main.principal
            );
            a.rotation.forEach((value, i) =>
              expect(Math.abs(value - b.rotation[i]!)).toBeLessThanOrEqual(1e-12)
            );
            expect({ ...a, rotation: null }).toEqual({ ...b, rotation: null });
          }
        }
      }
    }
  });

  it('reaches every camera main drew: its rotation of the display frame, read as angles now, draws it again', () => {
    const h = foldHomeRotation({ flipped: true, rotation: -0.7 });
    const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
    const frame = frameOf(1.3, [450, 300], 0.35);
    for (const angles of [
      { yaw: 0, pitch: -0.65, roll: 0 },
      { yaw: Math.PI / 4, pitch: -1.1, roll: 0 },
      { yaw: Math.PI, pitch: -2.4, roll: 0 },
      { yaw: -2.1, pitch: -0.3, roll: 0.4 },
    ]) {
      const main = foldPlacedCamera(frame, pivot, foldOrbitView(angles, mainOrient(h)));
      const now = foldPlacedCamera(
        frame,
        pivot,
        foldOrbitView(foldOrbitAnglesOf(mainOrbitRotation(angles)), foldHomeOrient(h, kernel))
      );
      const a = viewRotationFor(now.view);
      const b = viewRotationFor(main.view);
      a.forEach((value, i) => expect(Math.abs(value - b[i]!)).toBeLessThanOrEqual(1e-12));
    }
  });
});

describe('the orbit as a rotation of the display frame', () => {
  it('is the identity at the front view, and its angles round-trip for every rotation', () => {
    expect(foldOrbitRotation(FOLD_FRONT_VIEW).map((v) => Math.round(v * 1e12) / 1e12 + 0)).toEqual([
      1, 0, 0, 0, 1, 0, 0, 0, 1,
    ]);
    const axes: Vec3[] = [
      [1, 0, 0],
      [0, 1, 0],
      [0.6, 0.8, 0],
      [0.48, -0.6, 0.64],
      [0, 0, 1],
    ];
    for (const axis of axes) {
      for (const angle of [0.3, -1.2, 2.5, Math.PI / 2]) {
        const rotation = rotationAbout(axis, angle);
        const back = foldOrbitRotation(foldOrbitAnglesOf(rotation));
        back.forEach((value, i) => expect(value).toBeCloseTo(rotation[i]!, 9));
      }
    }
  });

  it('draws what it says: the camera’s view rotation is the orbit after the front view', () => {
    const h = foldHomeRotation({ flipped: true, rotation: 0.4 });
    const orient = foldHomeOrient(h, kernel);
    const angles: FoldOrbitAngles = { yaw: 0.7, pitch: -0.5, roll: 0.2 };
    const camera = viewRotationFor(foldOrbitView(angles, orient));
    const atFront = viewRotationFor(foldOrbitView(FOLD_FRONT_VIEW, orient));
    const expected = multiplyMat3(foldOrbitRotation(angles), atFront);
    camera.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 12));
  });
});

describe('foldPlacedCamera, the adapter', () => {
  const frames = [
    frameOf(1.3, [450, 300]),
    frameOf(0.62, [-120, 940]),
    frameOf(2.4, [700, 120], 0.35),
  ];

  it('draws paper in the held face’s plane at the front view exactly where the flat painter does (D15, D16)', () => {
    for (const home of HOMES) {
      const h = foldHomeRotation(home);
      const orient = foldHomeOrient(h, kernel);
      const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
      for (const frame of frames) {
        const camera = workerCamera(
          foldPlacedCamera(frame, pivot, foldOrbitView(FOLD_FRONT_VIEW, orient))
        );
        for (const m of TABLE) {
          const seen = applyMat3(h, m);
          const [x, y] = project(camera, simVertex(m));
          const [ex, ey] = paneDevice(frame, seen[0], seen[1]);
          expect(x).toBeCloseTo(ex, 7);
          expect(y).toBeCloseTo(ey, 7);
        }
      }
    }
  });

  it('corrects the zoom by the perspective’s shrink at the table, which a pivot above it brings', () => {
    const h = foldHomeRotation({ flipped: false, rotation: 0 });
    const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
    expect(pivot.display[2]).toBeCloseTo(0.18, 12);
    const shrink = foldTableShrink(pivot);
    expect(shrink).toBeLessThan(1);
    expect(shrink).toBeCloseTo((RADIUS * 3.2) / (RADIUS * 3.2 + 400 * 0.18), 12);
    // Paper level with the pivot is drawn larger than the table, as it is nearer.
    const frame = frames[0]!;
    const camera = workerCamera(
      foldPlacedCamera(frame, pivot, foldOrbitView(FOLD_FRONT_VIEW, foldHomeOrient(h, kernel)))
    );
    const a = project(camera, simVertex([0, 0.5, 0.18]));
    const b = project(camera, simVertex([1, 0.5, 0.18]));
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(1.3 / shrink, 7);
  });

  it('puts the pivot at the principal point, so a pan slides the picture and an orbit turns it in place', () => {
    const h = foldHomeRotation({ flipped: true, rotation: 1.1 });
    const orient = foldHomeOrient(h, kernel);
    const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
    for (const frame of frames) {
      for (const angles of [FOLD_FRONT_VIEW, { yaw: 0.9, pitch: -0.6, roll: 0.3 }]) {
        const request = foldPlacedCamera(frame, pivot, foldOrbitView(angles, orient));
        const at = paneDevice(frame, pivot.display[0], pivot.display[1]);
        expect(request.principal[0]).toBeCloseTo(at[0] - frame.viewport.width / 2, 9);
        expect(request.principal[1]).toBeCloseTo(at[1] - frame.viewport.height / 2, 9);
        const [x, y] = project(workerCamera(request), [0, 0, 0]);
        expect(x).toBeCloseTo(at[0], 7);
        expect(y).toBeCloseTo(at[1], 7);
      }
    }
  });

  it('takes the 2D camera’s turn on screen as a roll, and never its zoom from the orbit', () => {
    const h = foldHomeRotation({ flipped: false, rotation: 0 });
    const orient = foldHomeOrient(h, kernel);
    const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
    const request = foldPlacedCamera(frames[2]!, pivot, {
      ...foldOrbitView({ yaw: 0, pitch: 0, roll: 0.1 }, orient),
      zoom: 3,
    });
    expect(request.view.roll).toBeCloseTo(0.1 + 0.35, 12);
    const plain = foldPlacedCamera(
      frames[2]!,
      pivot,
      foldOrbitView({ yaw: 0, pitch: 0, roll: 0.1 }, orient)
    );
    expect(request.view.zoom).toBe(plain.view.zoom);
  });
});

describe('foldPointerInDrawnFrame', () => {
  it('maps a client point into the frame the worker drew, whose pixels can be fewer than asked', () => {
    const box = { left: 100, top: 50, width: 450, height: 300 };
    // Asked for 900 × 600 device px; the shared buffer clamped it to 600 × 400.
    expect(foldPointerInDrawnFrame({ x: 325, y: 200 }, box, { width: 600, height: 400 })).toEqual({
      x: 300,
      y: 200,
    });
    expect(foldPointerInDrawnFrame({ x: 100, y: 50 }, box, { width: 600, height: 400 })).toEqual({
      x: 0,
      y: 0,
    });
    expect(foldPointerInDrawnFrame({ x: 550, y: 350 }, box, { width: 900, height: 600 })).toEqual({
      x: 900,
      y: 600,
    });
    expect(
      foldPointerInDrawnFrame({ x: 1, y: 1 }, { ...box, width: 0 }, { width: 10, height: 10 })
    ).toBeNull();
  });

  it('builds the camera the worker draws a whole frame with, for the main-thread picture (`drawnCamera` at full size)', () => {
    const h = foldHomeRotation({ flipped: true, rotation: 0.4 });
    const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
    const frame = frameOf(1.4, [700, 380], 0.2, { width: 1800, height: 1000, dpr: 2 });
    for (const angles of [FOLD_FRONT_VIEW, { yaw: 0.7, pitch: -0.65, roll: 0.2 }]) {
      const request = foldPlacedCamera(
        frame,
        pivot,
        foldOrbitView(angles, foldHomeOrient(h, kernel))
      );
      const mesh = { center: [0, 0, 0] as [number, number, number], radius: RADIUS };
      expect(foldPlacedCameraUniforms(request, mesh)).toEqual(
        drawnCamera(
          {
            view: request.view,
            center: mesh.center,
            radius: RADIUS,
            width: request.width,
            height: request.height,
            principal: request.principal,
          },
          request.width,
          request.height
        )
      );
    }
  });

  it('finds the vertex under the pointer in a clamped frame, drawn with the principal point the worker scales (`drawnCamera`)', () => {
    const h = foldHomeRotation({ flipped: false, rotation: 0.4 });
    const orient = foldHomeOrient(h, kernel);
    const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
    // Asked for 1800 × 1000 device px off centre; the shared buffer drew 1100 × 611.
    const frame = frameOf(1.4, [700, 380], 0, { width: 1800, height: 1000, dpr: 2 });
    const box = { left: 40, top: 70, width: 900, height: 500 };
    for (const angles of [FOLD_FRONT_VIEW, { yaw: 0.7, pitch: -0.65, roll: 0.2 }]) {
      const request = foldPlacedCamera(frame, pivot, foldOrbitView(angles, orient));
      const asked = workerCamera(request);
      const drawn = drawnCamera(
        {
          view: request.view,
          center: [0, 0, 0],
          radius: RADIUS,
          width: request.width,
          height: request.height,
          principal: request.principal,
        },
        1100,
        611
      );
      for (const m of [...TABLE.slice(0, 3), CENTROID_MODEL]) {
        // Where the pane shows the vertex: the asked camera's device px, in CSS px over the box.
        const [ax, ay] = project(asked, simVertex(m));
        const client = {
          x: box.left + ax / frame.viewport.dpr,
          y: box.top + ay / frame.viewport.dpr,
        };
        const [dx, dy] = project(drawn, simVertex(m));
        const at = foldPointerInDrawnFrame(client, box, drawn)!;
        expect(Math.abs(at.x - dx)).toBeLessThan(1e-3);
        expect(Math.abs(at.y - dy)).toBeLessThan(1e-3);
      }
    }
  });
});

describe('foldFlatHomography, a flat state under the camera', () => {
  const h = foldHomeRotation({ flipped: false, rotation: 0.5 });
  const orient = foldHomeOrient(h, kernel);
  const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
  const frame = frameOf(1.1, [380, 330]);

  it('is the identity at the front view: the flat painter’s picture is in place', () => {
    const map = foldFlatHomography(frame, pivot, foldOrbitView(FOLD_FRONT_VIEW, orient));
    expect(isIdentityHomography(map, frame.viewport.width, frame.viewport.height, 1e-6)).toBe(true);
  });

  it('carries the flat picture of a table point to where the 3D camera draws it, at any orbit', () => {
    for (const angles of [
      { yaw: 0.4, pitch: -0.65, roll: 0 },
      { yaw: -2.1, pitch: -1.2, roll: 0.5 },
    ]) {
      const view = foldOrbitView(angles, orient);
      const map = foldFlatHomography(frame, pivot, view);
      const camera = workerCamera(foldPlacedCamera(frame, pivot, view));
      for (const m of TABLE) {
        const seen = applyMat3(h, m);
        const [qx, qy] = paneDevice(frame, seen[0], seen[1]);
        const [X, Y] = applyHomography(map, qx, qy);
        const [x, y] = project(camera, simVertex(m));
        expect(X).toBeCloseTo(x, 6);
        expect(Y).toBeCloseTo(y, 6);
      }
    }
  });

  it('is the same map in CSS px, as the matrix3d it is applied with', () => {
    const map = foldFlatHomography(
      frame,
      pivot,
      foldOrbitView({ yaw: 0.3, pitch: -0.4, roll: 0.1 }, orient)
    );
    const css = foldHomographyCss(map, 2);
    const numbers = css.slice('matrix3d('.length, -1).split(',').map(Number);
    // Column-major 4 × 4 on (x, y, 0, 1).
    const at = (u: number, v: number) => {
      const X = numbers[0]! * u + numbers[4]! * v + numbers[12]!;
      const Y = numbers[1]! * u + numbers[5]! * v + numbers[13]!;
      const W = numbers[3]! * u + numbers[7]! * v + numbers[15]!;
      return [X / W, Y / W];
    };
    for (const [u, v] of [
      [10, 20],
      [200, 150],
      [430, 5],
    ]) {
      const [X, Y] = applyHomography(map, u * 2, v * 2);
      const [cx, cy] = at(u, v);
      expect(cx).toBeCloseTo(X / 2, 6);
      expect(cy).toBeCloseTo(Y / 2, 6);
    }
  });
});

describe('foldPlacedBounds, what Fit frames', () => {
  it('is the bounding sphere’s circle at the corrected scale, in user space, the same at every orbit', () => {
    const h = foldHomeRotation({ flipped: false, rotation: 0 });
    const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
    const bounds = foldPlacedBounds(pivot, { x: 0.1, y: -0.2 });
    const radius =
      ((RADIUS / 400) * FOLDED_3D_SILHOUETTE_FACTOR * FOLD_USER_PER_UNIT) / foldTableShrink(pivot);
    expect(bounds.maxX - bounds.minX).toBeCloseTo(2 * radius, 9);
    expect(bounds.maxY - bounds.minY).toBeCloseTo(2 * radius, 9);
    expect((bounds.minX + bounds.maxX) / 2).toBeCloseTo((0.4 + 0.1) * FOLD_USER_PER_UNIT, 9);
    expect((bounds.minY + bounds.maxY) / 2).toBeCloseTo(-(0.55 - 0.2) * FOLD_USER_PER_UNIT, 9);
  });

  it('frames all the paper a frame kept from another mesh holds: a sphere of its reach about the pivot, from the kept eye', () => {
    const h = foldHomeRotation({ flipped: false, rotation: 0 });
    const pivot = foldPlacedPivot(kernel, h, CENTROID, RADIUS);
    const own = foldPlacedBounds(pivot, { x: 0, y: 0 });
    // The tangent cone's formula at the frame's own radius is the silhouette factor's.
    const same = foldPlacedBounds(pivot, { x: 0, y: 0 }, RADIUS * (1 + 1e-12));
    expect(same.maxX - same.minX).toBeCloseTo(own.maxX - own.minX, 6);
    // Paper reaching 1.3 radii from the pivot: seen from 3.2 radii away, r·d/√(d² − r²).
    const wide = foldPlacedBounds(pivot, { x: 0, y: 0 }, 1.3 * RADIUS);
    const d = 3.2 * RADIUS;
    const r = 1.3 * RADIUS;
    const expected =
      (((r * d) / Math.sqrt(d * d - r * r) / 400) * FOLD_USER_PER_UNIT) / foldTableShrink(pivot);
    expect(wide.maxX - wide.minX).toBeCloseTo(2 * expected, 9);
    expect((wide.minX + wide.maxX) / 2).toBeCloseTo((own.minX + own.maxX) / 2, 9);
  });
});
