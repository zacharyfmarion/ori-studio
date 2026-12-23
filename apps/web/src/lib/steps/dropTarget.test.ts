import { describe, expect, it } from 'vitest';
import { dropTargetAt, sameDropGap, type StepsGridGeometry, type StepsGridRow } from './dropTarget';

const TRACK = 200;
const GAP = 16;
const PITCH = TRACK + GAP;
/** A row's height: a card's, and the gap under it. */
const ROW = 300;

/**
 * A grid of `count` entries in `columns` columns, with the extra step's card
 * after the last, as the Diagram lays it out: rows of 300, top to bottom.
 */
function grid(columns: number, count: number): StepsGridGeometry {
  const rows: StepsGridRow[] = Array.from({ length: Math.ceil((count + 1) / columns) }, (_, i) => ({
    index: i,
    start: i * ROW,
    end: (i + 1) * ROW,
  }));
  return {
    columns,
    track: TRACK,
    gap: GAP,
    rowAt: (y) => {
      let found = rows[0];
      for (const row of rows) {
        if (row.start > y) break;
        found = row;
      }
      return found;
    },
  };
}

/** The middle of a card's left or right half, by its row and column. */
function over(row: number, column: number, half: 'left' | 'right') {
  return {
    x: column * PITCH + (half === 'left' ? TRACK / 4 : (3 * TRACK) / 4),
    y: row * ROW + 120,
  };
}

// Four columns: s1 t1 s2 s3 | s4 s5 s6 s7 | s8 s9 and the extra step's card.
const order = ['s1', 't1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9'];
const four = grid(4, order.length);
const set = (...ids: string[]) => new Set(ids);

describe('dropTargetAt, several columns', () => {
  it('drops before a card over its left half, after it over its right half', () => {
    expect(dropTargetAt(over(1, 1, 'left'), four, order, set('s9'))).toEqual({
      beforeId: 's5',
      gap: { id: 's5', side: 'before' },
    });
    // After s5 is the gap before s6, which is drawn as s6's.
    expect(dropTargetAt(over(1, 1, 'right'), four, order, set('s9'))).toEqual({
      beforeId: 's6',
      gap: { id: 's6', side: 'before' },
    });
  });

  it('splits the space between two columns between the cards either side, one gap', () => {
    const between = 1 * PITCH + TRACK; // s5's right edge, at the start of the gap after it
    const leftOfGap = dropTargetAt({ x: between + 4, y: ROW + 120 }, four, order, set('s9'));
    const rightOfGap = dropTargetAt({ x: between + 12, y: ROW + 120 }, four, order, set('s9'));
    expect(leftOfGap).toEqual({ beforeId: 's6', gap: { id: 's6', side: 'before' } });
    expect(rightOfGap).toEqual(leftOfGap);
  });

  it('draws the gap at the end of a row after its last card, and lands before the next row’s first', () => {
    expect(dropTargetAt(over(1, 3, 'right'), four, order, set('s1'))).toEqual({
      beforeId: 's8',
      gap: { id: 's7', side: 'after' },
    });
    // The same place in the order from the next row's first card: its own gap, at the row's start.
    expect(dropTargetAt(over(2, 0, 'left'), four, order, set('s1'))).toEqual({
      beforeId: 's8',
      gap: { id: 's8', side: 'before' },
    });
  });

  it('reads a pointer past the grid’s sides as over its first or last column', () => {
    expect(dropTargetAt({ x: -30, y: ROW + 120 }, four, order, set('s9'))).toEqual({
      beforeId: 's4',
      gap: { id: 's4', side: 'before' },
    });
    expect(dropTargetAt({ x: 4 * PITCH + 40, y: ROW + 120 }, four, order, set('s1'))).toEqual({
      beforeId: 's8',
      gap: { id: 's7', side: 'after' },
    });
  });

  it('reads a pointer above the first row as over it', () => {
    expect(dropTargetAt({ x: PITCH + 30, y: -15 }, four, order, set('s9'))).toEqual({
      beforeId: 't1',
      gap: { id: 't1', side: 'before' },
    });
  });
});

describe('dropTargetAt, the end of the list', () => {
  it('lands at the end past the last card: over the extra step’s card, the empty columns, or below', () => {
    const end = { beforeId: null, gap: { id: 's9', side: 'after' } };
    expect(dropTargetAt(over(2, 1, 'right'), four, order, set('s1'))).toEqual(end);
    expect(dropTargetAt(over(2, 2, 'left'), four, order, set('s1'))).toEqual(end);
    expect(dropTargetAt(over(2, 3, 'right'), four, order, set('s1'))).toEqual(end);
    expect(dropTargetAt({ x: 20, y: 3 * ROW + 50 }, four, order, set('s1'))).toEqual(end);
  });

  it('lands at the end below a full last row, the extra step’s card alone in the row after it', () => {
    const eight = order.slice(0, 8);
    const full = grid(4, eight.length);
    expect(dropTargetAt(over(2, 0, 'left'), full, eight, set('s1'))).toEqual({
      beforeId: null,
      gap: { id: 's7', side: 'after' },
    });
  });
});

describe('dropTargetAt, one column', () => {
  const one = grid(1, 4);
  const short = ['s1', 's2', 't1', 's3'];

  it('drops before a card over its top half and after it over its bottom half', () => {
    expect(dropTargetAt({ x: 100, y: ROW + 40 }, one, short, set('s3'))).toEqual({
      beforeId: 's2',
      gap: { id: 's2', side: 'before' },
    });
    // Every card ends its row: the gap after it is drawn under it.
    expect(dropTargetAt({ x: 100, y: ROW + 200 }, one, short, set('s1'))).toEqual({
      beforeId: 't1',
      gap: { id: 's2', side: 'after' },
    });
  });

  it('lands at the end under the last card', () => {
    expect(dropTargetAt({ x: 100, y: 3 * ROW + 200 }, one, short, set('s1'))).toEqual({
      beforeId: null,
      gap: { id: 's3', side: 'after' },
    });
    expect(dropTargetAt({ x: 100, y: 4 * ROW + 100 }, one, short, set('s1'))).toEqual({
      beforeId: null,
      gap: { id: 's3', side: 'after' },
    });
  });
});

describe('dropTargetAt, turns', () => {
  it('drags a turn as any entry, and drops one before a turn', () => {
    expect(dropTargetAt(over(1, 0, 'left'), four, order, set('t1'))).toEqual({
      beforeId: 's4',
      gap: { id: 's4', side: 'before' },
    });
    expect(dropTargetAt(over(0, 1, 'left'), four, order, set('s5'))).toEqual({
      beforeId: 't1',
      gap: { id: 't1', side: 'before' },
    });
  });
});

describe('dropTargetAt, gaps that change nothing', () => {
  it('offers no gap beside or inside a dragged card', () => {
    // s5 alone: the gaps either side of it leave it where it is.
    expect(dropTargetAt(over(1, 1, 'left'), four, order, set('s5'))).toBeNull();
    expect(dropTargetAt(over(1, 1, 'right'), four, order, set('s5'))).toBeNull();
    expect(dropTargetAt(over(1, 0, 'right'), four, order, set('s5'))).toBeNull();
    expect(dropTargetAt(over(1, 2, 'left'), four, order, set('s5'))).toBeNull();
    // One card further is a move.
    expect(dropTargetAt(over(1, 2, 'right'), four, order, set('s5'))).toEqual({
      beforeId: 's7',
      gap: { id: 's7', side: 'before' },
    });
  });

  it('offers no gap inside or beside a block that stands together', () => {
    const block = set('s4', 's5', 's6');
    expect(dropTargetAt(over(1, 1, 'left'), four, order, block)).toBeNull();
    expect(dropTargetAt(over(1, 2, 'right'), four, order, block)).toBeNull();
    expect(dropTargetAt(over(0, 3, 'right'), four, order, block)).toBeNull();
    expect(dropTargetAt(over(1, 3, 'left'), four, order, block)).toBeNull();
  });

  it('offers a gap inside a split selection, which gathers it there', () => {
    expect(dropTargetAt(over(1, 0, 'left'), four, order, set('s3', 's5'))).toEqual({
      beforeId: 's4',
      gap: { id: 's4', side: 'before' },
    });
  });

  it('offers no gap at the end for the last card, nor anywhere for every card', () => {
    expect(dropTargetAt(over(2, 2, 'left'), four, order, set('s9'))).toBeNull();
    expect(dropTargetAt(over(1, 1, 'left'), four, order, new Set(order))).toBeNull();
  });

  it('offers nothing over a grid with no entries', () => {
    expect(dropTargetAt({ x: 10, y: 10 }, grid(4, 0), [], set())).toBeNull();
  });
});

describe('sameDropGap', () => {
  it('tells one gap from another', () => {
    expect(sameDropGap({ id: 's1', side: 'before' }, { id: 's1', side: 'before' })).toBe(true);
    expect(sameDropGap({ id: 's1', side: 'before' }, { id: 's1', side: 'after' })).toBe(false);
    expect(sameDropGap(null, null)).toBe(true);
    expect(sameDropGap(null, { id: 's1', side: 'after' })).toBe(false);
  });
});
