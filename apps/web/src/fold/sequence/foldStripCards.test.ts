import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import {
  regularPolygonShape,
  SQUARE_PAPER,
  type FoldLockedStep,
} from '../document/foldSequenceDocument';
import type { FoldRebaseNode, FoldRebaseOutcome } from '../document/foldRebase';
import type { FoldStepStatus } from '../document/foldReplay';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../session/foldSessionState';
import type { FoldSentenceStep } from '../stepSentence';
import { foldPathEntries } from './foldSequencePath';
import {
  foldRefoldedStatus,
  foldStripCards,
  foldStripPictures,
  type FoldStripCard,
  type FoldStripPending,
} from './foldStripCards';

const t = i18n.t.bind(i18n);

const node = (status: FoldSessionNode['status'], at?: string): FoldSessionNode => ({
  ...FOLD_PENDING_NODE,
  status,
  refusal: at ? { at, code: 'crease_not_found' } : null,
});

const VALLEY: FoldSentenceStep = {
  op: 'fold',
  direction: 'valley',
  line: { via: 'free' },
  scope: { kind: 'all' },
};
const TURN: FoldSentenceStep = { op: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } };

const locked: FoldLockedStep = { id: 'l', parent: 'b', unknown: { op: { kind: 'sink' } } };
const document = sequenceOf([
  step('a', null, valleyAt(0.5)),
  step('t', 'a', { kind: 'turn', axis: 'vertical' }),
  step('b', 't', valleyAt(0.25)),
  step('b2', 't', valleyAt(0.75)),
  locked,
]);

function strip(
  nodes: Record<string, FoldSessionNode>,
  cursor: number,
  pending: FoldStripPending | null = null,
  words: readonly FoldSentenceStep[] = [{ op: 'unknown' }, VALLEY, TURN, VALLEY, { op: 'unknown' }]
) {
  const entries = foldPathEntries(
    document,
    ['a', 't', 'b', 'l'],
    node('ok'),
    new Map(Object.entries(nodes)),
    FOLD_PENDING_NODE
  );
  return foldStripCards(t, {
    paper: SQUARE_PAPER,
    entries,
    words,
    pictures: entries.map(() => null),
    cursor,
    pending,
  });
}

const OK = { a: node('ok'), t: node('ok'), b: node('ok'), l: node('locked') };

describe('foldStripCards', () => {
  it('draws the sheet, then each step numbered or badged, with its sentence and its branches', () => {
    const { cards, active } = strip(OK, 2);
    expect(cards.map((card) => [card.number, card.badge, card.kind, card.state])).toEqual([
      [0, 'Sheet', 'fold', undefined],
      [1, 'Valley', 'fold', undefined],
      [null, 'Turn over', 'turn-over', undefined],
      [2, 'Valley', 'fold', undefined],
      [3, 'Newer', 'fold', 'locked'],
    ]);
    expect(cards[0]?.sentence).toBe('Start with a square, front side up.');
    expect(cards[2]?.sentence).toBe('Turn over, side to side.');
    expect(cards[3]?.ways).toEqual({ count: 2, index: 0 });
    expect(active).toBe(2);
  });

  it('says a step’s standing in its frame and its badge', () => {
    const { cards } = strip(
      { a: node('changed'), t: node('pending'), b: node('broken', 'b'), l: node('broken', 'b') },
      0
    );
    expect(cards.slice(1).map((card) => [card.state, card.badge])).toEqual([
      ['changed', 'Changed'],
      ['pending', 'Turn over'],
      ['blocked', 'Broken'],
      // Under a broken step: its own inputs may be fine, so it keeps its badge.
      ['blocked', 'Newer'],
    ]);
  });

  it('puts the step being folded after the step it folds from, as the active card, numbered on', () => {
    const preview: FoldStripPending = {
      refused: false,
      words: VALLEY,
      picture: null,
      placement: 'append',
    };
    const { cards, active } = strip(OK, 4, preview);
    expect(cards).toHaveLength(6);
    expect(active).toBe(5);
    expect(cards[5]).toMatchObject({
      number: 4,
      badge: 'Preview',
      state: 'preview',
      tag: 'Next',
      entry: null,
    });
    expect(cards.some((card) => card.dimmed)).toBe(false);
  });

  it('says the step being folded starts a branch, and dims the steps it leaves where they are', () => {
    const branch = strip(OK, 1, {
      refused: false,
      words: VALLEY,
      picture: null,
      placement: 'branch',
    });
    expect(branch.active).toBe(2);
    expect(branch.cards[2]).toMatchObject({ number: 2, state: 'new-branch', tag: 'New branch' });
    // The path goes on after it, numbered as it was, and receded: none of it is on the new branch.
    expect(branch.cards.map((card) => [card.number, card.dimmed ?? false])).toEqual([
      [0, false],
      [1, false],
      [2, false],
      [null, true],
      [2, true],
      [3, true],
    ]);
    // Receding is no standing: a locked step stays locked.
    expect(branch.cards[5]?.state).toBe('locked');
  });

  it('says the step being folded goes in before the next step, and numbers the path on after it', () => {
    const insert = strip(
      OK,
      1,
      { refused: false, words: VALLEY, picture: null, placement: 'insert' },
      [
        { op: 'unknown' },
        VALLEY,
        TURN,
        // Before the insert, and after it: only a step from the insert on is renumbered.
        { op: 'unfold-to', sheet: false, number: 1 },
        { op: 'repeat', count: 1, earlier: { first: 2, last: 2 } },
      ]
    );
    expect(insert.active).toBe(2);
    expect(insert.cards[2]).toMatchObject({ number: 2, state: 'preview', tag: 'Insert' });
    expect(insert.cards.map((card) => [card.number, card.dimmed ?? false])).toEqual([
      [0, false],
      [1, false],
      [2, false],
      [null, false],
      [3, false],
      [4, false],
    ]);
    expect(insert.cards[4]?.sentence).toBe('Return to step 1, keeping all creases.');
    expect(insert.cards[5]?.sentence).toBe('Repeat step 3 on the other side.');
  });

  it('leaves the path as it is for a step rebuilt in place, or refused', () => {
    const rebuilt = strip(OK, 1, { refused: false, words: VALLEY, picture: null, placement: null });
    expect(rebuilt.cards[2]).toMatchObject({ number: 2, state: 'preview', tag: 'Next' });
    expect(rebuilt.cards.map((card) => card.number)).toEqual([0, 1, 2, null, 2, 3]);
    expect(rebuilt.cards.some((card) => card.dimmed)).toBe(false);

    const refused = strip(OK, 4, {
      refused: true,
      words: TURN,
      picture: null,
      placement: 'branch',
    });
    expect(refused.cards[5]).toMatchObject({
      number: null,
      kind: 'turn-over',
      badge: 'Blocked',
      state: 'blocked',
    });
    // It will be nothing once committed: there is nothing to commit.
    expect(refused.cards[5]).not.toHaveProperty('tag');
    // Nor does it move the path: a refused insert numbers nothing on, a refused branch dims nothing.
    for (const placement of ['insert', 'branch'] as const) {
      const cards = strip(OK, 1, { refused: true, words: VALLEY, picture: null, placement }).cards;
      expect(cards.map((card) => [card.number, card.dimmed ?? false])).toEqual([
        [0, false],
        [1, false],
        [2, false],
        [null, false],
        [2, false],
        [3, false],
      ]);
    }
  });

  describe('while an insert folds the later steps again', () => {
    const INSERTING: FoldStripPending = {
      refused: false,
      words: VALLEY,
      picture: null,
      placement: 'insert',
    };
    /** A step the refold has folded again: how it came out, and what the written sequence's replay says of it. */
    const refolded = (
      id: string,
      outcome: FoldRebaseOutcome,
      status: FoldStepStatus = 'ok'
    ): FoldRebaseNode<FoldEngineStateHandle> => {
      const lands = status === 'ok' || status === 'changed';
      return {
        id,
        outcome,
        before: 'ok',
        replay: {
          status,
          path: `fh1:${id}`,
          state: lands ? { generation: 1, id: id.length } : null,
          fingerprint: lands ? `fs1:${id}` : null,
          refusal: lands ? null : { at: id, code: 'crease_not_found' },
        },
        placed: outcome === 'same',
      };
    };
    const during = (nodes: FoldRebaseNode<FoldEngineStateHandle>[]) =>
      foldStripCards(t, {
        paper: SQUARE_PAPER,
        entries: foldPathEntries(
          document,
          ['a', 't', 'b', 'l'],
          node('ok'),
          new Map(Object.entries(OK)),
          FOLD_PENDING_NODE
        ),
        words: [{ op: 'unknown' }, VALLEY, TURN, VALLEY, { op: 'unknown' }],
        pictures: [null, null, null, null, null],
        cursor: 1,
        pending: INSERTING,
        refolded: new Map(nodes.map((each) => [each.id, each])),
      }).cards;
    const standing = (cards: FoldStripCard[]) =>
      cards.map((card) => [card.number, card.state, card.badge, card.tag ?? null]);

    it('shows the crease as the card tagged Insert, and each later step as still folding until the refold reaches it', () => {
      expect(standing(during([]))).toEqual([
        [0, undefined, 'Sheet', null],
        [1, undefined, 'Valley', null],
        // The crease, numbered as it will be.
        [2, 'preview', 'Preview', 'Insert'],
        // The later steps, numbered as they will be once it is written: a locked step still folds too.
        [null, 'pending', 'Turn over', null],
        [3, 'pending', 'Valley', null],
        [4, 'pending', 'Newer', null],
      ]);
    });

    it('says a later step changed where it lands otherwise, broke where it no longer folds, and blocked under one that broke', () => {
      expect(
        standing(during([refolded('t', 'same'), refolded('b', 'differs', 'changed')]))
      ).toEqual([
        [0, undefined, 'Sheet', null],
        [1, undefined, 'Valley', null],
        [2, 'preview', 'Preview', 'Insert'],
        [null, undefined, 'Turn over', null],
        [3, 'changed', 'Changed', null],
        [4, 'pending', 'Newer', null],
      ]);
      expect(
        standing(
          during([
            refolded('t', 'same'),
            refolded('b', 'broken', 'broken'),
            refolded('l', 'inherited', 'broken'),
          ])
        ).slice(3)
      ).toEqual([
        [null, undefined, 'Turn over', null],
        [3, 'blocked', 'Broken', null],
        [4, 'blocked', 'Newer', null],
      ]);
      // A step that lands with nothing to judge it by stands as the written sequence's replay will say.
      expect(standing(during([refolded('b', 'unchecked', 'changed')]))[4]).toEqual([
        3,
        'changed',
        'Changed',
        null,
      ]);
    });

    it('pictures each later step as its refold landed it, none until it has, nor where it broke', () => {
      const entries = foldPathEntries(
        document,
        ['a', 't', 'b', 'l'],
        node('ok'),
        new Map(Object.entries(OK)),
        FOLD_PENDING_NODE
      );
      const nodes = new Map(
        [refolded('t', 'same'), refolded('b', 'broken', 'broken')].map((each) => [each.id, each])
      );
      const pictures = foldStripPictures(document, entries, 1, nodes);
      expect(pictures.map((picture) => picture?.key ?? null)).toEqual([
        null,
        null,
        'fs1:t',
        null,
        null,
      ]);
      expect(pictures[2]?.state).toEqual({ generation: 1, id: 1 });
      // With no insert under way, every card pictures its step's own replay.
      expect(foldStripPictures(document, entries, 1, null)).toEqual([null, null, null, null, null]);
    });

    it('reads a step with no word from the refold as still folding, and one that folds as it did as it will stand', () => {
      expect(foldRefoldedStatus(undefined)).toBe('pending');
      expect(foldRefoldedStatus(refolded('b', 'same', 'changed'))).toBe('changed');
      expect(foldRefoldedStatus(refolded('b', 'differs'))).toBe('changed');
      expect(foldRefoldedStatus(refolded('b', 'broken', 'broken'))).toBe('broken');
      expect(foldRefoldedStatus(refolded('b', 'inherited', 'broken'))).toBe('brokenAbove');
    });
  });

  it('says a polygon sheet by its sides, and the back up', () => {
    const entries = foldPathEntries(sequenceOf([]), [], node('ok'), new Map(), FOLD_PENDING_NODE);
    const { cards } = foldStripCards(t, {
      paper: { shape: regularPolygonShape(6)!, startSide: 'back' },
      entries,
      words: [{ op: 'unknown' }],
      pictures: [null],
      cursor: 0,
      pending: null,
    });
    expect(cards[0]?.sentence).toBe('Start with a regular polygon of 6 sides, back side up.');
  });
});
