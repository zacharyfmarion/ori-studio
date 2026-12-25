import { describe, expect, it } from 'vitest';
import type { PicturePoint } from '../annotate/annotationModel';
import {
  DEFAULT_SIMULATED_VIEW,
  editStepAnnotations,
  stepById,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { foldLineStatus, foldLineVerbs } from './foldLineStatus';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternStep,
  type Drawn,
} from './foldLines.fixtures';
import { setFoldLines } from './foldLineSwitches';
import { settleFoldLines } from './settleFoldLines';

const CREASES: Drawn[] = [
  BOOK_CREASE,
  ['aux', [-0.5, 0.2], [0.5, 0.2]],
  ['aux', [-0.5, 0.3], [0.5, 0.3]],
  ['aux', [-0.5, -0.1], [0.5, -0.1]],
];
const PATTERNS = { blank: [], book: [BOOK_CREASE], creases: CREASES };
const sheet = () => patternStep('sheet', 'blank');
const book = (id = 'book', pattern: 'book' | 'creases' = 'book') => foldedStep(id, pattern, BOOK);

/** The steps with their lines drawn. */
const drawn = (...steps: DiagramStep[]) => {
  const plain = diagramOf(steps, PATTERNS);
  return settleFoldLines(
    plain,
    setFoldLines(
      plain,
      steps.map(({ id }) => id),
      true
    ),
    null
  );
};
const edit = (
  document: DiagramDocument,
  id: string,
  change: (marks: KnownDiagramAnnotation[]) => KnownDiagramAnnotation[]
) =>
  settleFoldLines(
    document,
    editStepAnnotations(document, id, (marks) => change([...marks])),
    null
  );
const say = (document: DiagramDocument, id: string) => {
  const { lines, removed, why, from } = foldLineStatus(document, stepById(document, id)!);
  return [why ?? lines, removed, from?.id ?? null];
};
const valley = (id: string, from: PicturePoint, to: PicturePoint): KnownDiagramAnnotation => ({
  id,
  kind: 'valley-line',
  from,
  to,
});

describe('what is said of a step’s fold lines', () => {
  const document = drawn(sheet(), book(), book('creases', 'creases'));

  it('is how many it has and the step they are from, or why it has none', () => {
    expect(say(document, 'sheet')).toEqual([1, 0, 'book']);
    expect(say(document, 'book')).toEqual([3, 0, 'creases']);
    expect(say(document, 'creases')).toEqual(['no-next', 0, null]);
    expect(say(drawn(book(), book('again')), 'book')).toEqual(['no-new-fold', 0, 'again']);
  });

  it('counts the lines taken away, and one moved as still there', () => {
    const fewer = edit(document, 'book', ([, ...rest]) => rest);
    expect(say(fewer, 'book')).toEqual([2, 1, 'creases']);
    const moved = edit(fewer, 'book', ([line, ...rest]) => [
      { ...line!, to: [line!.to[0], line!.to[1] + 0.1] },
      ...rest,
    ]);
    expect(say(moved, 'book')).toEqual([2, 1, 'creases']);
    expect(
      say(
        edit(moved, 'book', () => []),
        'book'
      )
    ).toEqual(['removed', 3, 'creases']);
  });

  it('is that they are the author’s own where theirs run along every fold', () => {
    const own = diagramOf(
      [{ ...sheet(), annotations: [valley('own', [0.5, 0.02], [0.5, 0.98])] }, book()],
      PATTERNS
    );
    const on = settleFoldLines(own, setFoldLines(own, ['sheet'], true), null);
    expect(say(on, 'sheet')).toEqual(['own', 0, 'book']);
  });

  it('is that there are too many, or that they were taken away where no note was kept of it', () => {
    const marks = Array.from({ length: 500 }, (_, index) =>
      valley(`own-${index}`, [0, 0], [0.1, 0])
    );
    const full = diagramOf([{ ...sheet(), annotations: marks }, book()], PATTERNS);
    const on = settleFoldLines(full, setFoldLines(full, ['sheet'], true), null);
    expect(say(on, 'sheet')).toEqual(['too-many', 0, 'book']);
    const bare = editStepAnnotations(document, 'sheet', () => []);
    expect(say(bare, 'sheet')).toEqual(['removed', 0, 'book']);
  });
});

describe('Add and Remove Fold Lines', () => {
  const verbs = (document: DiagramDocument, id: string) =>
    foldLineVerbs(document, stepById(document, id)!);

  it('are offered each on a step it has something to do on', () => {
    const plain = diagramOf([sheet(), book()], PATTERNS);
    expect(verbs(plain, 'sheet')).toEqual({ add: true, remove: false });
    const document = drawn(sheet(), book());
    expect(verbs(document, 'sheet')).toEqual({ add: false, remove: true });
    // On, with no step after it to draw anything for.
    expect(verbs(document, 'book')).toEqual({ add: false, remove: false });
  });

  it('are not offered where no line can be drawn: not flat, or with no crease pattern', () => {
    const turned = (render: DiagramCpRender): DiagramStep => {
      const step = book();
      return { ...step, source: { ...(step.source as DiagramCpSource), render } };
    };
    const simulated = turned({ mode: 'simulated', foldPercent: 50, view: DEFAULT_SIMULATED_VIEW });
    expect(verbs(diagramOf([simulated], PATTERNS), 'book')).toEqual({ add: false, remove: false });
    const card = { ...book(), source: null };
    expect(verbs(diagramOf([card], PATTERNS), 'book')).toEqual({ add: false, remove: false });
  });
});
