/** Which folds each step of a diagram's video plays, over small diagrams of one made-up sequence. */
import { describe, expect, it } from 'vitest';
import { foldNodeDigest } from '../../fold/document/foldDigest';
import type { FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import { precreaseAt, sequenceOf, step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import {
  createDiagram,
  createStep,
  createTurn,
  type DiagramDocument,
  type DiagramEntry,
} from '../document/diagramDocument';
import { cpStep, foldStepStep, linkedNow } from '../document/diagramSteps.fixtures';
import {
  diagramVideoScript,
  diagramVideoSteps,
  linkedFoldSteps,
  type DiagramVideoStates,
} from './diagramVideoSteps';

let made = 0;
const newId = () => `entry-${(made += 1)}`;

/** Pictures of the sequence before a step folds, or a run of steps, and after one has. */
const before = (step: string, through?: string) =>
  foldStepStep(newId(), {
    sequence: 'fold-a',
    step,
    moment: 'before',
    ...(through && { through }),
  });
const after = (step: string) =>
  foldStepStep(newId(), { sequence: 'fold-a', step, moment: 'after' });
const elsewhere = () => foldStepStep(newId(), { sequence: 'fold-b', step: 'a' });
const unlinked = () => cpStep(newId());
const empty = () => createStep(newId);
const turn = () => createTurn({ kind: 'turn-over', axis: 'vertical' }, newId);

const diagramOf = (steps: DiagramEntry[]): DiagramDocument => ({ ...createDiagram(), steps });

/** Steps that fold from one another in turn; those named `t…` only turn the model. */
function chain(...ids: string[]): FoldSequenceDocument {
  return sequenceOf(
    ids.map((id, k) =>
      step(
        id,
        ids[k - 1] ?? null,
        id.startsWith('t') ? { kind: 'turn', axis: 'vertical' } : valleyAt(0.5)
      )
    )
  );
}

/** What a step folds to is told by all that was folded on the way there. */
const stateIn = (sequence: FoldSequenceDocument) => (step: string | null) =>
  step === null ? 'the sheet' : foldNodeDigest(sequence, step)!;

/** Those pictures, taken of the sequence as it is there. */
const takenOf = (sequence: FoldSequenceDocument, entries: DiagramEntry[]) =>
  linkedNow(entries, sequence, stateIn(sequence));

/** What Fold has, but for the steps that do not fold. */
function statesOf(sequence: FoldSequenceDocument, broken: string[] = []): DiagramVideoStates {
  const steps = sequence.steps.map(({ id }) => id).filter((id) => !broken.includes(id));
  return new Map([null, ...steps].map((step) => [step, stateIn(sequence)(step)]));
}

/** The video of pictures as they are, a line for each step: {@link videoOf}. */
const linesOf = (
  entries: DiagramEntry[],
  sequence: FoldSequenceDocument | null,
  states: DiagramVideoStates
) =>
  diagramVideoSteps(diagramOf(entries), sequence, states).map(
    ({ number, paper, apart, outdated }) => {
      const folds = paper?.folds.map(({ id }) => id) ?? [];
      const shows = paper ? (paper.from ?? 'sheet') : outdated ? 'outdated' : 'alone';
      return [apart ? '|' : [], number ?? 'turn', shows, folds.length > 0 ? ['>', folds] : []]
        .flat(2)
        .join(' ');
    }
  );

/**
 * The video of pictures taken of the sequence as it is now, a line for each of
 * its steps: its number, the state it starts in and the steps it folds; with no
 * paper `alone`, or `outdated` where the picture is of some that Fold has no
 * longer. After a bar where it starts anew. `broken` are steps of the sequence
 * that do not fold.
 */
const videoOf = (entries: DiagramEntry[], sequence: FoldSequenceDocument, broken?: string[]) =>
  linesOf(takenOf(sequence, entries), sequence, statesOf(sequence, broken));

describe('what a step plays', () => {
  it.each<[string, DiagramEntry[], string[]]>([
    [
      'its fold, on to the next picture',
      [before('a'), before('b'), before('c')],
      ['1 sheet > a', '2 a > b', '3 b > c'],
    ],
    [
      'the steps after that which no picture shows',
      [before('a'), before('d'), after('e')],
      ['1 sheet > a b c', '2 c > d e', '3 e'],
    ],
    [
      'the run its picture draws as one',
      [before('a', 'c'), before('d', 'e')],
      ['1 sheet > a b c', '2 c > d e'],
    ],
    [
      'what comes after its picture, where that shows a step folded already',
      [after('a'), before('c'), after('c'), after('e')],
      ['1 a > b', '2 b > c', '3 c > d e', '4 e'],
    ],
    [
      'nothing, where the next picture shows the same paper',
      [after('a'), before('b'), before('b')],
      ['1 a', '2 a', '3 a > b'],
    ],
    [
      'its own folds and no more, where the next picture is not of the sequence',
      [before('a', 'b'), unlinked(), after('c'), elsewhere()],
      ['1 sheet > a b', '| 2 alone', '| 3 c', '| 4 outdated'],
    ],
    [
      'its own folds, where the next picture is of an earlier step',
      [before('c'), before('a'), before('b')],
      ['1 b > c', '| 2 sheet > a', '3 a > b'],
    ],
    [
      'everything on the way to a picture that was moved up, those pictured further on too',
      [before('a'), before('d'), before('b'), before('c')],
      ['1 sheet > a b c', '2 c > d', '| 3 a > b', '4 b > c'],
    ],
  ])('%s', (_name, entries, expected) => {
    expect(videoOf(entries, chain('a', 'b', 'c', 'd', 'e'))).toEqual(expected);
  });

  it('is on the branch its picture is on, or on the way to where the next one is', () => {
    const branched = sequenceOf([
      step('a', null),
      step('b', 'a'),
      step('c', 'b'),
      step('x', 'a'),
      step('y', 'x'),
    ]);
    expect(videoOf([before('a'), before('c'), before('y'), after('y')], branched)).toEqual([
      '1 sheet > a b',
      '2 b > c',
      '| 3 x > y',
      '4 y',
    ]);
    expect(videoOf([before('a'), before('y')], branched)).toEqual(['1 sheet > a x', '2 x > y']);
  });

  it('leaves out the turns of the sequence, whose paper goes on all the same', () => {
    const turned = chain('a', 't1', 'b', 't2', 'c');
    expect(videoOf([before('a'), before('c')], turned)).toEqual(['1 sheet > a b', '2 t2 > c']);
    // A step with only a turn to play stands still.
    expect(videoOf([after('a'), before('b')], turned)).toEqual(['1 a', '2 t1 > b']);
    expect(videoOf([before('t1'), before('b')], turned)).toEqual(['1 a', '2 t1 > b']);
  });
});

describe('a step the video has less of', () => {
  it('stands alone with its picture, where its step is gone or it was never linked', () => {
    const entries = [before('a'), before('gone'), before('b'), unlinked()];
    expect(videoOf(entries, chain('a', 'b'))).toEqual([
      '1 sheet > a',
      '| 2 outdated',
      '| 3 a > b',
      '| 4 alone',
    ]);
    expect(linesOf(entries, null, new Map())).toEqual([
      '1 outdated',
      '| 2 outdated',
      '| 3 outdated',
      '| 4 alone',
    ]);
  });

  it('stands alone where its picture is of other paper than Fold has there now', () => {
    const was = sequenceOf([step('a', null, valleyAt(0.4)), step('b', 'a'), step('c', 'b')]);
    const now = chain('a', 'b', 'c');
    const entries = [
      ...takenOf(was, [before('a'), before('b')]),
      ...takenOf(now, [before('c'), after('c')]),
    ];
    expect(linesOf(entries, now, statesOf(now))).toEqual([
      '1 sheet',
      '| 2 outdated',
      '| 3 b > c',
      '4 c',
    ]);
  });

  it('goes on from the paper it has to the next picture, but not by folds of its own that have changed', () => {
    const was = sequenceOf([step('a', null), step('b', 'a', valleyAt(0.4)), step('c', 'b')]);
    const now = chain('a', 'b', 'c');
    const [changed] = takenOf(was, [before('b')]);
    const video = (...rest: DiagramEntry[]) =>
      linesOf([changed!, ...takenOf(now, rest)], now, statesOf(now));
    expect(video(before('c'))).toEqual(['1 a > b', '2 b > c']);
    expect(video(before('a'))).toEqual(['1 a', '| 2 sheet > a']);
    expect(video()).toEqual(['1 a']);
  });

  it('stands still on the paper it has, where what it tells to fold is gone or does not fold', () => {
    const four = chain('a', 'b', 'c', 'd');
    expect(videoOf([before('a'), before('b', 'gone')], four)).toEqual(['1 sheet > a', '2 a']);
    expect(videoOf([before('b'), before('c'), before('d'), after('d')], four, ['c', 'd'])).toEqual([
      '1 a > b',
      '2 b',
      '| 3 outdated',
      '| 4 outdated',
    ]);
    expect(videoOf([before('b', 'd')], four, ['c', 'd'])).toEqual(['1 a']);
  });

  it('is left out with nothing to show, and the others keep their numbers', () => {
    const uncaptured = foldStepStep(newId(), { sequence: 'fold-a', step: 'b' }, null);
    expect(videoOf([before('a'), empty(), uncaptured, empty()], chain('a', 'b'))).toEqual([
      '1 sheet > a',
      '3 a > b',
    ]);
  });
});

describe('a turn between steps', () => {
  it.each<[string, DiagramEntry[], string[]]>([
    [
      'turns the paper the one before it left',
      [before('a'), turn(), before('b')],
      ['1 sheet > a', 'turn a', '2 a > b'],
    ],
    [
      'turns it once more after another turn, and after the last step',
      [before('a'), turn(), turn(), before('b'), turn()],
      ['1 sheet > a', 'turn a', 'turn a', '2 a > b', 'turn b'],
    ],
    [
      'turns the sheet that nothing has folded yet',
      [before('a'), turn(), before('a')],
      ['1 sheet', 'turn sheet', '2 sheet > a'],
    ],
    [
      'is its symbol alone where there is no paper to turn',
      [turn(), before('a'), unlinked(), turn(), before('b')],
      ['turn alone', '| 1 sheet > a', '| 2 alone', '| turn alone', '| 3 a > b'],
    ],
    [
      'turns the paper before a step that starts anew',
      [before('b'), turn(), before('a'), turn(), unlinked()],
      ['1 a > b', 'turn b', '| 2 sheet > a', 'turn a', '| 3 alone'],
    ],
    [
      'is left out where a newer build made it',
      [before('a'), { ...turn(), unknown: { kind: 'flip' } }, before('b')],
      ['1 sheet > a', '2 a > b'],
    ],
  ])('%s', (_name, entries, expected) => {
    expect(videoOf(entries, chain('a', 'b'))).toEqual(expected);
  });
});

describe('the script', () => {
  function scriptOf(
    entries: DiagramEntry[],
    sequence: FoldSequenceDocument,
    page: Partial<DiagramDocument['page']> = {}
  ) {
    const blank = diagramOf(takenOf(sequence, entries));
    const document = { ...blank, page: { ...blank.page, ...page } };
    return diagramVideoScript(document, diagramVideoSteps(document, sequence, statesOf(sequence)));
  }

  it('has the time each step’s folds take, and says which steps start anew', () => {
    const sequence = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('t', 'a', { kind: 'turn', axis: 'vertical' }),
      step('b', 't', precreaseAt(0.25)),
    ]);
    const entries = [turn(), before('a'), turn(), before('b'), after('b'), unlinked()];
    expect(scriptOf([...entries, before('gone')], sequence)).toEqual({
      steps: [
        { number: null, folds: [] },
        { number: 1, folds: [1050], apart: true },
        { number: null, folds: [1400] },
        { number: 2, folds: [950, 950] },
        { number: 3, folds: [] },
        { number: 4, folds: [], apart: true },
        { number: 5, folds: [], apart: true, outdated: true },
      ],
    });
  });

  it('keeps the numbers of a diagram whose page hides them, and says not to write them', () => {
    const script = scriptOf([before('a')], chain('a'), { stepNumberDisplay: 'hidden' });
    expect(script).toEqual({ steps: [{ number: 1, folds: [1050] }], hidesNumbers: true });
  });

  it('quickens the folds of a long step to eight seconds, the gaps between them included', () => {
    const ids = Array.from({ length: 12 }, (_, k) => `s${k}`);
    const [long] = scriptOf([before('s0', 's11')], chain(...ids)).steps;
    const { folds } = long!;
    expect(folds).toHaveLength(12);
    expect(folds.reduce((sum, length) => sum + length, 11 * 170)).toBeCloseTo(8000);
  });
});

describe('the steps of the sequence the video needs', () => {
  it('are those its pictures are linked to and what they fold from, each once', () => {
    const entries = [before('b'), turn(), before('b', 'd'), after('f'), before('gone'), unlinked()];
    const sequence = chain('a', 'b', 'c', 'd', 'e', 'f', 'g');
    expect(linkedFoldSteps(diagramOf(entries), sequence)).toEqual(['a', 'b', 'd', 'e', 'f']);
  });

  it('are none for a diagram of other pictures, or with no sequence', () => {
    expect(linkedFoldSteps(diagramOf([unlinked(), elsewhere(), turn()]), chain('a'))).toEqual([]);
    expect(linkedFoldSteps(diagramOf([before('a')]), null)).toEqual([]);
  });
});
