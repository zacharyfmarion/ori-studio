/**
 * A step that owns its pattern, captured as its card's verbs capture it, with
 * the real kernels: shown every way with nothing open in Edit, refreshed alone
 * and in one run with linked steps, and its engine closed whatever happens.
 */
import '../../layer-spread/captureWorker.testSupport';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { diagramPatternTarget } from '../../store/workspaceStore/diagramPatternStep';
import { discardDiagramState } from '../../store/workspaceStore/diagramState';
import { restoreOristudioCpDocument } from '../../store/workspaceStore/oristudioCpRuntime';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import {
  showAsOf,
  stepById,
  stepsOf,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramShowAs,
} from '../document/diagramDocument';
import { readPaperFaces } from '../document/paperFacesFile';
import { commitPattern } from '../pattern/commitPattern';
import { refreshAllDiagramSteps, stopRefreshAll } from './captureQueue';
import { HALVED, InProcessWorker, RAISED, WorkerErrorEvent } from './inProcessWorkers.testSupport';
import { loadCpDocument } from './loadedCpDocument';
import {
  duplicateLinkedStepAs,
  linkDiagramStep,
  refreshDiagramStep,
  showLinkedStepAs,
} from './stepCaptureActions';
import { linkStatusNow } from './useLinkStatus';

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
const diagram = () => state().diagram!;
const step = (stepId: string) => stepById(diagram(), stepId)!;
const source = (stepId: string) => step(stepId).source as DiagramCpSource;
const status = (stepId: string) => linkStatusNow(step(stepId));
const never = () => new Promise<never>(() => undefined);
/** How many engines were started, and how many of them still run. */
const count = () => [engines.length, InProcessWorker.running()];

describe.skipIf(!wasmAvailable)('a step’s own pattern, captured', () => {
  let kernel: OristudioCpWorkerApi;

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
    edit.kernel = null;
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A step at the end that owns `drawing`, landed as the pattern editor lands one. */
  async function owns(drawing: OristudioCpDocumentSnapshot): Promise<string> {
    const { document, sheets, handle } = await loadCpDocument(kernel, drawing);
    useWorkspaceStore.setState({ diagramSelectedStepId: null, diagramSelectedStepIds: [] });
    const landed = await commitPattern(
      { document, sheets, changed: true, withKernel: (work) => work(kernel) },
      new AbortController().signal,
      diagramPatternTarget(state()),
      'crease-pattern'
    );
    expect(landed).toEqual({ status: 'committed' });
    await kernel.freeDocument(handle);
    return stepsOf(diagram()).at(-1)!.id;
  }

  /** `drawing` open in Edit, and `links` steps at the end linked to its sheet. */
  async function openInEdit(drawing: OristudioCpDocumentSnapshot, links = 0): Promise<string[]> {
    edit.kernel = kernel;
    const open = await restoreOristudioCpDocument(drawing, null as never);
    useWorkspaceStore.setState({ oristudioCpDocument: open });
    const [sheet] = sheetRegions((await ensureCpSheetIndex(open.document))!);
    const linked: string[] = [];
    for (let at = 0; at < links; at += 1) {
      const stepId = state().addDiagramStep()!;
      expect(await linkDiagramStep(stepId, sheet!, 'folded')).toBe(true);
      linked.push(stepId);
    }
    return linked;
  }

  /** The steps' pictures behind their patterns, and nothing to undo. */
  function outOfDate(...stepIds: string[]): void {
    const steps = diagram().steps.map((entry) =>
      stepIds.includes(entry.id)
        ? {
            ...entry,
            source: {
              ...source(entry.id),
              fingerprint: `${source(entry.id).fingerprint}-before`,
            },
          }
        : entry
    ) as DiagramDocument['steps'];
    useWorkspaceStore.setState({
      diagram: { ...diagram(), steps },
      diagramHistory: { past: [], future: [] },
    });
    for (const stepId of stepIds) expect(status(stepId)).toBe('stale');
  }

  /** `press` made while a fold of the kernel hangs, and `then` once it does. */
  async function whileFolding<T>(press: () => Promise<T>, then: () => void): Promise<T> {
    instead.set('foldFigure', never);
    const next = engines.length;
    const pressed = press();
    await vi.waitFor(() => expect(engines[next]?.calls).toContain('foldFigure'));
    then();
    return pressed;
  }

  it.each<[string, OristudioCpDocumentSnapshot, string]>([
    ['folds flat', HALVED, 'folded-flat'],
    ['folds in 3D', RAISED, 'folded-3d'],
  ])(
    'is shown every way with nothing open in Edit, when it %s',
    async (_which, drawing, folded) => {
      const stepId = await owns(drawing);
      const { pattern } = source(stepId);
      const modes: Record<DiagramShowAs, string> = {
        folded,
        simulated: 'simulated',
        'crease-pattern': 'crease-pattern',
      };
      const pictures = new Set([step(stepId).picture!.key]);
      for (const way of ['folded', 'simulated', 'crease-pattern'] as const) {
        const started = engines.length;
        expect(await showLinkedStepAs(stepId, way, 'card'), way).toBe(true);
        expect(source(stepId).render.mode).toBe(modes[way]);
        expect(source(stepId).pattern).toBe(pattern);
        expect(status(stepId)).toBe('current');
        expect(count()).toEqual([started + 1, 0]);
        pictures.add(step(stepId).picture!.key);
        if (folded === 'folded-flat' && way === 'folded') {
          // What an x-ray is drawn from: both layers, and the creases on them, though they have none.
          const { picture } = step(stepId);
          const read = picture?.kind === 'scene' ? readPaperFaces(picture.paperFaces) : null;
          expect(read).toMatchObject({ faces: { levels: [0, 1], creases: [] } });
        }
      }
      // Its crease pattern again is the picture it started with.
      expect(pictures.size).toBe(3);
      expect(toasts.error).not.toHaveBeenCalled();
    }
  );

  it('is copied shown another way, of the same pattern, in one undo step', async () => {
    const stepId = await owns(HALVED);
    const before = diagram();
    const past = state().diagramHistory.past.length;
    const copy = (await duplicateLinkedStepAs(stepId, 'folded'))!;
    expect(showAsOf(source(copy).render)).toBe('folded');
    expect(source(copy).pattern).toBe(source(stepId).pattern);
    expect([status(stepId), status(copy)]).toEqual(['current', 'current']);
    expect(showAsOf(source(stepId).render)).toBe('crease-pattern');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(count()).toEqual([1, 0]);

    // A copy that cannot be shown so is not kept.
    instead.set('foldFigure', () => Promise.reject(new Error('no fold')));
    const kept = diagram();
    expect(await duplicateLinkedStepAs(stepId, 'folded')).toBeNull();
    expect(diagram().steps).toEqual(kept.steps);
    state().undoDiagram();
    expect(diagram().steps).toEqual(before.steps);
    expect(count()).toEqual([2, 0]);
  });

  it('is refreshed from its own pattern, whatever is open in Edit', async () => {
    const stepId = await owns(HALVED);
    await showLinkedStepAs(stepId, 'folded', 'card');
    const { picture } = step(stepId);
    const asked = vi.spyOn(kernel, 'foldFigure');
    await openInEdit(RAISED);
    outOfDate(stepId);
    expect(await refreshDiagramStep(stepId)).toBe(true);
    expect(status(stepId)).toBe('current');
    expect(step(stepId).picture).toEqual(picture);
    expect(asked).not.toHaveBeenCalled();
    expect(state().diagramHistory.past.map((entry) => entry.label)).toEqual(['Refresh picture']);
  });

  it('stopped in the middle of its fold keeps its picture, says nothing, and folds when asked again', async () => {
    const stepId = await owns(HALVED);
    const before = diagram();
    const shown = await whileFolding(
      () => showLinkedStepAs(stepId, 'folded', 'card'),
      () => {
        const { runId } = state().diagramCaptures[stepId]!;
        expect(state().oristudioCpFoldRuns[runId!]?.cancellable).toBe(true);
        expect(state().stopDiagramCapture(stepId)).toBe(true);
      }
    );
    expect(shown).toBe(false);
    expect(diagram()).toBe(before);
    expect(state().diagramCaptures).toEqual({});
    expect(state().oristudioCpFoldRuns).toEqual({});
    expect(toasts.error).not.toHaveBeenCalled();
    expect(count()).toEqual([1, 0]);

    instead.clear();
    expect(await showLinkedStepAs(stepId, 'folded', 'card')).toBe(true);
    expect(count()).toEqual([2, 0]);
  });

  it('closes its engine when it is refused, fails, or its engine crashes, and says so', async () => {
    const stepId = await owns(RAISED);
    const before = diagram();
    const show = () => showLinkedStepAs(stepId, 'folded', 'card');
    const refusal = { code: 'fold_3d_cut_through_sheet', message: 'cut' };
    instead.set('fold3d', async () => ({ status: 'refused', refusal, diagnostics: null }));
    expect(await show()).toBe(false);
    instead.set('fold3d', () => Promise.reject(new Error('no fold')));
    expect(await show()).toBe(false);
    instead.set('fold3d', never);
    const crashing = show();
    await vi.waitFor(() => expect(engines.at(-1)?.calls).toContain('fold3d'));
    engines.at(-1)!.crash();
    expect(await crashing).toBe(false);
    expect(toasts.error.mock.calls.map(([title]) => title)).toEqual([
      'This pattern doesn’t fold',
      'The picture couldn’t be captured',
      'The picture couldn’t be captured',
    ]);
    expect(diagram()).toBe(before);
    expect(count()).toEqual([3, 0]);
  });

  it.each<[string, (stepId: string) => void]>([
    ['the step is deleted', (stepId) => state().deleteDiagramSteps([stepId])],
    ['the project is closed', () => useWorkspaceStore.setState(discardDiagramState())],
  ])(
    'ends its fold and its engine, and says nothing, when %s while it folds',
    async (_when, gone) => {
      const stepId = await owns(HALVED);
      let after: DiagramDocument | null = null;
      const shown = await whileFolding(
        () => showLinkedStepAs(stepId, 'folded', 'card'),
        () => {
          gone(stepId);
          after = state().diagram;
        }
      );
      expect(shown).toBe(false);
      expect(state().diagram).toBe(after);
      expect(state().diagramCaptures).toEqual({});
      expect(state().oristudioCpFoldRuns).toEqual({});
      expect(toasts.error).not.toHaveBeenCalled();
      expect(count()).toEqual([1, 0]);
    }
  );

  describe('Refresh all', () => {
    it('brings owned and linked steps up to date in one undo entry, the owned ones on one engine', async () => {
      const own = [await owns(HALVED), await owns(RAISED)];
      for (const stepId of own) await showLinkedStepAs(stepId, 'folded', 'card');
      const linked = await openInEdit(HALVED, 2);
      const steps = [...own, ...linked];
      const pictures = steps.map((stepId) => step(stepId).picture);
      outOfDate(...steps);
      const before = diagram();
      const started = engines.length;
      expect(await refreshAllDiagramSteps()).toBe(4);
      expect(steps.map(status)).toEqual(steps.map(() => 'current'));
      expect(steps.map((stepId) => step(stepId).picture)).toEqual(pictures);
      expect(count()).toEqual([started + 1, 0]);
      expect(state().diagramHistory.past.map((entry) => entry.label)).toEqual([
        'Refresh out-of-date steps',
      ]);
      state().undoDiagram();
      expect(diagram()).toBe(before);
    });

    it('waits for Edit, and ends with its engine, only for the linked steps', async () => {
      const [linked] = await openInEdit(HALVED, 1);
      const own = [await owns(HALVED), await owns(HALVED)];
      outOfDate(linked!, ...own);
      useLayoutStore.setState({ activeWorkspace: 'edit' });
      const running = refreshAllDiagramSteps();
      await vi.waitFor(() => expect(own.map(status)).toEqual(['current', 'current']));
      await vi.waitFor(() => expect(state().diagramRefreshAll).toEqual({ total: 3, done: 2 }));
      expect(status(linked!)).toBe('stale');
      // Nothing is held open while it waits.
      await vi.waitFor(() => expect(count()).toEqual([1, 0]));

      for (const listener of [...edit.lost]) listener({ engine: 'oristudio-cp' });
      expect(await running).toBe(2);
      expect(status(linked!)).toBe('stale');
      expect(state().diagramRefreshAll).toBeNull();
    });

    it('goes on with the owned steps when Edit’s engine goes while one of them folds', async () => {
      const [linked] = await openInEdit(HALVED, 1);
      const own = [await owns(HALVED), await owns(HALVED)];
      for (const stepId of own) await showLinkedStepAs(stepId, 'folded', 'card');
      outOfDate(linked!, ...own);
      const capture = state().captureDiagramStep;
      useWorkspaceStore.setState({
        captureDiagramStep: (...asked) => {
          for (const listener of [...edit.lost]) listener({ engine: 'oristudio-cp' });
          return capture(...asked);
        },
      });
      expect(await refreshAllDiagramSteps()).toBe(2);
      expect([linked!, ...own].map(status)).toEqual(['stale', 'current', 'current']);
      expect(InProcessWorker.running()).toBe(0);
    });

    it('folds an owned step after one that was linked, or given its own pattern back, meanwhile', async () => {
      await openInEdit(HALVED);
      const [first, relinked, last] = [await owns(HALVED), await owns(HALVED), await owns(HALVED)];
      const steps = [first, relinked, last];
      outOfDate(...steps);
      const was = diagram().steps;
      const [sheet] = sheetRegions(
        (await ensureCpSheetIndex(state().oristudioCpDocument!.document))!
      );
      const capture = state().captureDiagramStep;
      const linkThen = (then: () => void) =>
        useWorkspaceStore.setState({
          captureDiagramStep: async (...asked) => {
            useWorkspaceStore.setState({ captureDiagramStep: capture });
            const outcome = await capture(...asked);
            await linkDiagramStep(relinked, sheet!, 'folded');
            then();
            return outcome;
          },
        });

      linkThen(() => undefined);
      expect(await refreshAllDiagramSteps()).toBe(2);
      expect(source(relinked).pattern).toBeUndefined();
      expect(steps.map(status)).toEqual(['current', 'current', 'current']);

      // Linked, the run waits for Edit; both are owned again when it goes on.
      useWorkspaceStore.setState({
        diagram: { ...diagram(), steps: was },
        diagramHistory: { past: [], future: [] },
      });
      linkThen(() => useLayoutStore.setState({ activeWorkspace: 'edit' }));
      const running = refreshAllDiagramSteps();
      await vi.waitFor(() => expect(state().diagramRefreshAll?.done).toBe(1));
      await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
      useWorkspaceStore.setState({
        diagram: {
          ...diagram(),
          steps: diagram().steps.map((entry) =>
            entry.id === relinked ? was.find(({ id }) => id === relinked)! : entry
          ),
        },
      });
      useLayoutStore.setState({ activeWorkspace: 'diagram' });
      expect(await running).toBe(3);
      expect(source(relinked).pattern).toBeDefined();
      expect(steps.map(status)).toEqual(['current', 'current', 'current']);
      expect(toasts.error).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
    });

    it('does not wait for Edit over a step that was deleted meanwhile', async () => {
      const own = [await owns(HALVED), await owns(HALVED), await owns(HALVED)];
      outOfDate(...own);
      const capture = state().captureDiagramStep;
      useWorkspaceStore.setState({
        captureDiagramStep: async (...asked) => {
          const outcome = await capture(...asked);
          state().deleteDiagramSteps([own[1]!]);
          useLayoutStore.setState({ activeWorkspace: 'edit' });
          return outcome;
        },
      });
      expect(await refreshAllDiagramSteps()).toBe(2);
      expect([own[0]!, own[2]!].map(status)).toEqual(['current', 'current']);
    });

    it('goes on to the next step when the one it folds is deleted', async () => {
      const own = [await owns(HALVED), await owns(HALVED)];
      for (const stepId of own) await showLinkedStepAs(stepId, 'folded', 'card');
      outOfDate(...own);
      const refreshed = await whileFolding(refreshAllDiagramSteps, () => {
        instead.clear();
        state().deleteDiagramSteps([own[0]!]);
      });
      expect(refreshed).toBe(1);
      expect(status(own[1]!)).toBe('current');
      await vi.waitFor(() => expect(InProcessWorker.running()).toBe(0));
    });

    it('stops at the fold it is on, its engine closed and the rest left as they were', async () => {
      const own = [await owns(HALVED), await owns(HALVED)];
      for (const stepId of own) await showLinkedStepAs(stepId, 'folded', 'card');
      outOfDate(...own);
      const before = diagram();
      const started = engines.length;
      expect(await whileFolding(refreshAllDiagramSteps, stopRefreshAll)).toBe(0);
      expect(diagram()).toBe(before);
      expect(state().diagramRefreshAll).toBeNull();
      expect(count()).toEqual([started + 1, 0]);
      expect(toasts.error).not.toHaveBeenCalled();

      instead.clear();
      expect(await refreshAllDiagramSteps()).toBe(2);
      await vi.waitFor(() => expect(count()).toEqual([started + 2, 0]));
    });
  });
});
