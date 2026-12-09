import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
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
import { poseTurnSource, type PoseTurnConfig, type PoseTurnSource } from './usePoseTurn';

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
    mesh: MESH,
    amount: 0,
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

  it('start another step with no angles set and nothing turned', () => {
    const view = mounted();
    view.source.setRing('leftRight', 120);
    view.update({ stepId: 'step-b' });
    expect(openPoseTurnOf('step-a')).toBeNull();
    expect(openPoseTurnOf('step-b')).not.toBeNull();
    expect(view.source.turned()).toBeUndefined();
    // Read from the orient now: the gimbal's own reading of the same rotation.
    expect(view.source.turn()).toEqual(poseTurnOf(lastOf(view).camera.orient, undefined));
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

  it('reads the turn again after Set Upright, from the rest pose', () => {
    for (const rest of [undefined, FOLD_HOME.orient!]) {
      const view = turned(rest, rest ? FOLD_HOME : undefined);
      view.push(setUprightView(view.view()));
      const upright = lastOf(view).camera;
      expect(view.source.turn()).toEqual(poseTurnOf(upright.orient, rest));
      expect(view.source.turn()).not.toEqual(TURN);
      view.source.dispose();
    }
  });

  it('keeps the turn through the view cube’s Top and the Other Side', () => {
    for (const rest of [undefined, FOLD_HOME.orient!]) {
      const view = turned(rest, rest ? FOLD_HOME : undefined);
      // The cube's Top looks from above, its orient kept (`useOrbitCamera.lookFrom`).
      view.push({ ...simulatorViewLookingFrom(view.view(), [0, 1, 0]), roll: 0 });
      expect(view.source.turn()).toEqual(TURN);
      // The Other Side: the eye opposite, the orient carried (`antipodalCamera`).
      view.push(folded3dWindowView(antipodalCamera(lastOf(view).camera)));
      expect(view.source.turn()).toEqual(TURN);
      view.source.dispose();
    }
  });

  it('drops the turn on Reset and View From Above, an Edit-linked step’s and a Fold step’s', () => {
    const linked = turned();
    linked.push(folded3dWindowView(defaultCaptureCamera('front')));
    expect(linked.source.turn()).toEqual(TURN_NONE);
    linked.source.setRing('spin', 30);
    linked.push(folded3dWindowView({ yaw: 0, pitch: 0, zoom: 1 }));
    expect(linked.source.turn()).toEqual(TURN_NONE);
    linked.source.dispose();

    const fold = turned(FOLD_HOME.orient, FOLD_HOME);
    fold.push(folded3dWindowView(FOLD_HOME));
    expect(fold.source.turn()).toEqual(TURN_NONE);
    fold.source.setRing('spin', 30);
    fold.push(folded3dWindowView(foldStateDiagramCamera(standing(), 'top')));
    expect(fold.source.turn()).toEqual(TURN_NONE);
    fold.source.dispose();
  });
});
