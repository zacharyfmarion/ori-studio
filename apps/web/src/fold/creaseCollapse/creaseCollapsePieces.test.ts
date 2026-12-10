import { describe, expect, it } from 'vitest';
import type { SheetPoint } from '../document/foldSequenceDocument';
import type { FoldScene } from '../engine/foldEngineWire';
import { bookScene, precreasedSquare, stripScene } from './creaseCollapse.fixtures';
import {
  collapsePieceAt,
  collapsePieceIndex,
  collapsePieces,
  collapsePiecesLyingOn,
  type FoldCollapsePiece,
} from './creaseCollapsePieces';
import { collapseClick, collapseLetterOnSheet } from './creaseCollapsePicks';
import type { FoldCollapseNewLine } from './creaseCollapseStretches';

const near = (p: SheetPoint, q: SheetPoint) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9;
const pieceFrom = (pieces: readonly FoldCollapsePiece[], a: SheetPoint, b: SheetPoint) =>
  pieces.findIndex(({ sheet: [p, q] }) => (near(p, a) && near(q, b)) || (near(p, b) && near(q, a)));

const across: FoldCollapseNewLine = { a: [0, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' };

/**
 * A pleat whose three layers each have a flat crease at x = 0.3 of the
 * figure: the bottom layer's at 0.3 on the sheet, the middle's (turned over)
 * at 0.5, the top's at 0.7. They lie on one another.
 */
function stackedCreases(): FoldScene {
  return stripScene(
    [
      { x0: 0, x1: 0.3, s: 1, c: 0 },
      { x0: 0.3, x1: 0.4, s: 1, c: 0 },
      { x0: 0.4, x1: 0.5, s: -1, c: 0.8 },
      { x0: 0.5, x1: 0.6, s: -1, c: 0.8 },
      { x0: 0.6, x1: 0.7, s: 1, c: -0.4 },
      { x0: 0.7, x1: 1, s: 1, c: -0.4 },
    ],
    [4, 5, 2, 3, 0, 1]
  );
}

describe('Collapse’s pieces with new lines', () => {
  it('cut the paper’s creases where a new line crosses or ends on them, and are cut there themselves', () => {
    const scene = precreasedSquare();
    // One line across the precrease, one ending on it.
    const ends: FoldCollapseNewLine = {
      a: [0.5, 0.8],
      b: [0.9, 0.8],
      to: 'mountain',
      letter: 'mountain',
    };
    const pieces = collapsePieces(scene, [across, ends]);
    expect(pieces[pieceFrom(pieces, [0.5, 0], [0.5, 0.5])]).toMatchObject({
      now: 'open',
      mark: false,
    });
    expect(pieces[pieceFrom(pieces, [0.5, 0.5], [0.5, 0.8])]).toBeDefined();
    expect(pieces[pieceFrom(pieces, [0.5, 0.8], [0.5, 1])]).toBeDefined();
    // The new lines' pieces say which line they are, and fold as it does.
    expect(pieces[pieceFrom(pieces, [0, 0.5], [0.5, 0.5])]).toMatchObject({
      line: 0,
      now: 'valley',
      letter: 'valley',
    });
    expect(pieces[pieceFrom(pieces, [0.5, 0.5], [1, 0.5])]).toMatchObject({ line: 0 });
    expect(pieces[pieceFrom(pieces, [0.5, 0.8], [0.9, 0.8])]).toMatchObject({
      line: 1,
      now: 'mountain',
    });
    // The paper's own pieces name no line.
    expect('line' in pieces[pieceFrom(pieces, [0.5, 0], [0.5, 0.5])]!).toBe(false);
    expect(pieces).toHaveLength(6);
  });

  it('are found on both panes, the folded one through the faces they lie on', () => {
    const scene = bookScene();
    const index = collapsePieceIndex(scene, scene, [across]);
    // The new line's right half lies on the right half of the sheet, on top and turned over.
    const right = pieceFrom(index.pieces, [0.5, 0.5], [1, 0.5]);
    const hit = collapsePieceAt(index, 'folded', { x: 0.25, y: 0.5 }, 0.01);
    expect(hit).toMatchObject({ piece: right, frontUp: false });
    expect(hit?.image).toBe(index.imagesOf[right]![0]);
    expect(collapsePieceAt(index, 'crease-pattern', { x: 0.75, y: 0.5 }, 0.01)).toMatchObject({
      piece: right,
      frontUp: true,
      image: null,
    });
  });

  it('say which lie on a folded edge, where the two sides face opposite ways', () => {
    const scene = bookScene();
    const index = collapsePieceIndex(scene, scene);
    const fold = pieceFrom(index.pieces, [0.5, 0], [0.5, 1]);
    expect(index.imagesOf[fold]!.map((n) => index.images[n]!.folded)).toEqual([true]);
    const precrease = collapsePieceIndex(precreasedSquare(), precreasedSquare());
    expect(precrease.images.map((image) => image.folded)).toEqual([false]);
  });
});

describe('The pieces lying on a clicked piece', () => {
  it('are the other layers’ pieces on its line, the ones facing the other way flipped', () => {
    const scene = stackedCreases();
    const index = collapsePieceIndex(scene, scene);
    const top = pieceFrom(index.pieces, [0.7, 0], [0.7, 1]);
    const middle = pieceFrom(index.pieces, [0.5, 0], [0.5, 1]);
    const bottom = pieceFrom(index.pieces, [0.3, 0], [0.3, 1]);
    const hit = collapsePieceAt(index, 'folded', { x: 0.3, y: 0.5 }, 0.01)!;
    expect(hit.piece).toBe(top);
    const lying = collapsePiecesLyingOn(index, hit);
    expect(lying).toEqual(
      expect.arrayContaining([
        { piece: middle, flip: true },
        { piece: bottom, flip: false },
      ])
    );
    expect(lying).toHaveLength(2);
    // On the crease pattern, every image of the piece clicked: the same layers.
    expect(collapsePiecesLyingOn(index, { piece: bottom, image: null })).toEqual(
      expect.arrayContaining([
        { piece: middle, flip: true },
        { piece: top, flip: false },
      ])
    );
    // A click sets them all, each by the side it shows; the same click again lets them all go.
    const to = collapseLetterOnSheet('valley', hit.frontUp);
    const set = collapseClick({ picks: [], lines: [] }, index.pieces, top, to, lying);
    const letters = (held: typeof set) =>
      held.picks.map((pick) => [pieceFrom(index.pieces, pick.a, pick.b), pick.to]);
    expect(letters(set)).toEqual(
      expect.arrayContaining([
        [top, 'valley'],
        [bottom, 'valley'],
        [middle, 'mountain'],
      ])
    );
    expect(set.picks).toHaveLength(3);
    expect(collapseClick(set, index.pieces, top, to, lying).picks).toEqual([]);
  });

  it('leave out a piece on a folded edge: no letter is right for it', () => {
    // The bottom layer's flat crease lies under the fold between the middle and top layers.
    const scene = stripScene(
      [
        { x0: 0, x1: 0.2, s: 1, c: 0 },
        { x0: 0.2, x1: 0.4, s: 1, c: 0 },
        { x0: 0.4, x1: 0.6, s: -1, c: 0.8 },
        { x0: 0.6, x1: 1, s: 1, c: -0.4 },
      ],
      [3, 2, 1, 0]
    );
    const index = collapsePieceIndex(scene, scene);
    const crease = pieceFrom(index.pieces, [0.2, 0], [0.2, 1]);
    const fold = pieceFrom(index.pieces, [0.6, 0], [0.6, 1]);
    expect(index.imagesOf[fold]!.map((n) => index.images[n]!.folded)).toEqual([true]);
    expect(collapsePiecesLyingOn(index, { piece: crease, image: null })).toEqual([]);
  });
});
