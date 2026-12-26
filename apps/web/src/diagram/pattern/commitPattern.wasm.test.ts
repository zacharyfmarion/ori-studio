/**
 * A drawn pattern landed through the store with the real kernel, as the editor
 * lands one: the four places, what stops it, and one undo. Shown as its crease
 * pattern throughout; folded, in `commitPatternFolded.wasm.test.ts`. Edit's
 * engine does not exist here, so a commit that asked it anything would fail.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorDraft } from '../../cp-editor/cpEditorGateway';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
} from '../../engine/oristudioCpTypes';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  diagramPatternTarget,
  type DiagramPatternPlace,
  type DiagramPatternTarget,
} from '../../store/workspaceStore/diagramPatternStep';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import { ownedPatternStatus } from '../capture/linkStatus';
import { loadCpDocument } from '../capture/loadedCpDocument';
import {
  createDiagram,
  createStep,
  createTurn,
  editStepAnnotations,
  insertSteps,
  ownsPattern,
  removeSteps,
  setStepText,
  stepById,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramOwnedCpSource,
  type DiagramStep,
} from '../document/diagramDocument';
import { readDiagram, writeDiagram } from '../document/diagramFile';
import { cpStep } from '../document/diagramSteps.fixtures';
import { storedScene } from '../pictures/storedScene';
import { enlargeStep } from '../zoom/zoomFrames';
import { commitPattern } from './commitPattern';

const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const analytics = vi.hoisted(() => ({
  trackDiagramStepAdded: vi.fn(),
  trackDiagramPictureCaptured: vi.fn(),
  trackDiagramStepShownAs: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

const initialState = useWorkspaceStore.getInitialState();
const state = () => useWorkspaceStore.getState();
const diagram = () => state().diagram!;
const ids = () => diagram().steps.map((entry) => entry.id);
const live = new AbortController().signal;

/** The starter square, `lines` added to it as `[ax, ay, bx, by, color]`. */
function square(lines: [number, number, number, number, string][] = []) {
  const document = createStarterOristudioCpDocument();
  const [edge] = document.crease_pattern.line_segments;
  document.crease_pattern.line_segments.push(
    ...lines.map(([ax, ay, bx, by, color]) => ({
      ...edge!,
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
      color,
    }))
  );
  return document;
}
const VALLEY = () => square([[-200, -200, 200, 200, 'Blue2']]);
const MOUNTAIN = () => square([[-200, -200, 200, 200, 'Red1']]);
/** Valleys both ways, which meet in the middle: a foldability error. */
const BOTH_WAYS = () =>
  square([
    [-200, -200, 0, 0, 'Blue2'],
    [0, 0, 200, 200, 'Blue2'],
    [-200, 200, 0, 0, 'Blue2'],
    [0, 0, 200, -200, 'Blue2'],
  ]);

/** The pattern open in Edit: another's work, which no commit may touch. */
const EDIT = {
  handle: 1,
  document: square(),
  geometry: null,
} as unknown as OristudioCpDocumentState;

function given(...steps: DiagramEntry[]): void {
  const document = createDiagram({ title: 'Drawn', newId: () => 'diagram-1' });
  useWorkspaceStore.setState({
    diagram: steps.length > 0 ? insertSteps(document, steps, 0) : null,
    diagramHistory: { past: [], future: [] },
  });
}

function select(stepId: string | null): void {
  useWorkspaceStore.setState({
    diagramSelectedStepId: stepId,
    diagramSelectedStepIds: stepId === null ? [] : [stepId],
  });
}

const empty = (id: string, text = ''): DiagramStep => ({ ...createStep(() => id), text });
const sourceOf = (stepId: string): DiagramOwnedCpSource => {
  const source = stepById(diagram(), stepId)?.source;
  if (!ownsPattern(source)) throw new Error(`${stepId} owns no pattern`);
  return source;
};
const statusOf = (stepId: string) => ownedPatternStatus(sourceOf(stepId), diagram().assets);

describe.skipIf(!wasmAvailable)('a drawn pattern landed in the diagram', () => {
  let kernel: OristudioCpWorkerApi;

  beforeAll(async () => {
    const { cpKernel } = await import('../dataset/datasetKernel');
    kernel = cpKernel();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    useWorkspaceStore.setState(initialState, true);
    useWorkspaceStore.setState({ oristudioCpDocument: EDIT, oristudioCpRevision: 7 });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A pattern as the editor hands it over: read from the kernel it is drawn on. */
  async function draw(pattern: OristudioCpDocumentSnapshot): Promise<CpEditorDraft> {
    const { document, sheets } = await loadCpDocument(kernel, pattern);
    return { document, sheets, from: 'start', changed: true, withKernel: (work) => work(kernel) };
  }
  const land = async (
    pattern: OristudioCpDocumentSnapshot,
    place?: DiagramPatternPlace,
    target: DiagramPatternTarget = diagramPatternTarget(state(), place)
  ) => commitPattern(await draw(pattern), live, target, 'crease-pattern');

  it('lands at the end of a diagram with nothing selected, making the diagram if there is none', async () => {
    given();
    select(null);
    expect(await land(VALLEY())).toEqual({ status: 'committed' });
    expect(ids()).toHaveLength(1);
    const [first] = ids();
    expect(state().diagramSelectedStepId).toBe(first);
    expect(stepById(diagram(), first!)!.picture).not.toBeNull();
    expect(sourceOf(first!).render).toEqual({ mode: 'crease-pattern', rotationDeg: 0 });
    expect(sourceOf(first!).held).toBe('middle');
    expect(statusOf(first!)).toBe('current');

    select(null);
    await land(MOUNTAIN());
    expect(ids()[0]).toBe(first);
    expect(ids()).toHaveLength(2);
  });

  it('lands with foldability errors, and is edited with them', async () => {
    given();
    select(null);
    expect(await land(BOTH_WAYS())).toEqual({ status: 'committed' });
    const [stepId] = ids();
    expect(stepById(diagram(), stepId!)!.picture?.kind).toBe('scene');
    expect(sourceOf(stepId!).render).toEqual({ mode: 'crease-pattern', rotationDeg: 0 });
    expect(statusOf(stepId!)).toBe('current');

    const { pattern } = sourceOf(stepId!);
    const more = BOTH_WAYS();
    more.crease_pattern.line_segments.pop();
    const target = diagramPatternTarget(state(), { kind: 'step', stepId: stepId! });
    expect(await commitPattern(await draw(more), live, target)).toEqual({ status: 'committed' });
    expect(sourceOf(stepId!).pattern).not.toBe(pattern);
    expect(sourceOf(stepId!).render).toEqual({ mode: 'crease-pattern', rotationDeg: 0 });
    expect(statusOf(stepId!)).toBe('current');
  });

  it('lands after the selected entry, a turn too', async () => {
    given(
      cpStep('step-a'),
      createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'turn-a'),
      cpStep('step-b')
    );
    select('step-a');
    await land(VALLEY());
    expect(ids()).toEqual(['step-a', expect.any(String), 'turn-a', 'step-b']);
    select('turn-a');
    await land(MOUNTAIN());
    expect(ids().indexOf('turn-a')).toBe(2);
    expect(statusOf(ids()[3]!)).toBe('current');
    expect(ids()[4]).toBe('step-b');
  });

  it('fills the selected step when it is empty, which keeps its instruction', async () => {
    given(cpStep('step-a'), empty('step-e', 'Fold in half'), cpStep('step-b'));
    select('step-e');
    expect(await land(VALLEY())).toEqual({ status: 'committed' });
    expect(ids()).toEqual(['step-a', 'step-e', 'step-b']);
    expect(stepById(diagram(), 'step-e')!.text).toBe('Fold in half');
    expect(statusOf('step-e')).toBe('current');
  });

  it('goes back into the step it came from, whose pose, instruction and marks stay', async () => {
    given(empty('step-e', 'Fold in half'), cpStep('step-b'));
    await land(VALLEY(), { kind: 'fill', stepId: 'step-e' });
    const mark = {
      id: 'mark',
      kind: 'label' as const,
      from: [0.5, 0.5] as [number, number],
      to: [0.5, 0.5] as [number, number],
      text: 'A',
    };
    const posed = { mode: 'crease-pattern' as const, rotationDeg: 90 };
    useWorkspaceStore.setState({
      diagram: editStepAnnotations(
        {
          ...diagram(),
          steps: diagram().steps.map((entry) =>
            entry.id === 'step-e'
              ? { ...entry, source: { ...sourceOf('step-e'), render: posed } }
              : entry
          ),
        } as DiagramDocument,
        'step-e',
        () => [mark]
      ),
    });
    const before = sourceOf('step-e');
    const later = stepById(diagram(), 'step-b');
    select('step-b');
    expect(await land(MOUNTAIN(), { kind: 'step', stepId: 'step-e' })).toEqual({
      status: 'committed',
    });
    const after = stepById(diagram(), 'step-e')!;
    expect(ids()).toEqual(['step-e', 'step-b']);
    expect(sourceOf('step-e').pattern).not.toBe(before.pattern);
    expect(sourceOf('step-e').render).toEqual(posed);
    expect(statusOf('step-e')).toBe('current');
    expect(after.text).toBe('Fold in half');
    expect(after.annotations.map((annotation) => annotation.id)).toEqual(['mark']);
    expect(stepById(diagram(), 'step-b')).toBe(later);
    expect(state().diagramSelectedStepId).toBe('step-b');
    // The pattern it had goes with it; only undo keeps it.
    expect(Object.keys(diagram().assets)).toEqual([sourceOf('step-e').pattern]);
  });

  it('is one undo step, pattern, step and picture, and one redo', async () => {
    given(cpStep('step-a'));
    select('step-a');
    const before = diagram();
    await land(VALLEY());
    const after = diagram();
    expect(state().diagramHistory.past).toHaveLength(1);
    state().undoDiagram();
    expect(diagram()).toBe(before);
    state().redoDiagram();
    expect(diagram()).toBe(after);
  });

  it('goes after an empty step filled meanwhile, and at the end when its place is gone', async () => {
    given(empty('step-e'), cpStep('step-b'), cpStep('step-c'));
    select('step-e');
    const target = diagramPatternTarget(state());
    expect(target.place).toEqual({ kind: 'fill', stepId: 'step-e' });
    const filled = cpStep('step-e');
    useWorkspaceStore.setState({
      diagram: { ...diagram(), steps: [filled, ...diagram().steps.slice(1)] },
    });
    await land(VALLEY(), undefined, target);
    expect(ids()).toEqual(['step-e', expect.any(String), 'step-b', 'step-c']);
    expect(stepById(diagram(), 'step-e')).toBe(filled);

    const after = diagramPatternTarget(state(), { kind: 'after', stepId: 'step-b' });
    useWorkspaceStore.setState({ diagram: removeSteps(diagram(), ['step-b']) });
    await land(MOUNTAIN(), undefined, after);
    expect(ids().indexOf('step-c')).toBe(ids().length - 2);
  });

  it('is refused, and said why, when the step it came from is gone or shows Edit’s pattern now', async () => {
    given(empty('step-e'));
    await land(VALLEY(), { kind: 'fill', stepId: 'step-e' });
    const back = diagramPatternTarget(state(), { kind: 'step', stepId: 'step-e' });
    for (const now of [
      removeSteps(diagram(), ['step-e']),
      { ...diagram(), steps: [cpStep('step-e')] },
    ]) {
      useWorkspaceStore.setState({ diagram: now });
      expect(await land(MOUNTAIN(), undefined, back)).toEqual({
        status: 'refused',
        title: 'Couldn’t apply this pattern',
        detail: 'The step this pattern came from is gone, or shows something else now',
      });
      expect(diagram()).toBe(now);
    }
  });

  it('is refused by a step linked to Edit’s pattern while its picture was taken', async () => {
    given(empty('step-e'));
    await land(VALLEY(), { kind: 'fill', stepId: 'step-e' });
    const linked = { ...diagram(), steps: [cpStep('step-e')] };
    const draft = await draw(MOUNTAIN());
    const outcome = await commitPattern(
      {
        ...draft,
        withKernel: async (work) => {
          const result = await draft.withKernel(work);
          useWorkspaceStore.setState({ diagram: linked });
          return result;
        },
      },
      live,
      diagramPatternTarget(state(), { kind: 'step', stepId: 'step-e' })
    );
    expect(outcome).toMatchObject({
      status: 'refused',
      detail: expect.stringMatching(/gone, or shows something else/),
    });
    expect(diagram()).toBe(linked);
  });

  it('says a diagram that can’t take it from one it doesn’t change', async () => {
    given(cpStep('step-a'));
    await land(VALLEY());
    const owned = ids()[1]!;
    const back = diagramPatternTarget(state(), { kind: 'step', stepId: owned });
    const add = diagramPatternTarget(state());
    const before = diagram();
    const past = state().diagramHistory.past.length;
    // The very pattern it has: nothing to undo.
    expect(await land(VALLEY(), undefined, back)).toEqual({ status: 'unchanged' });

    for (const [patch, detail] of [
      [{ diagramReadOnly: true }, /read-only/],
      [{ diagramLoadId: state().diagramLoadId + 1 }, /Another project/],
    ] as const) {
      const was = state();
      useWorkspaceStore.setState(patch);
      for (const target of [back, add]) {
        const outcome = await land(VALLEY(), undefined, target);
        expect(outcome).toMatchObject({ status: 'refused', detail: expect.stringMatching(detail) });
      }
      useWorkspaceStore.setState({
        diagramReadOnly: was.diagramReadOnly,
        diagramLoadId: was.diagramLoadId,
      });
    }
    expect(diagram()).toBe(before);
    expect(state().diagramHistory.past).toHaveLength(past);
  });

  it('is refused by a project opened while its picture was taken', async () => {
    given(cpStep('step-a'));
    const draft = await draw(VALLEY());
    const before = diagram();
    const outcome = await commitPattern(
      {
        ...draft,
        withKernel: async (work) => {
          const result = await draft.withKernel(work);
          useWorkspaceStore.setState({ diagramLoadId: state().diagramLoadId + 1 });
          return result;
        },
      },
      live,
      diagramPatternTarget(state()),
      'crease-pattern'
    );
    expect(outcome).toMatchObject({
      status: 'refused',
      title: 'Couldn’t add this step',
      detail: expect.stringMatching(/Another project/),
    });
    expect(diagram()).toBe(before);
  });

  it('shares the asset of a step that has the very pattern, and lands beside it all the same', async () => {
    given();
    select(null);
    await land(VALLEY());
    await land(VALLEY());
    const [a, b] = ids();
    expect(b).toBeDefined();
    expect(sourceOf(b!).pattern).toBe(sourceOf(a!).pattern);
    expect(Object.keys(diagram().assets)).toHaveLength(1);
    // Edited, one of the two has a pattern of its own.
    const shared = sourceOf(a!);
    await land(MOUNTAIN(), { kind: 'step', stepId: b! });
    expect(sourceOf(a!)).toBe(shared);
    expect(Object.keys(diagram().assets)).toHaveLength(2);
    expect([statusOf(a!), statusOf(b!)]).toEqual(['current', 'current']);
  });

  it('is there, up to date, when the project is saved and opened again', async () => {
    given(cpStep('step-a'));
    await land(VALLEY());
    const stepId = ids()[1]!;
    const read = readDiagram(JSON.parse(JSON.stringify(writeDiagram(diagram()))))!.document;
    expect(stepById(read, stepId)).toEqual(stepById(diagram(), stepId));
    expect(read.assets).toEqual(diagram().assets);
    useWorkspaceStore.setState({ diagram: read });
    expect(statusOf(stepId)).toBe('current');
    // Opened again and applied as it is, nothing changes.
    expect(await land(VALLEY(), { kind: 'step', stepId })).toEqual({ status: 'unchanged' });
  });

  it.each([
    ['another pattern open there', EDIT],
    ['nothing open there', null],
  ])('leaves Edit’s pattern, revision and history alone, with %s', async (_which, open) => {
    given(empty('step-e'));
    const past = [...state().oristudioCpHistoryPast];
    useWorkspaceStore.setState({ oristudioCpDocument: open });
    await land(VALLEY(), { kind: 'fill', stepId: 'step-e' });
    await land(MOUNTAIN(), { kind: 'step', stepId: 'step-e' });
    expect(statusOf('step-e')).toBe('current');
    expect(state().oristudioCpDocument).toBe(open);
    expect(state().oristudioCpRevision).toBe(7);
    expect(state().oristudioCpHistoryPast).toEqual(past);
  });

  it('keeps an empty step enlarged that was, and enlarges a new one after an enlarged step, as a linked one', async () => {
    given();
    select(null);
    await land(VALLEY());
    await land(MOUNTAIN());
    const [first, second] = ids();
    const area = {
      id: 'area',
      kind: 'zoom' as const,
      from: [0.3, 0.3] as [number, number],
      to: [0.3, 0.3] as [number, number],
      radius: 0.15,
    };
    const drawn = editStepAnnotations(diagram(), first!, () => [area]);
    useWorkspaceStore.setState({ diagram: enlargeStep(drawn, second!, drawn.assets).document });
    const frame = stepById(diagram(), second!)!.zoom!.frame!;
    expect(frame).toBeDefined();

    select(second!);
    const seeded = state().addDiagramStep()!;
    await land(VALLEY());
    expect(ids()[2]).toBe(seeded);
    const filled = stepById(diagram(), seeded)!.zoom!.frame!;
    expect(filled.centre[0]).toBeCloseTo(frame.centre[0], 6);
    expect(filled.centre[1]).toBeCloseTo(frame.centre[1], 6);

    await land(MOUNTAIN());
    const added = stepById(diagram(), ids()[3]!)!;
    expect(added.zoom!.frame!.centre[0]).toBeCloseTo(frame.centre[0], 6);

    // After a run shown folded, a crease pattern starts whole.
    const folded = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } as const;
    useWorkspaceStore.setState({
      diagram: {
        ...diagram(),
        steps: diagram().steps.map((entry) => {
          const step = stepById(diagram(), entry.id);
          return step?.zoom && ownsPattern(step.source)
            ? { ...step, source: { ...step.source, render: folded } }
            : entry;
        }),
      },
    });
    await land(VALLEY());
    expect(ids()).toHaveLength(5);
    expect(stepById(diagram(), ids()[4]!)!.zoom?.frame).toBeUndefined();
  });

  it('is refused with no sheet, or two, or too large to keep, and fails on one that can’t be read', async () => {
    given(cpStep('step-a'));
    const before = diagram();
    const open = square();
    open.crease_pattern.line_segments.pop();
    expect(await land(open)).toEqual({
      status: 'refused',
      title: 'Couldn’t add this step',
      detail: 'No sheet of paper was found: the pattern needs a closed border',
    });
    const two = square([
      [300, 0, 400, 0, 'Black0'],
      [400, 0, 400, 100, 'Black0'],
      [400, 100, 300, 100, 'Black0'],
      [300, 100, 300, 0, 'Black0'],
    ]);
    expect(await land(two)).toMatchObject({
      status: 'refused',
      detail: 'A step shows one sheet of paper: delete the others',
    });
    const draft = await draw(VALLEY());
    const landed = (given: CpEditorDraft) =>
      commitPattern(given, live, diagramPatternTarget(state()), 'crease-pattern');
    const lines = draft.document.crease_pattern.line_segments;
    const holding = (segments: typeof lines): CpEditorDraft => ({
      ...draft,
      document: {
        ...draft.document,
        crease_pattern: { ...draft.document.crease_pattern, line_segments: segments },
      },
    });
    const large = holding(Array.from({ length: 80_000 }, () => lines[0]!));
    expect(await landed(large)).toMatchObject({
      status: 'refused',
      detail: expect.stringMatching(/takes 1\d(\.\d)? MB, and a step can take 8 MB/),
    });
    const lost = holding(lines.map((line) => ({ ...line, a: { x: NaN, y: 0 } })));
    expect(await landed(lost)).toMatchObject({
      status: 'failed',
      title: 'Couldn’t add this step',
    });
    expect(diagram()).toBe(before);
    expect(state().diagramHistory.past).toEqual([]);
  });

  it('lands nothing when it is stopped, or its engine fails, and frees what it loaded', async () => {
    given(cpStep('step-a'));
    const before = diagram();
    const draft = await draw(VALLEY());
    const freed = vi.spyOn(kernel, 'freeDocument');
    const stop = new AbortController();
    const stopping: CpEditorDraft = {
      ...draft,
      withKernel: async (work) => {
        const result = await draft.withKernel(work);
        stop.abort();
        return result;
      },
    };
    const target = diagramPatternTarget(state());
    expect(await commitPattern(stopping, stop.signal, target, 'crease-pattern')).toEqual({
      status: 'stopped',
    });
    expect(freed).toHaveBeenCalledOnce();
    const broken: CpEditorDraft = {
      ...draft,
      withKernel: async () => {
        throw new Error('The engine went away');
      },
    };
    expect(await commitPattern(broken, live, target, 'crease-pattern')).toEqual({
      status: 'failed',
      title: 'Couldn’t add this step',
      detail: 'The engine went away',
    });
    expect(diagram()).toBe(before);
  });

  it('frees the pattern it loaded when its sheets can’t be read', async () => {
    given(cpStep('step-a'));
    const draft = await draw(VALLEY());
    const loaded = vi.spyOn(kernel, 'loadDocument');
    const freed = vi.spyOn(kernel, 'freeDocument');
    vi.spyOn(kernel, 'sheetIndex').mockRejectedValueOnce(new Error('No index'));
    const target = diagramPatternTarget(state());
    expect(await commitPattern(draft, live, target, 'crease-pattern')).toMatchObject({
      status: 'failed',
    });
    expect(freed.mock.calls).toEqual([[await loaded.mock.results[0]!.value]]);
  });

  it('leaves the layer order of the pattern it replaces behind, and says so', async () => {
    given(empty('step-e'));
    await land(VALLEY(), { kind: 'fill', stepId: 'step-e' });
    const source = { ...sourceOf('step-e'), layerOrder: '{}' };
    useWorkspaceStore.setState({
      diagram: { ...diagram(), steps: [{ ...stepById(diagram(), 'step-e')!, source }] },
    });
    // The pattern as it was: the order is still its own.
    expect(await land(VALLEY(), { kind: 'step', stepId: 'step-e' })).toEqual({
      status: 'unchanged',
    });
    expect(sourceOf('step-e').layerOrder).toBe('{}');
    await land(MOUNTAIN(), { kind: 'step', stepId: 'step-e' });
    expect(sourceOf('step-e').layerOrder).toBeUndefined();
    expect(toasts.message).toHaveBeenCalledOnce();
    expect(toasts.message).toHaveBeenCalledWith(expect.stringMatching(/for its old pattern/));
  });

  it('leaves a hole in its sheet out of its picture’s paper', async () => {
    given();
    select(null);
    const holed = square([
      [-50, -50, 50, -50, 'Black0'],
      [50, -50, 50, 50, 'Black0'],
      [50, 50, -50, 50, 'Black0'],
      [-50, 50, -50, -50, 'Black0'],
    ]);
    await land(holed);
    const picture = stepById(diagram(), ids()[0]!)!.picture;
    if (picture?.kind !== 'scene') throw new Error('a drawing');
    const paper = storedScene(picture)!.items.find((item) => item.kind === 'face');
    expect(paper?.kind === 'face' && paper.rings).toHaveLength(2);
  });

  it('counts a new step, the picture of every one and the way its button named, by enums alone', async () => {
    const {
      trackDiagramStepAdded: added,
      trackDiagramPictureCaptured: captured,
      trackDiagramStepShownAs: shown,
    } = analytics;
    given(empty('step-e'));
    await land(VALLEY(), { kind: 'fill', stepId: 'step-e' });
    expect(added).not.toHaveBeenCalled();
    await land(MOUNTAIN(), { kind: 'end' });
    expect(added.mock.calls).toEqual([['pattern', 'pattern_editor']]);
    expect(captured.mock.calls).toEqual([
      ['crease_pattern', 'ok', 'pattern_editor'],
      ['crease_pattern', 'ok', 'pattern_editor'],
    ]);
    expect(shown.mock.calls).toEqual([
      ['crease_pattern', 'pattern_editor'],
      ['crease_pattern', 'pattern_editor'],
    ]);
    // Apply names none: the step is shown as it was.
    const target = diagramPatternTarget(state(), { kind: 'step', stepId: 'step-e' });
    await commitPattern(await draw(MOUNTAIN()), live, target);
    expect(captured).toHaveBeenCalledTimes(3);
    expect(shown).toHaveBeenCalledTimes(2);
  });

  it('keeps an instruction typed while the picture was taken', async () => {
    given(empty('step-e'));
    const draft = await draw(VALLEY());
    await commitPattern(
      {
        ...draft,
        withKernel: async (work) => {
          const result = await draft.withKernel(work);
          useWorkspaceStore.setState({ diagram: setStepText(diagram(), 'step-e', 'Typed') });
          return result;
        },
      },
      live,
      diagramPatternTarget(state(), { kind: 'fill', stepId: 'step-e' }),
      'crease-pattern'
    );
    expect(stepById(diagram(), 'step-e')!.text).toBe('Typed');
    expect(statusOf('step-e')).toBe('current');
  });
});
