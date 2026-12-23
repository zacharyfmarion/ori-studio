import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../workspaceStore';
import {
  createDiagram,
  createStep,
  type DiagramPictureAsset,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { commitDiagramImport, importTarget } from './diagramBatchImport';
import type { OristudioCpHistoryEntry } from './types';
const runtime = vi.hoisted(() => ({ getOristudioCpClient: vi.fn() }));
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
    expect(runtime.getOristudioCpClient).not.toHaveBeenCalled();
  });

  it('is undone and redone apart from Edit, whichever came last', async () => {
    const { oristudioCpSelection: selection, oristudioCpAnnotations: annotations } = get();
    // An edit of the canvas alone, so that undoing it asks the kernel nothing.
    const drawn = {
      label: 'Earlier edit',
      timestamp: 'now',
      overlayOnly: true,
      selection,
      annotations,
      foldedFigures: [],
      activeFoldedFigureId: null,
    } satisfies OristudioCpHistoryEntry;
    const [editFirst, editLast] = [{ ...drawn }, { ...drawn, label: 'Later edit' }];
    useWorkspaceStore.setState({
      oristudioCpDocument: { handle: 1, loadSerial: 2 } as OristudioCpDocumentState,
      oristudioCpHistoryPast: [editFirst],
    });
    commitDiagramImport([{ steps: [createStep()] }], importTarget());
    useWorkspaceStore.setState({ oristudioCpHistoryPast: [editFirst, editLast] });
    const imported = get().diagram;
    const past = () => get().oristudioCpHistoryPast.map((entry) => entry.label);

    // The import, though Edit was edited after it, and even while Edit undoes.
    useWorkspaceStore.setState({ activePanelId: 'diagram', oristudioCpHistoryBusy: true });
    await get().undo();
    expect(get().diagram).toBeNull();
    expect(past()).toEqual(['Earlier edit', 'Later edit']);
    await get().redo();
    expect(get().diagram).toBe(imported);

    // Edit's own, both edits, though the import came between them.
    useWorkspaceStore.setState({ activePanelId: 'crease-pattern', oristudioCpHistoryBusy: false });
    expect(get().activeEditingContext).toBe('crease-pattern');
    await get().undo();
    await get().undo();
    expect(past()).toEqual([]);
    expect(get().oristudioCpHistoryFuture).toHaveLength(2);
    expect(get().diagram).toBe(imported);
    expect(get().diagramHistory.past).toHaveLength(1);
    get().undoDiagram();
    get().setDiagramTitle('Another way on');
    await get().redo();
    await get().redo();
    expect(past()).toEqual(['Earlier edit', 'Later edit']);
    expect(get().diagram!.title).toBe('Another way on');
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
