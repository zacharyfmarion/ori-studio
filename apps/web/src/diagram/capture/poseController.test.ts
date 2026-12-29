import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import '../../layer-spread/captureWorker.testSupport';
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { followSheetHold, NEW_LINK_HOLD } from './stepHold';
import {
  foldedFigureHandleRefCount,
  resetFoldedFigureHandles,
  setFoldedFigureHandleFree,
} from '../../cp-workspace/folded/foldedFigureHandles';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { beginStepCapture, endStepCapture } from '../../store/workspaceStore/diagramCapture';
import { foldCancelledError } from '../../store/workspaceStore/oristudioCpRuntime';
import { sheetWithCrease } from '../../lib/paper/paperScene.fixtures';
import {
  cpDocument,
  fakeCaptureRuntime,
  fakeFoldSource,
  fakeLayerOrderResolutions,
  halfFoldKernelScene,
  halfFoldOnSheetKernelScene,
  squareRenderSnapshot,
  movedLines,
  ORDERED_HANDLE,
  STEP_LAYER_ORDER,
  STEP_LAYER_ORDER_IN_SOURCE,
  stepLayerOrderJson,
  TWO_SQUARES,
  twoSquaresIndex,
} from './capture.fixtures';
import { chooseStepCreases } from './captureCreases';
import type { CpCaptureRuntime } from './captureFolded';
import { stepLayerOrderOf } from './captureLayerOrder';
import {
  annotationsOutOfStep,
  DEFAULT_DIAGRAM_STYLE,
  setLinkedLayerOrder,
} from '../document/diagramDocument';
import { storedSceneJson } from '../document/diagramFile';
import type { LayerOrderDialogOutcome } from '../../layer-order/dialog/layerOrderDialogGateway';
import type { LayerOrderRecord } from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderRequest, LayerOrderSource } from '../../lib/layerOrder/layerOrderRequest';
import { diagramStepLayerOrderLook } from './stepLayerOrderActions';
import { refreshDiagramStep } from './stepCaptureActions';
import { appliedViewOf } from './applyView';
import {
  CHANGE_LIGHT_LABEL,
  createPoseController,
  linkedFoldKey,
  stepCaptureOver,
  type SimulatedSave,
} from './poseController';
import type { SimulateShape } from './captureFolded';
import { foldedOrderOfScene } from './stepFoldedOrder';
import { capturedStyleChange } from '../pictures/lighting';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { poseTurnOrient } from './poseTurn';
import { isDefaultRender } from '../actions/diagramLinkedPoseActions';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { TURN_NONE, type Turn3d } from '../../paper3d/turn/turnGimbal';
import { ensureCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import { ringsBounds } from '../../layer-order/panes/layerPaneFigure';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import { encodeSheetPoints, encodeSimulatorShapeState } from '../../simulator/simulatorShape';
import { stepsIn } from '../document/diagramSteps.fixtures';
import type {
  DiagramCpRender,
  DiagramCpSource,
  DiagramLayerSpread,
  DiagramSavedShape,
  DiagramScenePicture,
  DiagramSimulatedView,
  KnownDiagramAnnotation,
} from '../document/diagramDocument';

const bindings = vi.hoisted(() => ({ runtime: null as CpCaptureRuntime | null }));
vi.mock('../../store/workspaceStore/cpFoldRuntimeBindings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/cpFoldRuntimeBindings')>()),
  createCpCaptureRuntime: () => bindings.runtime,
}));
/** The pattern's sheets once it has moved; the fixture's until then. */
const pattern = vi.hoisted(() => ({ moved: null as unknown }));
vi.mock('../../cp-workspace/sheets/cpSheetIndex', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../cp-workspace/sheets/cpSheetIndex')>()),
  ensureCpSheetIndex: vi.fn(async () => pattern.moved ?? sheets),
  peekCpSheetIndex: vi.fn(() => pattern.moved ?? sheets),
}));
const engines = vi.hoisted(() => ({ listeners: new Set<(loss: { engine: string }) => void>() }));
vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  onEngineLost: (listener: (loss: { engine: string }) => void) => {
    engines.listeners.add(listener);
    return () => engines.listeners.delete(listener);
  },
}));
const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
// A 3D figure's picture, with no window to build it in. A test may hold its settling, as a spread's solve
// holds it, and sees the signal each was given.
const scene3d = vi.hoisted(() => ({
  hold: null as null | ((signal?: AbortSignal) => Promise<void>),
  signals: [] as (AbortSignal | undefined)[],
}));
vi.mock('../../cp-workspace/folded/folded3dStoredScene', async (importOriginal) => {
  const { sheetWithCrease: drawn } = await import('../../lib/paper/paperScene.fixtures');
  return {
    ...(await importOriginal<typeof import('../../cp-workspace/folded/folded3dStoredScene')>()),
    folded3dFigureScene: () => drawn(),
    settledFolded3dFigureScene: async (
      _figure: unknown,
      _model: unknown,
      _options: unknown,
      signal?: AbortSignal
    ) => {
      scene3d.signals.push(signal);
      await scene3d.hold?.(signal);
      return drawn();
    },
  };
});
// The host engine, for a step with a layer order: the record's order applies, unless a test says otherwise.
const hostEngine = vi.hoisted(() => ({ resolveLayerOrder: vi.fn() }));
vi.mock('../../layer-order/host/hostEngineGateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../layer-order/host/hostEngineGateway')>()),
  resolveLayerOrder: hostEngine.resolveLayerOrder,
}));
const analytics = vi.hoisted(() => ({
  trackDiagramPicturePosed: vi.fn(),
  trackLayerConstraintsNeedAttention: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));
/** A browser that can stop a kernel's fold: what a Stop does to the fake one's, for a test that waits on it. */
const cancellation = vi.hoisted(() => ({ next: 0, stop: null as null | (() => void) }));
vi.mock('../../lib/foldCancellation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/foldCancellation')>()),
  beginFoldRun: () => ++cancellation.next,
  cancelFoldRun: () => cancellation.stop?.(),
  foldCancellationAvailable: () => true,
}));
/** The simulator's worker, which draws a simulation again from the positions it keeps: none but what a test gives. */
const simulator = vi.hoisted(() => ({ shape: null as null | SimulateShape }));
vi.mock('../../store/workspaceStore/diagramPatternSources', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../../store/workspaceStore/diagramPatternSources')>();
  return {
    ...original,
    editPattern: (...args: Parameters<typeof original.editPattern>) => {
      const edit = original.editPattern(...args);
      return edit && simulator.shape ? { ...edit, simulateShape: simulator.shape } : edit;
    },
  };
});
// The Layer order dialog, as its gateway answers a host: each test says how it ends (H8).
const dialog = vi.hoisted(() => ({
  outcome: null as
    | null
    | ((request: LayerOrderRequest) => LayerOrderDialogOutcome | Promise<LayerOrderDialogOutcome>),
  openLayerOrderDialog: vi.fn(),
}));
vi.mock('../../layer-order/dialog/layerOrderDialogGateway', () => ({
  openLayerOrderDialog: dialog.openLayerOrderDialog,
}));

const sheets = twoSquaresIndex();
const [left] = sheetRegions(sheets);
const initialState = useWorkspaceStore.getInitialState();
const state = () => useWorkspaceStore.getState();
const document = cpDocument();

/** A step linked to the left square, shown as its crease pattern. */
async function linkedStep(): Promise<string> {
  const stepId = state().addDiagramStep()!;
  await state().captureDiagramStep(stepId, {
    scope: { kind: 'segment', region: regionReferenceFor(left!) },
    render: { mode: 'crease-pattern', rotationDeg: 0 },
    kind: 'diagram-capture',
    label: 'Link pattern',
    hold: NEW_LINK_HOLD,
  });
  return stepId;
}

const listener = () => ({
  spatial: vi.fn(),
  solutions: vi.fn(),
  mirrorAxes: vi.fn(),
  preview: vi.fn(),
});
const render = (stepId: string) =>
  stepsIn(state().diagram!).find((step) => step.id === stepId)!.source;

beforeEach(async () => {
  vi.clearAllMocks();
  cancellation.stop = null;
  pattern.moved = null;
  // The registry frees through the kernel; here there is none.
  setFoldedFigureHandleFree(() => {});
  await resetFoldedFigureHandles();
  useWorkspaceStore.setState(initialState, true);
  useWorkspaceStore.setState({
    oristudioCpDocument: {
      handle: 1,
      document,
      geometry: null,
    } as unknown as OristudioCpDocumentState,
  });
  bindings.runtime = fakeCaptureRuntime();
  simulator.shape = null;
  dialog.outcome = () => ({ kind: 'cancelled' });
  dialog.openLayerOrderDialog.mockImplementation(async (request: LayerOrderRequest) =>
    dialog.outcome!(request)
  );
});

describe('the Pose controller', () => {
  it('captures each verb as one undo step, folding once for all of them', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const before = state().diagramHistory.past.length;
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'turn-over' });
    await controller.run({ verb: 'rotate-right' });
    expect(render(stepId)).toMatchObject({
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 15 },
    });
    expect(
      state()
        .diagramHistory.past.slice(before)
        .map((entry) => entry.label)
    ).toEqual(['Adjust pose', 'Adjust pose', 'Adjust pose']);
    expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
    expect(foldedFigureHandleRefCount(7)).toBe(1);
    expect(state().diagramCaptures).toEqual({});
    // Undo takes back one verb.
    state().undoDiagram();
    expect(render(stepId)).toMatchObject({ render: { side: 'back', rotationDeg: 0 } });
    controller.dispose();
    expect(foldedFigureHandleRefCount(7)).toBe(0);
  });

  // The whole pattern dragged since the step was linked: a Pose verb finds its
  // sheet by its creases, and the link follows it there.
  it('poses a step whose pattern moved: the same creases, the link following its sheet', async () => {
    const stepId = await linkedStep();
    const before = render(stepId);
    if (before?.kind !== 'cp') throw new Error('linked');
    const [dx, dy] = [431.3, -0.7000000000000001];
    const moved = twoSquaresIndex({ dx, dy });
    pattern.moved = moved;
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        handle: 1,
        document: cpDocument(movedLines(TWO_SQUARES, dx, dy)),
        geometry: null,
      } as unknown as OristudioCpDocumentState,
    });
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'rotate-right' });
    const after = render(stepId);
    if (after?.kind !== 'cp') throw new Error('linked');
    expect(after.render).toMatchObject({ mode: 'crease-pattern', rotationDeg: 15 });
    expect(after.fingerprint).toBe(before.fingerprint);
    expect(after.scope.region).toEqual(regionReferenceFor(sheetRegions(moved)[0]!));
    controller.dispose();
  });

  it('turns a linked step, giving it no pattern, and never one that owns its pattern', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'rotate-right' });
    const linked = render(stepId) as DiagramCpSource;
    expect(linked.render).toMatchObject({ rotationDeg: 15 });
    expect('pattern' in linked).toBe(false);

    // Its own from here, with the pattern open in Edit just as before.
    const diagram = state().diagram!;
    useWorkspaceStore.setState({
      diagram: {
        ...diagram,
        steps: stepsIn(diagram).map((step) =>
          step.id === stepId ? { ...step, source: { ...linked, pattern: 'asset-cp' } } : step
        ),
      },
    });
    const owned = state().diagram;
    await controller.run({ verb: 'rotate-right' });
    await controller.run({ verb: 'show-folded' });
    expect(state().diagram).toBe(owned);
    controller.dispose();
  });

  // Bug 2: a folded pose draws the sheet's aux lines, so its link keeps them,
  // and a look at the crease pattern, whose fingerprint covers them, does not.
  it('keeps the sheet’s drawn lines on a folded pose’s link, and none on a crease pattern’s', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const choice = chooseStepCreases(
      document,
      { kind: 'segment', region: regionReferenceFor(left!) },
      sheets
    );
    if (choice.status !== 'found') throw new Error('found');
    await controller.run({ verb: 'show-folded' });
    expect(render(stepId)).toMatchObject({
      render: { mode: 'folded-flat' },
      fingerprint: choice.creases.fingerprint,
      drawnFingerprint: choice.creases.drawnFingerprint,
    });
    await controller.run({ verb: 'show-crease-pattern' });
    expect(render(stepId)).toMatchObject({
      render: { mode: 'crease-pattern' },
      fingerprint: choice.creases.drawnFingerprint,
    });
    expect(render(stepId)).not.toHaveProperty('drawnFingerprint');
    controller.dispose();
  });

  // implementation-plans/drawing-fingerprint.md: a turn is not a new picture,
  // so a step linked before the drawing's fingerprint keeps its own while it
  // still matches, and its annotations carry; once it does not, the pose
  // writes the drawing's, as any capture does.
  it('keeps a fingerprint kept piece by piece (`rc1:`) through a turn while it matches', async () => {
    const stepId = await linkedStep();
    const choice = chooseStepCreases(
      document,
      { kind: 'segment', region: regionReferenceFor(left!) },
      sheets
    );
    if (choice.status !== 'found') throw new Error('found');
    const old = choice.creases.pieces.drawnFingerprint;
    useWorkspaceStore.setState({
      diagram: {
        ...state().diagram!,
        steps: stepsIn(state().diagram!).map((step) =>
          step.id === stepId && step.source?.kind === 'cp'
            ? { ...step, source: { ...step.source, fingerprint: old } }
            : step
        ),
      },
    });
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'rotate-right' });
    expect(render(stepId)).toMatchObject({ render: { rotationDeg: 15 }, fingerprint: old });
    // Its diagonal cut in two since: its pieces no longer match, the drawing still does.
    const cut = TWO_SQUARES.flatMap((line, i): (typeof TWO_SQUARES)[number][] =>
      i === 7
        ? [
            [0, 0, 50, 50, 'Red1'],
            [50, 50, 100, 100, 'Red1'],
          ]
        : [line]
    );
    pattern.moved = twoSquaresIndex({ lines: cut });
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        handle: 1,
        document: cpDocument(cut),
        geometry: null,
      } as unknown as OristudioCpDocumentState,
    });
    await controller.run({ verb: 'rotate-right' });
    expect(render(stepId)).toMatchObject({
      render: { rotationDeg: 30 },
      fingerprint: choice.creases.drawnFingerprint,
    });
    controller.dispose();
  });

  // A Relink or an undo moves the step to other creases while its detail is
  // open; what was learnt from the old fold must not be shown for the new one.
  it('says which creases each fact is of, so a view drops them when the step moves to others', async () => {
    const stepId = await linkedStep();
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await controller.run({ verb: 'show-folded' });
    const source = render(stepId)!;
    if (source.kind !== 'cp') throw new Error('linked');
    expect(heard.solutions).toHaveBeenLastCalledWith(
      expect.anything(),
      linkedFoldKey(stepId, source)
    );
    // Another pattern, or the same one changed, is another key.
    expect(linkedFoldKey(stepId, { ...source, fingerprint: 'cs1:other' })).not.toBe(
      linkedFoldKey(stepId, source)
    );
    const elsewhere = {
      ...source.scope.region,
      boundary: [
        [
          { x: 5, y: 5 },
          { x: 6, y: 5 },
          { x: 6, y: 6 },
        ],
      ],
    };
    expect(
      linkedFoldKey(stepId, { ...source, scope: { kind: 'segment', region: elsewhere } })
    ).not.toBe(linkedFoldKey(stepId, source));
    controller.dispose();
  });

  it('lets the fold go when the crease pattern is replaced, and folds again next time', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    controller.documentReplaced();
    expect(foldedFigureHandleRefCount(7)).toBe(0);
    await controller.run({ verb: 'turn-over' });
    expect(bindings.runtime!.fold).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  it('captures an orbit once the view rests, and not one that ends where it began or that undo overtook', async () => {
    vi.useFakeTimers();
    try {
      const stepId = await linkedStep();
      const commit = state().commitDiagramCapture;
      const commits = vi.fn(commit);
      useWorkspaceStore.setState({ commitDiagramCapture: commits });
      const controller = createPoseController(stepId, listener());
      const stored = { yaw: 0, pitch: 0, zoom: 1 };
      controller.orbit(stored, stored);
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).not.toHaveBeenCalled();
      // A drag: many moves, one capture when it rests.
      controller.orbit({ yaw: 0.2, pitch: 0, zoom: 1 }, stored);
      controller.orbit({ yaw: 0.4, pitch: 0, zoom: 1 }, stored);
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).toHaveBeenCalledOnce();
      // An undo before it rests: nothing.
      controller.orbit({ yaw: 0.6, pitch: 0, zoom: 1 }, stored);
      controller.historyMoved();
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).toHaveBeenCalledOnce();
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('captures nothing while a drag of the view is held, however long it rests, and the drag once it lets go', async () => {
    vi.useFakeTimers();
    try {
      const stepId = await linkedStep();
      const commit = state().commitDiagramCapture;
      const commits = vi.fn(commit);
      useWorkspaceStore.setState({ commitDiagramCapture: commits });
      const controller = createPoseController(stepId, listener());
      const stored = { yaw: 0, pitch: 0, zoom: 1 };
      // A drag that pauses twice, longer than the rest, with the button down.
      controller.pressOrbit(true);
      controller.orbit({ yaw: 0.2, pitch: 0, zoom: 1 }, stored);
      await vi.advanceTimersByTimeAsync(1000);
      controller.orbit({ yaw: 0.4, pitch: 0, zoom: 1 }, stored);
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).not.toHaveBeenCalled();
      // Let go: the rest starts now, and the drag is one capture.
      controller.pressOrbit(false);
      await vi.advanceTimersByTimeAsync(449);
      expect(commits).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).toHaveBeenCalledOnce();
      // A press and a release with no move: nothing more.
      controller.pressOrbit(true);
      controller.pressOrbit(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).toHaveBeenCalledOnce();
      // Pose left with a drag held: the orbit waiting still lands.
      controller.pressOrbit(true);
      controller.orbit({ yaw: 0.6, pitch: 0, zoom: 1 }, stored);
      controller.dispose({ flushOrbit: true });
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not commit a slow orbit after a newer gesture, including a return to the saved view', async () => {
    vi.useFakeTimers();
    try {
      const stepId = await linkedStep();
      const controller = createPoseController(stepId, listener());
      const commit = state().commitDiagramCapture;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const commits = vi.fn(async (...args: Parameters<typeof commit>) => {
        await gate;
        return commit(...args);
      });
      useWorkspaceStore.setState({ commitDiagramCapture: commits });
      const saved = state().diagram;
      const history = state().diagramHistory;
      const stored = { yaw: 0, pitch: 0, zoom: 1 };
      controller.orbit({ ...stored, yaw: 0.4 }, stored);
      await vi.advanceTimersByTimeAsync(450);
      expect(commits).toHaveBeenCalledOnce();
      controller.orbit(stored, stored);
      release();
      await vi.advanceTimersByTimeAsync(1000);
      expect(state().diagram).toBe(saved);
      expect(state().diagramHistory).toBe(history);
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  /** A save of Pose's simulator whose capture is in: its scene, and the positions it was drawn from. */
  const saved = (foldPercent: number, view: DiagramSimulatedView, shape?: DiagramSavedShape) => ({
    foldPercent,
    view,
    capture: Promise.resolve({ scene: sheetWithCrease(), ...(shape ? { shape } : {}) }),
  });
  const positions = (state: string, settled = true): DiagramSavedShape => ({
    sheet: 'sk1:sheet',
    state,
    settled,
  });
  /** The step shown Simulated, at a fold % and camera. */
  const showSimulated = (stepId: string, foldPercent: number, view: DiagramSimulatedView) =>
    useWorkspaceStore.setState({
      diagram: {
        ...state().diagram!,
        steps: stepsIn(state().diagram!).map((step) =>
          step.id === stepId && step.source?.kind === 'cp'
            ? {
                ...step,
                source: { ...step.source, render: { mode: 'simulated', foldPercent, view } },
              }
            : step
        ),
      },
    });

  it('commits every save of Pose’s simulator, its positions with it, one undo step each (D19)', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    // Shown as its crease pattern: a save of a simulator it left is nothing.
    expect(controller.wantsSave(false)).toBe(false);
    const past = state().diagramHistory.past.length;
    await controller.simulate(saved(40, view, positions('ss1:AAAAAA==')));
    expect(state().diagramHistory.past.length).toBe(past);

    // Shown Simulated: saved at 40%, positions and all.
    showSimulated(stepId, 0, view);
    const before = state().diagramHistory.past.length;
    await controller.simulate(saved(40, view, positions('ss1:AAAAAA==', false)));
    expect(render(stepId)).toMatchObject({
      render: { mode: 'simulated', foldPercent: 40, view, shape: positions('ss1:AAAAAA==', false) },
    });
    expect(state().diagramHistory.past.length).toBe(before + 1);

    // 45 → 100 → 45: the same fold % and camera, another shape — saved.
    await controller.simulate(saved(40, view, positions('ss1:AACAPw==')));
    expect(render(stepId)).toMatchObject({ render: { shape: positions('ss1:AACAPw==') } });
    expect(state().diagramHistory.past.length).toBe(before + 2);

    // The very picture and positions it has: no undo step.
    await controller.simulate(saved(40, view, positions('ss1:AACAPw==')));
    expect(state().diagramHistory.past.length).toBe(before + 2);

    // Positions the simulator could not read: the step is saved without them.
    await controller.simulate(saved(40, { ...view, yaw: 1 }));
    expect((render(stepId) as DiagramCpSource).render).not.toHaveProperty('shape');
    controller.dispose();
  });

  it('says what the hands left on each Simulated picture it saves: a pose over pins, or neither', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const pins = encodeSheetPoints([
      [0.25, 0.5, 0],
      [0.75, 0.5, 0],
    ]);
    const posed = analytics.trackDiagramPicturePosed.mock.calls.length;
    await controller.simulate(saved(40, view, positions('ss1:AAAAAA==')));
    await controller.simulate(saved(40, view, { ...positions('ss1:AAAAAA=='), pins }));
    await controller.simulate(saved(40, view, { ...positions('ss1:AACAPw=='), pins, posed: true }));
    await controller.simulate(saved(40, view, { ...positions('ss1:AAAAAA=='), posed: true }));
    // Never which faces, nor how many.
    expect(analytics.trackDiagramPicturePosed.mock.calls.slice(posed)).toEqual([
      ['simulate', 'simulated', { hand: 'none' }],
      ['simulate', 'simulated', { hand: 'pinned' }],
      ['simulate', 'simulated', { hand: 'posed' }],
      ['simulate', 'simulated', { hand: 'posed' }],
    ]);
    controller.dispose();
  });

  it('says what turned the model in a save Turn Model’s turn is in, a save like any other', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    const orient = [0, -1, 0, 1, 0, 0, 0, 0, 1] as const;
    showSimulated(stepId, 0, view);
    const posed = analytics.trackDiagramPicturePosed.mock.calls.length;
    const past = state().diagramHistory.past.length;
    await controller.simulate({
      ...saved(40, { ...view, orient }, positions('ss1:AAAAAA==')),
      turned: 'rings',
    });
    expect(render(stepId)).toMatchObject({
      render: { foldPercent: 40, view: { ...view, orient } },
    });
    expect(state().diagramHistory.past.length).toBe(past + 1);
    await controller.simulate(saved(60, { ...view, orient }, positions('ss1:AACAPw==')));
    expect(analytics.trackDiagramPicturePosed.mock.calls.slice(posed)).toEqual([
      ['simulate', 'simulated', { turnInput: 'rings', hand: 'none' }],
      ['simulate', 'simulated', { hand: 'none' }],
    ]);
    controller.dispose();
  });

  it('gives the step a light a save carries, with its picture, as one undo step "Change light" (diagram-step-light D7)', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    await controller.simulate(saved(40, view, positions('ss1:AAAAAA==')));
    const before = state().diagramHistory.past.length;
    const posed = analytics.trackDiagramPicturePosed.mock.calls.length;
    const light = { enabled: false, azimuth: 10, elevation: 20 };
    const lightOf = () => stepsIn(state().diagram!).find((step) => step.id === stepId)!.light;
    // The same paper, shown the same: the light is the change.
    await controller.simulate({ ...saved(40, view, positions('ss1:AAAAAA==')), light });
    expect(lightOf()).toEqual(light);
    expect(state().diagramHistory.past.length).toBe(before + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change light');
    // Counted by the Light row, not as a pose.
    expect(analytics.trackDiagramPicturePosed.mock.calls.length).toBe(posed);
    // The light it has now, given again by a save that was drawn while it was on its way.
    await controller.simulate({ ...saved(60, view, positions('ss1:AACAPw==')), light });
    expect(lightOf()).toEqual(light);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Adjust pose');
    expect(analytics.trackDiagramPicturePosed.mock.calls.length).toBe(posed + 1);
    state().undoDiagram();
    state().undoDiagram();
    expect(lightOf()).toBeUndefined();
    controller.dispose();
  });

  it('keeps Folded layer order as a save’s view had it, and the step’s own when a save does not say', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const kept = () => (render(stepId) as DiagramCpSource).render;
    const posed = analytics.trackDiagramPicturePosed.mock.calls.length;
    // Its switch's own save: counted by the switch.
    await controller.simulate({ ...saved(40, view), foldedOrder: true, counted: true });
    expect(kept()).toMatchObject({ foldedOrder: true });
    expect(analytics.trackDiagramPicturePosed.mock.calls.length).toBe(posed);
    await controller.simulate(saved(60, view));
    expect(kept()).toMatchObject({ foldPercent: 60, foldedOrder: true });
    expect(analytics.trackDiagramPicturePosed.mock.calls.length).toBe(posed + 1);
    await controller.simulate({ ...saved(60, view), foldedOrder: false });
    expect(kept()).not.toHaveProperty('foldedOrder');
    state().undoDiagram();
    expect(kept()).toMatchObject({ foldPercent: 60, foldedOrder: true });
    controller.dispose();
  });

  it('gives the step the view a save was turned to, and its light, as one undo step "Apply view", counted as no pose', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    await controller.simulate(saved(40, view, positions('ss1:AAAAAA==')));
    const past = state().diagramHistory.past.length;
    const posed = analytics.trackDiagramPicturePosed.mock.calls.length;
    const light = { enabled: true, azimuth: 10, elevation: 20 };
    const turned = { ...view, yaw: 2 };
    // Folded on in Pose since it was saved: what it shows is what is saved.
    const applied = { ...saved(65, turned, positions('ss1:AACAPw==')), light, viewApplied: true };
    const outcome = await controller.simulate(applied as SimulatedSave);
    expect(outcome).toMatchObject({ status: 'captured', changed: true });
    expect(appliedViewOf(outcome)).toBe('applied');
    expect(render(stepId)).toMatchObject({
      render: { foldPercent: 65, view: turned, shape: positions('ss1:AACAPw==') },
    });
    expect(stepsIn(state().diagram!).find((step) => step.id === stepId)!.light).toEqual(light);
    expect(
      state()
        .diagramHistory.past.slice(past)
        .map((entry) => entry.label)
    ).toEqual(['Apply view']);
    expect(analytics.trackDiagramPicturePosed.mock.calls.length).toBe(posed);
    // Saved so already: nothing recorded, and said so.
    expect(appliedViewOf(await controller.simulate(applied as SimulatedSave))).toBe('same');
    expect(state().diagramHistory.past.length).toBe(past + 1);
    controller.dispose();
  });

  it('wants a save of an untouched view only when the step’s picture is out of date (Pose again)', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    // A picture of the crease pattern, shown Simulated: out of date.
    expect(controller.wantsSave(true)).toBe(true);
    await controller.simulate(saved(40, view, positions('ss1:AAAAAA==')));
    // Saved here: the view it opens on is the step as it is.
    expect(controller.wantsSave(false)).toBe(true);
    expect(controller.wantsSave(true)).toBe(false);
    // Its pattern changed since: the view it opens on is saved again.
    useWorkspaceStore.setState({
      diagram: {
        ...state().diagram!,
        steps: stepsIn(state().diagram!).map((step) =>
          step.id === stepId && step.source?.kind === 'cp'
            ? { ...step, source: { ...step.source, fingerprint: 'before' } }
            : step
        ),
      },
    });
    await vi.waitFor(() => expect(controller.wantsSave(true)).toBe(true));
    controller.dispose();
  });

  it('replaces an earlier build’s picture once, its marks where they are and in step', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    const shown = saved(40, view, positions('ss1:AACAPw=='));
    showSimulated(stepId, 0, view);
    await controller.simulate(shown);
    const step = () => stepsIn(state().diagram!).find(({ id }) => id === stepId)!;
    const now = step();
    const picture = now.picture as DiagramScenePicture;
    // As an earlier build left it: the same paper, painted another way, and a mark on it.
    const older = {
      ...now,
      picture: {
        ...picture,
        sceneJson: storedSceneJson(sheetWithCrease('valley'))!,
        key: 'scene-older',
      },
      annotations: [
        { id: 'a-1', kind: 'valley-line', from: [0.1, 0.2], to: [0.5, 0.2] },
      ] satisfies KnownDiagramAnnotation[],
      annotatedPictureKey: 'scene-older',
    };
    useWorkspaceStore.setState({ diagram: { ...state().diagram!, steps: [older] } });
    const past = state().diagramHistory.past.length;
    // Out of date in nothing the app says.
    expect(controller.wantsSave(true)).toBe(false);

    await controller.simulate({ ...shown, replaces: older.picture });
    expect(step().picture).toEqual(picture);
    expect(step().source).toEqual(now.source);
    expect(step().annotations).toEqual(older.annotations);
    expect(annotationsOutOfStep(step())).toBe(false);
    expect(
      state()
        .diagramHistory.past.slice(past)
        .map((entry) => entry.label)
    ).toEqual(['Adjust pose']);

    // Left again: drawn as it is, or not at all, it is not captured, and nothing is said.
    const changed = vi.fn();
    const stop = useWorkspaceStore.subscribe(changed);
    const again = { ...shown, replaces: step().picture as DiagramScenePicture };
    await controller.simulate(again);
    await controller.simulate({ ...again, capture: Promise.resolve(null) });
    // Nor is one the step took another in place of while it was drawn.
    await controller.simulate({ ...shown, replaces: older.picture });
    stop();
    expect(changed).not.toHaveBeenCalled();
    expect(toasts.error).not.toHaveBeenCalled();
    state().undoDiagram();
    expect(step()).toEqual(older);
    controller.dispose();
  });

  it('commits the newest save that came while one was committed, not refused as busy', async () => {
    const stepId = await linkedStep();
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const controller = createPoseController(stepId, listener());
    let release = () => {};
    const slow = new Promise<{ scene: ReturnType<typeof sheetWithCrease> }>(
      (resolve) => (release = () => resolve({ scene: sheetWithCrease() }))
    );
    const past = state().diagramHistory.past.length;
    const first = controller.simulate({ foldPercent: 20, view, capture: slow });
    // Taken up, and waiting for its capture.
    await Promise.resolve();
    // Two more while the first is in: only the newest follows it.
    const passedOver = controller.simulate(saved(30, view));
    const last = controller.simulate(saved(40, view));
    // Told at once that it came to nothing.
    expect(await passedOver).toBeNull();
    release();
    expect(await first).toMatchObject({ status: 'captured', changed: true });
    expect(await last).toMatchObject({ status: 'captured', changed: true });
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 40 } });
    expect(state().diagramHistory.past.length).toBe(past + 2);
    controller.dispose();
  });

  it('tells its asker of a save that failed, and commits the newest waiting behind it all the same', async () => {
    const stepId = await linkedStep();
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const controller = createPoseController(stepId, listener());
    let fail = () => {};
    const lost = new Promise<never>((_, reject) => (fail = () => reject(new Error('worker lost'))));
    const first = controller.simulate({ foldPercent: 20, view, capture: lost });
    await Promise.resolve();
    const last = controller.simulate(saved(40, view));
    fail();
    await expect(first).rejects.toThrow('worker lost');
    expect(await last).toMatchObject({ status: 'captured', changed: true });
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 40 } });
    // And the next is taken up as ever.
    expect(await controller.simulate(saved(60, view))).toMatchObject({ status: 'captured' });
    controller.dispose();
  });

  it('records one Adjust pose when Pose is left while its hand commit is on its way, the leave saving the same paper', async () => {
    const stepId = await linkedStep();
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const controller = createPoseController(stepId, listener());
    const shape = { ...positions('ss1:AACAPw=='), pins: encodeSheetPoints([[0.25, 0.5, 0]]) };
    let release = () => {};
    const slow = new Promise<{
      scene: ReturnType<typeof sheetWithCrease>;
      shape: DiagramSavedShape;
    }>((resolve) => (release = () => resolve({ scene: sheetWithCrease(), shape })));
    const past = state().diagramHistory.past.length;
    // The hand's commit, taken up and still on its way…
    const commit = controller.simulate({ foldPercent: 40, view, capture: slow });
    await Promise.resolve();
    // …when Pose is left: its save is of the same paper, at rest, at the same fold % and camera.
    const leave = controller.simulate(saved(40, view, shape));
    release();
    await commit;
    await leave;
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 40, view, shape } });
    expect(
      state()
        .diagramHistory.past.slice(past)
        .map((entry) => entry.label)
    ).toEqual(['Adjust pose']);
    controller.dispose();
  });

  it('lands the save Pose asked for as it closed, though the controller goes in the same moment', async () => {
    const stepId = await linkedStep();
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const controller = createPoseController(stepId, listener());
    let release = () => {};
    const capture = new Promise<{
      scene: ReturnType<typeof sheetWithCrease>;
      shape: DiagramSavedShape;
    }>(
      (resolve) =>
        (release = () =>
          resolve({ scene: sheetWithCrease(), shape: positions('ss1:AAAAAA==', false) }))
    );
    // The view's leave, then the panel letting the step's controller go (another step opened).
    const landing = controller.simulate({ foldPercent: 35, view, capture });
    controller.dispose({ flushOrbit: true });
    release();
    await landing;
    await vi.waitFor(() =>
      expect(render(stepId)).toMatchObject({
        render: { foldPercent: 35, shape: positions('ss1:AAAAAA==', false) },
      })
    );
  });

  it('lands a save over the one its step was just left with, which landed while its own picture was drawn', async () => {
    const stepId = await linkedStep();
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const slowly = () => {
      let release = () => {};
      const capture = new Promise<{ scene: ReturnType<typeof sheetWithCrease> }>(
        (resolve) => (release = () => resolve({ scene: sheetWithCrease() }))
      );
      return { capture, release: () => release() };
    };
    const [older, newer] = [slowly(), slowly()];
    const left = createPoseController(stepId, listener());
    const leave = left.simulate({ foldPercent: 40, view, capture: older.capture });
    left.dispose({ flushOrbit: true });
    const back = createPoseController(stepId, listener());
    const save = back.simulate({ foldPercent: 60, view, capture: newer.capture });
    await Promise.resolve();
    older.release();
    await leave;
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 40 } });
    newer.release();
    await save;
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 60 } });
    back.dispose();
  });

  it('waits for a capture begun outside Pose, and drops a save of the step before what that made of it', async () => {
    const stepId = await linkedStep();
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const controller = createPoseController(stepId, listener());
    const captures = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };
    const whileCaptured = async (foldPercent: number, change: () => void) => {
      expect('status' in beginStepCapture(captures, stepId)).toBe(false);
      const save = controller.simulate(saved(foldPercent, view));
      await new Promise((resolve) => setTimeout(resolve, 0));
      change();
      endStepCapture(captures, stepId);
      await save;
    };
    await whileCaptured(40, () => {});
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 40 } });
    const light = { enabled: false, azimuth: 10, elevation: 20 };
    await whileCaptured(60, () => void state().setDiagramStepLight(stepId, light));
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 40 } });
    controller.dispose();
  });

  it('drops a save still waiting when an undo comes, so the undo stands and redo is kept', async () => {
    const stepId = await linkedStep();
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const controller = createPoseController(stepId, listener());
    await controller.simulate(saved(40, view));
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 40 } });

    let release = () => {};
    const slow = new Promise<{ scene: ReturnType<typeof sheetWithCrease> }>(
      (resolve) => (release = () => resolve({ scene: sheetWithCrease() }))
    );
    const first = controller.simulate({ foldPercent: 50, view, capture: slow });
    const waiting = controller.simulate(saved(70, view));
    // Undo, as Pose's key does it: the sessions hear of it first.
    controller.historyMoved();
    act(() => state().undoDiagram());
    expect(await waiting).toBeNull();
    release();
    await first;
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 0 } });
    expect(state().diagramHistory.future.length).toBeGreaterThan(0);
    controller.dispose();
  });

  it('drops one whose picture is still being drawn when the undo takes its step back, and lands it when that is another’s', async () => {
    const stepId = await linkedStep();
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    showSimulated(stepId, 0, view);
    const controller = createPoseController(stepId, listener());
    const undoWhileDrawn = async (foldPercent: number) => {
      let release = () => {};
      const slow = new Promise<{ scene: ReturnType<typeof sheetWithCrease> }>(
        (resolve) => (release = () => resolve({ scene: sheetWithCrease() }))
      );
      const save = controller.simulate({ foldPercent, view, capture: slow });
      // Taken up, and waiting for its picture.
      await Promise.resolve();
      controller.historyMoved();
      act(() => void state().undoDiagram());
      release();
      await save;
    };
    await controller.simulate(saved(40, view));
    await undoWhileDrawn(50);
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 0 } });
    expect(state().diagramHistory.future.length).toBeGreaterThan(0);
    // Another step added since, which this undo takes away.
    const other = state().addDiagramStep()!;
    await undoWhileDrawn(60);
    expect(stepsIn(state().diagram!).map(({ id }) => id)).not.toContain(other);
    expect(render(stepId)).toMatchObject({ render: { foldPercent: 60 } });
    controller.dispose();
  });

  describe('the layers of the finished fold, for a step shown Simulated', () => {
    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    const ask = (controller: ReturnType<typeof createPoseController>) =>
      controller.foldedOrder(new AbortController().signal);
    const answer = (farOver = false) => ({
      kind: 'order',
      order: foldedOrderOfScene(halfFoldOnSheetKernelScene({ farOver })),
    });
    /** A kernel whose folds name their faces on the paper: any order but its first has the far half on top. */
    const kernel = (overrides: Partial<CpCaptureRuntime> = {}) => {
      const { foldToCase } = fakeCaptureRuntime();
      let stepped = false;
      return fakeCaptureRuntime({
        foldToCase: vi.fn(async (...args: Parameters<typeof foldToCase>) => {
          stepped = true;
          return foldToCase(...args);
        }) as typeof foldToCase,
        paperScene: vi.fn(async (handle: number) =>
          halfFoldOnSheetKernelScene({ farOver: stepped || handle === ORDERED_HANDLE })
        ),
        ...overrides,
      });
    };
    /** A kernel whose folds wait to be let land, or for a Stop; `began` waits for that many. */
    const slowKernel = () => {
      const { fold } = fakeCaptureRuntime();
      const folds: { land: () => void; stop: () => void }[] = [];
      bindings.runtime = kernel({
        fold: vi.fn(async (...args: Parameters<typeof fold>) => {
          await new Promise<void>((land, stop) =>
            folds.push({ land, stop: () => stop(foldCancelledError()) })
          );
          return fold(...args);
        }) as typeof fold,
      });
      cancellation.stop = () => folds.at(-1)?.stop();
      const began = (count: number) => vi.waitFor(() => expect(folds).toHaveLength(count));
      return { began, land: () => folds.at(-1)!.land() };
    };
    const patch = (stepId: string, change: Partial<DiagramCpSource>) =>
      useWorkspaceStore.setState({
        diagram: {
          ...state().diagram!,
          steps: stepsIn(state().diagram!).map((step) =>
            step.id === stepId && step.source?.kind === 'cp'
              ? { ...step, source: { ...step.source, ...change } }
              : step
          ),
        },
      });

    beforeEach(() => {
      bindings.runtime = kernel();
      hostEngine.resolveLayerOrder.mockImplementation(async (source: LayerOrderSource) =>
        fakeLayerOrderResolutions.applied(STEP_LAYER_ORDER_IN_SOURCE, source)
      );
    });

    it('reads them off one fold, let go of once read, and commits nothing', async () => {
      const stepId = await linkedStep();
      const controller = createPoseController(stepId, listener());
      // Shown as its crease pattern: no simulator to draw it.
      expect(await ask(controller)).toBeNull();
      expect(bindings.runtime!.fold).not.toHaveBeenCalled();
      showSimulated(stepId, 40, view);
      const before = state().diagramHistory.past.length;
      expect(await ask(controller)).toEqual(answer());
      expect(await ask(controller)).toEqual(answer());
      expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
      expect(foldedFigureHandleRefCount(7)).toBe(0);
      expect(state().diagramHistory.past.length).toBe(before);
      expect(state().diagramCaptures).toEqual({});
      controller.dispose();
    });

    it('takes the order the step was last Folded in, and the one chosen for it over that', async () => {
      const stepId = await linkedStep();
      const controller = createPoseController(stepId, listener());
      showSimulated(stepId, 40, view);
      expect(await ask(controller)).toEqual(answer());
      patch(stepId, {
        remembered: {
          folded: { mode: 'folded-flat', side: 'back', rotationDeg: 30, foldCase: 2 },
        },
      });
      expect(await ask(controller)).toEqual(answer(true));
      expect(bindings.runtime!.foldToCase).toHaveBeenCalledExactlyOnceWith(7, 2);
      expect(bindings.runtime!.foldWithOrder).not.toHaveBeenCalled();
      patch(stepId, { layerOrder: stepLayerOrderJson() });
      expect(await ask(controller)).toEqual(answer(true));
      expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledOnce();
      expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
      controller.dispose();
    });

    it('says a step whose creases fold in 3D has none, without folding it', async () => {
      const stepId = await linkedStep();
      const controller = createPoseController(stepId, listener());
      showSimulated(stepId, 40, view);
      useWorkspaceStore.setState({
        oristudioCpDocument: {
          handle: 1,
          document: cpDocument(undefined, (cp, id) =>
            id === 8 ? { ...cp, fold_magnitude: 90 } : cp
          ),
          geometry: null,
        } as unknown as OristudioCpDocumentState,
      });
      expect(await ask(controller)).toEqual({ kind: 'no-order', why: 'spatial' });
      expect(bindings.runtime!.fold).not.toHaveBeenCalled();
      expect(bindings.runtime!.fold3d).not.toHaveBeenCalled();
      controller.dispose();
    });

    it('says a flat fold the kernel finds no order for has none', async () => {
      // As the kernel draws it: opaque, though nothing says what lies on what.
      const none = { displayStyle: 'Paper5' as const, outcome: 'NoSolutions' as const };
      bindings.runtime = kernel({
        fold: vi.fn(async () => ({ handle: 7, discoveredCases: 0, ...none })),
      });
      const stepId = await linkedStep();
      const controller = createPoseController(stepId, listener());
      showSimulated(stepId, 40, view);
      expect(await ask(controller)).toEqual({ kind: 'no-order', why: 'none' });
      expect(bindings.runtime!.paperScene).not.toHaveBeenCalled();
      expect(foldedFigureHandleRefCount(7)).toBe(0);
      controller.dispose();
    });

    it('leaves the step and its record alone when its chosen order cannot be shown, and asks again next time', async () => {
      const stepId = await linkedStep();
      patch(stepId, { layerOrder: stepLayerOrderJson() });
      showSimulated(stepId, 40, view);
      const controller = createPoseController(stepId, listener());
      const before = state().diagram;
      hostEngine.resolveLayerOrder.mockImplementation(async () =>
        fakeLayerOrderResolutions.kept('clash', STEP_LAYER_ORDER_IN_SOURCE)
      );
      expect(await ask(controller)).toEqual({ kind: 'no-order', why: 'unread' });
      expect(state().diagram).toBe(before);
      expect(toasts.message).not.toHaveBeenCalled();
      hostEngine.resolveLayerOrder.mockImplementation(async (source: LayerOrderSource) =>
        fakeLayerOrderResolutions.applied(STEP_LAYER_ORDER_IN_SOURCE, source)
      );
      expect(await ask(controller)).toEqual(answer(true));
      controller.dispose();
    });

    it('leaves on the step’s record what reading it found, with a view saved in its order', async () => {
      const flagged = stepLayerOrderJson({
        ...STEP_LAYER_ORDER,
        attention: { reason: 'timeout', count: 1 },
      });
      const stepId = await linkedStep();
      patch(stepId, { layerOrder: flagged });
      showSimulated(stepId, 40, view);
      const controller = createPoseController(stepId, listener());
      const layerOrder = () => (render(stepId) as DiagramCpSource).layerOrder;
      await controller.simulate(saved(45, view));
      expect(await ask(controller)).toEqual(answer(true));
      // Drawn by depth, the view says nothing of it.
      await controller.simulate({ ...saved(50, view), foldedOrder: false });
      expect(layerOrder()).toBe(flagged);
      await controller.simulate({ ...saved(60, view), foldedOrder: true });
      expect(layerOrder()).toBe(stepLayerOrderJson());
      controller.dispose();
    });

    it('says they could not be read when its fold is stopped, or fails', async () => {
      const { began } = slowKernel();
      const stepId = await linkedStep();
      showSimulated(stepId, 40, view);
      const controller = createPoseController(stepId, listener());
      const stopped = ask(controller);
      await began(1);
      // The Stop on the step's card.
      expect(state().stopDiagramCapture(stepId)).toBe(true);
      expect(await stopped).toEqual({ kind: 'no-order', why: 'unread' });
      bindings.runtime!.fold = vi.fn(async () => {
        throw new Error('no fold');
      });
      expect(await ask(controller)).toEqual({ kind: 'no-order', why: 'unread' });
      expect(toasts.error).not.toHaveBeenCalled();
      controller.dispose();
    });

    it('stops its fold when it is let go of, and answers nothing', async () => {
      const { began } = slowKernel();
      const stepId = await linkedStep();
      showSimulated(stepId, 40, view);
      const controller = createPoseController(stepId, listener());
      const hold = new AbortController();
      const reading = controller.foldedOrder(hold.signal);
      await began(1);
      hold.abort();
      // Ended by the Stop: never let land.
      expect(await reading).toBeNull();
      expect(state().diagramCaptures).toEqual({});
      // Let go of before it was asked: not folded at all.
      expect(await controller.foldedOrder(hold.signal)).toBeNull();
      expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
      controller.dispose();
    });

    it('folds again when an undo stopped its fold, the step still Simulated', async () => {
      const { began, land } = slowKernel();
      const stepId = await linkedStep();
      showSimulated(stepId, 40, view);
      const controller = createPoseController(stepId, listener());
      const reading = ask(controller);
      await began(1);
      controller.historyMoved();
      await began(2);
      land();
      expect(await reading).toEqual(answer());
      controller.dispose();
    });

    it('restores the order chosen for it again when an undo stopped that; the card’s Stop says it could not be read', async () => {
      let restores = 0;
      let applies = false;
      // As the host engine answers: a Stop ends the restore, and says nothing about the order.
      hostEngine.resolveLayerOrder.mockImplementation(
        async (
          source: LayerOrderSource,
          _record: unknown,
          _limits: unknown,
          { signal }: { signal: AbortSignal }
        ) => {
          restores += 1;
          if (applies) return fakeLayerOrderResolutions.applied(STEP_LAYER_ORDER_IN_SOURCE, source);
          return new Promise((resolve) =>
            signal.addEventListener('abort', () => resolve({ outcome: 'cancelled' }))
          );
        }
      );
      const stepId = await linkedStep();
      patch(stepId, { layerOrder: stepLayerOrderJson() });
      showSimulated(stepId, 40, view);
      const before = state().diagram;
      const controller = createPoseController(stepId, listener());
      const stopped = ask(controller);
      await vi.waitFor(() => expect(restores).toBe(1));
      expect(state().stopDiagramCapture(stepId)).toBe(true);
      expect(await stopped).toEqual({ kind: 'no-order', why: 'unread' });

      const reading = ask(controller);
      await vi.waitFor(() => expect(restores).toBe(2));
      applies = true;
      controller.historyMoved();
      expect(await reading).toEqual(answer(true));
      expect(restores).toBe(3);
      expect(state().diagram).toBe(before);
      controller.dispose();
    });

    it('waits for a capture of the step still landing, and a save that comes meanwhile waits for it', async () => {
      const { began, land } = slowKernel();
      const stepId = await linkedStep();
      showSimulated(stepId, 0, view);
      const controller = createPoseController(stepId, listener());
      const captures = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };
      const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
      // A Refresh, begun outside Pose, and another that waits for it too and takes the step first.
      expect('status' in beginStepCapture(captures, stepId)).toBe(false);
      const second = stepCaptureOver(stepId).then(() => beginStepCapture(captures, stepId));
      const reading = ask(controller);
      await settle();
      endStepCapture(captures, stepId);
      expect('status' in (await second)).toBe(false);
      await settle();
      expect(bindings.runtime!.fold).not.toHaveBeenCalled();
      endStepCapture(captures, stepId);
      await began(1);
      const save = controller.simulate({ ...saved(40, view), foldedOrder: true });
      await settle();
      expect(render(stepId)).toMatchObject({ render: { foldPercent: 0 } });
      land();
      expect(await reading).toEqual(answer());
      await save;
      expect(render(stepId)).toMatchObject({ render: { foldPercent: 40, foldedOrder: true } });
      controller.dispose();
    });

    it('takes the step after a capture of it by turns with a save that waits for the same one, neither lost', async () => {
      const stepId = await linkedStep();
      showSimulated(stepId, 0, view);
      const controller = createPoseController(stepId, listener());
      const captures = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };
      expect('status' in beginStepCapture(captures, stepId)).toBe(false);
      const reading = ask(controller);
      const save = controller.simulate(saved(40, view));
      await new Promise((resolve) => setTimeout(resolve, 0));
      endStepCapture(captures, stepId);
      expect(await reading).toEqual(answer());
      await save;
      expect(render(stepId)).toMatchObject({ render: { foldPercent: 40 } });
      controller.dispose();
    });

    it('waits, for a step opened again as it is left, until the save it was left with has landed', async () => {
      const stepId = await linkedStep();
      showSimulated(stepId, 0, view);
      const left = createPoseController(stepId, listener());
      let release = () => {};
      const slow = new Promise<{ scene: ReturnType<typeof sheetWithCrease> }>(
        (resolve) => (release = () => resolve({ scene: sheetWithCrease() }))
      );
      const save = left.simulate({ foldPercent: 40, view, foldedOrder: true, capture: slow });
      left.dispose({ flushOrbit: true });
      const back = createPoseController(stepId, listener());
      let read = false;
      const reading = ask(back).finally(() => (read = true));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(read).toBe(false);
      expect(bindings.runtime!.fold).not.toHaveBeenCalled();
      release();
      await save;
      expect(render(stepId)).toMatchObject({ render: { foldPercent: 40, foldedOrder: true } });
      expect(await reading).toEqual(answer());
      back.dispose();
    });

    it('reads them in a diagram this build may not change, and saves nothing there', async () => {
      const stepId = await linkedStep();
      showSimulated(stepId, 0, view);
      useWorkspaceStore.setState({ diagramReadOnly: true });
      const before = state().diagram;
      const controller = createPoseController(stepId, listener());
      expect(await ask(controller)).toEqual(answer());
      await controller.simulate(saved(40, view));
      expect(state().diagram).toBe(before);
      controller.dispose();
    });

    it('drops a save still waiting for it when an undo comes', async () => {
      const { began, land } = slowKernel();
      const stepId = await linkedStep();
      showSimulated(stepId, 0, view);
      const controller = createPoseController(stepId, listener());
      await controller.simulate(saved(40, view));
      await controller.simulate(saved(60, view));
      const reading = ask(controller);
      await began(1);
      const save = controller.simulate(saved(80, view));
      await new Promise((resolve) => setTimeout(resolve, 0));
      controller.historyMoved();
      expect(state().undoDiagram()).toBe(true);
      await began(2);
      land();
      await Promise.all([reading, save]);
      expect(render(stepId)).toMatchObject({ render: { foldPercent: 40 } });
      controller.dispose();
    });
  });

  // Done, or Next step, while a verb folded: the fold landed into a session
  // nothing referenced and was held for the life of the document.
  it('stops its own fold when the detail closes, frees what lands, and says nothing', async () => {
    const stepId = await linkedStep();
    let land!: () => void;
    let started!: () => void;
    const folding = new Promise<void>((resolve) => (started = resolve));
    const fake = fakeCaptureRuntime();
    const fold = fake.fold;
    bindings.runtime = fakeCaptureRuntime({
      fold: vi.fn(async (...args: Parameters<typeof fold>) => {
        started();
        await new Promise<void>((resolve) => (land = resolve));
        return fold(...args);
      }) as typeof fold,
    });
    const stop = vi.fn(state().stopDiagramCapture);
    useWorkspaceStore.setState({ stopDiagramCapture: stop });
    const controller = createPoseController(stepId, listener());
    const running = controller.run({ verb: 'show-folded' });
    await folding;
    controller.dispose();
    expect(stop).toHaveBeenCalledWith(stepId);
    land();
    await running;
    expect(foldedFigureHandleRefCount(7)).toBe(0);
    expect(toasts.error).not.toHaveBeenCalled();
    expect(render(stepId)).toMatchObject({ render: { mode: 'crease-pattern' } });
    expect(state().diagramCaptures).toEqual({});
  });

  it('stops no capture it did not start when the detail closes', async () => {
    const stepId = await linkedStep();
    const stop = vi.fn();
    useWorkspaceStore.setState({ stopDiagramCapture: stop });
    createPoseController(stepId, listener()).dispose();
    expect(stop).not.toHaveBeenCalled();
  });

  it('leaves a capture it did not start to its guard at an undo: landed when that was another step’s, refused when it took this one back', async () => {
    const stepId = await linkedStep();
    const stop = vi.fn(state().stopDiagramCapture);
    useWorkspaceStore.setState({ stopDiagramCapture: stop });
    const controller = createPoseController(stepId, listener());
    /** Show as Folded from the step's card, the last change undone while the kernel folds. */
    const undoneWhileFolding = async () => {
      const { fold } = fakeCaptureRuntime();
      let land!: () => void;
      const folding = new Promise<void>((started) => {
        bindings.runtime = fakeCaptureRuntime({
          fold: vi.fn(async (...args: Parameters<typeof fold>) => {
            started();
            await new Promise<void>((resolve) => (land = resolve));
            return fold(...args);
          }) as typeof fold,
        });
      });
      const shown = state().captureDiagramStep(stepId, {
        scope: { kind: 'segment', region: regionReferenceFor(left!) },
        render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
        kind: 'diagram-capture',
        label: 'Show folded',
        hold: followSheetHold(render(stepId) as DiagramCpSource),
      });
      await folding;
      controller.historyMoved();
      act(() => void state().undoDiagram());
      await new Promise((resolve) => setTimeout(resolve, 0));
      land();
      return shown;
    };
    const other = state().addDiagramStep()!;
    expect(await undoneWhileFolding()).toMatchObject({ status: 'captured' });
    expect(stepsIn(state().diagram!).map(({ id }) => id)).not.toContain(other);
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-flat' } });
    // Now its own. Not `stopped`, which would end a run over the steps after it.
    expect(await undoneWhileFolding()).toEqual({ status: 'discarded' });
    expect(render(stepId)).toMatchObject({ render: { mode: 'crease-pattern' } });
    expect(stop).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('gives up on a fold the engine was lost under, and says so', async () => {
    const stepId = await linkedStep();
    let started!: () => void;
    const folding = new Promise<void>((resolve) => {
      started = resolve;
    });
    bindings.runtime = fakeCaptureRuntime({
      fold: vi.fn(async () => {
        started();
        return new Promise<never>(() => {});
      }),
    });
    const controller = createPoseController(stepId, listener());
    const running = controller.run({ verb: 'show-folded' });
    await folding;
    for (const lost of [...engines.listeners]) lost({ engine: 'oristudio-cp' });
    await running;
    expect(state().diagramCaptures).toEqual({});
    expect(toasts.error).toHaveBeenCalledWith(
      'The picture couldn’t be captured',
      expect.anything()
    );
    expect(render(stepId)).toMatchObject({ render: { mode: 'crease-pattern' } });
    controller.engineLost();
    controller.dispose();
  });
});

describe('another step’s view, applied through Pose (Copy view from)', () => {
  const view: DiagramCpRender = {
    mode: 'folded-flat',
    side: 'back',
    rotationDeg: 60,
    foldCase: 1,
  };

  it('captures it once, as one undo step named for Apply, and counts it as no pose', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    const before = state().diagramHistory.past.length;
    const folds = vi.mocked(bindings.runtime!.fold).mock.calls.length;
    analytics.trackDiagramPicturePosed.mockClear();

    const outcome = await controller.run({ verb: 'apply-view', view }, { label: 'Apply view' });
    expect(outcome).toMatchObject({ status: 'captured', changed: true });
    expect(render(stepId)).toMatchObject({
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 60 },
    });
    expect(
      state()
        .diagramHistory.past.slice(before)
        .map((entry) => entry.label)
    ).toEqual(['Apply view']);
    // Turned over on the fold it held: nothing folded again.
    expect(bindings.runtime!.fold).toHaveBeenCalledTimes(folds);
    expect(analytics.trackDiagramPicturePosed).not.toHaveBeenCalled();
    expect(state().diagramCaptures).toEqual({});

    // The view it shows already: captured, and nothing recorded.
    const again = await controller.run({ verb: 'apply-view', view }, { label: 'Apply view' });
    expect(again).toMatchObject({ status: 'captured', changed: false });
    expect(state().diagramHistory.past.length).toBe(before + 1);
    controller.dispose();
  });

  it('commits nothing, and says nothing, for a view the step cannot take as it is shown', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    const before = state().diagramHistory.past.length;
    const outcome = await controller.run({ verb: 'apply-view', view }, { label: 'Apply view' });
    // An outcome of its own, which Copy view from's row says (a Refresh's to sort out).
    expect(outcome).toEqual({ status: 'view-refused' });
    expect(appliedViewOf(outcome)).toBe('refused');
    expect(render(stepId)).toMatchObject({ render: { mode: 'crease-pattern' } });
    expect(state().diagramHistory.past.length).toBe(before);
    expect(bindings.runtime!.fold).not.toHaveBeenCalled();
    expect(toasts.error).not.toHaveBeenCalled();
    expect(toasts.message).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('reads the flat fold it holds, before any turn, for a step whose picture keeps no faces', async () => {
    // A fold whose every point is named on the sheet, as a carry reads it.
    bindings.runtime = fakeCaptureRuntime({
      paperScene: vi.fn(async () => halfFoldOnSheetKernelScene()),
    });
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    // Shown as its crease pattern: no flat fold to read.
    expect(await controller.heldFlatFold()).toBeNull();
    flatInTheFile(stepId);
    const before = state().diagramHistory.past.length;
    const fold = await controller.heldFlatFold();
    expect(fold?.faces.filter((face) => face.map !== null)).toHaveLength(2);
    expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
    // A capture with nothing to commit.
    expect(state().diagramHistory.past.length).toBe(before);
    expect(state().diagramCaptures).toEqual({});
    controller.dispose();
  });
});

/** A linked step shown flat, spread or not, as a file would hold it, and no fold held yet. */
function flatInTheFile(stepId: string, spread?: DiagramLayerSpread) {
  useWorkspaceStore.setState({
    diagram: {
      ...state().diagram!,
      steps: stepsIn(state().diagram!).map((step) =>
        step.id === stepId && step.source?.kind === 'cp'
          ? {
              ...step,
              source: {
                ...step.source,
                render: {
                  mode: 'folded-flat',
                  side: 'front',
                  rotationDeg: 0,
                  foldCase: 1,
                  ...(spread ? { spread } : {}),
                },
              },
            }
          : step
      ),
    },
  });
}

describe('turning a step on the Rotation slider', () => {
  const turnOf = (stepId: string) => {
    const source = render(stepId);
    return source?.kind === 'cp' &&
      (source.render.mode === 'folded-flat' || source.render.mode === 'crease-pattern')
      ? source.render.rotationDeg
      : undefined;
  };
  const heard = () => ({ ...listener(), turn: vi.fn() });
  const keyOf = (stepId: string) => {
    const source = render(stepId);
    if (source?.kind !== 'cp') throw new Error('linked');
    return linkedFoldKey(stepId, source);
  };

  it('previews a flat fold’s turn from the held fold with no call to the kernel, and commits it once, counted with how', async () => {
    const stepId = await linkedStep();
    const listening = heard();
    const controller = createPoseController(stepId, listening);
    await controller.run({ verb: 'show-folded' });
    // Unspread: the picture is the held fold's, drawn again at each turn.
    await controller.run({ verb: 'spread-layers' });
    const reads = vi.mocked(bindings.runtime!.paperScene).mock.calls.length;
    const folds = vi.mocked(bindings.runtime!.fold).mock.calls.length;
    const past = state().diagramHistory.past.length;
    const posed = analytics.trackDiagramPicturePosed.mock.calls.length;

    for (const turn of [10, 45, 90]) controller.previewTurn(turn);
    expect(listening.turn).toHaveBeenCalledTimes(3);
    expect(listening.turn).toHaveBeenLastCalledWith(
      { turn: 90, picture: expect.objectContaining({ kind: 'scene' }) },
      keyOf(stepId)
    );
    // Each move a picture of its own, and nothing committed or asked of the kernel.
    const pictures = listening.turn.mock.calls.map(([preview]) => preview.picture.sceneJson);
    expect(new Set(pictures).size).toBe(3);
    expect(state().diagramHistory.past.length).toBe(past);
    expect(bindings.runtime!.paperScene).toHaveBeenCalledTimes(reads);

    await controller.commitTurn(90, 'stop');
    expect(turnOf(stepId)).toBe(90);
    expect(state().diagramHistory.past.length).toBe(past + 1);
    expect(bindings.runtime!.fold).toHaveBeenCalledTimes(folds);
    expect(listening.turn).toHaveBeenLastCalledWith(null, null);
    expect(analytics.trackDiagramPicturePosed.mock.calls.slice(posed)).toEqual([
      ['rotate_to', 'flat', { turnedBy: 'stop' }],
    ]);
    controller.dispose();
  });

  it('folds for a preview when it holds nothing yet, and commits after that fold rather than refused as busy', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId);
    const listening = heard();
    const controller = createPoseController(stepId, listening);
    controller.previewTurn(30);
    // Nothing held: the turn now, the picture once the fold is.
    expect(listening.turn).toHaveBeenNthCalledWith(1, { turn: 30, picture: null }, keyOf(stepId));
    await controller.commitTurn(30, 'slider');
    expect(listening.turn).toHaveBeenCalledWith(
      { turn: 30, picture: expect.objectContaining({ kind: 'scene' }) },
      expect.any(String)
    );
    expect(turnOf(stepId)).toBe(30);
    expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
    expect(listening.turn).toHaveBeenLastCalledWith(null, null);
    controller.dispose();
  });

  it('draws no picture for a Default spread, whose live view turns itself', async () => {
    const stepId = await linkedStep();
    const listening = heard();
    const controller = createPoseController(stepId, listening);
    await controller.run({ verb: 'show-folded' });
    const source = render(stepId);
    // A fresh fold starts its Default spread at the shared scale, as every new Diagram spread does.
    expect(
      source?.kind === 'cp' && source.render.mode === 'folded-flat' && source.render.spread
    ).toEqual({ ...DEFAULT_CONNECTED_SPREAD, version: 3 });
    controller.previewTurn(-45);
    expect(listening.turn).toHaveBeenLastCalledWith({ turn: -45, picture: null }, keyOf(stepId));
    await controller.commitTurn(315, 'slider');
    expect(turnOf(stepId)).toBe(315);
    controller.dispose();
  });

  it('previews a crease pattern’s turn from its creases, read once, with no fold', async () => {
    const stepId = await linkedStep();
    const listening = heard();
    const controller = createPoseController(stepId, listening);
    controller.previewTurn(45);
    expect(listening.turn).toHaveBeenNthCalledWith(1, { turn: 45, picture: null }, keyOf(stepId));
    await controller.commitTurn(45, 'typed');
    expect(listening.turn).toHaveBeenCalledWith(
      { turn: 45, picture: expect.objectContaining({ kind: 'scene' }) },
      expect.any(String)
    );
    expect(turnOf(stepId)).toBe(45);
    expect(bindings.runtime!.fold).not.toHaveBeenCalled();
    expect(analytics.trackDiagramPicturePosed).toHaveBeenLastCalledWith(
      'rotate_to',
      'crease_pattern',
      { turnedBy: 'typed' }
    );
    controller.dispose();
  });

  it('commits the newest turn when commits race, as one undo step', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, heard());
    const past = state().diagramHistory.past.length;
    await Promise.all(
      [10, 20, 30].map((turn) => {
        controller.previewTurn(turn);
        return controller.commitTurn(turn, 'slider');
      })
    );
    expect(turnOf(stepId)).toBe(30);
    expect(state().diagramHistory.past.length).toBe(past + 1);
    controller.dispose();
  });

  it('holds a spread capture’s fold, with no faces on the paper, to read its stops on, and says what they are read from', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, { kind: 'depth', amount: 0.05, toward: 'down' });
    const listening = { ...heard(), turnMeasure: vi.fn() };
    const controller = createPoseController(stepId, listening);
    const past = state().diagramHistory.past.length;
    await controller.prepareTurnStops();
    expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
    expect(listening.turnMeasure).toHaveBeenLastCalledWith(
      { directions: expect.any(Array), axes: expect.any(Array) },
      keyOf(stepId)
    );
    // Nothing committed; held already, it says so again with no fold.
    expect(state().diagramHistory.past.length).toBe(past);
    await controller.prepareTurnStops();
    expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
    expect(listening.turnMeasure).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  it('takes a drag let go where it began down with nothing committed', async () => {
    const stepId = await linkedStep();
    const listening = heard();
    const controller = createPoseController(stepId, listening);
    const past = state().diagramHistory.past.length;
    controller.previewTurn(20);
    controller.cancelTurn();
    expect(listening.turn).toHaveBeenLastCalledWith(null, null);
    expect(state().diagramHistory.past.length).toBe(past);
    expect(turnOf(stepId)).toBe(0);
    controller.dispose();
  });
});

describe('spreading a flat fold’s layers (Phase 13)', () => {
  const spreadOf = (stepId: string) => {
    const source = render(stepId);
    return source?.kind === 'cp' && source.render.mode === 'folded-flat'
      ? (source.render.spread ?? null)
      : undefined;
  };

  /** Depth, 2.5%, deeper layers down: what Depth starts with when no step before has a depth spread (13g). */
  const DEPTH = { kind: 'depth' as const, amount: 0.025, toward: 'down' as const };
  /**
   * The playground's bird base: what a new flat pose starts with when no step
   * before has a spread (Zach, 2026-10-05), and Affine when none has an affine one.
   */
  const AFFINE = {
    kind: 'affine' as const,
    amount: 0.03,
    keep: 'top' as const,
    skew: 1,
    axisDeg: 81,
  };

  it('previews both reveal coordinates and commits one capture and undo per gesture', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, DEFAULT_CONNECTED_SPREAD);
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    const before = state().diagramHistory.past.length;
    controller.previewSpread({ slider: 'reveal', value: [1, 0.2] });
    controller.previewSpread({ slider: 'reveal', value: [0.4, -0.8] });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        spread: { ...DEFAULT_CONNECTED_SPREAD, reveal: [0.4, -0.8] },
      }),
      expect.any(String)
    );
    expect(state().diagramHistory.past.length).toBe(before);
    await controller.commitSpread();
    expect(spreadOf(stepId)).toEqual({ ...DEFAULT_CONNECTED_SPREAD, reveal: [0.4, -0.8] });
    expect(state().diagramHistory.past.length).toBe(before + 1);
    state().undoDiagram();
    expect(spreadOf(stepId)).toEqual(DEFAULT_CONNECTED_SPREAD);
    controller.dispose();
  });

  it('starts a new flat pose spread — the nearest step before’s, else connected — and turns it off and on, counted with how', async () => {
    const first = await linkedStep();
    const second = await linkedStep();
    expect(stepsIn(state().diagram!).map((step) => step.id)).toEqual([first, second]);
    const one = createPoseController(first, listener());
    await one.run({ verb: 'show-folded' });
    // New steps use connected; an explicitly selected legacy spread still inherits.
    expect(spreadOf(first)).toEqual({ ...DEFAULT_CONNECTED_SPREAD, version: 3 });
    await one.run({ verb: 'spread-kind', kind: 'affine' });
    await one.run({ verb: 'spread-keep', keep: 'bottom' });
    expect(spreadOf(first)).toEqual({ ...AFFINE, keep: 'bottom' });
    one.dispose();

    const two = createPoseController(second, listener());
    await two.run({ verb: 'show-folded' });
    // The step before's.
    expect(spreadOf(second)).toEqual({ ...AFFINE, keep: 'bottom' });
    const past = state().diagramHistory.past.length;
    await two.run({ verb: 'spread-layers' });
    expect(spreadOf(second)).toBeNull();
    await two.run({ verb: 'spread-layers' });
    expect(spreadOf(second)).toEqual({ ...AFFINE, keep: 'bottom' });
    expect(state().diagramHistory.past.length).toBe(past + 2);
    two.dispose();

    expect(analytics.trackDiagramPicturePosed.mock.calls.slice(-4)).toEqual([
      [
        'spread_keep',
        'flat',
        { spread: { kind: 'affine', amount: 0.03, keep: 'bottom', skew: 1, axisDeg: 81 } },
      ],
      ['show_folded', 'flat', {}],
      ['spread_off', 'flat', {}],
      [
        'spread_on',
        'flat',
        { spread: { kind: 'affine', amount: 0.03, keep: 'bottom', skew: 1, axisDeg: 81 } },
      ],
    ]);
  });

  it('keeps a flat fold that has a pose with no spread unspread, through its verbs and Show as and back', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId);
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'rotate-right' });
    expect(spreadOf(stepId)).toBeNull();
    await controller.run({ verb: 'show-crease-pattern' });
    await controller.run({ verb: 'show-folded' });
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-flat', rotationDeg: 15 } });
    expect(spreadOf(stepId)).toBeNull();
    controller.dispose();
  });

  it('switches kind from the nearest step before’s of that kind, else its default, and each kind keeps to its own settings', async () => {
    const first = await linkedStep();
    const second = await linkedStep();
    const one = createPoseController(first, listener());
    await one.run({ verb: 'show-folded' });
    const past = state().diagramHistory.past.length;
    // To depth, which no step before has: its default; and back to affine, which this one had.
    await one.run({ verb: 'spread-kind', kind: 'depth' });
    expect(spreadOf(first)).toEqual(DEPTH);
    await one.run({ verb: 'spread-kind', kind: 'affine' });
    expect(spreadOf(first)).toEqual(AFFINE);
    await one.run({ verb: 'spread-keep', keep: 'bottom' });
    await one.run({ verb: 'spread-skew', skew: 0.456 });
    await one.run({ verb: 'spread-axis', axisDeg: 99.4 });
    await one.run({ verb: 'spread-amount', amount: 0.3 });
    const opened = { ...AFFINE, keep: 'bottom' as const, skew: 0.46, axisDeg: 99, amount: 0.25 };
    expect(spreadOf(first)).toEqual(opened);
    expect(state().diagramHistory.past.length).toBe(past + 6);
    // A depth verb on an affine spread, and the kind it has, change nothing.
    await one.run({ verb: 'spread-direction', toward: 'left' });
    await one.run({ verb: 'spread-kind', kind: 'affine' });
    expect(spreadOf(first)).toEqual(opened);
    expect(state().diagramHistory.past.length).toBe(past + 6);
    expect(analytics.trackDiagramPicturePosed.mock.calls.slice(-6)).toEqual([
      ['spread_kind', 'flat', { spread: { kind: 'depth', direction: 'down', amount: 0.025 } }],
      [
        'spread_kind',
        'flat',
        { spread: { kind: 'affine', amount: 0.03, keep: 'top', skew: 1, axisDeg: 81 } },
      ],
      [
        'spread_keep',
        'flat',
        { spread: { kind: 'affine', amount: 0.03, keep: 'bottom', skew: 1, axisDeg: 81 } },
      ],
      [
        'spread_skew',
        'flat',
        { spread: { kind: 'affine', amount: 0.03, keep: 'bottom', skew: 0.46, axisDeg: 81 } },
      ],
      [
        'spread_axis',
        'flat',
        { spread: { kind: 'affine', amount: 0.03, keep: 'bottom', skew: 0.46, axisDeg: 99 } },
      ],
      [
        'spread_amount',
        'flat',
        { spread: { kind: 'affine', amount: 0.25, keep: 'bottom', skew: 0.46, axisDeg: 99 } },
      ],
    ]);
    one.dispose();

    const two = createPoseController(second, listener());
    await two.run({ verb: 'show-folded' });
    // A new pose starts as the step before is spread, of either kind.
    expect(spreadOf(second)).toEqual(opened);
    // No step before has a depth spread: the default; and back to the affine one before.
    await two.run({ verb: 'spread-kind', kind: 'depth' });
    expect(spreadOf(second)).toEqual(DEPTH);
    await two.run({ verb: 'spread-kind', kind: 'affine' });
    expect(spreadOf(second)).toEqual(opened);
    two.dispose();
  });

  it('previews a drag from the held fold with no call to the kernel, then commits it as one undo step', async () => {
    const stepId = await linkedStep();
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'spread-kind', kind: 'affine' });
    const reads = vi.mocked(bindings.runtime!.paperScene).mock.calls.length;
    const past = state().diagramHistory.past.length;
    const posed = analytics.trackDiagramPicturePosed.mock.calls.length;
    const source = render(stepId)!;
    if (source.kind !== 'cp') throw new Error('linked');

    for (const value of [0.1, 0.12, 0.15])
      controller.previewSpread({ slider: 'amount', kind: 'affine', value });
    expect(heard.preview).toHaveBeenCalledTimes(3);
    expect(heard.preview).toHaveBeenLastCalledWith(
      {
        slide: { slider: 'amount', kind: 'affine', value: 0.15 },
        slides: [{ slider: 'amount', kind: 'affine', value: 0.15 }],
        spread: { ...AFFINE, amount: 0.15 },
        picture: expect.objectContaining({ kind: 'scene' }),
      },
      linkedFoldKey(stepId, source)
    );
    // Previewed, not committed, and drawn from what the session read.
    expect(state().diagramHistory.past.length).toBe(past);
    expect(bindings.runtime!.paperScene).toHaveBeenCalledTimes(reads);

    await controller.commitSpread();
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, amount: 0.15 });
    expect(state().diagramHistory.past.length).toBe(past + 1);
    expect(bindings.runtime!.paperScene).toHaveBeenCalledTimes(reads);
    expect(heard.preview).toHaveBeenLastCalledWith(null, null);
    // One drag, one event.
    expect(analytics.trackDiagramPicturePosed.mock.calls.slice(posed)).toEqual([
      [
        'spread_amount',
        'flat',
        { spread: { kind: 'affine', amount: 0.15, keep: 'top', skew: 1, axisDeg: 81 } },
      ],
    ]);
    controller.dispose();
  });

  it('previews and commits an affine spread’s skew and axis as its amount, one undo step a drag', async () => {
    const stepId = await linkedStep();
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'spread-kind', kind: 'affine' });
    const reads = vi.mocked(bindings.runtime!.paperScene).mock.calls.length;
    const past = state().diagramHistory.past.length;
    const pictureOf = () => stepsIn(state().diagram!).find((step) => step.id === stepId)!.picture;
    const unskewed = pictureOf();
    controller.previewSpread({ slider: 'skew', value: 0.4 });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        slide: { slider: 'skew', value: 0.4 },
        spread: { ...AFFINE, skew: 0.4 },
      }),
      expect.any(String)
    );
    await controller.commitSpread();
    const skewed = pictureOf();
    controller.previewSpread({ slider: 'axis', value: 30 });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ spread: { ...AFFINE, skew: 0.4, axisDeg: 30 } }),
      expect.any(String)
    );
    await controller.commitSpread();
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, skew: 0.4, axisDeg: 30 });
    expect(state().diagramHistory.past.length).toBe(past + 2);
    expect(bindings.runtime!.paperScene).toHaveBeenCalledTimes(reads);
    const turned = pictureOf();
    expect(new Set([unskewed, skewed, turned]).size).toBe(3);
    // Each drag undoes on its own, the setting and the picture with it, and redoes.
    state().undoDiagram();
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, skew: 0.4 });
    expect(pictureOf()).toBe(skewed);
    state().undoDiagram();
    expect(spreadOf(stepId)).toEqual(AFFINE);
    expect(pictureOf()).toBe(unskewed);
    state().redoDiagram();
    state().redoDiagram();
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, skew: 0.4, axisDeg: 30 });
    expect(pictureOf()).toBe(turned);
    controller.dispose();
  });

  it('folds for a preview when it holds nothing yet, and commits after that fold rather than refused as busy', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, { kind: 'depth', amount: 0.05, toward: 'down' });
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    controller.previewSpread({ slider: 'amount', kind: 'depth', value: 0.08 });
    // Nothing held: the spread now, the picture once the fold is.
    expect(heard.preview).toHaveBeenNthCalledWith(
      1,
      {
        slide: { slider: 'amount', kind: 'depth', value: 0.08 },
        slides: [{ slider: 'amount', kind: 'depth', value: 0.08 }],
        spread: { kind: 'depth', amount: 0.08, toward: 'down' },
        picture: null,
      },
      expect.any(String)
    );
    const committing = controller.commitSpread();
    await committing;
    expect(heard.preview).toHaveBeenCalledWith(
      expect.objectContaining({
        spread: { kind: 'depth', amount: 0.08, toward: 'down' },
        picture: expect.objectContaining({ kind: 'scene' }),
      }),
      expect.any(String)
    );
    expect(spreadOf(stepId)).toEqual({ kind: 'depth', amount: 0.08, toward: 'down' });
    expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
    expect(heard.preview).toHaveBeenLastCalledWith(null, null);
    controller.dispose();
  });

  it('commits the newest amount when commits race, as one undo step', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'spread-kind', kind: 'affine' });
    const past = state().diagramHistory.past.length;
    const commits = [0.1, 0.12, 0.14].map((value) => {
      controller.previewSpread({ slider: 'amount', kind: 'affine', value });
      return controller.commitSpread();
    });
    await Promise.all(commits);
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, amount: 0.14 });
    expect(state().diagramHistory.past.length).toBe(past + 1);
    controller.dispose();
  });

  /** The next fold waits until the returned function is called. */
  function holdTheFold(): () => void {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const folded = vi.mocked(bindings.runtime!.fold).getMockImplementation()!;
    vi.mocked(bindings.runtime!.fold).mockImplementationOnce(async (...args) => {
      await gate;
      return folded(...args);
    });
    return open;
  }

  it('commits one slider and then another while a fold runs, neither taking the other’s place', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, AFFINE);
    const controller = createPoseController(stepId, listener());
    const open = holdTheFold();
    const past = state().diagramHistory.past.length;
    controller.previewSpread({ slider: 'amount', kind: 'affine', value: 0.05 });
    const amount = controller.commitSpread();
    controller.previewSpread({ slider: 'skew', value: 0.5 });
    const skew = controller.commitSpread();
    open();
    await Promise.all([amount, skew]);
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, amount: 0.05, skew: 0.5 });
    expect(state().diagramHistory.past.length).toBe(past + 2);
    controller.dispose();
  });

  it.each([
    ['affine', 'depth', AFFINE, 0.24],
    ['depth', 'affine', { ...DEPTH, amount: 0.15 }, 0.18],
  ] as const)(
    'drops an amount dragged on %s while the step switches to %s, rather than read it as the other kind’s (review)',
    async (_from, to, spread, dragged) => {
      const stepId = await linkedStep();
      flatInTheFile(stepId, spread);
      const controller = createPoseController(stepId, listener());
      const open = holdTheFold();
      const past = state().diagramHistory.past.length;
      const switched = controller.run({ verb: 'spread-kind', kind: to });
      // The switch folding, the old kind's slider still under the pointer.
      await null;
      expect(spreadOf(stepId)).toEqual(spread);
      controller.previewSpread({ slider: 'amount', kind: spread.kind, value: dragged });
      const committed = controller.commitSpread();
      open();
      await Promise.all([switched, committed]);
      expect(spreadOf(stepId)).toEqual(to === 'depth' ? DEPTH : AFFINE);
      expect(state().diagramHistory.past.length).toBe(past + 1);
      controller.dispose();
    }
  );

  it('keeps a slider let go at its value while another is dragged, and draws again when it lands (review)', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, AFFINE);
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    const open = holdTheFold();
    controller.previewSpread({ slider: 'skew', value: 0.3 });
    const skew = controller.commitSpread();
    controller.previewSpread({ slider: 'axis', value: 50 });
    // The skew waits for the fold, the axis is dragged: both shown.
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ spread: { ...AFFINE, skew: 0.3, axisDeg: 50 } }),
      expect.any(String)
    );
    open();
    await skew;
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, skew: 0.3 });
    // Landed under the axis still held: drawn again, from the fold now held.
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        slides: [{ slider: 'axis', value: 50 }],
        spread: { ...AFFINE, skew: 0.3, axisDeg: 50 },
        picture: expect.objectContaining({ kind: 'scene' }),
      }),
      expect.any(String)
    );
    await controller.commitSpread();
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, skew: 0.3, axisDeg: 50 });
    controller.dispose();
  });

  /** Stop the next creases lookup — a commit's, under a fold held — until opened: whether it has begun, and the key. */
  function holdTheLookup(): { begun: () => boolean; open: () => void } {
    let begun = false;
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    vi.mocked(ensureCpSheetIndex).mockImplementationOnce(async () => {
      begun = true;
      await gate;
      return sheets;
    });
    return { begun: () => begun, open };
  }

  /** A preview drawn from the fold held: what every drag draws from once one is. */
  async function holdAFold(
    controller: ReturnType<typeof createPoseController>,
    heard: ReturnType<typeof listener>
  ) {
    controller.previewSpread({ slider: 'skew', value: 1 });
    await vi.waitFor(() =>
      expect(heard.preview).toHaveBeenLastCalledWith(
        expect.objectContaining({ picture: expect.objectContaining({ kind: 'scene' }) }),
        expect.any(String)
      )
    );
  }

  it('keeps a slider being committed at its value while another is dragged, from the fold held (third review)', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, AFFINE);
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await holdAFold(controller, heard);
    const lookup = holdTheLookup();
    controller.previewSpread({ slider: 'skew', value: 0.3 });
    const skew = controller.commitSpread();
    await vi.waitFor(() => expect(lookup.begun()).toBe(true));
    // The skew is being committed, the axis dragged: both shown, drawn from the fold held.
    controller.previewSpread({ slider: 'axis', value: 50 });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        slides: [
          { slider: 'skew', value: 0.3 },
          { slider: 'axis', value: 50 },
        ],
        spread: { ...AFFINE, skew: 0.3, axisDeg: 50 },
        picture: expect.objectContaining({ kind: 'scene' }),
      }),
      expect.any(String)
    );
    lookup.open();
    await skew;
    controller.dispose();
  });

  it('drags without a slider being committed once an undo has taken back the step it was committed on (third review)', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, AFFINE);
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await holdAFold(controller, heard);
    controller.previewSpread({ slider: 'axis', value: 70 });
    await controller.commitSpread();
    expect(spreadOf(stepId)).toEqual({ ...AFFINE, axisDeg: 70 });
    const lookup = holdTheLookup();
    controller.previewSpread({ slider: 'skew', value: 0.3 });
    const skew = controller.commitSpread();
    await vi.waitFor(() => expect(lookup.begun()).toBe(true));
    // Undone as the menu undoes: the controller told first. The axis is taken back, and the skew cannot land.
    controller.historyMoved();
    act(() => {
      state().undoDiagram();
    });
    expect(spreadOf(stepId)).toEqual(AFFINE);
    controller.previewSpread({ slider: 'axis', value: 50 });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ spread: { ...AFFINE, axisDeg: 50 } }),
      expect.any(String)
    );
    lookup.open();
    await skew;
    expect(spreadOf(stepId)).toEqual(AFFINE);
    controller.dispose();
  });

  it('ends a preview when an undo comes, and keeps its spread through Reset Pose', async () => {
    const stepId = await linkedStep();
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'spread-kind', kind: 'affine' });
    await controller.run({ verb: 'turn-over' });
    controller.previewSpread({ slider: 'amount', kind: 'affine', value: 0.1 });
    // Heard before the undo, which takes back this step's turn.
    controller.historyMoved();
    state().undoDiagram();
    await Promise.resolve();
    expect(heard.preview).toHaveBeenLastCalledWith(null, null);
    await controller.run({ verb: 'reset' });
    expect(render(stepId)).toMatchObject({
      render: { side: 'front', rotationDeg: 0, foldCase: 1, spread: AFFINE },
    });
    controller.dispose();
  });

  it('commits nothing for an amount an undo took back while it waited for a fold', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, { kind: 'depth', amount: 0.1, toward: 'down' });
    const controller = createPoseController(stepId, listener());
    const open = holdTheFold();
    const past = state().diagramHistory.past.length;
    controller.previewSpread({ slider: 'amount', kind: 'depth', value: 0.15 });
    const committing = controller.commitSpread();
    // The commit is waiting for the fold the preview asked for.
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Heard before the undo, which takes back this step's link.
    controller.historyMoved();
    state().undoDiagram();
    open();
    await committing;
    // Nothing recorded since: redone, the step is as it was, the amount let go never landed.
    expect(state().diagramHistory.past.length).toBe(past - 1);
    expect(state().diagramHistory.future).toHaveLength(1);
    state().redoDiagram();
    expect(spreadOf(stepId)).toEqual({ kind: 'depth', amount: 0.1, toward: 'down' });
    controller.dispose();
  });

  it('keeps the amounts waiting and the drag shown through an undo of another step, and commits them (review 4)', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, { kind: 'depth', amount: 0.1, toward: 'down' });
    // The newest history: another step's instruction.
    const other = state().addDiagramStep()!;
    state().setDiagramStepText(other, 'Fold in half');
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    const open = holdTheFold();
    controller.previewSpread({ slider: 'amount', kind: 'depth', value: 0.15 });
    const committing = controller.commitSpread();
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.historyMoved();
    expect(state().undoDiagram()).toBe(true);
    await Promise.resolve();
    // Only the other step's words went back: this one's drag is still shown, its amount still waiting.
    expect(stepsIn(state().diagram!).find((step) => step.id === other)?.text).toBe('');
    expect(heard.preview).not.toHaveBeenLastCalledWith(null, null);
    open();
    await committing;
    expect(spreadOf(stepId)).toEqual({ kind: 'depth', amount: 0.15, toward: 'down' });
    controller.dispose();
  });

  it('neither folds nor commits again once its detail closed, and keeps no fold', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, { kind: 'depth', amount: 0.1, toward: 'down' });
    const controller = createPoseController(stepId, listener());
    const open = holdTheFold();
    const past = state().diagramHistory.past.length;
    controller.previewSpread({ slider: 'amount', kind: 'depth', value: 0.15 });
    const committing = controller.commitSpread();
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.dispose();
    open();
    await committing;
    expect(spreadOf(stepId)).toEqual({ kind: 'depth', amount: 0.1, toward: 'down' });
    expect(state().diagramHistory.past.length).toBe(past);
    expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
    expect(foldedFigureHandleRefCount(7)).toBe(0);
  });

  it('waits for the verb it is folding, not a preview refused as busy, and then commits', async () => {
    const stepId = await linkedStep();
    flatInTheFile(stepId, { kind: 'depth', amount: 0.1, toward: 'down' });
    const controller = createPoseController(stepId, listener());
    const open = holdTheFold();
    const turning = controller.run({ verb: 'rotate-right' });
    // Nothing is held, so the preview asks to fold — and is refused: the turn is folding.
    controller.previewSpread({ slider: 'amount', kind: 'depth', value: 0.15 });
    const committing = controller.commitSpread();
    open();
    await Promise.all([turning, committing]);
    expect(render(stepId)).toMatchObject({
      render: { rotationDeg: 15, spread: { kind: 'depth', amount: 0.15, toward: 'down' } },
    });
    expect(toasts.message).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('takes its preview back when its detail closes', async () => {
    const stepId = await linkedStep();
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'spread-kind', kind: 'affine' });
    controller.previewSpread({ slider: 'amount', kind: 'affine', value: 0.1 });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ spread: { ...AFFINE, amount: 0.1 } }),
      expect.any(String)
    );
    controller.dispose();
    expect(heard.preview).toHaveBeenLastCalledWith(null, null);
  });

  it('ends a preview when another verb lands, and previews in the direction the step has now', async () => {
    const stepId = await linkedStep();
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await controller.run({ verb: 'show-folded' });
    // A direction is a depth spread's.
    await controller.run({ verb: 'spread-kind', kind: 'depth' });
    // A drag back to where it began commits nothing; the preview stays up.
    controller.previewSpread({ slider: 'amount', kind: 'depth', value: 0.025 });
    await controller.run({ verb: 'spread-direction', toward: 'up-left' });
    expect(heard.preview).toHaveBeenLastCalledWith(null, null);
    controller.previewSpread({ slider: 'amount', kind: 'depth', value: 0.12 });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ spread: { ...DEPTH, amount: 0.12, toward: 'up-left' } }),
      expect.any(String)
    );
    // Its spread turned off: nothing left to preview.
    await controller.run({ verb: 'spread-layers' });
    controller.previewSpread({ slider: 'amount', kind: 'depth', value: 0.14 });
    expect(heard.preview).toHaveBeenLastCalledWith(null, null);
    controller.dispose();
  });
});

// Creases a 3D Send to Edit landed (fold-3d-folds plan, Phase 3: "the Diagram's capture of a 3D pattern folds
// with a given order"): Edit's figure of the send keeps Fold's order, and the store hands it to both captures.
describe('a pattern sent from Fold in 3D, captured and posed', () => {
  const placed = {
    status: 'placed' as const,
    handle: 11,
    snapshot: { verdict: { verdict: 'folded' } } as never,
    render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
  };
  const order = {
    faces: [
      [25, 75],
      [75, 25],
    ] as [number, number][],
    orders: [[0, 1, 1]] as [number, number, number][],
  };
  /** The left square's diagonal at 90°: its creases fold in 3D. */
  const standing = cpDocument(undefined, (cp, id) =>
    id === 8 ? { ...cp, fold_magnitude: 90 } : cp
  );

  async function sentStep(givenOrder: string | undefined): Promise<string> {
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        handle: 1,
        document: standing,
        geometry: null,
      } as unknown as OristudioCpDocumentState,
      // Edit's figure of the send: folded over the left square's creases, Fold's order kept on its snapshot.
      oristudioCpFoldedFigures: [
        {
          sourceBounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
          folded3d: givenOrder ? { given_order: givenOrder } : {},
        },
      ] as never,
    });
    bindings.runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      fold3dWithOrder: vi.fn(async () => placed),
    });
    return linkedStep();
  }

  it('folds it in the order Fold sent, in a one-shot capture and in Pose’s held fold, and never searches it', async () => {
    const stepId = await sentStep(JSON.stringify(order));
    const runtime = bindings.runtime!;
    // Show as Folded: the one-shot capture (`runDiagramCapture`), held as Show as holds it (`stepCaptureActions.ts`).
    const outcome = await state().captureDiagramStep(stepId, {
      scope: { kind: 'segment', region: regionReferenceFor(left!) },
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
      kind: 'diagram-capture',
      label: 'Show folded',
      hold: followSheetHold(render(stepId) as DiagramCpSource),
    });
    expect(outcome.status).toBe('captured');
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-3d' } });
    expect(runtime.fold3dWithOrder).toHaveBeenCalledOnce();
    expect(vi.mocked(runtime.fold3dWithOrder!).mock.calls[0]!.slice(0, 2)).toEqual([
      [1, 3, 5, 7, 8],
      order,
    ]);
    // A Pose verb: the controller's session folds it again, in the same order.
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'turn-over' });
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-3d', side: 'back' } });
    expect(runtime.fold3dWithOrder).toHaveBeenCalledTimes(2);
    expect(vi.mocked(runtime.fold3dWithOrder!).mock.calls[1]![1]).toEqual(order);
    expect(runtime.fold3d).not.toHaveBeenCalled();
    controller.dispose();
  });

  describe('a light of its own (diagram-step-light D5, D7)', () => {
    const light = { enabled: true, azimuth: 0, elevation: 90, strength: 0.4 };
    const stepOf = (stepId: string) =>
      stepsIn(state().diagram!).find((step) => step.id === stepId)!;
    const keyOf = (stepId: string) => {
      const picture = stepOf(stepId).picture;
      return picture && 'styleKey' in picture ? picture.styleKey : undefined;
    };

    /** A step sent from Fold in 3D, shown Folded. */
    async function shownIn3d(): Promise<string> {
      const stepId = await sentStep(JSON.stringify(order));
      await state().captureDiagramStep(stepId, {
        scope: { kind: 'segment', region: regionReferenceFor(left!) },
        render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
        kind: 'diagram-capture',
        label: 'Show folded',
        hold: followSheetHold(render(stepId) as DiagramCpSource),
      });
      expect(render(stepId)).toMatchObject({ render: { mode: 'folded-3d' } });
      return stepId;
    }

    it('gives the step the light with a picture drawn in it, as one undo step, and undo puts both back', async () => {
      const stepId = await shownIn3d();
      const keyBefore = keyOf(stepId);
      const camera = (render(stepId) as DiagramCpSource).render;
      const before = state().diagramHistory.past.length;
      const controller = createPoseController(stepId, listener());
      const outcome = await controller.run(
        { verb: 'relight' },
        { light, label: CHANGE_LIGHT_LABEL, tracked: false }
      );
      expect(outcome).toMatchObject({ status: 'captured' });
      expect(stepOf(stepId).light).toEqual(light);
      // Drawn in the step's light, so nothing says Lighting changed; and in no other.
      expect(keyOf(stepId)).not.toBe(keyBefore);
      expect(capturedStyleChange(stepOf(stepId), state().diagram!.style)).toBeNull();
      // The light alone changed: the same camera and side.
      expect((render(stepId) as DiagramCpSource).render).toEqual(camera);
      expect(
        state()
          .diagramHistory.past.slice(before)
          .map((entry) => entry.label)
      ).toEqual(['Change light']);
      // The Light row counts it (D11), not Pose's verbs.
      expect(analytics.trackDiagramPicturePosed).not.toHaveBeenCalled();
      state().undoDiagram();
      expect(stepOf(stepId).light).toBeUndefined();
      expect(keyOf(stepId)).toBe(keyBefore);
      controller.dispose();
    });

    it('draws every later capture of the step in its own light, which a change of the diagram’s leaves alone', async () => {
      const stepId = await shownIn3d();
      const controller = createPoseController(stepId, listener());
      await controller.run(
        { verb: 'relight' },
        { light, label: CHANGE_LIGHT_LABEL, tracked: false }
      );
      const lit = keyOf(stepId);
      await controller.run({ verb: 'turn-over' });
      expect(render(stepId)).toMatchObject({ render: { mode: 'folded-3d', side: 'back' } });
      expect(keyOf(stepId)).toBe(lit);
      expect(stepOf(stepId).light).toEqual(light);
      state().setDiagramStyle({
        style: { ...diagramPaperStyle(DEFAULT_DIAGRAM_STYLE), light: { ...light, azimuth: 90 } },
      });
      expect(capturedStyleChange(stepOf(stepId), state().diagram!.style)).toBeNull();
      controller.dispose();
    });

    it('follows the diagram’s light again given none, captured in it', async () => {
      const stepId = await shownIn3d();
      const keyBefore = keyOf(stepId);
      const controller = createPoseController(stepId, listener());
      await controller.run(
        { verb: 'relight' },
        { light, label: CHANGE_LIGHT_LABEL, tracked: false }
      );
      await controller.run(
        { verb: 'relight' },
        { light: null, label: CHANGE_LIGHT_LABEL, tracked: false }
      );
      expect(stepOf(stepId).light).toBeUndefined();
      expect(keyOf(stepId)).toBe(keyBefore);
      controller.dispose();
    });

    it('refuses a step not drawn in 3D, which a light never reaches, and changes nothing', async () => {
      const stepId = await linkedStep();
      const before = state().diagramHistory.past.length;
      const controller = createPoseController(stepId, listener());
      const outcome = await controller.run(
        { verb: 'relight' },
        { light, label: CHANGE_LIGHT_LABEL, tracked: false }
      );
      expect(outcome).toEqual({ status: 'view-refused' });
      expect(stepOf(stepId).light).toBeUndefined();
      expect(state().diagramHistory.past.length).toBe(before);
      controller.dispose();
    });
  });

  it('searches it where Edit’s figure keeps no order, as every capture did before', async () => {
    const stepId = await sentStep(undefined);
    const runtime = bindings.runtime!;
    await state().captureDiagramStep(stepId, {
      scope: { kind: 'segment', region: regionReferenceFor(left!) },
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
      kind: 'diagram-capture',
      label: 'Show folded',
      hold: followSheetHold(render(stepId) as DiagramCpSource),
    });
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'turn-over' });
    expect(runtime.fold3d).toHaveBeenCalledTimes(2);
    expect(runtime.fold3dWithOrder).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('stops an orbit’s picture a press of the view comes during, and captures that view once the drag lets go', async () => {
    const stepId = await sentStep(JSON.stringify(order));
    await state().captureDiagramStep(stepId, {
      scope: { kind: 'segment', region: regionReferenceFor(left!) },
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
      kind: 'diagram-capture',
      label: 'Show folded',
      hold: followSheetHold(render(stepId) as DiagramCpSource),
    });
    const source = render(stepId);
    if (source?.kind !== 'cp' || source.render.mode !== 'folded-3d')
      throw new Error('expected a 3D step');
    // Held by the middle of its paper, as its sheet is: the drag's capture keeps it.
    expect(source.held).toBe('middle');
    const stored = source.render.camera;
    const turned = { ...stored, yaw: stored.yaw + 0.4 };
    vi.useFakeTimers();
    try {
      const commits = vi.fn(state().commitDiagramCapture);
      useWorkspaceStore.setState({ commitDiagramCapture: commits });
      const controller = createPoseController(stepId, listener());
      // The picture waits here until it is stopped, as a spread's solve does.
      scene3d.signals.length = 0;
      scene3d.hold = (signal) =>
        new Promise((_, reject) =>
          signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Capture cancelled', 'AbortError')),
            { once: true }
          )
        );
      controller.orbit(turned, stored);
      await vi.advanceTimersByTimeAsync(450);
      expect(scene3d.signals).toHaveLength(1);
      expect(scene3d.signals[0]?.aborted).toBe(false);
      // A press: stopped, with nothing committed and nothing said.
      controller.pressOrbit(true);
      await vi.advanceTimersByTimeAsync(1000);
      expect(scene3d.signals[0]?.aborted).toBe(true);
      expect(commits).not.toHaveBeenCalled();
      expect(toasts.error).not.toHaveBeenCalled();
      expect(toasts.message).not.toHaveBeenCalled();
      // Let go with no move: the view still shows that camera, captured once it rests, once.
      scene3d.hold = null;
      controller.pressOrbit(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(scene3d.signals).toHaveLength(2);
      expect(commits).toHaveBeenCalledOnce();
      expect(render(stepId)).toMatchObject({
        held: 'middle',
        render: { mode: 'folded-3d', camera: turned },
      });
      controller.dispose();
    } finally {
      scene3d.hold = null;
      vi.useRealTimers();
    }
  });

  it('counts a camera Turn Model turned the model into as its turn, saying what turned it, once per capture', async () => {
    const stepId = await sentStep(JSON.stringify(order));
    await state().captureDiagramStep(stepId, {
      scope: { kind: 'segment', region: regionReferenceFor(left!) },
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
      kind: 'diagram-capture',
      label: 'Show folded',
      hold: followSheetHold(render(stepId) as DiagramCpSource),
    });
    const source = render(stepId);
    if (source?.kind !== 'cp' || source.render.mode !== 'folded-3d')
      throw new Error('expected a 3D step');
    const stored = source.render.camera;
    // A quarter turn about the paper's normal, then a little more: two cameras of one ring's drag.
    const quarter = [0, -1, 0, 1, 0, 0, 0, 0, 1] as const;
    const further = [0.6, -0.8, 0, 0.8, 0.6, 0, 0, 0, 1] as const;
    vi.useFakeTimers();
    try {
      const commits = vi.fn(state().commitDiagramCapture);
      useWorkspaceStore.setState({ commitDiagramCapture: commits });
      const controller = createPoseController(stepId, listener());
      const posed = analytics.trackDiagramPicturePosed.mock.calls.length;
      // A ring's drag: held, each camera saying the rings turned the model, one capture once it lets go.
      controller.pressOrbit(true);
      controller.orbit({ ...stored, orient: quarter }, stored, 'rings');
      controller.orbit({ ...stored, orient: further }, stored, 'rings');
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).not.toHaveBeenCalled();
      controller.pressOrbit(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).toHaveBeenCalledOnce();
      expect(analytics.trackDiagramPicturePosed.mock.calls.slice(posed)).toEqual([
        ['turn_model', '3d', { turnInput: 'rings' }],
      ]);
      // A camera both fed, waiting through a press that lets go with no move: still the turn, counted once.
      const now = render(stepId);
      if (now?.kind !== 'cp' || now.render.mode !== 'folded-3d') throw new Error('3D');
      controller.orbit({ ...now.render.camera, orient: quarter }, now.render.camera, 'mixed');
      controller.pressOrbit(true);
      controller.pressOrbit(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).toHaveBeenCalledTimes(2);
      // An orbit no turn fed: an orbit, as always.
      const then = render(stepId);
      if (then?.kind !== 'cp' || then.render.mode !== 'folded-3d') throw new Error('3D');
      controller.orbit(
        { ...then.render.camera, yaw: then.render.camera.yaw + 0.3 },
        then.render.camera
      );
      await vi.advanceTimersByTimeAsync(1000);
      expect(commits).toHaveBeenCalledTimes(3);
      expect(analytics.trackDiagramPicturePosed.mock.calls.slice(posed)).toEqual([
        ['turn_model', '3d', { turnInput: 'rings' }],
        ['turn_model', '3d', { turnInput: 'mixed' }],
        ['orbit', '3d', {}],
      ]);
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('Turn Model’s turns, as the 3D view reports them (L3, L10, L11)', () => {
    /** A step shown in 3D from its default view, its controller, and the stored camera now. */
    async function turnable() {
      const stepId = await sentStep(JSON.stringify(order));
      await state().captureDiagramStep(stepId, {
        scope: { kind: 'segment', region: regionReferenceFor(left!) },
        render: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
        kind: 'diagram-capture',
        label: 'Show folded',
        hold: followSheetHold(render(stepId) as DiagramCpSource),
      });
      const camera = () => {
        const source = render(stepId);
        if (source?.kind !== 'cp' || source.render.mode !== 'folded-3d')
          throw new Error('expected a 3D step');
        return source.render;
      };
      return { stepId, shown: camera, controller: createPoseController(stepId, listener()) };
    }
    /** The camera a turn shows from `from`: its yaw, pitch and zoom, the turn's orient (`usePoseTurn`). */
    const turnedTo = (from: FoldedFigureCamera, turn: Turn3d): FoldedFigureCamera => {
      const orient = poseTurnOrient(turn, undefined);
      const { yaw, pitch, zoom } = from;
      return orient ? { yaw, pitch, zoom, orient } : { yaw, pitch, zoom };
    };
    const undoSteps = () => state().diagramHistory.past.length;

    it('captures one ring drag as one undo step, and a drag dropped with Escape as none', async () => {
      const { shown, controller } = await turnable();
      vi.useFakeTimers();
      try {
        const start = shown().camera;
        const past = undoSteps();
        // The view's hold, through the drag; a camera each move, the rings said to have turned it.
        controller.pressOrbit(true);
        for (const spin of [10, 25, 40, 55])
          controller.orbit(turnedTo(start, { frontBack: 0, leftRight: 0, spin }), start, 'rings');
        await vi.advanceTimersByTimeAsync(1000);
        expect(undoSteps()).toBe(past);
        controller.pressOrbit(false);
        await vi.advanceTimersByTimeAsync(1000);
        expect(undoSteps()).toBe(past + 1);
        expect(shown().camera).toEqual(turnedTo(start, { frontBack: 0, leftRight: 0, spin: 55 }));
        // Escape mid-drag: the camera the ring was taken at again, nothing said to have turned it,
        // and the pointer let go after: nothing captured.
        const taken = shown().camera;
        controller.pressOrbit(true);
        controller.orbit(
          turnedTo(start, { frontBack: 0, leftRight: 30, spin: 55 }),
          taken,
          'rings'
        );
        controller.orbit(taken, taken);
        controller.pressOrbit(false);
        await vi.advanceTimersByTimeAsync(1000);
        expect(undoSteps()).toBe(past + 1);
        expect(shown().camera).toEqual(taken);
        controller.dispose();
      } finally {
        vi.useRealTimers();
      }
    });

    it('captures field edits within the view’s rest of each other as one undo step', async () => {
      const { shown, controller } = await turnable();
      vi.useFakeTimers();
      try {
        const start = shown().camera;
        const past = undoSteps();
        controller.orbit(
          turnedTo(start, { frontBack: 0, leftRight: 0, spin: 15 }),
          start,
          'fields'
        );
        await vi.advanceTimersByTimeAsync(200);
        controller.orbit(
          turnedTo(start, { frontBack: 0, leftRight: 0, spin: 30 }),
          start,
          'fields'
        );
        await vi.advanceTimersByTimeAsync(200);
        controller.orbit(
          turnedTo(start, { frontBack: 10, leftRight: 0, spin: 30 }),
          start,
          'fields'
        );
        await vi.advanceTimersByTimeAsync(1000);
        expect(undoSteps()).toBe(past + 1);
        expect(shown().camera).toEqual(turnedTo(start, { frontBack: 10, leftRight: 0, spin: 30 }));
        controller.dispose();
      } finally {
        vi.useRealTimers();
      }
    });

    it('writes no orient for a turn back to 0, so Reset has nowhere to go', async () => {
      const { shown, controller } = await turnable();
      vi.useFakeTimers();
      try {
        const start = shown().camera;
        expect(isDefaultRender(shown())).toBe(true);
        controller.orbit(
          turnedTo(start, { frontBack: 20, leftRight: 0, spin: 0 }),
          start,
          'fields'
        );
        await vi.advanceTimersByTimeAsync(1000);
        expect(isDefaultRender(shown())).toBe(false);
        const turned = shown().camera;
        controller.orbit(turnedTo(turned, TURN_NONE), turned, 'fields');
        await vi.advanceTimersByTimeAsync(1000);
        expect('orient' in shown().camera).toBe(false);
        expect(shown().camera).toEqual(start);
        expect(isDefaultRender(shown())).toBe(true);
        controller.dispose();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe('a step with a layer order, posed (H7)', () => {
  const json = stepLayerOrderJson();
  const inSource = STEP_LAYER_ORDER_IN_SOURCE;

  /** The linked step, its record put on as an Apply leaves it. */
  async function constrainedStep(): Promise<string> {
    const stepId = await linkedStep();
    useWorkspaceStore.setState({ diagram: setLinkedLayerOrder(state().diagram!, stepId, json) });
    return stepId;
  }
  const layerOrderOf = (stepId: string) => {
    const source = render(stepId);
    return source?.kind === 'cp' ? source.layerOrder : undefined;
  };

  beforeEach(() => {
    hostEngine.resolveLayerOrder.mockImplementation(async (source: LayerOrderSource) =>
      fakeLayerOrderResolutions.applied(inSource, source)
    );
  });

  it('holds its flat fold in the record’s order: restored once, and every verb drawn from it', async () => {
    const stepId = await constrainedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'rotate-right' });
    await controller.run({ verb: 'turn-over' });
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledOnce();
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledOnce();
    // The turn-over is a model change on the held figure, which keeps its order.
    expect(bindings.runtime!.setModel).toHaveBeenCalledWith(
      ORDERED_HANDLE,
      expect.objectContaining({ state: 'Back1' })
    );
    expect(bindings.runtime!.foldToCase).not.toHaveBeenCalled();
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(1);
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-flat', side: 'back' } });
    expect(stepLayerOrderOf(layerOrderOf(stepId))?.record.constraints).toEqual(
      STEP_LAYER_ORDER.constraints
    );
    // Its record goes back to the crease pattern with it, and Reset Pose keeps it.
    await controller.run({ verb: 'reset' });
    expect(layerOrderOf(stepId)).toBeDefined();
    await controller.run({ verb: 'show-crease-pattern' });
    expect(render(stepId)).toMatchObject({ render: { mode: 'crease-pattern' } });
    expect(layerOrderOf(stepId)).toBeDefined();
    controller.dispose();
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
  });

  it('prepares connected spread in the saved layer order when reopening Pose', async () => {
    const stepId = await constrainedStep();
    const first = createPoseController(stepId, listener());
    await first.run({ verb: 'show-folded' });
    first.dispose();
    vi.clearAllMocks();
    const heard = { ...listener(), connected: vi.fn() };
    const reopened = createPoseController(stepId, heard);
    await reopened.prepareConnected();
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledOnce();
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledOnce();
    expect(bindings.runtime!.paperScene).toHaveBeenLastCalledWith(ORDERED_HANDLE);
    expect(heard.connected).toHaveBeenCalledOnce();
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(1);
    reopened.dispose();
  });

  it('prepares the live spread once a capture outside Pose is over, rather than losing it as busy', async () => {
    const stepId = await constrainedStep();
    const first = createPoseController(stepId, listener());
    await first.run({ verb: 'show-folded' });
    first.dispose();
    vi.clearAllMocks();
    const heard = { ...listener(), connected: vi.fn() };
    const controller = createPoseController(stepId, heard);
    const captures = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };
    // A Refresh, or an Apply that moved the Hold still pin, still landing its source outside Pose.
    const outside = beginStepCapture(captures, stepId);
    expect('status' in outside).toBe(false);
    const preparing = controller.prepareConnected();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(heard.connected).not.toHaveBeenCalled();
    endStepCapture(captures, stepId);
    await preparing;
    expect(heard.connected).toHaveBeenCalledOnce();
    controller.dispose();
  });

  it('keeps the picture and flags the record when the order cannot be drawn, as one undo step (D10)', async () => {
    const stepId = await constrainedStep();
    hostEngine.resolveLayerOrder.mockImplementation(async () =>
      fakeLayerOrderResolutions.kept('clash', inSource)
    );
    const controller = createPoseController(stepId, listener());
    const before = stepsIn(state().diagram!).find((step) => step.id === stepId)!;
    const entries = state().diagramHistory.past.length;
    await controller.run({ verb: 'show-folded' });
    const after = stepsIn(state().diagram!).find((step) => step.id === stepId)!;
    expect(after.picture).toEqual(before.picture);
    expect(render(stepId)).toMatchObject({ render: { mode: 'crease-pattern' } });
    expect(stepLayerOrderOf(layerOrderOf(stepId))?.record.attention).toEqual({
      reason: 'conflict',
      count: 1,
    });
    expect(
      state()
        .diagramHistory.past.slice(entries)
        .map((entry) => entry.label)
    ).toEqual(['Adjust pose']);
    expect(toasts.message).toHaveBeenCalledWith(
      'This step’s layer constraints need attention, so it keeps its picture.'
    );
    expect(analytics.trackLayerConstraintsNeedAttention).toHaveBeenCalledOnce();
    // Nothing held for it.
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
    // Asked again, flagged as it was: no new undo step, nothing new to count.
    await controller.run({ verb: 'show-folded' });
    expect(state().diagramHistory.past.slice(entries)).toHaveLength(1);
    expect(analytics.trackLayerConstraintsNeedAttention).toHaveBeenCalledOnce();
    controller.dispose();
  });

  it('names its one undo step for Apply when an applied view’s order cannot be drawn (D10)', async () => {
    const stepId = await constrainedStep();
    flatInTheFile(stepId);
    hostEngine.resolveLayerOrder.mockImplementation(async () =>
      fakeLayerOrderResolutions.kept('clash', inSource)
    );
    const controller = createPoseController(stepId, listener());
    const entries = state().diagramHistory.past.length;
    const view: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 60,
      foldCase: 1,
    };
    const outcome = await controller.run({ verb: 'apply-view', view }, { label: 'Apply view' });
    expect(outcome).toMatchObject({ status: 'needs-attention', changed: true });
    // The Apply's one undo step, under its own name; counted as an Apply that changed the step.
    expect(
      state()
        .diagramHistory.past.slice(entries)
        .map((entry) => entry.label)
    ).toEqual(['Apply view']);
    expect(appliedViewOf(outcome)).toBe('applied');
    // Asked again, flagged as it was: nothing recorded, and nothing applied.
    const again = await controller.run({ verb: 'apply-view', view }, { label: 'Apply view' });
    expect(again).toMatchObject({ status: 'needs-attention', changed: false });
    expect(state().diagramHistory.past.slice(entries)).toHaveLength(1);
    expect(appliedViewOf(again)).toBe('not-applied');
    controller.dispose();
  });

  it.each([
    // Only a reload retries a load that failed: Reload, the toast's one action.
    [
      'load',
      'Layer order couldn’t load, so this step wasn’t changed. Reload Ori Studio to try again.',
      'Reload',
    ],
    ['crashed', 'Layer order stopped unexpectedly, so this step wasn’t changed.', undefined],
    // The engine's own "did not start" may be a defect: nothing to reload for.
    ['unavailable', 'Layer order stopped unexpectedly, so this step wasn’t changed.', undefined],
  ] as const)(
    'writes nothing when the host engine is lost (%s): no undo step, not dirty, said',
    async (cause, said, action) => {
      const stepId = await constrainedStep();
      hostEngine.resolveLayerOrder.mockImplementation(async () =>
        fakeLayerOrderResolutions.lost(inSource, cause)
      );
      const controller = createPoseController(stepId, listener());
      const before = stepsIn(state().diagram!).find((step) => step.id === stepId)!;
      useWorkspaceStore.setState({ dirty: false });
      const entries = state().diagramHistory.past.length;
      await controller.run({ verb: 'show-folded' });
      expect(stepsIn(state().diagram!).find((step) => step.id === stepId)).toEqual(before);
      expect(state().diagramHistory.past).toHaveLength(entries);
      expect(state().dirty).toBe(false);
      expect(toasts.error).toHaveBeenCalledOnce();
      const [text, options] = toasts.error.mock.calls[0]! as [
        string,
        { action?: { label: string } } | undefined,
      ];
      expect(text).toBe(said);
      expect(options?.action?.label).toBe(action);
      expect(analytics.trackLayerConstraintsNeedAttention).not.toHaveBeenCalled();
      controller.dispose();
    }
  );

  it('flags the record waiting when a pose finds its creases fold in 3D (D13)', async () => {
    const stepId = await constrainedStep();
    bindings.runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => ({
        status: 'placed' as const,
        handle: 11,
        snapshot: { verdict: { verdict: 'folded' } } as never,
        render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
      })),
    });
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        handle: 1,
        document: cpDocument(undefined, (cp, id) =>
          id === 8 ? { ...cp, fold_magnitude: 90 } : cp
        ),
        geometry: null,
      } as unknown as OristudioCpDocumentState,
    });
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-3d' } });
    expect(stepLayerOrderOf(layerOrderOf(stepId))?.record.attention).toEqual({
      reason: 'route-3d',
      count: 1,
    });
    expect(hostEngine.resolveLayerOrder).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('folds again in the new order once the step’s record changes, and never in the kernel’s first', async () => {
    const stepId = await constrainedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    const other = stepLayerOrderJson({ ...STEP_LAYER_ORDER, constraints: [[1, 0, 1]] });
    useWorkspaceStore.setState({ diagram: setLinkedLayerOrder(state().diagram!, stepId, other) });
    await controller.run({ verb: 'rotate-right' });
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledTimes(2);
    controller.dispose();
  });
});

/**
 * Every kernel call the fake runtime saw, in order, by name and the handle it
 * was given (none for a fold): what the parity guard compares.
 */
function kernelCalls(runtime: CpCaptureRuntime): string[] {
  const calls: [number, string][] = [];
  for (const [name, spy] of Object.entries(runtime)) {
    const mock = (spy as { mock?: { invocationCallOrder: number[]; calls: unknown[][] } }).mock;
    mock?.invocationCallOrder.forEach((order, index) => {
      // A fold's first argument is its starting face, not a handle.
      const first = name === 'fold' ? undefined : mock.calls[index]?.[0];
      calls.push([order, typeof first === 'number' ? `${name}(${first})` : name]);
    });
  }
  return calls.sort(([a], [b]) => a - b).map(([, call]) => call);
}

describe('the Layer order dialog from Pose (H8)', () => {
  const inSource = STEP_LAYER_ORDER_IN_SOURCE;
  /** The record the dialog's Apply hands back, and how it orders the faces: not the host engine's [1, 0]. */
  const CHOSEN: LayerOrderRecord = { ...inSource, constraints: [[1, 0, 1]], order: [[1, 0, 1]] };
  const CHOSEN_RELATIONS = Uint32Array.of(0, 1);
  const apply = () => {
    dialog.outcome = (request) => ({
      kind: 'applied',
      applied: { record: CHOSEN, relations: CHOSEN_RELATIONS, source: request.source },
    });
  };
  const asked = () => dialog.openLayerOrderDialog.mock.calls.at(-1)![0] as LayerOrderRequest;
  const layerOrderOf = (stepId: string) => {
    const source = render(stepId);
    return source?.kind === 'cp' ? source.layerOrder : undefined;
  };
  const labelsSince = (entries: number) =>
    state()
      .diagramHistory.past.slice(entries)
      .map((entry) => entry.label);
  /** An undo or redo as the history runs one: the canvas sessions hear it first, then it lands. */
  const historyStep = async (
    controller: ReturnType<typeof createPoseController>,
    run: () => boolean
  ) => {
    controller.historyMoved();
    expect(run()).toBe(true);
    await Promise.resolve();
  };
  /** The handle the last picture was read from. */
  const pictured = () => vi.mocked(bindings.runtime!.paperScene).mock.calls.at(-1)?.[0];
  /** The step's source shown as `shown`, as a file opened or another surface leaves it: nothing folded here. */
  const shownAs = (stepId: string, shown: DiagramCpRender) =>
    useWorkspaceStore.setState({
      diagram: {
        ...state().diagram!,
        steps: stepsIn(state().diagram!).map((step) =>
          step.id === stepId && step.source?.kind === 'cp'
            ? { ...step, source: { ...step.source, render: shown } }
            : step
        ),
      },
    });
  /** The relations the last fold with a given order was folded with. */
  const orderedWith = () => vi.mocked(bindings.runtime!.foldWithOrder!).mock.calls.at(-1)?.[1];

  beforeEach(() => {
    hostEngine.resolveLayerOrder.mockImplementation(async (source: LayerOrderSource) =>
      fakeLayerOrderResolutions.applied(inSource, source)
    );
  });

  it('opens on the fold Pose holds, read with no fold of its own; Cancel writes nothing', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'rotate-right' });
    vi.mocked(bindings.runtime!.fold).mockClear();
    vi.mocked(bindings.runtime!.paperScene).mockClear();
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(false);
    const request = asked();
    // The held fold's source and the paper it shows, at the order the step draws.
    expect(bindings.runtime!.fold).not.toHaveBeenCalled();
    expect(bindings.runtime!.paperScene).not.toHaveBeenCalled();
    expect(bindings.runtime!.source).toHaveBeenCalledWith(7);
    expect(request.source).toMatchObject({
      segments: fakeFoldSource().segments,
      digest: 'fixture-digest',
    });
    expect(request.record).toBeNull();
    expect(request.shown).toEqual(halfFoldKernelScene());
    // The Diagram's look, as the Step pane's Edit… asks: the step's turn and side, the crease
    // pattern's lines as Edit's view draws them, no spread, no X-ray.
    const flat = render(stepId);
    if (flat?.kind !== 'cp' || flat.render.mode !== 'folded-flat') throw new Error('folded flat');
    expect(request.look).toEqual(
      diagramStepLayerOrderLook(DEFAULT_DIAGRAM_STYLE, flat.render, state().oristudioCpViewport)
    );
    expect(request.look).toMatchObject({ turnDeg: 15, side: 'front' });
    expect(request.name).toBe('Step 1');
    // Pose asked, for the dialog's events (H3's `surface`).
    expect(request.surface).toBe('pose');
    // The step's sheet alone: the left square's paper and its aux line (10), nothing of the right square.
    expect(ringsBounds(request.region!.paper)).toEqual({ minX: 0, minY: 0, maxX: 100, maxY: 100 });
    expect(request.region!.auxSegments).toEqual([document.crease_pattern.line_segments[9]]);
    expect(state().diagramHistory.past).toHaveLength(entries);
    expect(state().diagramCaptures).toEqual({});
    expect(foldedFigureHandleRefCount(7)).toBe(1);
    controller.dispose();
    expect(foldedFigureHandleRefCount(7)).toBe(0);
  });

  // The Step pane's Edit… and Review… on the step open in Pose go through Pose, and are still the Step pane's.
  it('says which surface asked: Pose’s own Edit order…, or the Step pane beside it', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.editLayerOrder();
    expect(asked().surface).toBe('pose');
    await controller.editLayerOrder('edit', 'diagram_step');
    expect(asked().surface).toBe('diagram_step');
    controller.dispose();
  });

  it.each([
    ['unchanged', { kind: 'unchanged' }],
    ['busy', { kind: 'busy' }],
    ['unavailable', { kind: 'unavailable' }],
  ] as const)('writes nothing when the dialog answers %s', async (_kind, outcome) => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = () => outcome;
    const before = render(stepId);
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(false);
    expect(render(stepId)).toBe(before);
    expect(state().diagramHistory.past).toHaveLength(entries);
    expect(bindings.runtime!.foldWithOrder).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('folds once for the dialog when it holds nothing yet, and the next verb draws from that fold', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    controller.documentReplaced();
    expect(foldedFigureHandleRefCount(7)).toBe(0);
    await controller.editLayerOrder();
    expect(bindings.runtime!.fold).toHaveBeenCalledTimes(2);
    expect(foldedFigureHandleRefCount(7)).toBe(1);
    await controller.run({ verb: 'turn-over' });
    expect(bindings.runtime!.fold).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  // The dialog restores a record itself: Pose restoring it first would ask the host engine twice before the
  // dialog opened, and fold a third time on a clash (#523 review).
  it.each([
    ['holds a fold of the kernel’s order', true],
    ['holds nothing', false],
  ])(
    'opens a constrained step that %s on the creases at the first case, freed: no restore before the dialog',
    async (_case, folded) => {
      const stepId = await linkedStep();
      const controller = createPoseController(stepId, listener());
      // Folded flat by Pose, or as a file opened leaves it: shown flat, nothing held.
      if (folded) await controller.run({ verb: 'show-folded' });
      else shownAs(stepId, { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 2 });
      useWorkspaceStore.setState({
        diagram: setLinkedLayerOrder(state().diagram!, stepId, stepLayerOrderJson()),
      });
      const entries = state().diagramHistory.past.length;
      const before = layerOrderOf(stepId);
      vi.mocked(bindings.runtime!.fold).mockClear();
      vi.mocked(bindings.runtime!.free).mockClear();
      vi.mocked(bindings.runtime!.foldToCase).mockClear();
      expect(await controller.editLayerOrder()).toBe(false);
      expect(hostEngine.resolveLayerOrder).not.toHaveBeenCalled();
      expect(bindings.runtime!.foldWithOrder).not.toHaveBeenCalled();
      // One fold of the creases, at the first case, on the step's side, read and freed.
      expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
      expect(bindings.runtime!.foldToCase).not.toHaveBeenCalled();
      expect(bindings.runtime!.free).toHaveBeenCalledOnce();
      const request = asked();
      // The record as the dialog takes it, for it to restore; no scene of an order it isn't.
      expect(request.record?.constraints).toEqual(STEP_LAYER_ORDER.constraints);
      expect(request.record?.faces).toEqual(inSource.faces);
      expect(request.shown).toBeUndefined();
      // Opening wrote nothing, flag included.
      expect(layerOrderOf(stepId)).toBe(before);
      expect(state().diagramHistory.past).toHaveLength(entries);
      expect(analytics.trackLayerConstraintsNeedAttention).not.toHaveBeenCalled();
      controller.dispose();
    }
  );

  it('opens a constrained step whose fold it holds in the record’s order on that fold: no restore, no fold', async () => {
    const stepId = await linkedStep();
    useWorkspaceStore.setState({
      diagram: setLinkedLayerOrder(state().diagram!, stepId, stepLayerOrderJson()),
    });
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledOnce();
    vi.mocked(bindings.runtime!.fold).mockClear();
    await controller.editLayerOrder();
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledOnce();
    expect(bindings.runtime!.fold).not.toHaveBeenCalled();
    expect(bindings.runtime!.source).toHaveBeenLastCalledWith(ORDERED_HANDLE);
    controller.dispose();
  });

  it('replaces the held fold on Apply, in the pose it has, and writes the record as one undo step', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'turn-over' });
    await controller.run({ verb: 'rotate-right' });
    analytics.trackDiagramPicturePosed.mockClear();
    apply();
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(true);
    // Named as the Step pane's Apply names it: one name for one Apply, wherever it was pressed.
    expect(labelsSince(entries)).toEqual(['Change layer order']);
    // Folded as the dialog analysed it, on the side the step shows.
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledOnce();
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledWith(
      expect.objectContaining({ digest: 'fixture-digest' }),
      CHOSEN_RELATIONS,
      expect.objectContaining({ state: 'Back1' })
    );
    // The held fold replaced: the new one held, the old one let go, the picture the new one's.
    expect(foldedFigureHandleRefCount(7)).toBe(0);
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(1);
    expect(pictured()).toBe(ORDERED_HANDLE);
    // The pose it had; the record in the step's paper frame.
    expect(render(stepId)).toMatchObject({
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 15 },
    });
    expect(stepLayerOrderOf(layerOrderOf(stepId))?.record).toMatchObject({
      faces: STEP_LAYER_ORDER.faces,
      constraints: [[1, 0, 1]],
      order: [[1, 0, 1]],
    });
    // Counted by the dialog, not as a pose; and nothing restored: the order was the dialog's.
    expect(analytics.trackDiagramPicturePosed).not.toHaveBeenCalled();
    expect(hostEngine.resolveLayerOrder).not.toHaveBeenCalled();
    // A verb after it draws from the new fold, in its order.
    await controller.run({ verb: 'rotate-left' });
    expect(hostEngine.resolveLayerOrder).not.toHaveBeenCalled();
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledOnce();
    controller.dispose();
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
  });

  it('an Apply the dialog’s Rotate turned lands at the turn, in its one undo step', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = (request) => ({
      kind: 'applied',
      applied: { record: CHOSEN, relations: CHOSEN_RELATIONS, source: request.source },
      turnDeg: 330,
    });
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(true);
    expect(labelsSince(entries)).toEqual(['Change layer order']);
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-flat', rotationDeg: 330 } });
    expect(asked().look.turnDeg).toBe(0);
    controller.dispose();
  });

  it('an Apply that only turned the step turns it with Rotate’s own verb, counted by the dialog', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'rotate-right' });
    analytics.trackDiagramPicturePosed.mockClear();
    dialog.outcome = () => ({ kind: 'unchanged', turnDeg: 45 });
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(false);
    expect(asked().look.turnDeg).toBe(15);
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-flat', rotationDeg: 45 } });
    expect(labelsSince(entries)).toEqual(['Adjust pose']);
    expect(layerOrderOf(stepId)).toBeUndefined();
    expect(analytics.trackDiagramPicturePosed).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('Apply → undo → Turn Over draws the order before Apply; redo brings the applied one back', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    apply();
    await controller.editLayerOrder();
    const applied = layerOrderOf(stepId);
    expect(applied).toBeDefined();
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(1);

    // Undo: the step has no record again, and the fold in the applied order is let go at once.
    await historyStep(controller, () => state().undoDiagram());
    expect(layerOrderOf(stepId)).toBeUndefined();
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
    vi.mocked(bindings.runtime!.fold).mockClear();
    await controller.run({ verb: 'turn-over' });
    // The kernel's own order, folded again: never the undone one.
    expect(bindings.runtime!.fold).toHaveBeenCalledOnce();
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledOnce();
    expect(pictured()).toBe(7);
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-flat', side: 'back' } });
    expect(layerOrderOf(stepId)).toBeUndefined();
    expect(applied).not.toBe(layerOrderOf(stepId));
    controller.dispose();
  });

  it('redo of an Apply lets the kernel’s fold go, and the next verb draws the applied order', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    apply();
    await controller.editLayerOrder();
    const applied = layerOrderOf(stepId)!;
    await historyStep(controller, () => state().undoDiagram());
    await controller.run({ verb: 'show-folded' });
    expect(foldedFigureHandleRefCount(7)).toBe(1);
    // `show-folded` on a flat step changes nothing to undo, so the redo is the Apply's.
    await historyStep(controller, () => state().redoDiagram());
    expect(layerOrderOf(stepId)).toBe(applied);
    expect(foldedFigureHandleRefCount(7)).toBe(0);
    await controller.run({ verb: 'turn-over' });
    // Restored from the record by the host engine, then folded in its order.
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledOnce();
    expect(orderedWith()).toEqual(Uint32Array.of(1, 0));
    expect(pictured()).toBe(ORDERED_HANDLE);
    controller.dispose();
  });

  it('Apply onto a constrained step, then undo: Turn Over draws the record before Apply, not the dialog’s', async () => {
    const stepId = await linkedStep();
    useWorkspaceStore.setState({
      diagram: setLinkedLayerOrder(state().diagram!, stepId, stepLayerOrderJson()),
    });
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    const before = layerOrderOf(stepId)!;
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledOnce();
    // With a record, the dialog restores it itself: no scene of the order shown.
    apply();
    await controller.editLayerOrder();
    expect(asked().record?.constraints).toEqual(STEP_LAYER_ORDER.constraints);
    expect(asked().shown).toBeUndefined();
    expect(stepLayerOrderOf(layerOrderOf(stepId))?.record.constraints).toEqual([[1, 0, 1]]);
    expect(orderedWith()).toEqual(CHOSEN_RELATIONS);
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(1);

    await historyStep(controller, () => state().undoDiagram());
    expect(layerOrderOf(stepId)).toBe(before);
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
    await controller.run({ verb: 'turn-over' });
    // The record before Apply, restored again: the host engine's relations, not the dialog's.
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledTimes(2);
    expect(orderedWith()).toEqual(Uint32Array.of(1, 0));
    expect(stepLayerOrderOf(layerOrderOf(stepId))?.record.constraints).toEqual(
      STEP_LAYER_ORDER.constraints
    );
    expect(render(stepId)).toMatchObject({ render: { side: 'back' } });
    controller.dispose();
  });

  it('keeps a held fold through an undo that leaves its record as it was', async () => {
    const stepId = await linkedStep();
    useWorkspaceStore.setState({
      diagram: setLinkedLayerOrder(state().diagram!, stepId, stepLayerOrderJson()),
    });
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'rotate-right' });
    await historyStep(controller, () => state().undoDiagram());
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(1);
    await controller.run({ verb: 'turn-over' });
    expect(hostEngine.resolveLayerOrder).toHaveBeenCalledOnce();
    controller.dispose();
  });

  it('keeps the record through Reset Pose: the same text, drawn from the fold it holds', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    apply();
    await controller.editLayerOrder();
    await controller.run({ verb: 'turn-over' });
    await controller.run({ verb: 'rotate-right' });
    const kept = layerOrderOf(stepId);
    await controller.run({ verb: 'reset' });
    expect(render(stepId)).toMatchObject({
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 0 },
    });
    expect(layerOrderOf(stepId)).toBe(kept);
    // No restore, no new fold, no step of the kernel's enumeration.
    expect(hostEngine.resolveLayerOrder).not.toHaveBeenCalled();
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledOnce();
    expect(bindings.runtime!.foldToCase).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('writes nothing for an Apply onto a step that changed while the dialog was open', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = (request) => {
      // Something else changed the step meanwhile.
      useWorkspaceStore.setState({
        diagram: setLinkedLayerOrder(state().diagram!, stepId, stepLayerOrderJson()),
      });
      return {
        kind: 'applied',
        applied: { record: CHOSEN, relations: CHOSEN_RELATIONS, source: request.source },
      };
    };
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(false);
    expect(state().diagramHistory.past).toHaveLength(entries);
    expect(layerOrderOf(stepId)).toBe(stepLayerOrderJson());
    expect(bindings.runtime!.foldWithOrder).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('writes nothing, keeps its fold and says so when the kernel cannot draw the order applied (D3)', async () => {
    const stepId = await linkedStep();
    bindings.runtime = fakeCaptureRuntime({
      foldWithOrder: vi.fn(async () => ({
        status: 'refused' as const,
        refusal: { code: 'digest_mismatch' } as never,
      })),
    });
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    apply();
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(false);
    expect(state().diagramHistory.past).toHaveLength(entries);
    expect(layerOrderOf(stepId)).toBeUndefined();
    expect(foldedFigureHandleRefCount(7)).toBe(1);
    expect(toasts.error).toHaveBeenCalledWith(
      'This layer order couldn’t be drawn, so nothing was changed.'
    );
    controller.dispose();
  });

  it('holds no fold for an Apply that lands after the detail closed', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = (request) => {
      controller.dispose();
      return {
        kind: 'applied',
        applied: { record: CHOSEN, relations: CHOSEN_RELATIONS, source: request.source },
      };
    };
    expect(await controller.editLayerOrder()).toBe(false);
    expect(bindings.runtime!.foldWithOrder).not.toHaveBeenCalled();
    expect(foldedFigureHandleRefCount(7)).toBe(0);
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
  });

  it('holds only the new fold for an Apply after the engine was lost while the dialog was open', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = async (request) => {
      // The CP engine restarts under the dialog: its handles are gone, the registry reset with them.
      controller.engineLost();
      await resetFoldedFigureHandles();
      return {
        kind: 'applied',
        applied: { record: CHOSEN, relations: CHOSEN_RELATIONS, source: request.source },
      };
    };
    expect(await controller.editLayerOrder()).toBe(true);
    // The old fold forgotten with the engine that held it; the applied one held in the new one.
    expect(foldedFigureHandleRefCount(7)).toBe(0);
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(1);
    controller.dispose();
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
  });

  it('opens nothing on a step whose creases fold in 3D now, and says so', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        handle: 1,
        document: cpDocument(undefined, (cp, id) =>
          id === 8 ? { ...cp, fold_magnitude: 90 } : cp
        ),
        geometry: null,
      } as unknown as OristudioCpDocumentState,
    });
    expect(await controller.editLayerOrder()).toBe(false);
    expect(dialog.openLayerOrderDialog).not.toHaveBeenCalled();
    expect(toasts.message).toHaveBeenCalledWith(
      'This step’s creases fold in 3D now, and layer order works on flat folds. Refresh the step to see it.'
    );
    controller.dispose();
  });

  // The parity guard: with no record, a pose's kernel calls are exactly those before H7 and H8, in order.
  it('makes exactly the kernel calls it always did for a step with no record', async () => {
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'rotate-right' });
    await controller.run({ verb: 'turn-over' });
    await controller.run({ verb: 'next-solution' });
    await controller.run({ verb: 'previous-solution' });
    await controller.run({ verb: 'reset' });
    await controller.run({ verb: 'show-crease-pattern' });
    expect(kernelCalls(bindings.runtime!)).toEqual([
      // The face its folds hold still (the middle of its paper, as linked): asked once, for every verb after.
      'startingFaceAt',
      // Show Folded: one fold, read once.
      'fold',
      'renderSnapshot(7)',
      'paperScene(7)',
      // Rotate Right draws again from what was read: no call.
      // Turn Over: a model change on the held fold.
      'setModel(7)',
      'renderSnapshot(7)',
      'paperScene(7)',
      // Next Layer Order: the search's next, on the same handle.
      'foldAnother(7)',
      'renderSnapshot(7)',
      'paperScene(7)',
      // Previous: a jump back.
      'foldToCase(7)',
      'renderSnapshot(7)',
      'paperScene(7)',
      // Reset Pose: back to the front.
      'setModel(7)',
      'renderSnapshot(7)',
      'paperScene(7)',
      // Show Crease Pattern folds nothing; the fold is let go through the registry.
    ]);
    expect(bindings.runtime!.source).not.toHaveBeenCalled();
    expect(bindings.runtime!.foldWithOrder).not.toHaveBeenCalled();
    expect(hostEngine.resolveLayerOrder).not.toHaveBeenCalled();
    controller.dispose();
  });

  // Review… is the Step pane's flag's (D14): through Pose too while the step is open there, one session per step.
  it('reviews a flagged step shown as its crease pattern: opens on its record, and Apply folds it flat', async () => {
    const stepId = await linkedStep();
    const flagged = stepLayerOrderJson({
      ...STEP_LAYER_ORDER,
      attention: { reason: 'conflict', count: 1 },
    });
    useWorkspaceStore.setState({ diagram: setLinkedLayerOrder(state().diagram!, stepId, flagged) });
    const controller = createPoseController(stepId, listener());
    // Edit… is a flat fold's: nothing opens from a crease pattern.
    expect(await controller.editLayerOrder('edit')).toBe(false);
    expect(dialog.openLayerOrderDialog).not.toHaveBeenCalled();
    apply();
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder('review')).toBe(true);
    // On its record, for the dialog to restore and mark; nothing restored here.
    expect(asked().record?.attention).toEqual({ reason: 'conflict', count: 1 });
    expect(asked().shown).toBeUndefined();
    expect(hostEngine.resolveLayerOrder).not.toHaveBeenCalled();
    // Applied: folded flat in the pose it would show, the dialog's record, one undo step.
    expect(render(stepId)).toMatchObject({ render: { mode: 'folded-flat' } });
    expect(stepLayerOrderOf(layerOrderOf(stepId))?.record.constraints).toEqual([[1, 0, 1]]);
    expect(labelsSince(entries)).toEqual(['Change layer order']);
    expect(foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(1);
    controller.dispose();
  });
});

/**
 * A kernel that hands out a new handle per figure, and says what was used
 * after it was freed (`strict`: answering as the kernel's arena answers a
 * freed slot, "invalid folded figure handle"); a call of a name can be held
 * until let through. From the #523 review's ledger.
 */
function trackingKernel({ strict = true }: { strict?: boolean } = {}) {
  let next = 100;
  const live = new Set<number>();
  const freed = new Set<number>();
  const usedAfterFree: string[] = [];
  const gates = new Map<string, { reach: () => void; wait: Promise<void> }>();
  const gated = async (name: string) => {
    const gate = gates.get(name);
    if (!gate) return;
    gates.delete(name);
    gate.reach();
    await gate.wait;
  };
  const use = async (name: string, handle: number) => {
    await gated(name);
    if (freed.has(handle) || !live.has(handle)) {
      usedAfterFree.push(`${name}(${handle})`);
      if (strict) throw new Error('invalid folded figure handle');
    }
  };
  const free = (handle: number) => {
    freed.add(handle);
    live.delete(handle);
  };
  setFoldedFigureHandleFree(free);
  const folded = () => {
    const handle = next++;
    live.add(handle);
    return handle;
  };
  const runtime = fakeCaptureRuntime({
    fold: vi.fn(async () => ({
      handle: folded(),
      discoveredCases: 1,
      displayStyle: 'Paper5' as const,
      outcome: 'Solved' as const,
    })),
    foldWithOrder: vi.fn(async () => ({
      status: 'folded' as const,
      handle: folded(),
      discoveredCases: 1,
      displayStyle: 'Paper5' as const,
      outcome: 'Solved' as const,
      currentCase: 1,
      hasNext: false,
    })),
    source: vi.fn(async (handle: number) => {
      await use('source', handle);
      return fakeFoldSource();
    }),
    setModel: vi.fn(async (handle: number) => {
      await use('setModel', handle);
      return { discoveredCases: 1, displayStyle: 'Paper5' as const };
    }),
    renderSnapshot: vi.fn(async (handle: number) => {
      await use('renderSnapshot', handle);
      return squareRenderSnapshot();
    }),
    paperScene: vi.fn(async (handle: number) => {
      await use('paperScene', handle);
      return halfFoldKernelScene();
    }),
    free: vi.fn(async (handle: number) => free(handle)),
  });
  return {
    runtime,
    live,
    usedAfterFree,
    /** Hold the next call of `name` until `release`; `reached` once it is held. */
    gate(name: string) {
      let reach!: () => void;
      let release!: () => void;
      const reached = new Promise<void>((resolve) => (reach = resolve));
      const wait = new Promise<void>((resolve) => (release = resolve));
      gates.set(name, { reach, wait });
      return { reached, release };
    },
  };
}

// An undo heard while a verb of this step reads the fold Pose holds — Apply, Turn Over, ⌘Z some milliseconds
// later on kabuto (#523 review): the fold in the undone order is let go only once that read is over.
describe('the Layer order dialog on a step shown Simulated in its folded order', () => {
  const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
  const paper = (value: number) => [value, 0, -0.25, 1.5];
  const at = (value: number): DiagramSavedShape => ({
    sheet: 'sk1:sheet',
    state: encodeSimulatorShapeState(new Float32Array(paper(value)))!,
    settled: true,
  });
  const SIMULATED = {
    mode: 'simulated',
    foldPercent: 40,
    view,
    foldedOrder: true,
    shape: at(0.5),
  } as const;
  const inSource = STEP_LAYER_ORDER_IN_SOURCE;
  const CHOSEN: LayerOrderRecord = { ...inSource, constraints: [[1, 0, 1]], order: [[1, 0, 1]] };
  const chosen = (request: LayerOrderRequest): LayerOrderDialogOutcome => ({
    kind: 'applied',
    applied: { record: CHOSEN, relations: Uint32Array.of(0, 1), source: request.source },
  });
  /** What the kernel's own order stacks, and what the dialog's does: the far half under, then over. */
  const order = (farOver: boolean) => foldedOrderOfScene(halfFoldOnSheetKernelScene({ farOver }))!;
  const cp = (stepId: string) => render(stepId) as DiagramCpSource;
  const constraints = (stepId: string) =>
    stepLayerOrderOf(cp(stepId).layerOrder)?.record.constraints;
  const labelsSince = (entries: number) =>
    state()
      .diagramHistory.past.slice(entries)
      .map((entry) => entry.label);
  const ask = (controller: ReturnType<typeof createPoseController>) =>
    controller.foldedOrder(new AbortController().signal);
  /** What the simulator was asked to draw again: the positions, from where, in what order. */
  const redrawn = () =>
    vi.mocked(simulator.shape!).mock.calls.map(([, shape, from, , stacked]) => ({
      paper: [...shape.state],
      yaw: from.yaw,
      stacked,
    }));
  const save = (value: number, yaw: number, drawnIn?: SheetFoldedOrder) => ({
    foldPercent: 60,
    view: { ...view, yaw },
    foldedOrder: true,
    ...(drawnIn ? { drawnIn } : {}),
    capture: Promise.resolve({ scene: sheetWithCrease(), shape: at(value) }),
  });

  async function simulatedStep(shown: Partial<typeof SIMULATED> = {}) {
    const stepId = await linkedStep();
    useWorkspaceStore.setState({
      diagram: {
        ...state().diagram!,
        steps: stepsIn(state().diagram!).map((step) =>
          step.id === stepId && step.source?.kind === 'cp'
            ? { ...step, source: { ...step.source, render: { ...SIMULATED, ...shown } } }
            : step
        ),
      },
    });
    return {
      stepId,
      controller: createPoseController(stepId, listener()),
      entries: state().diagramHistory.past.length,
    };
  }

  beforeEach(() => {
    simulator.shape = vi.fn<SimulateShape>(async () => sheetWithCrease());
    bindings.runtime = fakeCaptureRuntime({
      paperScene: vi.fn(async (handle: number) =>
        halfFoldOnSheetKernelScene({ farOver: handle === ORDERED_HANDLE })
      ),
    });
    dialog.outcome = chosen;
  });

  it('opens on the flat fold it finishes as, and an Apply changes nothing but the order its layers are in', async () => {
    const { stepId, controller, entries } = await simulatedStep();
    let capture: { blocksPose?: boolean } | undefined;
    simulator.shape = vi.fn<SimulateShape>(async () => {
      capture = state().diagramCaptures[stepId];
      return sheetWithCrease();
    });
    expect(await controller.editLayerOrder('edit', 'diagram_step')).toBe(true);
    const request = dialog.openLayerOrderDialog.mock.calls[0]![0] as LayerOrderRequest;
    // It stores no turn and no held face, so it is offered neither.
    expect(request).toMatchObject({ surface: 'diagram_step', record: null, rotate: false });
    expect(request.held).toBeUndefined();
    expect(labelsSince(entries)).toEqual(['Change layer order']);
    expect(cp(stepId).render).toStrictEqual(SIMULATED);
    expect(constraints(stepId)).toEqual([[1, 0, 1]]);
    // Its picture is the paper where it was, in the dialog's order; the live view stays up meanwhile.
    expect(redrawn()).toEqual([{ paper: paper(0.5), yaw: view.yaw, stacked: order(true) }]);
    expect(capture).toBeDefined();
    expect(capture?.blocksPose).toBeUndefined();
    expect(foldedFigureHandleRefCount(7) + foldedFigureHandleRefCount(ORDERED_HANDLE)).toBe(0);
    controller.dispose();
  });

  it('has the order for the live view with no other fold, and the one before for an undo', async () => {
    const { stepId, controller } = await simulatedStep();
    const before = await ask(controller);
    expect(before).toEqual({ kind: 'order', order: order(false) });
    await controller.editLayerOrder();
    const folds = vi.mocked(bindings.runtime!.fold).mock.calls.length;
    const after = await ask(controller);
    expect(after).toEqual({ kind: 'order', order: order(true) });
    controller.historyMoved();
    state().undoDiagram();
    await Promise.resolve();
    expect(constraints(stepId)).toBeUndefined();
    expect(cp(stepId).render).toEqual(SIMULATED);
    expect(await ask(controller)).toBe(before);
    controller.historyMoved();
    state().redoDiagram();
    await Promise.resolve();
    expect(await ask(controller)).toBe(after);
    expect(bindings.runtime!.fold).toHaveBeenCalledTimes(folds);
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledOnce();
    expect(hostEngine.resolveLayerOrder).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('goes on the step as a save under the open dialog leaves it', async () => {
    const { stepId, controller, entries } = await simulatedStep();
    dialog.outcome = async (request) => {
      // A pin, once the paper rests.
      await controller.simulate(save(0.75, 1));
      return chosen(request);
    };
    expect(await controller.editLayerOrder()).toBe(true);
    expect(labelsSince(entries)).toEqual(['Adjust pose', 'Change layer order']);
    expect(cp(stepId).render).toMatchObject({ foldPercent: 60, shape: at(0.75) });
    expect(redrawn()).toEqual([{ paper: paper(0.75), yaw: 1, stacked: order(true) }]);
    controller.dispose();
  });

  it('is of the order it opened on: one the step has had replaced since takes no Apply', async () => {
    const { stepId, controller, entries } = await simulatedStep();
    dialog.outcome = (request) => {
      useWorkspaceStore.setState({
        diagram: setLinkedLayerOrder(state().diagram!, stepId, stepLayerOrderJson()),
      });
      return chosen(request);
    };
    expect(await controller.editLayerOrder()).toBe(false);
    expect(cp(stepId).layerOrder).toBe(stepLayerOrderJson());
    expect(labelsSince(entries)).toEqual([]);
    controller.dispose();
  });

  it('lands a save taken while an order is applied after it, drawn again in that order', async () => {
    const { stepId, controller, entries } = await simulatedStep();
    const old = await ask(controller);
    if (old?.kind !== 'order') throw new Error('an order');
    let draw = () => {};
    simulator.shape = vi.fn<SimulateShape>(async () => {
      // The Apply's own picture waits; the save's does not.
      if (vi.mocked(simulator.shape!).mock.calls.length === 1)
        await new Promise<void>((resolve) => (draw = resolve));
      return sheetWithCrease();
    });
    const applying = controller.editLayerOrder();
    await vi.waitFor(() => expect(simulator.shape).toHaveBeenCalledOnce());
    // Pose left, say, as it was drawn: in the order before.
    const saving = controller.simulate(save(0.75, 1, old.order));
    await new Promise((resolve) => setTimeout(resolve, 0));
    draw();
    expect(await applying).toBe(true);
    expect(await saving).toMatchObject({ status: 'captured' });
    expect(labelsSince(entries)).toEqual(['Change layer order', 'Adjust pose']);
    expect(constraints(stepId)).toEqual([[1, 0, 1]]);
    expect(cp(stepId).render).toMatchObject({ foldPercent: 60, shape: at(0.75) });
    expect(redrawn().at(-1)).toEqual({ paper: paper(0.75), yaw: 1, stacked: order(true) });

    // One drawn in the order the step has now is as the live view drew it.
    const now = await ask(controller);
    if (now?.kind !== 'order') throw new Error('an order');
    vi.mocked(simulator.shape).mockClear();
    await controller.simulate(save(0.25, 2, now.order));
    expect(cp(stepId).render).toMatchObject({ shape: at(0.25) });
    expect(simulator.shape).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('stays Simulated where Folded layer order goes off as the dialog opens, and has the order for later', async () => {
    const { stepId, controller, entries } = await simulatedStep();
    dialog.outcome = async (request) => {
      await controller.simulate({ ...save(0.75, 1), foldedOrder: false, counted: true });
      return chosen(request);
    };
    expect(await controller.editLayerOrder()).toBe(true);
    expect(labelsSince(entries)).toEqual(['Adjust pose', 'Change layer order']);
    expect(cp(stepId).render).toMatchObject({ mode: 'simulated', foldPercent: 60 });
    expect(cp(stepId).render).not.toHaveProperty('foldedOrder');
    expect(constraints(stepId)).toEqual([[1, 0, 1]]);
    // By depth, as the step is now.
    expect(redrawn()).toEqual([{ paper: paper(0.75), yaw: 1, stacked: null }]);
    controller.dispose();
  });

  it('does not open once Pose is left, though a save is still to land', async () => {
    const { controller, entries } = await simulatedStep();
    let land = () => {};
    const { fold } = bindings.runtime!;
    vi.mocked(fold).mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (land = resolve));
      return fold(...args);
    });
    const opening = controller.editLayerOrder();
    await vi.waitFor(() => expect(fold).toHaveBeenCalledOnce());
    // Its last pose, saved as it closes: after the fold the dialog asked for.
    const saving = controller.simulate(save(0.75, 1));
    controller.dispose({ flushOrbit: true });
    land();
    expect(await opening).toBe(false);
    expect(await saving).toMatchObject({ status: 'captured' });
    expect(dialog.openLayerOrderDialog).not.toHaveBeenCalled();
    expect(labelsSince(entries)).toEqual(['Adjust pose']);
  });

  it('lands an Apply though Pose is left while it is folded', async () => {
    const { stepId, controller, entries } = await simulatedStep();
    const foldWithOrder = bindings.runtime!.foldWithOrder!;
    vi.mocked(foldWithOrder).mockImplementationOnce(async (...args) => {
      controller.dispose({ flushOrbit: true });
      return foldWithOrder(...args);
    });
    expect(await controller.editLayerOrder()).toBe(true);
    expect(labelsSince(entries)).toEqual(['Change layer order']);
    expect(constraints(stepId)).toEqual([[1, 0, 1]]);
  });

  it('changes nothing where the order cannot be drawn on it, and says so', async () => {
    for (const drawn of ['mismatch', null] as const) {
      const { stepId, controller, entries } = await simulatedStep();
      simulator.shape = vi.fn<SimulateShape>(async () => drawn);
      const before = render(stepId);
      expect(await controller.editLayerOrder()).toBe(false);
      expect(render(stepId)).toBe(before);
      expect(labelsSince(entries)).toEqual([]);
      expect(toasts.error).toHaveBeenLastCalledWith(
        'This layer order couldn’t be drawn, so nothing was changed.'
      );
      controller.dispose();
    }
  });

  it('is not drawn by depth instead, where the order applied stacks nothing', async () => {
    bindings.runtime = fakeCaptureRuntime({
      paperScene: vi.fn(async (handle: number) =>
        handle === ORDERED_HANDLE ? null : halfFoldOnSheetKernelScene({ farOver: false })
      ),
    });
    const { stepId, controller, entries } = await simulatedStep();
    const before = render(stepId);
    expect(await controller.editLayerOrder()).toBe(false);
    expect(simulator.shape).not.toHaveBeenCalled();
    expect(render(stepId)).toBe(before);
    expect(labelsSince(entries)).toEqual([]);
    controller.dispose();
  });

  it('opens on no other simulation: one drawn by depth has no order to choose', async () => {
    const { stepId, controller } = await simulatedStep();
    const { foldedOrder: _on, ...byDepth } = SIMULATED;
    useWorkspaceStore.setState({
      diagram: {
        ...state().diagram!,
        steps: stepsIn(state().diagram!).map((step) =>
          step.id === stepId && step.source?.kind === 'cp'
            ? { ...step, source: { ...step.source, render: byDepth } }
            : step
        ),
      },
    });
    expect(await controller.editLayerOrder()).toBe(false);
    expect(dialog.openLayerOrderDialog).not.toHaveBeenCalled();
    controller.dispose();
  });
});

describe('an undo that lands while Pose reads its held fold (#523 review)', () => {
  const CHOSEN: LayerOrderRecord = {
    ...STEP_LAYER_ORDER_IN_SOURCE,
    constraints: [[1, 0, 1]],
    order: [[1, 0, 1]],
  };
  const applied = (request: LayerOrderRequest): LayerOrderDialogOutcome => ({
    kind: 'applied',
    applied: { record: CHOSEN, relations: Uint32Array.of(0, 1), source: request.source },
  });
  const layerOrderOf = (stepId: string) => {
    const source = render(stepId);
    return source?.kind === 'cp' ? source.layerOrder : undefined;
  };
  const settled = async () => {
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  };

  it('lets a turn-over read the fold it began on, then lets that fold go', async () => {
    const kernel = trackingKernel();
    bindings.runtime = kernel.runtime;
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = applied;
    expect(await controller.editLayerOrder()).toBe(true);
    const [ordered] = [...kernel.live];
    const gate = kernel.gate('paperScene');
    const turning = controller.run({ verb: 'turn-over' });
    await gate.reached;
    // ⌘Z: the canvas sessions hear it, then the Apply is undone, while the turn reads its picture.
    controller.historyMoved();
    expect(state().undoDiagram()).toBe(true);
    await settled();
    expect(kernel.live.has(ordered!)).toBe(true);
    gate.release();
    await turning;
    await settled();
    expect(kernel.usedAfterFree).toEqual([]);
    expect(toasts.error).not.toHaveBeenCalled();
    // The turn landed on the step it began on, not the undone one, and wrote nothing.
    expect(layerOrderOf(stepId)).toBeUndefined();
    // Then the fold in the undone order is let go.
    expect(kernel.live.size).toBe(0);
    controller.dispose();
  });

  it('lets Edit order… read its source from the fold it held, opens nothing on the step it no longer is, then lets that fold go', async () => {
    const kernel = trackingKernel();
    bindings.runtime = kernel.runtime;
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = applied;
    expect(await controller.editLayerOrder()).toBe(true);
    const [ordered] = [...kernel.live];
    dialog.openLayerOrderDialog.mockClear();
    const gate = kernel.gate('source');
    const opening = controller.editLayerOrder();
    await gate.reached;
    controller.historyMoved();
    expect(state().undoDiagram()).toBe(true);
    await settled();
    expect(kernel.live.has(ordered!)).toBe(true);
    gate.release();
    expect(await opening).toBe(false);
    await settled();
    expect(kernel.usedAfterFree).toEqual([]);
    expect(toasts.error).not.toHaveBeenCalled();
    // Read for a step the undo has taken back: the dialog would open on what the step no longer is.
    expect(dialog.openLayerOrderDialog).not.toHaveBeenCalled();
    expect(kernel.live.size).toBe(0);
    controller.dispose();
  });

  it('still lets a stale fold go at once when nothing of the step is being read', async () => {
    const kernel = trackingKernel();
    bindings.runtime = kernel.runtime;
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = applied;
    await controller.editLayerOrder();
    expect(kernel.live.size).toBe(1);
    controller.historyMoved();
    expect(state().undoDiagram()).toBe(true);
    await settled();
    expect(kernel.live.size).toBe(0);
    expect(layerOrderOf(stepId)).toBeUndefined();
    controller.dispose();
    expect(kernel.usedAfterFree).toEqual([]);
  });
});

// The Hold still pin from Pose (`implementation-plans/hold-still-face.md`, P5): an Apply after it moved is a
// capture outside Pose, as Refresh is, and Pose folds from the step's new hold.
describe('the Hold still pin from Pose', () => {
  /** The spot picked, on the left square: face 2 lies under it, face 1 under every other spot and the middle. */
  const SPOT = { x: 60, y: 30 };
  const kernel = () =>
    fakeCaptureRuntime({
      startingFaceAt: vi.fn(async (_lines: number[], spot: { x: number; y: number } | null) =>
        spot?.x === SPOT.x && spot.y === SPOT.y
          ? { starting_face_id: 2, point: spot, found: 'spot' as const, ring: [] }
          : null
      ),
      holdSourceAt: vi.fn(async (source) => ({
        source: { ...source, starting_face_id: 2, digest: 'reheld-digest' },
        held: { starting_face_id: 2, point: SPOT, found: 'spot' as const, ring: [] },
        other_side: true,
      })),
    });
  const heldApply = (request: LayerOrderRequest): LayerOrderDialogOutcome => ({
    kind: 'applied',
    applied: {
      record: STEP_LAYER_ORDER_IN_SOURCE,
      relations: Uint32Array.of(1, 0),
      source: request.source,
    },
    turnDeg: 90,
    held: { spot: SPOT, startingFaceId: 2, sideChanged: true, relations: Uint32Array.of(1, 0) },
  });
  const asked = () => dialog.openLayerOrderDialog.mock.calls.at(-1)![0] as LayerOrderRequest;
  const AFFINE = {
    kind: 'affine' as const,
    amount: 0.03,
    keep: 'top' as const,
    skew: 1,
    axisDeg: 81,
  };

  beforeEach(() => {
    // The record the Apply saves, restored as it is whenever Pose folds the step again.
    hostEngine.resolveLayerOrder.mockImplementation(async (source: LayerOrderSource) =>
      fakeLayerOrderResolutions.applied(STEP_LAYER_ORDER_IN_SOURCE, source)
    );
  });

  it('offers the pin where the step is held now, pressed only from the Held face row’s Pick', async () => {
    bindings.runtime = kernel();
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    await controller.editLayerOrder();
    // A link made now holds the middle: no spot, and a fold held anew rests at Rotation 0°.
    expect(asked().held).toEqual({ spot: null, restTurnDeg: 0 });
    await controller.editLayerOrder('edit', 'diagram_step', { armHold: true });
    expect(asked().held).toEqual({ spot: null, restTurnDeg: 0, armed: true });
    controller.dispose();
  });

  it('ends the preview, holds the face as a capture outside Pose, and folds from the new hold after', async () => {
    bindings.runtime = kernel();
    const stepId = await linkedStep();
    const heard = listener();
    const controller = createPoseController(stepId, heard);
    await controller.run({ verb: 'show-folded' });
    await controller.run({ verb: 'spread-kind', kind: 'affine' });
    controller.previewSpread({ slider: 'amount', kind: 'affine', value: 0.1 });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ picture: expect.anything() }),
      expect.any(String)
    );
    const before = render(stepId);
    if (before?.kind !== 'cp') throw new Error('linked');
    dialog.outcome = heldApply;
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(true);
    // The drag's preview was of the fold before: taken down.
    expect(heard.preview).toHaveBeenLastCalledWith(null, null);
    // One capture, named as every Apply is: the face its own, from the front at the dialog's turn, the spread kept.
    expect(
      state()
        .diagramHistory.past.slice(entries)
        .map((entry) => entry.label)
    ).toEqual(['Change layer order']);
    const after = render(stepId);
    if (after?.kind !== 'cp') throw new Error('linked');
    expect(after.held).toEqual({ at: [60, 30], own: true });
    expect(after.render).toMatchObject({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 90,
      spread: AFFINE,
    });
    expect(bindings.runtime!.foldWithOrder).toHaveBeenCalledWith(
      expect.objectContaining({ digest: 'reheld-digest' }),
      Uint32Array.of(0, 1),
      expect.objectContaining({ state: 'Front0' })
    );
    // Another fold to Pose: what it learns of the old one is not shown for the new.
    expect(linkedFoldKey(stepId, after)).not.toBe(linkedFoldKey(stepId, before));
    // The next preview is not drawn from the fold Pose held for the old face: it folds from the new one.
    vi.mocked(bindings.runtime!.fold).mockClear();
    controller.previewSpread({ slider: 'amount', kind: 'affine', value: 0.12 });
    expect(heard.preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ picture: null }),
      linkedFoldKey(stepId, after)
    );
    // Drawn once the new face's fold is held.
    await vi.waitFor(() =>
      expect(heard.preview).toHaveBeenLastCalledWith(
        expect.objectContaining({ picture: expect.objectContaining({ kind: 'scene' }) }),
        linkedFoldKey(stepId, after)
      )
    );
    expect(bindings.runtime!.fold).toHaveBeenCalled();
    expect(vi.mocked(bindings.runtime!.fold).mock.calls.every(([face]) => face === 2)).toBe(true);
    expect(state().diagramCaptures).toEqual({});
    // And every verb after it: face 2.
    await controller.run({ verb: 'rotate-right' });
    expect(vi.mocked(bindings.runtime!.fold).mock.calls.every(([face]) => face === 2)).toBe(true);
    expect(render(stepId)).toMatchObject({
      held: { at: [60, 30], own: true },
      render: { rotationDeg: 105 },
    });
    controller.dispose();
  });

  it('answers a step already capturing as a Refresh does: nothing written, nothing said', async () => {
    bindings.runtime = kernel();
    const stepId = await linkedStep();
    const controller = createPoseController(stepId, listener());
    await controller.run({ verb: 'show-folded' });
    dialog.outcome = (request) => {
      // Another capture of the step began while the dialog was up.
      useWorkspaceStore.setState({ diagramCaptures: { [stepId]: { runId: null } } });
      return heldApply(request);
    };
    const before = render(stepId);
    const entries = state().diagramHistory.past.length;
    expect(await controller.editLayerOrder()).toBe(false);
    expect(render(stepId)).toBe(before);
    expect(state().diagramHistory.past).toHaveLength(entries);
    expect(bindings.runtime!.holdSourceAt).not.toHaveBeenCalled();
    expect([toasts.error.mock.calls, toasts.message.mock.calls]).toEqual([[], []]);
    // As a Refresh of the same step answers it.
    expect(await refreshDiagramStep(stepId)).toBe(false);
    expect(state().diagramHistory.past).toHaveLength(entries);
    expect([toasts.error.mock.calls, toasts.message.mock.calls]).toEqual([[], []]);
    useWorkspaceStore.setState({ diagramCaptures: {} });
    controller.dispose();
  });
});
