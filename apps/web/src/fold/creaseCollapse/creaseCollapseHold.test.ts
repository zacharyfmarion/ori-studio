import { describe, expect, it } from 'vitest';
import type { Rgba } from '../../cp-workspace/renderer/types';
import type { FoldHit } from '../canvas/foldPicking';
import type { FoldCollapseHeld } from '../engine/foldEngineIoWire';
import { bookScene, stripScene } from './creaseCollapse.fixtures';
import {
  COLLAPSE_HELD_DOT_RADIUS,
  collapseHeldDots,
  collapseHoldHit,
  collapseHoldKind,
  collapseHoldPieces,
  collapseHoldRegions,
} from './creaseCollapseHold';

const INK: Rgba = [0.65, 0.55, 0.98, 1];
const GROUND: Rgba = [0, 0, 0, 1];

/**
 * The book: the left half (face 0) where it lies, the right half (face 1)
 * folded over it. The engine names each half a piece by a point in its middle.
 */
const book = (piece: number, at: [number, number] = piece === 0 ? [0.25, 0.5] : [0.75, 0.5]) => ({
  scene: bookScene(),
  held: {
    at,
    pieces: [[[0.25, 0.5]], [[0.75, 0.5]]],
    piece,
    root: 0,
  } satisfies FoldCollapseHeld,
});

describe('the paper a Collapse holds still', () => {
  it('reads the engine’s pieces face by face on the scene shown, and the face under the point held', () => {
    const { scene, held } = book(0);
    expect(collapseHoldPieces(scene, held)).toEqual({
      scene,
      faces: [[0], [1]],
      pieceOf: [0, 1],
      held: 0,
      heldFace: 0,
    });
    expect(collapseHoldPieces(scene, book(1).held)).toMatchObject({ held: 1, heldFace: 1 });
  });

  it('keeps faces that move as one in one piece', () => {
    // A flat crease at 0.25: the left two strips lie as one, the right half folded over them.
    const scene = stripScene(
      [
        { x0: 0, x1: 0.25, s: 1, c: 0 },
        { x0: 0.25, x1: 0.5, s: 1, c: 0 },
        { x0: 0.5, x1: 1, s: -1, c: 1 },
      ],
      [2, 0, 1]
    );
    const held: FoldCollapseHeld = {
      at: [0.375, 0.5],
      pieces: [
        [
          [0.125, 0.5],
          [0.375, 0.5],
        ],
        [[0.75, 0.5]],
      ],
      piece: 0,
      root: 0,
    };
    expect(collapseHoldPieces(scene, held)).toMatchObject({
      faces: [[0, 1], [2]],
      pieceOf: [0, 0, 1],
      heldFace: 1,
    });
  });

  it('on a crease between two pieces, takes the face of the piece held', () => {
    const { scene } = book(1);
    expect(collapseHoldPieces(scene, book(1, [0.5, 0.5]).held)?.heldFace).toBe(1);
    expect(collapseHoldPieces(scene, book(0, [0.5, 0.5]).held)?.heldFace).toBe(0);
  });

  it('reads nothing on a scene its pieces are not of: the step before, its faces not cut yet, or one cut further', () => {
    const { scene, held } = book(0);
    // Two pieces in one face: the step before, its faces bigger than the answer's.
    expect(
      collapseHoldPieces(scene, { ...held, pieces: [[[0.25, 0.5]], [[0.3, 0.5]]] })
    ).toBeNull();
    // A face no piece names: a scene cut where the answer is not.
    expect(collapseHoldPieces(scene, { ...held, pieces: [[[0.25, 0.5]]] })).toBeNull();
    // A point off the paper, and a piece held that is not one of them.
    expect(
      collapseHoldPieces(scene, { ...held, pieces: [[[1.5, 0.5]], [[0.75, 0.5]]] })
    ).toBeNull();
    expect(collapseHoldPieces(scene, { ...held, piece: 2 })).toBeNull();
  });

  it('takes the sheet point under a click and its piece, on the crease pattern where it is, folded the top face’s', () => {
    const { scene, held } = book(0);
    const pieces = collapseHoldPieces(scene, held);
    expect(collapseHoldHit(scene, pieces, 'crease-pattern', { x: 0.75, y: 0.5 })).toEqual({
      sheet: [0.75, 0.5],
      piece: 1,
    });
    expect(collapseHoldHit(scene, pieces, 'crease-pattern', { x: 0.125, y: 0.25 })).toEqual({
      sheet: [0.125, 0.25],
      piece: 0,
    });
    // Folded, the right half lies on top: a click there holds its paper.
    expect(collapseHoldHit(scene, pieces, 'folded', { x: 0.25, y: 0.5 })).toEqual({
      sheet: [0.75, 0.5],
      piece: 1,
    });
    // Off the paper, nothing.
    expect(collapseHoldHit(scene, pieces, 'folded', { x: 0.75, y: 0.5 })).toBeNull();
    expect(collapseHoldHit(scene, pieces, 'crease-pattern', { x: 1.5, y: 0.5 })).toBeNull();
  });

  it('names no piece under a click until the pieces are read on the scene clicked', () => {
    const { scene, held } = book(0);
    const other = bookScene();
    const pieces = collapseHoldPieces(other, held);
    expect(collapseHoldHit(scene, pieces, 'crease-pattern', { x: 0.75, y: 0.5 })).toEqual({
      sheet: [0.75, 0.5],
      piece: null,
    });
    expect(collapseHoldHit(scene, null, 'folded', { x: 0.25, y: 0.5 })).toEqual({
      sheet: [0.75, 0.5],
      piece: null,
    });
  });

  it('lights each piece where each pane draws it, the piece held picked, the one under the pointer lit', () => {
    const { scene, held } = book(0);
    const pieces = collapseHoldPieces(scene, held)!;
    const regions = collapseHoldRegions(pieces, INK);
    // Folded, both halves lie in the one cell of the book.
    const cell = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 0.5, y: 1 },
      { x: 0, y: 1 },
    ];
    expect(regions.folded.polygons).toEqual([[cell], [cell]]);
    expect(regions['crease-pattern'].polygons).toEqual([
      [
        [
          { x: 0, y: 0 },
          { x: 0.5, y: 0 },
          { x: 0.5, y: 1 },
          { x: 0, y: 1 },
        ],
      ],
      // The right half shows its back: the scene names its corners the other way round.
      [
        [
          { x: 0.5, y: 1 },
          { x: 1, y: 1 },
          { x: 1, y: 0 },
          { x: 0.5, y: 0 },
        ],
      ],
    ]);
    for (const pane of ['folded', 'crease-pattern'] as const) {
      expect(regions[pane].picked).toBe(0);
      expect(regions[pane].ink).toBe(INK);
      const hit = (piece: number | null): FoldHit => ({
        pane,
        at: { x: 0, y: 0 },
        pick: null,
        collapseHold: { sheet: [0, 0], piece },
      });
      expect(regions[pane].at(hit(1))).toBe(1);
      expect(regions[pane].at(hit(null))).toBeNull();
      expect(regions[pane].at({ pane, at: { x: 0, y: 0 }, pick: null })).toBeNull();
    }
  });

  it('lights a piece once on the folded pane wherever its layers stack, so the tint does not bury the paper', () => {
    // An accordion in quarters, all four layers in one cell: faces 0 and 2 one piece, 1 and 3 the other.
    const scene = stripScene(
      [
        { x0: 0, x1: 0.25, s: 1, c: 0 },
        { x0: 0.25, x1: 0.5, s: -1, c: 0.5 },
        { x0: 0.5, x1: 0.75, s: 1, c: -0.5 },
        { x0: 0.75, x1: 1, s: -1, c: 1 },
      ],
      [3, 2, 1, 0]
    );
    const pieces = collapseHoldPieces(scene, {
      at: [0.125, 0.5],
      pieces: [
        [
          [0.125, 0.5],
          [0.625, 0.5],
        ],
        [
          [0.375, 0.5],
          [0.875, 0.5],
        ],
      ],
      piece: 0,
      root: 0,
    })!;
    expect(pieces.faces).toEqual([
      [0, 2],
      [1, 3],
    ]);
    const regions = collapseHoldRegions(pieces, INK);
    const cell = [
      { x: 0, y: 0 },
      { x: 0.25, y: 0 },
      { x: 0.25, y: 1 },
      { x: 0, y: 1 },
    ];
    expect(regions.folded.polygons).toEqual([[cell], [cell]]);
    // On the sheet each piece is its two faces, side by side.
    expect(regions['crease-pattern'].polygons.map((rings) => rings.length)).toEqual([2, 2]);
  });

  it('dots the middle of the face held on both panes, in the face-pick ink ringed in the ground', () => {
    const left = book(0);
    expect(collapseHeldDots(collapseHoldPieces(left.scene, left.held)!, INK, GROUND)).toEqual({
      folded: {
        at: { x: 0.25, y: 0.5 },
        radius: COLLAPSE_HELD_DOT_RADIUS,
        fill: INK,
        stroke: GROUND,
      },
      'crease-pattern': {
        at: { x: 0.25, y: 0.5 },
        radius: COLLAPSE_HELD_DOT_RADIUS,
        fill: INK,
        stroke: GROUND,
      },
    });
    // The right half held: folded over the left, where its paper lies on the sheet.
    const right = book(1);
    const dots = collapseHeldDots(collapseHoldPieces(right.scene, right.held)!, INK, GROUND)!;
    expect(dots.folded.at.x).toBeCloseTo(0.25);
    expect(dots.folded.at.y).toBeCloseTo(0.5);
    expect(dots['crease-pattern'].at.x).toBeCloseTo(0.75);
    expect(dots['crease-pattern'].at.y).toBeCloseTo(0.5);
    expect(COLLAPSE_HELD_DOT_RADIUS).toBe(4);
    // No face under the point held: no dot.
    const pieces = collapseHoldPieces(left.scene, left.held)!;
    expect(collapseHeldDots({ ...pieces, heldFace: null }, INK, GROUND)).toBeNull();
  });

  it('says what it held as `fold step added` names it', () => {
    const held = book(0).held;
    expect(collapseHoldKind([0.25, 0.5], held)).toBe('picked');
    expect(collapseHoldKind([0.25, 0.5], null)).toBe('picked');
    expect(collapseHoldKind(null, held)).toBe('default_root');
    expect(collapseHoldKind(null, { ...held, piece: 1 })).toBe('default_other');
    // No pieces named: the step before's paper, as the engine keeps it.
    expect(collapseHoldKind(null, null)).toBe('default_root');
  });
});
