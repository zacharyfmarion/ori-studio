/**
 * A step's own pattern on an engine of its own, with the real kernels: what it
 * draws beside what Edit draws of the same pattern, and what becomes of the
 * engine. Both kernels count their handles from 0.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  foldedFigureHandleRefCount,
  resetFoldedFigureHandles,
} from '../../cp-workspace/folded/foldedFigureHandles';
import { FIXTURES, wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import { decodeCpGeometryToSnapshot } from '../../engine/oristudioCpGeometry';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { captureStep } from '../../diagram/capture/captureFolded';
import { CaptureEngineLostError } from '../../diagram/capture/engineLoss';
import {
  HALVED,
  InProcessWorker,
  RAISED,
  WorkerErrorEvent,
} from '../../diagram/capture/inProcessWorkers.testSupport';
import { loadCpDocument } from '../../diagram/capture/loadedCpDocument';
import { ownedPattern } from '../../diagram/capture/ownedPattern';
import { createPatternEngine } from '../../diagram/capture/ownedPatternSession';
import type { DiagramPattern } from '../../diagram/capture/patternSource';
import { NEW_LINK_HOLD } from '../../diagram/capture/stepHold';
import {
  createDiagram,
  DEFAULT_DIAGRAM_STYLE,
  type DiagramAsset,
  type DiagramCpRender,
  type DiagramCpScope,
} from '../../diagram/document/diagramDocument';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import { editPattern, stepPattern } from './diagramPatternSources';
import { stopFoldRun } from './foldRuns';
import { isFoldCancellation, restoreOristudioCpDocument } from './oristudioCpRuntime';
import { useWorkspaceStore } from './store';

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

const store = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };
const { engines, instead } = InProcessWorker;
const open = () => InProcessWorker.running();
const never = () => new Promise<never>(() => undefined);

const CREASES: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
const SIMULATED: DiagramCpRender = {
  mode: 'simulated',
  foldPercent: 0,
  view: { yaw: 0.3, pitch: -0.8, zoom: 1 },
};
const SPATIAL: DiagramCpRender = {
  mode: 'folded-3d',
  side: 'front',
  camera: { yaw: 0.4, pitch: -0.9, zoom: 1 },
};
const flat = (side: 'front' | 'back'): DiagramCpRender => ({
  mode: 'folded-flat',
  side,
  rotationDeg: 0,
  foldCase: 1,
});

/** What a capture of `render` draws from a pattern, asked of it as the store's captures ask. */
async function drawn(pattern: DiagramPattern, scope: DiagramCpScope, render: DiagramCpRender) {
  const sheets = await pattern.whileAlive(pattern.sheets());
  const capture = (runtime = pattern.runtime()) =>
    captureStep(runtime, {
      document: pattern.document,
      sheets,
      scope,
      render,
      style: DEFAULT_DIAGRAM_STYLE,
      simulateFlat: pattern.simulateFlat,
      sheetPaper: pattern.sheetPaper,
      hold: NEW_LINK_HOLD,
      heldSpots: pattern.heldSpots(),
      givenOrder: pattern.givenOrder(),
    });
  const result =
    render.mode === 'crease-pattern' || render.mode === 'simulated'
      ? await capture()
      : await pattern.runFold('diagram-capture', capture);
  if (result.status !== 'captured' || result.captured.kind !== 'picture')
    throw new Error(`not captured: ${JSON.stringify(result)}`);
  return JSON.stringify({ source: result.source, picture: result.captured.picture });
}

describe.skipIf(!wasmAvailable)('a step’s own pattern', () => {
  let kernel: OristudioCpWorkerApi;

  beforeAll(async () => {
    const { cpKernel } = await import('../../diagram/dataset/datasetKernel');
    kernel = cpKernel();
  });
  beforeEach(() => {
    vi.stubGlobal('Worker', InProcessWorker);
    vi.stubGlobal('ErrorEvent', WorkerErrorEvent);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    InProcessWorker.reset();
    edit.kernel = null;
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  });
  afterEach(async () => {
    await resetFoldedFigureHandles();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** `drawing` made a pattern of the diagram's, and the sheet it names. */
  async function keep(drawing: OristudioCpDocumentSnapshot, id = 'asset-own') {
    const draft = await loadCpDocument(kernel, drawing);
    const owned = ownedPattern(draft, {}, () => id);
    await kernel.freeDocument(draft.handle);
    if (owned.status !== 'ready') throw new Error(owned.status);
    const assets: Record<string, DiagramAsset> = {
      ...store.get().diagram?.assets,
      [id]: owned.asset,
    };
    store.set({ diagram: { ...createDiagram({ title: 'Own' }), assets } });
    return owned.scope;
  }
  const own = (id = 'asset-own') => stepPattern(store, id)!;

  async function openInEdit(drawing: OristudioCpDocumentSnapshot) {
    edit.kernel = kernel;
    store.set({ oristudioCpDocument: await restoreOristudioCpDocument(drawing, null as never) });
  }

  async function fixture(file: string): Promise<OristudioCpDocumentSnapshot> {
    const text = readFileSync(resolve(FIXTURES, file), 'utf8');
    const handle = await (file.endsWith('.ori')
      ? kernel.loadOri(text, true)
      : kernel.loadFoldFile(text));
    try {
      return decodeCpGeometryToSnapshot(await kernel.documentGeometry(handle));
    } finally {
      await kernel.freeDocument(handle);
    }
  }
  const kabuto = () => fixture('flat-folder/kabuto.fold');

  it.each<[string, () => Promise<OristudioCpDocumentSnapshot>, DiagramCpRender]>([
    [
      'as a crease pattern, a hole left out',
      () => fixture('oriedita/holed_frame_collinear.ori'),
      CREASES,
    ],
    ['folded flat', kabuto, flat('front')],
    ['folded flat, from the back', kabuto, flat('back')],
    ['folded in 3D, with its aux lines', async () => RAISED, SPATIAL],
    ['simulated, with its aux lines', async () => RAISED, SIMULATED],
  ])('draws the picture Edit does %s, and closes its engine', async (_as, drawing, render) => {
    const document = await drawing();
    await openInEdit(document);
    const scope = await keep(document);
    const byEdit = await drawn(editPattern(store)!, scope, render);
    expect(engines).toEqual([]);

    // Nothing of Edit's is left to ask.
    store.set({ oristudioCpDocument: null });
    edit.kernel = null;
    const pattern = own();
    expect(await drawn(pattern, scope, render)).toBe(byEdit);
    expect(open()).toBe(1);
    await pattern.close();
    expect([engines.length, open()]).toEqual([1, 0]);
  });

  it('never frees Edit’s figure of the same number, nor Edit its', async () => {
    await openInEdit(HALVED);
    await keep(HALVED);
    const [theirs, ours] = [editPattern(store)!, own()];
    const fold = async (pattern: DiagramPattern) => {
      const { handle } = await pattern
        .runtime()
        .fold(1, 'Order5', undefined as never, [1, 2, 3, 4, 5, 6, 7]);
      pattern.handles.retain(handle);
      return handle;
    };
    const [edits, owns] = [await fold(theirs), await fold(ours)];
    expect([edits, owns]).toEqual([0, 0]);
    const freed = vi.spyOn(kernel, 'freeFoldedFigure');

    ours.handles.release(owns);
    await vi.waitFor(() => expect(engines[0]!.calls).toContain('freeFoldedFigure'));
    expect(freed).not.toHaveBeenCalled();
    expect(foldedFigureHandleRefCount(edits)).toBe(1);
    expect(await theirs.runtime().paperScene(edits)).toBeTruthy();

    const again = await fold(ours);
    const asked = engines[0]!.calls.filter((name) => name === 'freeFoldedFigure').length;
    theirs.handles.release(edits);
    await vi.waitFor(() => expect(freed).toHaveBeenCalledWith(edits));
    expect(await ours.runtime().paperScene(again)).toBeTruthy();
    expect(engines[0]!.calls.filter((name) => name === 'freeFoldedFigure')).toHaveLength(asked);
    await ours.close();
  });

  it('reads as stopped when it is, its engine closed, and folds again on another', async () => {
    const scope = await keep(HALVED);
    const pattern = own();
    const { handles } = pattern;
    const epoch = handles.epoch();
    instead.set('foldFigure', never);
    const folding = drawn(pattern, scope, flat('front')).catch((error: unknown) => error);
    await vi.waitFor(() => expect(engines[0]?.calls).toContain('foldFigure'));
    const [run] = Object.values(store.get().oristudioCpFoldRuns);
    expect(run).toMatchObject({ kind: 'diagram-capture', cancellable: true });

    expect(stopFoldRun(store, run!.runId)).toBe(true);
    expect(isFoldCancellation(await folding)).toBe(true);
    expect([engines.length, open()]).toEqual([1, 0]);
    expect(store.get().oristudioCpFoldRuns).toEqual({});
    // Whoever held a figure of it is told that it went.
    expect(handles.epoch()).toBeGreaterThan(epoch);

    instead.clear();
    expect(await drawn(pattern, scope, flat('front'))).toContain('"mode":"folded-flat"');
    expect([engines.length, open()]).toEqual([2, 1]);
    await pattern.close();
    expect(open()).toBe(0);
  });

  it('can be stopped before its engine is ready', async () => {
    const scope = await keep(HALVED);
    const pattern = own();
    instead.set('loadDocument', never);
    const sheets = pattern.sheets().catch((error: unknown) => error);
    const folding = pattern.runFold('diagram-capture', never).catch((error: unknown) => error);
    await vi.waitFor(() => expect(engines[0]?.calls).toContain('loadDocument'));
    stopFoldRun(store, Object.values(store.get().oristudioCpFoldRuns)[0]!.runId);
    expect(isFoldCancellation(await folding)).toBe(true);
    await pattern.close();
    expect(await sheets).toBeInstanceOf(CaptureEngineLostError);
    expect([scope.kind, open()]).toEqual(['segment', 0]);
  });

  it('says that its engine was lost, whatever was being asked, and starts another', async () => {
    const scope = await keep(HALVED);
    const pattern = own();
    instead.set('foldFigure', never);
    const freed = vi.fn();
    const folding = pattern
      .runFold('diagram-capture', async (runtime) => {
        try {
          return await runtime.fold(1, 'Order5', undefined as never, [1]);
        } finally {
          // As a capture lets go of its fold: nothing to free, and no error of its own.
          await runtime.free(0).then(freed);
        }
      })
      .catch((error: unknown) => error);
    await vi.waitFor(() => expect(engines[0]?.calls).toContain('foldFigure'));
    const reading = pattern
      .whileAlive(pattern.runtime().paperScene(0))
      .catch((error: unknown) => error);
    engines[0]!.crash();
    expect(await folding).toBeInstanceOf(CaptureEngineLostError);
    expect(await reading).toBeInstanceOf(CaptureEngineLostError);
    await vi.waitFor(() => expect(freed).toHaveBeenCalled());
    expect(open()).toBe(0);

    instead.clear();
    expect(await drawn(pattern, scope, CREASES)).toContain('"mode":"crease-pattern"');
    await pattern.close();
    expect([engines.length, open()]).toEqual([2, 0]);
  });

  it('says so too when no engine starts, and tries again when asked again', async () => {
    const scope = await keep(HALVED);
    const pattern = own();
    InProcessWorker.offline = true;
    // Its worker's script never came: the first call finds out.
    await expect(drawn(pattern, scope, CREASES)).rejects.toBeInstanceOf(CaptureEngineLostError);
    InProcessWorker.offline = false;
    expect(await drawn(pattern, scope, CREASES)).toContain('"mode":"crease-pattern"');
    await pattern.close();
    expect(open()).toBe(0);
  });

  it('starts nothing until it is asked, and nothing once it is closed', async () => {
    await keep(HALVED);
    const pattern = own();
    expect(pattern.sheetsNow()).toBeNull();
    expect(pattern.document.crease_pattern.line_segments).toHaveLength(7);
    await pattern.close();
    await expect(pattern.sheets()).rejects.toBeInstanceOf(CaptureEngineLostError);
    expect(engines).toEqual([]);
  });

  it('is loaded and let go of on an engine it was lent, which stays open for the next', async () => {
    const [half, raised] = [await keep(HALVED, 'asset-a'), await keep(RAISED, 'asset-b')];
    const engine = createPatternEngine();
    const [a, b] = ['asset-a', 'asset-b'].map((id) => stepPattern(store, id, engine)!);
    expect(await drawn(a!, half, flat('front'))).not.toBe(await drawn(b!, raised, SPATIAL));
    await a!.close();
    await b!.close();
    const { calls } = engines[0]!;
    const times = (name: string) => calls.filter((call) => call === name).length;
    expect([times('loadDocument'), times('freeDocument')]).toEqual([2, 2]);
    // Every figure too.
    expect(times('freeFoldedFigure')).toBe(times('foldFigure') + times('fold3d'));
    expect(open()).toBe(1);
    await engine.close();
    expect([engines.length, open()]).toEqual([1, 0]);
  });

  it('is none when the file has no such pattern, or one that does not read', async () => {
    await keep(HALVED);
    expect(stepPattern(store, 'asset-gone')).toBeNull();
    const { diagram } = store.get();
    const asset = { ...diagram!.assets['asset-own'], document: 'torn' } as DiagramAsset;
    store.set({ diagram: { ...diagram!, assets: { 'asset-own': asset } } });
    expect(stepPattern(store, 'asset-own')).toBeNull();
  });
});
