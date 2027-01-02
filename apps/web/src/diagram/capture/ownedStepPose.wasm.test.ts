/**
 * Pose on a step that owns its pattern, with the real kernels: every verb
 * drawn as a linked step's is, on one engine from the first verb until the
 * step is left, whatever happens to the step, to that engine, or to Edit.
 */
import '../../layer-spread/captureWorker.testSupport';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { endOpenCanvasSessions } from '../../cp-workspace/canvasObjects/canvasSessions';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import { sheetWithCrease } from '../../lib/paper/paperScene.fixtures';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { editPattern, watchEditPattern } from '../../store/workspaceStore/diagramPatternSources';
import { isDiagramTurningModel } from '../../store/workspaceStore/diagramState';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import { stepById, type DiagramCpSource } from '../document/diagramDocument';
import { flipCreasePatternCreases, showCreasePatternSide } from './creasePatternSide';
import {
  HALVED,
  InProcessWorker,
  LETTER,
  RAISED,
  WorkerErrorEvent,
} from './inProcessWorkers.testSupport';
import { openInEdit, ownStep } from './ownedStep.testSupport';
import { knownCreasesOf } from './captureCreases';
import { stepSheet } from './linkStatus';
import type { DiagramPattern } from './patternSource';
import {
  CHANGE_LIGHT_LABEL,
  createPoseController,
  type PoseController,
  type SimulatedCapture,
} from './poseController';
import { queueStepPoseEdit } from './stepPoseQueue';
import { showLinkedStepAs } from './stepCaptureActions';

const edit = vi.hoisted(() => ({
  kernel: null as unknown,
  lost: new Set<(loss: { engine: string }) => void>(),
}));
// Edit's kernel in-process, where the app reaches it through its worker.
vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => edit.kernel,
  isEngineConnected: () => edit.kernel !== null,
  onEngineLost: (listener: (loss: { engine: string }) => void) => {
    edit.lost.add(listener);
    return () => edit.lost.delete(listener);
  },
}));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reportError: vi.fn(),
}));
const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

const { engines, instead } = InProcessWorker;
const state = () => useWorkspaceStore.getState();
const step = (stepId: string) => stepById(state().diagram!, stepId)!;
const source = (stepId: string) => step(stepId).source as DiagramCpSource;
const picture = (stepId: string) => step(stepId).picture;
const labels = () => state().diagramHistory.past.map((entry) => entry.label);
/** Undo, as its key does it. */
const undo = () => {
  endOpenCanvasSessions('history');
  state().undoDiagram();
};
const never = () => new Promise<never>(() => undefined);
/** How many engines were started, and how many of them still run. */
const count = () => [engines.length, InProcessWorker.running()];
const calls = (engine: InProcessWorker | undefined, method: string) =>
  engine?.calls.filter((called) => called === method).length ?? 0;

describe.skipIf(!wasmAvailable)('Pose on a step that owns its pattern', () => {
  let kernel: OristudioCpWorkerApi;
  /** What Edit's kernel was asked for. */
  let asked: string[];
  const open: { controller: PoseController; leave: () => void }[] = [];

  beforeAll(async () => {
    const { cpKernel } = await import('../dataset/datasetKernel');
    kernel = cpKernel();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('Worker', InProcessWorker);
    vi.stubGlobal('ErrorEvent', WorkerErrorEvent);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    InProcessWorker.reset();
    asked = [];
    edit.kernel = null;
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
  });
  afterEach(() => {
    for (const { leave } of open.splice(0)) leave();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function connectEdit() {
    edit.kernel = new Proxy(kernel, {
      get: (target, name: string) => {
        asked.push(name);
        return target[name as keyof OristudioCpWorkerApi];
      },
    });
  }

  /** The step open in Pose, its controller hearing Edit as the app has it, and what it told its view. */
  function pose(stepId: string) {
    const views = {
      spatial: vi.fn(),
      connected: vi.fn(),
      solutions: vi.fn(),
      mirrorAxes: vi.fn(),
      preview: vi.fn(),
      turn: vi.fn(),
    };
    const controller = createPoseController(stepId, views);
    const unwatch = watchEditPattern(controller);
    const leave = () => {
      unwatch();
      controller.dispose();
    };
    open.push({ controller, leave });
    return { ...views, ...controller, leave };
  }

  /** A step that owns the sheet folded in half, shown folded, no engine open and nothing to undo. */
  async function folded(drawing = HALVED): Promise<string> {
    const stepId = await ownStep(kernel, drawing);
    expect(await showLinkedStepAs(stepId, 'folded', 'card')).toBe(true);
    InProcessWorker.reset();
    useWorkspaceStore.setState({ diagramHistory: { past: [], future: [] } });
    return stepId;
  }

  /** `press` made while a fold of the kernel hangs, and `then` once it does. */
  async function whileFolding(press: () => Promise<unknown>, then: () => void): Promise<void> {
    instead.set('foldFigure', never);
    const pressed = press();
    await vi.waitFor(() => expect(engines.at(-1)?.calls).toContain('foldFigure'));
    then();
    await pressed;
    instead.clear();
  }

  /**
   * `gestures` made on a step that owns `drawing`, then on one linked to it in
   * Edit: every picture, what each step was told and each undo entry are the
   * same, the first with nothing asked of Edit, each folded once by `folds`.
   */
  async function drawnAlike(
    drawing: typeof HALVED,
    folds: 'foldFigure' | 'fold3d',
    gestures: (
      posing: ReturnType<typeof pose>,
      take: (gesture: Promise<unknown>) => Promise<void>,
      pictures: unknown[]
    ) => Promise<void>
  ): Promise<void> {
    const own = await folded(drawing);
    connectEdit();
    const [linked] = await openInEdit(drawing, 1);
    const drawn = async (stepId: string) => {
      useWorkspaceStore.setState({ diagramHistory: { past: [], future: [] } });
      const posing = pose(stepId);
      const pictures: unknown[] = [];
      await gestures(
        posing,
        async (gesture) => {
          await gesture;
          const { render, thumbnail } = source(stepId);
          pictures.push([render, thumbnail, step(stepId).light, picture(stepId)]);
        },
        pictures
      );
      return {
        pictures,
        undo: labels(),
        orders: posing.solutions.mock.calls.map(([told]) => told),
        spatial: posing.spatial.mock.calls.map(([told]) => told),
      };
    };
    asked.length = 0;
    const owned = await drawn(own);
    expect(asked).toEqual([]);
    expect(count()).toEqual([1, 1]);
    expect(calls(engines[0], folds)).toBe(1);
    expect(owned).toEqual(await drawn(linked!));
    expect(count()).toEqual([1, 1]);
    expect(asked.filter((method) => method === folds)).toHaveLength(1);
    expect(toasts.error).not.toHaveBeenCalled();
  }

  it('draws every flat verb as a linked step’s is drawn, on one engine folded once', () =>
    drawnAlike(HALVED, 'foldFigure', async (posing, take, pictures) => {
      await take(posing.run({ verb: 'rotate-right' }));
      await take(posing.run({ verb: 'turn-over' }));
      await take(posing.run({ verb: 'upright' }));
      // It starts with its layers spread, whose own live view turns itself: off for a turn's preview, then on.
      await take(posing.run({ verb: 'spread-layers' }));
      posing.previewTurn(33);
      expect(posing.turn.mock.lastCall![0]).toMatchObject({ picture: { kind: 'scene' } });
      pictures.push(posing.turn.mock.lastCall![0]);
      await take(posing.commitTurn(33));
      await take(posing.run({ verb: 'spread-layers' }));
      posing.previewSpread({ slider: 'reveal', value: [0.4, 0.6] });
      await take(posing.commitSpread());
      await take(posing.run({ verb: 'spread-kind', kind: 'depth' }));
      posing.previewSpread({ slider: 'amount', kind: 'depth', value: 0.7 });
      expect(posing.preview.mock.lastCall![0]).toMatchObject({ picture: { kind: 'scene' } });
      pictures.push(posing.preview.mock.lastCall![0]);
      await take(posing.commitSpread());
      await take(posing.run({ verb: 'reset' }));
      await take(posing.run({ verb: 'show-crease-pattern' }));
      await take(posing.run({ verb: 'paper-side', side: 'back' }));
      await take(posing.run({ verb: 'flip-creases', on: true }));
      await take(posing.run({ verb: 'rotate-left' }));
      expect(new Set(pictures.map((entry) => JSON.stringify(entry))).size).toBeGreaterThan(10);
    }));

  it('folds its live 3D view, and draws an orbit, a light and the other side, as a linked step’s', () =>
    drawnAlike(RAISED, 'fold3d', async (posing, take, pictures) => {
      await posing.prepareSpatial();
      expect(posing.spatial.mock.lastCall![0]).toMatchObject({ model: {}, aux: {} });
      const past = labels().length;
      posing.pressOrbit(true);
      posing.orbit({ yaw: 0.8, pitch: -0.4, zoom: 1.2 }, { yaw: 0, pitch: 0, zoom: 1 });
      posing.pressOrbit(false);
      await vi.waitFor(() => expect(labels()).toHaveLength(past + 1), 3000);
      await take(Promise.resolve());
      const light = { enabled: true, azimuth: 80, elevation: 20 };
      await take(posing.run({ verb: 'relight' }, { light, label: CHANGE_LIGHT_LABEL }));
      await take(posing.run({ verb: 'turn-over' }));
      await take(posing.run({ verb: 'reset' }));
      expect(new Set(pictures.map((entry) => JSON.stringify(entry))).size).toBe(4);
    }));

  it('is turned by Turn Model while its 3D view is open', async () => {
    const stepId = await folded(RAISED);
    const turning = () =>
      isDiagramTurningModel({ ...state(), diagramDetail: 'pose', diagramPoseTurnModel: true });
    useWorkspaceStore.setState({ diagramSelectedStepId: stepId });
    expect(turning()).toBe(true);
    await pose(stepId).run({ verb: 'show-crease-pattern' });
    expect(turning()).toBe(false);
  });

  it('starts no engine until a control is used, with nothing open in Edit, and closes it when the step is left', async () => {
    const stepId = await folded();
    const { leave, run } = pose(stepId);
    await new Promise((settle) => setTimeout(settle, 20));
    expect(count()).toEqual([0, 0]);
    await run({ verb: 'turn-over' });
    await run({ verb: 'turn-over' });
    expect(count()).toEqual([1, 1]);
    leave();
    await vi.waitFor(() => expect(count()).toEqual([1, 0]));

    // The next step has an engine of its own.
    const other = await folded();
    const next = pose(other);
    await next.run({ verb: 'turn-over' });
    expect(count()).toEqual([1, 1]);
    next.leave();
    await vi.waitFor(() => expect(count()).toEqual([1, 0]));
  });

  it('goes on with its fold when Edit opens another pattern, or loses its engine', async () => {
    const stepId = await folded();
    const { run, spatial } = pose(stepId);
    await run({ verb: 'turn-over' });
    connectEdit();
    endOpenCanvasSessions('document-replaced');
    await openInEdit(RAISED);
    for (const listener of [...edit.lost]) listener({ engine: 'oristudio-cp' });
    // Edit opens its own pattern again, which is no part of what the step asks.
    await new Promise((resolve) => setTimeout(resolve, 0));
    asked.length = 0;
    await run({ verb: 'turn-over' });
    expect(labels()).toEqual(['Adjust pose', 'Adjust pose']);
    expect(count()).toEqual([1, 1]);
    expect(calls(engines[0], 'foldFigure')).toBe(1);
    expect(spatial).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
  });

  it('can still be stopped when Edit loses its engine in the middle of its fold', async () => {
    const stepId = await folded();
    const { run } = pose(stepId);
    await whileFolding(
      () => run({ verb: 'turn-over' }),
      () => {
        for (const listener of [...edit.lost]) listener({ engine: 'oristudio-cp' });
        expect(count()).toEqual([1, 1]);
        expect(state().stopDiagramCapture(stepId)).toBe(true);
      }
    );
    expect(count()).toEqual([1, 0]);
    expect(state().oristudioCpFoldRuns).toEqual({});
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('keeps an edit waiting for the picture through another pattern opened in Edit, and not through an undo', async () => {
    const stepId = await folded();
    for (const [reason, written] of [
      ['document-replaced', 1],
      ['history', 0],
    ] as const) {
      useWorkspaceStore.setState({
        diagramCaptures: { [stepId]: { runId: null, stoppable: false } } as never,
      });
      const write = vi.fn(async () => undefined);
      const waiting = queueStepPoseEdit(stepId, 'presentation', write);
      await Promise.resolve();
      endOpenCanvasSessions(reason);
      useWorkspaceStore.setState({ diagramCaptures: {} });
      await waiting;
      expect(write, reason).toHaveBeenCalledTimes(written);
    }
  });

  it('folds the pattern it has now, on another engine, after one put in its place and after its undo', async () => {
    const stepId = await folded();
    const { run, mirrorAxes, spatial } = pose(stepId);
    await run({ verb: 'turn-over' });
    const before = picture(stepId);
    await ownStep(kernel, RAISED, stepId);
    await vi.waitFor(() => expect(count()).toEqual([1, 0]));
    await run({ verb: 'show-folded' });
    expect(source(stepId).render.mode).toBe('folded-3d');
    expect(count()).toEqual([2, 1]);
    expect(spatial.mock.lastCall![0]).not.toBeNull();

    undo();
    undo();
    expect(picture(stepId)).toEqual(before);
    await vi.waitFor(() => expect(count()).toEqual([2, 0]));
    expect(spatial.mock.lastCall![0]).toBeNull();
    mirrorAxes.mockClear();
    await run({ verb: 'turn-over' });
    expect(source(stepId).render).toMatchObject({ mode: 'folded-flat', side: 'front' });
    expect(mirrorAxes.mock.lastCall![0]).not.toBeNull();
    expect(count()).toEqual([3, 1]);
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('keeps its engine through an undo that leaves its pattern as it was, even of a drag', async () => {
    const stepId = await folded();
    const { run, previewTurn, commitTurn, turn } = pose(stepId);
    await run({ verb: 'spread-layers' });
    await run({ verb: 'turn-over' });
    previewTurn(20);
    expect(turn.mock.lastCall![0]).toMatchObject({ turn: 20, picture: { kind: 'scene' } });
    undo();
    await vi.waitFor(() => expect(turn.mock.lastCall![0]).toBeNull());
    await commitTurn(20);
    expect(source(stepId).render).toMatchObject({ side: 'front', rotationDeg: 20 });
    expect(count()).toEqual([1, 1]);
  });

  it('is stopped in silence, and folds on another engine when asked again', async () => {
    const stepId = await folded();
    const { run } = pose(stepId);
    const before = state().diagram;
    await whileFolding(
      () => run({ verb: 'turn-over' }),
      () => expect(state().stopDiagramCapture(stepId)).toBe(true)
    );
    expect(state().diagram).toBe(before);
    expect(count()).toEqual([1, 0]);
    await run({ verb: 'turn-over' });
    expect(source(stepId).render).toMatchObject({ side: 'back' });
    expect(count()).toEqual([2, 1]);
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('says the picture was not captured when its own engine crashes, frees nothing of it, and starts another', async () => {
    const stepId = await folded();
    const { run } = pose(stepId);
    await run({ verb: 'turn-over' });
    await whileFoldingAgain(
      () => run({ verb: 'turn-over' }),
      () => engines[0]!.crash()
    );
    expect(toasts.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(toasts.error.mock.calls)).not.toMatch(/\bEdit\b/);
    await run({ verb: 'turn-over' });
    expect(source(stepId).render).toMatchObject({ side: 'front' });
    expect(count()).toEqual([2, 1]);
    expect(calls(engines[1], 'foldFigure')).toBe(1);
    expect(calls(engines[1], 'freeFoldedFigure')).toBe(0);
  });

  /** `press` made while a turn-over of the held fold hangs, and `then` once it does. */
  async function whileFoldingAgain(press: () => Promise<unknown>, then: () => void) {
    const [engine] = engines;
    const seen = engine!.calls.length;
    for (const method of ['flipFoldedFigure', 'foldedFigurePaperScene', 'foldedRenderSnapshot'])
      instead.set(method, never);
    const pressed = press();
    await vi.waitFor(() => expect(engine!.calls.length).toBeGreaterThan(seen));
    then();
    await pressed;
    instead.clear();
  }

  it.each<[string, (stepId: string, leave: () => void) => void]>([
    ['the step is left', (_stepId, leave) => leave()],
    ['the step is deleted', (stepId) => state().deleteDiagramSteps([stepId])],
  ])('says nothing and leaves no engine when %s in the middle of a fold', async (_when, gone) => {
    const stepId = await folded();
    const { run, leave } = pose(stepId);
    await whileFolding(
      () => run({ verb: 'turn-over' }),
      () => gone(stepId, leave)
    );
    await vi.waitFor(() => expect(count()).toEqual([1, 0]));
    expect(state().diagramCaptures).toEqual({});
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it.each<[string, typeof HALVED, (posing: ReturnType<typeof pose>) => Promise<void>]>([
    ['3D view', RAISED, (posing) => posing.prepareSpatial()],
    ['spread view', HALVED, (posing) => posing.prepareConnected()],
    ['Rotation stops', HALVED, (posing) => posing.prepareTurnStops()],
    ['Layer order dialog', HALVED, async (posing) => void (await posing.editLayerOrder('edit'))],
    ['Copy view', HALVED, async (posing) => void (await posing.heldFlatFold())],
  ])(
    'folds nothing for the %s of a step left before its fold begins',
    async (_view, drawing, look) => {
      const stepId = await folded(drawing);
      const posing = pose(stepId);
      let answer = () => {};
      instead.set('startingFaceAt', () => new Promise((resolve) => (answer = () => resolve(1))));
      const looked = look(posing);
      await vi.waitFor(() => expect(calls(engines[0], 'startingFaceAt')).toBe(1));
      posing.leave();
      expect(count()).toEqual([1, 1]);
      answer();
      await looked;
      await vi.waitFor(() => expect(count()).toEqual([1, 0]));
      expect(calls(engines[0], 'foldFigure') + calls(engines[0], 'fold3d')).toBe(0);
      expect(toasts.error).not.toHaveBeenCalled();
    }
  );

  /** The model Pose's simulator loads for a step, as `useSimulatedModel` asks for it. */
  const modelOf = async (stepId: string, pattern: DiagramPattern) => {
    const of = source(stepId);
    const known = knownCreasesOf(of);
    const sheet = stepSheet(of.scope, known, pattern.document, await pattern.sheets());
    return sheet && pattern.simulationFold(sheet);
  };

  it('gives its simulator the model a linked step’s is given, on one engine, and lands the save it is left with', async () => {
    const stepId = await folded(RAISED);
    expect(await showLinkedStepAs(stepId, 'simulated', 'card')).toBe(true);
    InProcessWorker.reset();
    connectEdit();
    const { onOwnPattern, simulate, leave } = pose(stepId);
    const model = await onOwnPattern((pattern) => modelOf(stepId, pattern));
    expect(model?.faces_vertices?.length).toBeGreaterThan(1);
    expect(await onOwnPattern((pattern) => modelOf(stepId, pattern))).toEqual(model);
    expect(asked).toEqual([]);

    const view = { yaw: 0.3, pitch: -0.8, zoom: 1.4 };
    const scene = sheetWithCrease();
    let read = () => {};
    const capture = new Promise<SimulatedCapture>((resolve) => (read = () => resolve({ scene })));
    const landing = simulate({ foldPercent: 35, view, capture });
    leave();
    expect(count()).toEqual([1, 1]);
    read();
    await landing;
    expect(source(stepId).render).toMatchObject({ mode: 'simulated', foldPercent: 35, view });
    await vi.waitFor(() => expect(count()).toEqual([1, 0]));
    expect(await onOwnPattern((pattern) => pattern.sheets())).toBeNull();
    expect(count()).toEqual([1, 0]);
    expect(asked).toEqual([]);

    const [linked] = await openInEdit(RAISED, 1);
    expect(await pose(linked!).onOwnPattern((pattern) => pattern.sheets())).toBeNull();
    const edits = editPattern({ get: useWorkspaceStore.getState, set: useWorkspaceStore.setState });
    // Edit's says its document's title too.
    expect(await modelOf(linked!, edits!)).toMatchObject(model!);
  });

  /** The finished fold's layers of a step shown Simulated, as its simulator asks for them. */
  const orderOf = ({ foldedOrder }: ReturnType<typeof pose>) =>
    foldedOrder(new AbortController().signal);

  it('reads the finished fold’s layers for its simulator as a linked step’s are read, in the order it was last Folded in', async () => {
    const stepId = await folded(LETTER);
    const posing = pose(stepId);
    // Shown Folded, there is no simulator to draw in them.
    expect(await orderOf(posing)).toBeNull();
    const simulated = async () => {
      expect(await showLinkedStepAs(stepId, 'simulated', 'card')).toBe(true);
      const read = await orderOf(posing);
      if (read?.kind !== 'order') throw new Error('The letter folds flat');
      return read.order;
    };
    const first = await simulated();
    // The middle of the sheet and the two sides folded over it, each where it lies on the paper.
    expect([first.width, first.height]).toEqual([400, 400]);
    const across = first.faces.map(({ ring }) => ring.map(([x]) => x));
    const place: string[] = across.map((xs) => (Math.min(...xs) < -100 ? 'left' : 'right'));
    const middle = across.findIndex((xs) => Math.max(...xs.map(Math.abs)) < 100);
    place[middle] = 'middle';
    expect([...place].sort()).toEqual(['left', 'middle', 'right']);
    // The sides show the other side of the paper than the middle does.
    expect(first.faces.map(({ frontUp }) => frontUp === first.faces[middle]!.frontUp)).toEqual(
      place.map((name) => name === 'middle')
    );
    const stacked = ({ pairs }: typeof first) =>
      Array.from({ length: pairs.length / 2 }, (_, pair) =>
        [pairs[pair * 2]!, pairs[pair * 2 + 1]!].map((face) => place[face]).join(' over ')
      ).sort();
    expect(await showLinkedStepAs(stepId, 'folded', 'card')).toBe(true);
    await posing.run({ verb: 'next-solution' });
    const second = await simulated();
    expect(second.faces).toEqual(first.faces);
    // Both sides over the middle, and either over the other: one way in each of the letter's two orders.
    expect([stacked(first), stacked(second)].sort()).toEqual([
      ['left over middle', 'left over right', 'right over middle'],
      ['left over middle', 'right over left', 'right over middle'],
    ]);
    expect(toasts.error).not.toHaveBeenCalled();

    connectEdit();
    const [linked] = await openInEdit(LETTER, 1);
    expect(await showLinkedStepAs(linked!, 'simulated', 'card')).toBe(true);
    expect(await orderOf(pose(linked!))).toEqual({ kind: 'order', order: first });
  });

  it('reads them again when a change of the step ends the fold they were to come from, and not when it is stopped', async () => {
    const stepId = await folded(LETTER);
    expect(await showLinkedStepAs(stepId, 'simulated', 'card')).toBe(true);
    const posing = pose(stepId);
    /** What is read when `meanwhile` comes during the first fold, and how many were begun. */
    const read = async (meanwhile: () => void) => {
      InProcessWorker.reset();
      instead.set('foldFigure', never);
      const reading = orderOf(posing);
      await vi.waitFor(() => expect(calls(engines[0], 'foldFigure')).toBe(1));
      instead.clear();
      meanwhile();
      const answer = await reading;
      return [answer, engines.reduce((folds, engine) => folds + calls(engine, 'foldFigure'), 0)];
    };
    expect(await read(() => void state().stopDiagramCapture(stepId))).toEqual([
      { kind: 'no-order', why: 'unread' },
      1,
    ]);
    const light = { enabled: false, azimuth: 10, elevation: 20 };
    expect(await read(() => void state().setDiagramStepLight(stepId, light))).toEqual([
      expect.objectContaining({ kind: 'order' }),
      2,
    ]);
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('says a step whose creases fold in 3D has no order, without folding it', async () => {
    const stepId = await folded(RAISED);
    expect(await showLinkedStepAs(stepId, 'simulated', 'card')).toBe(true);
    InProcessWorker.reset();
    expect(await orderOf(pose(stepId))).toEqual({ kind: 'no-order', why: 'spatial' });
    expect(calls(engines[0], 'foldFigure') + calls(engines[0], 'fold3d')).toBe(0);
  });

  it('builds its simulator’s model again when its engine goes under it, and closes both', async () => {
    const stepId = await folded(RAISED);
    const { onOwnPattern, leave } = pose(stepId);
    instead.set('sheetIndex', never);
    const model = onOwnPattern((pattern) => modelOf(stepId, pattern));
    await vi.waitFor(() => expect(calls(engines[0], 'sheetIndex')).toBe(1));
    instead.clear();
    engines[0]!.crash();
    expect((await model)?.faces_vertices?.length).toBeGreaterThan(1);
    expect(count()).toEqual([2, 1]);
    leave();
    await vi.waitFor(() => expect(count()).toEqual([2, 0]));
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('asks its engine nothing for a turn after the first', async () => {
    const stepId = await folded();
    const { run } = pose(stepId);
    await run({ verb: 'rotate-right' });
    const before = [...engines[0]!.calls];
    await run({ verb: 'rotate-right' });
    expect(source(stepId).render).toMatchObject({ rotationDeg: 30 });
    expect(engines[0]!.calls).toEqual(before);
  });

  it('closes its engine once a pose that folds nothing, and so cannot be stopped, has settled', async () => {
    const stepId = await ownStep(kernel, HALVED);
    InProcessWorker.reset();
    const { run, leave } = pose(stepId);
    const turning = run({ verb: 'rotate-right' });
    leave();
    await turning;
    await vi.waitFor(() => expect(count()).toEqual([1, 0]));
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('is put on its other side, and its creases turned over, from the Step pane with no Pose open', async () => {
    const stepId = await ownStep(kernel, HALVED);
    expect(await showCreasePatternSide(stepId, 'back')).toBe(true);
    expect(await flipCreasePatternCreases(stepId, true)).toBe(true);
    expect(source(stepId).render).toMatchObject({ side: 'back', flipCreases: true });
    await vi.waitFor(() => expect(count()).toEqual([2, 0]));
  });
});
