/**
 * One step's view given to several, with the real kernels: pictures turned as
 * they are, the rest captured again, in one undo step, and what ends it part
 * way.
 */
import '../../layer-spread/captureWorker.testSupport';
import { viewRotationFor, type FoldDocument } from '@treemaker/origami-simulator';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { applyMat3, normalize, type Vec3 } from '../../paper3d/roomCamera';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import {
  createDiagram,
  DEFAULT_SIMULATED_VIEW,
  setLinkedLayerOrder,
  stepById,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramPicture,
  type DiagramSavedShape,
} from '../document/diagramDocument';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { createSimulatorSession } from '../../simulator/simulatorSession';
import { stepPattern } from '../../store/workspaceStore/diagramPatternSources';
import { applyViewToSteps } from './applyViewToSteps';
import { stepLayerOrderJson } from './capture.fixtures';
import { knownCreasesOf } from './captureCreases';
import { refreshAllDiagramSteps, refreshDiagramSteps } from './captureQueue';
import {
  HALVED,
  InProcessWorker,
  LETTER,
  RAISED,
  sheetOf,
  WorkerErrorEvent,
} from './inProcessWorkers.testSupport';
import { stepSheet } from './linkStatus';
import { openInEdit, ownStep } from './ownedStep.testSupport';
import { simulatorShapeOf, storedSimulatedShape } from './simulatedShape';
import { patternOf, showLinkedStepAs } from './stepCaptureActions';
import { keepStepHold } from './stepHold';
import { stopStepsRun } from './stepsRun';
import { linkStatusNow } from './useLinkStatus';

const edit = vi.hoisted(() => ({ kernel: null as unknown }));
// Edit's kernel in-process, where the app reaches it through its worker.
vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => edit.kernel,
  isEngineConnected: () => edit.kernel !== null,
}));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reportError: vi.fn(),
}));
const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const analytics = vi.hoisted(() => ({ trackDiagramViewCopied: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

type ScenePicture = Extract<DiagramPicture, { kind: 'scene' }>;
type Simulated = Extract<DiagramCpRender, { mode: 'simulated' }>;

/** A square with a flap raised to a right angle, a third of it: the rest stays one flat piece. */
const FLAP = sheetOf([
  [-200, -200, 70, -200, 'Black0'],
  [70, -200, 200, -200, 'Black0'],
  [200, -200, 200, 200, 'Black0'],
  [200, 200, 70, 200, 'Black0'],
  [70, 200, -200, 200, 'Black0'],
  [-200, 200, -200, -200, 'Black0'],
  [70, -200, 70, 200, 'Blue2', 90],
]);

const { engines, instead } = InProcessWorker;
const state = () => useWorkspaceStore.getState();
const diagram = () => state().diagram!;
const step = (stepId: string) => stepById(diagram(), stepId)!;
const source = (stepId: string) => step(stepId).source as DiagramCpSource;
const never = () => new Promise<never>(() => undefined);
/** The labels of what can be undone, oldest first. */
const undoable = () => state().diagramHistory.past.map(({ label }) => label);
/** How many times the engines started since the `from`th were asked to fold. */
const foldsSince = (from: number) =>
  engines.slice(from).flatMap(({ calls }) => calls.filter((call) => /^fold(Figure|3d)$/.test(call)))
    .length;

describe.skipIf(!wasmAvailable)('one step’s view given to several', () => {
  let kernel: OristudioCpWorkerApi;

  beforeAll(async () => {
    const { cpKernel } = await import('../dataset/datasetKernel');
    kernel = cpKernel();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('Worker', InProcessWorker);
    vi.stubGlobal('ErrorEvent', WorkerErrorEvent);
    InProcessWorker.reset();
    edit.kernel = null;
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Steps that own these patterns, shown folded, their layers not spread as a new flat fold's are. */
  async function folded(...drawings: OristudioCpDocumentSnapshot[]): Promise<string[]> {
    const steps: string[] = [];
    for (const drawing of drawings) {
      const stepId = await ownStep(kernel, drawing);
      expect(await showLinkedStepAs(stepId, 'folded', 'card')).toBe(true);
      const { render } = source(stepId);
      if (render.mode === 'folded-flat' && render.spread) await pose(stepId, {});
      steps.push(stepId);
    }
    return steps;
  }

  /** A step shown `change`, its layers not spread unless that says so, captured as its own pose verbs capture it. */
  async function pose(stepId: string, change: object, light?: { azimuth: number }): Promise<void> {
    const own = source(stepId);
    const { spread: _own, ...unspread } = own.render as Extract<
      DiagramCpRender,
      { mode: 'folded-flat' }
    >;
    const outcome = await state().captureDiagramStep(stepId, {
      ...patternOf(own),
      scope: own.scope,
      known: knownCreasesOf(own),
      render: { ...unspread, ...change } as DiagramCpRender,
      kind: 'diagram-capture',
      label: 'Adjust pose',
      hold: keepStepHold(own),
      ...(light ? { light: { enabled: true, elevation: 45, ...light } } : {}),
    });
    expect(outcome).toMatchObject({ status: 'captured', changed: true });
  }

  /** Its picture behind its pattern. */
  function outOfDate(stepId: string): void {
    const steps = diagram().steps.map((entry) =>
      entry.id === stepId
        ? { ...entry, source: { ...source(stepId), fingerprint: `${source(stepId).fingerprint}-` } }
        : entry
    ) as DiagramDocument['steps'];
    useWorkspaceStore.setState({ diagram: { ...diagram(), steps } });
    expect(linkStatusNow(step(stepId))).toBe('stale');
  }

  /** A simulated step's render changed as `change` says, its picture left as it was: a file's. */
  function shown(stepId: string, change: object): void {
    const steps = diagram().steps.map((entry) =>
      entry.id === stepId
        ? {
            ...entry,
            source: { ...source(stepId), render: { ...source(stepId).render, ...change } },
          }
        : entry
    ) as DiagramDocument['steps'];
    useWorkspaceStore.setState({ diagram: { ...diagram(), steps } });
  }

  /** What the simulator folds for the step `stepId`: its pattern's sheet as Pose loads it. */
  async function simulatedFold(stepId: string): Promise<FoldDocument> {
    const own = source(stepId);
    const pattern = stepPattern(
      { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState } as never,
      own.pattern!
    )!;
    const sheet = stepSheet(
      own.scope,
      knownCreasesOf(own),
      pattern.document,
      await pattern.sheets()
    );
    const fold = await pattern.simulationFold(sheet!);
    await pattern.close();
    return fold!;
  }

  /** The positions Pose keeps with the step `stepId`, its simulator folded to `percent`. */
  async function foldedTo(stepId: string, percent: number): Promise<DiagramSavedShape> {
    const fold = await simulatedFold(stepId);
    const session = createSimulatorSession();
    const { token } = session.load(fold, {});
    session.setFoldPercent(percent, token);
    for (let tick = 0; tick < 5; tick += 1) await session.tick({ token });
    const captured = session.sessionCapture({
      view: DEFAULT_SIMULATED_VIEW,
      size: 512,
      style: diagramPaperStyle(diagram().style),
      markHidden: true,
      token,
    })!;
    session.dispose();
    return storedSimulatedShape(captured.shape, captured.settled)!;
  }

  const nothingToUndo = () =>
    useWorkspaceStore.setState({ diagramHistory: { past: [], future: [] } });

  /** The view of the first of `steps` given to all of them; `then` once it has given it to one and folds the next. */
  async function givenPartWay<T>(
    steps: readonly string[],
    then: (folding: string) => T
  ): Promise<{ came: Awaited<ReturnType<typeof applyViewToSteps>>; then: T }> {
    const capture = state().captureDiagramStep;
    const asked: string[] = [];
    useWorkspaceStore.setState({
      captureDiagramStep: (...request) => {
        asked.push(request[0]);
        if (asked.length === 2) instead.set('foldFigure', never);
        return capture(...request);
      },
    });
    const next = engines.length;
    const pressed = applyViewToSteps(steps[0]!, steps, 'selected');
    await vi.waitFor(() => expect(foldsSince(next)).toBe(2));
    const said = then(asked[1]!);
    const came = await pressed;
    expect(asked).toHaveLength(2);
    expect(state()).toMatchObject({ diagramStepsRun: null, diagramCaptures: {} });
    return { came, then: said };
  }

  it('turns the pictures of the steps that only need turning, folding none, as one undo step', async () => {
    const steps = await folded(HALVED, HALVED, HALVED);
    const [first, second, third] = steps as [string, string, string];
    await pose(first, { rotationDeg: 90 });
    nothingToUndo();
    const before = diagram();
    const next = engines.length;
    const came = await applyViewToSteps(first, steps, 'selected');
    expect(came).toEqual(
      new Map([
        [second, 'given'],
        [third, 'given'],
      ])
    );
    expect(engines).toHaveLength(next);
    for (const stepId of [second, third]) {
      expect(source(stepId).render).toEqual(source(first).render);
      expect(step(stepId).picture).toEqual(step(first).picture);
    }
    expect(step(first)).toBe(stepById(before, first));
    expect(undoable()).toEqual(['Apply view']);
    expect(toasts.success.mock.calls).toEqual([['2 steps now show step 1’s view', undefined]]);
    expect(analytics.trackDiagramViewCopied.mock.calls).toEqual([
      [
        {
          from: 'selected',
          render: 'folded_flat',
          acrossTurn: false,
          spreadChanged: false,
          lightChanged: false,
          count: 2,
        },
      ],
    ]);

    state().undoDiagram();
    expect(diagram()).toBe(before);
    state().redoDiagram();
    expect(source(third).render).toEqual(source(first).render);

    // Again, there is nothing to give, nothing to undo and nothing to say.
    nothingToUndo();
    expect([
      ...((await applyViewToSteps(first, steps, 'selected')) as Map<string, string>),
    ]).toEqual([
      [second, 'same'],
      [third, 'same'],
    ]);
    expect(undoable()).toEqual([]);
    expect(toasts.success).toHaveBeenCalledOnce();
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledOnce();
  });

  it('folds again the steps whose side or spread changes, on one engine, in the same undo step', async () => {
    const steps = await folded(HALVED, HALVED, HALVED, HALVED);
    const [first, other, turned, spread] = steps as [string, string, string, string];
    await pose(first, { side: 'back', rotationDeg: 30 });
    await pose(turned, { side: 'back' });
    await pose(spread, { side: 'back', spread: { kind: 'depth', amount: 0.1, toward: 'up' } });
    nothingToUndo();
    const before = diagram();
    const next = engines.length;
    const running = applyViewToSteps(first, steps, 'selected');
    // One at a time: nothing else is begun while it goes.
    expect(await applyViewToSteps(turned, steps, 'selected')).toBeNull();
    expect(await refreshDiagramSteps(steps)).toBe(0);
    expect([...((await running) as Map<string, string>).values()]).toEqual([
      'given',
      'given',
      'given',
    ]);
    expect(foldsSince(next)).toBe(2);
    expect(engines).toHaveLength(next + 1);
    for (const stepId of [other, turned, spread]) {
      expect(source(stepId).render).toEqual(source(first).render);
      expect(step(stepId).picture).toEqual(step(first).picture);
    }
    expect(undoable()).toEqual(['Apply view']);
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledWith(
      expect.objectContaining({ spreadChanged: true, count: 3 })
    );
    state().undoDiagram();
    expect(diagram()).toBe(before);
    await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
  });

  it('is taken by steps captured before their faces were kept once those selected are refreshed', async () => {
    edit.kernel = kernel;
    const steps = await openInEdit(HALVED, 3);
    const [first, ...old] = steps as [string, string, string];
    await pose(first, { rotationDeg: 90 });
    for (const stepId of old) await pose(stepId, {});
    // As a picture from before October 2026 was saved.
    const pictures = old.map((stepId) => step(stepId).picture);
    useWorkspaceStore.setState({
      diagram: {
        ...diagram(),
        steps: diagram().steps.map((entry) => {
          if (!old.includes(entry.id)) return entry;
          const { paperFaces: _none, ...picture } = step(entry.id).picture as ScenePicture;
          return { ...step(entry.id), picture };
        }),
      },
    });
    expect([
      ...((await applyViewToSteps(first, steps, 'selected')) as Map<string, string>),
    ]).toEqual(old.map((stepId) => [stepId, 'needs-refresh']));
    // They show their pattern as it is: Refresh all leaves them.
    expect(old.map((stepId) => linkStatusNow(step(stepId)))).toEqual(['current', 'current']);
    expect(await refreshAllDiagramSteps()).toBe(0);
    expect(await refreshDiagramSteps(steps)).toBe(2);
    expect(old.map((stepId) => step(stepId).picture)).toEqual(pictures);
    expect([
      ...((await applyViewToSteps(first, steps, 'selected')) as Map<string, string>).values(),
    ]).toEqual(['given', 'given']);
  });

  it('leaves the steps that cannot take it as they are, and says which and why', async () => {
    const steps = await folded(HALVED, HALVED, HALVED);
    const [first, stale, last] = steps as [string, string, string];
    const pattern = await ownStep(kernel, HALVED);
    await pose(first, { rotationDeg: 45 });
    outOfDate(stale);
    const before = [step(stale), step(pattern)];
    const came = await applyViewToSteps(first, [...steps, pattern], 'selected');
    // The one out of date passes the view on, and is only not changed itself.
    expect([...(came as Map<string, string>)].sort()).toEqual(
      [
        [stale, 'needs-refresh'],
        [last, 'given'],
        [pattern, 'shown-another-way'],
      ].sort()
    );
    expect([step(stale), step(pattern)]).toEqual(before);
    expect(source(last).render).toEqual(source(first).render);
    expect(toasts.success.mock.calls).toEqual([
      [
        '1 step now shows step 1’s view',
        { description: 'Step 2 needs a Refresh first\nStep 4 isn’t shown flat' },
      ],
    ]);

    // With none that could, that is all there is to say.
    toasts.success.mockClear();
    analytics.trackDiagramViewCopied.mockClear();
    await applyViewToSteps(first, [stale, pattern], 'step');
    expect(toasts.success).not.toHaveBeenCalled();
    expect(toasts.message.mock.calls).toEqual([
      ['Step 2 needs a Refresh first', { description: 'Step 4 isn’t shown flat' }],
    ]);
    expect(analytics.trackDiagramViewCopied).not.toHaveBeenCalled();
  });

  it('gives the one step selected its view with nothing to say, but why it could not', async () => {
    const [first, second, stale] = (await folded(HALVED, HALVED, HALVED)) as [
      string,
      string,
      string,
    ];
    await pose(first, { side: 'back' });
    outOfDate(stale);
    nothingToUndo();
    const before = diagram();
    expect(await applyViewToSteps(first, [second], 'previous')).toEqual(
      new Map([[second, 'given']])
    );
    expect(source(second).render).toEqual(source(first).render);
    expect(undoable()).toEqual(['Apply view']);
    expect(analytics.trackDiagramViewCopied.mock.calls).toEqual([
      [expect.objectContaining({ from: 'previous', count: 1 })],
    ]);
    expect(
      [toasts.success, toasts.message, toasts.error].flatMap(({ mock }) => mock.calls)
    ).toEqual([]);
    state().undoDiagram();
    expect(diagram()).toBe(before);

    // What the row could not say ahead of the press is said for one as for several.
    await applyViewToSteps(first, [stale], 'step');
    expect(toasts.message.mock.calls).toEqual([['Step 3 needs a Refresh first', undefined]]);
  });

  it.each<[string, (folding: string) => boolean | void]>([
    ['its own Stop', () => stopStepsRun()],
    ['the Stop on the card of the step it folds', (folding) => state().stopDiagramCapture(folding)],
    ['Cancel on the Folding toast', () => state().stopOristudioCpFolds()],
  ])('ends at %s, and keeps what it has done', async (_stop, press) => {
    const steps = await folded(HALVED, HALVED, HALVED, HALVED);
    const [first, done, folding, last] = steps as [string, string, string, string];
    await pose(first, { side: 'back' });
    nothingToUndo();
    const before = diagram();
    const { came } = await givenPartWay(steps, (at) => {
      expect(at).toBe(folding);
      expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 3, done: 1 });
      expect(press(at)).not.toBe(false);
    });
    expect(came).toEqual(new Map([[done, 'given']]));
    expect(source(done).render).toEqual(source(first).render);
    expect([step(folding), step(last)]).toEqual([
      stepById(before, folding),
      stepById(before, last),
    ]);
    expect(undoable()).toEqual(['Apply view']);
    expect(toasts.success.mock.calls).toEqual([['1 step now shows step 1’s view', undefined]]);
    expect(toasts.error).not.toHaveBeenCalled();
    state().undoDiagram();
    expect(diagram()).toBe(before);
  });

  it('ends when what it did is undone, or its diagram replaced, and says nothing', async () => {
    const steps = await folded(HALVED, HALVED, HALVED, HALVED);
    await pose(steps[0]!, { side: 'back' });
    nothingToUndo();
    const before = diagram();
    const undone = await givenPartWay(steps, () => state().undoDiagram());
    expect(undone.came).toBeNull();
    expect(diagram()).toBe(before);
    expect(undoable()).toEqual([]);

    instead.clear();
    const replaced = await givenPartWay(steps, () => {
      state().installDiagram({
        document: createDiagram({ newId: () => 'another' }),
        readOnly: false,
        raw: {},
      });
      return diagram();
    });
    expect(replaced.came).toBeNull();
    expect(diagram()).toBe(replaced.then);
    expect(toasts.success).not.toHaveBeenCalled();
    expect(toasts.error).not.toHaveBeenCalled();
    expect(analytics.trackDiagramViewCopied).not.toHaveBeenCalled();
  });

  it('leaves a step the user changes meanwhile as they made it', async () => {
    const steps = await folded(HALVED, HALVED, HALVED, HALVED);
    const [first, , theirs, last] = steps as [string, string, string, string];
    await pose(first, { side: 'back' });
    nothingToUndo();
    const capture = state().captureDiagramStep;
    useWorkspaceStore.setState({
      captureDiagramStep: async (...request) => {
        useWorkspaceStore.setState({ captureDiagramStep: capture });
        const outcome = await capture(...request);
        await pose(theirs, { rotationDeg: 45 });
        return outcome;
      },
    });
    const came = await applyViewToSteps(first, steps, 'selected');
    expect(came).toMatchObject({ size: 2 });
    expect(source(theirs).render).toMatchObject({ side: 'front', rotationDeg: 45 });
    expect(source(last).render).toEqual(source(first).render);
    expect(undoable()).toEqual(['Apply view', 'Adjust pose', 'Apply view']);
  });

  it('gives a view in 3D with its light, each step read before any is changed', async () => {
    const steps = await folded(RAISED, RAISED, RAISED);
    const [first, second, third] = steps as [string, string, string];
    const camera = { yaw: 1.1, pitch: 0.35, zoom: 1.5 };
    await pose(first, { camera }, { azimuth: 210 });
    nothingToUndo();
    const before = diagram();
    const running = applyViewToSteps(first, steps, 'selected');
    // It folds from the first: its Stop is there at once.
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 2, done: 0 });
    expect([...((await running) as Map<string, string>).values()]).toEqual(['given', 'given']);
    for (const stepId of [second, third]) {
      const { render } = source(stepId);
      if (render.mode !== 'folded-3d') throw new Error('not in 3D');
      expect(render.camera.yaw).toBeCloseTo(camera.yaw, 6);
      expect(render.camera.pitch).toBeCloseTo(camera.pitch, 6);
      // Its own zoom.
      expect(render.camera.zoom).toBe(1);
      expect(step(stepId).light).toEqual({ enabled: true, elevation: 45, azimuth: 210 });
    }
    expect(undoable()).toEqual(['Apply view']);
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledWith({
      from: 'selected',
      render: 'folded_3d',
      acrossTurn: false,
      spreadChanged: false,
      lightChanged: true,
      count: 2,
    });
    state().undoDiagram();
    expect(diagram()).toBe(before);
    await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
  });

  it('stopped while it reads the first in 3D, has done nothing, and says nothing', async () => {
    const steps = await folded(RAISED, RAISED);
    await pose(steps[0]!, { camera: { yaw: 1, pitch: 0.2, zoom: 1 } });
    nothingToUndo();
    const before = diagram();
    instead.set('fold3d', never);
    const next = engines.length;
    const running = applyViewToSteps(steps[0]!, steps, 'selected');
    await vi.waitFor(() => expect(foldsSince(next)).toBe(1));
    stopStepsRun();
    expect(await running).toBeNull();
    expect(diagram()).toBe(before);
    expect(state().diagramStepsRun).toBeNull();
    expect(toasts.message).not.toHaveBeenCalled();
  });

  it('gives a crease pattern’s view to the steps of Edit’s pattern and their own, folding none', async () => {
    edit.kernel = kernel;
    const linked = await openInEdit(HALVED, 1);
    const steps = [await ownStep(kernel, HALVED), ...linked, await ownStep(kernel, RAISED)];
    expect(await showLinkedStepAs(linked[0]!, 'crease-pattern', 'card')).toBe(true);
    await pose(steps[0]!, { rotationDeg: 90, side: 'back', flipCreases: true });
    nothingToUndo();
    const next = engines.length;
    const asked = vi.spyOn(kernel, 'foldFigure');
    const came = await applyViewToSteps(steps[0]!, steps, 'selected');
    expect(came).toMatchObject({ size: 2 });
    for (const stepId of steps.slice(1))
      expect(source(stepId).render).toEqual(source(steps[0]!).render);
    expect(foldsSince(next)).toBe(0);
    expect(asked).not.toHaveBeenCalled();
    expect(undoable()).toEqual(['Apply view']);
  });

  /** Steps that own `drawing`, as many as `count`, shown Simulated: at 0%, their flat sheet. */
  async function simulatedSteps(
    drawing: OristudioCpDocumentSnapshot,
    count: number
  ): Promise<string[]> {
    const steps: string[] = [];
    for (let at = 0; at < count; at += 1) {
      const stepId = await ownStep(kernel, drawing);
      expect(await showLinkedStepAs(stepId, 'simulated', 'card')).toBe(true);
      steps.push(stepId);
    }
    return steps;
  }

  it('gives a simulated step’s view, and its light, to those with a model to draw again, folding none', async () => {
    const steps = await simulatedSteps(RAISED, 4);
    const [first, flat, folded, old] = steps as [string, string, string, string];
    const light = { enabled: true, elevation: 45, azimuth: 210 };
    // Turned at 0%, where a capture draws the flat sheet from any camera.
    await pose(first, { view: { yaw: 1.1, pitch: 0.35, zoom: 1.5 } }, { azimuth: 210 });
    // Posed part way: its positions kept with it, as Pose keeps them, and once without.
    const shape = await foldedTo(folded, 60);
    shown(folded, { foldPercent: 60, shape });
    shown(old, { foldPercent: 60 });
    nothingToUndo();
    const before = diagram();
    const next = engines.length;

    const running = applyViewToSteps(first, steps, 'selected');
    // Their models are read first: its Stop is there at once, for the two that can take it.
    expect(state().diagramStepsRun).toEqual({ kind: 'view', total: 2, done: 0 });
    expect(await running).toEqual(
      new Map([
        [flat, 'given'],
        [folded, 'given'],
        [old, 'needs-pose'],
      ])
    );
    const own = source(flat).render as Extract<DiagramCpRender, { mode: 'simulated' }>;
    const view = { yaw: 1.1, pitch: 0.35, zoom: DEFAULT_SIMULATED_VIEW.zoom };
    expect(own).toEqual({ mode: 'simulated', foldPercent: 0, view });
    // The very paper it was posed as: nothing about the model changed, only the side it is seen from.
    expect(source(folded).render).toMatchObject({ foldPercent: 60, view, shape });
    expect(step(flat).light).toEqual(light);
    expect(step(folded).light).toEqual(light);
    // One is flat and one folded, drawn from one camera: two pictures, each of its own model.
    expect((step(folded).picture as ScenePicture).sceneJson).not.toBe(
      (step(flat).picture as ScenePicture).sceneJson
    );
    expect(step(folded).picture).not.toEqual(stepById(before, folded)!.picture);
    expect(step(old)).toEqual(stepById(before, old));
    expect(foldsSince(next)).toBe(0);
    expect(undoable()).toEqual(['Apply view']);
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledWith({
      from: 'selected',
      render: 'simulated',
      acrossTurn: false,
      spreadChanged: false,
      lightChanged: true,
      count: 2,
    });
    state().undoDiagram();
    expect(diagram()).toBe(before);
    await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
  });

  it('draws a simulated step in its finished fold’s layer order where it is set to be, and leaves it so', async () => {
    const [first, byDepth, one] = (await simulatedSteps(LETTER, 3)) as [string, string, string];
    await pose(first, { view: { yaw: 1.1, pitch: 0.35, zoom: 1.5 } });
    // Its flat pose left with the other side on top.
    const [other] = (await folded(LETTER)) as [string];
    await pose(other, { foldCase: 2 });
    expect(await showLinkedStepAs(other, 'simulated', 'card')).toBe(true);
    // Shut, both sides over the middle: the same positions for all three.
    const shape = await foldedTo(one, 100);
    shown(byDepth, { foldPercent: 100, shape });
    for (const stepId of [one, other])
      shown(stepId, { foldPercent: 100, shape, foldedOrder: true });
    nothingToUndo();
    const before = diagram();
    const next = engines.length;

    const steps = [first, byDepth, one, other];
    expect([
      ...((await applyViewToSteps(first, steps, 'selected')) as Map<string, string>).values(),
    ]).toEqual(['given', 'given', 'given']);
    const { view } = source(byDepth).render as Simulated;
    expect(view).toMatchObject({ yaw: 1.1, pitch: 0.35, zoom: DEFAULT_SIMULATED_VIEW.zoom });
    const kept = { mode: 'simulated', foldPercent: 100, view, shape };
    expect(source(byDepth).render).toStrictEqual(kept);
    expect(source(one).render).toStrictEqual({ ...kept, foldedOrder: true });
    expect(source(other).render).toStrictEqual({ ...kept, foldedOrder: true });
    // Folded for their orders alone, which stack the two sides the opposite ways.
    expect(foldsSince(next)).toBe(2);
    expect((step(one).picture as ScenePicture).sceneJson).not.toBe(
      (step(other).picture as ScenePicture).sceneJson
    );
    expect(undoable()).toEqual(['Apply view']);
    state().undoDiagram();
    expect(diagram()).toBe(before);
    await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
  });

  it('leaves only those drawn in a layer order that could not load, not the rest that have one', async () => {
    /** The Layer order engine's script never arrives. */
    class NoLayerOrderWorker extends InProcessWorker {
      constructor(url: URL) {
        super(url);
        if (!url.href.includes('layerOrderWorker')) return;
        this.other = null;
        setTimeout(() => this.dispatchEvent(new Event('error')), 0);
      }
    }
    const [first, ordered, byDepth] = (await simulatedSteps(LETTER, 3)) as [string, string, string];
    await pose(first, { view: { yaw: 1.1, pitch: 0.35, zoom: 1.5 } });
    const shape = await foldedTo(ordered, 100);
    shown(ordered, { foldPercent: 100, shape, foldedOrder: true });
    shown(byDepth, { foldPercent: 100, shape });
    for (const stepId of [ordered, byDepth])
      useWorkspaceStore.setState({
        diagram: setLinkedLayerOrder(diagram(), stepId, stepLayerOrderJson()),
      });
    nothingToUndo();
    const was = step(ordered);
    vi.stubGlobal('Worker', NoLayerOrderWorker);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await applyViewToSteps(first, [first, ordered, byDepth], 'selected');
    expect(step(ordered)).toBe(was);
    expect((source(byDepth).render as Simulated).view).toMatchObject({ yaw: 1.1, pitch: 0.35 });
    expect(source(byDepth).layerOrder).toBe(stepLayerOrderJson());
    expect(undoable()).toEqual(['Apply view']);
    expect(toasts.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('so 1 step wasn’t changed'),
      expect.anything()
    );
  });

  it('shows the fold it reads that order from as one the step’s card can stop, and then writes nothing', async () => {
    const [first, ordered] = (await simulatedSteps(LETTER, 2)) as [string, string];
    await pose(first, { view: { yaw: 1.1, pitch: 0.35, zoom: 1.5 } });
    shown(ordered, { foldPercent: 100, shape: await foldedTo(ordered, 100), foldedOrder: true });
    nothingToUndo();
    const before = diagram();
    instead.set('foldFigure', never);
    const next = engines.length;
    const running = applyViewToSteps(first, [first, ordered], 'selected');
    await vi.waitFor(() => expect(foldsSince(next)).toBe(1));
    const [run] = Object.values(state().oristudioCpFoldRuns);
    expect(state().diagramCaptures[ordered]).toEqual({ runId: run!.runId });
    expect(state().stopDiagramCapture(ordered)).toBe(true);
    await running;
    expect(diagram()).toBe(before);
    expect(state()).toMatchObject({
      diagramStepsRun: null,
      diagramCaptures: {},
      oristudioCpFoldRuns: {},
    });
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('shows a simulated step’s paper from the side the step copied from shows it, however the model swung round as it folded', async () => {
    const [first, folded] = (await simulatedSteps(FLAP, 2)) as [string, string];
    await pose(first, { view: { yaw: 1.1, pitch: 0.35, zoom: 1.5 } });
    shown(folded, { foldPercent: 60, shape: await foldedTo(folded, 60) });

    // Two edges of the paper that kept its shape, as a step's camera shows them.
    const fold = await simulatedFold(first);
    const corners = Float32Array.of(0.02, 0.02, 0.6, 0.02, 0.02, 0.98);
    const edgesOf = (stepId: string, camera = stepId): Vec3[] => {
      const { shape } = source(stepId).render as Simulated;
      const { view } = source(camera).render as Simulated;
      const session = createSimulatorSession();
      const at = session.shapeSamples(fold, shape ? simulatorShapeOf(shape) : null, corners);
      session.dispose();
      const corner = (k: number) => [...at.slice(k * 3, k * 3 + 3)] as unknown as Vec3;
      const [from, ...to] = [corner(0), corner(1), corner(2)] as [Vec3, Vec3, Vec3];
      return to.map((end) =>
        normalize(
          applyMat3(viewRotationFor(view), [end[0] - from[0], end[1] - from[1], end[2] - from[2]])
        )!
      );
    };
    /** How far apart two steps show those edges, in degrees, at the most. */
    const apart = (a: Vec3[], b: Vec3[]) =>
      Math.max(
        ...a.map((edge, k) => {
          const cosine = edge[0] * b[k]![0] + edge[1] * b[k]![1] + edge[2] * b[k]![2];
          return (Math.acos(Math.min(1, cosine)) * 180) / Math.PI;
        })
      );
    // One camera on both would show them many degrees round from each other.
    expect(apart(edgesOf(first), edgesOf(folded, first))).toBeGreaterThan(10);
    expect(await applyViewToSteps(first, [first, folded], 'selected')).toEqual(
      new Map([[folded, 'given']])
    );
    expect(apart(edgesOf(first), edgesOf(folded))).toBeLessThan(0.5);

    // Given again, it shows it already; and taken back from it, the first shows what it did.
    const { view } = source(first).render as Simulated;
    expect(await applyViewToSteps(first, [first, folded], 'selected')).toEqual(
      new Map([[folded, 'same']])
    );
    expect(await applyViewToSteps(folded, [first, folded], 'selected')).toEqual(
      new Map([[first, 'same']])
    );
    expect((source(first).render as Simulated).view).toEqual(view);
    await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
  });

  it('gives no simulated step’s view that only Pose has the model of, and says so', async () => {
    const [old, other] = (await simulatedSteps(RAISED, 2)) as [string, string];
    // Folded part way with none kept; and with positions of another mesh than its sheet has.
    const shape = await foldedTo(other, 60);
    for (const change of [{}, { shape: { ...shape, sheet: 'sk1:another' } }]) {
      shown(old, { foldPercent: 60, shape: undefined, ...change });
      nothingToUndo();
      expect(await applyViewToSteps(old, [old, other], 'selected')).toBe('needs-pose');
      // Nor does it take one.
      expect(await applyViewToSteps(other, [old, other], 'selected')).toEqual(
        new Map([[old, 'needs-pose']])
      );
      expect(undoable()).toEqual([]);
    }
    expect(state().diagramStepsRun).toBeNull();
  });

  it('says the view could not be read when the step it is taken from has none', async () => {
    const [first, second] = (await folded(HALVED, HALVED)) as [string, string];
    const steps = diagram().steps.map((entry) =>
      entry.id === first ? { ...entry, picture: null } : entry
    ) as DiagramDocument['steps'];
    useWorkspaceStore.setState({ diagram: { ...diagram(), steps } });
    nothingToUndo();
    expect(await applyViewToSteps(first, [first, second], 'selected')).toBe('unread');
    expect(undoable()).toEqual([]);
    expect(state().diagramStepsRun).toBeNull();
  });
});
