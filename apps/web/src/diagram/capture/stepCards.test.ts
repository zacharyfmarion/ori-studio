import { describe, expect, it } from 'vitest';
import type { TurnKind } from '../../lib/steps/turn';
import {
  createDiagram,
  createTurn,
  type DiagramEntry,
  type DiagramTurn,
} from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import { pagePoseWithCards } from './poseCarry';
import { cardOf, cardsBetween, undoneCards } from './stepCards';
import { storedTurnOf } from './stepTurn';

const VERTICAL: TurnKind = { kind: 'turn-over', axis: 'vertical' };
const HORIZONTAL: TurnKind = { kind: 'turn-over', axis: 'horizontal' };
const QUARTER_CW: TurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } };
const QUARTER_CCW: TurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'ccw' } };
const EXACT_CCW: TurnKind = {
  kind: 'rotate',
  rotate: { amount: 'degrees', degrees: 33.333, direction: 'ccw' },
};
const EXACT_CW: TurnKind = {
  kind: 'rotate',
  rotate: { amount: 'degrees', degrees: 33.333, direction: 'cw' },
};

const turn = (kind: TurnKind, id: string): DiagramTurn => createTurn(kind, () => id);

function diagramOf(steps: DiagramEntry[]) {
  return { ...createDiagram({ newId: () => 'diagram-1' }), steps };
}

/** a, over, b, a quarter clockwise and 33.333° back, c, over top to bottom, d, e. */
const DOCUMENT = diagramOf([
  cpStep('a'),
  turn(VERTICAL, 'turn-1'),
  cpStep('b'),
  turn(QUARTER_CW, 'turn-2'),
  turn(EXACT_CCW, 'turn-3'),
  cpStep('c'),
  turn(HORIZONTAL, 'turn-4'),
  cpStep('d'),
  cpStep('e'),
]);

describe('cardOf', () => {
  it('is the turn entry without its id', () => {
    expect(cardOf(turn(VERTICAL, 'turn-1'))).toEqual(VERTICAL);
    expect(cardOf(turn(EXACT_CCW, 'turn-3'))).toEqual(EXACT_CCW);
  });

  it('is none for a newer build’s card', () => {
    expect(cardOf({ ...turn(VERTICAL, 'turn-1'), unknown: { kind: 'spin' } })).toBeNull();
  });
});

describe('undoneCards', () => {
  it('reverses the cards, each rotation the other way and each turn-over as it was', () => {
    expect(undoneCards([VERTICAL, QUARTER_CW, EXACT_CCW, HORIZONTAL])).toEqual([
      HORIZONTAL,
      EXACT_CW,
      QUARTER_CCW,
      VERTICAL,
    ]);
    expect(undoneCards([])).toEqual([]);
  });

  it('undoes them twice back to the cards themselves', () => {
    const cards = [QUARTER_CW, VERTICAL, EXACT_CCW];
    expect(undoneCards(undoneCards(cards))).toEqual(cards);
  });

  it('takes every pose on the page back where the cards found it', () => {
    const cards = [VERTICAL, QUARTER_CW, EXACT_CCW, HORIZONTAL];
    for (const mirrored of [false, true]) {
      for (const degrees of [0, 30, 112.5, 359.99]) {
        const there = pagePoseWithCards({ mirrored, degrees }, cards);
        const back = pagePoseWithCards(there, undoneCards(cards));
        expect(back.mirrored).toBe(mirrored);
        expect(storedTurnOf(back.degrees)).toBe(degrees);
      }
    }
  });
});

describe('cardsBetween', () => {
  it('gives the symbols between, in order, when the source comes first', () => {
    expect(cardsBetween(DOCUMENT, 'a', 'c')).toEqual([VERTICAL, QUARTER_CW, EXACT_CCW]);
    expect(cardsBetween(DOCUMENT, 'a', 'd')).toEqual([VERTICAL, QUARTER_CW, EXACT_CCW, HORIZONTAL]);
    expect(cardsBetween(DOCUMENT, 'b', 'c')).toEqual([QUARTER_CW, EXACT_CCW]);
  });

  it('undoes them when the source comes after', () => {
    expect(cardsBetween(DOCUMENT, 'c', 'a')).toEqual([EXACT_CW, QUARTER_CCW, VERTICAL]);
    expect(cardsBetween(DOCUMENT, 'd', 'c')).toEqual([HORIZONTAL]);
  });

  it('has none between neighbours, or from a step to itself', () => {
    expect(cardsBetween(DOCUMENT, 'd', 'e')).toEqual([]);
    expect(cardsBetween(DOCUMENT, 'e', 'd')).toEqual([]);
    expect(cardsBetween(DOCUMENT, 'c', 'c')).toEqual([]);
  });

  it('cannot turn past a newer build’s card, either way, though one outside does not matter', () => {
    const locked = { ...turn(VERTICAL, 'turn-x'), unknown: { kind: 'spin' } };
    const document = diagramOf([
      cpStep('a'),
      locked,
      cpStep('b'),
      turn(QUARTER_CW, 'turn-2'),
      cpStep('c'),
    ]);
    expect(cardsBetween(document, 'a', 'c')).toBe('unknown-turn');
    expect(cardsBetween(document, 'c', 'a')).toBe('unknown-turn');
    expect(cardsBetween(document, 'b', 'c')).toEqual([QUARTER_CW]);
    expect(cardsBetween(document, 'c', 'b')).toEqual([QUARTER_CCW]);
  });

  it('is missing when either end is not a step of the diagram', () => {
    expect(cardsBetween(DOCUMENT, 'a', 'gone')).toBe('missing');
    expect(cardsBetween(DOCUMENT, 'gone', 'a')).toBe('missing');
    expect(cardsBetween(DOCUMENT, 'turn-1', 'c')).toBe('missing');
  });
});
