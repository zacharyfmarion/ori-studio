import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../workspaceStore';
import {
  createDiagram,
  createStep,
  type DiagramPictureAsset,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import type {
  OristudioCpDocumentState,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { commitDiagramImport, importTarget, compoundImportTravel } from './diagramBatchImport';
import {
  foldedFigureHandleRefCount,
  resetFoldedFigureHandles,
  retainFoldedFigureHandle,
} from '../../cp-workspace/folded/foldedFigureHandles';
import { toast } from 'sonner';
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    message: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  }),
}));
const runtime = vi.hoisted(() => ({
  getOristudioCpClient: vi.fn(),
  restoreOristudioCpDocumentInPlace: vi.fn(),
  freeOristudioCpFoldedFigure: vi.fn(),
}));
vi.mock('./oristudioCpRuntime', async (original) => ({
  ...(await original<typeof import('./oristudioCpRuntime')>()),
  ...runtime,
}));
const initial = useWorkspaceStore.getInitialState();
const get = useWorkspaceStore.getState;
beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState(initial, true);
});

const uploaded = (assetId: string, text = ''): DiagramStep => ({
  ...createStep(),
  source: { kind: 'upload', assetId, rotationQuarterTurns: 0, mirrored: false },
  text,
});
const SVG: DiagramPictureAsset = {
  id: 'svg-1',
  kind: 'svg',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
  widthPx: 10,
  heightPx: 10,
  bytes: 70,
};
const stepIds = () => get().diagram!.steps.map((entry) => entry.id);

describe('an import landing in the diagram', () => {
  it('is one undo step, and refuses a diagram changed since', () => {
    const target = importTarget();
    const step = createStep();
    expect(commitDiagramImport([{ steps: [step] }], target)).toBe(1);
    expect(get().diagram?.steps[0]?.id).toBe(step.id);
    expect(get().diagramHistory.past.map((entry) => entry.label)).toEqual(['Import steps']);
    expect(get().dirty).toBe(true);
    expect(() => commitDiagramImport([{ steps: [createStep()] }], target)).toThrow(
      'changed while importing'
    );
    expect(stepIds()).toEqual([step.id]);
  });

  it('keeps an asset only while a step names it', () => {
    commitDiagramImport(
      [
        { steps: [{ ...uploaded(SVG.id), text: 'Kept' }, createStep()], assets: [SVG] },
        { steps: [createStep()], assets: [{ ...SVG, id: 'svg-2' }] },
      ],
      importTarget()
    );
    expect(Object.keys(get().diagram!.assets)).toEqual(['svg-1']);
  });

  it.each([
    ['another diagram', { diagramLoadId: 99 }],
    ['a diagram that cannot be changed', { diagramReadOnly: true }],
  ])('refuses %s', (_what, changed) => {
    const target = importTarget();
    useWorkspaceStore.setState(changed);
    expect(() => commitDiagramImport([{ steps: [createStep()] }], target)).toThrow(
      'changed while importing'
    );
    expect(get().diagram).toBeNull();
  });

  it('lands whatever Edit is doing, and touches nothing of it', () => {
    const target = importTarget();
    const entry = { label: 'Earlier edit' } as never;
    const edit = {
      oristudioCpDocument: { handle: 1, loadSerial: 2 } as OristudioCpDocumentState,
      oristudioCpRevision: 7,
      oristudioCpSelection: { ...get().oristudioCpSelection },
      oristudioCpHistoryPast: [entry],
      oristudioCpHistoryFuture: [entry],
      oristudioCpHistoryBusy: true,
    };
    useWorkspaceStore.setState(edit);
    expect(commitDiagramImport([{ steps: [createStep()] }], target)).toBe(1);
    for (const [name, value] of Object.entries(edit))
      expect(get()[name as keyof typeof edit]).toBe(value);
    expect(get().diagramHistory.past.at(-1)?.compoundId).toBeUndefined();
    expect(runtime.getOristudioCpClient).not.toHaveBeenCalled();
  });

  it('lands a picture among other steps in its place, all of them one undo step', () => {
    const [before, picture, after] = [createStep(), uploaded(SVG.id), createStep()];
    commitDiagramImport(
      [{ steps: [before] }, { steps: [picture], assets: [SVG] }, { steps: [after] }],
      importTarget()
    );
    expect(stepIds()).toEqual([before.id, picture.id, after.id]);
    expect(Object.keys(get().diagram!.assets)).toEqual([SVG.id]);
    expect(get().diagramHistory.past.map((entry) => entry.label)).toEqual(['Import steps']);
  });

  it('fills a selected empty step when importing one SVG, as the existing picture importer does', () => {
    const step = createStep();
    useWorkspaceStore.setState({
      diagram: { ...createDiagram(), steps: [step] },
      diagramSelectedStepId: step.id,
    });
    commitDiagramImport([{ steps: [uploaded(SVG.id)], assets: [SVG] }], importTarget());
    expect(stepIds()).toEqual([step.id]);
    expect((get().diagram?.steps[0] as typeof step)?.picture).toMatchObject({
      kind: 'asset',
      assetId: SVG.id,
    });
  });

  it('fills an empty anchor step with the first of a batch, keeping its words, the rest after it, as one undo step', () => {
    const empty = { ...createStep(), text: 'My own words' };
    const other = createStep();
    useWorkspaceStore.setState({ diagram: { ...createDiagram(), steps: [empty, other] } });
    const first = uploaded('asset-1', 'From the file');
    const second = uploaded('asset-2', 'From the file');
    // Named, as an empty card's From File… names it: the selection is elsewhere.
    expect(
      commitDiagramImport([{ steps: [first, second] }], {
        ...importTarget(),
        anchor: { stepId: empty.id, fills: true },
      })
    ).toBe(2);
    const steps = get().diagram!.steps as (typeof empty)[];
    expect(steps.map((step) => step.id)).toEqual([empty.id, second.id, other.id]);
    expect(steps[0]).toMatchObject({ source: first.source, text: 'My own words' });
    expect(get().diagramSelectedStepId).toBe(empty.id);
    get().undoDiagram();
    expect(stepIds()).toEqual([empty.id, other.id]);
    expect(get().diagram!.steps[0]).toMatchObject({ source: null, text: 'My own words' });
  });

  it('puts a batch after the last of several selected entries, filling none of them, and selects its first alone (D7)', () => {
    const [before, empty, after] = [createStep(), createStep(), createStep()];
    useWorkspaceStore.setState({ diagram: { ...createDiagram(), steps: [before, empty, after] } });
    get().selectDiagramStep(before.id);
    get().pressDiagramStep(empty.id, { toggle: false, range: true });
    const [first, second] = [uploaded('asset-1'), uploaded('asset-2')];
    const target = importTarget();
    expect(target.anchor).toEqual({ stepId: empty.id, fills: false });
    expect(commitDiagramImport([{ steps: [first, second] }], target)).toBe(2);
    expect(stepIds()).toEqual([before.id, empty.id, first.id, second.id, after.id]);
    expect(get().diagramSelectedStepIds).toEqual([first.id]);
  });

  it('uses the same localized defaults as adding the first step, including undo/redo', () => {
    get().addDiagramStep();
    const expected = get().diagram!;
    useWorkspaceStore.setState(initial, true);
    commitDiagramImport([{ steps: [createStep()] }], importTarget());
    expect(get().diagram!.title).toBe(expected.title);
    expect(get().diagram!.titleBlockContent).toEqual(expected.titleBlockContent);
    expect(get().diagram!.hanStyle).toBe(expected.hanStyle);
    expect(get().diagram!.page).toEqual(expected.page);
    get().undoDiagram();
    expect(get().diagram).toBeNull();
    get().redoDiagram();
    expect(get().diagram!.titleBlockContent).toEqual(expected.titleBlockContent);
  });

  it('preserves authored fields, including intentionally blank fields, when appending', () => {
    get().setDiagramTitle('My model');
    get().setDiagramTitleBlockContent({ subtitle: '' });
    const before = get().diagram!;
    commitDiagramImport([{ steps: [createStep()] }], importTarget());
    expect(get().diagram!.title).toBe('My model');
    expect(get().diagram!.titleBlockContent).toEqual(before.titleBlockContent);
    get().setDiagramTitle('');
    commitDiagramImport([{ steps: [createStep()] }], importTarget());
    expect(get().diagram!.title).toBe('');
  });
});

describe('an undo step of both workspaces', () => {
  /** Edit and the Diagram as an import of both left them, and one undo step for the two. */
  function importedIntoBoth() {
    const before = createStarterOristudioCpDocument();
    const after = { ...before, title: 'after' };
    const document = {
      handle: 1,
      loadSerial: 1,
      document: after,
      source: { format: 'cp', filename: 'test.cp', path: null },
      geometry: null,
    } as OristudioCpDocumentState;
    const imported = createStep();
    const diagramBefore = createDiagram();
    const pair = { label: 'Import steps', timestamp: 'now', compoundId: 'paired' };
    useWorkspaceStore.setState({
      oristudioCpDocument: document,
      oristudioCpHistoryPast: [
        {
          ...pair,
          document: { snapshot: before },
          selection: get().oristudioCpSelection,
          annotations: [],
          foldedFigures: get().oristudioCpFoldedFigures,
          activeFoldedFigureId: null,
        },
      ],
      diagram: { ...diagramBefore, title: 'after', steps: [imported] },
      diagramHistory: { past: [{ ...pair, snapshot: diagramBefore }], future: [] },
    });
    runtime.restoreOristudioCpDocumentInPlace.mockImplementation(async (restored) => ({
      ...document,
      document: restored,
    }));
    return { before, after, diagramBefore, imported };
  }

  it('undoes and redoes both histories together, but never rewinds intervening edits', async () => {
    const { before, after, diagramBefore } = importedIntoBoth();
    get().setDiagramTitle('later');
    expect(await compoundImportTravel('undo')).toBe(false);
    expect(runtime.restoreOristudioCpDocumentInPlace).not.toHaveBeenCalled();
    get().undoDiagram();
    expect(await compoundImportTravel('undo')).toBe(true);
    expect(get().diagram).toBe(diagramBefore);
    expect(get().oristudioCpDocument?.document).toBe(before);
    expect(await compoundImportTravel('redo')).toBe(true);
    expect(get().diagram?.title).toBe('after');
    expect(get().oristudioCpDocument?.document).toBe(after);
  });

  it('expires the paired redo branch when a new diagram edit replaces it', async () => {
    importedIntoBoth();
    expect(await compoundImportTravel('undo')).toBe(true);
    expect(get().oristudioCpHistoryFuture).toHaveLength(1);
    get().setDiagramTitle('new branch');
    expect(get().oristudioCpHistoryFuture).toHaveLength(0);
  });

  it('holds a folded figure once for the canvas and once for its undo entry', async () => {
    const figure = { id: 'figure', handle: 7, status: 'ready' } as OristudioCpFoldedFigureEntry;
    runtime.freeOristudioCpFoldedFigure.mockResolvedValue(undefined);
    await resetFoldedFigureHandles();
    retainFoldedFigureHandle(7);
    retainFoldedFigureHandle(7);
    useWorkspaceStore.setState({ oristudioCpFoldedFigures: [figure] });
    importedIntoBoth();
    // Undo and redo swap the two holders, so neither count moves.
    expect(await compoundImportTravel('undo')).toBe(true);
    expect(foldedFigureHandleRefCount(7)).toBe(2);
    expect(await compoundImportTravel('redo')).toBe(true);
    expect(foldedFigureHandleRefCount(7)).toBe(2);
  });

  it('expires the CP history prefix when diagram history reaches its retention limit', () => {
    importedIntoBoth();
    for (let i = 0; i < 100; i++) get().setDiagramTitle(`edit ${i}`);
    expect(get().oristudioCpHistoryPast).toHaveLength(0);
    expect(get().diagramHistory.past).toHaveLength(100);
  });

  it('says why a paired undo waits, and after one closes a detail left on a removed step', async () => {
    const scheduleOristudioCamvRefresh = vi.fn();
    useWorkspaceStore.setState({ scheduleOristudioCamvRefresh });
    const { imported } = importedIntoBoth();
    get().setDiagramTitle('later');
    expect(await compoundImportTravel('undo')).toBe(false);
    expect(toast.message).toHaveBeenCalledWith(expect.stringContaining('other workspace first'));
    get().undoDiagram();
    get().selectDiagramStep(imported.id);
    useWorkspaceStore.setState({ diagramDetail: 'pose' });
    expect(await compoundImportTravel('undo')).toBe(true);
    expect(get().diagramSelectedStepId).toBeNull();
    expect(get().diagramDetail).toBeNull();
    expect(scheduleOristudioCamvRefresh).toHaveBeenCalledOnce();
  });
});

describe('while both workspaces are being put back', () => {
  it.each(['undo', 'redo'] as const)('blocks ordinary Edit %s', async (direction) => {
    const document = createStarterOristudioCpDocument();
    const entry = {
      document: { snapshot: document },
      selection: get().oristudioCpSelection,
      annotations: [],
      foldedFigures: [],
      activeFoldedFigureId: null,
      label: 'Earlier edit',
      timestamp: 'now',
    };
    useWorkspaceStore.setState({
      activeEditingContext: 'crease-pattern',
      oristudioCpDocument: { handle: 1, loadSerial: 1, document } as OristudioCpDocumentState,
      oristudioCpHistoryPast: [entry],
      oristudioCpHistoryFuture: [entry],
      diagramImportBusy: true,
    });
    await get()[direction]();
    expect(runtime.restoreOristudioCpDocumentInPlace).not.toHaveBeenCalled();
    expect(get().oristudioCpHistoryPast).toEqual([entry]);
    expect(get().oristudioCpHistoryFuture).toEqual([entry]);
  });

  // The Diagram's side of the same gate, through the project-document kit's `busy`.
  it('holds every Diagram edit, undo and redo, and an import', () => {
    get().installDiagram({ document: createDiagram(), readOnly: false, raw: {} });
    expect(get().setDiagramTitle('Crane')).toBe(true);
    const unchanged = () => {
      const { diagram, diagramHistory } = get();
      return () => {
        expect(get().diagram).toBe(diagram);
        expect(get().diagramHistory).toBe(diagramHistory);
      };
    };

    useWorkspaceStore.setState({ diagramImportBusy: true });
    let same = unchanged();
    expect(get().setDiagramTitle('Swan')).toBe(false);
    expect(get().addDiagramStep()).toBeNull();
    expect(() => commitDiagramImport([{ steps: [createStep()] }], importTarget())).toThrow(
      'changed while importing'
    );
    expect(get().undoDiagram()).toBe(false);
    same();

    useWorkspaceStore.setState({ diagramImportBusy: false });
    expect(get().undoDiagram()).toBe(true);
    expect(get().diagram?.title).not.toBe('Crane');

    useWorkspaceStore.setState({ diagramImportBusy: true });
    same = unchanged();
    expect(get().redoDiagram()).toBe(false);
    same();

    useWorkspaceStore.setState({ diagramImportBusy: false });
    expect(get().redoDiagram()).toBe(true);
    expect(get().diagram?.title).toBe('Crane');
  });
});
