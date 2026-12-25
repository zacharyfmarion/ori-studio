import { describe, expect, it, vi } from 'vitest';
import { englishT } from '../../i18n/english.testSupport';
import type { DiagramStep } from '../document/diagramDocument';
import { BOOK, BOOK_CREASE, diagramOf, foldedStep, patternStep } from './foldLines.fixtures';
import type { FoldLineStatus } from './foldLineStatus';
import { allFoldLinesNote, foldLineNote } from './foldLineWords';

const status = vi.hoisted(() => ({ is: null as Partial<FoldLineStatus> | null }));
vi.mock('./foldLineStatus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./foldLineStatus')>();
  return {
    ...actual,
    foldLineStatus: (...asked: Parameters<typeof actual.foldLineStatus>) => ({
      ...actual.foldLineStatus(...asked),
      ...status.is,
    }),
  };
});

const steps: DiagramStep[] = [
  patternStep('sheet', 'blank'),
  foldedStep('book', 'book', BOOK),
  foldedStep('last', 'book', BOOK),
];
const document = diagramOf(steps, { blank: [], book: [BOOK_CREASE] });
/** What is said of the first step, its status as `is` has it: the next is step 2. */
const said = (is: Partial<FoldLineStatus>) => {
  status.is = is;
  return foldLineNote(document, steps[0]!, englishT());
};

describe('what is said of a step’s fold lines', () => {
  it('counts them, quietly, with the step they are from and how many were removed', () => {
    expect(said({ lines: 1, removed: 0, why: null })).toEqual({
      text: '1 line from step 2',
      kind: 'status',
    });
    expect(said({ lines: 10, removed: 0, why: null }).text).toBe('10 lines from step 2');
    expect(said({ lines: 8, removed: 2, why: null }).text).toBe('8 lines from step 2, 2 removed');
  });

  it('says why there are none, to be read, naming the step it is about', () => {
    const why = (why: FoldLineStatus['why']) => {
      const { text, kind } = said({ lines: 0, removed: 0, why });
      expect(kind).toBe('reason');
      return text;
    };
    expect(why('no-new-fold')).toBe('Step 2 makes no new fold');
    expect(why('hidden')).toBe('The folds to step 2 are hidden in this picture');
    expect(why('next-shows-folds')).toBe('Step 2 shows its own folds');
    expect(why('shows-folds')).toBe('This picture shows its own folds');
    expect(why('nothing-to-compare')).toBe('Step 2 has no crease pattern to compare');
    expect(why('another-design')).toBe('Step 2 is a different crease pattern');
    expect(why('needs-refresh')).toBe('Refresh this picture to draw them');
    expect(why('not-flat')).toBe('Only flat pictures can have them');
    expect(why('no-paper')).toBe('This picture can’t have them');
    expect(why('too-many')).toBe('Too many to draw');
    expect(why('own')).toBe('You drew these folds yourself');
    expect(why('removed')).toBe('You removed the lines from step 2');
  });

  it('says of the last step that they come with the next', () => {
    status.is = null;
    expect(foldLineNote(document, steps[2]!, englishT())).toEqual({
      text: 'Drawn once a step follows',
      kind: 'reason',
    });
  });
});

describe('what is said beside the diagram’s own switch', () => {
  const said = (checked: boolean | 'mixed', on: number, of: number) =>
    allFoldLinesNote({ checked, on, of }, englishT());

  it('is which steps differ from the rest, and nothing where none does', () => {
    expect(said(true, 8, 8)).toBe('');
    expect(said(false, 0, 8)).toBe('');
    expect(said(true, 0, 0)).toBe('');
    expect(said('mixed', 3, 8)).toBe('On for 3 of 8 steps');
    expect(said(true, 7, 8)).toBe('On for 7 of 8 steps');
    expect(said('mixed', 0, 8)).toBe('New steps only');
    expect(said('mixed', 8, 8)).toBe('Off for new steps');
  });
});
