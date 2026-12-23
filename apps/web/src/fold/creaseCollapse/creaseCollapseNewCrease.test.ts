import { describe, expect, it } from 'vitest';
import type { FoldCollapseTo, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldLetter, FoldScene } from '../engine/foldEngineWire';
import { bookScene, pleatScene, precreasedSquare, rollScene } from './creaseCollapse.fixtures';
import {
  collapseApplyLine,
  collapseLineOnCreasePattern,
  collapseLineOnFolded,
  collapseStretchImages,
} from './creaseCollapseNewCrease';
import { collapsePieceIndex, type FoldCollapsePieceIndex } from './creaseCollapsePieces';

interface Lettered {
  a: SheetPoint;
  b: SheetPoint;
  to: FoldCollapseTo;
  letter: FoldLetter;
}

/** Lines compared whatever their order and the way each runs, to a billionth. */
const rounded = (n: number) => Math.round(n * 1e9) / 1e9 + 0;
const plain = (lines: readonly Lettered[]) =>
  lines
    .map(({ a, b, to, letter }) => {
      const [p, q] = [a, b]
        .map(([x, y]) => [rounded(x), rounded(y)] as const)
        .sort((m, n) => m[0] - n[0] || m[1] - n[1]);
      return { a: p, b: q, to, letter };
    })
    .sort((m, n) => m.a[0] - n.a[0] || m.a[1] - n.a[1]);

const valley = (a: SheetPoint, b: SheetPoint): Lettered => ({
  a,
  b,
  to: 'valley',
  letter: 'valley',
});
const mountain = (a: SheetPoint, b: SheetPoint): Lettered => ({
  a,
  b,
  to: 'mountain',
  letter: 'mountain',
});

const indexOf = (scene: FoldScene): FoldCollapsePieceIndex => collapsePieceIndex(scene, scene);
const pieceAt = (index: FoldCollapsePieceIndex, a: SheetPoint, b: SheetPoint) =>
  index.pieces.findIndex(
    ({ sheet: [p, q] }) =>
      (Math.hypot(p[0] - a[0], p[1] - a[1]) < 1e-9 &&
        Math.hypot(q[0] - b[0], q[1] - b[1]) < 1e-9) ||
      (Math.hypot(p[0] - b[0], p[1] - b[1]) < 1e-9 && Math.hypot(q[0] - a[0], q[1] - a[1]) < 1e-9)
  );

describe('A new crease drawn on the folded pane', () => {
  it('through all layers creases every layer, each by the side it shows: the book’s halves take valley and mountain', () => {
    // The right half lies over the left, its back up; the line runs across the whole figure.
    const index = indexOf(bookScene());
    const drawn = collapseLineOnFolded(
      index,
      { x: -0.1, y: 0.5 },
      { x: 0.6, y: 0.5 },
      'valley',
      true
    );
    expect(drawn.refused).toBeNull();
    expect(drawn.sets).toEqual([]);
    expect(plain(drawn.adds)).toEqual(
      plain([valley([0, 0.5], [0.5, 0.5]), mountain([0.5, 0.5], [1, 0.5])])
    );
  });

  it('with the toggle off creases only the top layer where it starts, and ends on the fold', () => {
    const index = indexOf(bookScene());
    const drawn = collapseLineOnFolded(
      index,
      { x: 0.1, y: 0.5 },
      { x: 0.7, y: 0.5 },
      'valley',
      false
    );
    expect(plain(drawn.adds)).toEqual(plain([mountain([0.9, 0.5], [0.5, 0.5])]));
  });

  it('through a three-layer zigzag alternates the letters down the stack', () => {
    const index = indexOf(pleatScene());
    const drawn = collapseLineOnFolded(
      index,
      { x: 0.1, y: 0.5 },
      { x: 0.5, y: 0.5 },
      'valley',
      true
    );
    expect(plain(drawn.adds)).toEqual(
      plain([
        // The bottom layer, the middle turned over, the top facing up again.
        valley([0.1, 0.5], [0.4, 0.5]),
        mountain([0.4, 0.5], [0.6, 0.5]),
        valley([0.6, 0.5], [0.9, 0.5]),
      ])
    );
  });

  it('through a roll fold gives the two neighbouring layers that face one way the same letter', () => {
    const index = indexOf(rollScene());
    const drawn = collapseLineOnFolded(
      index,
      { x: -0.1, y: 0.5 },
      { x: 0.5, y: 0.5 },
      'mountain',
      true
    );
    // Top to bottom: the first third (front up), the third (front up), the second (back up).
    expect(plain(drawn.adds)).toEqual(
      plain([
        mountain([0, 0.5], [1 / 3, 0.5]),
        mountain([2 / 3, 0.5], [1, 0.5]),
        valley([1 / 3, 0.5], [2 / 3, 0.5]),
      ])
    );
  });

  it('clips an overshoot past the paper’s edge, and starts where the line first meets the paper', () => {
    const index = indexOf(pleatScene());
    const over = collapseLineOnFolded(
      index,
      { x: 0.3, y: 0.5 },
      { x: 0.9, y: 0.5 },
      'valley',
      false
    );
    expect(plain(over.adds)).toEqual(plain([valley([0.7, 0.5], [1, 0.5])]));
    const fromOff = collapseLineOnFolded(
      index,
      { x: 0.9, y: 0.5 },
      { x: 0.3, y: 0.5 },
      'valley',
      false
    );
    expect(plain(fromOff.adds)).toEqual(plain(over.adds));
  });

  it('with the toggle off stops at a folded edge, leaving the paper beyond it', () => {
    // The top layer folds under at x = 0.2 of the figure; the bottom layer reaches on to 0.
    const index = indexOf(pleatScene());
    const drawn = collapseLineOnFolded(
      index,
      { x: 0.3, y: 0.5 },
      { x: 0.05, y: 0.5 },
      'valley',
      false
    );
    expect(plain(drawn.adds)).toEqual(plain([valley([0.7, 0.5], [0.6, 0.5])]));
  });

  it('through all layers adds nothing to the layers of a folded edge it runs along', () => {
    // Along x = 0.2 of the figure: the fold between the top and middle layers, over the bottom layer.
    const index = indexOf(pleatScene());
    const drawn = collapseLineOnFolded(
      index,
      { x: 0.2, y: -0.1 },
      { x: 0.2, y: 1.1 },
      'valley',
      true
    );
    expect(plain(drawn.adds)).toEqual(plain([valley([0.2, 0], [0.2, 1])]));
  });

  it('refuses a line that creases nothing: along the paper’s edge, or off the paper', () => {
    const index = indexOf(pleatScene());
    const along = collapseLineOnFolded(
      index,
      { x: 0.6, y: -0.2 },
      { x: 0.6, y: 1.2 },
      'valley',
      true
    );
    expect(along).toEqual({ adds: [], sets: [], reletters: [], refused: 'creases-nothing' });
    const off = collapseLineOnFolded(
      index,
      { x: 0.7, y: 0.2 },
      { x: 0.9, y: 0.8 },
      'valley',
      false
    );
    expect(off.refused).toBe('creases-nothing');
  });

  it('through all layers folds a flat crease it runs along: the crease is set, nothing added', () => {
    const index = indexOf(precreasedSquare());
    const drawn = collapseLineOnFolded(
      index,
      { x: 0.5, y: -0.1 },
      { x: 0.5, y: 1.1 },
      'mountain',
      true
    );
    expect(drawn.adds).toEqual([]);
    expect(drawn.sets).toEqual([{ piece: pieceAt(index, [0.5, 0], [0.5, 1]), to: 'mountain' }]);
  });

  it('draws an open line flat, remembering valley as the layer it lies on sees it', () => {
    const index = indexOf(bookScene());
    const drawn = collapseLineOnFolded(
      index,
      { x: -0.1, y: 0.5 },
      { x: 0.6, y: 0.5 },
      'open',
      true
    );
    expect(plain(drawn.adds)).toEqual(
      plain([
        { a: [0, 0.5], b: [0.5, 0.5], to: 'open', letter: 'valley' },
        { a: [0.5, 0.5], b: [1, 0.5], to: 'open', letter: 'mountain' },
      ])
    );
  });
});

describe('A new crease drawn on the crease pattern', () => {
  it('with the toggle off is the line as drawn, clipped to the paper, by the letter from the front', () => {
    const index = indexOf(bookScene());
    const across = collapseLineOnCreasePattern(
      index,
      { x: 0.25, y: 0.5 },
      { x: 0.75, y: 0.5 },
      'valley',
      false
    );
    expect(plain(across.adds)).toEqual(plain([valley([0.25, 0.5], [0.75, 0.5])]));
    const clipped = collapseLineOnCreasePattern(
      index,
      { x: -0.2, y: 0.5 },
      { x: 0.3, y: 0.5 },
      'mountain',
      false
    );
    expect(plain(clipped.adds)).toEqual(plain([mountain([0, 0.5], [0.3, 0.5])]));
  });

  it('through all layers creases every layer lying on it in the folded figure, lettered relative to its own', () => {
    const index = indexOf(bookScene());
    const drawn = collapseLineOnCreasePattern(
      index,
      { x: 0.1, y: 0.5 },
      { x: 0.4, y: 0.5 },
      'valley',
      true
    );
    expect(plain(drawn.adds)).toEqual(
      plain([valley([0.1, 0.5], [0.4, 0.5]), mountain([0.6, 0.5], [0.9, 0.5])])
    );
  });

  it('through all layers refuses a line whose parts land on one another needing opposite letters', () => {
    const index = indexOf(bookScene());
    const drawn = collapseLineOnCreasePattern(
      index,
      { x: 0.25, y: 0.5 },
      { x: 0.75, y: 0.5 },
      'valley',
      true
    );
    expect(drawn).toEqual({ adds: [], sets: [], reletters: [], refused: 'folds-onto-itself' });
  });

  it('sets the crease a part runs along, adds the rest, and drops a part along the paper’s edge', () => {
    // A pinch from (0.2, 0.5) to the precrease, and a line drawn the whole width along it.
    const scene: FoldScene = {
      ...precreasedSquare(),
      crease_marks: [
        {
          from: { x: 0.2, y: 0.5 },
          to: { x: 0.5, y: 0.5 },
          letter: 'valley',
          made_at: 1,
          pieces: [],
        },
      ],
    };
    const index = indexOf(scene);
    const drawn = collapseLineOnCreasePattern(
      index,
      { x: -0.3, y: 0.5 },
      { x: 1.3, y: 0.5 },
      'mountain',
      false
    );
    expect(drawn.sets).toEqual([{ piece: pieceAt(index, [0.2, 0.5], [0.5, 0.5]), to: 'mountain' }]);
    expect(plain(drawn.adds)).toEqual(
      plain([mountain([0, 0.5], [0.2, 0.5]), mountain([0.5, 0.5], [1, 0.5])])
    );
    const edge = collapseLineOnCreasePattern(
      index,
      { x: 0.1, y: 0 },
      { x: 0.9, y: 0 },
      'valley',
      true
    );
    expect(edge.refused).toBe('creases-nothing');
  });
});

describe('A drawn line taken', () => {
  it('adds its stretches, sets the creases it runs along, and re-letters the new lines it runs along', () => {
    const index = indexOf(precreasedSquare());
    const held = { picks: [], lines: [] };
    const across = collapseLineOnCreasePattern(
      index,
      { x: 0, y: 0.5 },
      { x: 1, y: 0.5 },
      'valley',
      false
    );
    const once = collapseApplyLine(held, index, across);
    expect(plain(once.lines)).toEqual(plain([valley([0, 0.5], [1, 0.5])]));
    // Along the precrease: a pick of it, nothing new.
    const along = collapseLineOnCreasePattern(
      index,
      { x: 0.5, y: 0 },
      { x: 0.5, y: 1 },
      'mountain',
      false
    );
    const twice = collapseApplyLine(once, index, along);
    expect(twice.lines).toBe(once.lines);
    expect(twice.picks).toMatchObject([{ to: 'mountain', was: 'open', letter: 'valley' }]);
    // Over part of the new line with another letter: that part is re-lettered.
    const drawnOn = collapsePieceIndex(precreasedSquare(), precreasedSquare(), twice.lines);
    const over = collapseLineOnCreasePattern(
      drawnOn,
      { x: 0.2, y: 0.5 },
      { x: 0.8, y: 0.5 },
      'mountain',
      false
    );
    expect(over.adds).toEqual([]);
    expect(plain(over.reletters)).toEqual(plain([mountain([0.2, 0.5], [0.8, 0.5])]));
    const thrice = collapseApplyLine(twice, drawnOn, over);
    expect(plain(thrice.lines)).toEqual(
      plain([
        valley([0, 0.5], [0.2, 0.5]),
        mountain([0.2, 0.5], [0.8, 0.5]),
        valley([0.8, 0.5], [1, 0.5]),
      ])
    );
    // A refused line changes nothing.
    const refused = collapseLineOnCreasePattern(
      drawnOn,
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      'valley',
      false
    );
    expect(collapseApplyLine(thrice, drawnOn, refused)).toBe(thrice);
  });

  it('is drawn on the folded pane where each layer it lies on is, seen where that layer is on top', () => {
    const index = indexOf(bookScene());
    const images = collapseStretchImages(index, [0.1, 0.5], [0.9, 0.5]);
    // The left half's part, under the right half, and the right half's part on top, both from x = 0.1 to 0.5.
    expect(
      images.map(({ scene: [p, q], visible, frontUp }) => ({
        xs: [rounded(Math.min(p.x, q.x)), rounded(Math.max(p.x, q.x))],
        visible,
        frontUp,
      }))
    ).toEqual(
      expect.arrayContaining([
        { xs: [0.1, 0.5], visible: false, frontUp: true },
        { xs: [0.1, 0.5], visible: true, frontUp: false },
      ])
    );
    expect(images).toHaveLength(2);
  });
});
