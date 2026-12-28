// @vitest-environment jsdom
/**
 * A drawn pattern folded, with the real kernels: where the step before it left
 * the paper, in 3D, or going on with an enlarged run, each as a step linked
 * there comes out; and what is left when its fold is refused, stopped or lost.
 * Every fold is on an engine of the pattern's own, ended with it.
 */
import '../../layer-spread/captureWorker.testSupport';
import * as spreading from '../../layer-spread/prepareConnected';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorDraft } from '../../cp-editor/cpEditorGateway';
import { ensureCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  diagramPatternTarget,
  type DiagramPatternPlace,
} from '../../store/workspaceStore/diagramPatternStep';
import { restoreOristudioCpDocument } from '../../store/workspaceStore/oristudioCpRuntime';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import {
  HALVED,
  InProcessWorker,
  RAISED,
  sheetOf,
  WorkerErrorEvent,
  type Line,
} from '../capture/inProcessWorkers.testSupport';
import { loadCpDocument } from '../capture/loadedCpDocument';
import {
  linkDiagramStep,
  refreshDiagramStep,
  showLinkedStepAs,
} from '../capture/stepCaptureActions';
import { refreshKind } from '../capture/linkStatus';
import { linkStatusNow } from '../capture/useLinkStatus';
import {
  createTurn,
  DEFAULT_DEPTH_SPREAD,
  DEFAULT_LAYER_SPREAD,
  DEFAULT_SIMULATED_VIEW,
  editStepAnnotations,
  insertSteps,
  ownsPattern,
  stepById,
  stepsOf,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramOwnedCpSource,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import type { TurnKind } from '../../lib/steps/turn';
import { enlargeStep } from '../zoom/zoomFrames';
import { commitPattern } from './commitPattern';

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
const analytics = vi.hoisted(() => ({
  trackDiagramPictureCaptured: vi.fn(),
  trackDiagramPoseCarried: vi.fn(),
  trackDiagramFoldLinesDrawn: vi.fn(),
  trackDiagramStepShownAs: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

const { engines, instead } = InProcessWorker;
const state = () => useWorkspaceStore.getState();
const diagram = () => state().diagram!;
const live = new AbortController().signal;
const never = () => new Promise<never>(() => undefined);
const last = () => stepsOf(diagram()).at(-1)!;
const cpSourceOf = (step: DiagramStep) => step.source as DiagramCpSource;
const sourceOf = (stepId: string): DiagramOwnedCpSource => {
  const source = stepById(diagram(), stepId)?.source;
  if (!ownsPattern(source)) throw new Error(`${stepId} owns no pattern`);
  return source;
};

const [TOP, RIGHT, BOTTOM, LEFT]: Line[] = [
  [-200, -200, 200, -200, 'Black0'],
  [200, -200, 200, 200, 'Black0'],
  [200, 200, -200, 200, 'Black0'],
  [-200, 200, -200, -200, 'Black0'],
];
const SIDES: Line[] = [
  [200, -200, 200, 0, 'Black0'],
  [200, 0, 200, 200, 'Black0'],
  [-200, 200, -200, 0, 'Black0'],
  [-200, 0, -200, -200, 'Black0'],
];
const BLANK = sheetOf([TOP!, RIGHT!, BOTTOM!, LEFT!]);
/** Folded in half the other way than `HALVED`. */
const ACROSS = sheetOf([TOP!, BOTTOM!, ...SIDES, [-200, 0, 200, 0, 'Blue2']]);
const ENDS = (...at: number[]): Line[] =>
  [-200, ...at, 200].flatMap((x, index, all): Line[] =>
    index === 0
      ? []
      : [
          [all[index - 1]!, -200, x, -200, 'Black0'],
          [x, 200, all[index - 1]!, 200, 'Black0'],
        ]
  );
const SMALL = [TOP!, RIGHT!, BOTTOM!, LEFT!].map(([ax, ay, bx, by, color]): Line => [
  ax / 2,
  ay / 2,
  bx / 2,
  by / 2,
  color,
]);
/** Two creases that cross with no vertex there: nothing for the check to find, and nothing to fold. */
const CROSSED = sheetOf([
  ...ENDS(0),
  ...SIDES,
  [0, -200, 0, 200, 'Blue2'],
  [-200, 0, 200, 0, 'Red1'],
]);
/** Rolled up over a strip too narrow for it: every vertex is right, and no order of the layers is. */
const ROLLED = sheetOf([
  ...ENDS(-40, 40),
  RIGHT!,
  LEFT!,
  [-40, -200, -40, 200, 'Blue2'],
  [40, -200, 40, 200, 'Blue2'],
]);

describe.skipIf(!wasmAvailable)('a drawn pattern, folded', () => {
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
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A pattern as the editor hands it over: read from the kernel it is drawn on. */
  async function draw(pattern: OristudioCpDocumentSnapshot): Promise<CpEditorDraft> {
    const { document, sheets } = await loadCpDocument(kernel, pattern);
    return { document, sheets, from: 'start', changed: true, withKernel: (work) => work(kernel) };
  }
  const commit = async (
    pattern: OristudioCpDocumentSnapshot,
    place: DiagramPatternPlace = { kind: 'end' },
    signal: AbortSignal = live,
    as?: 'crease-pattern'
  ) => commitPattern(await draw(pattern), signal, diagramPatternTarget(state(), place), as);
  /** The step `pattern` lands as, at the end. */
  async function landed(pattern: OristudioCpDocumentSnapshot): Promise<DiagramStep> {
    expect(await commit(pattern)).toEqual({ status: 'committed' });
    expect(linkStatusNow(last())).toBe('current');
    expect(InProcessWorker.running()).toBe(0);
    return last();
  }
  /** The step `pattern` is linked as at the end, open in Edit. */
  async function link(pattern: OristudioCpDocumentSnapshot): Promise<DiagramStep> {
    edit.kernel = kernel;
    const open = await restoreOristudioCpDocument(pattern, null as never);
    useWorkspaceStore.setState({
      oristudioCpDocument: open,
      diagramSelectedStepId: null,
      diagramSelectedStepIds: [],
    });
    const [sheet] = sheetRegions((await ensureCpSheetIndex(open.document))!);
    const stepId = state().addDiagramStep()!;
    expect(await linkDiagramStep(stepId, sheet!, 'folded')).toBe(true);
    return last();
  }
  /** The same, the diagram and Edit as they were after. */
  async function linked(pattern: OristudioCpDocumentSnapshot): Promise<DiagramStep> {
    const before = {
      diagram: state().diagram,
      diagramHistory: state().diagramHistory,
      oristudioCpDocument: state().oristudioCpDocument,
    };
    const made = await link(pattern);
    useWorkspaceStore.setState(before);
    edit.kernel = null;
    return made;
  }

  /** The last step shown as `render`, its picture taken again so. */
  async function posed(render: DiagramCpRender, capture = true): Promise<void> {
    const { id } = last();
    useWorkspaceStore.setState({
      diagram: {
        ...diagram(),
        steps: diagram().steps.map((entry) =>
          entry.id === id ? { ...entry, source: { ...sourceOf(id), render } } : entry
        ),
      } as DiagramDocument,
    });
    if (capture) expect(await refreshDiagramStep(id)).toBe(true);
  }
  const turned = (turn: TurnKind) =>
    useWorkspaceStore.setState({
      diagram: insertSteps(diagram(), [createTurn(turn)], diagram().steps.length),
    });

  it('is a square of paper when it is blank, first in a diagram', async () => {
    const blank = await landed(BLANK);
    expect(sourceOf(blank.id)).toMatchObject({
      held: 'middle',
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 0 },
    });
    expect(blank.picture?.kind).toBe('scene');
    expect(engines).toHaveLength(1);
    expect(state().diagramHistory.past.map((entry) => entry.label)).toEqual(['Draw pattern']);
    expect(analytics.trackDiagramPictureCaptured.mock.calls).toEqual([
      ['flat', 'ok', 'pattern_editor'],
    ]);
    expect(analytics.trackDiagramStepShownAs.mock.calls).toEqual([['folded', 'pattern_editor']]);
    // Nothing before it to carry a pose from, which is not worth counting.
    expect(analytics.trackDiagramPoseCarried).not.toHaveBeenCalled();
    expect(toasts.error).not.toHaveBeenCalled();
    expect(toasts.message).not.toHaveBeenCalled();
  });

  const BACK = { mode: 'folded-flat', side: 'back', rotationDeg: 90, foldCase: 1 } as const;
  const SPATIAL = {
    mode: 'folded-3d',
    camera: { yaw: 0.4, pitch: -0.7, zoom: 1.2 },
    side: 'front',
  } as const;
  /** What comes before; the pattern drawn after it; how it is shown. */
  const AFTER: Record<
    string,
    [before: () => Promise<unknown>, pattern: OristudioCpDocumentSnapshot, shown: object]
  > = {
    'a blank square': [() => landed(BLANK), HALVED, { mode: 'folded-flat' }],
    'a flat fold on its back, turned': [
      async () => {
        await landed(HALVED);
        await posed(BACK);
      },
      HALVED,
      { mode: 'folded-flat', side: 'back', rotationDeg: 90 },
    ],
    'a flat fold with its layers spread its own way': [
      async () => {
        await landed(HALVED);
        await posed({ ...BACK, side: 'front', spread: DEFAULT_DEPTH_SPREAD });
      },
      ACROSS,
      { mode: 'folded-flat', spread: DEFAULT_DEPTH_SPREAD },
    ],
    'a flat fold, the paper unfolded again': [
      async () => {
        await landed(HALVED);
        await posed(BACK);
      },
      BLANK,
      { mode: 'folded-flat' },
    ],
    'Turn over': [
      async () => {
        await landed(HALVED);
        turned({ kind: 'turn-over', axis: 'vertical' });
      },
      HALVED,
      { mode: 'folded-flat', side: 'back', rotationDeg: 0 },
    ],
    Rotate: [
      async () => {
        await landed(HALVED);
        turned({ kind: 'rotate', rotate: { direction: 'cw', amount: 'quarter' } });
      },
      HALVED,
      { mode: 'folded-flat', side: 'front', rotationDeg: 90 },
    ],
    'a 3D fold': [
      async () => {
        await landed(RAISED);
        await posed(SPATIAL);
      },
      RAISED,
      { mode: 'folded-3d' },
    ],
    'a 3D fold, flat now': [() => landed(RAISED), HALVED, { mode: 'folded-flat' }],
    'a step simulated part way': [
      async () => {
        await landed(HALVED);
        await posed(
          { mode: 'simulated', foldPercent: 40, view: { yaw: 1, pitch: -1, zoom: 2 } },
          false
        );
      },
      HALVED,
      { mode: 'folded-flat' },
    ],
    'a crease pattern': [
      async () => {
        await landed(HALVED);
        await posed({ mode: 'crease-pattern', rotationDeg: 90 });
      },
      ACROSS,
      { mode: 'folded-flat' },
    ],
  };
  it.each(Object.entries(AFTER))(
    'comes out as a step linked there does, after %s',
    async (_before, [before, pattern, shown]) => {
      await before();
      const link = await linked(pattern);
      vi.clearAllMocks();
      const started = engines.length;
      const own = await landed(pattern);
      const { render, held } = cpSourceOf(own);
      expect(render).toMatchObject(shown);
      expect({ render, held, picture: own.picture }).toEqual({
        render: cpSourceOf(link).render,
        held: cpSourceOf(link).held,
        picture: link.picture,
      });
      expect(engines.length - started).toBe(1);
      expect(toasts.error).not.toHaveBeenCalled();
    }
  );

  it('asks about the folds it makes until its author has said whether they want them', async () => {
    const blank = await landed(BLANK);
    await posed({ mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 });
    expect(state().diagramFoldLineQuestion).toBeNull();
    await landed(HALVED);
    expect(state().diagramFoldLineQuestion).toBe(blank.id);
    expect(stepById(diagram(), blank.id)!.annotations).toEqual([]);
    expect(analytics.trackDiagramFoldLinesDrawn).not.toHaveBeenCalled();
  });

  it('puts the folds it makes on the step before it, in the same undo step, and counts them', async () => {
    useSettingsStore.setState({ diagramAutoFoldLines: true });
    const blank = await landed(BLANK);
    await posed({ mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 });
    const drawn = analytics.trackDiagramFoldLinesDrawn;
    expect(drawn).not.toHaveBeenCalled();
    const past = state().diagramHistory.past.length;
    const half = await landed(HALVED);
    const marks = () =>
      (stepById(diagram(), blank.id)!.annotations as KnownDiagramAnnotation[]).map(
        ({ kind, imported }) => [kind, imported]
      );
    expect(marks()).toEqual([['valley-line', 'untouched']]);
    expect(half.annotations).toEqual([]);
    expect(drawn.mock.calls).toEqual([['pattern_editor', 1]]);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().undoDiagram()).toBe(true);
    expect(marks()).toEqual([]);
  });

  it('puts none there while it is shown as its crease pattern, which draws its folds', async () => {
    useSettingsStore.setState({ diagramAutoFoldLines: true });
    const blank = await landed(BLANK);
    const kinds = () =>
      (stepById(diagram(), blank.id)!.annotations as KnownDiagramAnnotation[]).map(
        ({ kind }) => kind
      );
    expect(await commit(HALVED, { kind: 'end' }, live, 'crease-pattern')).toEqual({
      status: 'committed',
    });
    expect(kinds()).toEqual([]);
    expect(await showLinkedStepAs(last().id, 'folded', 'card')).toBe(true);
    expect(kinds()).toEqual(['valley-line']);
  });

  /** Show the last step enlarged, from an area on the step `whole`. */
  function enlargeLast(whole: string): void {
    const area = {
      id: 'area',
      kind: 'zoom' as const,
      from: [0.4, 0.4] as [number, number],
      to: [0.4, 0.4] as [number, number],
      radius: 0.2,
    };
    const drawn = editStepAnnotations(diagram(), whole, () => [area]);
    const { document } = enlargeStep(drawn, last().id, drawn.assets);
    useWorkspaceStore.setState({ diagram: document });
    expect(last().zoom?.frame).toBeDefined();
  }

  it('goes on with an enlarged run in its turn, its frame where a linked step’s is', async () => {
    const { id: whole } = await landed(HALVED);
    await posed({ ...BACK, side: 'front' });
    await landed(HALVED);
    enlargeLast(whole);

    const link = await linked(ACROSS);
    const own = await landed(ACROSS);
    expect(cpSourceOf(own).render).toMatchObject({ mode: 'folded-flat', rotationDeg: 90 });
    expect(cpSourceOf(own).render).toEqual(cpSourceOf(link).render);
    expect(own.zoom?.frame).toBeDefined();
    expect(own.zoom).toEqual(link.zoom);
    expect(own.picture).toEqual(link.picture);
  });

  it('holds the face an enlarged run holds, picked on its sheet in Edit or for one step alone', async () => {
    const { source } = await link(HALVED);
    const { scope, fingerprint } = source as DiagramCpSource;
    // The half the middle of the paper is not held by.
    const at = { x: 100, y: 200 };
    const spot = { region: scope.region, fingerprint, at };
    useWorkspaceStore.setState({ oristudioCpHeldSpots: [{ kind: 'spot', spot }] });
    const { id: whole } = last();
    expect(await refreshDiagramStep(whole)).toBe(true);
    expect(cpSourceOf(last()).held).toEqual({ at: [at.x, at.y] });
    await link(HALVED);
    enlargeLast(whole);

    const like = await linked(HALVED);
    const own = await landed(HALVED);
    expect(cpSourceOf(own).render).toEqual(cpSourceOf(like).render);
    expect(own.picture).toEqual(like.picture);
    expect(own.zoom).toEqual(like.zoom);
    // Its own to hold: its pattern has no spot of Edit's to follow.
    expect(cpSourceOf(own).held).toEqual({ at: [at.x, at.y], own: true });
    // And the next of the run goes on from that.
    const next = await landed(HALVED);
    expect(cpSourceOf(next).held).toEqual(cpSourceOf(own).held);
    expect(next.picture).toEqual(own.picture);
  });

  it('counts how its pose was carried, by the way it came', async () => {
    await landed(HALVED);
    vi.clearAllMocks();
    await landed(HALVED);
    expect(analytics.trackDiagramPoseCarried.mock.calls).toEqual([
      ['pattern_editor', 'carried', 1],
    ]);
    vi.clearAllMocks();
    await commit(HALVED, undefined, live, 'crease-pattern');
    expect(analytics.trackDiagramPoseCarried).not.toHaveBeenCalled();
  });

  it('shows a step’s next pattern as the step is shown now, posed as it is', async () => {
    const { id } = await landed(HALVED);
    await posed(BACK);
    const before = stepById(diagram(), id)!;
    vi.clearAllMocks();
    const started = engines.length;
    expect(await commit(ACROSS, { kind: 'step', stepId: id })).toEqual({ status: 'committed' });
    expect(sourceOf(id).render).toEqual(BACK);
    expect(stepById(diagram(), id)!.picture).not.toEqual(before.picture);
    expect(linkStatusNow(last())).toBe('current');
    expect([engines.length - started, InProcessWorker.running()]).toEqual([1, 0]);
    // Its own pose, never one carried from the step before.
    expect(analytics.trackDiagramPoseCarried).not.toHaveBeenCalled();
  });

  it('waits for a picture the step is being given, and shows its next pattern that way', async () => {
    const { id } = await landed(HALVED);
    await posed({ mode: 'crease-pattern', rotationDeg: 0 });
    const place = { kind: 'step', stepId: id } as const;
    let go = (): void => undefined;
    instead.set('foldFigure', () => new Promise<never>((_, refuse) => (go = refuse)));
    const shown = showLinkedStepAs(id, 'folded', 'card');
    await vi.waitFor(() => expect(engines.at(-1)?.calls).toContain('foldFigure'));

    // A Stop ends the wait, and only that.
    const stop = new AbortController();
    const given = commit(ACROSS, place, stop.signal);
    stop.abort();
    expect(await given).toEqual({ status: 'stopped' });
    expect(Object.keys(state().diagramCaptures)).toEqual([id]);
    go();
    expect(await shown).toBe(false);

    instead.clear();
    const again = showLinkedStepAs(id, 'folded', 'card');
    expect(Object.keys(state().diagramCaptures)).toEqual([id]);
    expect(await commit(ACROSS, place)).toEqual({ status: 'committed' });
    expect(await again).toBe(true);
    expect(sourceOf(id).render).toMatchObject({ mode: 'folded-flat' });
    expect(linkStatusNow(last())).toBe('current');
    expect(
      state()
        .diagramHistory.past.slice(-2)
        .map((entry) => entry.label)
    ).toEqual(['Show as Folded', 'Edit pattern']);
  });

  it('spreads the layers of a step in 3D whose next pattern folds flat, as steps start', async () => {
    const { id } = await landed(RAISED);
    expect(sourceOf(id).render.mode).toBe('folded-3d');
    expect(await commit(HALVED, { kind: 'step', stepId: id })).toEqual({ status: 'committed' });
    expect(sourceOf(id).render).toMatchObject({
      mode: 'folded-flat',
      spread: DEFAULT_LAYER_SPREAD,
    });
  });

  it.each<[string, DiagramCpRender]>([
    ['simulated part way', { mode: 'simulated', foldPercent: 40, view: DEFAULT_SIMULATED_VIEW }],
    ['kept as a saved Defox view', { mode: 'defox', snapshot: '{}' }],
  ])(
    'gives a step %s its next pattern with its picture as it was, to be posed again',
    async (_how, render) => {
      const { id } = await landed(HALVED);
      await posed(render, false);
      const mark = { id: 'mark', kind: 'label', from: [0.5, 0.5], to: [0.5, 0.5], text: 'A' };
      useWorkspaceStore.setState({
        diagram: editStepAnnotations(diagram(), id, () => [mark as KnownDiagramAnnotation]),
        diagramHistory: { past: [], future: [] },
      });
      const { source, ...before } = stepById(diagram(), id)!;
      const place = { kind: 'step', stepId: id } as const;
      vi.clearAllMocks();
      InProcessWorker.reset();
      expect(await commit(HALVED, place)).toEqual({ status: 'unchanged' });
      expect(toasts.message).not.toHaveBeenCalled();

      expect(await commit(ACROSS, place)).toEqual({ status: 'committed' });
      const { source: now, ...after } = stepById(diagram(), id)!;
      expect(after).toEqual({ ...before, revision: before.revision + 1 });
      expect(after.picture).toBe(before.picture);
      expect(sourceOf(id)).toMatchObject({ render, held: 'middle' });
      expect(sourceOf(id).pattern).not.toBe((source as DiagramOwnedCpSource).pattern);
      expect(Object.keys(diagram().assets)).toEqual([sourceOf(id).pattern]);
      const status = linkStatusNow({ ...after, source: now })!;
      expect([status, refreshKind(last(), status, diagram().style)]).toEqual(['stale', 'pose']);
      expect(state().diagramHistory.past.map((entry) => entry.label)).toEqual(['Edit pattern']);
      // Nothing was folded or drawn.
      expect(engines).toHaveLength(0);
      expect(analytics.trackDiagramPictureCaptured).not.toHaveBeenCalled();

      const [[words, { action }]] = toasts.message.mock.calls;
      expect(words).toMatch(/still shows its old pattern/);
      expect(action.label).toBe('Pose Again');
      useWorkspaceStore.setState({ diagramSelectedStepId: null, diagramSelectedStepIds: [] });
      action.onClick();
      expect(state()).toMatchObject({ diagramDetail: 'pose', diagramSelectedStepId: id });

      // The lines its picture shows again: there is nothing to pose.
      vi.clearAllMocks();
      expect(await commit(HALVED, place)).toEqual({ status: 'committed' });
      expect(linkStatusNow(last())).toBe('current');
      expect(toasts.message).not.toHaveBeenCalled();
    }
  );

  it('leaves behind the layer order of a step simulated part way too', async () => {
    const { id } = await landed(HALVED);
    await posed({ mode: 'simulated', foldPercent: 40, view: DEFAULT_SIMULATED_VIEW }, false);
    const steps = [{ ...last(), source: { ...sourceOf(id), layerOrder: '{}' } }];
    useWorkspaceStore.setState({ diagram: { ...diagram(), steps } });
    vi.clearAllMocks();
    await commit(ACROSS, { kind: 'step', stepId: id });
    expect(sourceOf(id)).not.toHaveProperty('layerOrder');
    expect(toasts.message.mock.calls.map(([words]) => words)).toEqual([
      expect.stringMatching(/still shows its old pattern/),
      expect.stringMatching(/for its old pattern/),
    ]);
  });

  it.each<[string, DiagramCpRender]>([
    ['folded', { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 }],
    ['simulated part way', { mode: 'simulated', foldPercent: 40, view: DEFAULT_SIMULATED_VIEW }],
    ['as its crease pattern', { mode: 'crease-pattern', rotationDeg: 0 }],
  ])('holds the face picked for a step %s while its paper has it', async (_how, render) => {
    const { id } = await landed(HALVED);
    await posed(render, false);
    const held = { at: [350, 350], own: true } as const;
    const holding = { ...diagram(), steps: [{ ...last(), source: { ...sourceOf(id), held } }] };
    const holds = async (pattern: OristudioCpDocumentSnapshot) => {
      useWorkspaceStore.setState({ diagram: holding });
      expect(await commit(pattern, { kind: 'step', stepId: id })).toEqual({ status: 'committed' });
      return sourceOf(id).held;
    };
    expect(await holds(ACROSS)).toEqual(held);
    // On smaller paper, and past the slanted side of a triangle: the middle, as the kernel does.
    expect(await holds(sheetOf(SMALL))).toBe('middle');
    expect(await holds(sheetOf([TOP!, LEFT!, [200, -200, -200, 200, 'Black0']]))).toBe('middle');
  });

  it('lands see-through, and says so, when its layers have no order', async () => {
    await landed(ROLLED);
    expect(last().picture?.kind).toBe('fixed');
    expect(toasts.message.mock.calls).toEqual([
      ['Its layers couldn’t be put in order, so the step shows the folded paper see-through.'],
    ]);
    expect(analytics.trackDiagramPictureCaptured.mock.calls).toEqual([
      ['flat', 'no_layer_order', 'pattern_editor'],
    ]);
  });

  it('lands unspread, and says so, when its layers could not be spread', async () => {
    vi.spyOn(spreading, 'prepareConnected').mockImplementation(() => {
      const promise = Promise.reject(new Error('Out of time'));
      promise.catch(() => undefined);
      return { promise, release: () => undefined };
    });
    await landed(HALVED);
    expect(toasts.message.mock.calls).toEqual([
      [expect.stringMatching(/Its layers couldn’t be spread by Default/)],
    ]);
  });

  describe('when its fold does not come out', () => {
    /** Two steps, nothing to undo, and a pattern open in Edit that no fold here may touch. */
    const EDIT = {} as NonNullable<ReturnType<typeof state>['oristudioCpDocument']>;
    let before: DiagramDocument;
    beforeEach(async () => {
      await landed(HALVED);
      before = diagram();
      useWorkspaceStore.setState({
        oristudioCpDocument: EDIT,
        diagramHistory: { past: [], future: [] },
      });
      InProcessWorker.reset();
      vi.clearAllMocks();
    });
    const left = () => ({
      same: diagram() === before && state().oristudioCpDocument === EDIT,
      undo: state().diagramHistory.past.length,
      folding: Object.keys(state().oristudioCpFoldRuns).length,
      engines: [engines.length, InProcessWorker.running()],
    });
    const nothing = (started: number) => ({
      same: true,
      undo: 0,
      folding: 0,
      engines: [started, 0],
    });

    it('says a pattern the check passes does not fold, which its crease pattern need not', async () => {
      expect(await commit(CROSSED)).toEqual({
        status: 'failed',
        title: 'This pattern doesn’t fold',
        detail: expect.stringMatching(/Creases that cross without a vertex/),
      });
      expect(left()).toEqual(nothing(1));
      expect(await commit(CROSSED, undefined, live, 'crease-pattern')).toEqual({
        status: 'committed',
      });
      expect(sourceOf(last().id).render).toEqual({ mode: 'crease-pattern', rotationDeg: 0 });
      expect(state().diagramHistory.past).toHaveLength(1);
      expect(engines).toHaveLength(1);
      expect(analytics.trackDiagramPictureCaptured.mock.calls).toEqual([
        ['flat', 'failed', 'pattern_editor'],
        ['crease_pattern', 'ok', 'pattern_editor'],
      ]);
      expect(analytics.trackDiagramStepShownAs.mock.calls).toEqual([
        ['crease_pattern', 'pattern_editor'],
      ]);
      // What it could not do is said where it was asked, not in a toast.
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it('says it of an empty step’s in the words of its button', async () => {
      const place = { kind: 'fill', stepId: state().addDiagramStep()! } as const;
      InProcessWorker.offline = true;
      expect(await commit(ACROSS, place)).toMatchObject({
        status: 'failed',
        title: 'Couldn’t apply this pattern',
      });
      expect(await commit(CROSSED, place, live, 'crease-pattern')).toEqual({ status: 'committed' });
      expect(sourceOf(place.stepId).render).toEqual({ mode: 'crease-pattern', rotationDeg: 0 });
    });

    it('offers a step that is edited, which has one button, as its crease pattern', async () => {
      const place = { kind: 'step', stepId: last().id } as const;
      expect(await commit(CROSSED, place)).toEqual({
        status: 'failed',
        title: 'This pattern doesn’t fold',
        detail: expect.stringMatching(/Creases that cross without a vertex/),
        instead: 'Apply as crease pattern',
      });
      expect(left()).toEqual(nothing(1));
      expect(await commit(CROSSED, place, live, 'crease-pattern')).toEqual({ status: 'committed' });
      expect(sourceOf(place.stepId).render).toMatchObject({ mode: 'crease-pattern' });
      expect(analytics.trackDiagramStepShownAs.mock.calls).toEqual([
        ['crease_pattern', 'pattern_editor'],
      ]);
    });

    it('says why a pattern does not fold in 3D', async () => {
      const raised = sheetOf([
        ...ENDS(0),
        ...SIDES,
        [0, -200, 0, 200, 'Blue2', 90],
        [-200, 0, 200, 0, 'Red1', 90],
      ]);
      expect(await commit(raised)).toEqual({
        status: 'refused',
        title: 'This pattern doesn’t fold',
        detail: expect.stringMatching(/Creases that cross without a vertex/),
      });
      expect(left()).toEqual(nothing(1));
    });

    it('is let go of in the middle of a fold, and folds when asked again', async () => {
      instead.set('foldFigure', never);
      const stop = new AbortController();
      const pressed = commit(ACROSS, undefined, stop.signal);
      await vi.waitFor(() => expect(engines[0]?.calls).toContain('foldFigure'));
      // The window shows it; the app's own "Folding…" does not come up behind it.
      expect(state().oristudioCpFoldRuns).toEqual({});
      stop.abort();
      expect(await pressed).toEqual({ status: 'stopped' });
      expect(left()).toEqual(nothing(1));
      expect(toasts.error).not.toHaveBeenCalled();

      instead.clear();
      expect(await commit(ACROSS)).toEqual({ status: 'committed' });
      expect([engines.length, InProcessWorker.running()]).toEqual([2, 0]);
      expect(state().diagramHistory.past).toHaveLength(1);
    });

    it('fails when its engine dies, and folds on another when asked again', async () => {
      instead.set('foldFigure', never);
      const pressed = commit(ACROSS);
      await vi.waitFor(() => expect(engines[0]?.calls).toContain('foldFigure'));
      engines[0]!.crash();
      expect(await pressed).toMatchObject({
        status: 'failed',
        title: 'Couldn’t add this step',
      });
      expect(left()).toEqual(nothing(1));

      instead.clear();
      expect(await commit(ACROSS)).toEqual({ status: 'committed' });
      expect([engines.length, InProcessWorker.running()]).toEqual([2, 0]);
    });

    it('fails when no engine starts', async () => {
      InProcessWorker.offline = true;
      expect(await commit(ACROSS)).toMatchObject({ status: 'failed' });
      expect(left()).toMatchObject({ same: true, undo: 0, folding: 0 });
      expect(InProcessWorker.running()).toBe(0);
    });
  });
});
