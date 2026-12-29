import { describe, expect, it } from 'vitest';
import { pastedAnnotations, annotationClipboard } from '../annotate/annotationClipboard';
import type { PicturePoint } from '../annotate/annotationModel';
import { isFoldLine } from '../document/cardMarks';
import {
  annotationsOutOfStep,
  duplicateStep,
  editStepAnnotations,
  insertSteps,
  keepStepAnnotations,
  moveStep,
  removeStepPicture,
  removeSteps,
  setLinkedPicture,
  setStepPicture,
  setStepText,
  stepById,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramIdFactory,
  type DiagramScenePicture,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';
import { olderCapture } from '../pictures/olderCapture.fixtures';
import { enlargeStep, unenlargeStep } from '../zoom/zoomFrames';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  DOOR_CREASES,
  DOORS,
  foldedStep,
  mirrored,
  patternStep,
  strip,
  withLines,
  type Drawn,
  type FoldedFace,
} from './foldLines.fixtures';
import {
  copyFoldLineSwitches,
  foldLineSwitch,
  setFoldLines,
  turnOnWaitingSteps,
} from './foldLineSwitches';
import { foldLinesToAskAbout, settleFoldLines, stepWithFoldLines } from './settleFoldLines';

/** The book folded across: a valley on the layer that lies face up, seen as one from here. */
const ACROSS: Drawn[] = [
  ['valley', [-0.5, 0], [0, 0]],
  ['mountain', [0, 0], [0.5, 0]],
];
/** The crease of the book before it is folded, and one across it. */
const MIDDLE: Drawn = ['aux', [0, -0.5], [0, 0.5]];
const OVER: Drawn = ['aux', [-0.5, 0.2], [0.5, 0.2]];
const PATTERNS = {
  blank: [],
  creased: [MIDDLE],
  both: [MIDDLE, OVER],
  book: [BOOK_CREASE],
  creasedBook: [BOOK_CREASE, OVER],
  across: [BOOK_CREASE, ...ACROSS],
  third: [BOOK_CREASE, ['valley', [-0.5, -0.2], [0, -0.2]], ['mountain', [0, -0.2], [0.5, -0.2]]],
  doors: DOOR_CREASES,
  halved: [...DOOR_CREASES, BOOK_CREASE],
} as const satisfies Record<string, readonly Drawn[]>;

/** The sheet, then the book, then the book folded across: a fold between each two. */
const sheet = () => patternStep('sheet', 'blank');
const book = (id = 'book') => foldedStep(id, 'book', BOOK);
const across = (id = 'across') => foldedStep(id, 'across', BOOK);
const third = (id = 'third') => foldedStep(id, 'third', BOOK);

let made = 0;
const newId: DiagramIdFactory = (kind) => `${kind}-new-${(made += 1)}`;
/** An edit settled, where steps new to fold lines have them on; `null` where their author has not said. */
const settle = (base: DiagramDocument, edited: DiagramDocument, turnsOn: boolean | null = true) =>
  settleFoldLines(base, edited, turnsOn, newId);
const empty = () => diagramOf([], PATTERNS);
/** Steps added to an empty diagram, in one edit. */
const drawn = (...steps: DiagramStep[]) => settle(empty(), { ...empty(), steps });
/** The same, by an author who has not said whether they want fold lines. */
const unasked = (...steps: DiagramStep[]) => settle(empty(), { ...empty(), steps }, null);

const of = (document: DiagramDocument, id: string) => stepById(document, id)!;
const stepOnly = (step: DiagramStep) => diagramOf([step], PATTERNS);
const marks = (document: DiagramDocument, id: string) =>
  of(document, id).annotations as KnownDiagramAnnotation[];
const lines = (document: DiagramDocument, id: string) =>
  marks(document, id).filter((mark) => isFoldLine(of(document, id), mark));
const removed = (document: DiagramDocument, id: string) =>
  foldLineSwitch(document, id)?.removed?.length ?? 0;
const valley = (id: string, from: PicturePoint, to: PicturePoint): KnownDiagramAnnotation => ({
  id,
  kind: 'valley-line',
  from,
  to,
});
const edit = (
  document: DiagramDocument,
  id: string,
  change: (annotations: readonly KnownDiagramAnnotation[]) => readonly KnownDiagramAnnotation[]
) => settle(document, editStepAnnotations(document, id, change));

describe('a step new to fold lines', () => {
  it('turns itself and the step before it on, and the fold it makes is drawn there', () => {
    const document = drawn(sheet(), book());
    expect(document.foldLines).toEqual({
      steps: { sheet: { on: true }, book: { on: true } },
    });
    const [line] = lines(document, 'sheet');
    expect(line).toMatchObject({ kind: 'valley-line', imported: 'untouched' });
    expect(line!.from[0]).toBeCloseTo(line!.to[0], 5);
    // Drawn on the picture the step has, so a build that takes them for its author's finds them in step.
    expect(of(document, 'sheet').annotatedPictureKey).toBe(of(document, 'sheet').picture!.key);
    expect(lines(document, 'book')).toEqual([]);
  });

  it('turns the step before it on in a diagram from before there were any', () => {
    const old = diagramOf([sheet(), book()], PATTERNS);
    expect(settle(old, setStepText(old, 'book', 'Fold'))).toEqual(setStepText(old, 'book', 'Fold'));
    const document = settle(old, insertSteps(old, [across()], 2));
    expect(Object.keys(document.foldLines!.steps)).toEqual(['across', 'book']);
    expect(lines(document, 'sheet')).toEqual([]);
    expect(lines(document, 'book')).toHaveLength(1);
  });

  it('leaves a step with mountain or valley lines of its author’s as it is, and one turned off', () => {
    const own = { ...book(), annotations: [valley('own', [0.1, 0.1], [0.4, 0.4])] };
    const old = diagramOf([sheet(), own], PATTERNS);
    const added = settle(old, insertSteps(old, [across()], 2));
    expect(foldLineSwitch(added, 'book')).toBeUndefined();
    expect(marks(added, 'book')).toHaveLength(1);

    const off = settle(old, setFoldLines(old, ['sheet'], false));
    const later = settle(off, insertSteps(removeSteps(off, ['book']), [book('new')], 1));
    expect(foldLineSwitch(later, 'sheet')).toEqual({ on: false });
    expect(marks(later, 'sheet')).toEqual([]);
  });

  it('is left without where new steps are, and so is the last step there', () => {
    const base = drawn(sheet(), book());
    const document = settle(base, insertSteps(base, [across()], 2), false);
    expect(document.foldLines).toBe(base.foldLines);
    expect([lines(document, 'sheet').length, lines(document, 'book').length]).toEqual([1, 1]);
    const later = settle(document, insertSteps(document, [third()], 3));
    expect(Object.keys(later.foldLines!.steps)).toEqual(['sheet', 'book', 'third', 'across']);
    expect(lines(later, 'across').length).toBeGreaterThan(0);
  });
});

describe('a step new to fold lines, while its author has not said whether they want any', () => {
  it('waits with the step before it, and nothing is drawn', () => {
    const document = unasked(sheet(), book());
    expect(document.foldLines).toEqual({ steps: { sheet: {}, book: {} } });
    expect([marks(document, 'sheet'), marks(document, 'book')]).toEqual([[], []]);
    // One before from a diagram older than fold lines waits too, and no other.
    const old = diagramOf([sheet(), book()], PATTERNS);
    const added = settle(old, insertSteps(old, [across()], 2), null);
    expect(added.foldLines).toEqual({ steps: { across: {}, book: {} } });
  });

  it('is asked about once an edit leaves it with a line to draw, the first of them', () => {
    const none = unasked(sheet());
    expect(foldLinesToAskAbout(empty(), none, null)).toBeNull();
    const document = settle(none, insertSteps(none, [book(), across()], 1), null);
    expect(foldLinesToAskAbout(none, document, null)).toBe('sheet');
    expect(lines(stepOnly(stepWithFoldLines(document, of(document, 'sheet'))!), 'sheet')).toEqual([
      expect.objectContaining({ kind: 'valley-line', imported: 'untouched' }),
    ]);

    // An edit that draws nothing new asks nothing; one that would, asks about where it would.
    const text = settle(document, setStepText(document, 'sheet', 'Fold in half'), null);
    expect(foldLinesToAskAbout(document, text, null)).toBeNull();
    const more = settle(text, insertSteps(text, [third()], 2), null);
    expect(foldLinesToAskAbout(text, more, null)).toBe('book');
  });

  it('stays the one asked about while it has a line to draw, and gives way once it has not', () => {
    const document = unasked(sheet(), book(), across());
    const more = settle(document, insertSteps(document, [third()], 2), null);
    expect(foldLinesToAskAbout(document, more, 'sheet')).toBe('sheet');
    const gone = settle(more, removeSteps(more, ['sheet']), null);
    expect(foldLinesToAskAbout(more, gone, 'sheet')).toBeNull();
    const own = settle(more, setFoldLines(more, ['sheet'], true), null);
    expect(foldLinesToAskAbout(more, own, 'sheet')).toBeNull();
  });

  it('has its lines drawn once they say yes, but where they have drawn their own since', () => {
    const document = unasked(sheet(), book(), across());
    const line = valley('own', [0.1, 0.1], [0.4, 0.4]);
    const own = settle(
      document,
      editStepAnnotations(document, 'sheet', () => [line]),
      null
    );
    expect(foldLinesToAskAbout(document, own, null)).toBeNull();
    const yes = settle(own, turnOnWaitingSteps(own));
    expect(yes.foldLines).toEqual({
      steps: { sheet: {}, book: { on: true }, across: { on: true } },
    });
    expect(marks(yes, 'sheet')).toEqual([line]);
    expect(lines(yes, 'book')).toHaveLength(1);
    expect(turnOnWaitingSteps(yes)).toBe(yes);
  });

  it('is turned on by the next step they add once they have, and one they turned off is not', () => {
    const document = unasked(sheet(), book());
    const said = settle(document, insertSteps(document, [across()], 2));
    // The sheet waits for the diagram's own switch, or its own.
    expect(said.foldLines).toEqual({
      steps: { sheet: {}, across: { on: true }, book: { on: true } },
    });

    const off = settle(document, setFoldLines(document, ['book'], false), null);
    const later = settle(off, insertSteps(off, [across()], 2));
    expect(foldLineSwitch(later, 'book')).toEqual({ on: false });
  });

  it('forgets that it waits with its pattern', () => {
    const document = unasked(sheet(), book());
    const bare = settle(document, removeStepPicture(document, 'book'), null);
    expect(bare.foldLines).toEqual({ steps: { sheet: {} } });
  });
});

describe('an edit that changes no picture', () => {
  it('leaves the lines, and the document it made, as they are', () => {
    const document = drawn(sheet(), book(), across());
    const edited = setStepText(document, 'sheet', 'Fold in half');
    expect(settle(document, edited)).toBe(edited);
    expect(settle(document, document)).toBe(document);
    const kept = keepStepAnnotations(document, 'book');
    expect(settle(document, kept)).toBe(kept);
  });
});

describe('an edit that changes which step follows', () => {
  it('draws the lines of the steps beside it again', () => {
    const document = drawn(sheet(), book(), across());
    const was = lines(document, 'book');
    const inserted = settle(document, insertSteps(document, [third()], 2));
    expect(lines(inserted, 'book')).toHaveLength(1);
    expect(lines(inserted, 'book')[0]!.from[1]).not.toBeCloseTo(was[0]!.from[1], 2);

    const taken = settle(inserted, removeSteps(inserted, ['third']));
    expect(lines(taken, 'book')[0]!.from[1]).toBeCloseTo(was[0]!.from[1], 6);

    const moved = settle(document, moveStep(document, 'book', 2));
    expect(lines(moved, 'book')).toEqual([]);
    expect(lines(moved, 'sheet').length).toBeGreaterThan(0);
  });

  it('forgets the switch of a step that is deleted', () => {
    const document = drawn(sheet(), book());
    const deleted = settle(document, removeSteps(document, ['sheet', 'book']));
    expect(deleted.foldLines).toBeUndefined();
  });
});

describe('a line its author changes', () => {
  it('stays deleted through every redraw, until the step is turned off and on', () => {
    const document = drawn(sheet(), book(), across());
    const deleted = edit(document, 'book', () => []);
    expect(marks(deleted, 'book')).toEqual([]);
    expect(removed(deleted, 'book')).toBe(1);

    const between = settle(deleted, insertSteps(deleted, [third()], 2));
    expect(lines(between, 'book')).toHaveLength(1);
    const back = settle(between, removeSteps(between, ['third']));
    expect(lines(back, 'book')).toEqual([]);

    const off = settle(back, setFoldLines(back, ['book'], false));
    const on = settle(off, setFoldLines(off, ['book'], true));
    expect(lines(on, 'book')).toHaveLength(1);
    expect(foldLineSwitch(on, 'book')).toEqual({ on: true });
  });

  it('stays deleted where it goes on along flaps, and the rest of the fold stays drawn', () => {
    // The left door is spread off the line: along the half behind them the fold is drawn on its edge, past it on the other's.
    const doors = foldedStep('doors', 'doors', [
      { paper: strip(-0.25, 0.25, -0.5, 0.2) },
      { ...DOORS[0], spread: [0.05, 0] },
      DOORS[1],
    ]);
    const document = drawn(doors, foldedStep('halved', 'halved', BOOK));
    const both = lines(document, 'doors');
    expect(both).toHaveLength(2);
    for (const line of both) {
      const deleted = edit(document, 'doors', (all) => all.filter(({ id }) => id !== line.id));
      const cleared = settle(
        deleted,
        setLinkedPicture(deleted, 'doors', {
          source: doors.source as DiagramCpSource,
          picture: { ...doors.picture! },
        })
      );
      expect(lines(cleared, 'doors')).toHaveLength(1);
      expect(lines(cleared, 'doors')[0]).toMatchObject({
        from: both.find(({ id }) => id !== line.id)!.from,
      });
    }
  });

  it('is theirs once moved, and no other is drawn in its place', () => {
    const document = drawn(sheet(), book(), across());
    const moved = edit(document, 'book', ([line]) => [
      { ...line!, from: [line!.from[0], 0.2], to: [line!.to[0], 0.2] },
    ]);
    expect(marks(moved, 'book')).toMatchObject([{ imported: 'edited' }]);
    expect(removed(moved, 'book')).toBe(1);
    const again = edit(moved, 'book', ([line]) => [
      { ...line!, from: [line!.from[0], 0.3], to: [line!.to[0], 0.3] },
    ]);
    expect(removed(again, 'book')).toBe(1);
    const between = settle(again, insertSteps(again, [third()], 2));
    const back = settle(between, removeSteps(between, ['third']));
    expect(marks(back, 'book')).toMatchObject([{ imported: 'edited' }]);
  });

  it('is not drawn along a line of their own, nor when they take theirs away', () => {
    const lone = drawn(sheet(), book());
    const line = drawn(sheet(), book(), across());
    const { from, to } = lines(line, 'book')[0]!;
    const own = edit(lone, 'book', () => [valley('own', from, to)]);
    const followed = settle(own, insertSteps(own, [across()], 2));
    expect(marks(followed, 'book').map(({ id }) => id)).toEqual(['own']);
    const gone = edit(followed, 'book', () => []);
    expect(marks(gone, 'book')).toEqual([]);
    expect(removed(gone, 'book')).toBe(1);
  });

  it('is still there when they draw along it, and when they take that line away', () => {
    const document = drawn(sheet(), book(), across());
    const [line] = lines(document, 'book');
    const over = edit(document, 'book', (all) => [...all, valley('own', line!.from, line!.to)]);
    expect(marks(over, 'book').map(({ id }) => id)).toEqual([line!.id, 'own']);
    const gone = edit(over, 'book', (all) => all.filter(({ id }) => id !== 'own'));
    expect(marks(gone, 'book')).toEqual([line]);
    expect(removed(gone, 'book')).toBe(0);
  });

  it('is theirs where they paste it', () => {
    const document = drawn(sheet(), book(), across());
    const copied = annotationClipboard(marks(document, 'book'), 'book');
    const pasted = edit(document, 'sheet', (all) => [
      ...all,
      ...pastedAnnotations(copied, 'sheet', newId, of(document, 'sheet')),
    ]);
    expect(marks(pasted, 'sheet').map(({ imported }) => imported)).toEqual([
      'untouched',
      undefined,
    ]);
  });
});

describe('a crease that the next step tells to make itself', () => {
  const creased = (...told: Drawn[]) => withLines(patternStep('creased', 'creased'), ...told);

  it('is drawn on the step before until its author draws it there, and again once they take that away', () => {
    const document = drawn(sheet(), creased());
    expect(lines(document, 'sheet')).toHaveLength(1);
    const told = edit(document, 'creased', () => creased(MIDDLE).annotations as never);
    expect(marks(told, 'sheet')).toEqual([]);
    expect(removed(told, 'sheet')).toBe(0);
    expect(
      lines(
        edit(told, 'creased', () => []),
        'sheet'
      )
    ).toHaveLength(1);
  });

  it('is the step before’s to make once a step is added that folds along it', () => {
    const document = drawn(sheet(), creased(MIDDLE));
    expect(marks(document, 'sheet')).toEqual([]);
    const more = settle(document, insertSteps(document, [book()], 2));
    expect(lines(more, 'sheet')).toHaveLength(1);
    expect(marks(settle(more, removeSteps(more, ['book'])), 'sheet')).toEqual([]);
  });

  it('is nothing to ask about', () => {
    const base = unasked(sheet());
    const added = (step: DiagramStep) => settle(base, insertSteps(base, [step], 1), null);
    expect(foldLinesToAskAbout(base, added(creased()), null)).toBe('sheet');
    expect(foldLinesToAskAbout(base, added(creased(MIDDLE)), null)).toBeNull();
    // Nor is a line drawn along no crease, which leaves the step before what it would get.
    const waits = added(creased());
    const line = valley('own', [0.1, 0.1], [0.4, 0.4]);
    const own = settle(
      waits,
      editStepAnnotations(waits, 'creased', () => [line]),
      null
    );
    expect(stepWithFoldLines(own, stepById(own, 'sheet')!)).not.toBeNull();
    expect(foldLinesToAskAbout(waits, own, null)).toBeNull();
  });

  it('is not one that it folds along, whoever draws the line for that', () => {
    const both = patternStep('both', 'both');
    const document = drawn(sheet(), both, foldedStep('book', 'creasedBook', BOOK));
    expect([lines(document, 'sheet').length, lines(document, 'both').length]).toEqual([2, 1]);
    const theirs = edit(document, 'both', ([line]) => [{ ...line!, to: [0.5, 0.9] }]);
    expect(marks(theirs, 'both')).toMatchObject([{ imported: 'edited' }]);
    expect(marks(theirs, 'sheet')).toEqual(marks(document, 'sheet'));
  });

  /** The next step folds along the crease, which leaves the sheet's own step to make it. */
  const folded = () => drawn(sheet(), creased(MIDDLE), book());

  it('is no longer drawn on the step before once that tells of something else', () => {
    const document = folded();
    expect(lines(document, 'sheet')).toHaveLength(1);
    const own = edit(document, 'sheet', (all) => [...all, valley('own', [0.1, 0.1], [0.4, 0.4])]);
    expect(marks(own, 'sheet').map(({ id }) => id)).toEqual(['own']);
    const back = edit(own, 'sheet', () => []);
    expect(lines(back, 'sheet')).toHaveLength(1);
    expect(removed(back, 'sheet')).toBe(0);
  });

  it('leaves the lines for others as their author has them', () => {
    const document = drawn(sheet(), withLines(patternStep('both', 'both'), MIDDLE));
    expect(lines(document, 'sheet')).toHaveLength(1);
    const moved = edit(document, 'sheet', ([line]) => [{ ...line!, from: [0, 0.1], to: [1, 0.1] }]);
    expect(marks(moved, 'sheet')).toMatchObject([{ imported: 'edited' }]);
    expect(removed(moved, 'sheet')).toBe(1);
  });

  it('stays taken away where its author moved the line for it, and then deletes that', () => {
    const moved = edit(folded(), 'sheet', ([line]) => [{ ...line!, from: [0.2, 0], to: [0.2, 1] }]);
    expect(marks(moved, 'sheet')).toMatchObject([{ imported: 'edited' }]);
    expect(removed(moved, 'sheet')).toBe(1);
    expect(
      marks(
        edit(moved, 'sheet', () => []),
        'sheet'
      )
    ).toEqual([]);
  });
});

describe('a step whose picture changes', () => {
  const linked = (step: DiagramStep) => ({
    source: step.source as DiagramCpSource,
    picture: step.picture,
  });

  it('has its lines drawn again for the new picture, never as its author’s', () => {
    const document = drawn(sheet(), book(), across());
    const back: FoldedFace[] = [
      { paper: BOOK[1]!.paper },
      { paper: BOOK[0]!.paper, lay: mirrored, side: 'back' },
    ];
    const turned = foldedStep('book', 'book', back, {
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 1 },
    });
    const after = settle(document, setLinkedPicture(document, 'book', linked(turned)));
    expect(lines(after, 'book')).toHaveLength(1);
    expect(marks(after, 'book')).toHaveLength(1);
    expect(annotationsOutOfStep(of(after, 'book'))).toBe(false);
  });

  it('keeps them, in step with its author’s marks, when it is captured again as it was', () => {
    const older = { ...book(), picture: olderCapture(book().picture as DiagramScenePicture) };
    const own = edit(drawn(sheet(), older, across()), 'book', (all) => [
      ...all,
      valley('own', [0.1, 0.9], [0.2, 0.95]),
    ]);
    const after = settle(own, setLinkedPicture(own, 'book', linked(book())));
    expect(of(after, 'book').picture?.key).not.toBe(of(own, 'book').picture?.key);
    expect(lines(after, 'book')).toHaveLength(1);
    expect(marks(after, 'book')).toEqual(marks(own, 'book'));
    expect(annotationsOutOfStep(of(after, 'book'))).toBe(false);
  });

  it('leaves its author’s marks saying the picture changed, whatever the lines do', () => {
    const document = drawn(sheet(), book(), across());
    const own = edit(document, 'book', (all) => [...all, valley('own', [0.1, 0.9], [0.2, 0.95])]);
    const unfolded = foldedStep('book', 'blank', [{ paper: strip(-0.5, 0.5) }]);
    const after = settle(own, setLinkedPicture(own, 'book', linked(unfolded)));
    expect(annotationsOutOfStep(of(after, 'book'))).toBe(true);
    expect(marks(after, 'book').some(({ id }) => id === 'own')).toBe(true);
    // Editing a line of the app's says nothing of theirs.
    const changed = edit(after, 'book', (all) =>
      all.map((mark) => (mark.id === 'own' ? mark : { ...mark, kind: 'mountain-line' }))
    );
    expect(marks(changed, 'book').some(({ imported }) => imported === 'edited')).toBe(true);
    expect(annotationsOutOfStep(of(changed, 'book'))).toBe(true);
  });

  it('loses them with its pattern, and keeps the ones its author changed', () => {
    const changed = edit(drawn(sheet(), book()), 'sheet', ([line]) => [
      { ...line!, kind: 'mountain-line' },
    ]);
    const both = edit(drawn(sheet(), book(), across()), 'book', (all) => [
      ...all,
      valley('own', [0.1, 0.9], [0.2, 0.95]),
    ]);
    for (const without of [
      removeStepPicture(both, 'book'),
      setStepPicture(both, 'book', {
        id: 'upload',
        kind: 'raster',
        src: 'data:image/png;base64,',
        widthPx: 10,
        heightPx: 10,
        bytes: 1,
      }),
    ]) {
      const after = settle(both, without);
      expect(marks(after, 'book').map(({ id }) => id)).toEqual(['own']);
      expect(foldLineSwitch(after, 'book')).toBeUndefined();
    }
    const kept = settle(changed, removeStepPicture(changed, 'sheet'));
    expect(marks(kept, 'sheet').map(({ kind, imported }) => [kind, imported])).toEqual([
      ['mountain-line', undefined],
    ]);
  });

  it('has none while the next step has no crease pattern, and keeps its switch', () => {
    const document = drawn(sheet(), book());
    const fixed = settle(document, {
      ...document,
      steps: [of(document, 'sheet'), foldStepStep('book')],
    });
    expect(marks(fixed, 'sheet')).toEqual([]);
    expect(foldLineSwitch(fixed, 'sheet')).toEqual({ on: true });
  });
});

describe('a copy of a step', () => {
  it('has the lines, as the last one before the fold, with what its author took away', () => {
    const document = drawn(sheet(), book(), across());
    const copied = duplicateStep(document, 'book', newId)!;
    const after = settle(
      document,
      copyFoldLineSwitches(copied.document, [[copied.stepId, 'book']])
    );
    expect(marks(after, 'book')).toEqual([]);
    expect(lines(after, copied.stepId)).toHaveLength(1);

    const deleted = edit(document, 'book', () => []);
    const bare = duplicateStep(deleted, 'book', newId)!;
    const still = settle(deleted, copyFoldLineSwitches(bare.document, [[bare.stepId, 'book']]));
    expect(marks(still, bare.stepId)).toEqual([]);
  });
});

describe('turning fold lines on and off', () => {
  it('draws and takes away the lines of the steps asked, and no mark of their author’s', () => {
    const old = diagramOf([sheet(), book(), across()], PATTERNS);
    const on = settle(old, setFoldLines(old, ['sheet', 'book', 'across'], true));
    expect([lines(on, 'sheet').length, lines(on, 'book').length]).toEqual([1, 1]);
    expect(setFoldLines(on, ['sheet', 'nowhere'], true)).toBe(on);
    const own = edit(on, 'sheet', (all) => [...all, valley('own', [0.1, 0.2], [0.4, 0.2])]);
    const off = settle(own, setFoldLines(own, ['sheet'], false));
    expect(marks(off, 'sheet').map(({ id }) => id)).toEqual(['own']);
    expect(lines(off, 'book')).toHaveLength(1);
  });
});

describe('an enlarged step', () => {
  it('has its lines cut at its frame, and whole again once it is not enlarged', () => {
    const area: KnownDiagramAnnotation = {
      id: 'area',
      kind: 'zoom',
      from: [0.5, 0.3],
      to: [0.5, 0.3],
      radius: 0.2,
    };
    const document = drawn(sheet(), patternStep('close', 'blank'), book());
    const [whole] = lines(document, 'close');
    const marked = edit(document, 'sheet', () => [area]);
    const { document: near } = enlargeStep(marked, 'close', marked.assets);
    const enlarged = settle(marked, near);
    expect(of(enlarged, 'close').zoom?.frame).toEqual({
      centre: [0.5, 0.3],
      radius: expect.closeTo(0.2, 6),
    });
    const [cut] = lines(enlarged, 'close');
    // Past the frame at both ends, as a line cut there runs: not the whole crease in the window's units.
    const ends = [cut!.from[1], cut!.to[1]].sort((a, b) => a - b);
    expect(ends[0]).toBeGreaterThan(-0.1);
    expect(ends[1]).toBeLessThan(1.1);
    const back = settle(enlarged, unenlargeStep(enlarged, 'close', enlarged.assets));
    expect(lines(back, 'close').map(({ from, to }) => [from, to])).toEqual([
      [whole!.from, whole!.to],
    ]);
    expect(foldLineSwitch(back, 'close')).toEqual({ on: true });
  });
});

describe('the switches', () => {
  it('are kept for a step a newer build made, and one turned off, whatever its picture', () => {
    const document = drawn(sheet(), book());
    const off = settle(document, setFoldLines(document, ['book'], false));
    const bare = settle(off, removeStepPicture(off, 'book'));
    expect(foldLineSwitch(bare, 'book')).toEqual({ on: false });
    const newer: DiagramStep = { ...of(document, 'sheet'), source: null, unknown: { id: 'sheet' } };
    const locked = settle(document, { ...document, steps: [newer, of(document, 'book')] });
    expect(foldLineSwitch(locked, 'sheet')).toEqual({ on: true });
  });
});
