import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  projectViewPoint,
  toViewSpace,
  transposeMat3,
  viewRotationFor,
  type CameraUniforms,
  type Mat3,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import { folded3dSceneMesh } from '../../cp-workspace/folded/folded3dStoredScene';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import {
  foldHomeOrient,
  foldHomeRotation,
  foldKernelFrame,
} from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldPlacedScene, FoldView } from '../../fold/engine/foldEngineWire';
import { diagonalStandingScene } from '../../fold/sequence/foldScene.fixtures';
import {
  DEFAULT_FOLDED_3D_CAMERA,
  antipodalCamera,
  folded3dFrameRadius,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import type { Folded3dMesh } from '../../paper3d/folded3dMesh';
import {
  folded3dFrameFillZoom,
  folded3dMeshPayload,
  folded3dWindowRenderSettings,
  folded3dWindowView,
} from '../../paper3d/folded3dWindow';
import {
  nextSimulatorOrbitView,
  nextSimulatorRollView,
  setUprightView,
  withRollAbsorbed,
  type SimulatorOrbitView,
} from '../../paper3d/orbit/simulatorOrbit';
import {
  PAPER_FLOOR_EXTENT,
  floorHeight,
  floorPlacement,
  floorUp,
  type FloorPlacement,
} from '../../paper3d/paperFloor';
import { posedMesh } from '../../paper3d/posedMesh';
import { IDENTITY, applyMat3, roomRotation, type Vec3 } from '../../paper3d/roomCamera';
import { drawnCamera } from '../../simulator/simulatorSession';
import { DEFAULT_DIAGRAM_STYLE } from '../document/diagramDocument';
import { foldStateDiagramCamera } from '../fold/foldStep3dCamera';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { poseFloorSource, type PoseFloorSource } from './usePoseFloor';

/**
 * The floor in Pose's 3D view (`implementation-plans/pose-floor-rotation.md`,
 * section 4), over the kernel's own two-face hinge (`paper3d/__fixtures__`)
 * meshed as the view meshes a step's model (`folded3dSceneMesh`). Each camera
 * is asked as the view's `pushCamera` asks it, and each frame is the one the
 * worker paints for it: framed by the payload the runtime loads
 * (`folded3dMeshPayload`), with the camera the worker draws it with
 * (`drawnCamera`), from Pose's render settings.
 */

// Counted by the cache's test; every other test reads the real measure through it.
vi.mock('../../paper3d/paperFloor', async (importOriginal) => {
  const floor = await importOriginal<typeof import('../../paper3d/paperFloor')>();
  return { ...floor, floorHeight: vi.fn(floor.floorHeight) };
});

const HINGE = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'paper3d',
      '__fixtures__',
      'hinge_90.rendermodel.json'
    ),
    'utf8'
  )
) as OristudioCpFolded3dRenderModel;

function meshOf(model: OristudioCpFolded3dRenderModel): Folded3dMesh {
  const built = folded3dSceneMesh(model, null);
  if (built.kind !== 'mesh') throw new Error('the fixture did not mesh');
  return built.mesh;
}

const MESH = meshOf(HINGE);

/** The stage's frame, device px. */
const WIDTH = 1200;
const HEIGHT = 800;

/** Pose's render settings at the spread `amount` (`DiagramPose3dView`), or with none said. */
function settingsAt(amount: number | undefined): RenderSettings {
  const settings = folded3dWindowRenderSettings({
    style: diagramPaperStyle(DEFAULT_DIAGRAM_STYLE),
    displayStyle: 'Paper5',
    devicePixelRatio: 1,
  });
  return amount === undefined ? settings : { ...settings, displacementScale: amount };
}

/** The camera the worker paints `view` with for `mesh`: the view with the window's fill, framed by the mesh. */
function frameOf(view: SimulatorOrbitView, mesh = MESH): CameraUniforms {
  const { payload } = folded3dMeshPayload(mesh);
  return drawnCamera(
    {
      view: { ...view, zoom: view.zoom * folded3dFrameFillZoom(WIDTH, HEIGHT) },
      center: payload.center,
      radius: payload.radius,
      width: WIDTH,
      height: HEIGHT,
    },
    WIDTH,
    HEIGHT
  );
}

/** What the view does with a camera (`pushCamera`): the floor asked from the kept camera, then the worker. */
function push(floor: PoseFloorSource, view: SimulatorOrbitView, mesh = MESH): CameraUniforms {
  floor.ask(view, withRollAbsorbed(view));
  return frameOf(view, mesh);
}

/** A frame presented (`present`), drawn from `mesh` at the spread `amount`: the floor it shows. */
function paint(
  floor: PoseFloorSource,
  camera: CameraUniforms,
  mesh = MESH,
  amount: number | undefined = 0
): FloorPlacement | null {
  floor.painted(camera, { mesh, settings: settingsAt(amount) });
  return floor.layer.shown();
}

/** A floor drawing `mesh` at `amount`, as the view's first commit has it. */
function floorFor(mesh: Folded3dMesh | null = MESH, amount = 0): PoseFloorSource {
  const floor = poseFloorSource();
  floor.draws(mesh, amount);
  return floor;
}

/** The room a camera's orbit turns: its angles, with no roll (L4). */
const roomOf = (view: { yaw: number; pitch: number }): Mat3 =>
  roomRotation({ yaw: view.yaw, pitch: view.pitch, roll: 0 });

/** The view the stage shows a stored camera at: what the viewport is handed (`setView`). */
const viewOf = (camera: FoldedFigureCamera): SimulatorOrbitView => folded3dWindowView(camera);

/** The height in `room` of each vertex of `mesh` as `camera` draws it. */
function drawnHeights(mesh: Folded3dMesh, camera: CameraUniforms, room: Mat3): number[] {
  const heights: number[] = [];
  for (let at = 0; at + 2 < mesh.positions.length; at += 3) {
    const view = toViewSpace(
      mesh.positions[at]!,
      mesh.positions[at + 1]!,
      mesh.positions[at + 2]!,
      camera
    );
    heights.push(applyMat3(transposeMat3(room), view)[2]);
  }
  return heights;
}

/** The lowest point of the paper as `camera` draws it, in `room`. */
const lowestDrawn = (camera: CameraUniforms, room: Mat3) =>
  Math.min(...drawnHeights(MESH, camera, room));

const applyHomography = (h: FloorPlacement['homography'], u: number, v: number) => {
  const w = h[6] * u + h[7] * v + h[8];
  return [(h[0] * u + h[1] * v + h[2]) / w, (h[3] * u + h[4] * v + h[5]) / w] as const;
};

const CORNERS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const;

/** A step's 3D Fold state: the hinge standing on Fold's table, as `foldStep3dPicture.test.ts` has it. */
function standing(): FoldPlacedScene {
  const scene = diagonalStandingScene();
  return {
    ...scene,
    spatial: { ...scene.spatial, render: HINGE, face_ids: [0, 1], edge_ids: [0, 1, 2, 3, 4] },
  };
}

/** A Shift-drag in Pose (`nextSimulatorRollView`), `dx` px along from `view`. */
const rolled = (view: SimulatorOrbitView, dx: number) =>
  nextSimulatorRollView(
    view,
    { x: 0, y: 0, yaw: view.yaw, pitch: view.pitch, roll: view.roll ?? 0 },
    { x: dx, y: 0 }
  );

/** A plain drag in Pose (`nextSimulatorOrbitView`), `dy` px down from `view`. */
const tilted = (view: SimulatorOrbitView, dy: number) =>
  nextSimulatorOrbitView(
    view,
    { x: 0, y: 0, yaw: view.yaw, pitch: view.pitch, roll: view.roll ?? 0 },
    { x: 0, y: dy }
  );

/** The camera the step keeps for a view (`DiagramPose3dView`'s `shown`): yaw, pitch, zoom and the orient. */
function keptCamera(view: SimulatorOrbitView): FoldedFigureCamera {
  const kept = withRollAbsorbed(view);
  return kept.orient
    ? { yaw: kept.yaw, pitch: kept.pitch, zoom: kept.zoom, orient: kept.orient }
    : { yaw: kept.yaw, pitch: kept.pitch, zoom: kept.zoom };
}

/** Exact to this share of the frame's radius: rounding, no more. */
const ROUNDING = 1e-9 * MESH.radius;

describe('the floor in Pose: the roll folded in (L4)', () => {
  it('stays level while a Shift-drag turns the model on it, under the paper as each frame draws it', () => {
    const floor = floorFor();
    const start = viewOf(DEFAULT_FOLDED_3D_CAMERA);
    const room = roomOf(start);
    const heights = new Set<number>();
    for (const dx of [0, 40, 95, 160, 250]) {
      const view = rolled(start, dx);
      const camera = push(floor, view);
      // The worker draws the roll; the floor is placed in the room with none in it.
      expect(camera.rotation).toEqual(viewRotationFor(view));
      const height = floorHeight(MESH, floorUp(withRollAbsorbed(view).orient ?? IDENTITY))!;
      heights.add(height);
      expect(paint(floor, camera)).toEqual(floorPlacement(camera, room, height));
      // The paper's lowest point as this frame draws it is on the floor.
      expect(Math.abs(lowestDrawn(camera, room) - height)).toBeLessThan(ROUNDING);
    }
    // The model turned on it: its lowest point moved.
    expect(heights.size).toBeGreaterThan(1);
  });

  it('is placed by the camera stored at rest exactly where the last live frame placed it', () => {
    const floor = floorFor();
    const start = viewOf(DEFAULT_FOLDED_3D_CAMERA);
    let view = start;
    let live: FloorPlacement | null = null;
    for (const dx of [30, 70, 120]) {
      view = rolled(start, dx);
      live = paint(floor, push(floor, view));
    }
    expect(live).not.toBeNull();
    // The view rests: the step keeps the camera with its roll in the orient, and it is pushed back in.
    const stored = keptCamera(view);
    expect(stored.orient).toBeDefined();
    expect(paint(floor, push(floor, viewOf(stored)))).toEqual(live);
  });

  it('lies under the paper after Set Upright, which turns the up the picture shows', () => {
    const floor = floorFor();
    const start = rolled(viewOf(DEFAULT_FOLDED_3D_CAMERA), 120);
    paint(floor, push(floor, start));
    const upright = setUprightView(start);
    const camera = push(floor, upright);
    const shown = paint(floor, camera);
    const room = roomOf(upright);
    const height = floorHeight(MESH, floorUp(upright.orient!))!;
    expect(shown).not.toBeNull();
    expect(shown).toEqual(floorPlacement(camera, room, height));
    expect(Math.abs(lowestDrawn(camera, room) - height)).toBeLessThan(ROUNDING);
  });
});

describe('the floor in Pose: its up, by the step', () => {
  it('lies under the held face’s normal for an Edit-linked step, whose camera has no orient', () => {
    const floor = floorFor();
    const view = viewOf(DEFAULT_FOLDED_3D_CAMERA);
    const camera = push(floor, view);
    // The renderer's y is the held face's normal (`SimulatorOrbitView.orient`): the floor under its least.
    const ys: number[] = [];
    for (let at = 1; at < MESH.positions.length; at += 3) ys.push(MESH.positions[at]!);
    const height = Math.min(...ys) - MESH.center[1];
    expect(paint(floor, camera)).toEqual(floorPlacement(camera, roomOf(view), height));
  });

  it('is the table Fold shows the state on for a Fold step: as folded, turned over, or turned in 3D', () => {
    const s = Math.SQRT1_2;
    /** The view a state is shown in, and how many of the hinge's six corners lie on its table. */
    const states: { view: FoldView; onTable: number }[] = [
      // As folded: the held face up, the fixture's other half hanging under it, its tip on the table.
      { view: { flipped: false, rotation: 0 }, onTable: 1 },
      // Turned over: the held face on the table, the other half standing up off it.
      { view: { flipped: true, rotation: 0 }, onTable: 5 },
      // Turned in 3D onto the other half (`FoldView.tilt`): it on the table, the held face standing.
      {
        view: {
          flipped: false,
          rotation: 0,
          tilt: [
            [s, -s, 0],
            [0, 0, -1],
            [s, s, 0],
          ],
        },
        onTable: 5,
      },
    ];
    const ups = states.map(({ view, onTable }) => {
      const scene = { ...standing(), view };
      const camera = foldStateDiagramCamera(scene);
      // Fold's default view has no roll: the step's orient is the home orient itself.
      const home = foldHomeOrient(foldHomeRotation(view), foldKernelFrame(scene.spatial));
      expect(camera.orient).toEqual(home);
      const up = floorUp(home);
      const floor = floorFor();
      const frame = push(floor, viewOf(camera));
      const shown = paint(floor, frame);
      expect(shown).not.toBeNull();
      expect(shown).toEqual(floorPlacement(frame, roomOf(camera), floorHeight(MESH, up)!));
      const heights: number[] = [];
      for (let at = 0; at + 2 < MESH.positions.length; at += 3) {
        const p: Vec3 = [MESH.positions[at]!, MESH.positions[at + 1]!, MESH.positions[at + 2]!];
        heights.push(p[0] * up[0] + p[1] * up[1] + p[2] * up[2]);
      }
      const least = Math.min(...heights);
      expect(heights.filter((height) => height - least < 1e-6 * MESH.radius)).toHaveLength(onTable);
      return up.map((value) => value.toFixed(9)).join();
    });
    // Three tables, three ups: the floor follows the state's table, not the renderer's axes.
    expect(new Set(ups).size).toBe(3);
  });
});

describe('the floor in Pose: where it is not drawn, and upside down (L25)', () => {
  /** The floor at `camera`, from a floor that was drawn the frame before. */
  function drawnAt(camera: FoldedFigureCamera): FloorPlacement | null {
    const floor = floorFor();
    expect(paint(floor, push(floor, viewOf(DEFAULT_FOLDED_3D_CAMERA)))).not.toBeNull();
    return paint(floor, push(floor, viewOf(camera)));
  }

  it('is not drawn from the Other Side, where the eye is under the table, nor from above', () => {
    // An Edit-linked step: its default, the other side of it, and straight down, as the view cube's Top looks.
    expect(drawnAt(DEFAULT_FOLDED_3D_CAMERA)).not.toBeNull();
    expect(drawnAt(antipodalCamera(DEFAULT_FOLDED_3D_CAMERA))).toBeNull();
    expect(drawnAt({ yaw: 0, pitch: 0, zoom: 1 })).toBeNull();
    // A Fold step: its default view, its other side, and its state's top view (`foldStep3dCamera.ts`).
    const scene = standing();
    expect(drawnAt(foldStateDiagramCamera(scene))).not.toBeNull();
    expect(drawnAt(foldStateDiagramCamera(scene, 'default', 'back'))).toBeNull();
    expect(drawnAt(foldStateDiagramCamera(scene, 'top'))).toBeNull();
  });

  it('is drawn upside down with the model past the top: the same eye’s picture, turned half about', () => {
    const start = viewOf(DEFAULT_FOLDED_3D_CAMERA);
    // A drag down from the default carries the eye over the top: the free orbit's pitch goes past 0.
    const past = tilted(start, 155);
    expect(start.pitch).toBeLessThan(0);
    expect(past.pitch).toBeGreaterThan(0);
    // The same eye this side of the top: yaw half a turn on, pitch the other way.
    const same: SimulatorOrbitView = { ...past, yaw: past.yaw + Math.PI, pitch: -past.pitch };
    const floor = floorFor();
    const pastFrame = push(floor, past);
    const upsideDown = paint(floor, pastFrame);
    const upright = paint(floor, push(floor, same));
    expect(upsideDown).not.toBeNull();
    expect(upright).not.toBeNull();
    expect(upsideDown!.opacity).toBeCloseTo(upright!.opacity, 12);
    // Each corner where the upright floor has it, turned half about the frame's centre, as the paper is.
    for (const [u, v] of CORNERS) {
      const [x, y] = applyHomography(upsideDown!.homography, u, v);
      const [ux, uy] = applyHomography(upright!.homography, u, v);
      expect(Math.abs(x - (WIDTH - ux))).toBeLessThan(1e-6);
      expect(Math.abs(y - (HEIGHT - uy))).toBeLessThan(1e-6);
    }
    // And under the paper as that frame draws it.
    const height = floorHeight(MESH, floorUp(IDENTITY))!;
    expect(Math.abs(lowestDrawn(pastFrame, roomOf(past)) - height)).toBeLessThan(ROUNDING);
  });
});

describe('the floor in Pose: in step with the paper', () => {
  /** The hinge with a spread field that lowers its lowest corner: its lowest point moves with the spread. */
  const SPREAD: Folded3dMesh = (() => {
    const displacement = new Float32Array(MESH.positions.length);
    let lowest = 0;
    for (let vertex = 0; vertex * 3 + 1 < MESH.positions.length; vertex += 1)
      if (MESH.positions[vertex * 3 + 1]! < MESH.positions[lowest * 3 + 1]!) lowest = vertex;
    displacement[lowest * 3 + 1] = -0.2 * MESH.radius;
    return { ...MESH, displacement };
  })();
  const UP = floorUp(IDENTITY);

  it('asks again for the camera on screen when the spread or the mesh changes, each frame at its own height', () => {
    const floor = floorFor(SPREAD, 0);
    const view = viewOf(DEFAULT_FOLDED_3D_CAMERA);
    const room = roomOf(view);
    const camera = push(floor, view, SPREAD);
    const rest = paint(floor, camera, SPREAD, 0);
    expect(rest).toEqual(floorPlacement(camera, room, floorHeight(SPREAD, UP)!));
    // The spread's slider: no camera moves, and the worker draws the same camera at the new spread.
    floor.draws(SPREAD, 0.5);
    // A frame at a spread not asked for at this camera moves nothing,
    expect(paint(floor, camera, SPREAD, 0.25)).toBe(rest);
    // nor one that says no spread, which the core draws at a whole one.
    expect(paint(floor, camera, SPREAD, undefined)).toBe(rest);
    const spread = paint(floor, camera, SPREAD, 0.5);
    expect(spread).toEqual(floorPlacement(camera, room, floorHeight(posedMesh(SPREAD, 0.5), UP)!));
    expect(spread).not.toEqual(rest);
    // Another mesh: its own frames, at its own height.
    floor.draws(MESH, 0);
    expect(paint(floor, camera, SPREAD, 0.5)).toBe(spread);
    expect(paint(floor, frameOf(view, MESH), MESH, 0)).toEqual(
      floorPlacement(camera, room, floorHeight(MESH, UP)!)
    );
  });

  it('hides when the view draws nothing, and comes back with the camera on screen when it draws again', () => {
    const floor = floorFor();
    const camera = push(floor, viewOf(DEFAULT_FOLDED_3D_CAMERA));
    expect(paint(floor, camera)).not.toBeNull();
    floor.draws(null, 0);
    expect(floor.layer.shown()).toBeNull();
    expect(paint(floor, camera)).toBeNull();
    floor.draws(MESH, 0);
    expect(paint(floor, camera)).not.toBeNull();
  });

  it('hides while the view is down, and a new mesh asks again for the camera last asked', () => {
    const floor = floorFor();
    const view = viewOf(DEFAULT_FOLDED_3D_CAMERA);
    const camera = push(floor, view);
    expect(paint(floor, camera)).not.toBeNull();
    // The stage gave way to the stored picture: its canvas, and the frame on it, are gone.
    floor.hide();
    expect(floor.layer.shown()).toBeNull();
    expect(paint(floor, camera)).toBeNull();
    // Another mesh while it is down: its first frame at that camera places the floor at its own height.
    floor.draws(SPREAD, 0);
    expect(paint(floor, frameOf(view, SPREAD), SPREAD, 0)).toEqual(
      floorPlacement(camera, roomOf(view), floorHeight(SPREAD, UP)!)
    );
  });

  it('measures the paper once for each mesh, spread and up: an orbit reuses it, a roll or a spread does not', () => {
    const floor = floorFor(SPREAD, 0);
    const start = viewOf(DEFAULT_FOLDED_3D_CAMERA);
    const measured = vi.mocked(floorHeight);
    measured.mockClear();
    for (const dy of [0, 10, 20, 30]) push(floor, tilted(start, dy), SPREAD);
    expect(measured).toHaveBeenCalledTimes(1);
    push(floor, rolled(start, 50), SPREAD);
    expect(measured).toHaveBeenCalledTimes(2);
    push(floor, rolled(start, 50), SPREAD);
    expect(measured).toHaveBeenCalledTimes(2);
    floor.draws(SPREAD, 0.5);
    expect(measured).toHaveBeenCalledTimes(3);
  });
});

describe('the floor in Pose: its extent, by the radius the view frames by', () => {
  it('is a square of half-side 1.6 r about the point under the pivot, r the frame the runtime loads', () => {
    // The runtime loads `folded3dMeshPayload(mesh)` and the worker frames by its radius, the figure's frame radius.
    const { payload } = folded3dMeshPayload(MESH);
    expect(payload.radius).toBe(MESH.radius);
    expect(MESH.radius).toBe(folded3dFrameRadius(HINGE));
    expect(payload.center).toEqual(MESH.center);
    const floor = floorFor();
    const view = viewOf(DEFAULT_FOLDED_3D_CAMERA);
    const camera = push(floor, view);
    expect(camera.camDist).toBe(FOLDED_3D_CAMERA_DISTANCE_FACTOR * folded3dFrameRadius(HINGE));
    const shown = paint(floor, camera)!;
    const half = PAPER_FLOOR_EXTENT * folded3dFrameRadius(HINGE);
    const height = floorHeight(MESH, floorUp(IDENTITY))!;
    const room = roomOf(view);
    for (const [u, v] of [...CORNERS, [0.5, 0.5]] as const) {
      const [x, y] = applyHomography(shown.homography, u, v);
      const [ex, ey] = projectViewPoint(
        applyMat3(room, [half * (2 * u - 1), half * (1 - 2 * v), height]),
        camera
      );
      expect(Math.abs(x - ex)).toBeLessThan(1e-6);
      expect(Math.abs(y - ey)).toBeLessThan(1e-6);
    }
  });
});
