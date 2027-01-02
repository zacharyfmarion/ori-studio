import { act, useEffect, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraUniforms } from '@treemaker/origami-simulator';
import { endOpenCanvasSessions } from '../../cp-workspace/canvasObjects/canvasSessions';
import { line, sceneOf } from '../../lib/paper/paperScene.fixtures';
import {
  createDiagram,
  type DiagramCpScope,
  type DiagramPicture,
  type DiagramSavedShape,
  type DiagramSimulatedView,
} from '../document/diagramDocument';
import { storedSceneJson } from '../document/diagramFile';
import {
  cpDocumentAsset,
  cpSource,
  cpStep,
  ownedStep,
  scenePicture,
} from '../document/diagramSteps.fixtures';
import { diagramPaperStyle, SIMULATED_FOLD_EDGE_ANGLE } from '../pictures/diagramPaperStyle';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import type { SimulatorFrameView } from '../../simulator/useSimulatorRuntime';
import type { SimulatorShapeRead, SimulatorShapeRestore } from '../../simulator/simulatorSession';
import { encodeSimulatorShapeState, type SimulatorShape } from '../../simulator/simulatorShape';
import type { PaperLight } from '../../lib/paper/paperStyle';
import type { SimulatorOrbitView } from '../../paper3d/orbit/simulatorOrbit';
import type { AppliedStepView } from './applyView';
import { openPoseTurnOf } from './openPoseTurn';
import { poseTurnOrient } from './poseTurn';
import type { UseDiagramSimulatedHandOptions } from './useDiagramSimulatedHand';
import {
  openSimulatorOf,
  simulatedRelightNow,
  simulatedSaveNow,
  useSimulatedOrderSwitch,
  type SimulatedOrderSwitch,
} from './openLinkedPose';
import type { SimulatedSave } from './poseController';
import { SIMULATED_SAMPLES } from './simulatedPoseCarry';
import type { StepFoldedOrder } from './stepFoldedOrder';
import {
  useDiagramSimulatedPose,
  type DiagramSimulatedPose,
  type DiagramSimulatedPoseRender,
} from './useDiagramSimulatedPose';

/**
 * Pose's live simulator against a stand-in runtime and stand-in hands: what
 * it saves as Pose closes, and in what order it asks the worker; what it
 * opens on, held or not, or kept as its picture; which stored poses the view
 * follows; Refresh while it is open; another step's view given it; what it
 * commits of what the hands do, and when; a turn of Turn Model's; and the
 * finished fold's layer order, as it opens, is switched and is undone.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sim = vi.hoisted(() => ({
  log: [] as string[],
  onFrame: null as ((frame: unknown) => void) | null,
  /** What the load was given to open on. */
  initialShape: undefined as unknown,
  /** The model the runtime is given; null while there is none to load. */
  fold: undefined as unknown,
  /** The model the runtime holds: its `restored` says what the load's shape did. */
  model: null as unknown,
  /** Whether the worker says its solver had settled when a capture is asked. */
  settled: true,
  /** What a capture reads instead of the positions below: `'pulling'` mid-pull. */
  shapeRead: null as string | null,
  tracked: [] as string[],
  /** Whether the hook asked the runtime to stop stepping. */
  paused: undefined as boolean | undefined,
  /** How the camera frames pinned or posed paper. */
  framing: undefined as string | undefined,
  /** Whether each frame that measured the paper is to say so. */
  sendMeasured: undefined as boolean | undefined,
  /** How the step's link stands: `stale` once its creases changed. */
  linkStatus: 'current',
  /** Whether the pattern's aux lines are facets of the simulated paper. */
  auxFacets: false,
  /** Whether an aux line of the step's sheet moved since it was posed. */
  auxMoved: false,
  /** What the hook handed the simulator's keys. */
  shortcuts: null as {
    active: boolean;
    handlers: { tools?: { exitTool: () => boolean } };
  } | null,
}));

/** The stand-in hands: what the pose hook gave them, and what they hold. */
const hands = vi.hoisted(() => ({
  options: null as UseDiagramSimulatedHandOptions | null,
  pulling: false,
  pinned: [] as number[],
  posed: false,
  /** Escape at the tools: whether one was in hand to put away. */
  exitTool: vi.fn(() => false),
  adoptRestored: null as unknown as (restored: { pins: readonly number[]; posed: boolean }) => void,
}));

const SELECT_TOOL = () => {};
vi.mock('./useDiagramSimulatedHand', () => ({
  useDiagramSimulatedHand: (options: UseDiagramSimulatedHandOptions) => {
    hands.options = options;
    return {
      tools: {
        pinned: hands.pinned,
        view: { posed: hands.posed },
        shortcuts: { selectTool: SELECT_TOOL, exitTool: hands.exitTool },
        observeFrame: () => {},
        adoptRestored: hands.adoptRestored,
      },
      actions: {},
      pulling: () => hands.pulling,
    };
  },
}));

vi.mock('../../simulator/useSimulatorRuntime', () => ({
  useSimulatorRuntime: (options: {
    fold: unknown;
    onFrame?: (frame: unknown) => void;
    initialShape?: unknown;
    paused?: boolean;
    framing?: string;
    sendMeasured?: boolean;
  }) => {
    sim.onFrame = options.onFrame ?? null;
    sim.fold = options.fold;
    sim.sendMeasured = options.sendMeasured;
    sim.initialShape = options.initialShape;
    sim.paused = options.paused;
    sim.framing = options.framing;
    // Its own effect, after the hook's: what the real runtime's release is.
    useEffect(() => () => void sim.log.push('runtime released'), []);
    return runtime;
  },
}));
vi.mock('../../analytics', () => ({
  trackDiagramSimulationResumed: () => void sim.tracked.push('diagram simulation resumed'),
  trackDiagramSimulationFoldedAgain: () => void sim.tracked.push('diagram simulation folded again'),
  trackDiagramPicturePosed: (action: string) => void sim.tracked.push(action),
}));

/** The positions a capture reads: one node off the sheet, one crease turned. */
const STATE = new Float32Array([0.5, 0, -0.25, 1.5]);
const SCENE = { bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, items: [] };

/** The positions a capture reads now: the hands' pins and pose with them. */
let positions = STATE;

const stillCapture = vi.fn(async (_options: unknown) => {
  sim.log.push('capture asked');
  const shape: SimulatorShape = {
    sheet: 'sk1:sheet',
    // Each pinned face as a point inside it on the sheet.
    pins: hands.pinned.map((face) => [face / 10, 0.5, 0]),
    posed: hands.posed,
    state: positions.slice(),
  };
  const read = (sim.shapeRead ?? shape) as SimulatorShapeRead;
  return { scene: SCENE, shape: read, settled: sim.settled };
});
const restoreShape = vi.fn(
  async (
    _foldPercent: number,
    _shape: SimulatorShape | null
  ): Promise<SimulatorShapeRestore | null> => ({ pins: [], posed: false })
);
/** Where the paper is in the model the worker holds: at the places asked, or null with none. */
const samplePaper = vi.fn(async (_places: Float32Array): Promise<Float32Array | null> => {
  sim.log.push('paper read');
  return SAMPLED;
});
const SAMPLED = Float32Array.of(1, 2, 3);
const setFoldPercent = vi.fn();
const setFoldedOrder = (order: SheetFoldedOrder | null) =>
  void sim.log.push(order ? 'drawn in order' : 'drawn by depth');
const setCamera = vi.fn<(view: SimulatorOrbitView, width: number, height: number) => void>();
const runtime = {
  status: 'ready',
  error: null,
  gpuActive: true,
  setFoldPercent,
  setCamera,
  setRenderSettings: () => {},
  reset: () => {},
  restoreShape,
  stillCapture,
  setFoldedOrder,
  samplePaper,
  get model() {
    return sim.model;
  },
};
vi.mock('../../simulator/workerGpuSupport', () => ({ useWorkerGpuSupport: () => true }));
vi.mock('../../simulator/useSimulatorShortcuts', () => ({
  useSimulatorShortcuts: (options: NonNullable<typeof sim.shortcuts>) => {
    sim.shortcuts = options;
  },
}));
vi.mock('../../cp-workspace/sheets/useCpSheetIndexState', () => ({
  useCpSheetIndexState: () => ({ status: 'ready', index: INDEX }),
}));
const INDEX = {};
const SHEET = { id: 0 };
const FOLD = { faces_vertices: [[0, 1, 2]] };
vi.mock('./linkStatus', async (original) => ({
  ...(await original<typeof import('./linkStatus')>()),
  stepSheet: () => SHEET,
  // Given the sheet's lines as the mesh holds them, a moved aux line is a changed mesh.
  stepLinkStatus: (...args: unknown[]) =>
    args[4] === MESHED_LINES && sim.auxMoved ? 'stale' : sim.linkStatus,
}));
vi.mock('../../store/workspaceStore/cpSimulationAuxLines', () => ({
  selectCpAuxLinesAreFacets: () => sim.auxFacets,
}));
/** The fingerprint of every line the step's sheet held when it was posed. */
const MESHED_LINES = 'dl1:sheet-lines';
vi.mock('../../store/workspaceStore/diagramCapture', () => ({
  SIMULATED_FRAME_PX: 512,
  storeSimulationFold: async () => ({
    faces_vertices: [[0, 1, 2]],
    vertices_coords: [
      [10, 5],
      [50, 5],
      [50, 35],
    ],
  }),
}));
vi.mock('../../store/workspaceStore/simulatorRuntime', () => ({
  retainSimulatorClient: () => void sim.log.push('worker held'),
  releaseSimulatorClient: () => void sim.log.push('worker let go'),
}));

const SCOPE = {
  kind: 'segment',
  region: { boundary: [], bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, segmentIdHint: 0 },
} as unknown as DiagramCpScope;
const VIEW: DiagramSimulatedView = { yaw: 0.8, pitch: -0.9, zoom: 1.4 };
/** A step's stored positions, as the file keeps them. */
const stored = (settled: boolean, state = STATE): DiagramSavedShape => ({
  sheet: 'sk1:sheet',
  state: encodeSimulatorShapeState(state)!,
  settled,
});
/** The load put the step's positions back. */
const PUT_BACK = { restored: { pins: [], posed: false } };

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const seen: { pose: DiagramSimulatedPose | null; order: SimulatedOrderSwitch | null } = {
  pose: null,
  order: null,
};
const viewport = {
  setView: vi.fn<(view: SimulatorOrbitView) => void>(),
  showFrame: vi.fn(),
  resetView: vi.fn(),
  zoomBy: vi.fn(),
  cancelToolGesture: vi.fn(() => false),
};

function Probe(props: Parameters<typeof useDiagramSimulatedPose>[0]) {
  const pose = useDiagramSimulatedPose(props);
  const order = useSimulatedOrderSwitch(props.stepId);
  const { viewportRef } = pose;
  useLayoutEffect(() => {
    seen.pose = pose;
    seen.order = order;
    // The viewport the view would attach.
    Object.assign(viewportRef, { current: viewport });
  });
  return null;
}

function mount(props: Partial<Parameters<typeof useDiagramSimulatedPose>[0]> = {}) {
  const all = {
    stepId: 'step-s',
    scope: SCOPE,
    known: { fingerprint: 'rc1:0000000000000000', drawn: false },
    render: { foldPercent: 40, view: VIEW } as DiagramSimulatedPoseRender,
    onSave: vi.fn(
      async (_save: SimulatedSave): Promise<DiagramCaptureOutcome | null> =>
        ({ status: 'captured', changed: true }) as DiagramCaptureOutcome
    ),
    wantsSave: vi.fn((_untouched: boolean) => true),
    ...props,
  };
  host ??= document.body.appendChild(document.createElement('div'));
  root ??= createRoot(host);
  act(() => root!.render(<Probe {...all} />));
  return all;
}

function unmount() {
  act(() => root!.unmount());
  root = null;
}

/** The camera as the viewport pushes it: first where it opens, then where it is turned to. */
const push = (view: DiagramSimulatedView) => act(() => seen.pose!.pushCamera(view, 800, 600));
const frame = (converged: boolean) =>
  act(() => sim.onFrame?.({ converged, foldPercent: 40 } as unknown as SimulatorFrameView));

/** What a save hands the controller, its capture landed. */
async function landed(onSave: ReturnType<typeof mount>['onSave'], call = -1) {
  const save = vi.mocked(onSave).mock.calls.at(call)![0];
  return { ...save, captured: await save.capture };
}

/** The step's render once the controller has written a save: what the view is handed next. */
async function written(
  onSave: ReturnType<typeof mount>['onSave'],
  call = -1
): Promise<DiagramSimulatedPoseRender> {
  const { foldPercent, view, captured, foldedOrder } = await landed(onSave, call);
  return {
    foldPercent,
    view,
    ...(foldedOrder ? { foldedOrder } : {}),
    ...(captured?.shape ? { shape: captured.shape } : {}),
  };
}

/** The hands changed the paper, the worker has answered: a pin edit, a pull kept, Spring Back. */
const handChange = () => act(() => hands.options!.commitAtRest());

/** The paper moves, comes to rest, and whatever that asked of the worker answers. */
async function rest() {
  frame(false);
  frame(true);
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'performance',
      'Date',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ],
  });
  sim.log = [];
  sim.tracked = [];
  sim.model = { restored: null };
  sim.settled = true;
  sim.shapeRead = null;
  sim.paused = undefined;
  sim.framing = undefined;
  sim.linkStatus = 'current';
  sim.auxFacets = false;
  sim.auxMoved = false;
  sim.shortcuts = null;
  runtime.status = 'ready';
  hands.options = null;
  hands.pulling = false;
  hands.pinned = [];
  hands.posed = false;
  hands.adoptRestored = vi.fn();
  hands.exitTool.mockReset().mockReturnValue(false);
  setCamera.mockReset();
  positions = STATE;
  stillCapture.mockClear();
  restoreShape.mockClear();
  setFoldPercent.mockClear();
  viewport.setView.mockReset();
  viewport.cancelToolGesture.mockClear();
  useWorkspaceStore.setState({ diagram: createDiagram({ newId: () => 'diagram-1' }) });
});

afterEach(() => {
  if (root) unmount();
  host?.remove();
  host = null;
  seen.pose = null;
  vi.useRealTimers();
});

describe('useDiagramSimulatedPose', () => {
  it('saves what it shows as Pose closes, asked before the runtime lets the model go, the worker held', async () => {
    const { onSave } = mount();
    await act(async () => {});
    push(VIEW);
    push({ ...VIEW, yaw: 1.2 });
    sim.log = [];
    unmount();
    expect(sim.log.slice(0, 3)).toEqual(['worker held', 'capture asked', 'runtime released']);
    expect(stillCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        view: { ...VIEW, yaw: 1.2 },
        size: 512,
        // Drawn as the live view drew it: a fold is one only past the angle.
        foldEdgeAngle: SIMULATED_FOLD_EDGE_ANGLE,
      })
    );
    // Nothing settled first: the capture is the worker's as it is.
    expect(stillCapture.mock.calls[0]![0]).not.toHaveProperty('settleSteps');
    const save = await landed(onSave);
    expect(save).toMatchObject({ foldPercent: 40, view: { ...VIEW, yaw: 1.2 } });
    expect(save.captured).toEqual({ scene: SCENE, shape: stored(true) });
    await act(async () => {});
    expect(sim.log.filter((entry) => entry === 'worker let go')).toHaveLength(1);
  });

  it('saves Done mid-play: the positions as they were, unsettled, whatever the fold was doing', async () => {
    const { onSave, wantsSave } = mount();
    await act(async () => {});
    push(VIEW);
    act(() => seen.pose!.togglePlay());
    expect(seen.pose!.playing).toBe(true);
    sim.settled = false;
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(false);
    const save = await landed(onSave);
    expect(save.foldPercent).toBe(40);
    expect(save.captured).toEqual({ scene: SCENE, shape: stored(false) });
  });

  it('saves 45 → 100 → 45, though it ends at the fold % and camera the step stores', async () => {
    sim.model = PUT_BACK;
    const { onSave, wantsSave } = mount({
      render: { foldPercent: 45, view: VIEW, shape: stored(true) },
    });
    await act(async () => {});
    push(VIEW);
    act(() => seen.pose!.scrub(100));
    act(() => seen.pose!.scrub(45));
    unmount();
    // The solve is path-dependent: back at 45% is another shape.
    expect(wantsSave).toHaveBeenLastCalledWith(false);
    expect(onSave).toHaveBeenCalledOnce();
    expect((await landed(onSave)).foldPercent).toBe(45);
  });

  it('opens on the step’s own positions and, untouched, asks whether a save would commit anything', async () => {
    sim.model = PUT_BACK;
    const shape = stored(true);
    const { onSave, wantsSave } = mount({
      render: { foldPercent: 45, view: VIEW, shape },
      wantsSave: vi.fn(() => false),
    });
    expect(sim.initialShape).toEqual({ sheet: 'sk1:sheet', pins: [], posed: false, state: STATE });
    await act(async () => {});
    push(VIEW);
    expect(seen.pose!.held).toBe(false);
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(true);
    expect(stillCapture).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('opens held on positions saved unsettled, and Play goes on from them at their fold %', async () => {
    sim.model = PUT_BACK;
    const { onSave, wantsSave } = mount({
      render: { foldPercent: 45, view: VIEW, shape: stored(false) },
    });
    await act(async () => {});
    push(VIEW);
    expect(seen.pose!.held).toBe(true);
    // Turned, still held: the camera moves nothing.
    push({ ...VIEW, yaw: 1 });
    expect(seen.pose!.held).toBe(true);
    act(() => seen.pose!.resume());
    expect(seen.pose!.held).toBe(false);
    expect(setFoldPercent).toHaveBeenLastCalledWith(45);
    expect(sim.tracked).toEqual(['diagram simulation resumed']);
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(false);
    expect((await landed(onSave)).captured?.shape?.settled).toBe(true);
  });

  it('keeps held positions unsettled when it saves them, whatever the still solver says', async () => {
    sim.model = PUT_BACK;
    // Out of date (another light): saved though untouched.
    const { onSave, wantsSave } = mount({
      render: { foldPercent: 45, view: VIEW, shape: stored(false) },
    });
    await act(async () => {});
    push(VIEW);
    sim.settled = true;
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(true);
    expect((await landed(onSave)).captured).toEqual({ scene: SCENE, shape: stored(false) });
  });

  it('keeps the picture of a step whose positions another build meshed: nothing folds, nothing is saved', async () => {
    sim.model = { restored: 'mismatch' };
    const { onSave, wantsSave } = mount({
      render: { foldPercent: 45, view: VIEW, shape: stored(false) },
    });
    await act(async () => {});
    push(VIEW);
    expect(seen.pose!.status).toBe('outdated');
    expect(seen.pose!.held).toBe(false);
    expect(sim.paused).toBe(true);
    act(() => void simulatedSaveNow('step-s'));
    unmount();
    expect(wantsSave).not.toHaveBeenCalled();
    expect(stillCapture).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('folds it from flat on Fold Again, and its first save stores the new positions', async () => {
    sim.model = { restored: 'mismatch' };
    const { onSave, wantsSave } = mount({
      render: { foldPercent: 45, view: VIEW, shape: stored(false) },
    });
    await act(async () => {});
    push(VIEW);
    await act(async () => seen.pose!.foldAgain());
    expect(restoreShape).toHaveBeenLastCalledWith(45, null);
    // Folded afresh: no pins, no pose on the paper.
    expect(hands.adoptRestored).toHaveBeenCalledWith({ pins: [], posed: false });
    expect(seen.pose!.status).toBe('ready');
    expect(sim.paused).toBe(false);
    expect(sim.tracked).toEqual(['diagram simulation folded again']);
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(false);
    expect((await landed(onSave)).captured?.shape).toEqual(stored(true));
  });

  it('folds from flat when its pattern changed since it was posed, and its first save stores the new positions', async () => {
    sim.model = { restored: 'mismatch' };
    sim.linkStatus = 'stale';
    const { onSave, wantsSave } = mount({
      render: { foldPercent: 45, view: VIEW, shape: stored(false) },
    });
    await act(async () => {});
    push(VIEW);
    expect(seen.pose!.status).toBe('ready');
    expect(sim.paused).toBe(false);
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(false);
    expect((await landed(onSave)).captured?.shape).toEqual(stored(true));
  });

  it('opens a refused step at 0% live: a fold from flat is the flat sheet it shows', async () => {
    sim.model = { restored: 'mismatch' };
    const { wantsSave } = mount({
      render: { foldPercent: 0, view: VIEW, shape: stored(true) },
      wantsSave: vi.fn(() => false),
    });
    await act(async () => {});
    push(VIEW);
    expect(seen.pose!.status).toBe('ready');
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(true);
  });

  it('keeps the picture when an undo goes back to positions another build meshed', async () => {
    const props = mount();
    await act(async () => {});
    push(VIEW);
    restoreShape.mockResolvedValueOnce('mismatch');
    mount({ ...props, render: { foldPercent: 30, view: VIEW, shape: stored(true) } });
    await act(async () => {});
    expect(seen.pose!.status).toBe('outdated');
    // Not folded freely from flat after it.
    expect(restoreShape).toHaveBeenCalledOnce();
    unmount();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it('opens a step saved without positions as before — at its fold % and camera — and saves them on leaving', async () => {
    const { onSave, wantsSave } = mount();
    expect(sim.initialShape).toBeNull();
    await act(async () => {});
    push(VIEW);
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(false);
    expect((await landed(onSave)).captured?.shape).toEqual(stored(true));
  });

  it('has nothing to store for an untouched step at 0%: the flat sheet is its own', async () => {
    const { wantsSave } = mount({
      render: { foldPercent: 0, view: VIEW },
      wantsSave: vi.fn(() => false),
    });
    await act(async () => {});
    push(VIEW);
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(true);
  });

  it('leaves a step whose positions are another build’s as it is, untouched', async () => {
    const theirs = {
      id: 'shape-1',
      sheet: 'sk1:sheet',
      pins: [[0.25, 0.5]],
      posed: true,
      state: 'v1:AAAA',
    };
    const { wantsSave } = mount({
      render: { foldPercent: 45, view: VIEW, shape: theirs },
      wantsSave: vi.fn(() => false),
    });
    expect(sim.initialShape).toBeNull();
    await act(async () => {});
    push(VIEW);
    unmount();
    expect(wantsSave).toHaveBeenLastCalledWith(true);
  });

  describe('a picture an earlier build may have drawn', () => {
    /** Half of a crease, the rest of it under paper, and whether it is said to go on there. */
    const halfCrease = (goesOn: boolean): DiagramPicture => ({
      ...scenePicture(),
      sceneJson: storedSceneJson(
        sceneOf([
          line('mountain', [0, 50], [50, 50], {
            whole: { a: [0, 50], b: [100, 50], onBoundary: [false, false] },
            ...(goesOn ? { joined: [false, true] } : {}),
          }),
        ])
      )!,
    });
    /** A step with this picture, open in Pose at its own pose, nothing of it out of date. */
    async function open(picture: DiagramPicture, pose: Partial<DiagramSimulatedPoseRender> = {}) {
      const render = {
        mode: 'simulated' as const,
        foldPercent: 45,
        view: VIEW,
        shape: stored(true),
        ...pose,
      };
      const diagram = useWorkspaceStore.getState().diagram!;
      const steps = [cpStep('step-s', render, picture)];
      useWorkspaceStore.setState({ diagram: { ...diagram, steps } });
      sim.model = PUT_BACK;
      const props = mount({ render, wantsSave: vi.fn((untouched: boolean) => !untouched) });
      await act(async () => {});
      push(VIEW);
      return props;
    }

    it.each([
      ['its covered lines say they go on', halfCrease(true)],
      ['nothing in it tells', scenePicture()],
    ])('is drawn again as Pose is left untouched, and only then: %s', async (_label, picture) => {
      const { onSave, wantsSave } = await open(picture);
      act(() => void simulatedSaveNow('step-s'));
      expect(wantsSave).toHaveBeenLastCalledWith(true);
      expect(stillCapture).not.toHaveBeenCalled();
      unmount();
      expect(wantsSave).toHaveBeenLastCalledWith(false);
      expect(onSave).toHaveBeenCalledOnce();
      const save = await landed(onSave);
      expect(save).toMatchObject({ foldPercent: 45, view: VIEW, foldedOrder: false });
      expect(save.replaces).toBe(picture);
      expect(save.captured).toEqual({ scene: SCENE, shape: stored(true) });
    });

    it('is not drawn again where a save on its way draws it', async () => {
      const { onSave } = await open(halfCrease(true));
      act(() => void simulatedRelightNow('step-s', null));
      unmount();
      expect(onSave).toHaveBeenCalledOnce();
      expect(vi.mocked(onSave).mock.calls[0]![0]).not.toHaveProperty('replaces');
    });

    it.each<[string, DiagramPicture, Partial<DiagramSimulatedPoseRender>]>([
      ['one drawn now', halfCrease(false), {}],
      [
        'one kept as a bitmap',
        { kind: 'asset', assetId: 'asset-1', paperScale: null, key: 'raster-asset-1' },
        {},
      ],
      ['the flat sheet', halfCrease(true), { foldPercent: 0 }],
      [
        'one of positions kept as another build keeps them',
        halfCrease(true),
        { shape: { id: 'shape-1', sheet: 'sk1:sheet', state: 'v1:AAAA' } },
      ],
      ['one in the finished fold’s order, not read here', halfCrease(true), { foldedOrder: true }],
    ])('leaves as it is, untouched, %s', async (_label, picture, pose) => {
      const { onSave, wantsSave } = await open(picture, pose);
      unmount();
      expect(wantsSave).toHaveBeenLastCalledWith(true);
      expect(onSave).not.toHaveBeenCalled();
    });

    it('is left as it is in a diagram that takes no save, and in one opened over the one shown', async () => {
      const readOnly = await open(halfCrease(true));
      vi.mocked(readOnly.wantsSave).mockReturnValue(false);
      unmount();
      const replaced = await open(halfCrease(true));
      // The same file opened again, its steps read anew.
      useWorkspaceStore.setState(({ diagram }) => ({ diagram: structuredClone(diagram) }));
      unmount();
      expect(replaced.wantsSave).toHaveBeenLastCalledWith(true);
      expect(stillCapture).not.toHaveBeenCalled();
    });
  });

  it('has nothing to store after Reset Pose, the flat sheet at 0%', async () => {
    const props = mount({ wantsSave: vi.fn(() => false) });
    await act(async () => {});
    push(VIEW);
    act(() => seen.pose!.scrub(70));
    // Reset Pose lands: the default camera at 0%, no positions.
    const reset = { yaw: Math.PI / 4, pitch: -0.955, zoom: 1.4 };
    mount({ ...props, render: { foldPercent: 0, view: reset } });
    await act(async () => {});
    expect(restoreShape).toHaveBeenLastCalledWith(0, null);
    push(reset);
    unmount();
    expect(props.wantsSave).toHaveBeenLastCalledWith(true);
  });

  it('saves the stored camera while the view is still at it, so float noise is no change', async () => {
    const { onSave } = mount();
    await act(async () => {});
    push({ ...VIEW, yaw: VIEW.yaw + 1e-9 });
    unmount();
    expect((await landed(onSave)).view).toBe(VIEW);
  });

  it('does not follow a save it sent, follows an undo to stored positions, and folds an older pose from flat', async () => {
    const props = mount();
    await act(async () => {});
    push(VIEW);
    const turned = { ...VIEW, yaw: 1.5 };
    push(turned);
    act(() => void simulatedSaveNow('step-s'));
    await act(async () => {});
    viewport.setView.mockClear();
    // Its save lands: the view is there already.
    mount({ ...props, render: { foldPercent: 40, view: turned, shape: stored(true) } });
    expect(viewport.setView).not.toHaveBeenCalled();
    expect(restoreShape).not.toHaveBeenCalled();
    // An undo to positions it never sent: put back, held where they were saved.
    const earlier = new Float32Array([0, 0, 0, 0.5]);
    mount({ ...props, render: { foldPercent: 30, view: VIEW, shape: stored(false, earlier) } });
    expect(viewport.setView).toHaveBeenCalledWith(VIEW);
    expect(restoreShape).toHaveBeenLastCalledWith(30, {
      sheet: 'sk1:sheet',
      pins: [],
      posed: false,
      state: earlier,
    });
    expect(seen.pose!.held).toBe(true);
    expect(seen.pose!.foldPercent).toBe(30);
    await act(async () => {});
    // Back to a pose saved before positions were: folded from flat to its fold %.
    mount({ ...props, render: { foldPercent: 20, view: VIEW } });
    await act(async () => {});
    expect(restoreShape).toHaveBeenLastCalledWith(20, null);
    expect(seen.pose!.held).toBe(false);
  });

  it('saves now for Refresh beside the open step, and for no other step', async () => {
    const { onSave } = mount();
    await act(async () => {});
    push(VIEW);
    expect(simulatedSaveNow('another-step')).toBe(false);
    act(() => void simulatedSaveNow('step-s'));
    expect(onSave).toHaveBeenCalledOnce();
    unmount();
    // Pose closed: nothing open to save.
    expect(simulatedSaveNow('step-s')).toBe(false);
  });

  it('saves now in a light given it, a change of its own though the paper is untouched (diagram-step-light D7)', async () => {
    const { onSave, wantsSave } = mount();
    await act(async () => {});
    push(VIEW);
    const light = { enabled: false, azimuth: 10, elevation: 20 };
    expect(simulatedRelightNow('another-step', light)).toBeNull();
    await act(async () => {
      await simulatedRelightNow('step-s', light);
    });
    expect(wantsSave).toHaveBeenLastCalledWith(false);
    expect(vi.mocked(onSave).mock.calls[0]![0]).toMatchObject({ light });
    expect(stillCapture.mock.calls.at(-1)![0]).toMatchObject({ style: { light } });
    // None: the diagram's light, drawn in it.
    await act(async () => {
      await simulatedRelightNow('step-s', null);
    });
    expect(vi.mocked(onSave).mock.calls[1]![0]).toMatchObject({ light: null });
    expect(stillCapture.mock.calls.at(-1)![0]).toMatchObject({
      style: { light: diagramPaperStyle(useWorkspaceStore.getState().diagram!.style).light },
    });
    // A Refresh gives no light: the step keeps the one it has.
    act(() => void simulatedSaveNow('step-s'));
    expect('light' in vi.mocked(onSave).mock.calls[2]![0]).toBe(false);
  });

  it('draws every save in a light still on its way to the step, and gives it again: they may overtake its own', async () => {
    // As the controller answers: one committed at a time, and the newest waiting in the place of any before it.
    const answers: ((outcome: DiagramCaptureOutcome | null) => void)[] = [];
    const { onSave, ...props } = mount({
      onSave: vi.fn(
        (_save: SimulatedSave) =>
          new Promise<DiagramCaptureOutcome | null>((answer) => void answers.push(answer))
      ),
    });
    const comeToNothing = (...saves: number[]) =>
      act(async () => saves.forEach((save) => answers[save]!(null)));
    await act(async () => {});
    push(VIEW);
    const light = { enabled: false, azimuth: 10, elevation: 20 };
    const drawnIn = () => stillCapture.mock.calls.at(-1)![0];
    act(() => void simulatedRelightNow('step-s', light));
    // A Refresh, and what the hands do in its place.
    act(() => void simulatedSaveNow('step-s'));
    expect(drawnIn()).toMatchObject({ style: { light } });
    expect(await landed(onSave)).toMatchObject({ light });
    hands.pinned = [3];
    handChange();
    await rest();
    expect(onSave).toHaveBeenCalledTimes(3);
    expect(drawnIn()).toMatchObject({ style: { light } });
    expect(await landed(onSave)).toMatchObject({ light });
    // The light's own save refused, and the Refresh's replaced: the hands' brings it still.
    await comeToNothing(0, 1);
    act(() => void simulatedSaveNow('step-s'));
    expect(drawnIn()).toMatchObject({ style: { light } });
    expect(await landed(onSave)).toMatchObject({ light });

    // Landed, or refused: the light the step has now is the one to draw in.
    const own = diagramPaperStyle(useWorkspaceStore.getState().diagram!.style).light;
    await comeToNothing(2, 3);
    act(() => void simulatedSaveNow('step-s'));
    expect(drawnIn()).toMatchObject({ style: { light: own } });

    // An undo takes back what was on its way.
    act(() => void simulatedRelightNow('step-s', light));
    mount({ ...props, onSave, render: { foldPercent: 20, view: VIEW } });
    act(() => void simulatedSaveNow('step-s'));
    expect(drawnIn()).toMatchObject({ style: { light: own } });
    expect('light' in vi.mocked(onSave).mock.calls.at(-1)![0]).toBe(false);
  });

  describe('another step’s view (Copy view from)', () => {
    const open = () => openSimulatorOf('step-s');
    const GIVEN: DiagramSimulatedView = { yaw: -1, pitch: 0.3, zoom: 0.5 };
    const given = async (view: DiagramSimulatedView, light?: PaperLight | null) => {
      let came: AppliedStepView | undefined;
      await act(async () => {
        came = await open()!.applyView(view, light);
      });
      return came;
    };

    it('turns the view, at the zoom it shows, and saves what it shows from there: the fold and the paper as they are', async () => {
      sim.model = PUT_BACK;
      const { onSave } = mount({ render: { foldPercent: 45, view: VIEW, shape: stored(true) } });
      await act(async () => {});
      push(VIEW);
      push({ ...VIEW, zoom: 2 });
      // Folded on since it was saved, which is what is on screen.
      act(() => seen.pose!.scrub(80));
      const light = { enabled: false, azimuth: 10, elevation: 20 };
      expect(await given(GIVEN, light)).toBe('applied');
      const turned = { yaw: -1, pitch: 0.3, zoom: 2 };
      expect(viewport.setView).toHaveBeenLastCalledWith(turned);
      expect(stillCapture.mock.calls.at(-1)![0]).toMatchObject({ view: turned, style: { light } });
      const save = await landed(onSave);
      expect(save).toMatchObject({ foldPercent: 80, view: turned, light, viewApplied: true });
      expect(save.captured?.shape).toEqual(stored(true));

      // Landed, it is where the view is: nothing to follow, and nothing more to save on leaving.
      const wantsSave = vi.fn((untouched: boolean) => !untouched);
      viewport.setView.mockClear();
      push(turned);
      mount({ onSave, wantsSave, render: await written(onSave) });
      await act(async () => {});
      expect(viewport.setView).not.toHaveBeenCalled();
      expect(restoreShape).not.toHaveBeenCalled();
      unmount();
      expect(wantsSave).toHaveBeenLastCalledWith(true);
      expect(onSave).toHaveBeenCalledOnce();
    });

    it('saves it though the paper is untouched, and leaves the light alone given none', async () => {
      sim.model = PUT_BACK;
      const { onSave, wantsSave } = mount({
        render: { foldPercent: 45, view: VIEW, shape: stored(true) },
      });
      await act(async () => {});
      push(VIEW);
      await given(VIEW);
      expect(wantsSave).toHaveBeenLastCalledWith(false);
      const save = await landed(onSave);
      expect(save).toMatchObject({ foldPercent: 45, view: VIEW, viewApplied: true });
      expect('light' in save).toBe(false);
    });

    it('is carried by where the paper is in the model it shows, the worker held until it answers', async () => {
      sim.model = PUT_BACK;
      const step = {
        render: { foldPercent: 45, view: VIEW, shape: stored(true) },
        wantsSave: vi.fn(() => false),
      };
      mount(step);
      await act(async () => {});
      push(VIEW);
      sim.log = [];
      const reading = open()!.readPaper();
      // Left while it is on its way.
      unmount();
      expect(await reading).toEqual({ positions: SAMPLED, width: 40, height: 30 });
      expect(samplePaper).toHaveBeenLastCalledWith(SIMULATED_SAMPLES);
      expect(sim.log).toEqual(['worker held', 'paper read', 'runtime released', 'worker let go']);

      // No model in the worker any more: nothing to carry by.
      mount(step);
      await act(async () => {});
      samplePaper.mockResolvedValueOnce(null);
      expect(await open()!.readPaper()).toBeNull();
    });

    it('says what the save came to: the same picture, or none', async () => {
      const { onSave } = mount();
      await act(async () => {});
      push(VIEW);
      vi.mocked(onSave).mockResolvedValueOnce({
        status: 'captured',
        changed: false,
      } as DiagramCaptureOutcome);
      expect(await given(GIVEN)).toBe('same');
      vi.mocked(onSave).mockResolvedValueOnce(null);
      expect(await given(GIVEN)).toBe('not-applied');
    });

    it('is told how the simulator stands: loading, up, turned away from the step, waiting on Fold Again, gone', async () => {
      sim.model = PUT_BACK;
      const props = mount({ render: { foldPercent: 45, view: VIEW, shape: stored(true) } });
      await act(async () => {});
      push(VIEW);
      expect(open()).toMatchObject({ state: 'ready', turned: false });
      expect(openSimulatorOf('another-step')).toBeNull();
      // Its zoom is no part of a view copied.
      push({ ...VIEW, zoom: 3 });
      expect(open()!.turned).toBe(false);
      push({ ...VIEW, yaw: 2 });
      expect(open()!.turned).toBe(true);
      unmount();
      expect(open()).toBeNull();

      // Another build's mesh: its picture shows, and nothing here may be saved in its place.
      sim.model = { restored: 'mismatch' };
      mount({ render: { foldPercent: 45, view: VIEW, shape: stored(true) } });
      await act(async () => {});
      push(VIEW);
      expect(open()!.state).toBe('outdated');
      vi.mocked(props.onSave).mockClear();
      expect(await given(GIVEN)).toBe('not-applied');
      expect(props.onSave).not.toHaveBeenCalled();
    });
  });

  describe('Turn Model', () => {
    /** The model's triangles, and where the worker says they are. */
    const MODEL = {
      restored: null,
      indices: new Uint32Array([0, 1, 2]),
      faceGroups: new Int32Array([0]),
      vertexCount: 3,
    };
    const PAPER = new Float32Array([-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 0, 0.5]);
    const drawnFor = (view: SimulatorOrbitView) => cameraUniforms(view, [0, 0, 0], 1, 800, 600);
    const turnOf = () => openPoseTurnOf('step-s')!;

    /** The step up with Turn Model on, its viewport and its worker answering at once, as they do a frame later. */
    async function turning(props: Parameters<typeof mount>[0] = {}) {
      sim.model = MODEL;
      viewport.setView.mockImplementation((view) => seen.pose!.pushCamera(view, 800, 600));
      setCamera.mockImplementation((view) =>
        sim.onFrame?.({
          converged: true,
          foldPercent: 40,
          camera: drawnFor(view),
          measured: PAPER,
        } as unknown as SimulatorFrameView)
      );
      const mounted = mount({ turnModel: true, ...props });
      await act(async () => {});
      push(VIEW);
      return mounted;
    }
    const spin = (degrees: number) => act(() => turnOf().setRing('spin', degrees));
    const spun = (degrees: number) => ({
      ...VIEW,
      orient: poseTurnOrient({ frontBack: 0, leftRight: 0, spin: degrees }, undefined),
    });

    it('tells the rings and the floor of each camera before the worker, and has them follow the frames it sends', async () => {
      await turning();
      expect(sim.sendMeasured).toBe(true);
      // Painted the moment the worker was asked: had they not been told first, no frame would be theirs.
      expect(seen.pose!.turn.source.binding.drawn()?.camera).toEqual(drawnFor(VIEW));
      expect(seen.pose!.floor.shown()).not.toBeNull();
      expect(turnOf().turn).toEqual({ frontBack: 0, leftRight: 0, spin: 0 });
      const turned = { ...VIEW, yaw: 2 };
      push(turned);
      expect(seen.pose!.turn.source.binding.drawn()?.camera).toEqual(drawnFor(turned));
    });

    it('saves a turn with everything else as Pose closes, saying what turned the model; an orbit says nothing', async () => {
      const { onSave } = await turning();
      spin(30);
      unmount();
      expect(await landed(onSave)).toMatchObject({
        foldPercent: 40,
        view: spun(30),
        turned: 'fields',
      });

      vi.mocked(onSave).mockClear();
      await turning({ onSave });
      push({ ...VIEW, yaw: 2 });
      unmount();
      expect(vi.mocked(onSave).mock.calls[0]![0]).not.toHaveProperty('turned');
    });

    it('commits a turn with a hand change, and counts it no more once it is saved', async () => {
      const { onSave } = await turning();
      spin(30);
      handChange();
      await rest();
      expect(await landed(onSave)).toMatchObject({ view: spun(30), turned: 'fields' });
      // Landed: the step's own camera, and nothing turned since.
      await turning({ onSave, render: await written(onSave) });
      push(spun(30));
      handChange();
      await rest();
      expect(onSave).toHaveBeenCalledTimes(2);
      expect(vi.mocked(onSave).mock.calls[1]![0]).not.toHaveProperty('turned');
    });

    it('puts a ring in the hand back on Escape, before the tools hear of it', async () => {
      await turning();
      const escape = () => {
        let took = false;
        act(() => {
          took = sim.shortcuts!.handlers.tools!.exitTool();
        });
        return took;
      };
      const { binding } = seen.pose!.turn.source;
      act(() => {
        binding.take('spin');
        binding.turn('spin', 40);
      });
      expect(turnOf().turn).toMatchObject({ spin: 40 });
      expect(escape()).toBe(true);
      expect(turnOf().turn).toMatchObject({ spin: 0 });
      expect(viewport.setView).toHaveBeenLastCalledWith(VIEW);
      expect(hands.exitTool).not.toHaveBeenCalled();
      // Nothing in hand: the tools' to answer, and past them the Diagram's.
      hands.exitTool.mockReturnValueOnce(true);
      expect(escape()).toBe(true);
      expect(escape()).toBe(false);
      expect(hands.exitTool).toHaveBeenCalledTimes(2);
    });

    it('has no rings with Turn Model off, nor on a step still loading or waiting on Fold Again', async () => {
      await turning({ turnModel: false });
      expect(seen.pose!.turn.up).toBe(false);
      expect(openPoseTurnOf('step-s')).toBeNull();
      unmount();
      sim.model = { ...MODEL, restored: 'mismatch' };
      mount({ turnModel: true, render: { foldPercent: 45, view: VIEW, shape: stored(true) } });
      await act(async () => {});
      expect(seen.pose!.status).toBe('outdated');
      expect(seen.pose!.turn.up).toBe(false);
    });
  });

  it('captures nothing as the model moves or rests', async () => {
    const { onSave } = mount();
    await act(async () => {});
    push(VIEW);
    frame(false);
    push({ ...VIEW, yaw: 1.2 });
    act(() => seen.pose!.scrub(70));
    frame(true);
    act(() => vi.advanceTimersByTime(10_000));
    expect(stillCapture).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('changes nothing when a restore finds no model to answer it', async () => {
    const props = mount();
    await act(async () => {});
    push(VIEW);
    restoreShape.mockResolvedValueOnce(null);
    mount({ ...props, render: { foldPercent: 30, view: VIEW, shape: stored(true) } });
    await act(async () => {});
    // Not folded from flat after it, nothing adopted, nothing outdated.
    expect(restoreShape).toHaveBeenCalledOnce();
    expect(hands.adoptRestored).not.toHaveBeenCalled();
    expect(seen.pose!.status).toBe('ready');
  });

  it('refolds a step from flat when an aux line of its sheet moved and aux lines are facets', async () => {
    const step = { ...cpStep('step-s'), source: { ...cpSource(), drawnFingerprint: MESHED_LINES } };
    useWorkspaceStore.setState({
      diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
    });
    sim.auxMoved = true;
    sim.model = { restored: 'mismatch' };
    const render = { foldPercent: 45, view: VIEW, shape: stored(false) };
    // Drawn on the paper, an aux line is no part of the mesh: another build's positions.
    mount({ render });
    await act(async () => {});
    expect(seen.pose!.status).toBe('outdated');
    unmount();
    // Built into it, the mesh the step was posed on changed: folded afresh.
    sim.auxFacets = true;
    mount({ render });
    await act(async () => {});
    expect(seen.pose!.status).toBe('ready');
  });

  it('takes a step’s own pattern for its model, and nothing Edit says of its own: not its aux lines, nor its sheets', async () => {
    const asset = cpDocumentAsset('asset-own');
    const step = ownedStep('step-s', asset.id);
    useWorkspaceStore.setState({
      diagram: {
        ...createDiagram({ newId: () => 'diagram-1' }),
        steps: [{ ...step, source: { ...step.source, drawnFingerprint: MESHED_LINES } as never }],
        assets: { [asset.id]: asset },
      },
    });
    sim.auxMoved = true;
    sim.auxFacets = true;
    sim.model = null;
    const pattern = { sheets: vi.fn(async () => INDEX), simulationFold: vi.fn(async () => FOLD) };
    const on = ((work: (of: unknown) => Promise<unknown>) => work(pattern)) as never;
    const render = { foldPercent: 45, view: VIEW, shape: stored(false) };
    const props = mount({ render, own: { id: asset.id, on } });
    await act(async () => {});
    // Loaded once it is built.
    sim.model = { restored: 'mismatch' };
    mount(props);
    expect(seen.pose!.status).toBe('outdated');
    expect(pattern.simulationFold).toHaveBeenCalledWith(SHEET);
    unmount();

    // With no sheets to read, or no model in them, it says so and names no link.
    pattern.simulationFold.mockResolvedValueOnce(null as never);
    mount({ render, own: { id: asset.id, on } });
    await act(async () => {});
    expect(seen.pose!.status).toBe('unavailable');
    unmount();
    pattern.sheets.mockRejectedValueOnce(new Error('its engine would not start'));
    mount({ render, own: { id: asset.id, on } });
    await act(async () => {});
    expect(seen.pose!.status).toBe('unavailable');
  });

  it('loads a step’s own pattern again when it is replaced', async () => {
    const asset = cpDocumentAsset('asset-own');
    const diagram = {
      ...createDiagram({ newId: () => 'diagram-1' }),
      steps: [ownedStep('step-s', asset.id)],
    };
    useWorkspaceStore.setState({ diagram: { ...diagram, assets: { [asset.id]: asset } } });
    const sheets = vi.fn(async () => INDEX);
    const pattern = { sheets, simulationFold: async () => FOLD };
    const on = ((work: (of: unknown) => Promise<unknown>) => work(pattern)) as never;
    mount({ own: { id: asset.id, on } });
    await act(async () => {});
    expect(sheets).toHaveBeenCalledOnce();
    const other = cpDocumentAsset(asset.id, 7);
    act(() =>
      useWorkspaceStore.setState({ diagram: { ...diagram, assets: { [asset.id]: other } } })
    );
    await act(async () => {});
    expect(sheets).toHaveBeenCalledTimes(2);
    expect(seen.pose!.status).toBe('ready');
  });

  describe('the finished fold’s layer order', () => {
    const FOUND: StepFoldedOrder = {
      kind: 'order',
      order: { faces: [], width: 1, height: 1, pairs: Uint32Array.of(0, 1) },
    };
    /** The step at 45%, its positions put back, its order asked of `readFoldedOrder`. */
    function open(render: Partial<DiagramSimulatedPoseRender> = {}) {
      sim.model = PUT_BACK;
      let answer: (found: StepFoldedOrder) => void = () => {};
      const readFoldedOrder = vi.fn(
        () => new Promise<StepFoldedOrder>((resolve) => (answer = resolve))
      );
      const props = mount({
        render: { foldPercent: 45, view: VIEW, shape: stored(true), ...render },
        wantsSave: vi.fn((untouched: boolean) => !untouched),
        readFoldedOrder,
      });
      const read = async (found = FOUND) => {
        // Asked for once there is a model to order.
        await act(async () => {});
        await act(async () => answer(found));
      };
      return { props, read };
    }

    it('loads a step with it on once its order is in, so it is never drawn by depth first', async () => {
      const { props, read } = open({ foldedOrder: true });
      await act(async () => {});
      expect(sim.fold).toBeNull();
      await read();
      expect(sim.log.at(-1)).toBe('drawn in order');
      expect(sim.fold).toMatchObject(FOLD);
      push(VIEW);
      // The step as it is: nothing to save on leaving.
      unmount();
      expect(props.onSave).not.toHaveBeenCalled();
    });

    it('saves the step in it once switched on, drawn first, though the paper is untouched', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      expect(sim.fold).toMatchObject(FOLD);
      sim.log = [];
      act(() => seen.order!.set(true));
      expect(seen.order!.on).toBe(true);
      expect(props.onSave).not.toHaveBeenCalled();
      await read();
      expect(sim.log.slice(0, 3)).toEqual(['drawn in order', 'worker held', 'capture asked']);
      expect(props.wantsSave).toHaveBeenLastCalledWith(false);
      expect(await landed(props.onSave)).toMatchObject({
        foldPercent: 45,
        view: VIEW,
        foldedOrder: true,
        counted: true,
      });
      expect(sim.tracked).toEqual(['layer_order_on']);
      // Its save lands: the view is there already, and the step as it is.
      mount({ ...props, render: await written(props.onSave) });
      expect(restoreShape).not.toHaveBeenCalled();
      unmount();
      expect(props.wantsSave).toHaveBeenLastCalledWith(true);
      expect(props.onSave).toHaveBeenCalledOnce();
    });

    it('goes back with an undo of the switch, at the very same pose, and on again with its redo', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      act(() => seen.order!.set(true));
      await read();
      const on = await written(props.onSave);
      mount({ ...props, render: on });
      sim.log = [];
      mount(props);
      expect(sim.log).toEqual(['drawn by depth']);
      expect(seen.order!.on).toBe(false);
      await act(async () => {});
      mount({ ...props, render: on });
      expect(sim.log).toEqual(['drawn by depth', 'drawn in order']);
      expect(seen.order!.on).toBe(true);
      await act(async () => {});
      // Neither is a switch pressed: nothing saved or counted for them.
      expect(props.onSave).toHaveBeenCalledOnce();
      expect(sim.tracked).toEqual(['layer_order_on']);
    });

    it('follows an undo that comes to its own save’s pose with the setting the other way', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      act(() => seen.order!.set(true));
      await read();
      act(() => seen.order!.set(false));
      await act(async () => {});
      expect(props.onSave).toHaveBeenCalledTimes(2);
      const [on, off] = [await written(props.onSave, 0), await written(props.onSave, 1)];
      mount({ ...props, render: on });
      mount({ ...props, render: off });
      expect(restoreShape).not.toHaveBeenCalled();
      sim.log = [];
      // Undo: one fold %, camera and shape throughout, and only the setting apart.
      mount({ ...props, render: on });
      expect(sim.log).toEqual(['drawn in order']);
    });

    it('stays where it is as another order is applied, or undone: only its layers change', async () => {
      const { props, read } = open({ foldedOrder: true });
      await read();
      push(VIEW);
      const turned = { ...VIEW, yaw: 1.2 };
      push(turned);
      handChange();
      viewport.setView.mockClear();
      sim.log = [];
      // The step's source is written anew, its pose the same.
      const again = () => structuredClone(props.render);
      const asked = vi.mocked(props.readFoldedOrder!);
      const before = asked.mock.calls.length;
      mount({ ...props, render: again(), foldKey: 'chosen' });
      await read({ ...FOUND });
      expect(asked).toHaveBeenCalledTimes(before + 1);
      expect(sim.log).toEqual(['drawn in order']);
      mount({ ...props, render: again(), foldKey: undefined });
      await read();
      expect(restoreShape).not.toHaveBeenCalled();
      expect(viewport.setView).not.toHaveBeenCalled();
      expect(props.onSave).not.toHaveBeenCalled();
      // What the hands did, and the turn, are still the view's to save.
      await rest();
      expect(await landed(props.onSave)).toMatchObject({
        view: turned,
        foldedOrder: true,
        drawnIn: FOUND.kind === 'order' ? FOUND.order : null,
      });
      // The same pose with the same order is an undo's, and followed.
      mount({ ...props, render: again(), foldKey: undefined });
      await act(async () => {});
      expect(viewport.setView).toHaveBeenCalledWith(VIEW);
    });

    it('is kept by what the hands do, and by leaving', async () => {
      const { props, read } = open({ foldedOrder: true });
      await read();
      push(VIEW);
      hands.pinned = [3];
      handChange();
      await rest();
      expect(await landed(props.onSave)).toMatchObject({ foldedOrder: true });
      expect(await landed(props.onSave)).not.toHaveProperty('counted');
      push({ ...VIEW, yaw: 1.2 });
      unmount();
      expect(props.onSave).toHaveBeenCalledTimes(2);
      expect(await landed(props.onSave)).toMatchObject({ foldedOrder: true });
    });

    it('is kept by another step’s view, saved from there in it', async () => {
      const { props, read } = open({ foldedOrder: true });
      await read();
      push(VIEW);
      const given = { yaw: -1, pitch: 0.3, zoom: VIEW.zoom };
      sim.log = [];
      await act(async () => {
        expect(await openSimulatorOf('step-s')!.applyView(given)).toBe('applied');
      });
      expect(sim.log).not.toContain('drawn by depth');
      expect(await landed(props.onSave)).toMatchObject({
        view: given,
        foldedOrder: true,
        viewApplied: true,
      });
    });

    it('is saved by leaving where the switch’s own save has not landed', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      act(() => seen.order!.set(true));
      await read();
      unmount();
      expect(props.wantsSave).toHaveBeenLastCalledWith(false);
      expect(props.onSave).toHaveBeenCalledTimes(2);
      expect(await landed(props.onSave)).toMatchObject({ foldedOrder: true });
    });

    it('is saved off where the order could not be read, and left on by a view left untouched', async () => {
      const unread: StepFoldedOrder = { kind: 'no-order', why: 'unread' };
      const { props, read } = open({ foldedOrder: true });
      await read(unread);
      push(VIEW);
      expect(seen.order).toMatchObject({ on: false, why: 'unread' });
      unmount();
      expect(props.wantsSave).toHaveBeenLastCalledWith(true);
      expect(props.onSave).not.toHaveBeenCalled();

      const again = open({ foldedOrder: true });
      await again.read(unread);
      push({ ...VIEW, yaw: 1.2 });
      unmount();
      // Drawn by depth, so the step does not say it is in order.
      expect(await landed(again.props.onSave)).toMatchObject({ foldedOrder: false });
    });

    it('is saved with what a pull in the hand leaves, once that is over, though it is taken back', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      act(() => seen.order!.set(true));
      hands.pulling = true;
      await read();
      expect(sim.log.at(-1)).toBe('drawn in order');
      // The worker reads no positions, pins or pose under a pull.
      expect(stillCapture).not.toHaveBeenCalled();
      hands.pulling = false;
      act(() => hands.options!.onPullEnd());
      await act(async () => {});
      expect(props.onSave).toHaveBeenCalledOnce();
      expect(await landed(props.onSave)).toMatchObject({
        foldedOrder: true,
        captured: { shape: { settled: true } },
      });
    });

    it('is left to a hand commit still waiting for the paper to rest: one save, at rest', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      act(() => seen.order!.set(true));
      hands.pinned = [3];
      handChange();
      frame(false);
      await read();
      expect(stillCapture).not.toHaveBeenCalled();
      frame(true);
      await act(async () => {});
      expect(props.onSave).toHaveBeenCalledOnce();
      expect(await landed(props.onSave)).toMatchObject({ foldedOrder: true });
    });

    it('is not taken back by a hand commit captured as it was switched on: its own save holds that paper too', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      act(() => seen.order!.set(true));
      // The paper comes to rest while the order is still being read, and its capture is slow.
      const captured = await stillCapture({});
      stillCapture.mockClear();
      let answer = () => {};
      stillCapture.mockImplementationOnce(
        () => new Promise((resolve) => (answer = () => resolve(captured)))
      );
      hands.pinned = [3];
      handChange();
      await rest();
      expect(stillCapture).toHaveBeenCalledOnce();
      await read();
      expect(props.onSave).toHaveBeenCalledOnce();
      expect(await landed(props.onSave)).toMatchObject({
        foldedOrder: true,
        captured: { shape: { pins: expect.any(String) } },
      });
      await act(async () => answer());
      expect(props.onSave).toHaveBeenCalledOnce();
    });

    it('is in the hand commit that waits for the next rest, its paper read moving as it was switched on', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      act(() => seen.order!.set(true));
      sim.settled = false;
      const moving = await stillCapture({});
      stillCapture.mockClear();
      let answer = () => {};
      stillCapture.mockImplementationOnce(
        () => new Promise((resolve) => (answer = () => resolve(moving)))
      );
      hands.pinned = [3];
      handChange();
      await rest();
      await read();
      await act(async () => answer());
      expect(props.onSave).toHaveBeenCalledOnce();
      sim.settled = true;
      await rest();
      expect(props.onSave).toHaveBeenCalledTimes(2);
      expect(await landed(props.onSave)).toMatchObject({
        foldedOrder: true,
        captured: { shape: { settled: true } },
      });
    });

    it('is in the newer of two hand commits still being captured, though the older lands first, without it', async () => {
      const { props, read } = open();
      await act(async () => {});
      push(VIEW);
      act(() => seen.order!.set(true));
      const captured = await stillCapture({});
      const answers: (() => void)[] = [];
      const slowly = () =>
        new Promise<typeof captured>((resolve) => answers.push(() => resolve(captured)));
      stillCapture.mockImplementationOnce(slowly).mockImplementationOnce(slowly);
      hands.pinned = [3];
      handChange();
      await rest();
      // Pressed with Pull, the paper still at rest: the order's save waits for the hand to let go.
      hands.pulling = true;
      await read();
      hands.pulling = false;
      act(() => hands.options!.onPullEnd());
      expect(answers).toHaveLength(2);
      for (const answer of answers) await act(async () => answer());
      expect(props.onSave).toHaveBeenCalledTimes(2);
      expect(await landed(props.onSave)).toMatchObject({ foldedOrder: true });
    });

    it('is waited for by a light given meanwhile, saved in it once the model is up', async () => {
      const light = { enabled: false, azimuth: 10, elevation: 20 };
      runtime.status = 'loading';
      const { props, read } = open({ foldedOrder: true });
      await act(async () => {});
      const over = vi.fn();
      act(() => void simulatedRelightNow('step-s', light)!.then(over));
      await act(async () => {});
      expect(over).not.toHaveBeenCalled();
      expect(props.onSave).not.toHaveBeenCalled();
      runtime.status = 'ready';
      await read();
      await act(async () => {});
      expect(props.onSave).toHaveBeenCalledOnce();
      expect(await landed(props.onSave)).toMatchObject({ light, foldedOrder: true });
      expect(over).toHaveBeenCalledOnce();
    });

    it('leaves a light given meanwhile, its step left before the model is up', async () => {
      runtime.status = 'loading';
      const { props } = open({ foldedOrder: true });
      await act(async () => {});
      const over = vi.fn();
      act(() => void simulatedRelightNow('step-s', null)!.then(over));
      unmount();
      await act(async () => {});
      expect(over).toHaveBeenCalledOnce();
      expect(props.onSave).not.toHaveBeenCalled();
    });

    it('lets go of a light given meanwhile at an undo that takes the step back, not at one of another', async () => {
      const diagram = createDiagram({ newId: () => 'diagram-1' });
      const steps = [cpStep('step-s'), cpStep('step-other')];
      useWorkspaceStore.setState({ diagram: { ...diagram, steps } });
      runtime.status = 'loading';
      const { props, read } = open({ foldedOrder: true });
      await act(async () => {});
      const over = vi.fn();
      act(() => void simulatedRelightNow('step-s', null)!.then(over));
      /** An undo, as its key has it: every open session is told, then it runs. */
      const undoOf = (id: string) =>
        act(async () => {
          endOpenCanvasSessions('history');
          const taken = steps.map((step) =>
            step.id === id ? { ...step, revision: step.revision + 1 } : step
          );
          useWorkspaceStore.setState({ diagram: { ...diagram, steps: taken } });
        });
      await undoOf('step-other');
      expect(over).not.toHaveBeenCalled();
      await undoOf('step-s');
      expect(over).toHaveBeenCalledOnce();
      runtime.status = 'ready';
      await read();
      await act(async () => {});
      expect(props.onSave).not.toHaveBeenCalled();
    });

    it('is off in a save of a step without it, said so', async () => {
      const { props } = open();
      await act(async () => {});
      push({ ...VIEW, yaw: 1.2 });
      unmount();
      expect((await landed(props.onSave)).foldedOrder).toBe(false);
    });

    it('offers its switch while the simulator is up, and no longer', async () => {
      const { props, read } = open({ foldedOrder: true });
      await read();
      expect(seen.order).toMatchObject({ on: true, why: null });
      unmount();
      // Another build's positions: the step's picture shows, and there is nothing to switch.
      sim.model = { restored: 'mismatch' };
      mount({ ...props, render: { foldPercent: 45, view: VIEW, shape: stored(true) } });
      await act(async () => {});
      expect(seen.pose!.status).toBe('outdated');
      expect(seen.order).toBeNull();
    });
  });

  describe('what the hands do', () => {
    it('frames pinned or posed paper on its shape, and hands the tools the simulator’s keys', async () => {
      mount();
      await act(async () => {});
      expect(sim.framing).toBe('shape');
      expect(hands.options).toMatchObject({ stepId: 'step-s', ready: true });
      expect(sim.shortcuts).toMatchObject({
        active: true,
        handlers: { tools: { selectTool: SELECT_TOOL } },
      });
    });

    it('offers the tools only on a step that is up and current', async () => {
      sim.model = { restored: 'mismatch' };
      mount({ render: { foldPercent: 45, view: VIEW, shape: stored(false) } });
      await act(async () => {});
      expect(seen.pose!.status).toBe('outdated');
      expect(hands.options!.ready).toBe(false);
      await act(async () => seen.pose!.foldAgain());
      expect(hands.options!.ready).toBe(true);
    });

    it('commits a hand change once, at the first rest after it', async () => {
      const { onSave } = mount();
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      // A pin edit leaves settled paper still: woken where it is, at its fold %.
      expect(setFoldPercent).toHaveBeenLastCalledWith(40);
      // A frame asked for before the change is no rest.
      frame(true);
      frame(false);
      expect(stillCapture).not.toHaveBeenCalled();
      frame(true);
      expect(stillCapture).toHaveBeenCalledOnce();
      expect(stillCapture.mock.calls[0]![0]).not.toHaveProperty('keepPull');
      await act(async () => {});
      expect(onSave).toHaveBeenCalledOnce();
      const save = await landed(onSave);
      expect(save).toMatchObject({ foldPercent: 40, view: VIEW });
      expect(save.captured?.shape).toMatchObject({ settled: true, pins: expect.any(String) });
      // Resting again commits nothing more.
      await rest();
      expect(onSave).toHaveBeenCalledOnce();
    });

    it('makes quick changes one undo step: a later change replaces the wait, and the capture it overtook', async () => {
      const { onSave } = mount();
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      frame(false);
      hands.pinned = [3, 5];
      handChange();
      await rest();
      expect(onSave).toHaveBeenCalledOnce();
      // Another change before a commit's capture answers: the paper it read is gone.
      hands.pinned = [7];
      handChange();
      frame(false);
      frame(true);
      hands.pinned = [7, 8];
      handChange();
      await act(async () => {});
      expect(onSave).toHaveBeenCalledOnce();
      await rest();
      expect(stillCapture).toHaveBeenCalledTimes(3);
      expect(onSave).toHaveBeenCalledTimes(2);
    });

    it('adds no undo step leaving right after a commit lands, and shows the ghost only then', async () => {
      const props = mount({ wantsSave: vi.fn((untouched: boolean) => !untouched) });
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      await rest();
      expect(props.onSave).toHaveBeenCalledOnce();
      // The picture is not of this paper until the commit is written.
      expect(seen.pose!.atStored).toBe(false);
      mount({ ...props, render: await written(props.onSave) });
      expect(restoreShape).not.toHaveBeenCalled();
      expect(seen.pose!.atStored).toBe(true);
      unmount();
      expect(props.wantsSave).toHaveBeenLastCalledWith(true);
      expect(props.onSave).toHaveBeenCalledOnce();
    });

    it('follows an undo between two commits at one fold % and camera, and adopts what it put back', async () => {
      const props = mount();
      await act(async () => {});
      push(VIEW);
      hands.posed = true;
      positions = new Float32Array([0.5, 0.1, -0.25, 1.5]);
      handChange();
      await rest();
      const first = await written(props.onSave);
      mount({ ...props, render: first });
      positions = new Float32Array([0.5, 0.3, -0.25, 1.5]);
      handChange();
      await rest();
      const second = await written(props.onSave);
      mount({ ...props, render: second });
      expect(restoreShape).not.toHaveBeenCalled();
      // Refresh saves the same paper again, which writes nothing: its save is never seen back.
      act(() => void simulatedSaveNow('step-s'));
      await act(async () => {});
      expect(props.onSave).toHaveBeenCalledTimes(3);
      // Undo: the first pull's pose, at the same fold % and camera as that save.
      restoreShape.mockResolvedValueOnce({ pins: [], posed: true });
      mount({ ...props, render: first });
      await act(async () => {});
      expect(restoreShape).toHaveBeenCalledOnce();
      expect(restoreShape.mock.calls[0]![1]!.state).toEqual(
        new Float32Array([0.5, 0.1, -0.25, 1.5])
      );
      expect(hands.adoptRestored).toHaveBeenCalledWith({ pins: [], posed: true });
      // Redo goes forward again.
      mount({ ...props, render: second });
      await act(async () => {});
      expect(restoreShape).toHaveBeenCalledTimes(2);
    });

    it('stores nothing when an undo lands while a commit waits, and drops the gesture in hand', async () => {
      const props = mount();
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      frame(false);
      mount({ ...props, render: { foldPercent: 30, view: VIEW, shape: stored(true) } });
      expect(viewport.cancelToolGesture).toHaveBeenCalled();
      await act(async () => {});
      await rest();
      expect(stillCapture).not.toHaveBeenCalled();
      expect(props.onSave).not.toHaveBeenCalled();
    });

    it('commits nothing of a hand change the worker answers while an undo puts the paper back', async () => {
      const props = mount();
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      // Undo before the worker has answered the pin: its restore waits behind the pin set.
      let answer: (restored: { pins: number[]; posed: boolean }) => void = () => {};
      restoreShape.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      mount({ ...props, render: { foldPercent: 40, view: VIEW } });
      expect(restoreShape).toHaveBeenLastCalledWith(40, null);
      // The pin set answers first: a change to paper the undo replaces.
      handChange();
      await act(async () => answer({ pins: [], posed: false }));
      expect(hands.adoptRestored).toHaveBeenLastCalledWith({ pins: [], posed: false });
      await rest();
      expect(stillCapture).not.toHaveBeenCalled();
      expect(props.onSave).not.toHaveBeenCalled();
      // The paper is the undone record's, ghost and all.
      expect(seen.pose!.atStored).toBe(true);
      // A change once it is back commits as ever.
      hands.pinned = [5];
      handChange();
      await rest();
      expect(props.onSave).toHaveBeenCalledOnce();
    });

    it('never captures with a pull in the hand: a rest under it commits once the pull ends', async () => {
      const { onSave } = mount();
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      // A new pull pressed before the paper rests.
      hands.pulling = true;
      await rest();
      expect(stillCapture).not.toHaveBeenCalled();
      hands.pulling = false;
      act(() => hands.options!.onPullEnd());
      expect(stillCapture).toHaveBeenCalledOnce();
      await act(async () => {});
      expect(onSave).toHaveBeenCalledOnce();
    });

    it('waits for the next rest when the worker reads a pull, or paper still moving', async () => {
      const { onSave } = mount();
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      sim.shapeRead = 'pulling';
      await rest();
      expect(stillCapture).toHaveBeenCalledOnce();
      sim.shapeRead = null;
      sim.settled = false;
      setFoldPercent.mockClear();
      await rest();
      expect(stillCapture).toHaveBeenCalledTimes(2);
      // Read moving: woken to find its rest.
      expect(setFoldPercent).toHaveBeenCalledWith(40);
      expect(onSave).not.toHaveBeenCalled();
      sim.settled = true;
      await rest();
      expect(onSave).toHaveBeenCalledOnce();
    });

    it('keeps a pull in the hand when Pose is left mid-pull, and saves it', async () => {
      sim.model = PUT_BACK;
      const { onSave, wantsSave } = mount({
        render: { foldPercent: 45, view: VIEW, shape: stored(true) },
      });
      await act(async () => {});
      push(VIEW);
      hands.pulling = true;
      unmount();
      // Opened on its own positions, but the hand's pull is a change.
      expect(wantsSave).toHaveBeenLastCalledWith(false);
      expect(stillCapture).toHaveBeenCalledWith(expect.objectContaining({ keepPull: true }));
      expect(onSave).toHaveBeenCalledOnce();
    });

    it('leaves Refresh to a hand commit still waiting for the paper to rest: one save, at rest', async () => {
      const { onSave } = mount();
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      frame(false);
      // Refresh while the paper still moves: its capture would be read moving.
      sim.settled = false;
      expect(simulatedSaveNow('step-s')).toBe(true);
      await act(async () => {});
      expect(stillCapture).not.toHaveBeenCalled();
      sim.settled = true;
      frame(true);
      await act(async () => {});
      expect(onSave).toHaveBeenCalledOnce();
      expect((await landed(onSave)).captured?.shape).toMatchObject({ settled: true });
    });

    it('saves the same paper again when Pose is left while a hand commit is on its way, for the store to drop', async () => {
      // The controller is still committing the hand's save: it has not come back to the view.
      const props = mount({ onSave: vi.fn((_save: SimulatedSave) => new Promise<null>(() => {})) });
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      await rest();
      expect(props.onSave).toHaveBeenCalledOnce();
      unmount();
      await act(async () => {});
      expect(props.onSave).toHaveBeenCalledTimes(2);
      const commit = await landed(props.onSave, 0);
      const leave = await landed(props.onSave, 1);
      // Nothing changed since the commit's capture at rest: the very fold %, camera and positions,
      // which the controller records no second time (`poseController.test.ts`).
      expect(leave.foldPercent).toBe(commit.foldPercent);
      expect(leave.view).toEqual(commit.view);
      expect(leave.captured).toEqual(commit.captured);
    });

    it('saves once when Pose is left with a commit waiting: the leave’s capture is the newer', async () => {
      const { onSave } = mount();
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      handChange();
      frame(false);
      unmount();
      await act(async () => {});
      expect(stillCapture).toHaveBeenCalledOnce();
      expect(onSave).toHaveBeenCalledOnce();
    });

    it('clears pins and pose on Reset Pose, even at the fold % the paper is at', async () => {
      const props = mount({ render: { foldPercent: 0, view: VIEW } });
      await act(async () => {});
      push(VIEW);
      hands.pinned = [3];
      hands.posed = true;
      handChange();
      const reset = { yaw: Math.PI / 4, pitch: -0.955, zoom: 1.4 };
      mount({ ...props, render: { foldPercent: 0, view: reset } });
      await act(async () => {});
      expect(restoreShape).toHaveBeenLastCalledWith(0, null);
      expect(hands.adoptRestored).toHaveBeenLastCalledWith({ pins: [], posed: false });
    });

    it('lets held positions go on at a hand change, as Resume does', async () => {
      sim.model = PUT_BACK;
      mount({ render: { foldPercent: 45, view: VIEW, shape: stored(false) } });
      await act(async () => {});
      push(VIEW);
      expect(seen.pose!.held).toBe(true);
      hands.pinned = [3];
      handChange();
      expect(seen.pose!.held).toBe(false);
      expect(setFoldPercent).toHaveBeenLastCalledWith(45);
    });
  });
});
