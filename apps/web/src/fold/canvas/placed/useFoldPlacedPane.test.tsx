import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, useLayoutEffect, type MutableRefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  cameraUniforms,
  projectVertices,
  projectViewPoint,
  toViewSpace,
  transposeMat3,
  viewRotationFor,
  type CameraUniforms,
  type Mat3,
  type OrbitView,
} from '@treemaker/origami-simulator';
import { spatialBaseMesh } from '../../../cp-workspace/folded/folded3dSpread';
import type { OristudioCpFolded3dRenderModel } from '../../../engine/oristudioCpTypes';
import type { PaperScene } from '../../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../../paper3d/folded3dFrame';
import {
  prepareSpatialMaterial,
  spatialRestMesh,
  type SpatialSpreadSolution,
} from '../../../paper3d/folded3dMaterial';
import { folded3dMesh, toSimBasis, type Folded3dMesh } from '../../../paper3d/folded3dMesh';
import { modelCentroid } from '../../../paper3d/folded3dModelReader';
import { pickSkinsMesh } from '../../../paper3d/folded3dSkinsPick';
import { pickSpatialMesh } from '../../../paper3d/folded3dSpatialScene';
import type { SpatialFaceFills } from '../../../paper3d/spatialFaceFills';
import { drawnCamera } from '../../../simulator/simulatorSession';
import type { PaperPanePictureShown } from '../../../cp-workspace/surface/PaperPane';
import type { FoldPlainOp, FoldReturnOp, FoldStep } from '../../document/foldSequenceDocument';
import type { FoldRigidMotion } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene, FoldStateSummary } from '../../engine/foldEngineWire';
import type { FoldCommitOutcome } from '../../session/foldSession';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import { FOLD_USER_PER_UNIT } from '../foldCanvasGeometry';
import { useFoldCanvasVerbs, type FoldCanvasVerbBinding } from '../useFoldCanvasVerbs';
import type { FoldStateView } from '../useFoldStateView';
import type { FoldToolPreview } from '../useFoldToolPreview';
import { foldTools } from '../../tools/foldToolState';
import { FOLD_TURN_NONE } from '../../tools/rotate/foldTurnGimbal';
import { dropFoldTurn, setFoldTurnRing } from '../../tools/rotate/foldTurnPending';
import { foldTurnVerbs } from '../../tools/rotate/foldTurnVerbs';
import {
  foldEyeMemo,
  foldOrbitOf,
  followFoldEye,
  keepFoldEye,
  resetFoldOrbits,
  setFoldOrbit,
} from './foldOrbitStore';
import { FOLD_FLOOR_EXTENT, type FoldFloorPlacement } from './foldFloor';
import {
  FOLD_FRONT_VIEW,
  FOLD_TOP_VIEW,
  IDENTITY,
  applyHomography,
  applyMat3,
  dot,
  foldFlatHomography,
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitAnglesOfView,
  foldOrbitRotation,
  foldOrbitView,
  foldPlacedCamera,
  foldTurntableAngles,
  kernelDirectionToModel,
  rotationAbout,
  type FoldKernelFrame,
  type Vec3,
} from './foldPlacedCamera';
import { foldPlacedCpuScene } from './foldPlacedCpuScene';
import { foldMeshPivot } from './foldPlacedMesh';
import {
  FOLD_TURN_VIEW,
  foldDefaultView,
  foldEyeDirection,
  foldFollowingOrbit,
  foldFrameMotionOf,
} from './foldPlacedViews';
import { foldViewVerbs } from './foldViewVerbs';
import {
  useFoldPlacedPane,
  type FoldPlacedPane,
  type FoldPlacedSettled,
} from './useFoldPlacedPane';

/**
 * The folded pane's 3D side as the canvas mounts it (`useFoldPlacedPane`):
 * which layer draws, what the flat painter draws across the switch, the
 * cube's rule (wide panes, 3D states), the view verbs, the orbit store and
 * the orbit mode. The worker's runtime and the mesh are stand-ins; their
 * arithmetic is tested beside them.
 */

/** The session as the hook reads it: the steps, and each landed step's re-base. */
const session = vi.hoisted(() => ({
  snapshot: {
    sequence: null as { steps: unknown[] } | null,
    nodes: new Map<string, { rebase?: unknown }>(),
  },
}));
vi.mock('../../session/useFoldSession', () => ({
  useFoldSessionState: (select: (snapshot: typeof session.snapshot) => unknown) =>
    select(session.snapshot),
}));
const analytics = vi.hoisted(() => ({ orbited: vi.fn() }));
vi.mock('../../../analytics/trackFold', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics/trackFold')>()),
  trackFoldViewOrbited: analytics.orbited,
}));
const kernel = { scale: 400, linear: [1, 0, 0, 0, -1, 0, 0, 0, 1], offset: [-200, 200, 0] };
/**
 * The state's mesh: a stand-in, unless a test hands a real one (the main-thread picture, the skins pick),
 * or one for a scene's render model (`byRender`).
 */
const meshes = vi.hoisted(() => ({
  built: null as unknown,
  byRender: new Map<unknown, unknown>(),
}));
vi.mock('./foldPlacedMesh', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foldPlacedMesh')>()),
  foldPlacedMesh: (spatial: { render: unknown }) =>
    meshes.byRender.get(spatial.render) ??
    meshes.built ?? {
      mesh: { radius: 260, center: [0, 0, 0], positions: new Float32Array() },
      kind: 'material',
      kernel,
      centroid: [0, 0, 60],
    },
}));
/** The worker's GPU answer: yes unless a test says otherwise (jsdom has no worker, which answers no). */
const gpu = vi.hoisted(() => ({ support: true as boolean | null, asked: [] as boolean[] }));
vi.mock('../../../simulator/workerGpuSupport', () => ({
  useWorkerGpuSupport: (probe = true) => {
    gpu.asked.push(probe);
    return probe ? gpu.support : null;
  },
}));
/** The simulator worker's references: how many the hook holds, and how often it took one. */
const workers = vi.hoisted(() => ({ held: 0, taken: 0 }));
vi.mock('../../../store/workspaceStore/simulatorRuntime', () => ({
  retainSimulatorClient: () => {
    workers.held += 1;
    workers.taken += 1;
    return {};
  },
  releaseSimulatorClient: () => {
    workers.held -= 1;
  },
}));
/** The spread solve, as the shared service would answer it: none until a test lands one. */
const solve = vi.hoisted(() => ({
  mesh: null as unknown,
  status: 'preparing' as string,
  asked: [] as boolean[],
}));
vi.mock('../../../cp-workspace/folded/useSpatialFoldedMesh', () => ({
  usePreparedSpatialMesh: (_model: unknown, _aux: unknown, enabled: boolean) => {
    solve.asked.push(enabled);
    return { mesh: enabled ? solve.mesh : null, status: solve.status };
  },
}));
/** Whether a test has taken the raised flap away, as no state the engine makes does (`foldDefaultView`'s null). */
const hinges = vi.hoisted(() => ({ none: false }));
// The book's right half stood up: its hinge along y, its face that was up now facing the half that stayed.
vi.mock('./foldPlacedViews', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foldPlacedViews')>()),
  foldRaisedHinge: () =>
    hinges.none ? null : { axis: [0, 1, 0], seen: [-1, 0, 0], lean: [-1, 0, 0], raised: false },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The 3D layer's canvas as a browser gives it, with a 2D context that takes the frames painted on
 * it. jsdom's has none, and a frame with no context to draw it on is not on screen (`paint`).
 */
function paperCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const context = { clearRect: vi.fn(), drawImage: vi.fn() };
  canvas.getContext = (() => context) as unknown as HTMLCanvasElement['getContext'];
  return canvas;
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  // Reduced motion: every tween lands at once, so the test reads where it lands.
  window.matchMedia = ((query: string) => ({
    matches: query.includes('reduce'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  resetFoldOrbits();
  session.snapshot = { sequence: null, nodes: new Map() };
  analytics.orbited.mockClear();
  meshes.built = null;
  meshes.byRender.clear();
  gpu.support = true;
  gpu.asked = [];
  workers.held = 0;
  workers.taken = 0;
  solve.mesh = null;
  solve.status = 'preparing';
  solve.asked = [];
  hinges.none = false;
});

const summary = (spatial: boolean): FoldStateSummary =>
  ({
    step: 1,
    faces: 2,
    pairs: 0,
    creases: { border: 4, mountain: 0, valley: 1, flat: 0 },
    view: { flipped: false, rotation: 0 },
    residual: 0,
    sheet: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    ...(spatial ? { spatial: true } : {}),
  }) as FoldStateSummary;
const placedScene = {
  view_transform: [1, 0, 0, 0, 1, 0],
  spatial: {
    render: {},
    face_ids: [],
    edge_ids: [],
    aux_lines: { faces: [], points: [] },
    aux_marks: [],
    model_to_kernel: [],
  },
} as unknown as FoldPlacedScene;
const flatPaper = { faces: [] } as unknown as PaperScene;
const lastFlat = { faces: ['the sheet'] } as unknown as PaperScene;

function view(cursor: string | null, state: 'flat' | '3d'): FoldStateView {
  const is3d = state === '3d';
  return {
    cursorId: cursor,
    summary: summary(is3d),
    since: 0,
    imported: false,
    scene: null,
    landmarks: null,
    marks: [],
    markPoints: [],
    index: null,
    placed: is3d,
    placedScene: is3d ? placedScene : null,
    flatShown: !is3d,
    placedShown: is3d,
    shown: { cursor, preview: null, report: null },
  };
}

interface ProbeProps {
  view: FoldStateView;
  flat: PaperScene | null;
  phone?: boolean;
  sequence?: string;
  spread?: number;
  onSettled?: (settled: FoldPlacedSettled) => void;
  faceFills?: SpatialFaceFills | null;
}

function render(initial: ProbeProps) {
  const result: { current: FoldPlacedPane | null } = { current: null };
  function Probe(props: ProbeProps) {
    const pane = useFoldPlacedPane({
      view: props.view,
      sequenceId: props.sequence ?? 'fold-test',
      style: DEFAULT_PAPER_STYLE,
      flatScene: props.flat,
      phone: props.phone ?? false,
      spread: props.spread ?? 0,
      ...(props.onSettled ? { onSettled: props.onSettled } : {}),
      ...(props.faceFills ? { faceFills: props.faceFills } : {}),
    });
    useLayoutEffect(() => {
      result.current = pane;
    });
    return null;
  }
  const rerender = (props: ProbeProps) => act(() => root?.render(<Probe {...props} />));
  rerender(initial);
  return { result, rerender };
}

/** A 2D frame of the pane: 800 × 600 CSS px at 2 device px each, the sheet 500 device px across. */
const FRAME = {
  view: {
    origin: [400, 300] as [number, number],
    ex: [500, 0] as [number, number],
    ey: [0, -500] as [number, number],
  },
  userView: {
    origin: [0, 0] as [number, number],
    ex: [1, 0] as [number, number],
    ey: [0, 1] as [number, number],
  },
  viewport: { width: 800, height: 600, dpr: 2 },
  widthPx: 1,
};

/** A mouse sample at a point of the pane, primary button, no modifier: a press the orbit takes. */
const at = (x: number, y: number) =>
  ({
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    clientX: x,
    clientY: y,
    currentTarget: null,
  }) as unknown as PointerEvent;

/** How far the eye at `angles` is from looking at the step face on (1: face on, −1: from behind). */
const faceOn = (angles: { yaw: number; pitch: number; roll: number } | null) => {
  const eye = foldEyeDirection(angles!);
  const top = foldEyeDirection(FOLD_TOP_VIEW);
  return eye[0] * top[0] + eye[1] * top[1] + eye[2] * top[2];
};

/** s1 raises the right half; s2 lays the rest flat against it, the frame re-based onto it (D5). */
const book: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
const STEPS: FoldStep[] = [
  { id: 's1', parent: null, op: { ...book, angle: 90, on: [0.75, 0.5] } },
  {
    id: 's2',
    parent: 's1',
    op: {
      ...book,
      line: { via: 'crease', at: [0.5, 0.5] },
      angle: 180,
      on: [0.25, 0.5],
      up: 'front',
    },
  },
];
const REBASE: FoldRigidMotion = (() => {
  const r = rotationAbout([0, 1, 0], -Math.PI / 2);
  return {
    r: [
      [r[0], r[1], r[2]],
      [r[3], r[4], r[5]],
      [r[6], r[7], r[8]],
    ],
    t: [0.5, 0, 0.5],
  };
})();

/** What the pane was told to show of its drawn picture, in order. */
function pictureShows(pane: FoldPlacedPane) {
  const shows: (PaperPanePictureShown | null)[] = [];
  act(() => {
    pane.picture.bind((shown) => shows.push(shown));
    pane.picture.onFrame(FRAME);
  });
  return shows;
}

describe('useFoldPlacedPane', () => {
  it('leaves a flat state to the flat painter: no 3D layer, no cube, no view verbs, drag pans', () => {
    const { result } = render({ view: view('s0', 'flat'), flat: flatPaper });
    const pane = result.current!;
    expect(pane.placed).toBe(false);
    expect(pane.layer).toBeNull();
    expect(pane.cube).toBeNull();
    expect(pane.verbs).toBeNull();
    expect(pane.paperScene).toBe(flatPaper);
    expect(pane.orbit()).toBeNull();
    expect(foldViewVerbs()).toBeNull();
  });

  it('draws a 3D state with the core, the cube on a wide pane, and turns to the default view the first time', () => {
    const { result } = render({ view: view('s1', '3d'), flat: null });
    const pane = result.current!;
    expect(pane.placed).toBe(true);
    expect(pane.layer).not.toBeNull();
    expect(pane.cube).not.toBeNull();
    expect(pane.paperScene).toBeNull();
    expect(pane.orbit()).not.toBeNull();
    expect(pane.contentBounds).not.toBeNull();
    expect(foldViewVerbs()).toBe(pane.verbs);
    // The first 3D state of the sequence: its default view, kept for the sequence.
    const kept = foldOrbitOf('fold-test');
    expect(kept).not.toBeNull();
    expect(Math.abs(kept!.pitch)).toBeGreaterThan(0.1);
    // The view attaches the core's runtime; each 2D frame then draws at the orbit, its pivot the principal point.
    expect(pane.layer!.settings.lighting).toBeDefined();
    const setCamera = vi.fn();
    act(() => pane.layer!.attach({ setCamera, invalidate: () => undefined }));
    act(() =>
      pane.layer!.onFrame({
        view: { origin: [400, 300], ex: [500, 0], ey: [0, -500] },
        userView: { origin: [0, 0], ex: [1, 0], ey: [0, 1] },
        viewport: { width: 800, height: 600, dpr: 2 },
        widthPx: 1,
      })
    );
    const [orbitView, width, height] = setCamera.mock.calls.at(-1)!;
    expect([width, height]).toEqual([800, 600]);
    expect(orbitView.pitch).toBeCloseTo(kept!.pitch, 12);
  });

  it('shows no cube on a phone, where the tool window owns the bottom', () => {
    const { result } = render({ view: view('s1', '3d'), flat: null, phone: true });
    expect(result.current!.layer).not.toBeNull();
    expect(result.current!.cube).toBeNull();
  });

  it('crossfades from the last flat picture into 3D, then goes back to the kept orbit, not the default', () => {
    const { result, rerender } = render({ view: view('s0', 'flat'), flat: lastFlat });
    // Reduced motion lands the tween at once: the crossfade is over, the flat painter draws nothing.
    rerender({ view: view('s1', '3d'), flat: null });
    expect(result.current!.paperScene).toBeNull();
    expect(result.current!.layer).not.toBeNull();
    const first = foldOrbitOf('fold-test');
    // Back to 2D: the flat painter draws the flat state, the 3D layer goes.
    rerender({ view: view('s0', 'flat'), flat: flatPaper });
    expect(result.current!.placed).toBe(false);
    expect(result.current!.layer).toBeNull();
    expect(result.current!.paperScene).toBe(flatPaper);
    expect(foldViewVerbs()).toBeNull();
    // The orbit the user had is kept for the sequence.
    expect(foldOrbitOf('fold-test')).toEqual(first);
  });

  it('fades the last flat picture out over the 3D one while the camera turns in (D16), about a quarter second', async () => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
    })) as unknown as typeof window.matchMedia;
    const canvas = document.createElement('canvas');
    const { result, rerender } = render({ view: view('s0', 'flat'), flat: lastFlat });
    act(() => result.current!.onCanvas(canvas));
    rerender({ view: view('s1', '3d'), flat: null });
    expect(result.current!.paperScene).toBe(lastFlat);
    expect(result.current!.layer).not.toBeNull();
    // Turning in, the store already holds where the camera is going.
    expect(foldOrbitOf('fold-test')).not.toBeNull();
    await act(() => new Promise((done) => setTimeout(done, 400)));
    expect(result.current!.paperScene).toBeNull();
    expect(canvas.style.opacity).toBe('');
  });

  it('hides the overlays while the flat picture turns back to the top view, and shows them once it lies face on', async () => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
    })) as unknown as typeof window.matchMedia;
    setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0 });
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    await act(() => new Promise((done) => setTimeout(done, 400)));
    // Back to 2D, say a fold's preview dragged to 180° on flat paper: a layer drawn in the flat frame
    // would sit where the picture is going, not where it is.
    rerender({ view: view('s0', 'flat'), flat: flatPaper });
    expect(result.current!.placed).toBe(false);
    expect(result.current!.turning).toBe(true);
    await act(() => new Promise((done) => setTimeout(done, 400)));
    expect(result.current!.turning).toBe(false);
  });

  it('turns into the orbit the sequence kept, the second time it goes 3D', () => {
    setFoldOrbit('fold-test', { yaw: 1.2, pitch: -0.4, roll: 0 });
    render({ view: view('s1', '3d'), flat: null });
    expect(foldOrbitOf('fold-test')).toEqual({ yaw: 1.2, pitch: -0.4, roll: 0 });
  });

  it('keeps the 3D picture up until the flat state’s own picture is in', () => {
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    const loading: FoldStateView = { ...view('s2', 'flat'), flatShown: false };
    rerender({ view: loading, flat: null });
    expect(result.current!.placed).toBe(true);
    expect(result.current!.layer).not.toBeNull();
    rerender({ view: view('s2', 'flat'), flat: flatPaper });
    expect(result.current!.placed).toBe(false);
  });

  it('shows no picture for a broken step after a 3D one: no 3D model, no cube, no view verbs', () => {
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    const broken: FoldStateView = {
      ...view('s2', 'flat'),
      summary: null,
      placed: false,
      placedScene: null,
      flatShown: false,
      placedShown: false,
      pictureless: true,
    };
    rerender({ view: broken, flat: null });
    expect(result.current).toMatchObject({
      placed: false,
      layer: null,
      cube: null,
      verbs: null,
      paperScene: null,
    });
    expect(foldViewVerbs()).toBeNull();
    // Out of it into 3D again: nothing flat was shown to fade from.
    rerender({ view: view('s1', '3d'), flat: null });
    expect(result.current!.layer).not.toBeNull();
  });

  it('enters another sequence’s first 3D state at its own default view, not the last sequence’s orbit (a file opened over it)', () => {
    const orbitA = { yaw: 1.2, pitch: -0.4, roll: 0 };
    setFoldOrbit('fold-test', orbitA);
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    expect(foldOrbitOf('fold-test')).toEqual(orbitA);
    rerender({ view: view('s1', '3d'), flat: null, sequence: 'fold-other' });
    const expected = foldDefaultView({
      axis: [0, 1, 0],
      seen: [-1, 0, 0],
      lean: [-1, 0, 0],
      raised: false,
    });
    const other = foldOrbitOf('fold-other');
    expect(other).not.toBeNull();
    (['yaw', 'pitch', 'roll'] as const).forEach((key) =>
      expect(other![key]).toBeCloseTo(expected[key], 9)
    );
    // The first sequence's orbit is its own still.
    expect(foldOrbitOf('fold-test')).toEqual(orbitA);
    expect(result.current!.layer).not.toBeNull();
  });

  it('turns a flat state a preview keeps 3D by moving a copy of the picture, never the canvas presses land on', () => {
    const canvas = document.createElement('canvas');
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    act(() => result.current!.onCanvas(canvas));
    const meshBefore = result.current!.layer!.mesh;
    const shows = pictureShows(result.current!);
    const returnOp: FoldReturnOp = {
      kind: 'unfold-to',
      target: null,
      source: { path: 'p', state: 'a', targetState: 'b' },
    };
    const kept: FoldStateView = {
      ...view('s1', 'flat'),
      placed: true,
      shown: { cursor: 's1', preview: { op: returnOp, rebase: null }, report: null },
    };
    rerender({ view: kept, flat: flatPaper });
    expect(result.current!.placed).toBe(true);
    expect(result.current!.paperScene).toBe(flatPaper);
    expect(shows.at(-1)?.transform).toMatch(/^matrix3d\(/);
    expect(canvas.style.transform).toBe('');
    expect(canvas.style.opacity).toBe('');
    // The pane is 3D: its cube and its views stay, and its 3D view stays mounted on the same
    // mesh, so the tool letting go restarts nothing and the view is not counted as shown again.
    expect(result.current!.cube).not.toBeNull();
    expect(result.current!.verbs).not.toBeNull();
    expect(result.current!.layer?.mesh).toBe(meshBefore);
    // The tool lets go: back to 2D, the picture as drawn.
    rerender({ view: view('s1', '3d'), flat: null });
    rerender({ view: view('s2', 'flat'), flat: flatPaper });
    expect(shows.at(-1)).toBeNull();
  });

  it('tells the runtime its 3D picture is gone while a preview keeps a flat state 3D, so the camera it was drawn at draws it again', () => {
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    const pane = () => result.current!;
    const setCamera = vi.fn();
    const invalidate = vi.fn();
    act(() => pane().layer!.attach({ setCamera, invalidate }));
    (pane().layer!.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = paperCanvas();
    act(() => pane().layer!.onFrame(FRAME));
    const [v, width, height, principal] = setCamera.mock.calls.at(-1)!;
    const drawn = cameraUniforms(v, [0, 0, 0], 260, width, height, principal);
    const bitmap = () => ({ width: 800, height: 600, close: vi.fn() }) as unknown as ImageBitmap;
    // A frame painted stays on screen: nothing to say.
    act(() => pane().layer!.paint(bitmap(), drawn));
    expect(invalidate).not.toHaveBeenCalled();
    // The flat state shows: the 3D canvas is cleared, and a frame still on its way is dropped. Each is said.
    const returnOp: FoldReturnOp = {
      kind: 'unfold-to',
      target: null,
      source: { path: 'p', state: 'a', targetState: 'b' },
    };
    rerender({
      view: {
        ...view('s1', 'flat'),
        placed: true,
        shown: { cursor: 's1', preview: { op: returnOp, rebase: null }, report: null },
      },
      flat: flatPaper,
    });
    expect(invalidate).toHaveBeenCalledTimes(1);
    const late = bitmap();
    act(() => pane().layer!.paint(late, drawn));
    expect(late.close).toHaveBeenCalledOnce();
    expect(invalidate).toHaveBeenCalledTimes(2);
    // Back on the 3D state, the same mesh and the same camera: asked again, for the runtime to draw.
    const asked = setCamera.mock.calls.length;
    rerender({ view: view('s1', '3d'), flat: null });
    expect(setCamera.mock.calls.length).toBeGreaterThan(asked);
    expect(setCamera.mock.calls.at(-1)).toEqual([v, width, height, principal]);
  });

  it('counts a frame with no 2D context to draw it on as not on screen: closed, the runtime told, nothing settled on it', () => {
    const settled = vi.fn();
    const { result } = render({ view: view('s1', '3d'), flat: null, onSettled: settled });
    const pane = () => result.current!;
    const setCamera = vi.fn();
    const invalidate = vi.fn();
    act(() => pane().layer!.attach({ setCamera, invalidate }));
    const contextless = document.createElement('canvas');
    contextless.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
    (pane().layer!.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = contextless;
    act(() => pane().layer!.onFrame(FRAME));
    const [v, width, height, principal] = setCamera.mock.calls.at(-1)!;
    const drawn = cameraUniforms(v, [0, 0, 0], 260, width, height, principal);
    const frame = { width: 800, height: 600, close: vi.fn() } as unknown as ImageBitmap;
    act(() => pane().layer!.paint(frame, drawn));
    expect(frame.close).toHaveBeenCalledOnce();
    expect(invalidate).toHaveBeenCalledOnce();
    expect(settled).not.toHaveBeenCalled();
    // The same frame on a canvas that takes it is on screen, and settles.
    (pane().layer!.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = paperCanvas();
    act(() =>
      pane().layer!.paint(
        { width: 800, height: 600, close: vi.fn() } as unknown as ImageBitmap,
        drawn
      )
    );
    expect(invalidate).toHaveBeenCalledOnce();
    expect(settled).toHaveBeenCalledOnce();
  });

  describe('the orbit mode (D9), the views and the analytics', () => {
    it('turns the model on a drag past the slop, the overlays hidden until it settles, and counts one orbit a drag', () => {
      const { result } = render({ view: view('s1', '3d'), flat: null });
      const orbit = result.current!.orbit()!;
      const before = foldOrbitOf('fold-test');
      act(() => {
        expect(orbit.down(at(100, 100))).toBe(true);
      });
      act(() => {
        orbit.move(at(102, 101));
      });
      // Inside the 4 px slop nothing has turned: the overlays stay.
      expect(result.current!.orbiting).toBe(false);
      act(() => {
        orbit.move(at(160, 130));
      });
      expect(result.current!.orbiting).toBe(true);
      act(() => {
        orbit.move(at(220, 160));
      });
      act(() => {
        expect(orbit.up(at(220, 160))).toBe('turned');
      });
      expect(result.current!.orbiting).toBe(false);
      expect(analytics.orbited).toHaveBeenCalledTimes(1);
      expect(foldOrbitOf('fold-test')).not.toEqual(before);
      // A click inside the slop is the pane's pick: nothing turns, nothing is counted.
      act(() => {
        orbit.down(at(50, 50));
        orbit.move(at(51, 51));
      });
      act(() => {
        expect(orbit.up(at(51, 51))).toBe('click');
      });
      expect(result.current!.orbiting).toBe(false);
      expect(analytics.orbited).toHaveBeenCalledTimes(1);
    });

    it('turns into the mockup’s view the first time: 50° above the table, 30° round toward the raised flap’s face, nothing rolled', () => {
      render({ view: view('s1', '3d'), flat: null });
      // The stand-in hinge: the book's right half stood up, its lifted face toward the half that stayed (−x).
      const kept = foldOrbitOf('fold-test')!;
      expect(kept.yaw).toBeCloseTo((-30 * Math.PI) / 180, 12);
      expect(kept.pitch).toBeCloseTo((-40 * Math.PI) / 180, 12);
      expect(kept.roll).toBe(0);
    });

    it('turns as a turntable: however many drags, the table’s normal stays up and the eye never goes over a pole', () => {
      const { result } = render({ view: view('s1', '3d'), flat: null });
      const setCamera = vi.fn();
      act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
      act(() => result.current!.layer!.onFrame(FRAME));
      const orbit = result.current!.orbit()!;
      let x = 300;
      let y = 300;
      for (const [dx, dy] of [
        [200, 0],
        [0, 400],
        [-500, -900],
        [80, 30],
        [0, 2000],
        [-300, -2500],
        [900, 120],
      ] as const) {
        act(() => {
          orbit.down(at(x, y));
          for (let k = 1; k <= 6; k += 1) orbit.move(at(x + (dx * k) / 6, y + (dy * k) / 6));
          orbit.up(at(x + dx, y + dy));
        });
        x += dx;
        y += dy;
        const kept = foldOrbitOf('fold-test')!;
        expect(kept.roll).toBe(0);
        expect(kept.pitch).toBeLessThanOrEqual(0);
        expect(kept.pitch).toBeGreaterThanOrEqual(-Math.PI);
      }
      // Every camera asked of the worker, the pane's 2D camera not turned: none rolled.
      expect(setCamera.mock.calls.length).toBeGreaterThan(10);
      for (const [orbitView] of setCamera.mock.calls) expect(orbitView.roll).toBe(0);
      // And the view cube offers no ring to roll it by.
      expect(result.current!.cube!.onRoll).toBeUndefined();
    });

    it('Top view looks at the step face on, and Reset view turns to the state’s default view', () => {
      const { result } = render({ view: view('s1', '3d'), flat: null });
      const defaultView = foldOrbitOf('fold-test')!;
      expect(faceOn(defaultView)).toBeLessThan(0.9);
      act(() => {
        expect(result.current!.verbs!.topView()).toBe(true);
      });
      expect(faceOn(foldOrbitOf('fold-test'))).toBeCloseTo(1, 9);
      act(() => {
        expect(result.current!.verbs!.resetView()).toBe(true);
      });
      const reset = foldOrbitOf('fold-test')!;
      (['yaw', 'pitch', 'roll'] as const).forEach((key) =>
        expect(reset[key]).toBeCloseTo(defaultView[key], 9)
      );
    });

    it('with no raised flap to look at, Reset view goes to the top view, and its verbs say so (D9)', () => {
      // D9's view looks at the newest raised flap; with none it is the top view (`foldDefaultView`).
      hinges.none = true;
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0 });
      const { result } = render({ view: view('s1', '3d'), flat: null });
      expect(faceOn(foldOrbitOf('fold-test'))).toBeLessThan(0.9);
      expect(result.current!.verbs!.resetsTo).toBe('top');
      act(() => {
        expect(result.current!.verbs!.resetView()).toBe(true);
      });
      expect(faceOn(foldOrbitOf('fold-test'))).toBeCloseTo(1, 9);
    });

    describe('the 3D Rotate tool (fold-3d-hold-still.md §5, §6, §15)', () => {
      /** s2 turns s1's model 30° about the table's x, its top toward the front: its home is tilted. */
      const TURNED: FoldStep = {
        id: 's2',
        parent: 's1',
        op: { kind: 'rotate-3d', turn: { frontBack: 30, leftRight: 0, spin: 0 } },
      };
      const tilt = rotationAbout([1, 0, 0], Math.PI / 6);
      const turnedView = (): FoldStateView => {
        const shown = view('s2', '3d');
        return {
          ...shown,
          summary: {
            ...shown.summary!,
            view: {
              flipped: false,
              rotation: 0,
              tilt: [
                [tilt[0], tilt[1], tilt[2]],
                [tilt[3], tilt[4], tilt[5]],
                [tilt[6], tilt[7], tilt[8]],
              ],
            },
          },
        };
      };
      const drag = (result: { current: FoldPlacedPane | null }) =>
        act(() => {
          const orbit = result.current!.orbit()!;
          orbit.down(at(100, 100));
          orbit.move(at(160, 130));
          orbit.move(at(220, 160));
          orbit.up(at(220, 160));
        });
      /** The eye the camera last asked the worker for, as angles. */
      const askedEye = (setCamera: ReturnType<typeof vi.fn>) => {
        const [asked] = setCamera.mock.calls.at(-1)! as [OrbitView];
        return { yaw: asked.yaw, pitch: asked.pitch, roll: asked.roll ?? 0 };
      };
      const sameEye = (
        actual: { yaw: number; pitch: number; roll: number } | null,
        expected: { yaw: number; pitch: number; roll: number }
      ) =>
        (['yaw', 'pitch', 'roll'] as const).forEach((key) =>
          expect(actual![key]).toBeCloseTo(expected[key], 9)
        );
      /** How near the eye at `angles` is to the turn view's (1: the same eye). */
      const nearTurnView = (angles: { yaw: number; pitch: number; roll: number } | null) =>
        dot(foldEyeDirection(angles!), foldEyeDirection(FOLD_TURN_VIEW));

      afterEach(() => {
        act(() => {
          foldTools().putDown();
          dropFoldTurn();
        });
      });

      it('Reset view turns to the turn view at a state a 3D turn landed and while a turn is pending; D9’s view elsewhere (L28)', () => {
        session.snapshot = { sequence: { steps: [STEPS[0]!, TURNED] }, nodes: new Map() };
        const { result, rerender } = render({ view: turnedView(), flat: null });
        // The first time 3D, at the turn's state: its default view, the turn view.
        sameEye(foldOrbitOf('fold-test'), FOLD_TURN_VIEW);
        drag(result);
        expect(nearTurnView(foldOrbitOf('fold-test'))).toBeLessThan(0.99);
        act(() => {
          expect(result.current!.verbs!.resetView()).toBe(true);
        });
        sameEye(foldOrbitOf('fold-test'), FOLD_TURN_VIEW);

        // s1 raised a flap: D9's view, 50° above the table, 30° round toward its lifted face.
        rerender({ view: view('s1', '3d'), flat: null });
        act(() => {
          expect(result.current!.verbs!.resetView()).toBe(true);
        });
        const d9 = foldOrbitOf('fold-test')!;
        expect(d9.yaw).toBeCloseTo((-30 * Math.PI) / 180, 12);
        expect(d9.pitch).toBeCloseTo((-40 * Math.PI) / 180, 12);

        // A turn pending there: the turn view, in front of the model as the turn stands it.
        const shown = view('s1', '3d');
        rerender({ view: shown, flat: null });
        act(() => foldTools().selectTool('rotate'));
        act(() =>
          setFoldTurnRing(
            { sequence: 'fold-test', cursor: 's1', summary: shown.summary! },
            'frontBack',
            20,
            'fields'
          )
        );
        act(() => {
          expect(result.current!.verbs!.resetView()).toBe(true);
        });
        sameEye(foldOrbitOf('fold-test'), FOLD_TURN_VIEW);
        // Dropped, Reset view is D9's again.
        act(() => dropFoldTurn());
        act(() => {
          expect(result.current!.verbs!.resetView()).toBe(true);
        });
        sameEye(foldOrbitOf('fold-test'), d9);
      });

      it('says on the verbs the ⋯ menu is built from where Reset view goes: the turn view at a 3D turn’s state and while a turn is pending, D9’s view again after Cancel (L28)', () => {
        session.snapshot = { sequence: { steps: [STEPS[0]!, TURNED] }, nodes: new Map() };
        const { result, rerender } = render({ view: turnedView(), flat: null });
        /** The registered verbs' answer; the canvas builds the menu's rows from the same verbs. */
        const resetsTo = () => {
          expect(result.current!.verbs).toBe(foldViewVerbs());
          return foldViewVerbs()!.resetsTo;
        };
        expect(resetsTo()).toBe('turn');

        // s1 raised a flap: D9's view, Rotate in hand or not.
        const shown = view('s1', '3d');
        rerender({ view: shown, flat: null });
        expect(resetsTo()).toBe('flap');
        act(() => foldTools().selectTool('rotate'));
        expect(resetsTo()).toBe('flap');

        // A turn pending there, from the fields, then a Set upright press: the turn view until each Cancel.
        const picture = { sequence: 'fold-test', cursor: 's1', summary: shown.summary! };
        act(() => setFoldTurnRing(picture, 'frontBack', 20, 'fields'));
        expect(resetsTo()).toBe('turn');
        act(() => {
          expect(foldTurnVerbs()!.cancel()).toBe(true);
        });
        expect(resetsTo()).toBe('flap');
        act(() => {
          expect(foldTurnVerbs()!.setUpright()).toBe(true);
        });
        expect(resetsTo()).toBe('turn');
        act(() => {
          expect(foldTurnVerbs()!.cancel()).toBe(true);
        });
        expect(resetsTo()).toBe('flap');
      });

      it('Undo right after a turn applied after a Set upright press puts the eye back where it was; not once the user moved it', () => {
        session.snapshot = { sequence: { steps: [STEPS[0]!, TURNED] }, nodes: new Map() };
        const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
        const setCamera = vi.fn();
        act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
        const before = foldOrbitOf('fold-test')!;
        // The press: the eye kept, then moved to where the press leaves it. The press itself, to the level
        // front view, is `useFoldPlacedTurn`'s and tested beside it; here Top view moves the eye at once.
        keepFoldEye({ sequence: 'fold-test', node: 's1', orbit: before, at: FOLD_TOP_VIEW });
        act(() => {
          expect(result.current!.verbs!.topView()).toBe(true);
        });
        expect(foldEyeMemo()).not.toBeNull();
        // The Apply: the step added and on screen, the eye kept still.
        followFoldEye('s1', 's2');
        rerender({ view: turnedView(), flat: null });
        sameEye(foldOrbitOf('fold-test'), FOLD_TOP_VIEW);
        expect(foldEyeMemo()).toMatchObject({ node: 's2', parent: 's1' });
        // Undo: back at s1, the eye where it was before the press, the memo spent.
        rerender({ view: view('s1', '3d'), flat: null });
        sameEye(foldOrbitOf('fold-test'), before);
        expect(foldEyeMemo()).toBeNull();
        act(() => result.current!.layer!.onFrame(FRAME));
        sameEye(askedEye(setCamera), before);

        // Again, with an orbit drag after the press: the eye stays where the user put it.
        keepFoldEye({ sequence: 'fold-test', node: 's1', orbit: before, at: FOLD_TOP_VIEW });
        act(() => {
          expect(result.current!.verbs!.topView()).toBe(true);
        });
        followFoldEye('s1', 's2');
        rerender({ view: turnedView(), flat: null });
        drag(result);
        expect(foldEyeMemo()).toBeNull();
        const moved = foldOrbitOf('fold-test')!;
        rerender({ view: view('s1', '3d'), flat: null });
        sameEye(foldOrbitOf('fold-test'), moved);
      });

      it('draws the rings with the turn a Set upright press or a Cancel leaves, at once: over the frame on screen, and with the frame of the camera they ask for (§6)', () => {
        session.snapshot = { sequence: { steps: [STEPS[0]!] }, nodes: new Map() };
        const shown = view('s1', '3d');
        const { result } = render({ view: shown, flat: null });
        const layer = () => result.current!.layer!;
        const setCamera = vi.fn();
        act(() => foldTools().selectTool('rotate'));
        act(() => layer().attach({ setCamera, invalidate: () => undefined }));
        (layer().canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = paperCanvas();
        act(() => layer().onFrame(FRAME));
        /** The worker's frame at the camera last asked for. */
        const paintAsked = () => {
          const [v, width, height, principal] = setCamera.mock.calls.at(-1)! as [
            OrbitView,
            number,
            number,
            [number, number],
          ];
          const camera = cameraUniforms(v, [0, 0, 0], 260, width, height, principal);
          act(() =>
            layer().paint(
              { width, height, close: () => undefined } as unknown as ImageBitmap,
              camera
            )
          );
        };
        const rings = result.current!.rings!;
        const picture = { sequence: 'fold-test', cursor: 's1', summary: shown.summary! };
        act(() => setFoldTurnRing(picture, 'leftRight', 28, 'fields'));
        paintAsked();
        expect(rings.drawn()!.turn).toEqual({ ...FOLD_TURN_NONE, leftRight: 28 });

        // The press holds the picture, so the frame on screen is of its camera's turn already: the rings are
        // drawn over it at once, in the front view's room, nested by the turn the press leaves, none.
        act(() => {
          expect(foldTurnVerbs()!.setUpright()).toBe(true);
        });
        expect(rings.drawn()!.turn).toEqual(FOLD_TURN_NONE);
        expect(rings.drawn()!.room).toEqual(foldOrbitRotation(FOLD_FRONT_VIEW));
        paintAsked();
        expect(rings.drawn()!.turn).toEqual(FOLD_TURN_NONE);

        // A turn after the press, then Cancel: the eye from before the press, and no turn to nest the rings.
        act(() => setFoldTurnRing(picture, 'spin', 20, 'fields'));
        paintAsked();
        expect(rings.drawn()!.turn).toEqual({ ...FOLD_TURN_NONE, spin: 20 });
        act(() => {
          expect(foldTurnVerbs()!.cancel()).toBe(true);
        });
        paintAsked();
        expect(rings.drawn()!.turn).toEqual(FOLD_TURN_NONE);
      });

      it('puts Rotate down at an Apply by Enter, the picture unchanged at the put-down and at the landing, and adds nothing for an Enter during the scene load after it (L30, §15)', async () => {
        session.snapshot = { sequence: { steps: [STEPS[0]!, TURNED] }, nodes: new Map() };
        const s1 = view('s1', '3d');
        // The step added, on screen as the session publishes it with the commit: its scene still loading,
        // so the last picture stays up, drawn from s1's summary.
        const adding: FoldStateView = {
          ...view('s2', '3d'),
          summary: s1.summary,
          placedShown: false,
        };
        // Rotate on a 3D state has no step of its own to preview: the pane shows the turn.
        const noStep = { step: null, landing: false, refused: null } as unknown as FoldToolPreview;
        let bound: FoldCanvasVerbBinding | null = null;
        let pane: FoldPlacedPane | null = null;
        // The canvas as far as Enter goes: the folded pane, which registers the turn's verbs, and the canvas's verbs.
        function Canvas({ shown }: { shown: FoldStateView }) {
          const placedPane = useFoldPlacedPane({
            view: shown,
            sequenceId: 'fold-test',
            style: DEFAULT_PAPER_STYLE,
            flatScene: null,
            phone: false,
            spread: 0,
          });
          const binding = useFoldCanvasVerbs(surfaceAt(shown.cursorId), foldTools(), shown, noStep);
          useLayoutEffect(() => {
            pane = placedPane;
            bound = binding;
          });
          return null;
        }
        const show = (shown: FoldStateView) => act(() => root?.render(<Canvas shown={shown} />));
        // As the session commits (`foldSession`'s commit): the step is published with the cursor on it, then the commit resolves.
        const commitStep = vi.fn(() => {
          root?.render(<Canvas shown={adding} />);
          return Promise.resolve({
            status: 'committed',
            stepId: 's2',
            fingerprint: 'fs1:0',
          } as unknown as FoldCommitOutcome);
        });
        const surfaceAt = (cursorId: string | null) =>
          ({
            cursorId,
            readOnly: false,
            commitStep,
            cancel: vi.fn(),
          }) as unknown as FoldSessionSurface;
        const enter = () => {
          let claimed = false;
          act(() => {
            claimed = bound!.verbs.commit();
          });
          return claimed;
        };
        const setCamera = vi.fn();
        /** The camera the pane last asked of the worker: the user's orbit, the turn shown in its orient. */
        const asked = () => (setCamera.mock.calls.at(-1) as [OrbitView])[0];
        const rotationOf = (camera: OrbitView) => viewRotationFor(camera);
        /** The angle between the turns two cameras draw the model at, radians (exact for small angles too). */
        const angleBetween = (a: OrbitView, b: OrbitView) => {
          const ra = rotationOf(a);
          const rb = rotationOf(b);
          const apart = Math.hypot(...ra.map((value, k) => value - rb[k]!));
          return 2 * Math.asin(Math.min(1, apart / (2 * Math.SQRT2)));
        };
        const sameCamera = (actual: OrbitView, expected: OrbitView) => {
          (['yaw', 'pitch', 'roll'] as const).forEach((key) =>
            expect(Math.abs((actual[key] ?? 0) - (expected[key] ?? 0))).toBeLessThanOrEqual(1e-12)
          );
          const ra = rotationOf(actual);
          rotationOf(expected).forEach((value, k) =>
            expect(Math.abs(ra[k]! - value)).toBeLessThanOrEqual(1e-12)
          );
        };

        act(() => foldTools().selectTool('rotate'));
        show(s1);
        act(() => pane!.layer!.attach({ setCamera, invalidate: () => undefined }));
        act(() => pane!.layer!.onFrame(FRAME));
        const unturned = asked();
        act(() =>
          setFoldTurnRing(
            { sequence: 'fold-test', cursor: 's1', summary: s1.summary! },
            'frontBack',
            30,
            'fields'
          )
        );
        // Before Enter: the pending turn is composed into the camera, 30° from the model as it lies.
        const beforeEnter = asked();
        expect(angleBetween(unturned, beforeEnter)).toBeCloseTo(Math.PI / 6, 12);
        const askedBeforeEnter = setCamera.mock.calls.length;
        await act(async () => {
          expect(bound!.verbs.commit()).toBe(true);
          await Promise.resolve();
        });
        expect(commitStep).toHaveBeenCalledTimes(1);
        expect(commitStep).toHaveBeenCalledWith({
          kind: 'rotate-3d',
          turn: { frontBack: 30, leftRight: 0, spin: 0 },
        });
        // Applied, Rotate is down: the tool it was picked up over is in hand again, as after the flat Apply.
        expect(foldTools().store.getState().tool).toBe('valley');
        // The put-down: the step added on screen, its scene still loading, the tool down. The applied turn stays
        // composed on the picture it was made on, so no camera asked since moved it.
        for (const [camera] of setCamera.mock.calls.slice(askedBeforeEnter) as [OrbitView][])
          sameCamera(camera, beforeEnter);
        const putDown = asked();
        sameCamera(putDown, beforeEnter);
        expect(enter()).toBe(false);
        expect(bound!.queued).toBe(false);
        sameCamera(asked(), beforeEnter);

        // Its own picture in, the turn landed with the tool down: the landed camera is the composed one, to the
        // stored angles' rounding; still nothing to add, and nothing was waiting.
        const landedView = turnedView();
        show(landedView);
        expect(foldTools().store.getState().tool).toBe('valley');
        const landed = asked();
        expect(angleBetween(putDown, landed)).toBeLessThan(3e-8);
        // And it is the landed state's own camera: its home tilted by the stored turn, nothing composed into it.
        const landedOrient = foldHomeOrient(
          foldHomeRotation(landedView.summary!.view),
          kernel as unknown as FoldKernelFrame
        );
        landedOrient.forEach((value, k) =>
          expect(Math.abs(landed.orient![k]! - value)).toBeLessThanOrEqual(1e-12)
        );
        expect(enter()).toBe(false);
        expect(commitStep).toHaveBeenCalledTimes(1);
        expect(foldTools().store.getState().tool).toBe('valley');
      });
    });

    it('keeps the camera on the paper that stayed from one answer of a fold’s angle to the next, through the commit and the next fold; a jump takes the state’s own', () => {
      const raise = (angle: number): FoldPlainOp => ({ ...book, angle, on: [0.75, 0.5] });
      const steps: FoldStep[] = [
        { id: 's1', parent: null, op: raise(45) },
        { id: 's2', parent: 's1', op: raise(30) },
        { id: 's3', parent: 's2', op: raise(60) },
        { id: 's4', parent: 's3', op: raise(20) },
      ];
      session.snapshot = { sequence: { steps }, nodes: new Map() };
      /** A 3D scene whose mesh has a centroid and reach of its own: the flap that moved moves both. */
      const sceneAt = (centroid: Vec3, radius: number) => {
        const render = {
          cell_points: [-200, 200, 0, 200, -200, 0, 2 * centroid[0], 0, 2 * centroid[2]],
        };
        meshes.byRender.set(render, {
          mesh: { radius, center: [0, 0, 0], positions: new Float32Array() },
          kind: 'material',
          kernel,
          centroid,
        });
        return {
          centroid,
          scene: {
            ...placedScene,
            spatial: { ...placedScene.spatial, render },
          } as unknown as FoldPlacedScene,
        };
      };
      /** The state shown: an answer of the fold's angle on the step on screen, or the step itself. */
      const shownAs = (
        cursor: string | null,
        angle: number | null,
        scene: FoldPlacedScene
      ): FoldStateView => ({
        ...view(cursor, '3d'),
        placedScene: scene,
        shown: {
          cursor,
          preview: angle === null ? null : { op: raise(angle), rebase: null },
          report: null,
        },
      });
      const { result, rerender } = render({ view: view(null, 'flat'), flat: flatPaper });
      const a84 = sceneAt([-60, 0, 90], 270);
      rerender({ view: shownAs(null, 84, a84.scene), flat: null });
      const setCamera = vi.fn();
      act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
      act(() => result.current!.layer!.onFrame(FRAME));
      // A corner of the half that stayed, on the table: where the camera the pane last asked for draws it.
      const corner: Vec3 = [-200, 200, 0];
      const cornerPx = (centroid: Vec3) => {
        const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
        const { center, radius } = result.current!.layer!.mesh;
        const at = toSimBasis([
          corner[0] - centroid[0],
          corner[1] - centroid[1],
          corner[2] - centroid[2],
        ]);
        const { screen } = projectVertices(
          Float32Array.from(at),
          cameraUniforms(orbitView, center, radius, width, height, principal)
        );
        return [screen[0]!, screen[1]!];
      };
      const first = cornerPx(a84.centroid);
      const expectStill = (centroid: Vec3) =>
        cornerPx(centroid).forEach((v, i) => expect(v).toBeCloseTo(first[i]!, 3));
      // Typed 45°: an answer of its own, its centroid and reach moved with the flap. The camera is the first's.
      const a45 = sceneAt([-30, 0, 60], 250);
      rerender({ view: shownAs(null, 45, a45.scene), flat: null });
      expect(result.current!.layer!.mesh.radius).toBe(270);
      expectStill(a45.centroid);
      // Committed as s1: the answer's own scene, which the step's state shares. Then a fold on s1, which is
      // one fold from s1 (not from the answer before it), and its commit as s2, a scene of its own.
      rerender({ view: shownAs('s1', null, a45.scene), flat: null });
      expectStill(a45.centroid);
      const on1 = sceneAt([-80, 0, 100], 300);
      rerender({ view: shownAs('s1', 30, on1.scene), flat: null });
      expectStill(on1.centroid);
      const s2 = sceneAt([-80, 0, 100], 300);
      rerender({ view: shownAs('s2', null, s2.scene), flat: null });
      expectStill(s2.centroid);
      // The orbit was never touched: the paper did not move because the camera stood still.
      expect(foldOrbitOf('fold-test')).toEqual(
        foldDefaultView({ axis: [0, 1, 0], seen: [-1, 0, 0], lean: [-1, 0, 0], raised: false })
      );
      // A jump two steps on: the state's own frame, its paper where its own pivot puts it.
      const s4 = sceneAt([100, 0, 40], 240);
      rerender({ view: shownAs('s4', null, s4.scene), flat: null });
      expect(result.current!.layer!.mesh.center).toEqual([0, 0, 0]);
      expect(result.current!.layer!.mesh.radius).toBe(240);
      const jumped = cornerPx(s4.centroid);
      expect(Math.hypot(jumped[0]! - first[0]!, jumped[1]! - first[1]!)).toBeGreaterThan(5);
    });

    it('never carries the camera’s frame into another model frame, past a flat state the pane keeps 3D either', () => {
      // s1's own re-base: its frame is not the sheet's, and a return to the sheet lands in the sheet's.
      session.snapshot = {
        sequence: {
          steps: [{ id: 's1', parent: null, op: { ...book, angle: 90, on: [0.75, 0.5] } }],
        },
        nodes: new Map([['s1', { rebase: REBASE }]]),
      };
      const sceneAt = (centroid: Vec3, radius: number) => {
        const render = { cell_points: [-200, 200, 0, 200, -200, 0] };
        meshes.byRender.set(render, {
          mesh: { radius, center: [0, 0, 0], positions: new Float32Array() },
          kind: 'material',
          kernel,
          centroid,
        });
        return {
          ...placedScene,
          spatial: { ...placedScene.spatial, render },
        } as unknown as FoldPlacedScene;
      };
      const back = (source: string): FoldReturnOp => ({
        kind: 'unfold-to',
        target: null,
        source: { path: source, state: 'a', targetState: 'b' },
      });
      const { result, rerender } = render({
        view: { ...view('s1', '3d'), placedScene: sceneAt([-60, 0, 90], 270) },
        flat: null,
      });
      expect(result.current!.layer!.mesh.radius).toBe(270);
      // A preview back to the sheet, flat, the pane kept 3D: across s1's re-base.
      rerender({
        view: {
          ...view('s1', 'flat'),
          placed: true,
          shown: { cursor: 's1', preview: { op: back('p1'), rebase: null }, report: null },
        },
        flat: flatPaper,
      });
      // Another preview back to the sheet, 3D: one fold from the last, in the same frame, but not in the first's.
      rerender({
        view: {
          ...view('s1', '3d'),
          placedScene: sceneAt([30, 0, 20], 240),
          shown: { cursor: 's1', preview: { op: back('p2'), rebase: null }, report: null },
        },
        flat: null,
      });
      expect(result.current!.layer!.mesh.center).toEqual([0, 0, 0]);
      expect(result.current!.layer!.mesh.radius).toBe(240);
    });

    it('keeps for the sequence the turntable view a re-base is followed on to, once the camera has turned to it', () => {
      session.snapshot = {
        sequence: { steps: STEPS },
        nodes: new Map([['s2', { rebase: REBASE }]]),
      };
      const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
      act(() => result.current!.layer!.onFrame(FRAME));
      const before = foldOrbitOf('fold-test')!;
      // The picture kept across the re-base tilts the new table under the eye: the camera turns from it.
      const picture = foldFollowingOrbit(before, IDENTITY, IDENTITY, foldFrameMotionOf(REBASE));
      expect(Math.abs(picture.roll)).toBeGreaterThan(0.1);
      rerender({ view: view('s2', '3d'), flat: null });
      // Kept as the view it turned to, the same eye, nothing rolled: what the next entry into 3D turns to.
      const kept = foldOrbitOf('fold-test')!;
      const upright = foldTurntableAngles(picture);
      (['yaw', 'pitch', 'roll'] as const).forEach((key) =>
        expect(kept[key]).toBeCloseTo(upright[key], 12)
      );
      expect(kept.roll).toBe(0);
    });

    it('follows the re-base the session holds for a step when it goes back to 2D: the flat picture eases from where the re-base leaves it', () => {
      session.snapshot = {
        sequence: { steps: STEPS },
        nodes: new Map([['s2', { rebase: REBASE }]]),
      };
      // The top view kept: with no re-base there would be nothing to ease.
      setFoldOrbit('fold-test', FOLD_TOP_VIEW);
      const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
      const shows = pictureShows(result.current!);
      rerender({ view: view('s2', 'flat'), flat: flatPaper });
      expect(shows.some((shown) => shown !== null && /^matrix3d\(/.test(shown.transform))).toBe(
        true
      );
      // Eased to the top view, the flat painter carries on with the picture as drawn.
      expect(shows.at(-1)).toBeNull();
      expect(result.current!.placed).toBe(false);
    });

    it('settles the picks’ frame on the frame drawn at the camera asked for: never on pan or zoom, anew once an orbit settles, the overlays hidden between', () => {
      const settled = vi.fn();
      // The tool's tint, cut at a fold's line: on the mesh, so it stays on through every turn below.
      const fills: SpatialFaceFills = [
        { faces: [0], color: [0, 0, 1], mix: 0.3, clip: [1, 0, 0, 0] },
      ];
      const { result } = render({
        view: view('s1', '3d'),
        flat: null,
        onSettled: settled,
        faceFills: fills,
      });
      const pane = () => result.current!;
      const asked: {
        view: OrbitView;
        width: number;
        height: number;
        principal: readonly [number, number];
      }[] = [];
      act(() =>
        pane().layer!.attach({
          setCamera: (view, width, height, principal) =>
            asked.push({ view, width, height, principal: principal ?? [0, 0] }),
          invalidate: () => undefined,
        })
      );
      // The frame the worker draws: the camera last asked for, or an older one still on its way.
      (pane().layer!.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current =
        paperCanvas();
      const drawnAt = (k: number) => {
        const { view: v, width, height, principal } = asked.at(k)!;
        return cameraUniforms(v, [0, 0, 0], 260, width, height, principal);
      };
      const bitmap = () =>
        ({ width: 800, height: 600, close: () => undefined }) as unknown as ImageBitmap;
      const draw = (camera: CameraUniforms) => act(() => pane().layer!.paint(bitmap(), camera));
      act(() => pane().layer!.onFrame(FRAME));
      draw(drawnAt(-1));
      expect(settled).toHaveBeenCalledTimes(1);
      expect(pane().settled?.camera).toEqual(drawnAt(-1));
      expect(pane().settled?.turn).toBe(0);
      expect(pane().turning).toBe(false);
      expect(pane().layer!.fills).toBe(fills);
      // Pan and zoom move the picture with the pane's frame: the frame the picks were placed at holds.
      act(() =>
        pane().layer!.onFrame({
          ...FRAME,
          view: { origin: [470, 260], ex: [640, 0], ey: [0, -640] },
        })
      );
      draw(drawnAt(-1));
      expect(settled).toHaveBeenCalledTimes(1);
      // A turn: while the frame on screen is still the settled one, the overlays placed on it hold; a frame
      // of the camera on its way (neither) hides them until the camera asked for is drawn.
      const before = drawnAt(-1);
      act(() => {
        expect(pane().verbs!.topView()).toBe(true);
      });
      draw(before);
      expect(pane().turning).toBe(false);
      expect(settled).toHaveBeenCalledTimes(1);
      const { view: last, width, height, principal } = asked.at(-1)!;
      draw(
        cameraUniforms({ ...last, yaw: last.yaw + 0.3 }, [0, 0, 0], 260, width, height, principal)
      );
      expect(pane().turning).toBe(true);
      expect(settled).toHaveBeenCalledTimes(1);
      // The overlays hide while the camera turns; the tint on the mesh stays, and turns with it.
      expect(pane().layer!.fills).toBe(fills);
      draw(drawnAt(-1));
      expect(pane().turning).toBe(false);
      expect(settled).toHaveBeenCalledTimes(2);
      // A drag is no settled frame until the pointer lets go, even where its frames are drawn.
      const orbit = pane().orbit()!;
      act(() => {
        orbit.down(at(100, 100));
        orbit.move(at(180, 140));
      });
      draw(drawnAt(-1));
      expect(pane().turning).toBe(true);
      expect(pane().orbiting).toBe(true);
      expect(settled).toHaveBeenCalledTimes(2);
      expect(pane().layer!.fills).toBe(fills);
      act(() => {
        orbit.up(at(180, 140));
      });
      expect(pane().turning).toBe(false);
      expect(settled).toHaveBeenCalledTimes(3);
      expect(settled.mock.calls.at(-1)![0].camera).toEqual(drawnAt(-1));
    });

    it('tells a listener that comes in late the frame on screen: the tools, when a posed preview lets go of the frame its step shows', () => {
      const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
      const pane = () => result.current!;
      const asked: {
        view: OrbitView;
        width: number;
        height: number;
        principal: readonly [number, number];
      }[] = [];
      act(() =>
        pane().layer!.attach({
          setCamera: (v, width, height, principal) =>
            asked.push({ view: v, width, height, principal: principal ?? [0, 0] }),
          invalidate: () => undefined,
        })
      );
      (pane().layer!.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current =
        paperCanvas();
      act(() => pane().layer!.onFrame(FRAME));
      const { view: v, width, height, principal } = asked.at(-1)!;
      const bitmap = { width: 800, height: 600, close: () => undefined } as unknown as ImageBitmap;
      // The frame settles while no one listens (a posed preview holds the tools' frame back).
      act(() =>
        pane().layer!.paint(bitmap, cameraUniforms(v, [0, 0, 0], 260, width, height, principal))
      );
      const onScreen = pane().settled;
      expect(onScreen).not.toBeNull();
      // The tools listen again, the camera unmoved: they are told that frame at once.
      const settled = vi.fn();
      rerender({ view: view('s1', '3d'), flat: null, onSettled: settled });
      expect(settled).toHaveBeenCalledTimes(1);
      expect(settled.mock.calls[0]![0]).toBe(onScreen);
      // Never twice for the same listener.
      rerender({ view: view('s1', '3d'), flat: null, onSettled: settled });
      expect(settled).toHaveBeenCalledTimes(1);
    });

    it('hands over at once at the top view when the session holds no re-base between the steps', () => {
      session.snapshot = { sequence: { steps: STEPS }, nodes: new Map() };
      setFoldOrbit('fold-test', FOLD_TOP_VIEW);
      const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
      const shows = pictureShows(result.current!);
      rerender({ view: view('s2', 'flat'), flat: flatPaper });
      expect(shows.every((shown) => shown === null)).toBe(true);
      expect(result.current!.placed).toBe(false);
    });
  });

  describe('drawing it all: the spread, the main-thread picture, Turn over and Rotate, Face this paper', () => {
    const KERNEL = kernel as unknown as FoldKernelFrame;
    const FIXTURES = join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      '..',
      'paper3d',
      '__fixtures__',
      'material'
    );
    const model = (name: string) =>
      JSON.parse(
        readFileSync(join(FIXTURES, `${name}.rendermodel.json`), 'utf8')
      ) as OristudioCpFolded3dRenderModel;
    /** A 3D view of a real render model, its mesh handed to the hook as `foldPlacedMesh` would build it. */
    function realState(name: string, kind: 'material' | 'skins' = 'material') {
      const render = model(name);
      const prepared = prepareSpatialMaterial(render);
      const rest = spatialRestMesh(render, prepared);
      const skins = folded3dMesh(render, null, { faceRuns: true });
      if (skins.kind !== 'mesh') throw new Error('no skins mesh');
      const mesh = kind === 'material' ? rest : skins.mesh;
      meshes.built = { mesh, kind, kernel, centroid: modelCentroid(render) };
      const scene = {
        ...placedScene,
        spatial: { ...placedScene.spatial, render },
      } as unknown as FoldPlacedScene;
      const at3d: FoldStateView = { ...view('s1', '3d'), placedScene: scene };
      return { render, prepared, rest, skins: skins.mesh, mesh, view: at3d };
    }
    /** A frame whose 2D camera is consistent: the pane's frame to device px is user space's, after `foldUnitToUser`. */
    const frameAt = (x: number, y: number) => {
      const s = 500 / FOLD_USER_PER_UNIT;
      return {
        view: {
          origin: [x, y] as [number, number],
          ex: [500, 0] as [number, number],
          ey: [0, -500] as [number, number],
        },
        userView: {
          origin: [x, y] as [number, number],
          ex: [s, 0] as [number, number],
          ey: [0, s] as [number, number],
        },
        viewport: { width: 800, height: 600, dpr: 2 },
        widthPx: 1,
      };
    };
    /** An animation frame passing, with what it runs. */
    const nextFrame = () =>
      act(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0))));
    const toDevice = (frame: ReturnType<typeof frameAt>, [x, y]: readonly number[]) => [
      frame.userView.origin[0] + x! * frame.userView.ex[0] + y! * frame.userView.ey[0],
      frame.userView.origin[1] + x! * frame.userView.ex[1] + y! * frame.userView.ey[1],
    ];
    /** The camera the worker would draw this frame with, as the GPU path asks for it. */
    function gpuCamera(mesh: Folded3dMesh, frame: ReturnType<typeof frameAt>, home = IDENTITY) {
      const angles = foldOrbitOf('fold-test')!;
      const pivot = foldMeshPivot(meshes.built as Parameters<typeof foldMeshPivot>[0], home);
      const request = foldPlacedCamera(
        frame,
        pivot,
        foldOrbitView(angles, foldHomeOrient(home, KERNEL))
      );
      return drawnCamera(
        {
          view: request.view,
          center: mesh.center,
          radius: mesh.radius,
          width: request.width,
          height: request.height,
          principal: request.principal,
        },
        request.width,
        request.height
      );
    }
    /**
     * Every unclipped triangle of the picture's paper, in device px, against the GPU path's projection of its
     * corners (`projectVertices`, the shader's CPU mirror, in Float32: hence a thousandth of a px).
     */
    function expectSameGeometry(
      scene: PaperScene,
      frame: ReturnType<typeof frameAt>,
      positions: Float32Array,
      indices: Uint32Array | number[],
      camera: CameraUniforms
    ) {
      const { screen } = projectVertices(positions, camera);
      const triangles = scene.items.filter((item) => item.kind === 'face' && item.hidden);
      expect(triangles.length).toBe(indices.length / 3);
      triangles.forEach((item, t) => {
        if (item.kind !== 'face') return;
        item.rings[0]!.forEach((point, k) => {
          const [x, y] = toDevice(frame, point);
          const v = indices[3 * t + k]!;
          expect(Math.abs(x! - screen[2 * v]!)).toBeLessThan(1e-3);
          expect(Math.abs(y! - screen[2 * v + 1]!)).toBeLessThan(1e-3);
        });
      });
    }

    it('asks the worker whether it can draw only while 3D, and picks the drawer by its answer', () => {
      const { result, rerender } = render({ view: view('s0', 'flat'), flat: flatPaper });
      expect(gpu.asked.every((probe) => !probe)).toBe(true);
      rerender({ view: view('s1', '3d'), flat: null });
      expect(gpu.asked.at(-1)).toBe(true);
      expect(result.current!.layer!.drawer).toBe('gpu');
      gpu.support = null;
      rerender({ view: view('s1', '3d'), flat: null });
      expect(result.current!.layer!.drawer).toBeNull();
      gpu.support = false;
      rerender({ view: view('s1', '3d'), flat: null });
      expect(result.current!.layer!.drawer).toBe('cpu');
      // A mesh the worker could not load, though it said it could: the pane draws it.
      gpu.support = true;
      rerender({ view: view('s1', '3d'), flat: null });
      expect(result.current!.layer!.drawer).toBe('gpu');
      act(() => result.current!.layer!.failed());
      expect(result.current!.layer!.drawer).toBe('cpu');
    });

    it('holds the worker the probe starts while 3D, so the runtime draws in it rather than starting another', () => {
      const { rerender } = render({ view: view('s0', 'flat'), flat: flatPaper });
      // Flat folding never starts the simulator's worker.
      expect(workers.taken).toBe(0);
      // Into 3D, the probe still out: held, so the probe letting go of its worker does not end it.
      gpu.support = null;
      rerender({ view: view('s1', '3d'), flat: null });
      expect(workers.held).toBe(1);
      // The answer is yes: the same hold carries on under the runtime.
      gpu.support = true;
      rerender({ view: view('s1', '3d'), flat: null });
      expect([workers.held, workers.taken]).toEqual([1, 1]);
      // Drawn on the pane's own canvas: there is no worker to keep.
      gpu.support = false;
      rerender({ view: view('s1', '3d'), flat: null });
      expect(workers.held).toBe(0);
      // Back to the GPU, then flat: let go.
      gpu.support = true;
      rerender({ view: view('s1', '3d'), flat: null });
      expect(workers.held).toBe(1);
      rerender({ view: view('s2', 'flat'), flat: flatPaper });
      expect(workers.held).toBe(0);
    });

    it('paints a 3D state on the pane’s own canvas where the worker cannot, at the GPU path’s camera and geometry', async () => {
      const state = realState('hinge_90');
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0.1 });
      const frame = frameAt(400, 300);
      const { result, rerender } = render({ view: state.view, flat: null });
      const setCamera = vi.fn();
      act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
      act(() => result.current!.layer!.onFrame(frame));
      // The camera the GPU path asks the worker for is the one rebuilt here.
      const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
      const asked = drawnCamera(
        {
          view: orbitView,
          center: state.rest.center,
          radius: state.rest.radius,
          width,
          height,
          principal,
        },
        width,
        height
      );
      const camera = gpuCamera(state.rest, frame);
      expect(camera).toEqual(asked);
      // No GPU: the same state is the core's vector scene, in user space, which the pane paints.
      gpu.support = false;
      rerender({ view: state.view, flat: null });
      const layer = result.current!.layer!;
      expect(layer.drawer).toBe('cpu');
      const shown = layer.cpu.shown();
      expect(shown?.scene).not.toBeNull();
      expectSameGeometry(
        shown!.scene!,
        frame,
        state.rest.positions,
        state.rest.topology.faceIndices,
        camera
      );
      // A pan or a zoom moves user space with the picture: nothing is rebuilt, and it lands where the GPU would draw it.
      const panned = frameAt(310, 420);
      act(() => layer.onFrame(panned));
      expect(layer.cpu.shown()).toBe(shown);
      expectSameGeometry(
        shown!.scene!,
        panned,
        state.rest.positions,
        state.rest.topology.faceIndices,
        gpuCamera(state.rest, panned)
      );
      // An orbit is a new picture: at once, or at the next frame when one was built less than a frame ago.
      act(() => {
        result.current!.verbs!.topView();
      });
      await nextFrame();
      expect(layer.cpu.shown()).not.toBe(shown);
      expectSameGeometry(
        layer.cpu.shown()!.scene!,
        panned,
        state.rest.positions,
        state.rest.topology.faceIndices,
        gpuCamera(state.rest, panned)
      );
    });

    it('draws a model turned over on the pane’s own canvas about its turned home camera, though the kept orbit’s angles are the same', async () => {
      // Reduced motion: the turn lands at once, so only the home camera's orient tells the two pictures apart.
      const state = realState('hinge_90');
      gpu.support = false;
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0.1 });
      const frame = frameAt(400, 300);
      const { result, rerender } = render({ view: state.view, flat: null });
      act(() => result.current!.layer!.onFrame(frame));
      await nextFrame();
      const before = result.current!.layer!.cpu.shown();
      expect(before?.scene).not.toBeNull();
      const flippedHome = foldHomeRotation({ flipped: true, rotation: 0 });
      const turned: FoldStateView = {
        ...state.view,
        cursorId: 's5',
        shown: { cursor: 's5', preview: null, report: null },
        summary: { ...summary(true), view: { flipped: true, rotation: 0 } },
      };
      rerender({ view: turned, flat: null });
      await nextFrame();
      expect(foldOrbitOf('fold-test')).toEqual({ yaw: 0.6, pitch: -0.5, roll: 0.1 });
      const after = result.current!.layer!.cpu.shown();
      expect(after).not.toBe(before);
      expectSameGeometry(
        after!.scene!,
        frame,
        state.rest.positions,
        state.rest.topology.faceIndices,
        gpuCamera(state.rest, frame, flippedHome)
      );
    });

    it('builds the main-thread picture at most once a frame while a drag turns the model, at the newest orbit', async () => {
      const state = realState('hinge_90');
      gpu.support = false;
      const frame = frameAt(400, 300);
      const { result } = render({ view: state.view, flat: null });
      const layer = result.current!.layer!;
      act(() => layer.onFrame(frame));
      await nextFrame();
      let builds = 0;
      const stop = layer.cpu.subscribe(() => (builds += 1));
      const orbit = result.current!.orbit()!;
      act(() => {
        orbit.down(at(100, 100));
        for (let step = 1; step <= 12; step += 1) orbit.move(at(100 + 9 * step, 100 + 4 * step));
      });
      // Twelve moves in one task: one build, then one at the next frame.
      expect(builds).toBeLessThanOrEqual(1);
      await nextFrame();
      expect(builds).toBeLessThanOrEqual(2);
      act(() => {
        orbit.up(at(208, 148));
      });
      stop();
      expectSameGeometry(
        layer.cpu.shown()!.scene!,
        frame,
        state.rest.positions,
        state.rest.topology.faceIndices,
        gpuCamera(state.rest, frame)
      );
    });

    it('settles the picks’ frame on the pane’s own picture where the worker cannot draw: at its camera, not on pan or zoom, anew once a drag lets go', async () => {
      const state = realState('hinge_90');
      gpu.support = false;
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0.1 });
      const fills: SpatialFaceFills = [{ faces: [0], color: [0, 0, 0], mix: 0.35 }];
      const settled = vi.fn();
      const { result } = render({
        view: state.view,
        flat: null,
        onSettled: settled,
        faceFills: fills,
      });
      const layer = () => result.current!.layer!;
      expect(layer().drawer).toBe('cpu');
      // Nothing drawn yet: no settled frame, and no fills over a picture the picks cannot read.
      expect(result.current!.settled).toBeNull();
      expect(layer().fills).toBeNull();
      const frame = frameAt(400, 300);
      act(() => layer().onFrame(frame));
      expect(settled).toHaveBeenCalledTimes(1);
      expect(result.current!.settled!.camera).toEqual(gpuCamera(state.rest, frame));
      expect(result.current!.settled!.mesh).toBe(state.rest);
      expect(result.current!.turning).toBe(false);
      expect(layer().fills).toBe(fills);
      // A pan or a zoom moves the picture with the pane: the frame the picks were placed at holds.
      const panned = frameAt(310, 420);
      act(() => layer().onFrame(panned));
      expect(settled).toHaveBeenCalledTimes(1);
      // A drag: the overlays hide while it turns the model, and the frame it leaves settles when it lets go.
      const orbit = result.current!.orbit()!;
      act(() => {
        orbit.down(at(100, 100));
        orbit.move(at(180, 140));
      });
      expect(result.current!.turning).toBe(true);
      expect(settled).toHaveBeenCalledTimes(1);
      // The fills are on the picture, not over it: they stay while it turns.
      expect(layer().fills).toBe(fills);
      act(() => {
        orbit.up(at(180, 140));
      });
      await nextFrame();
      expect(result.current!.turning).toBe(false);
      expect(settled).toHaveBeenCalledTimes(2);
      expect(result.current!.settled!.camera).toEqual(gpuCamera(state.rest, panned));
    });

    it('cuts the pane’s own picture where the tool’s tint is clipped, at every orbit a drag draws it at: the tint turns with the model', async () => {
      const state = realState('hinge_90');
      gpu.support = false;
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0.1 });
      const faceCount = state.rest.spatial!.ranges.length;
      // A fold's moving side, cut at its line: the plane x = 0 at rest, through the model's centre.
      const tint = {
        faces: Array.from({ length: faceCount }, (_, face) => face),
        color: [0, 0, 1] as const,
        mix: 0.3,
        clip: [1, 0, 0, 0] as const,
      };
      const { result, rerender } = render({ view: state.view, flat: null, faceFills: [tint] });
      const layer = () => result.current!.layer!;
      const frame = frameAt(400, 300);
      act(() => layer().onFrame(frame));
      await nextFrame();
      const clippedOf = (scene: PaperScene) =>
        scene.items.filter((item) => item.kind === 'face' && item.clipped === true);
      /** The picture the builder makes at the camera the pane has now, cut at `planes`. */
      const expected = (planes: readonly (readonly number[] | undefined)[]) =>
        foldPlacedCpuScene(
          state.rest,
          state.render,
          gpuCamera(state.rest, frame),
          frame.userView,
          DEFAULT_PAPER_STYLE,
          {
            rest: state.rest.positions,
            planes: planes as readonly [number, number, number, number][],
          }
        );
      const planes = Array.from({ length: faceCount }, () => tint.clip);
      const first = layer().cpu.shown()!.scene!;
      expect(clippedOf(first).length).toBeGreaterThan(0);
      expect(first.items.some((item) => item.kind === 'face' && !item.clipped)).toBe(true);
      expect(clippedOf(first)).toEqual(clippedOf(expected(planes)));
      // A drag turns the model: the picture drawn on the way is cut too, its clipped pieces where the model now puts them.
      const orbit = result.current!.orbit()!;
      act(() => {
        orbit.down(at(100, 100));
        orbit.move(at(180, 140));
      });
      await nextFrame();
      expect(result.current!.orbiting).toBe(true);
      const turned = layer().cpu.shown()!.scene!;
      expect(turned).not.toBe(first);
      expect(clippedOf(turned).length).toBeGreaterThan(0);
      expect(clippedOf(turned)).toEqual(clippedOf(expected(planes)));
      expect(clippedOf(turned)).not.toEqual(clippedOf(first));
      act(() => {
        orbit.up(at(180, 140));
      });
      await nextFrame();
      // A new colour on the same cut (the flap under the pointer) is ink only: no new picture. A cut elsewhere is one.
      const shown = layer().cpu.shown();
      rerender({ view: state.view, flat: null, faceFills: [{ ...tint, color: [1, 0, 0] }] });
      await nextFrame();
      expect(layer().cpu.shown()).toBe(shown);
      const moved = { ...tint, clip: [1, 0, 0, 0.05] as const };
      rerender({ view: state.view, flat: null, faceFills: [moved] });
      await nextFrame();
      expect(layer().cpu.shown()).not.toBe(shown);
      expect(clippedOf(layer().cpu.shown()!.scene!)).toEqual(
        clippedOf(expected(planes.map(() => moved.clip)))
      );
    });

    it('spreads a 3D state’s layers as the step says: the rest mesh, then the spread mesh when its solve lands, posed by a uniform (D17)', () => {
      const state = realState('hinge_90');
      const solution: SpatialSpreadSolution = {
        version: 'spatial-vector-v1',
        status: 'Solved',
        constraint_residual: 0,
        mean_gap: 0.1,
        max_order_violation: 0,
        displacements: state.prepared.source.positions.map((_, i) => [
          0.01 * (i % 5),
          -0.02 * (i % 3),
          0.015,
        ]),
      };
      const spreadMesh = spatialBaseMesh(
        state.render,
        state.view.placedScene!.spatial.aux_lines,
        solution
      );
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0 });
      const { result, rerender } = render({ view: state.view, flat: null, spread: 0 });
      expect(result.current!.layer!.mesh).toBe(state.rest);
      expect(result.current!.layer!.settings.displacementScale).toBe(0);
      expect(result.current!.spreadStatus).toBe('idle');
      expect(solve.asked.at(-1)).toBe(false);
      // Spread on: the rest mesh is drawn while the solve is on its way.
      rerender({ view: state.view, flat: null, spread: 1.2 });
      expect(solve.asked.at(-1)).toBe(true);
      expect(result.current!.layer!.mesh).toBe(state.rest);
      expect(result.current!.layer!.settings.displacementScale).toBe(0);
      expect(result.current!.spreadStatus).toBe('preparing');
      // The solve lands: the spread mesh, vertex for vertex the rest mesh at 0, posed by the uniform.
      solve.mesh = spreadMesh;
      rerender({ view: state.view, flat: null, spread: 1.2 });
      expect(result.current!.layer!.mesh).toBe(spreadMesh);
      expect([...spreadMesh.positions].every((v, i) => v === state.rest.positions[i])).toBe(true);
      expect(result.current!.layer!.settings.displacementScale).toBe(1.2);
      expect(result.current!.spreadStatus).toBe('ready');
      // Off again: the same mesh posed at 0, so nothing is uploaded again.
      rerender({ view: state.view, flat: null, spread: 0 });
      expect(result.current!.layer!.mesh).toBe(spreadMesh);
      expect(result.current!.layer!.settings.displacementScale).toBe(0);
      expect(result.current!.spreadStatus).toBe('idle');
      // The main-thread picture draws the paper where the uniform puts it.
      gpu.support = false;
      rerender({ view: state.view, flat: null, spread: 1.2 });
      const frame = frameAt(400, 300);
      act(() => result.current!.layer!.onFrame(frame));
      const posed = Float32Array.from(
        spreadMesh.positions,
        (v, i) => v + 1.2 * spreadMesh.displacement![i]!
      );
      expectSameGeometry(
        result.current!.layer!.cpu.shown()!.scene!,
        frame,
        posed,
        spreadMesh.topology.faceIndices,
        gpuCamera(spreadMesh, frame)
      );
    });

    it('settles the picks’ frame on the mesh as it is drawn: the spread mesh posed at the spread drawn, anew when the spread moves it', () => {
      const state = realState('hinge_90');
      const spreadMesh = spatialBaseMesh(state.render, state.view.placedScene!.spatial.aux_lines, {
        version: 'spatial-vector-v1',
        status: 'Solved',
        constraint_residual: 0,
        mean_gap: 0.1,
        max_order_violation: 0,
        displacements: state.prepared.source.positions.map((_, i) => [
          0.01 * (i % 5),
          -0.02 * (i % 3),
          0.015,
        ]),
      });
      solve.mesh = spreadMesh;
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0 });
      const settled = vi.fn();
      const { result, rerender } = render({
        view: state.view,
        flat: null,
        spread: 1.2,
        onSettled: settled,
      });
      const frame = frameAt(400, 300);
      const setCamera = vi.fn();
      act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
      act(() => result.current!.layer!.onFrame(frame));
      // The worker's frame at the camera last asked for.
      const paintAsked = () => {
        const layer = result.current!.layer!;
        (layer.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = paperCanvas();
        const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
        const camera = drawnCamera(
          {
            view: orbitView,
            center: spreadMesh.center,
            radius: spreadMesh.radius,
            width,
            height,
            principal,
          },
          width,
          height
        );
        act(() =>
          layer.paint({ width, height, close: () => undefined } as unknown as ImageBitmap, camera)
        );
      };
      paintAsked();
      expect(result.current!.layer!.mesh).toBe(spreadMesh);
      const posed = Float32Array.from(
        spreadMesh.positions,
        (v, i) => v + 1.2 * spreadMesh.displacement![i]!
      );
      expect(result.current!.settled!.mesh.positions).toEqual(posed);
      expect(result.current!.settled!.built).toBe(meshes.built);
      // Spread layers off: the same mesh, at rest, settles anew at the same camera.
      const before = settled.mock.calls.length;
      rerender({ view: state.view, flat: null, spread: 0, onSettled: settled });
      paintAsked();
      expect(settled.mock.calls.length).toBe(before + 1);
      expect(result.current!.settled!.mesh).toBe(spreadMesh);
    });

    it('lays the picks’ face fills over the spread mesh too: the state’s own faces, vertex for vertex', () => {
      const state = realState('hinge_90');
      solve.mesh = spatialBaseMesh(state.render, state.view.placedScene!.spatial.aux_lines, {
        version: 'spatial-vector-v1',
        status: 'Solved',
        constraint_residual: 0,
        mean_gap: 0.1,
        max_order_violation: 0,
        displacements: state.prepared.source.positions.map(() => [0, 0, 0.01]),
      });
      const fills: SpatialFaceFills = [{ faces: [1], color: [0, 0, 0], mix: 0.35 }];
      const { result } = render({ view: state.view, flat: null, spread: 1, faceFills: fills });
      const setCamera = vi.fn();
      act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
      act(() => result.current!.layer!.onFrame(frameAt(400, 300)));
      const layer = result.current!.layer!;
      expect(layer.mesh).toBe(solve.mesh);
      (layer.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = paperCanvas();
      const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
      const camera = drawnCamera(
        {
          view: orbitView,
          center: layer.mesh.center,
          radius: layer.mesh.radius,
          width,
          height,
          principal,
        },
        width,
        height
      );
      act(() =>
        layer.paint({ width, height, close: () => undefined } as unknown as ImageBitmap, camera)
      );
      expect(result.current!.settled).not.toBeNull();
      expect(result.current!.layer!.fills).toBe(fills);
    });

    it('lays the picks’ face fills over the skins fallback once its frame settles, as over the material mesh', () => {
      const state = realState('hinge_90', 'skins');
      const fills: SpatialFaceFills = [{ faces: [1], color: [0, 0, 0], mix: 0.35 }];
      const { result } = render({ view: state.view, flat: null, faceFills: fills });
      const setCamera = vi.fn();
      act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
      act(() => result.current!.layer!.onFrame(frameAt(400, 300)));
      const layer = result.current!.layer!;
      expect(layer.mesh).toBe(state.skins);
      // No fills over a picture the picks cannot read yet.
      expect(layer.fills).toBeNull();
      (layer.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = paperCanvas();
      const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
      const camera = drawnCamera(
        {
          view: orbitView,
          center: layer.mesh.center,
          radius: layer.mesh.radius,
          width,
          height,
          principal,
        },
        width,
        height
      );
      act(() =>
        layer.paint({ width, height, close: () => undefined } as unknown as ImageBitmap, camera)
      );
      expect(result.current!.settled).not.toBeNull();
      // The runtime tints the skins by these faces (`skinsFaceFills.ts`), which the skins mesh's runs name.
      expect(result.current!.layer!.fills).toBe(fills);
      expect([...state.skins.faceRuns!.face]).toContain(1);
    });

    it('says a 3D state the skins fallback draws cannot spread, and asks for no solve', () => {
      const state = realState('hinge_90', 'skins');
      const { result } = render({ view: state.view, flat: null, spread: 1 });
      expect(result.current!.spreadStatus).toBe('unavailable');
      expect(result.current!.layer!.mesh).toBe(state.skins);
      expect(solve.asked.every((asked) => !asked)).toBe(true);
    });

    it('turns the model over in about a quarter second, from the picture on screen to the orbit kept relative to the home camera', async () => {
      const kept = { yaw: 0.7, pitch: -0.6, roll: 0 };
      setFoldOrbit('fold-test', kept);
      const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
      const setCamera = vi.fn();
      act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
      act(() => result.current!.layer!.onFrame(FRAME));
      const [before, width, height, principalBefore] = setCamera.mock.calls.at(-1)!;
      window.matchMedia = ((query: string) => ({
        matches: false,
        media: query,
      })) as unknown as typeof window.matchMedia;
      const turned: FoldStateView = {
        ...view('s5', '3d'),
        summary: { ...summary(true), view: { flipped: true, rotation: 0 } },
      };
      const calls = setCamera.mock.calls.length;
      rerender({ view: turned, flat: null });
      // The first frame of the turn shows the model as it was: the same rotation on screen, the pivot where it was.
      const [start, , , principalStart] = setCamera.mock.calls[calls]!;
      const rotationOf = (v: typeof before) =>
        cameraUniforms(v, [0, 0, 0], 260, width, height).rotation;
      rotationOf(start).forEach((value, i) => expect(value).toBeCloseTo(rotationOf(before)[i]!, 9));
      expect(principalStart[0]).toBeCloseTo(principalBefore[0], 9);
      expect(principalStart[1]).toBeCloseTo(principalBefore[1], 9);
      // The kept orbit is not overwritten by the camera turning on its own.
      expect(foldOrbitOf('fold-test')).toEqual(kept);
      await act(() => new Promise((done) => setTimeout(done, 400)));
      const [end] = setCamera.mock.calls.at(-1)!;
      expect(end.yaw).toBeCloseTo(kept.yaw, 9);
      expect(end.pitch).toBeCloseTo(kept.pitch, 9);
      expect(foldOrbitOf('fold-test')).toEqual(kept);
      // Turned over: the same orbit about the turned-over home camera, so the model is seen from its other side.
      const turnedOrient = foldHomeOrient(foldHomeRotation({ flipped: true, rotation: 0 }), KERNEL);
      (end.orient as number[]).forEach((value, i) =>
        expect(value).toBeCloseTo(turnedOrient[i]!, 12)
      );
      const moved = rotationOf(end).some(
        (value, i) => Math.abs(value - rotationOf(before)[i]!) > 0.1
      );
      expect(moved).toBe(true);
      // One turn about one axis: frame by frame the camera goes no further round than the half turn
      // from the first picture to the last, where easing yaw, pitch and roll apart swings about a quarter further.
      const between = (a: readonly number[], b: readonly number[]) =>
        Math.acos(Math.min(1, Math.max(-1, (a.reduce((sum, v, i) => sum + v * b[i]!, 0) - 1) / 2)));
      const frames = setCamera.mock.calls.slice(calls).map(([orbitView]) => rotationOf(orbitView));
      expect(frames.length).toBeGreaterThanOrEqual(4);
      const travelled = frames
        .slice(1)
        .reduce((sum, rotation, i) => sum + between(frames[i]!, rotation), 0);
      const direct = between(frames[0]!, frames.at(-1)!);
      expect(direct).toBeCloseTo(Math.PI, 4);
      expect(travelled).toBeLessThan(direct + 1e-3);
      // Up is still up: the turned model lands unrolled, and a drag turns it about its table as before.
      expect(end.roll).toBe(0);
      const orbit = result.current!.orbit()!;
      act(() => {
        orbit.down(at(300, 300));
        orbit.move(at(420, 340));
        orbit.move(at(500, 900));
        orbit.up(at(500, 900));
      });
      const dragged = foldOrbitOf('fold-test')!;
      expect(dragged.roll).toBe(0);
      expect(dragged.yaw).toBeCloseTo(kept.yaw - 200 * 0.01, 9);
      expect(dragged.pitch).toBe(0);
    });

    it('hides the picks’ overlays while Turn over turns the model, and settles their frame on the turned model when it lands', async () => {
      setFoldOrbit('fold-test', { yaw: 0.7, pitch: -0.6, roll: 0 });
      const settled = vi.fn();
      const { result, rerender } = render({
        view: view('s1', '3d'),
        flat: null,
        onSettled: settled,
      });
      const setCamera = vi.fn();
      act(() => result.current!.layer!.attach({ setCamera, invalidate: () => undefined }));
      act(() => result.current!.layer!.onFrame(FRAME));
      // The worker's frame at the camera last asked for.
      const paintAsked = () => {
        const layer = result.current!.layer!;
        (layer.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = paperCanvas();
        const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
        act(() =>
          layer.paint(
            { width, height, close: () => undefined } as unknown as ImageBitmap,
            cameraUniforms(orbitView, [0, 0, 0], 260, width, height, principal)
          )
        );
        return orbitView as OrbitView;
      };
      paintAsked();
      expect(settled).toHaveBeenCalledTimes(1);
      window.matchMedia = ((query: string) => ({
        matches: false,
        media: query,
      })) as unknown as typeof window.matchMedia;
      const turned: FoldStateView = {
        ...view('s5', '3d'),
        summary: { ...summary(true), view: { flipped: true, rotation: 0 } },
      };
      rerender({ view: turned, flat: null, onSettled: settled });
      // Part way round: the overlays placed on the last frame hide, and nothing settles.
      await act(() => new Promise((done) => setTimeout(done, 110)));
      paintAsked();
      expect(result.current!.turning).toBe(true);
      expect(settled).toHaveBeenCalledTimes(1);
      // Landed at the orbit kept about the turned home camera: the frame settles there, the overlays back.
      await act(() => new Promise((done) => setTimeout(done, 400)));
      const end = paintAsked();
      expect(result.current!.turning).toBe(false);
      expect(settled).toHaveBeenCalledTimes(2);
      expect(result.current!.settled!.camera.rotation).toEqual(
        cameraUniforms(end, [0, 0, 0], 260, 800, 600).rotation
      );
    });

    it('faces the paper as it is drawn, spread included: a point only the spread paper covers', async () => {
      const state = realState('hinge_90');
      // Every vertex moved the same way, far enough that the spread paper covers points the paper at rest does not:
      // most of the mesh's radius, in the mesh's units (a solve's displacement is in the source's).
      const solved = (shift: number) =>
        spatialBaseMesh(state.render, state.view.placedScene!.spatial.aux_lines, {
          version: 'spatial-vector-v1',
          status: 'Solved',
          constraint_residual: 0,
          mean_gap: 0.1,
          max_order_violation: 0,
          displacements: state.prepared.source.positions.map(() => [shift, 0, 0]),
        });
      const spreadMesh = solved((0.8 * state.rest.radius) / solved(1).displacement![0]!);
      solve.mesh = spreadMesh;
      gpu.support = false;
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0 });
      const { result } = render({ view: state.view, flat: null, spread: 1 });
      const layer = result.current!.layer!;
      expect(layer.mesh).toBe(spreadMesh);
      const frame = frameAt(400, 300);
      act(() => layer.onFrame(frame));
      const camera = gpuCamera(spreadMesh, frame);
      const posed = {
        ...spreadMesh,
        positions: Float32Array.from(
          spreadMesh.positions,
          (v, i) => v + spreadMesh.displacement![i]!
        ),
      };
      // The pane's canvas, 400 × 300 CSS px over the 800 × 600 device px frame.
      const surface = document.createElement('canvas');
      surface.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 300,
        right: 400,
        bottom: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      act(() => result.current!.onCanvas(surface));
      let hit: { face: number } | null = null;
      let client = { x: 0, y: 0 };
      for (let y = 5; y < 600 && !hit; y += 10) {
        for (let x = 5; x < 800 && !hit; x += 10) {
          const drawn = pickSpatialMesh(posed, camera, [x, y]);
          if (drawn && !pickSpatialMesh(spreadMesh, camera, [x, y])) {
            hit = drawn;
            client = { x: x / 2, y: y / 2 };
          }
        }
      }
      expect(hit).not.toBeNull();
      surface.dispatchEvent(
        new MouseEvent('pointermove', { clientX: client.x, clientY: client.y })
      );
      let faced = false;
      act(() => {
        faced = result.current!.verbs!.facePaper('pointer');
      });
      expect(faced).toBe(true);
      await nextFrame();
      const n = state.render.face_normals;
      const normal = applyMat3(
        IDENTITY,
        kernelDirectionToModel(KERNEL, [
          n[hit!.face * 3]!,
          n[hit!.face * 3 + 1]!,
          n[hit!.face * 3 + 2]!,
        ])
      );
      expect(Math.abs(dot(foldEyeDirection(foldOrbitOf('fold-test')!), normal))).toBeCloseTo(1, 6);
    });

    it('faces the paper under the pointer on the skins fallback', () => {
      const state = realState('hinge_90', 'skins');
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0 });
      const { result } = render({ view: state.view, flat: null });
      const layer = result.current!.layer!;
      const frame = frameAt(400, 300);
      const setCamera = vi.fn();
      act(() => layer.attach({ setCamera, invalidate: () => undefined }));
      act(() => layer.onFrame(frame));
      const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
      const camera = drawnCamera(
        {
          view: orbitView,
          center: state.skins.center,
          radius: state.skins.radius,
          width,
          height,
          principal,
        },
        width,
        height
      );
      // The frame on screen: the GPU's bitmap and the camera it drew with.
      (layer.canvasRef as { current: HTMLCanvasElement | null }).current = paperCanvas();
      act(() =>
        layer.paint({ width, height, close: () => undefined } as unknown as ImageBitmap, camera)
      );
      // The pane's canvas, 400 × 300 CSS px over the 800 × 600 device px frame, and a pointer over paper on it.
      const surface = document.createElement('canvas');
      surface.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 300,
        right: 400,
        bottom: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      act(() => result.current!.onCanvas(surface));
      let hit: { face: number } | null = null;
      let client = { x: 0, y: 0 };
      for (let y = 5; y < 600 && !hit; y += 10) {
        for (let x = 5; x < 800 && !hit; x += 10) {
          hit = pickSkinsMesh(state.skins, camera, [x, y]);
          client = { x: x / 2, y: y / 2 };
        }
      }
      expect(hit).not.toBeNull();
      surface.dispatchEvent(
        new MouseEvent('pointermove', { clientX: client.x, clientY: client.y })
      );
      let faced = false;
      act(() => {
        faced = result.current!.verbs!.facePaper('pointer');
      });
      expect(faced).toBe(true);
      const n = state.render.face_normals;
      const normal = applyMat3(
        IDENTITY,
        kernelDirectionToModel(KERNEL, [
          n[hit!.face * 3]!,
          n[hit!.face * 3 + 1]!,
          n[hit!.face * 3 + 2]!,
        ])
      );
      const eye = foldEyeDirection(foldOrbitOf('fold-test')!);
      expect(Math.abs(dot(eye, normal))).toBeCloseTo(1, 6);
      // Face on, with up still up: nothing rolled, the eye inside the turntable's bounds.
      expect(foldOrbitOf('fold-test')!.roll).toBe(0);
      expect(foldOrbitOf('fold-test')!.pitch).toBeLessThanOrEqual(0);
      expect(foldOrbitOf('fold-test')!.pitch).toBeGreaterThanOrEqual(-Math.PI);
    });

    it('from a menu, faces the paper in the middle of the view, wherever the pointer last left the picture', () => {
      const state = realState('hinge_90', 'skins');
      setFoldOrbit('fold-test', { yaw: 0.6, pitch: -0.5, roll: 0 });
      const { result } = render({ view: state.view, flat: null });
      const layer = result.current!.layer!;
      // The model drawn about the middle of the frame, as Fit leaves it.
      const frame = frameAt(110, 510);
      const setCamera = vi.fn();
      act(() => layer.attach({ setCamera, invalidate: () => undefined }));
      act(() => layer.onFrame(frame));
      const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
      const camera = drawnCamera(
        {
          view: orbitView,
          center: state.skins.center,
          radius: state.skins.radius,
          width,
          height,
          principal,
        },
        width,
        height
      );
      (layer.canvasRef as { current: HTMLCanvasElement | null }).current = paperCanvas();
      act(() =>
        layer.paint({ width, height, close: () => undefined } as unknown as ImageBitmap, camera)
      );
      // The pane's canvas, 400 × 300 CSS px over the 800 × 600 device px frame.
      const surface = document.createElement('canvas');
      surface.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 300,
        right: 400,
        bottom: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      act(() => result.current!.onCanvas(surface));
      // The paper in the middle of the view, and table with none on its way to the bar.
      const middle = pickSkinsMesh(state.skins, camera, [400, 300]);
      expect(middle).not.toBeNull();
      let table: { x: number; y: number } | null = null;
      for (let y = 595; y > 300 && !table; y -= 10) {
        for (let x = 5; x < 800 && !table; x += 10) {
          if (!pickSkinsMesh(state.skins, camera, [x, y])) table = { x: x / 2, y: y / 2 };
        }
      }
      expect(table).not.toBeNull();
      surface.dispatchEvent(
        new MouseEvent('pointermove', { clientX: table!.x, clientY: table!.y })
      );
      const before = foldOrbitOf('fold-test')!;
      // The key there: no paper under the pointer, nothing to face.
      act(() => {
        expect(result.current!.verbs!.facePaper('pointer')).toBe(false);
      });
      expect(foldOrbitOf('fold-test')).toEqual(before);
      // A menu's row: the paper in the middle of the view.
      act(() => {
        expect(result.current!.verbs!.facePaper('middle')).toBe(true);
      });
      const n = state.render.face_normals;
      const normal = applyMat3(
        IDENTITY,
        kernelDirectionToModel(KERNEL, [
          n[middle!.face * 3]!,
          n[middle!.face * 3 + 1]!,
          n[middle!.face * 3 + 2]!,
        ])
      );
      expect(Math.abs(dot(foldEyeDirection(foldOrbitOf('fold-test')!), normal))).toBeCloseTo(1, 6);
    });

    it('faces a standing face square on, the table’s normal straight up the screen', () => {
      const state = realState('hinge_90', 'skins');
      // From the standing face's own side, where the table half does not hide it: it hangs below the table's edge.
      setFoldOrbit('fold-test', { yaw: -2.3, pitch: -0.6, roll: 0 });
      const { result } = render({ view: state.view, flat: null });
      const layer = result.current!.layer!;
      const frame = frameAt(400, 300);
      const setCamera = vi.fn();
      act(() => layer.attach({ setCamera, invalidate: () => undefined }));
      act(() => layer.onFrame(frame));
      const [orbitView, width, height, principal] = setCamera.mock.calls.at(-1)!;
      const camera = drawnCamera(
        {
          view: orbitView,
          center: state.skins.center,
          radius: state.skins.radius,
          width,
          height,
          principal,
        },
        width,
        height
      );
      (layer.canvasRef as { current: HTMLCanvasElement | null }).current = paperCanvas();
      act(() =>
        layer.paint({ width, height, close: () => undefined } as unknown as ImageBitmap, camera)
      );
      const surface = document.createElement('canvas');
      surface.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 300,
        right: 400,
        bottom: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      act(() => result.current!.onCanvas(surface));
      // A point on the standing face (the render's face 1), its front across the table.
      const n = state.render.face_normals;
      const standing = applyMat3(IDENTITY, kernelDirectionToModel(KERNEL, [n[3]!, n[4]!, n[5]!]));
      expect(Math.abs(standing[2])).toBeLessThan(1e-9);
      let client: { x: number; y: number } | null = null;
      for (let y = 5; y < 600 && !client; y += 5) {
        for (let x = 5; x < 800 && !client; x += 5) {
          if (pickSkinsMesh(state.skins, camera, [x, y])?.face === 1)
            client = { x: x / 2, y: y / 2 };
        }
      }
      expect(client).not.toBeNull();
      surface.dispatchEvent(
        new MouseEvent('pointermove', { clientX: client!.x, clientY: client!.y })
      );
      act(() => {
        expect(result.current!.verbs!.facePaper('pointer')).toBe(true);
      });
      const faced = foldOrbitOf('fold-test')!;
      // Square on to the standing face: the eye level with the table, looking along its normal.
      expect(Math.abs(dot(foldEyeDirection(faced), standing))).toBeCloseTo(1, 9);
      expect(faced.pitch).toBeCloseTo(-Math.PI / 2, 9);
      expect(faced.roll).toBe(0);
    });

    describe('the floor (fold-3d-hold-still.md L31–L34)', () => {
      /** From the side where hinge_90's standing face hangs below the table's edge: its floor is under that edge. */
      const BELOW_THE_EDGE = { yaw: -2.3, pitch: -0.6, roll: 0 };
      /** The room a camera asked with `view` is turned in: its orbit's angles, the 2D camera's roll included. */
      const roomOf = (v: OrbitView) => foldOrbitRotation(foldOrbitAnglesOfView(v));
      /** A frame of the worker's, painted at `camera`. */
      const bitmapOf = (camera: CameraUniforms) =>
        ({
          width: camera.width,
          height: camera.height,
          close: () => undefined,
        }) as unknown as ImageBitmap;
      /**
       * The floor a frame shows lies under the paper it shows (L32): the paper's lowest point in `room`, as
       * `camera` draws it, is on the floor. The square's point under it — (0, 0) at the room's −x and +y,
       * 1.6 radii either side of the pivot (`FoldFloorPlacement`) — is drawn where that vertex is drawn.
       */
      function expectFloorUnderPaper(
        floor: FoldFloorPlacement | null,
        positions: Float32Array,
        camera: CameraUniforms,
        room: Mat3
      ) {
        expect(floor).not.toBeNull();
        const back = transposeMat3(room);
        let lowest: { view: [number, number, number]; room: Vec3 } | null = null;
        for (let at = 0; at + 2 < positions.length; at += 3) {
          const inView = toViewSpace(
            positions[at]!,
            positions[at + 1]!,
            positions[at + 2]!,
            camera
          );
          const inRoom = applyMat3(back, inView);
          if (!lowest || inRoom[2] < lowest.room[2]) lowest = { view: inView, room: inRoom };
        }
        const half = (FOLD_FLOOR_EXTENT * camera.camDist) / FOLDED_3D_CAMERA_DISTANCE_FACTOR;
        const [x, y] = applyHomography(
          floor!.homography,
          (lowest!.room[0] + half) / (2 * half),
          (half - lowest!.room[1]) / (2 * half)
        );
        const [vx, vy] = projectViewPoint(lowest!.view, camera);
        expect(Math.abs(x - vx)).toBeLessThan(1e-6);
        expect(Math.abs(y - vy)).toBeLessThan(1e-6);
      }

      it('lies under the paper of each frame painted, at its camera, from what was asked with it: never ahead of the paper, a model turned over included (L31, L32)', () => {
        const state = realState('hinge_90');
        setFoldOrbit('fold-test', BELOW_THE_EDGE);
        const { result, rerender } = render({ view: state.view, flat: null });
        const layer = () => result.current!.layer!;
        const setCamera = vi.fn();
        act(() => layer().attach({ setCamera, invalidate: () => undefined }));
        (layer().canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = paperCanvas();
        const floor = layer().floor;
        let told = 0;
        const stop = floor.subscribe(() => {
          told += 1;
        });
        act(() => layer().onFrame(frameAt(400, 300)));
        // The camera last asked of the worker, as it draws a frame with it, and the room its orbit turns.
        const asked = () => {
          const [v, width, height, principal] = setCamera.mock.calls.at(-1)! as [
            OrbitView,
            number,
            number,
            [number, number],
          ];
          const mesh = state.rest;
          return {
            camera: drawnCamera(
              { view: v, center: mesh.center, radius: mesh.radius, width, height, principal },
              width,
              height
            ),
            room: roomOf(v),
          };
        };
        const paintAt = (camera: CameraUniforms) =>
          act(() => layer().paint(bitmapOf(camera), camera));
        // Asked, not yet painted: no floor before the paper on it.
        const first = asked();
        expect(floor.shown()).toBeNull();
        paintAt(first.camera);
        expectFloorUnderPaper(floor.shown(), state.rest.positions, first.camera, first.room);
        const firstFloor = floor.shown();
        expect(told).toBe(1);
        // A drag asks for the next camera: the floor stays with the frame on screen until that camera's frame
        // is painted, and the first camera's frame, late, leaves it where it is.
        const orbit = result.current!.orbit()!;
        act(() => {
          orbit.down(at(100, 100));
          orbit.move(at(160, 120));
        });
        const second = asked();
        expect(second.room).not.toEqual(first.room);
        expect(floor.shown()).toBe(firstFloor);
        paintAt(first.camera);
        expect(floor.shown()).toBe(firstFloor);
        paintAt(second.camera);
        expectFloorUnderPaper(floor.shown(), state.rest.positions, second.camera, second.room);
        expect(told).toBe(2);
        act(() => {
          orbit.up(at(160, 120));
        });
        // Turned over: the orient the camera carries turns the paper, and so its lowest point.
        rerender({
          view: {
            ...state.view,
            cursorId: 's5',
            shown: { cursor: 's5', preview: null, report: null },
            summary: { ...summary(true), view: { flipped: true, rotation: 0 } },
          },
          flat: null,
        });
        const third = asked();
        paintAt(third.camera);
        expectFloorUnderPaper(floor.shown(), state.rest.positions, third.camera, third.room);
        stop();
      });

      it('lies under the pane’s own picture at the camera that picture was built at, not while a build waits for the next frame (L31)', async () => {
        const state = realState('hinge_90');
        gpu.support = false;
        setFoldOrbit('fold-test', BELOW_THE_EDGE);
        const frame = frameAt(400, 300);
        const { result } = render({ view: state.view, flat: null });
        const layer = result.current!.layer!;
        expect(layer.drawer).toBe('cpu');
        const shownNow = () => ({
          camera: gpuCamera(state.rest, frame),
          room: foldOrbitRotation(foldOrbitOf('fold-test')!),
        });
        const before = shownNow();
        const orbit = result.current!.orbit()!;
        // The first picture is built at once; a drag's, asked within a frame of it, waits for the next frame.
        act(() => {
          layer.onFrame(frame);
          orbit.down(at(100, 100));
          orbit.move(at(160, 120));
        });
        expectFloorUnderPaper(
          layer.floor.shown(),
          state.rest.positions,
          before.camera,
          before.room
        );
        await nextFrame();
        const after = shownNow();
        expect(after.room).not.toEqual(before.room);
        expectFloorUnderPaper(layer.floor.shown(), state.rest.positions, after.camera, after.room);
        act(() => {
          orbit.up(at(160, 120));
        });
      });

      it('lies on the table under a flat state a preview keeps 3D, where the same camera turns its picture; none once the pane is flat (L31)', () => {
        const state = realState('hinge_90');
        setFoldOrbit('fold-test', BELOW_THE_EDGE);
        const frame = frameAt(400, 300);
        const { result, rerender } = render({ view: state.view, flat: null });
        const floor = result.current!.layer!.floor;
        act(() => result.current!.layer!.onFrame(frame));
        const returnOp: FoldReturnOp = {
          kind: 'unfold-to',
          target: null,
          source: { path: 'p', state: 'a', targetState: 'b' },
        };
        rerender({
          view: {
            ...view('s1', 'flat'),
            placed: true,
            shown: { cursor: 's1', preview: { op: returnOp, rebase: null }, report: null },
          },
          flat: flatPaper,
        });
        expect(result.current!.layer).not.toBeNull();
        const placed = floor.shown();
        expect(placed).not.toBeNull();
        // A point of the table, drawn by the flat picture turned (`foldFlatHomography`) and by the floor: one place.
        const pivot = foldMeshPivot(meshes.built as Parameters<typeof foldMeshPivot>[0], IDENTITY);
        const turned = foldFlatHomography(
          frame,
          pivot,
          foldOrbitView(foldOrbitOf('fold-test')!, foldHomeOrient(IDENTITY, KERNEL))
        );
        const half = FOLD_FLOOR_EXTENT * pivot.radius;
        for (const [x, y] of [
          [0, 0],
          [1, 1],
          [0.25, 0.8],
          [0.6, 0.1],
        ] as const) {
          const [qx, qy] = [
            frame.view.origin[0] + x * frame.view.ex[0] + y * frame.view.ey[0],
            frame.view.origin[1] + x * frame.view.ex[1] + y * frame.view.ey[1],
          ];
          const picture = applyHomography(turned, qx, qy);
          const room = [
            pivot.kernelPerUnit * (x - pivot.display[0]),
            pivot.kernelPerUnit * (y - pivot.display[1]),
          ];
          const onFloor = applyHomography(
            placed!.homography,
            (room[0]! + half) / (2 * half),
            (half - room[1]!) / (2 * half)
          );
          expect(Math.abs(onFloor[0] - picture[0])).toBeLessThan(1e-6);
          expect(Math.abs(onFloor[1] - picture[1])).toBeLessThan(1e-6);
        }
        // Back to 2D: the flat picture carries its own ground, and no floor is left for the next 3D state.
        rerender({ view: view('s2', 'flat'), flat: flatPaper });
        expect(result.current!.layer).toBeNull();
        expect(floor.shown()).toBeNull();
      });

      it('lies on the table under the flat picture turning back to 2D, fading out as the eye comes over it, and goes with the turn (L31, L33)', () => {
        // Motion, on the test's clock: the turn back is drawn frame by frame.
        window.matchMedia = ((query: string) => ({
          matches: false,
          media: query,
        })) as unknown as typeof window.matchMedia;
        let now = 0;
        const queued: FrameRequestCallback[] = [];
        vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
          queued.push(callback)
        );
        vi.stubGlobal('cancelAnimationFrame', () => undefined);
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        onTestFinished(() => {
          clock.mockRestore();
          vi.unstubAllGlobals();
        });
        /** The animation frames asked for so far, run at `ms`. */
        const runTo = (ms: number) =>
          act(() => {
            now = ms;
            for (const callback of queued.splice(0)) callback(ms);
          });
        const state = realState('hinge_90');
        setFoldOrbit('fold-test', BELOW_THE_EDGE);
        const frame = frameAt(400, 300);
        const { result, rerender } = render({ view: state.view, flat: null });
        runTo(1000);
        act(() => result.current!.picture.onFrame(frame));
        // While 3D the floor is the 3D layer's.
        expect(result.current!.layer).not.toBeNull();
        expect(result.current!.floor).toBeNull();
        const orbit = foldOrbitOf('fold-test')!;

        rerender({ view: view('s0', 'flat'), flat: flatPaper });
        expect(result.current!.layer).toBeNull();
        const floor = result.current!.floor!;
        expect(floor).not.toBeNull();
        const start = floor.shown();
        // Seen 34° off straight down: the whole floor.
        expect(start?.opacity).toBe(1);
        // A point of the table, drawn by the flat picture turned (`foldFlatHomography`) and by the floor: one place.
        const pivot = foldMeshPivot(meshes.built as Parameters<typeof foldMeshPivot>[0], IDENTITY);
        const turned = foldFlatHomography(
          frame,
          pivot,
          foldOrbitView(orbit, foldHomeOrient(IDENTITY, KERNEL))
        );
        const half = FOLD_FLOOR_EXTENT * pivot.radius;
        for (const [x, y] of [
          [0, 0],
          [1, 1],
          [0.25, 0.8],
        ] as const) {
          const picture = applyHomography(
            turned,
            frame.view.origin[0] + x * frame.view.ex[0] + y * frame.view.ey[0],
            frame.view.origin[1] + x * frame.view.ex[1] + y * frame.view.ey[1]
          );
          const onFloor = applyHomography(
            start!.homography,
            (pivot.kernelPerUnit * (x - pivot.display[0]) + half) / (2 * half),
            (half - pivot.kernelPerUnit * (y - pivot.display[1])) / (2 * half)
          );
          expect(Math.abs(onFloor[0] - picture[0])).toBeLessThan(1e-6);
          expect(Math.abs(onFloor[1] - picture[1])).toBeLessThan(1e-6);
        }

        // The eye comes over the table as the picture turns face on: the floor fades, and is gone before it lies so.
        const opacities = [1];
        for (let ms = 1010; ms < 1250; ms += 10) {
          runTo(ms);
          expect(result.current!.layer).toBeNull();
          expect(result.current!.floor).toBe(floor);
          opacities.push(floor.shown()?.opacity ?? 0);
        }
        for (let k = 1; k < opacities.length; k += 1)
          expect(opacities[k]).toBeLessThanOrEqual(opacities[k - 1]!);
        expect(opacities.some((opacity) => opacity > 0 && opacity < 1)).toBe(true);
        expect(opacities.at(-1)).toBe(0);
        // Face on: the pane is flat, and the floor goes with the turn.
        runTo(1260);
        expect(result.current!.floor).toBeNull();
        expect(floor.shown()).toBeNull();
      });
    });
  });
});
