import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { stepById, type DiagramStep } from '../document/diagramDocument';
import {
  answerFoldLineQuestion,
  switchAllFoldLines,
  switchStepFoldLines,
  switchStepsFoldLines,
} from './foldLineActions';
import { stepsWithFoldLines } from './foldLineCounts';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternStep,
  type Drawn,
} from './foldLines.fixtures';

const toasts = vi.hoisted(() => ({ message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const analytics = vi.hoisted(() => ({
  trackDiagramFoldLinesAsked: vi.fn(),
  trackDiagramFoldLinesDrawn: vi.fn(),
  trackDiagramFoldLinesSwitched: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

const PATTERNS: Record<string, readonly Drawn[]> = {
  blank: [],
  book: [BOOK_CREASE],
  across: [BOOK_CREASE, ['valley', [-0.5, 0], [0, 0]], ['mountain', [0, 0], [0.5, 0]]],
};
const state = () => useWorkspaceStore.getState();
const install = (...steps: DiagramStep[]) =>
  state().installDiagram({ document: diagramOf(steps, PATTERNS), readOnly: false, raw: {} });
const marks = (id: string) => stepById(state().diagram!, id)!.annotations;
/** The sheet, folded in half, folded across, and that again. */
const four = () =>
  install(
    patternStep('sheet', 'blank'),
    foldedStep('book', 'book', BOOK),
    foldedStep('across', 'across', BOOK),
    foldedStep('again', 'across', BOOK)
  );

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
});

describe('one step’s fold lines, switched', () => {
  it('are drawn and taken away, each one undo step, counted by where it was pressed', () => {
    four();
    switchStepFoldLines('sheet', true, 'pane');
    expect(marks('sheet')).toHaveLength(1);
    expect(analytics.trackDiagramFoldLinesDrawn).toHaveBeenCalledExactlyOnceWith('switch', 1);
    switchStepFoldLines('sheet', false, 'card');
    expect(marks('sheet')).toEqual([]);
    expect(analytics.trackDiagramFoldLinesSwitched.mock.calls).toEqual([
      ['on', 'pane'],
      ['off', 'card'],
    ]);
    expect(state().diagramHistory.past).toHaveLength(2);
    expect(toasts.message).not.toHaveBeenCalled();
  });

  it('say why there are none where nothing else would: from the card’s menu', () => {
    four();
    switchStepFoldLines('across', true, 'pane');
    expect(toasts.message).not.toHaveBeenCalled();
    switchStepFoldLines('again', true, 'card');
    expect(toasts.message).toHaveBeenCalledExactlyOnceWith('No fold lines to draw on step 4', {
      description: 'Drawn once a step follows',
    });
    expect(analytics.trackDiagramFoldLinesDrawn).not.toHaveBeenCalled();
  });

  it('are neither drawn nor counted where they are on already', () => {
    four();
    switchStepFoldLines('sheet', true, 'pane');
    vi.clearAllMocks();
    switchStepFoldLines('sheet', true, 'pane');
    expect(analytics.trackDiagramFoldLinesSwitched).not.toHaveBeenCalled();
  });
});

describe('several steps’ fold lines, switched', () => {
  const all = ['sheet', 'book', 'across', 'again'];

  it('are drawn together as one undo step, saying on how many steps', async () => {
    four();
    expect(await switchStepsFoldLines(all, true)).toBe(true);
    expect(stepsWithFoldLines(state().diagram)).toBe(2);
    expect(state().diagramHistory.past.map(({ label }) => label)).toEqual(['Add fold lines']);
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Fold lines drawn on 2 steps', {});
    expect(analytics.trackDiagramFoldLinesDrawn).toHaveBeenCalledOnce();
    expect(await switchStepsFoldLines(all, false)).toBe(true);
    expect(stepsWithFoldLines(state().diagram)).toBe(0);
    expect(toasts.success).toHaveBeenCalledOnce();
  });

  it('say so when none of the steps has any', async () => {
    four();
    expect(await switchStepsFoldLines(['across', 'again'], true)).toBe(true);
    expect(toasts.message).toHaveBeenCalledExactlyOnceWith(
      'No fold lines to draw on these steps',
      {}
    );
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it('say how many steps have a picture too old to draw them on', async () => {
    install(
      patternStep('sheet', 'blank'),
      foldedStep('old', 'book', BOOK, { stored: false }),
      foldedStep('older', 'book', BOOK, { stored: false }),
      foldedStep('last', 'across', BOOK)
    );
    await switchStepsFoldLines(['sheet', 'old'], true);
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Fold lines drawn on 1 step', {
      description: '1 step needs a Refresh first',
    });
    await switchStepsFoldLines(['old', 'older'], true);
    expect(toasts.message).toHaveBeenCalledExactlyOnceWith('No fold lines to draw on these steps', {
      description: '2 steps need a Refresh first',
    });
  });

  it('are let go when another diagram is opened before they are worked out', async () => {
    four();
    const drawing = switchStepsFoldLines(all, true);
    four();
    expect(await drawing).toBe(false);
    expect(stepsWithFoldLines(state().diagram)).toBe(0);
    expect(toasts.success).not.toHaveBeenCalled();
  });
});

describe('every step’s fold lines, switched', () => {
  it('are drawn together as one undo step, saying on how many steps, and taken away as one', async () => {
    four();
    expect(await switchAllFoldLines(true)).toBe(true);
    expect(stepsWithFoldLines(state().diagram)).toBe(2);
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Fold lines drawn on 2 steps', {});
    expect(analytics.trackDiagramFoldLinesDrawn).toHaveBeenCalledExactlyOnceWith('switch', 2);
    expect(await switchAllFoldLines(false)).toBe(true);
    expect(stepsWithFoldLines(state().diagram)).toBe(0);
    expect(analytics.trackDiagramFoldLinesSwitched.mock.calls).toEqual([
      ['on', 'diagram'],
      ['off', 'diagram'],
    ]);
    expect(state().diagramHistory.past.map(({ label }) => label)).toEqual([
      'Turn on automatic fold lines',
      'Turn off automatic fold lines',
    ]);
    expect(toasts.success).toHaveBeenCalledOnce();
    expect(await switchAllFoldLines(false)).toBe(false);
  });

  it('are for the steps to come in a diagram with none yet, and nothing is said of them', async () => {
    expect(state().diagram).toBeNull();
    expect(await switchAllFoldLines(true)).toBe(true);
    expect(state().diagram!.foldLines).toEqual({ on: true, steps: {} });
    expect(toasts.success).not.toHaveBeenCalled();
    expect(toasts.message).not.toHaveBeenCalled();
  });
});

describe('the author’s answer, asked whether to draw fold lines at all', () => {
  const setting = () => useSettingsStore.getState().diagramAutoFoldLines;
  /** The sheet and the book, the two that wait, and a question about the first. */
  const asked = () => {
    four();
    const steps = { sheet: {}, book: {} };
    useWorkspaceStore.setState({
      diagram: { ...state().diagram!, foldLines: { steps } },
      diagramFoldLineQuestion: 'sheet',
    });
  };

  it('yes draws them on the steps that waited, as one undo step, and is the setting', async () => {
    asked();
    await answerFoldLineQuestion('yes');
    expect(setting()).toBe(true);
    expect(state().diagramFoldLineQuestion).toBeNull();
    expect(state().diagram!.foldLines).toEqual({
      steps: { sheet: { on: true }, book: { on: true } },
    });
    expect([marks('sheet').length, marks('book').length]).toEqual([1, 1]);
    expect(state().diagramHistory.past.map(({ label }) => label)).toEqual(['Add fold lines']);
    expect(analytics.trackDiagramFoldLinesAsked).toHaveBeenCalledExactlyOnceWith('yes');
    expect(analytics.trackDiagramFoldLinesDrawn).toHaveBeenCalledExactlyOnceWith('question', 2);
  });

  it('no is the setting, and leaves the diagram as it is', async () => {
    asked();
    const { diagram } = state();
    await answerFoldLineQuestion('no');
    expect(setting()).toBe(false);
    expect(state().diagramFoldLineQuestion).toBeNull();
    expect(state().diagram).toBe(diagram);
    expect(analytics.trackDiagramFoldLinesAsked).toHaveBeenCalledExactlyOnceWith('no');
  });

  it('closed says neither, and is asked again another time', async () => {
    asked();
    const { diagram } = state();
    await answerFoldLineQuestion('closed');
    expect(setting()).toBeNull();
    expect(useSettingsStore.getState().diagramAutoFoldLinesPutOff).toBe(true);
    expect(state().diagramFoldLineQuestion).toBeNull();
    expect(state().diagram).toBe(diagram);
    expect(analytics.trackDiagramFoldLinesAsked).toHaveBeenCalledExactlyOnceWith('closed');
  });
});
