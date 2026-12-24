import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isFoldLine } from '../../diagram/document/cardMarks';
import { stepById, type DiagramStep } from '../../diagram/document/diagramDocument';
import { foldLineSwitch } from '../../diagram/foldLines/foldLineSwitches';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternStep,
  type Drawn,
} from '../../diagram/foldLines/foldLines.fixtures';
import { useWorkspaceStore } from '../workspaceStore';

const analytics = vi.hoisted(() => ({ trackDiagramFoldLinesEdited: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

/** The fold lines the app draws, through the store: one undo step with what drew them. */

const state = () => useWorkspaceStore.getState();
const PATTERNS: Record<string, readonly Drawn[]> = {
  blank: [],
  book: [BOOK_CREASE],
  across: [BOOK_CREASE, ['valley', [-0.5, 0], [0, 0]], ['mountain', [0, 0], [0.5, 0]]],
};
const install = (...steps: DiagramStep[]) =>
  state().installDiagram({ document: diagramOf(steps, PATTERNS), readOnly: false, raw: {} });
const step = (id: string) => stepById(state().diagram!, id)!;
const lines = (id: string) => step(id).annotations.filter((mark) => isFoldLine(step(id), mark));
const undoSteps = () => state().diagramHistory.past.map(({ label }) => label);
const land = (...steps: DiagramStep[]) =>
  state().landDiagramImport(steps, [], { stepId: null, fills: false });

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe('fold lines through the store', () => {
  it('come and go with the step they are taken from, as one undo step', () => {
    install(patternStep('sheet', 'blank'));
    land(foldedStep('book', 'book', BOOK));
    expect(lines('sheet')).toHaveLength(1);
    expect(undoSteps()).toEqual(['Import steps']);
    state().undoDiagram();
    expect(step('sheet').annotations).toEqual([]);
    expect(state().diagram!.foldLines).toBeUndefined();
    state().redoDiagram();
    expect(lines('sheet')).toHaveLength(1);
  });

  it('stay deleted when the step after changes, and come back with undo or the switch', () => {
    install(patternStep('sheet', 'blank'));
    land(foldedStep('book', 'book', BOOK), foldedStep('across', 'across', BOOK));
    const [line] = lines('sheet');
    state().editDiagramAnnotations('sheet', 'Delete line', () => []);
    expect(lines('sheet')).toEqual([]);
    state().undoDiagram();
    expect(lines('sheet')).toEqual([line]);
    state().redoDiagram();
    state().deleteDiagramSteps(['book']);
    state().undoDiagram();
    expect(lines('sheet')).toEqual([]);
    expect(state().setDiagramFoldLines(['sheet'], false)).toBe(true);
    expect(state().setDiagramFoldLines(['sheet'], true)).toBe(true);
    expect(lines('sheet')).toHaveLength(1);
    expect(undoSteps().slice(-2)).toEqual(['Remove fold lines', 'Add fold lines']);
    expect(state().setDiagramFoldLines(['sheet'], true)).toBe(false);
  });

  it('go to the copy of a step, which stands right before the fold', () => {
    install();
    land(patternStep('sheet', 'blank'), foldedStep('book', 'book', BOOK));
    const copy = state().duplicateDiagramStep('sheet')!;
    expect([lines('sheet').length, lines(copy).length]).toEqual([0, 1]);
    state().setDiagramFoldLines([copy], false);
    const [again] = state().duplicateDiagramSteps([copy])!;
    expect(foldLineSwitch(state().diagram!, again!)).toEqual({ on: false });
    expect(lines(again!)).toEqual([]);
  });

  it('are left out of steps added while the diagram has them off', () => {
    install();
    land(patternStep('sheet', 'blank'));
    expect(state().setDiagramNewStepFoldLines(false)).toBe(true);
    expect(state().setDiagramNewStepFoldLines(false)).toBe(false);
    land(foldedStep('book', 'book', BOOK));
    expect(step('sheet').annotations).toEqual([]);
    expect(state().diagram!.foldLines).toEqual({ newSteps: false, steps: {} });
  });

  it('let go of the selection when they are drawn again, and keep one still in its place', () => {
    install(patternStep('sheet', 'blank'));
    land(foldedStep('book', 'book', BOOK), foldedStep('across', 'across', BOOK));
    state().openDiagramStep('book', 'annotate');
    const [line] = lines('book');
    state().selectDiagramAnnotation(line!.id);
    // Moved to the end, with no step after it to take a line from.
    state().moveDiagramStep('book', 2);
    expect(lines('book')).toEqual([]);
    expect(state().diagramSelectedAnnotationId).toBeNull();
    expect(state().diagramSelectedAnnotationIds).toEqual([]);

    state().undoDiagram();
    state().selectDiagramAnnotation(line!.id);
    state().setDiagramStepText('book', 'Fold in half');
    expect(state().diagramSelectedAnnotationId).toBe(line!.id);
  });

  it('are counted when an edit makes them the author’s or deletes them, once an edit', () => {
    install(patternStep('sheet', 'blank'));
    land(foldedStep('book', 'book', BOOK), foldedStep('across', 'across', BOOK));
    const edited = analytics.trackDiagramFoldLinesEdited;
    state().editDiagramAnnotations('sheet', 'Move', (marks) =>
      marks.map((mark) => ({ ...mark, to: [0.4, 0.4] }))
    );
    expect(edited.mock.calls).toEqual([['changed', 1]]);
    // The author's now: moving it again says nothing more.
    state().editDiagramAnnotations('sheet', 'Move', (marks) =>
      marks.map((mark) => ({ ...mark, to: [0.3, 0.4] }))
    );
    const drawn = lines('book').length;
    state().editDiagramAnnotations('book', 'Delete', () => []);
    expect(edited.mock.calls).toEqual([
      ['changed', 1],
      ['deleted', drawn],
    ]);
  });
});
