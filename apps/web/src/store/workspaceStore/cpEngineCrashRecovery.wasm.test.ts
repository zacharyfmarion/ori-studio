import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inProcessClient,
  startCpKernel,
  wasmAvailable,
  type CpWasm,
} from '../../cp-editor/inProcessCpKernel.testSupport';
import {
  IDENTITY_FOLDED_PLACEMENT,
  type OristudioCpDocumentSnapshot,
  type OristudioCpFoldedFigureEntry,
  type OristudioCpFoldedFigureSnapshot,
} from '../../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { DEFAULT_FOLDED_MODEL } from '../../lib/orieditaNativeMetadata';

/**
 * Edit after its engine crashes: the pattern on screen is open in the next one,
 * and every tool, undo and folded figure goes on from there. Over two real
 * kernels, each with handles of its own; the crash itself is `engineHost`'s
 * (`engineHostCrash.test.ts`), and said here by hand.
 */
type Loss = { engine: string; failure?: { loadFailed?: boolean } };
const engine = vi.hoisted(() => ({
  client: null as unknown,
  listeners: new Set<(loss: Loss) => void>(),
}));

vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => engine.client,
  isEngineConnected: () => engine.client !== null,
  onEngineLost: (listener: (loss: Loss) => void) => {
    engine.listeners.add(listener);
    return () => engine.listeners.delete(listener);
  },
}));

const RESTARTED = { code: 'cp_engine_restarted', message: 'unreachable' };
const PARALLEL_CP = '2 0 0 1 0\n2 0 1 1 1\n2 0 2 1 2\n2 0 3 1 3\n';

const SOLVED: OristudioCpFoldedFigureSnapshot = {
  model: DEFAULT_FOLDED_MODEL,
  estimation_step: 'Step5',
  display_style: 'Paper5',
  discovered_fold_cases: 1,
  current_fold_case: 1,
  find_another_overlap_valid: true,
  text_result: '',
  wireframe: null,
  outcome: 'Solved',
};

function figure(over: Partial<OristudioCpFoldedFigureEntry> = {}): OristudioCpFoldedFigureEntry {
  return {
    id: 'figure',
    title: 'Figure',
    handle: 3,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 1,
    startingFaceId: 1,
    displayStyle: 'Paper5',
    status: 'ready',
    snapshot: null,
    renderSnapshot: null,
    placement: IDENTITY_FOLDED_PLACEMENT,
    error: null,
    ...over,
  };
}

describe.skipIf(!wasmAvailable)('a crash of the engine Edit works in', () => {
  let store: typeof import('./store').useWorkspaceStore;
  let runtime: typeof import('./oristudioCpRuntime');
  let handles: typeof import('../../cp-workspace/folded/foldedFigureHandles');
  let gesture: typeof import('../../cp-workspace/folded/foldedFigureGesture').foldedFigureGesture;
  let next: CpWasm;

  const state = () => store.getState();
  const colors = () =>
    state().oristudioCpDocument?.document.crease_pattern.line_segments.map((line) => line.color);
  const patternInNext = () => {
    const held = next.document_snapshot(state().oristudioCpDocument!.handle);
    return (held as OristudioCpDocumentSnapshot).crease_pattern;
  };
  const lose = (failure?: Loss['failure']) => {
    for (const listener of [...engine.listeners]) listener({ engine: 'oristudio-cp', failure });
  };
  /** The engine is gone, and the next call gets the other kernel. */
  const crash = () => {
    engine.client = inProcessClient(next);
    lose({});
  };

  beforeAll(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    // Its background check has no pattern left to ask the next test's engine about.
    store.setState({ oristudioCpDocument: null });
  });

  beforeEach(async () => {
    vi.resetModules();
    next = await startCpKernel();
    vi.resetModules();
    engine.listeners.clear();
    engine.client = inProcessClient(await startCpKernel());
    store = (await import('./store')).useWorkspaceStore;
    runtime = await import('./oristudioCpRuntime');
    handles = await import('../../cp-workspace/folded/foldedFigureHandles');
    gesture = (await import('../../cp-workspace/folded/foldedFigureGesture')).foldedFigureGesture;
    const source = { format: 'cp' as const, filename: 'parallel.cp' };
    // A second load, so that the pattern's handle is not the one the next engine gives it.
    await runtime.loadOristudioCpDocumentFromText(PARALLEL_CP, source);
    store.setState({
      oristudioCpDocument: await runtime.loadOristudioCpDocumentFromText(PARALLEL_CP, source),
      oristudioCpSelection: emptyOristudioCpSelection(),
      oristudioCpHistoryPast: [],
      oristudioCpHistoryFuture: [],
      oristudioCpFoldedFigures: [],
      activePanelId: 'crease-pattern',
      dirty: false,
    });
    await state().executeOristudioCpCommand('CreaseMakeValley', { line_ids: [1] });
  });

  it('opens the pattern on screen in the next engine, and changes nothing on it', async () => {
    const before = state().oristudioCpDocument!;
    expect(before.handle).toBe(1);
    crash();
    await vi.waitFor(() => expect(state().oristudioCpDocument?.handle).toBe(0));
    expect(state().oristudioCpDocument).toEqual({ ...before, handle: 0 });
    expect(state().oristudioCpDocument?.document).toBe(before.document);
    expect(patternInNext()).toEqual(before.document.crease_pattern);
  });

  it('goes on with the next edit, and with undo and redo', async () => {
    crash();
    await expect(
      state().executeOristudioCpCommand('CreaseMakeValley', { line_ids: [2] })
    ).resolves.toBe(true);
    expect(colors()).toEqual(['Blue2', 'Blue2', 'Red1', 'Red1']);
    await state().undo();
    await state().undo();
    expect(colors()).toEqual(['Red1', 'Red1', 'Red1', 'Red1']);
    expect(patternInNext()).toEqual(state().oristudioCpDocument?.document.crease_pattern);
    await state().redo();
    expect(colors()).toEqual(['Blue2', 'Red1', 'Red1', 'Red1']);
  });

  it('leaves no figure, on the canvas or in history, a fold the engine took with it', () => {
    const [onCanvas, deleted] = [figure(), figure({ id: 'deleted', handle: 0 })];
    const [entry] = state().oristudioCpHistoryPast;
    store.setState({
      oristudioCpFoldedFigures: [onCanvas],
      oristudioCpHistoryPast: [{ ...entry, foldedFigures: [onCanvas, deleted] }],
      oristudioCpHistoryFuture: [{ ...entry, foldedFigures: [deleted] }],
    });
    handles.retainFoldedFigureHandles([onCanvas, onCanvas, deleted, deleted]);
    const freed = vi.fn();
    handles.setFoldedFigureHandleFree(freed);

    crash();

    const { oristudioCpFoldedFigures, oristudioCpHistoryPast, oristudioCpHistoryFuture } = state();
    expect(oristudioCpFoldedFigures).toEqual([{ ...onCanvas, handle: null }]);
    expect(oristudioCpHistoryPast[0].foldedFigures[0]).toBe(oristudioCpFoldedFigures[0]);
    expect(oristudioCpHistoryFuture[0].foldedFigures[0].handle).toBeNull();
    // The next engine gives these numbers to other figures.
    expect(freed).not.toHaveBeenCalled();
    expect([0, 3].map(handles.foldedFigureHandleRefCount)).toEqual([0, 0]);
  });

  /** The engine the next call finds crashes under it, and answers as `engineHost` has it answer. */
  const crashesIn = (method: string) => {
    engine.client = {
      ...(engine.client as object),
      [method]: async () => {
        crash();
        throw RESTARTED;
      },
    };
  };

  it.each([
    ['Another solution', 'foldFigureAnother', () => state().foldAnotherOristudioCpFigure('figure')],
    ['a copy', 'duplicateFoldedFigure', () => state().duplicateOristudioCpFoldedFigure('figure')],
  ])(
    'leaves a figure as it was before %s that crashed, and nothing to undo',
    async (_, method, press) => {
      const before = figure({ snapshot: SOLVED });
      store.setState({
        oristudioCpFoldedFigures: [before],
        oristudioCpActiveFoldedFigureId: 'figure',
      });
      handles.retainFoldedFigureHandles([before]);
      const { oristudioCpHistoryPast: past } = state();
      crashesIn(method);
      await gesture.run('verb', 'Change a folded model', press);
      expect(state().error).toEqual(RESTARTED);
      expect(state().oristudioCpFoldedFigures).toEqual([{ ...before, handle: null }]);
      expect(state().oristudioCpActiveFoldedFigureId).toBe('figure');
      expect(state().oristudioCpHistoryPast).toHaveLength(past.length);
    }
  );

  it('lets a drag go on, and its undo put back no fold the engine took with it', async () => {
    const before = figure({ snapshot: SOLVED });
    store.setState({ oristudioCpFoldedFigures: [before] });
    handles.retainFoldedFigureHandles([before]);
    const drag = gesture.begin('canvas')!;
    const moveTo = (rotation: number) =>
      store.setState({
        oristudioCpFoldedFigures: state().oristudioCpFoldedFigures.map((held) => ({
          ...held,
          placement: { ...held.placement, rotation },
        })),
      });
    moveTo(1);
    crash();
    moveTo(2);
    await gesture.commit(drag, 'Move folded model');
    expect(state().oristudioCpHistoryPast.at(-1)?.foldedFigures).toEqual([
      { ...before, handle: null },
    ]);
  });

  describe('as a file is opened', () => {
    const TEXT = 'not read by this kernel';
    const openOri = () => state().loadCreasePatternText(TEXT, { filename: 'next.ori' });
    /** An engine that reads any .ori as a pattern of its own. */
    const readsOri = (over: object = {}) => {
      const client = engine.client as Record<string, (...args: unknown[]) => unknown>;
      engine.client = {
        ...client,
        loadOri: () => client.loadCp(PARALLEL_CP.replaceAll('2 0', '3 0'), 'next'),
        ...over,
      };
    };
    const stillEditable = async () => {
      await expect(
        state().executeOristudioCpCommand('CreaseMakeValley', { line_ids: [2] })
      ).resolves.toBe(true);
      expect(colors()).toEqual(['Blue2', 'Blue2', 'Red1', 'Red1']);
    };

    it.each([
      ['refused', () => readsOri({ loadOri: () => Promise.reject(new Error('Not an .ori')) })],
      ['read, and of no use', () => readsOri({ exportFoldFile: async () => 'not a FOLD file' })],
      ['one that crashes the engine', () => crashesIn('loadOri')],
      [
        'one that crashes it once read',
        () => {
          readsOri();
          crashesIn('exportFoldFile');
        },
      ],
    ])(
      'keeps the open pattern, its figures and its history when the file is %s',
      async (_, arrange) => {
        store.setState({ oristudioCpFoldedFigures: [figure({ handle: null })] });
        const { oristudioCpHistoryPast: past } = state();
        arrange();
        await openOri();
        expect(state().status).toBe('error');
        expect(state().oristudioCpFoldedFigures).toHaveLength(1);
        expect(state().oristudioCpHistoryPast).toHaveLength(past.length);
        await stillEditable();
      }
    );

    it('opens it all the same when only its foldability check crashes', async () => {
      readsOri();
      crashesIn('executeCommand');
      await openOri();
      expect(state().error).toBeNull();
      expect(colors()).toEqual(['Blue2', 'Blue2', 'Blue2', 'Blue2']);
      await expect(
        state().executeOristudioCpCommand('CreaseMakeMountain', { line_ids: [1] })
      ).resolves.toBe(true);
      expect(colors()).toEqual(['Red1', 'Blue2', 'Blue2', 'Blue2']);
    });
  });

  it('tries a pattern that crashes the next engine too only when asked again', async () => {
    const loadDocument = vi.fn(async () => {
      lose({});
      throw new Error('crashed as it opened');
    });
    engine.client = { ...inProcessClient(next), loadDocument };
    lose({});
    await vi.waitFor(() => expect(loadDocument).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(loadDocument).toHaveBeenCalledOnce();
    await state().executeOristudioCpCommand('CreaseMakeValley', { line_ids: [2] });
    expect(loadDocument.mock.calls.length).toBeGreaterThan(1);
    // The pattern on screen is still the user's to save.
    expect(colors()).toEqual(['Blue2', 'Red1', 'Red1', 'Red1']);
  });

  it('opens nothing where the browser could not load the engine', async () => {
    const loadDocument = vi.fn();
    engine.client = { ...inProcessClient(next), loadDocument };
    lose({ loadFailed: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(loadDocument).not.toHaveBeenCalled();
  });
});
