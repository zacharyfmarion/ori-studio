import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isFoldLine } from '../../diagram/document/cardMarks';
import {
  createStep,
  stepById,
  type DiagramOwnedCpSource,
  type DiagramScenePicture,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { foldLineSwitch } from '../../diagram/foldLines/foldLineSwitches';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternAsset,
  patternStep,
  type Drawn,
} from '../../diagram/foldLines/foldLines.fixtures';
import { useSettingsStore } from '../settingsStore';
import { useWorkspaceStore } from '../workspaceStore';
import type { DiagramPatternPlace } from './diagramPatternStep';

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
  third: [BOOK_CREASE, ['valley', [-0.5, -0.2], [0, -0.2]], ['mountain', [0, -0.2], [0.5, -0.2]]],
};
const install = (...steps: DiagramStep[]) =>
  state().installDiagram({ document: diagramOf(steps, PATTERNS), readOnly: false, raw: {} });
const step = (id: string) => stepById(state().diagram!, id)!;
const lines = (id: string) => step(id).annotations.filter((mark) => isFoldLine(step(id), mark));
const undoSteps = () => state().diagramHistory.past.map(({ label }) => label);
const sourceOf = ({ source }: DiagramStep) => source as DiagramOwnedCpSource;
const patternFor = (step: DiagramStep) => {
  const { pattern } = sourceOf(step);
  return patternAsset(pattern, PATTERNS[pattern]!);
};
const land = (...steps: DiagramStep[]) => into(undefined, ...steps);
/** Steps imported at the end, `foldLines` what the import was asked. */
const into = (foldLines: boolean | null | undefined, ...steps: DiagramStep[]) =>
  state().landDiagramImport(
    steps,
    steps.map(patternFor),
    { stepId: null, fills: false },
    foldLines
  );
/** A step drawn in the crease pattern editor: a new one at the end, or again in `place`. */
const draw = (step: DiagramStep, place: DiagramPatternPlace = { kind: 'end' }) =>
  expect(
    state().landDiagramPattern(
      { loadId: state().diagramLoadId, place },
      {
        step: createStep(() => step.id),
        source: sourceOf(step),
        picture: step.picture as DiagramScenePicture,
        pattern: patternFor(step),
      }
    ).status
  ).toBe('landed');
/** Whether the author wants fold lines: null while they have not been asked. */
const wants = (diagramAutoFoldLines: boolean | null) =>
  useSettingsStore.setState({ diagramAutoFoldLines });

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  wants(true);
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

  it('are drawn on new steps as the diagram’s own switch has it, else the setting', () => {
    install();
    land(patternStep('sheet', 'blank'));
    expect(state().setDiagramAllFoldLines(false)).toBe(true);
    expect(state().setDiagramAllFoldLines(false)).toBe(false);
    land(foldedStep('book', 'book', BOOK));
    expect(step('sheet').annotations).toEqual([]);
    expect(state().diagram!.foldLines).toEqual({ on: false, steps: { sheet: {} } });

    // Turned on, every step has its lines; back off, none has, each one undo step.
    expect(state().setDiagramAllFoldLines(true)).toBe(true);
    expect(lines('sheet')).toHaveLength(1);
    wants(false);
    land(foldedStep('across', 'across', BOOK));
    expect(lines('book')).toHaveLength(1);
    expect(undoSteps().slice(-2)).toEqual(['Turn on automatic fold lines', 'Import steps']);
    expect(state().setDiagramAllFoldLines(false)).toBe(true);
    expect([lines('sheet').length, lines('book').length]).toEqual([0, 0]);
    state().undoDiagram();
    expect([lines('sheet').length, lines('book').length]).toEqual([1, 1]);
  });

  it('are left out of new steps where the setting is off, and nothing is asked', () => {
    install(patternStep('sheet', 'blank'));
    wants(false);
    draw(foldedStep('book', 'book', BOOK));
    expect(step('sheet').annotations).toEqual([]);
    expect(state().diagram!.foldLines).toBeUndefined();
    expect(state().diagramFoldLineQuestion).toBeNull();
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

describe('an import', () => {
  it('has its steps’ lines drawn as it is asked to, whatever is set for other steps', () => {
    for (const setting of [null, false, true]) {
      install(patternStep('sheet', 'blank'));
      wants(setting);
      into(true, foldedStep('book', 'book', BOOK), foldedStep('across', 'across', BOOK));
      expect([lines('sheet').length, lines('book').length]).toEqual([1, 1]);
      // It says nothing of the diagram, nor of the steps after it.
      expect(state().diagram!.foldLines!.on).toBeUndefined();

      install(patternStep('sheet', 'blank'));
      into(false, foldedStep('book', 'book', BOOK));
      expect(step('sheet').annotations).toEqual([]);
      expect(state().diagram!.foldLines).toBeUndefined();
      expect(state().diagramFoldLineQuestion).toBeNull();
    }
  });

  it('of files that are not asked about does as other new steps do, and never asks', () => {
    install(patternStep('sheet', 'blank'));
    wants(null);
    into(null, foldedStep('book', 'book', BOOK));
    expect(state().diagram!.foldLines).toBeUndefined();
    expect(state().diagramFoldLineQuestion).toBeNull();
    wants(true);
    into(null, foldedStep('across', 'across', BOOK));
    expect(lines('book')).toHaveLength(1);
  });

  it('leaves what follows it to be asked about', () => {
    install(patternStep('sheet', 'blank'));
    wants(null);
    into(true, foldedStep('book', 'book', BOOK));
    draw(foldedStep('across', 'across', BOOK));
    // The last imported step has its switch on: its lines are drawn. The new one waits.
    expect(lines('book')).toHaveLength(1);
    expect(state().diagramFoldLineQuestion).toBeNull();
    draw(foldedStep('third', 'third', BOOK));
    expect(state().diagramFoldLineQuestion).toBe('across');
  });
});

describe('an author who has not said whether they want fold lines', () => {
  beforeEach(() => wants(null));

  it('is asked with the first edit that would draw one, and none is drawn meanwhile', () => {
    install(patternStep('sheet', 'blank'));
    draw(foldedStep('book', 'book', BOOK));
    expect(state().diagramFoldLineQuestion).toBe('sheet');
    expect(step('sheet').annotations).toEqual([]);
    expect(state().diagram!.foldLines).toEqual({ steps: { book: {}, sheet: {} } });

    // The first stays asked about, through the edits that follow and undo.
    draw(foldedStep('across', 'across', BOOK));
    expect(state().diagramFoldLineQuestion).toBe('sheet');
    state().undoDiagram();
    expect(state().diagramFoldLineQuestion).toBe('sheet');
  });

  it('is not asked where there is no line to draw, nor where they drew their own', () => {
    install(patternStep('sheet', 'blank'));
    draw(patternStep('again', 'blank'));
    expect(state().diagramFoldLineQuestion).toBeNull();
    // Then another view of the next step makes a fold.
    draw(foldedStep('again', 'book', BOOK), { kind: 'step', stepId: 'again' });
    expect(state().diagramFoldLineQuestion).toBe('sheet');

    const own: KnownDiagramAnnotation = {
      id: 'own',
      kind: 'valley-line',
      from: [0.1, 0.1],
      to: [0.4, 0.4],
    };
    install({ ...patternStep('sheet', 'blank'), annotations: [own] });
    draw(foldedStep('book', 'book', BOOK));
    expect(state().diagramFoldLineQuestion).toBeNull();
  });

  it('has the lines of every step that waited drawn at once, as one undo step', () => {
    install(patternStep('sheet', 'blank'));
    draw(foldedStep('book', 'book', BOOK));
    draw(foldedStep('across', 'across', BOOK));
    expect(state().drawWaitingDiagramFoldLines()).toBe(true);
    expect([lines('sheet').length, lines('book').length]).toEqual([1, 1]);
    expect(undoSteps().slice(-1)).toEqual(['Add fold lines']);
    expect(state().drawWaitingDiagramFoldLines()).toBe(false);
  });

  it('is not asked again once the question is put off, and the steps go on waiting', () => {
    install(patternStep('sheet', 'blank'));
    draw(foldedStep('book', 'book', BOOK));
    useSettingsStore.getState().putOffDiagramAutoFoldLines();
    state().closeDiagramFoldLineQuestion();
    draw(foldedStep('across', 'across', BOOK));
    expect(state().diagramFoldLineQuestion).toBeNull();
    expect(Object.keys(state().diagram!.foldLines!.steps)).toEqual(['book', 'sheet', 'across']);
  });

  it('is not asked in a diagram whose own switch says, nor by turning a step on', () => {
    install(patternStep('sheet', 'blank'));
    state().setDiagramAllFoldLines(true);
    draw(foldedStep('book', 'book', BOOK));
    expect(lines('sheet')).toHaveLength(1);
    expect(state().diagramFoldLineQuestion).toBeNull();

    install(patternStep('sheet', 'blank'), foldedStep('book', 'book', BOOK));
    state().setDiagramFoldLines(['sheet'], true);
    expect(lines('sheet')).toHaveLength(1);
    expect(state().diagramFoldLineQuestion).toBeNull();
    expect(useSettingsStore.getState().diagramAutoFoldLines).toBeNull();
  });
});
