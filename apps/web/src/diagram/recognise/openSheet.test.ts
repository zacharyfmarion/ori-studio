import { describe, expect, it } from 'vitest';
import type { DiagramStep } from '../document/diagramDocument';
import { cpStep, fixedPicture, referencesStep } from '../document/diagramSteps.fixtures';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternStep,
  type Drawn,
} from '../foldLines/foldLines.fixtures';
import { showsOpenSheet } from './openSheet';
import type { PatternStep } from './stepPaper';

const [, FROM, TO] = BOOK_CREASE;
const ACROSS: Drawn = ['mountain', [-0.5, 0], [0.5, 0]];
const PATTERNS: Record<string, readonly Drawn[]> = {
  blank: [],
  creased: [['aux', FROM, TO]],
  book: [BOOK_CREASE],
  'book and across': [BOOK_CREASE, ACROSS],
  across: [ACROSS],
  'aside, creased': [['aux', [-0.25, -0.5], [-0.25, 0.5]]],
  'aside, creased on both sides': [
    ['aux', [-0.25, -0.5], [-0.25, 0.5]],
    ['aux', [0.25, -0.5], [0.25, 0.5]],
  ],
};

/** Whether the step named `asked` among these shows its sheet open. */
const isOpen = (steps: DiagramStep[], asked = 'asked') =>
  showsOpenSheet(diagramOf(steps, PATTERNS), steps.find(({ id }) => id === asked) as PatternStep);

const folded = (id = 'folded', pattern = 'book') => foldedStep(id, pattern, BOOK);
const pattern = (name: string, id = 'asked') => patternStep(id, name);

describe('a step shown as its crease pattern', () => {
  it('shows an open sheet where nothing on it is to be folded', () => {
    expect(isOpen([pattern('blank')])).toBe(true);
    // Whatever is on either side: the paper may have been unfolded.
    expect(isOpen([folded('before'), pattern('creased'), folded()])).toBe(true);
  });

  it('shows one with the folds the next step has made', () => {
    expect(isOpen([pattern('book'), folded()])).toBe(true);
    expect(isOpen([pattern('blank', 'before'), pattern('book'), folded()])).toBe(true);
    // They were folded and unfolded again: the next sheet has them as creases.
    expect(isOpen([pattern('book'), pattern('creased', 'next')])).toBe(true);
    // The sheet before it was planned in References.
    expect(isOpen([referencesStep('before'), pattern('book'), folded()])).toBe(true);
  });

  it('may show a model that is folded already, as all of its pattern', () => {
    // It was folded by the step before.
    expect(isOpen([folded('before'), pattern('book'), folded()])).toBe(false);
    // Part of what it draws was.
    expect(
      isOpen([
        foldedStep('before', 'across', BOOK),
        pattern('book and across'),
        folded('folded', 'book and across'),
      ])
    ).toBe(false);
    // Its view goes on in the next step.
    const steps = [pattern('book'), pattern('book and across', 'next')];
    expect(isOpen(steps)).toBe(false);
    expect(isOpen(steps, 'next')).toBe(false);
  });

  it('is not taken for one where the steps beside it do not say', () => {
    // Nothing comes after it, or something with no pattern.
    expect(isOpen([pattern('book')])).toBe(false);
    const drawn = (id: string): DiagramStep => ({
      ...cpStep(id, undefined, fixedPicture()),
      source: null,
    });
    expect(isOpen([pattern('book'), drawn('next')])).toBe(false);
    expect(isOpen([drawn('before'), pattern('book'), folded()])).toBe(false);
    // The next step has not folded all of it.
    expect(isOpen([pattern('book and across'), folded()])).toBe(false);
    // Its own pattern is gone.
    expect(isOpen([pattern('nowhere'), folded()])).toBe(false);
  });

  it('shows one from behind under creases drawn as from the front, where they are the same there', () => {
    const behind = (name: string) => patternStep('asked', name, { render: { side: 'back' } });
    expect(isOpen([behind('blank')])).toBe(true);
    expect(isOpen([behind('creased')])).toBe(true);
    expect(isOpen([behind('aside, creased on both sides')])).toBe(true);
    expect(isOpen([behind('aside, creased')])).toBe(false);
    // With its creases turned over with it, they are where they are drawn.
    const flipped = patternStep('asked', 'aside, creased', {
      render: { side: 'back', flipCreases: true },
    });
    expect(isOpen([flipped])).toBe(true);
  });
});
