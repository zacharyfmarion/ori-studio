import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  projectViewPoint,
  toViewSpace,
  type CameraUniforms,
  type Mat3,
} from '@treemaker/origami-simulator';
import type { DiagramTurnModelInput } from '../../analytics';
import { folded3dSceneMesh } from '../../cp-workspace/folded/folded3dStoredScene';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import type { FoldPlacedScene } from '../../fold/engine/foldEngineWire';
import { diagonalStandingScene } from '../../fold/sequence/foldScene.fixtures';
import {
  antipodalCamera,
  DEFAULT_FOLDED_3D_CAMERA,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import type { Folded3dMesh } from '../../paper3d/folded3dMesh';
import {
  folded3dFrameFillZoom,
  folded3dMeshPayload,
  folded3dWindowView,
} from '../../paper3d/folded3dWindow';
import {
  setUprightView,
  simulatorViewLookingFrom,
  withRollAbsorbed,
  type SimulatorOrbitView,
} from '../../paper3d/orbit/simulatorOrbit';
import { roomRotation } from '../../paper3d/roomCamera';
import { TURN_NONE, type Turn3d, type TurnRing } from '../../paper3d/turn/turnGimbal';
import { TURN_RING_RADIUS, turnRingsDrawn } from '../../paper3d/turn/turnRings';
import { drawnCamera } from '../../simulator/simulatorSession';
import { foldStateDiagramCamera } from '../fold/foldStep3dCamera';
import { defaultCaptureCamera } from './captureFolded';
import { openPoseTurnOf } from './openPoseTurn';
import { sameCamera } from './poseController';
import { poseTurnOf, poseTurnOrient } from './poseTurn';
import {
  meshTurnModel,
  poseTurnSource,
  type PoseTurnConfig,
  type PoseTurnSource,
} from './usePoseTurn';

/**
 * Turn Model in Pose's 3D view (`implementation-plans/pose-floor-rotation.md`,
 * section 6), outside React: over the kernel's own two-face hinge, meshed as
 * the view meshes a step's model, each camera asked as the view's
 * `pushCamera` asks it and painted with the camera the worker draws it with
 * (`drawnCamera`, from the payload the runtime loads). The viewport is this
 * file's: `setView` pushes the camera at once, as the orbit camera does.
 */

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
const PAYLOAD = folded3dMeshPayload(MESH).payload;
const WIDTH = 1200;
const HEIGHT = 800;

/** The camera the worker paints `view` with: the view with the window's fill, framed by the payload. */
function frameOf(view: SimulatorOrbitView): CameraUniforms {
  return drawnCamera(
    {
      view: { ...view, zoom: view.zoom * folded3dFrameFillZoom(WIDTH, HEIGHT) },
      center: PAYLOAD.center,
      radius: PAYLOAD.radius,
      width: WIDTH,
      height: HEIGHT,
    },
    WIDTH,
    HEIGHT
  );
}

/** The camera the step keeps for a view, as the view reports it. */
function keptCamera(view: SimulatorOrbitView): FoldedFigureCamera {
  const { yaw, pitch, zoom, orient } = withRollAbsorbed(view);
  return orient ? { yaw, pitch, zoom, orient } : { yaw, pitch, zoom };
}

/** A step's 3D Fold state: the hinge standing on Fold's table, as the floor's tests have it. */
function standing(): FoldPlacedScene {
  const scene = diagonalStandingScene();
  return {
    ...scene,
    spatial: { ...scene.spatial, render: HINGE, face_ids: [0, 1], edge_ids: [0, 1, 2, 3, 4] },
  };
}
const FOLD_HOME = foldStateDiagramCamera(standing(), 'default');

interface Mounted {
  source: PoseTurnSource;
  /** Every camera the view reported, and what it said turned the model. */
  reported: { camera: FoldedFigureCamera; turned: DiagramTurnModelInput | undefined }[];
  /** The view the viewport shows now. */
  view: () => SimulatorOrbitView;
  /** The frame on screen. */
  frame: () => CameraUniforms | null;
  /** Push a view in, as the viewport does for an orbit, a named view or `setView`. */
  push: (view: SimulatorOrbitView) => void;
  paintNow: () => void;
  update: (patch: Partial<PoseTurnConfig>) => void;
}

/** A view showing `stored`, Turn Model on unless said, its first camera pushed and (unless said) painted. */
function mounted({
  stored = DEFAULT_FOLDED_3D_CAMERA,
  rest,
  on = true,
  paints = true,
}: {
  stored?: FoldedFigureCamera;
  rest?: Mat3;
  on?: boolean;
  paints?: boolean;
} = {}): Mounted {
  const source = poseTurnSource();
  const reported: Mounted['reported'] = [];
  let shown: SimulatorOrbitView = folded3dWindowView(stored);
  let frame: CameraUniforms | null = null;
  let autoPaint = paints;
  const paintNow = () => {
    frame = frameOf(shown);
    source.painted(frame);
  };
  // The view's `pushCamera`: asked before the worker, the worker painting at once, then the camera reported.
  const push = (view: SimulatorOrbitView) => {
    shown = view;
    const kept = withRollAbsorbed(view);
    source.ask(view, kept);
    if (autoPaint) paintNow();
    reported.push({ camera: keptCamera(view), turned: source.turned() });
  };
  let config: PoseTurnConfig = {
    stepId: 'step-a',
    on,
    rest,
    model: meshTurnModel(MESH, 0),
    stored,
    setView: push,
  };
  source.update(config);
  push(folded3dWindowView(stored));
  autoPaint = true;
  return {
    source,
    reported,
    view: () => shown,
    frame: () => frame,
    push,
    paintNow,
    update: (patch) => {
      config = { ...config, ...patch };
      source.update(config);
    },
  };
}

/** The last camera the view reported. */
const lastOf = (view: Mounted) => view.reported.at(-1)!;

/**
 * The step stores `camera` from outside the view — a capture's echo, an undo
 * or a redo, Reset, the Other Side — and the view shows it, as
 * `DiagramPose3dView` pushes every new stored camera.
 */
function arrive(view: Mounted, camera: FoldedFigureCamera): void {
  view.update({ stored: camera });
  view.push(folded3dWindowView(camera));
}

/** The view rests and its camera is captured: the step stores the camera it reported, which comes back. */
const capture = (view: Mounted) => arrive(view, lastOf(view).camera);

/** Set Upright as the live view runs it (`DiagramPose3dView`): the viewport's, then the count's restart. */
function setUpright(view: Mounted): void {
  view.push(setUprightView(view.view()));
  view.source.restart();
}

/** The rings drawn at the frame on screen are level: at no turn, in the kept camera's room. */
function expectRingsLevel(view: Mounted): void {
  const drawn = view.source.binding.drawn()!;
  expect(drawn.camera).toBe(view.frame());
  expect(drawn).toEqual(turnRingsDrawn(drawn.camera, drawn.room, drawn.radius, TURN_NONE));
}

/** An Edit-linked step's camera, its model turned as his saved file's is: 67°, 64° and 149° from the rest pose. */
const TURNED: FoldedFigureCamera = {
  ...DEFAULT_FOLDED_3D_CAMERA,
  orient: poseTurnOrient({ frontBack: 67, leftRight: 64, spin: 149 }, undefined)!,
};

/** A ring drag through the binding, as `useTurnRings` makes it: taken, set to each angle, let go. */
function drag(view: Mounted, ring: TurnRing, angles: readonly number[], letGo = true): void {
  view.source.binding.take(ring);
  for (const angle of angles) view.source.binding.turn(ring, angle);
  if (letGo) view.source.binding.release();
}

/** The samples of each ring as the frame on screen shows them. */
function ringSamples(view: Mounted) {
  const drawn = view.source.binding.drawn();
  if (!drawn) throw new Error('no rings drawn');
  return drawn.rings;
}

function expectSamplesClose(
  a: readonly { x: number; y: number }[],
  b: readonly { x: number; y: number }[]
): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i += 1) {
    expect(Math.abs(a[i]!.x - b[i]!.x)).toBeLessThan(1e-9);
    expect(Math.abs(a[i]!.y - b[i]!.y)).toBeLessThan(1e-9);
  }
}

describe('Turn Model’s rings in Pose (L24)', () => {
  it('draws the rings at the frame the worker paints, in the kept camera’s room, at 1.12 times the radius it frames by', () => {
    const view = mounted();
    const drawn = view.source.binding.drawn()!;
    expect(drawn).not.toBeNull();
    expect(drawn.camera).toBe(view.frame());
    expect(drawn.radius).toBe(TURN_RING_RADIUS * PAYLOAD.radius);
    const { yaw, pitch } = withRollAbsorbed(view.view());
    expect(drawn.room).toEqual(roomRotation({ yaw, pitch, roll: 0 }));
    expect(drawn).toEqual(turnRingsDrawn(drawn.camera, drawn.room, drawn.radius, TURN_NONE));
  });

  it('is centred where the orient turns the model: the model’s centre stays put under every turn, and the spin ring is round about it', () => {
    // From straight above, the spin ring faces the eye: a circle on screen about the point it is centred on.
    const view = mounted({ stored: { yaw: 0, pitch: 0, zoom: 1 } });
    const centreOf = (camera: CameraUniforms) =>
      projectViewPoint(
        toViewSpace(PAYLOAD.center[0], PAYLOAD.center[1], PAYLOAD.center[2], camera),
        camera
      );
    const atRest = centreOf(view.frame()!);
    const turns: Turn3d[] = [
      { frontBack: 30, leftRight: 0, spin: 0 },
      { frontBack: 30, leftRight: -50, spin: 0 },
      { frontBack: 30, leftRight: -50, spin: 120 },
    ];
    for (const turn of turns) {
      for (const ring of ['frontBack', 'leftRight', 'spin'] as const)
        view.source.setRing(ring, turn[ring]);
      expect(view.source.turn()).toEqual(turn);
      const frame = view.frame()!;
      // The orient turns the model about the camera's centre, the model's: its centre is drawn where it was.
      const [x, y] = centreOf(frame);
      expect(Math.abs(x - atRest[0])).toBeLessThan(1e-9);
      expect(Math.abs(y - atRest[1])).toBeLessThan(1e-9);
      // Every point of the paper is within a ring's reach of that centre, at any turn.
      for (let at = 0; at + 2 < MESH.positions.length; at += 3) {
        const p = toViewSpace(
          MESH.positions[at]!,
          MESH.positions[at + 1]!,
          MESH.positions[at + 2]!,
          frame
        );
        expect(Math.hypot(...p)).toBeLessThan(view.source.binding.drawn()!.radius);
      }
      // The spin ring, about that centre: every sample as far from it, and the samples balanced on it.
      const samples = ringSamples(view).spin.samples.slice(0, -1);
      const distances = samples.map((s) => Math.hypot(s.x - x, s.y - y));
      for (const distance of distances)
        expect(Math.abs(distance - distances[0]!)).toBeLessThan(1e-6);
      const mean = samples.reduce((sum, s) => [sum[0] + s.x, sum[1] + s.y], [0, 0]);
      expect(Math.abs(mean[0] / samples.length - x)).toBeLessThan(1e-6);
      expect(Math.abs(mean[1] / samples.length - y)).toBeLessThan(1e-6);
    }
  });

  it('leaves the rings where they are while a ring is dragged: the one in hand, and those outside it', () => {
    const view = mounted();
    const before = ringSamples(view);
    // Front/back nests inside the others: all three stay.
    drag(view, 'frontBack', [10, 25, 40], false);
    let during = ringSamples(view);
    expect(view.source.turn()).toEqual({ frontBack: 40, leftRight: 0, spin: 0 });
    for (const ring of ['frontBack', 'leftRight', 'spin'] as const)
      expectSamplesClose(during[ring].samples, before[ring].samples);
    view.source.binding.release();
    // Left/right: it and spin stay; front/back, nested in it, turns with the model.
    drag(view, 'leftRight', [15, 35], false);
    during = ringSamples(view);
    expectSamplesClose(during.leftRight.samples, before.leftRight.samples);
    expectSamplesClose(during.spin.samples, before.spin.samples);
    view.source.binding.release();
  });

  it('comes up at once when Turn Model is turned on, at the frame on screen, and goes when it is turned off', () => {
    const view = mounted({ on: false });
    expect(view.source.binding.drawn()).toBeNull();
    expect(view.source.turn()).toBeNull();
    view.update({ on: true });
    expect(view.source.binding.drawn()?.camera).toBe(view.frame());
    expect(view.source.turn()).toEqual(TURN_NONE);
    view.update({ on: false });
    expect(view.source.binding.drawn()).toBeNull();
    expect(view.source.turn()).toBeNull();
  });

  it('asks the paper whether it covers a far half where it is drawn (L20)', () => {
    const view = mounted();
    const drawn = view.source.binding.drawn()!;
    const corners = [0, 1, 2].map((k) => MESH.topology.faceIndices[k]!);
    const middle = [0, 1, 2].map(
      (axis) => corners.reduce((sum, vertex) => sum + MESH.positions[vertex * 3 + axis]!, 0) / 3
    );
    const camera = drawn.camera;
    const [x, y] = projectViewPoint(
      toViewSpace(middle[0]!, middle[1]!, middle[2]!, camera),
      camera
    );
    expect(view.source.binding.covered(drawn, [x, y])).toBe(true);
    expect(view.source.binding.covered(drawn, [1, 1])).toBe(false);
  });
});

describe('a turn of the model in Pose (L3, L11, L12)', () => {
  it('sets the view’s camera to the turn, keeping its yaw, pitch and zoom, and says the field turned it', () => {
    const view = mounted();
    const first = lastOf(view).camera;
    view.source.setRing('spin', 30);
    expect(lastOf(view)).toEqual({
      camera: {
        yaw: first.yaw,
        pitch: first.pitch,
        zoom: first.zoom,
        orient: poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 30 }, undefined),
      },
      turned: 'fields',
    });
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 0, spin: 30 });
  });

  it('sets nothing for a ring set to the angle it has', () => {
    const view = mounted();
    const count = view.reported.length;
    view.source.setRing('spin', 0);
    view.source.setRing('leftRight', 360);
    expect(view.reported).toHaveLength(count);
  });

  it('writes no orient for a turn back to 0 on an Edit-linked step: the stored camera again, nothing turned', () => {
    const stored = defaultCaptureCamera('front');
    const view = mounted({ stored });
    view.source.setRing('frontBack', 20);
    view.source.setRing('frontBack', 0);
    const { camera, turned } = lastOf(view);
    expect('orient' in camera).toBe(false);
    expect(sameCamera(camera, stored)).toBe(true);
    expect(turned).toBeUndefined();
  });

  it('writes the home orient’s own numbers for a turn back to 0 on a Fold step', () => {
    const rest = FOLD_HOME.orient!;
    const view = mounted({ stored: FOLD_HOME, rest });
    expect(view.source.turn()).toEqual(TURN_NONE);
    view.source.setRing('leftRight', 40);
    expect(lastOf(view).camera.orient).not.toBe(rest);
    view.source.setRing('leftRight', 0);
    expect(lastOf(view).camera.orient).toBe(rest);
    expect(sameCamera(lastOf(view).camera, FOLD_HOME)).toBe(true);
    expect(lastOf(view).turned).toBeUndefined();
  });

  it('keeps the angles set past what the orient reads back, until the orient moves otherwise (L12)', () => {
    const view = mounted();
    drag(view, 'leftRight', [60, 120]);
    // The gimbal reads left/right only to ±90°: the angles set are kept.
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 120, spin: 0 });
    expect(poseTurnOf(lastOf(view).camera.orient, undefined).leftRight).not.toBe(120);
    view.source.setRing('spin', 10);
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 120, spin: 10 });
  });

  it('says a ring drag turned the model in each camera, and both once a field has too', () => {
    const view = mounted();
    const from = view.reported.length;
    drag(view, 'spin', [5, 12, 30]);
    expect(view.reported.slice(from).map(({ turned }) => turned)).toEqual([
      'rings',
      'rings',
      'rings',
    ]);
    view.source.setRing('frontBack', 15);
    expect(lastOf(view).turned).toBe('mixed');
    // An orbit since keeps what turned the model: the capture it lands in is the turn's.
    view.push({ ...view.view(), yaw: view.view().yaw + 0.4 });
    expect(lastOf(view).turned).toBe('mixed');
  });
});

describe('Escape, or a second finger, with a ring in hand (L10)', () => {
  it('puts the ring back where it was taken: the stored camera again, nothing turned, nothing left in hand', () => {
    const view = mounted();
    const stored = lastOf(view).camera;
    view.source.binding.take('spin');
    view.source.binding.turn('spin', 20);
    view.source.binding.turn('spin', 45);
    expect(view.source.target.dragging()).toBe(true);
    expect(view.source.cancelDrag()).toBe(true);
    expect(view.source.target.dragging()).toBe(false);
    expect(lastOf(view).camera).toEqual(stored);
    expect(lastOf(view).turned).toBeUndefined();
    expect(view.source.turn()).toEqual(TURN_NONE);
    // The rest of that drag does nothing, and nothing is left to drop.
    const count = view.reported.length;
    view.source.binding.turn('spin', 90);
    expect(view.reported).toHaveLength(count);
    expect(view.source.cancelDrag()).toBe(false);
  });

  it('keeps what was set before the ring was taken: its angles, and what turned the model then', () => {
    const view = mounted();
    view.source.setRing('leftRight', 120);
    const atTake = lastOf(view).camera;
    view.source.binding.take('spin');
    view.source.binding.turn('spin', 45);
    expect(lastOf(view).turned).toBe('mixed');
    // A second finger: the gesture's target drops the drag the same way.
    view.source.target.cancelDrag();
    expect(lastOf(view)).toEqual({ camera: atTake, turned: 'fields' });
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 120, spin: 0 });
  });
});

describe('the Step pane’s fields (L8)', () => {
  it('are handed the turn once a frame is on screen, held empty before, and go when Turn Model does', () => {
    const view = mounted({ paints: false });
    expect(openPoseTurnOf('step-a')).toEqual({ turn: null, setRing: expect.any(Function) });
    view.paintNow();
    const open = openPoseTurnOf('step-a')!;
    expect(open.turn).toEqual(TURN_NONE);
    open.setRing('spin', 15);
    expect(lastOf(view).turned).toBe('fields');
    expect(openPoseTurnOf('step-a')!.turn).toEqual({ frontBack: 0, leftRight: 0, spin: 15 });
    view.update({ on: false });
    expect(openPoseTurnOf('step-a')).toBeNull();
    view.source.dispose();
  });

  it('are held again when the view goes down, its stored picture shown instead', () => {
    const view = mounted();
    expect(openPoseTurnOf('step-a')!.turn).toEqual(TURN_NONE);
    view.source.hide();
    expect(openPoseTurnOf('step-a')!.turn).toBeNull();
    expect(view.source.binding.drawn()).toBeNull();
    view.source.dispose();
    expect(openPoseTurnOf('step-a')).toBeNull();
  });

  it('start another step’s count at its own camera, with nothing turned (L13)', () => {
    const view = mounted();
    view.source.setRing('leftRight', 120);
    view.update({ stepId: 'step-b' });
    expect(openPoseTurnOf('step-a')).toBeNull();
    expect(openPoseTurnOf('step-b')).not.toBeNull();
    expect(view.source.turned()).toBeUndefined();
    expect(view.source.turn()).toEqual(TURN_NONE);
    // The step's own camera comes in, turned from its rest pose: 0 there too, and a turn counts from it.
    arrive(view, TURNED);
    expect(openPoseTurnOf('step-b')!.turn).toEqual(TURN_NONE);
    view.source.setRing('spin', 10);
    expect(lastOf(view).camera.orient).toEqual(
      poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 10 }, TURNED.orient)
    );
    view.source.dispose();
  });

  it('are handed to the next step a view walks to, even at the same angles', () => {
    // An Edit-linked step's view is not keyed by its step: walking steps keeps it, and its turn moves on.
    const view = mounted();
    const before = openPoseTurnOf('step-a')!.turn;
    view.update({ stepId: 'step-b' });
    expect(openPoseTurnOf('step-a')).toBeNull();
    expect(openPoseTurnOf('step-b')!.turn).toEqual(before);
    view.source.dispose();
    expect(openPoseTurnOf('step-b')).toBeNull();
  });
});

describe('the pose verbs with Turn Model on (L13)', () => {
  /** A view turned by the fields, the turn it shows and the camera it keeps. */
  function turned(rest?: Mat3, stored?: FoldedFigureCamera) {
    const view = mounted({ stored, rest });
    view.source.setRing('frontBack', 25);
    view.source.setRing('leftRight', -40);
    view.source.setRing('spin', 70);
    return view;
  }
  const TURN = { frontBack: 25, leftRight: -40, spin: 70 };

  it('starts the count again at Set Upright: 0, the rings level, the picture where it was, nothing more reported', () => {
    for (const rest of [undefined, FOLD_HOME.orient!]) {
      const view = turned(rest, rest ? FOLD_HOME : undefined);
      const before = view.view();
      const count = view.reported.length;
      setUpright(view);
      // The press reports the upright camera, as it always has; the count's restart reports nothing.
      expect(view.reported).toHaveLength(count + 1);
      expect(lastOf(view).camera).toEqual(keptCamera(setUprightView(before)));
      expect(view.source.turn()).toEqual(TURN_NONE);
      expect(openPoseTurnOf('step-a')!.turn).toEqual(TURN_NONE);
      expectRingsLevel(view);
      view.source.dispose();
    }
  });

  it('starts the count again at Set Upright on a view already upright, which reports no new camera', () => {
    // His saved file's case: the stored camera is upright already, so the press moves nothing.
    const stored = keptCamera(setUprightView(folded3dWindowView(TURNED)));
    const view = mounted({ stored });
    view.source.setRing('spin', 30);
    capture(view);
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 0, spin: 30 });
    setUpright(view);
    expect(sameCamera(lastOf(view).camera, view.reported.at(-2)!.camera)).toBe(true);
    expect(view.source.turn()).toEqual(TURN_NONE);
    expectRingsLevel(view);
    view.source.dispose();
  });

  it('keeps the turn through an orbit, the view cube’s Top and the Other Side', () => {
    for (const rest of [undefined, FOLD_HOME.orient!]) {
      const view = turned(rest, rest ? FOLD_HOME : undefined);
      // A plain orbit: yaw and pitch alone.
      view.push({ ...view.view(), yaw: view.view().yaw + 0.5, pitch: view.view().pitch + 0.2 });
      expect(view.source.turn()).toEqual(TURN);
      // The cube's Top looks from above, its orient kept (`useOrbitCamera.lookFrom`).
      view.push({ ...simulatorViewLookingFrom(view.view(), [0, 1, 0]), roll: 0 });
      expect(view.source.turn()).toEqual(TURN);
      // The Other Side: a stored camera with the eye opposite, the orient carried (`antipodalCamera`).
      arrive(view, antipodalCamera(lastOf(view).camera));
      expect(view.source.turn()).toEqual(TURN);
      view.source.dispose();
    }
  });

  it('starts the count at the rest pose on Reset, an Edit-linked step’s and a Fold step’s', () => {
    const linked = turned(undefined, TURNED);
    arrive(linked, defaultCaptureCamera('front'));
    expect(linked.source.turn()).toEqual(TURN_NONE);
    linked.source.dispose();

    const foldTurned = {
      ...FOLD_HOME,
      orient: poseTurnOrient({ frontBack: 10, leftRight: 20, spin: 30 }, FOLD_HOME.orient)!,
    };
    const fold = turned(FOLD_HOME.orient, foldTurned);
    arrive(fold, FOLD_HOME);
    expect(fold.source.turn()).toEqual(TURN_NONE);
    fold.source.dispose();
  });
});

describe('the count’s zero (L13)', () => {
  it('starts at 0 when Turn Model comes on at a turned camera, and counts a turn from there', () => {
    const view = mounted({ stored: TURNED, on: false });
    view.update({ on: true });
    expect(view.source.turn()).toEqual(TURN_NONE);
    expectRingsLevel(view);
    view.source.setRing('spin', 30);
    expect(lastOf(view).camera).toEqual({
      ...TURNED,
      orient: poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 30 }, TURNED.orient),
    });
    // Off and on again: it starts again where the model is now.
    view.update({ on: false });
    view.update({ on: true });
    expect(view.source.turn()).toEqual(TURN_NONE);
    view.source.dispose();
  });

  it('starts at a Fold step’s own camera when its view opens with Turn Model on', () => {
    // A Fold step's view is keyed by its step: walking to one mounts a view at its stored camera.
    const stored = {
      ...FOLD_HOME,
      orient: poseTurnOrient({ frontBack: 35, leftRight: -20, spin: 80 }, FOLD_HOME.orient)!,
    };
    const view = mounted({ stored, rest: FOLD_HOME.orient });
    expect(view.source.turn()).toEqual(TURN_NONE);
    expectRingsLevel(view);
    view.source.dispose();
  });

  it('reads a roll from the zero, which stays: the model turned about the line of sight', () => {
    const view = mounted({ stored: TURNED });
    const rolled = withRollAbsorbed({ ...view.view(), roll: 0.4 });
    view.push({ ...view.view(), roll: 0.4 });
    expect(view.source.turn()).toEqual(poseTurnOf(rolled.orient, TURNED.orient));
    expect(view.source.turn()).not.toEqual(TURN_NONE);
    view.source.dispose();
  });
});

describe('undo and redo with Turn Model on (L12, L13)', () => {
  it('bring back the angles the fields showed at the pose a ring turn’s undo or redo returns to', () => {
    const view = mounted({ stored: TURNED });
    drag(view, 'spin', [10, 30]);
    capture(view);
    const spun = lastOf(view).camera;
    view.source.setRing('frontBack', 20);
    capture(view);
    const tilted = lastOf(view).camera;
    arrive(view, spun);
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 0, spin: 30 });
    arrive(view, TURNED);
    expect(view.source.turn()).toEqual(TURN_NONE);
    arrive(view, spun);
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 0, spin: 30 });
    arrive(view, tilted);
    expect(view.source.turn()).toEqual({ frontBack: 20, leftRight: 0, spin: 30 });
    // And a turn from there counts from the same zero.
    view.source.setRing('leftRight', 5);
    expect(lastOf(view).camera.orient).toEqual(
      poseTurnOrient({ frontBack: 20, leftRight: 5, spin: 30 }, TURNED.orient)
    );
    view.source.dispose();
  });

  it('bring back the angles from before Set Upright on its undo, and 0 on its redo', () => {
    const view = mounted({ stored: TURNED });
    view.source.setRing('spin', 30);
    capture(view);
    const spun = lastOf(view).camera;
    setUpright(view);
    capture(view);
    const upright = lastOf(view).camera;
    expect(view.source.turn()).toEqual(TURN_NONE);
    arrive(view, spun);
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 0, spin: 30 });
    arrive(view, upright);
    expect(view.source.turn()).toEqual(TURN_NONE);
    view.source.dispose();
  });

  it('start the count at a pose the fields never showed', () => {
    const view = mounted({ stored: TURNED });
    view.source.setRing('spin', 30);
    const unseen: FoldedFigureCamera = {
      ...TURNED,
      orient: poseTurnOrient({ frontBack: -50, leftRight: 0, spin: 0 }, undefined)!,
    };
    arrive(view, unseen);
    expect(view.source.turn()).toEqual(TURN_NONE);
    view.source.setRing('spin', 10);
    expect(lastOf(view).camera.orient).toEqual(
      poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 10 }, unseen.orient)
    );
    view.source.dispose();
  });
});

describe('a view that saves its camera without pushing it again, as the simulator does on a hand change', () => {
  it('has nothing turned once the camera on screen is the step’s, the angles where they are', () => {
    const view = mounted();
    drag(view, 'spin', [30]);
    expect(view.source.turned()).toBe('rings');
    const spun = lastOf(view).camera;
    // Another camera stored is not it.
    view.update({ stored: { ...DEFAULT_FOLDED_3D_CAMERA, yaw: 3 } });
    expect(view.source.turned()).toBe('rings');
    view.update({ stored: spun });
    expect(view.source.turned()).toBeUndefined();
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 0, spin: 30 });
    expect(view.source.binding.drawn()?.turn).toEqual(view.source.turn());
    // An orbit from there is an orbit.
    view.push({ ...view.view(), yaw: 1 });
    expect(lastOf(view).turned).toBeUndefined();
    view.source.dispose();
  });

  it('brings the angles back when an undo returns to it, as one it has shown the step at', () => {
    const view = mounted();
    view.source.setRing('spin', 30);
    const spun = lastOf(view).camera;
    view.update({ stored: spun });
    view.source.setRing('spin', 75);
    view.update({ stored: lastOf(view).camera });
    arrive(view, spun);
    expect(view.source.turn()).toEqual({ frontBack: 0, leftRight: 0, spin: 30 });
    view.source.dispose();
  });
});

describe('another model drawn', () => {
  it('has the rings round it at once, at the frame on screen, and its own paper over their far halves', () => {
    const view = mounted();
    const point = [WIDTH / 2, HEIGHT / 2] as const;
    const covers = vi.fn(() => true);
    view.update({ model: { ringRadius: 2, covers } });
    const drawn = view.source.binding.drawn()!;
    expect(drawn.camera).toBe(view.frame());
    expect(drawn.radius).toBe(2);
    expect(view.source.binding.covered(drawn, point)).toBe(true);
    expect(covers).toHaveBeenCalledWith(drawn.camera, point);
    view.update({ model: null });
    expect(view.source.binding.drawn()).toBeNull();
    expect(view.source.binding.covered(drawn, point)).toBe(false);
    view.source.dispose();
  });
});

describe('a turn back to 0 (L11)', () => {
  it('writes the zero’s own camera exactly: the stored camera’s, and the one Set Upright set', () => {
    const view = mounted({ stored: TURNED });
    view.source.setRing('spin', 30);
    view.source.setRing('spin', 0);
    expect(lastOf(view).camera.orient).toBe(TURNED.orient);
    expect(sameCamera(lastOf(view).camera, TURNED)).toBe(true);
    expect(lastOf(view).turned).toBeUndefined();

    setUpright(view);
    const upright = lastOf(view).camera;
    view.source.setRing('frontBack', -15);
    view.source.setRing('frontBack', 0);
    expect(lastOf(view).camera.orient).toBe(upright.orient);
    view.source.dispose();
  });

  it('writes the rest pose itself once the count starts there: no orient on an Edit-linked step, the home orient’s own numbers on a Fold step', () => {
    const linked = mounted({ stored: TURNED });
    arrive(linked, defaultCaptureCamera('front'));
    linked.source.setRing('leftRight', 40);
    linked.source.setRing('leftRight', 0);
    expect('orient' in lastOf(linked).camera).toBe(false);
    expect(sameCamera(lastOf(linked).camera, defaultCaptureCamera('front'))).toBe(true);
    linked.source.dispose();

    const rest = FOLD_HOME.orient!;
    const fold = mounted({
      stored: {
        ...FOLD_HOME,
        orient: poseTurnOrient({ frontBack: 0, leftRight: 0, spin: 45 }, rest)!,
      },
      rest,
    });
    // Reset brings the home camera from the store, its orient numbers equal to the rest pose's, not the same array.
    arrive(fold, { ...FOLD_HOME, orient: [...rest] as unknown as Mat3 });
    fold.source.setRing('spin', 30);
    fold.source.setRing('spin', 0);
    expect(lastOf(fold).camera.orient).toBe(rest);
    fold.source.dispose();
  });
});
