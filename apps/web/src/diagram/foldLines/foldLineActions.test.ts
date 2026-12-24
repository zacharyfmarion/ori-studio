import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { stepById, type DiagramStep } from '../document/diagramDocument';
import { switchStepFoldLines, switchStepsFoldLines } from './foldLineActions';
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
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Fold lines drawn on 2 steps');
    expect(analytics.trackDiagramFoldLinesDrawn).toHaveBeenCalledOnce();
    expect(await switchStepsFoldLines(all, false)).toBe(true);
    expect(stepsWithFoldLines(state().diagram)).toBe(0);
    expect(toasts.success).toHaveBeenCalledOnce();
  });

  it('say so when none of the steps has any', async () => {
    four();
    expect(await switchStepsFoldLines(['across', 'again'], true)).toBe(true);
    expect(toasts.message).toHaveBeenCalledExactlyOnceWith('No fold lines to draw on these steps');
    expect(toasts.success).not.toHaveBeenCalled();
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
