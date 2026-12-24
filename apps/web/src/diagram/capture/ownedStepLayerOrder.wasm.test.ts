/**
 * The layer order, the held face and Copy view on a step that owns its
 * pattern, with the real kernels: each does what it does on a step linked to
 * the same creases, and asks Edit nothing. The dialog is played: it answers
 * what the Layer order engine makes of the order it was opened on.
 */
import '../../layer-spread/captureWorker.testSupport';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { shownOrderRecord } from '../../cp-workspace/held/heldOrder';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import type { LayerOrderDialogOutcome } from '../../layer-order/dialog/layerOrderDialogGateway';
import type { LayerOrderRequest } from '../../lib/layerOrder/layerOrderRequest';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import { stepById, type DiagramCpSource } from '../document/diagramDocument';
import { stepLayerOrderOf } from './captureLayerOrder';
import {
  InProcessWorker,
  LETTER,
  RAISED,
  SCORED_LETTER,
  WorkerErrorEvent,
} from './inProcessWorkers.testSupport';
import { openInEdit, ownStep } from './ownedStep.testSupport';
import { createPoseController } from './poseController';
import { refreshDiagramStep, showLinkedStepAs } from './stepCaptureActions';
import { resetStepHeldFace } from './stepHeldFaceActions';
import { openDiagramStepLayerOrder } from './stepLayerOrderActions';
import {
  dropStepSolutionCursor,
  stepSolutionCursorStep,
  stepSolutionPlace,
} from './stepSolutionCursor';
import { readStepView } from './stepViewModels';

const edit = vi.hoisted(() => ({ kernel: null as unknown }));
// Edit's kernel in-process, where the app reaches it through its worker.
vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => edit.kernel,
  isEngineConnected: () => edit.kernel !== null,
}));
const dialog = vi.hoisted(() => ({
  answer: null as null | ((request: LayerOrderRequest) => Promise<LayerOrderDialogOutcome>),
}));
vi.mock('../../layer-order/dialog/layerOrderDialogGateway', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openLayerOrderDialog: (request: LayerOrderRequest) => dialog.answer!(request),
}));
const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

const { engines } = InProcessWorker;
const state = () => useWorkspaceStore.getState();
const step = (stepId: string) => stepById(state().diagram!, stepId)!;
const source = (stepId: string) => step(stepId).source as DiagramCpSource;
const labels = () => state().diagramHistory.past.map((entry) => entry.label);
const recordOf = (stepId: string) => stepLayerOrderOf(source(stepId).layerOrder)?.record;
/** How many engines were started, and how many of them still run. */
const count = () => [engines.length, InProcessWorker.running()];
/** What they were asked to fold, in order. */
const folds = () =>
  engines.flatMap((engine) => engine.calls).filter((call) => /^fold(Figure|3d)/.test(call));

/** The two sides of the letter the other way up, kept so by a constraint unless `free`. */
async function theOtherOrder(
  request: LayerOrderRequest,
  free = false
): Promise<LayerOrderDialogOutcome> {
  const { resolveLayerOrder } = await import('../../layer-order/host/hostEngineGateway');
  const shown = request.record ?? shownOrderRecord(request.shown!)!;
  const sides = (pair: (typeof shown.order)[number]) =>
    [pair[0], pair[1]].every((face) => Math.abs(shown.faces[face]!.at[0]) > 70);
  const flipped = shown.order
    .filter(sides)
    .map(([f, g, sign]) => [f, g, sign === 1 ? -1 : 1] as const);
  expect(flipped).toHaveLength(1);
  const answer = await resolveLayerOrder(request.source, {
    faces: shown.faces,
    constraints: free ? [] : flipped,
    order: flipped,
  });
  if (answer.outcome !== 'applied') throw new Error(`Not applied: ${answer.outcome}`);
  return { kind: 'applied', applied: answer.applied };
}

/** The order as it is, held by the left side in place of the middle: the pin moved, and nothing else. */
async function heldByTheLeft(request: LayerOrderRequest): Promise<LayerOrderDialogOutcome> {
  const { resolveLayerOrder } = await import('../../layer-order/host/hostEngineGateway');
  const shown = request.shown!;
  const answer = await resolveLayerOrder(request.source, shownOrderRecord(shown)!);
  if (answer.outcome !== 'applied') throw new Error(`Not applied: ${answer.outcome}`);
  const left = shown.faces.findIndex((face) =>
    face.points.every((point) => shown.sheet_points[point]!.x <= -70)
  );
  return {
    kind: 'applied',
    applied: answer.applied,
    turnDeg: 0,
    held: {
      spot: { x: -150, y: 0 },
      startingFaceId: left + 1,
      sideChanged: true,
      relations: answer.applied.relations,
    },
  } as LayerOrderDialogOutcome;
}

describe.skipIf(!wasmAvailable)('the layer order of a step that owns its pattern', () => {
  let kernel: OristudioCpWorkerApi;
  /** What Edit's kernel was asked for. */
  let asked: string[];
  const left: (() => void)[] = [];

  beforeAll(async () => {
    const { cpKernel } = await import('../dataset/datasetKernel');
    kernel = cpKernel();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('Worker', InProcessWorker);
    vi.stubGlobal('ErrorEvent', WorkerErrorEvent);
    InProcessWorker.reset();
    asked = [];
    edit.kernel = new Proxy(kernel, {
      get: (target, name: string) => {
        asked.push(name);
        return target[name as keyof OristudioCpWorkerApi];
      },
    });
    dialog.answer = async () => ({ kind: 'cancelled' });
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
  });
  afterEach(() => {
    for (const leave of left.splice(0)) leave();
    dropStepSolutionCursor();
    vi.unstubAllGlobals();
  });

  /** A step that owns the letter and one linked to it in Edit, both shown folded, with nothing to undo. */
  async function both(drawing = LETTER): Promise<{ own: string; linked: string }> {
    const own = await ownStep(kernel, drawing);
    expect(await showLinkedStepAs(own, 'folded', 'card')).toBe(true);
    const [linked] = await openInEdit(drawing, 1);
    // A step starts with its layers spread; the order is what is looked at here.
    for (const stepId of [own, linked!]) {
      const { controller } = pose(stepId);
      if (source(stepId).render.mode === 'folded-flat')
        await controller.run({ verb: 'spread-layers' });
    }
    for (const leave of left.splice(0)) leave();
    await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
    InProcessWorker.reset();
    asked.length = 0;
    useWorkspaceStore.setState({ diagramHistory: { past: [], future: [] } });
    return { own, linked: linked! };
  }

  /** The step selected and open in Pose. */
  function pose(stepId: string) {
    useWorkspaceStore.setState({ diagramSelectedStepId: stepId });
    const views = {
      spatial: vi.fn(),
      connected: vi.fn(),
      solutions: vi.fn(),
      mirrorAxes: vi.fn(),
      preview: vi.fn(),
      turn: vi.fn(),
    };
    const controller = createPoseController(stepId, views);
    const leave = () => controller.dispose();
    left.push(leave);
    return { ...views, controller, leave };
  }

  /** All a step keeps, but whose creases it shows and what it was shown as before. */
  const kept = (stepId: string) => {
    const { pattern: _pattern, remembered: _remembered, ...rest } = source(stepId);
    return { source: rest, picture: step(stepId).picture };
  };

  it('opens the dialog on what a linked step opens it on, and takes the order it answers', async () => {
    const { own, linked } = await both();
    const opened: LayerOrderRequest[] = [];
    const running: number[] = [];
    dialog.answer = (request) => {
      opened.push(request);
      running.push(InProcessWorker.running());
      return theOtherOrder(request);
    };
    const before = step(own).picture;
    expect(await openDiagramStepLayerOrder(own, 'edit')).toBe(true);
    expect(asked).toEqual([]);
    // Its engine is not kept while the dialog is up, and the Apply's is closed after it.
    expect(running).toEqual([0]);
    expect(count()).toEqual([2, 0]);
    expect(step(own).picture).not.toEqual(before);
    expect(recordOf(own)?.constraints).toHaveLength(1);

    expect(await openDiagramStepLayerOrder(linked, 'edit')).toBe(true);
    const [mine, edits] = opened.map(({ name: _name, ...request }) => request);
    expect(mine).toEqual(edits);
    expect(kept(own)).toEqual(kept(linked));
    expect(labels()).toEqual(['Change layer order', 'Change layer order']);
    expect(toasts.error).not.toHaveBeenCalled();

    // What it keeps is drawn again by a Refresh, on its own creases.
    asked.length = 0;
    const drawn = step(own).picture;
    expect(await refreshDiagramStep(own)).toBe(true);
    expect(step(own).picture).toEqual(drawn);
    expect(asked).toEqual([]);
  });

  it('writes nothing when its pattern was another by the time the dialog answered', async () => {
    const { own } = await both();
    dialog.answer = async (request) => {
      await ownStep(kernel, RAISED, own);
      return theOtherOrder(request);
    };
    expect(await openDiagramStepLayerOrder(own, 'edit')).toBe(false);
    expect(recordOf(own)).toBeUndefined();
    expect(source(own).render.mode).toBe('crease-pattern');
  });

  it('is held by a face picked for it, and by the middle of its paper again after a Reset', async () => {
    const { own, linked } = await both();
    dialog.answer = heldByTheLeft;
    const middle = step(own).picture;
    for (const stepId of [own, linked]) {
      expect(await openDiagramStepLayerOrder(stepId, 'edit', { armHold: true })).toBe(true);
      expect(source(stepId).held).toEqual({ at: [50, 200], own: true });
    }
    expect(kept(own)).toEqual(kept(linked));
    expect(step(own).picture).not.toEqual(middle);
    for (const stepId of [own, linked]) expect(await resetStepHeldFace(stepId)).toBe(true);
    expect(source(own).held).toBe('middle');
    expect(kept(own)).toEqual(kept(linked));
    expect(labels().slice(-2)).toEqual([
      'Hold the middle of the paper',
      'Hold the same face as Edit',
    ]);
    expect(count()[1]).toBe(0);
  });

  it('is given an order in Pose on the fold Pose holds, then steps through the ones that fit it', async () => {
    const { own, linked } = await both();
    dialog.answer = (request) => theOtherOrder(request, true);
    for (const stepId of [own, linked]) {
      const { controller, leave } = pose(stepId);
      await controller.run({ verb: 'rotate-right' });
      expect(await controller.editLayerOrder('edit')).toBe(true);
      if (stepId === own) {
        expect(folds()).toEqual(['foldFigure', 'foldFigureWithOrder']);
        expect(count()).toEqual([1, 1]);
        expect(asked).toEqual([]);
      }
      expect(recordOf(stepId)?.constraints).toEqual([]);
      const before = step(stepId).picture;
      await controller.run({ verb: 'next-solution' });
      expect(step(stepId).picture).not.toEqual(before);
      expect(stepSolutionPlace(stepId, source(stepId))).toMatchObject({
        position: { index: 2 },
      });
      leave();
    }
    expect(kept(own)).toEqual(kept(linked));
    await vi.waitFor(() => expect(count()).toEqual([1, 0]));
  });

  it('steps through every order its creases fold in, on the engine Pose holds', async () => {
    const { own, linked } = await both();
    const seen: Record<string, unknown[]> = {};
    for (const stepId of [own, linked]) {
      const { controller, solutions, leave } = pose(stepId);
      const pictures = (seen[stepId] = [] as unknown[]);
      for (const verb of ['next-solution', 'previous-solution', 'next-solution'] as const) {
        await controller.run({ verb });
        pictures.push(kept(stepId), solutions.mock.lastCall![0]);
      }
      leave();
      if (stepId === own) expect(asked).toEqual([]);
    }
    expect(seen[own]).toEqual(seen[linked]);
    expect(seen[own]![0]).not.toEqual(seen[own]![2]);
    expect(seen[own]![0]).toEqual(seen[own]![4]);
    await vi.waitFor(() => expect(count()).toEqual([1, 0]));
  });

  it('leaves its order behind with a pattern changed under it, and steps on from it after an undo', async () => {
    const { own } = await both();
    dialog.answer = (request) => theOtherOrder(request, true);
    expect(await openDiagramStepLayerOrder(own, 'edit')).toBe(true);
    const { controller } = pose(own);
    await controller.run({ verb: 'next-solution' });
    expect(stepSolutionCursorStep()).toBe(own);
    const { picture } = step(own);
    await ownStep(kernel, SCORED_LETTER, own);
    expect(recordOf(own)).toBeUndefined();
    expect(stepSolutionCursorStep()).toBeNull();

    state().undoDiagram();
    expect(step(own).picture).toEqual(picture);
    await controller.run({ verb: 'previous-solution' });
    expect(step(own).picture).not.toEqual(picture);
    expect(stepSolutionPlace(own, source(own))).not.toBeNull();
  });

  it('gives its view in 3D to another step as a linked one does, with no Pose open, on an engine closed after', async () => {
    const { own, linked } = await both(RAISED);
    const mine = await readStepView(step(own), 'source');
    expect(mine).toMatchObject({ status: 'read' });
    expect(asked).toEqual([]);
    expect(count()).toEqual([1, 0]);
    expect(mine).toEqual(await readStepView(step(linked), 'source'));
    // Read once a pattern: another ask folds nothing.
    await readStepView(step(own), 'source');
    expect(folds()).toHaveLength(1);
  });
});
