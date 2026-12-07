import { describe, expect, it } from 'vitest';
import type { BrowserCard } from './referencesBrowserPlans';
import {
  browserSelection,
  pullableCards,
  shownCardIn,
  type BrowserSelection,
} from './referencesBrowserSelection';

/** A strip: folds 1–2, a turn-over, folds 3–4, the ending; card 4's picture does not read. */
function strip(): BrowserCard[] {
  const step = (index: number) =>
    ({
      card: { card: index },
      picture: { key: `p${index}` },
      way: null,
    }) as unknown as BrowserCard['step'];
  const card = (index: number, kind: BrowserCard['kind'], readable = true): BrowserCard => ({
    index,
    kind,
    number: kind === 'fold' ? index : null,
    badge: '',
    sentence: `card ${index}`,
    ways: null,
    step: readable ? step(index) : null,
  });
  return [
    card(0, 'fold'),
    card(1, 'fold'),
    card(2, 'turn-over'),
    card(3, 'fold'),
    card(4, 'fold', false),
    card(5, 'done'),
  ];
}
const indices = (pulled: readonly NonNullable<BrowserCard['step']>[]) =>
  pulled.map((step) => (step.card as unknown as { card: number }).card);

describe('the browser’s selection', () => {
  const press = (selection: BrowserSelection, index: number, range = false, finished = true) =>
    browserSelection.press(selection, strip(), index, { range, finished });
  const chosen = (selection: BrowserSelection) => [...selection.indices].sort((a, b) => a - b);

  it('adds a card with a press and takes it away with another, so many are chosen card by card', () => {
    let selection = press(browserSelection.empty(), 1);
    expect(chosen(selection)).toEqual([1]);
    selection = press(selection, 3);
    expect(chosen(selection)).toEqual([1, 3]);
    selection = press(selection, 1);
    expect(chosen(selection)).toEqual([3]);
    expect(selection).toMatchObject({ pivot: 1, focus: 1 });
  });

  it('adds with Shift every card from the last one pressed to this one, both included, either way', () => {
    const from = press(browserSelection.empty(), 0);
    expect(chosen(press(from, 3, true))).toEqual([0, 1, 2, 3]);
    // Backwards, and the earlier choices kept.
    const later = press(press(browserSelection.empty(), 5), 3);
    expect(chosen(press(later, 1, true))).toEqual([1, 2, 3, 5]);
    // The range's end is pressed: the next Shift+press reaches from there.
    expect(press(from, 3, true)).toMatchObject({ pivot: 3, focus: 3 });
  });

  it('takes a range away with Shift when the last press took its card away', () => {
    const all = browserSelection.all(strip(), true);
    const off = press(all, 1);
    expect(chosen(press(off, 3, true))).toEqual([0, 5]);
  });

  it('takes the Finished card into a range that reaches it, only from a plan that ran to its end', () => {
    const from = press(browserSelection.empty(), 3);
    // Card 4 does not read: passed over, not chosen.
    expect(chosen(press(from, 5, true))).toEqual([3, 5]);
    const stopped = browserSelection.press(from, strip(), 5, { range: true, finished: false });
    expect(chosen(stopped)).toEqual([3]);
    // Pressed alone, it takes the keyboard and changes nothing.
    const alone = browserSelection.press(browserSelection.empty(), strip(), 5, {
      range: false,
      finished: false,
    });
    expect(alone).toMatchObject({ indices: new Set(), focus: 5 });
    // A range to it still takes the cards up to it, and reaches on from where it began.
    const early = browserSelection.press(press(browserSelection.empty(), 1), strip(), 5, {
      range: true,
      finished: false,
    });
    expect(early).toMatchObject({ indices: new Set([1, 2, 3]), pivot: 1, focus: 5 });
  });

  it('starts a Shift+press with nothing pressed yet as a press', () => {
    expect(chosen(press(browserSelection.empty(), 2, true))).toEqual([2]);
  });

  it('opens on the card a replaced step was made from', () => {
    expect([...browserSelection.initial(3).indices]).toEqual([3]);
    expect(browserSelection.initial(null).indices.size).toBe(0);
  });

  it('moves the keyboard without choosing, over a card that does not read', () => {
    const cards = strip();
    const selection = press(browserSelection.empty(), 1);
    expect(browserSelection.moveTo(selection, 3)).toMatchObject({
      indices: new Set([1]),
      pivot: 1,
      focus: 3,
    });
    expect(browserSelection.step(cards, 3, 'next')).toBe(5);
    expect(browserSelection.step(cards, 5, 'next')).toBe(5);
    expect(browserSelection.step(cards, 5, 'previous')).toBe(3);
    expect(browserSelection.step(cards, 0, 'previous')).toBe(0);
    // From a card that does not read (a press focuses it): on to the nearest that does.
    expect(browserSelection.step(cards, 4, 'next')).toBe(5);
    expect(browserSelection.step(cards, 4, 'previous')).toBe(3);
    // From nothing: forward from the start, back from the end.
    expect(browserSelection.step(cards, null, 'next')).toBe(0);
    expect(browserSelection.step(cards, null, 'previous')).toBe(5);
    expect(browserSelection.step(cards, 2, 'first')).toBe(0);
    expect(browserSelection.step(cards, 2, 'last')).toBe(5);
    expect(browserSelection.step([], null, 'next')).toBeNull();
  });

  it('selects all that can be chosen: the Finished card of a finished plan, never one that does not read', () => {
    expect(chosen(browserSelection.all(strip(), true))).toEqual([0, 1, 2, 3, 5]);
    expect(chosen(browserSelection.all(strip(), false))).toEqual([0, 1, 2, 3]);
  });
});

describe('what a selection adds', () => {
  it('adds a range in order, its turn-overs with it, and never a card that does not read', () => {
    const { pullable, turnOverBefore } = pullableCards(strip(), new Set([0, 1, 2, 3, 4]), {
      finished: true,
      withTurnOver: true,
    });
    expect(indices(pullable)).toEqual([0, 1, 2, 3]);
    expect(turnOverBefore).toBeNull();
  });

  it('offers the turn-over just before the first card, and adds it unless it is declined', () => {
    const offered = pullableCards(strip(), new Set([3]), { finished: true, withTurnOver: true });
    expect(offered.turnOverBefore).toBe(2);
    expect(indices(offered.pullable)).toEqual([2, 3]);
    expect(
      indices(
        pullableCards(strip(), new Set([3]), { finished: true, withTurnOver: false }).pullable
      )
    ).toEqual([3]);
  });

  it('adds what is chosen, the Finished card with the rest, only from a plan that ran to its end', () => {
    expect(
      indices(pullableCards(strip(), new Set([5]), { finished: true, withTurnOver: true }).pullable)
    ).toEqual([5]);
    expect(
      pullableCards(strip(), new Set([5]), { finished: false, withTurnOver: true }).pullable
    ).toEqual([]);
    expect(
      indices(
        pullableCards(strip(), new Set([3, 5]), { finished: true, withTurnOver: false }).pullable
      )
    ).toEqual([3, 5]);
    expect(
      indices(
        pullableCards(strip(), new Set([3, 5]), { finished: false, withTurnOver: false }).pullable
      )
    ).toEqual([3]);
  });
});

describe('the card a replaced step shows', () => {
  const lined = (): BrowserCard[] =>
    strip().map((card) =>
      card.step
        ? {
            ...card,
            step: {
              ...card.step,
              card: { card: card.number, line: { n: [0, 1], d: card.index / 10 } },
            },
          }
        : card
    ) as unknown as BrowserCard[];

  it('is found by its line in the plan it came from, and only there', () => {
    const shown = { plan: 'plan-a', card: 9, line: { n: [0, 1] as const, d: 0.3 } };
    expect(shownCardIn(lined(), 'plan-a', shown)).toBe(3);
    expect(shownCardIn(lined(), 'plan-b', shown)).toBeNull();
  });

  it('is the card of its number among those on its line: a press shares its fold’s', () => {
    // Cards 1 and 3 on one line: the fold, and a press after it.
    const shared = lined().map((card) =>
      card.index === 1 && card.step
        ? {
            ...card,
            step: { ...card.step, card: { ...card.step.card, line: { n: [0, 1], d: 0.3 } } },
          }
        : card
    ) as BrowserCard[];
    const line = { n: [0, 1] as const, d: 0.3 };
    expect(shownCardIn(shared, 'plan-a', { plan: 'plan-a', card: 3, line })).toBe(3);
    expect(shownCardIn(shared, 'plan-a', { plan: 'plan-a', card: 1, line })).toBe(1);
    // Renumbered (Landmarks first): the first on its line.
    expect(shownCardIn(shared, 'plan-a', { plan: 'plan-a', card: 9, line })).toBe(1);
  });

  it('is found by its number when it folds no line', () => {
    expect(shownCardIn(lined(), 'plan-a', { plan: 'plan-a', card: 1, line: null })).toBe(1);
  });

  // The browser opened from the header: nothing replaced, and no plan listed yet.
  it('is none when nothing is being replaced, or no pattern is shown', () => {
    expect(shownCardIn(lined(), 'plan-a', null)).toBeNull();
    expect(shownCardIn(lined(), null, null)).toBeNull();
    expect(shownCardIn(lined(), null, { plan: null, card: 1, line: null })).toBeNull();
  });
});
