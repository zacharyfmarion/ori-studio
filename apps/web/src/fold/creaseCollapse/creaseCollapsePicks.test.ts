import { describe, expect, it } from 'vitest';
import type { FoldEngineRefused, FoldScene } from '../engine/foldEngineWire';
import type { FoldIsometry } from '../engine/foldEngineWire';
import { applyIsometry } from '../canvas/foldCanvasGeometry';
import {
  collapsePieceAt,
  collapsePieceIndex,
  collapsePieces,
  type FoldCollapsePiece,
} from './creaseCollapsePieces';
import {
  clickPiece,
  collapseClick,
  collapseFolds,
  collapseLetterOnSheet,
  collapsePicksKey,
  collapseStretches,
  pickOf,
  picksOn,
  piecesOfPick,
  setPiece,
  type FoldCollapseHeld,
  type FoldCollapsePick,
} from './creaseCollapsePicks';
import { precreasedSquare } from './creaseCollapse.fixtures';
import type { FoldCollapseNewLine, FoldCollapseStretch } from './creaseCollapseStretches';
import type { SheetPoint } from '../document/foldSequenceDocument';
import { collapseChoice, collapseProblem } from './useFoldCreaseCollapseTool';

/**
 * A flat square, front up, cut by its diagonal into two faces, with a
 * precrease along x = 0.5 that the diagonal crosses at the centre, and a
 * pinch mark from (0.25, 0.25) — on the diagonal — to (0, 0.5).
 */
function scene(): FoldScene {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: 0.5, y: 0 },
    { x: 0.5, y: 1 },
    { x: 0.5, y: 0.5 },
  ];
  const crease = (
    id: number,
    a: number,
    b: number,
    kind: 'border' | 'fold' | 'flat',
    letter: 'mountain' | 'valley' | null
  ) => ({
    id,
    vertices: [a, b] as [number, number],
    from: points[a]!,
    to: points[b]!,
    kind,
    letter,
    made_at: kind === 'border' ? 0 : 1,
  });
  const identity = [1, 0, 0, 0, 1, 0] as const;
  return {
    creases: [
      crease(0, 0, 4, 'border', null),
      crease(1, 4, 1, 'border', null),
      crease(2, 1, 2, 'border', null),
      crease(3, 2, 5, 'border', null),
      crease(4, 5, 3, 'border', null),
      crease(5, 3, 0, 'border', null),
      crease(6, 0, 6, 'flat', 'valley'),
      crease(7, 6, 2, 'flat', 'valley'),
      crease(8, 4, 6, 'fold', 'mountain'),
      crease(9, 6, 5, 'fold', 'mountain'),
    ],
    crease_marks: [
      {
        from: { x: 0.25, y: 0.25 },
        to: { x: 0, y: 0.5 },
        letter: 'valley',
        made_at: 1,
        pieces: [],
      },
    ],
    sheet_points: points,
    faces: [
      { points: [0, 4, 6], outline: [], front_up: true },
      { points: [4, 1, 2, 6], outline: [], front_up: true },
      { points: [6, 2, 5], outline: [], front_up: true },
      { points: [0, 6, 5, 3], outline: [], front_up: true },
    ],
    face_transforms: [identity, identity, identity, identity],
    subfaces: [
      { polygon: [points[0], points[4], points[6]], faces_top_to_bottom: [0] },
      { polygon: [points[4], points[1], points[2], points[6]], faces_top_to_bottom: [1] },
      { polygon: [points[6], points[2], points[5]], faces_top_to_bottom: [2] },
      { polygon: [points[0], points[6], points[5], points[3]], faces_top_to_bottom: [3] },
    ],
  } as unknown as FoldScene;
}

const near = (p: readonly [number, number], q: readonly [number, number]) =>
  Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9;
const pieceFrom = (
  pieces: readonly FoldCollapsePiece[],
  a: [number, number],
  b: [number, number]
) =>
  pieces.find(
    (piece) =>
      (near(piece.sheet[0], a) && near(piece.sheet[1], b)) ||
      (near(piece.sheet[0], b) && near(piece.sheet[1], a))
  );

describe('Collapse’s pieces', () => {
  it('are the creases and marks, cut where a mark ends on a crease, never the border', () => {
    const pieces = collapsePieces(scene());
    // The diagonal's lower half is cut where the pinch ends on it.
    expect(pieceFrom(pieces, [0, 0], [0.25, 0.25])).toMatchObject({
      now: 'open',
      letter: 'valley',
      mark: false,
    });
    expect(pieceFrom(pieces, [0.25, 0.25], [0.5, 0.5])).toMatchObject({ now: 'open', mark: false });
    expect(pieceFrom(pieces, [0.5, 0.5], [1, 1])).toBeDefined();
    // The folds keep their letters.
    expect(pieceFrom(pieces, [0.5, 0], [0.5, 0.5])).toMatchObject({
      now: 'mountain',
      letter: 'mountain',
    });
    // The mark is a piece of its own.
    expect(pieceFrom(pieces, [0.25, 0.25], [0, 0.5])).toMatchObject({ now: 'open', mark: true });
    // No border: 2 + 2 diagonal pieces, 2 fold halves, the mark.
    expect(pieces).toHaveLength(6);
  });

  it('are found under the pointer on the crease pattern, and drawn through the faces on the folded pane', () => {
    const index = collapsePieceIndex(scene(), scene());
    const hit = collapsePieceAt(index, 'crease-pattern', { x: 0.1, y: 0.11 }, 0.02);
    expect(hit && index.pieces[hit.piece]).toBe(pieceFrom(index.pieces, [0, 0], [0.25, 0.25]));
    expect(collapsePieceAt(index, 'crease-pattern', { x: 0.1, y: 0.8 }, 0.02)).toBeNull();
    const folded = collapsePieceAt(index, 'folded', { x: 0.5, y: 0.8 }, 0.02);
    expect(folded && index.pieces[folded.piece]?.now).toBe('mountain');
    // A crease between two faces is drawn once, seen.
    const images = index.images.filter((image) => image.piece === folded?.piece);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ visible: true, frontUp: true });
  });

  it('say which side of the paper a click is on: the front on the crease pattern, the side up on the folded pane', () => {
    // The whole square turned over about x = 0.5: every face shows its back.
    const mirror: FoldIsometry = [-1, 0, 1, 0, 1, 0];
    const flat = scene();
    const turned = {
      ...flat,
      face_transforms: flat.face_transforms.map(() => mirror),
      subfaces: flat.subfaces.map((cell) => ({
        ...cell,
        polygon: cell.polygon.map((p) => applyIsometry(mirror, p)),
      })),
    } as FoldScene;
    const index = collapsePieceIndex(flat, turned);
    expect(collapsePieceAt(index, 'crease-pattern', { x: 0.5, y: 0.8 }, 0.02)?.frontUp).toBe(true);
    const folded = collapsePieceAt(index, 'folded', { x: 0.5, y: 0.8 }, 0.02);
    expect(folded && index.pieces[folded.piece]?.now).toBe('mountain');
    expect(folded?.frontUp).toBe(false);
  });
});

describe('Collapse’s picks', () => {
  const pieces = collapsePieces(scene());
  const diagonal = pieceFrom(pieces, [0.5, 0.5], [1, 1])!;
  const fold = pieceFrom(pieces, [0.5, 0], [0.5, 0.5])!;

  it('set a piece to the letter in hand, set it again, or let it go', () => {
    const valley = clickPiece([], diagonal, 'valley');
    expect(valley).toEqual([
      { a: diagonal.sheet[0], b: diagonal.sheet[1], to: 'valley', was: 'open', letter: 'valley' },
    ]);
    // Again with another letter: set to that one.
    const mountain = clickPiece(valley, diagonal, 'mountain');
    expect(pickOf(mountain, diagonal)?.to).toBe('mountain');
    expect(mountain).toHaveLength(1);
    // Again with the same letter: let go.
    expect(clickPiece(mountain, diagonal, 'mountain')).toEqual([]);
    // A precrease clicked with Open, a mountain with Mountain: already that, nothing taken.
    expect(clickPiece([], diagonal, 'open')).toEqual([]);
    expect(clickPiece([], fold, 'mountain')).toEqual([]);
    // A mountain opened, then clicked with Mountain: back to what it is.
    const opened = clickPiece([], fold, 'open');
    expect(opened).toMatchObject([{ to: 'open', was: 'mountain', letter: 'mountain' }]);
    expect(clickPiece(opened, fold, 'mountain')).toEqual([]);
  });

  it('read the letter in hand from the side of the paper clicked', () => {
    expect(collapseLetterOnSheet('valley', true)).toBe('valley');
    expect(collapseLetterOnSheet('valley', false)).toBe('mountain');
    expect(collapseLetterOnSheet('mountain', false)).toBe('valley');
    expect(collapseLetterOnSheet('open', false)).toBe('open');
  });

  it('are asked for as stretches, keyed whatever their order, and let go when the paper has no piece for them', () => {
    const picks = clickPiece(clickPiece([], diagonal, 'valley'), fold, 'open');
    expect(collapseStretches(picks)).toEqual([
      { a: diagonal.sheet[0], b: diagonal.sheet[1], to: 'valley' },
      { a: fold.sheet[0], b: fold.sheet[1], to: 'open' },
    ]);
    expect(collapsePicksKey(picks)).toBe(collapsePicksKey([...picks].reverse()));
    expect(picksOn(picks, pieces)).toBe(picks);
    expect(picksOn(picks, [fold])).toEqual([picks[1]]);
  });
});

describe('Collapse’s picks by the sheet they cover', () => {
  const square = precreasedSquare();
  const plain = collapsePieceIndex(square, square);
  const crease = plain.pieces[0]!;
  const across: FoldCollapseNewLine = { a: [0, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' };
  const cut = collapsePieceIndex(square, square, [across]);
  const lower = pieceFrom(cut.pieces, [0.5, 0], [0.5, 0.5])!;
  const upper = pieceFrom(cut.pieces, [0.5, 0.5], [0.5, 1])!;

  it('stand when a new line cuts the piece they were set on: both halves stay picked', () => {
    const picks = clickPiece([], crease, 'mountain');
    expect(picksOn(picks, cut.pieces)).toBe(picks);
    expect(pickOf(picks, lower)).toBe(picks[0]);
    expect(pickOf(picks, upper)).toBe(picks[0]);
    // A pick the paper's own pieces no longer cover end to end is let go.
    expect(picksOn(picks, [lower])).toEqual([]);
  });

  it('split when half of one is clicked, and merge again when the halves set alike', () => {
    const picks = clickPiece([], crease, 'mountain');
    // Half clicked with its own letter: only that half lets go.
    const half = clickPiece(picks, lower, 'mountain');
    expect(half).toEqual([
      { a: [0.5, 0.5], b: [0.5, 1], to: 'mountain', was: 'open', letter: 'valley' },
    ]);
    // Half clicked with another letter: only that half changes.
    const two = clickPiece(picks, lower, 'valley');
    expect(two).toHaveLength(2);
    expect(pickOf(two, lower)?.to).toBe('valley');
    expect(pickOf(two, upper)?.to).toBe('mountain');
    // Set alike again, the halves are one pick.
    const one = clickPiece(two, lower, 'mountain');
    expect(one).toEqual([
      { a: [0.5, 0], b: [0.5, 1], to: 'mountain', was: 'open', letter: 'valley' },
    ]);
  });

  it('are set by a drawn line, not toggled: already that letter, nothing changes', () => {
    const picks = setPiece([], crease, 'mountain');
    expect(setPiece(picks, crease, 'mountain')).toBe(picks);
    expect(setPiece(picks, crease, 'valley')).toMatchObject([{ to: 'valley' }]);
    // Already that on the paper: no pick, and one of another letter goes.
    expect(setPiece(picks, crease, 'open')).toEqual([]);
  });

  it('are drawn through every piece a merged pick covers', () => {
    const picks = clickPiece(clickPiece([], lower, 'mountain'), upper, 'mountain');
    expect(picks).toHaveLength(1);
    expect(piecesOfPick(cut.pieces, picks[0]!).sort()).toEqual(
      [lower, upper].map((piece) => cut.pieces.indexOf(piece)).sort()
    );
  });
});

describe('Collapse’s picks at an angle (D4)', () => {
  const pieces = collapsePieces(scene());
  const diagonal = pieceFrom(pieces, [0.5, 0.5], [1, 1])!;
  const fold = pieceFrom(pieces, [0.5, 0], [0.5, 0.5])!;
  const square = precreasedSquare();
  const across: FoldCollapseNewLine = { a: [0, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' };
  const cut = collapsePieceIndex(square, square, [across]);
  const lower = pieceFrom(cut.pieces, [0.5, 0], [0.5, 0.5])!;
  const upper = pieceFrom(cut.pieces, [0.5, 0.5], [0.5, 1])!;

  it('set a piece to the letter and the angle in hand; exactly those again let it go', () => {
    const ninety = clickPiece([], diagonal, 'valley', 90);
    expect(ninety).toEqual([
      {
        a: diagonal.sheet[0],
        b: diagonal.sheet[1],
        to: 'valley',
        angle: 90,
        was: 'open',
        letter: 'valley',
      },
    ]);
    // The same letter at another angle, or flat: set to that.
    expect(clickPiece(ninety, diagonal, 'valley', 45)).toMatchObject([{ to: 'valley', angle: 45 }]);
    const flat = clickPiece(ninety, diagonal, 'valley');
    expect(flat).toHaveLength(1);
    expect(flat[0]).not.toHaveProperty('angle');
    // Exactly the letter and angle it is set to: back to what the step has.
    expect(clickPiece(ninety, diagonal, 'valley', 90)).toEqual([]);
  });

  it('open a fold part way with its own letter; at 180° it is as it is', () => {
    expect(clickPiece([], fold, 'mountain')).toEqual([]);
    const opened = clickPiece([], fold, 'mountain', 90);
    expect(opened).toEqual([
      {
        a: fold.sheet[0],
        b: fold.sheet[1],
        to: 'mountain',
        angle: 90,
        was: 'mountain',
        letter: 'mountain',
      },
    ]);
    // Its own letter at 180° is what the step has; so is the angle it was set to, again.
    expect(clickPiece(opened, fold, 'mountain')).toEqual([]);
    expect(clickPiece(opened, fold, 'mountain', 90)).toEqual([]);
    // Set, not toggled, by a drawn line.
    expect(setPiece(opened, fold, 'mountain', 90)).toBe(opened);
    expect(setPiece(opened, fold, 'mountain')).toEqual([]);
  });

  it('never give an open crease an angle', () => {
    const opened = clickPiece([], fold, 'open', 90);
    expect(opened).toEqual([
      { a: fold.sheet[0], b: fold.sheet[1], to: 'open', was: 'mountain', letter: 'mountain' },
    ]);
    expect(clickPiece([], diagonal, 'open', 90)).toEqual([]);
  });

  it('merge with a neighbour only at the same angle', () => {
    const one = clickPiece(clickPiece([], lower, 'mountain', 90), upper, 'mountain', 90);
    expect(one).toEqual([
      { a: [0.5, 0], b: [0.5, 1], to: 'mountain', angle: 90, was: 'open', letter: 'valley' },
    ]);
    const ninety = clickPiece([], lower, 'mountain', 90);
    expect(clickPiece(ninety, upper, 'mountain', 45)).toHaveLength(2);
    expect(clickPiece(ninety, upper, 'mountain')).toHaveLength(2);
  });

  it('are asked for with their angles, and keyed by them', () => {
    const picks = clickPiece(clickPiece([], diagonal, 'valley', 90), fold, 'open');
    expect(collapseStretches(picks)).toEqual([
      { a: diagonal.sheet[0], b: diagonal.sheet[1], to: 'valley', angle: 90 },
      { a: fold.sheet[0], b: fold.sheet[1], to: 'open' },
    ]);
    expect(collapsePicksKey(picks)).toBe(collapsePicksKey([...picks].reverse()));
    expect(collapsePicksKey(picks)).not.toBe(
      collapsePicksKey(clickPiece(clickPiece([], diagonal, 'valley'), fold, 'open'))
    );
    expect(collapsePicksKey(picks)).not.toBe(
      collapsePicksKey(clickPiece(clickPiece([], diagonal, 'valley', 45), fold, 'open'))
    );
  });

  it('take a new line’s stretch out at its own letter and angle, and re-letter it at another', () => {
    const angled: FoldCollapseNewLine = { ...across, angle: 90 };
    const index = collapsePieceIndex(square, square, [angled]);
    const left = index.pieces.indexOf(pieceFrom(index.pieces, [0, 0.5], [0.5, 0.5])!);
    const held: FoldCollapseHeld = { picks: [], lines: [angled] };
    expect(index.pieces[left]).toMatchObject({ now: 'valley', angle: 90 });
    expect(collapseClick(held, index.pieces, left, 'valley', [], 90).lines).toEqual([
      { a: [0.5, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley', angle: 90 },
    ]);
    // Its own letter, flat: that stretch folds flat, the rest stays at 90°.
    expect(collapseClick(held, index.pieces, left, 'valley').lines).toEqual(
      expect.arrayContaining([
        { a: [0, 0.5], b: [0.5, 0.5], to: 'valley', letter: 'valley' },
        { a: [0.5, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley', angle: 90 },
      ])
    );
  });

  it('set every layer through all layers at the angle in hand, the letter flipped where `flip`', () => {
    const lying = [{ piece: pieces.indexOf(fold), flip: true }];
    const next = collapseClick(
      { picks: [], lines: [] },
      pieces,
      pieces.indexOf(diagonal),
      'valley',
      lying,
      90
    );
    expect(next.picks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ a: diagonal.sheet[0], to: 'valley', angle: 90 }),
        // The fold is a mountain already: flipped to it, it opens part way.
        expect.objectContaining({ a: fold.sheet[0], to: 'mountain', angle: 90 }),
      ])
    );
    // Clicked again with the same in hand: let go, on every layer.
    const again = collapseClick(next, pieces, pieces.indexOf(diagonal), 'valley', lying, 90);
    expect(again.picks).toEqual([]);
  });
});

describe('A click on a new line’s piece', () => {
  const square = precreasedSquare();
  const across: FoldCollapseNewLine = { a: [0, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' };
  const index = collapsePieceIndex(square, square, [across]);
  const left = index.pieces.indexOf(pieceFrom(index.pieces, [0, 0.5], [0.5, 0.5])!);
  const held: FoldCollapseHeld = { picks: [], lines: [across] };

  it('with its own letter takes that stretch out of the line, which splits there', () => {
    const next = collapseClick(held, index.pieces, left, 'valley');
    expect(next.lines).toEqual([{ a: [0.5, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' }]);
    expect(next.picks).toBe(held.picks);
  });

  it('with another letter re-letters that stretch; opened, it remembers its letter', () => {
    const mountain = collapseClick(held, index.pieces, left, 'mountain');
    expect(mountain.lines).toEqual(
      expect.arrayContaining([
        { a: [0, 0.5], b: [0.5, 0.5], to: 'mountain', letter: 'mountain' },
        { a: [0.5, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' },
      ])
    );
    expect(mountain.lines).toHaveLength(2);
    const opened = collapseClick(held, index.pieces, left, 'open');
    expect(opened.lines).toEqual(
      expect.arrayContaining([{ a: [0, 0.5], b: [0.5, 0.5], to: 'open', letter: 'valley' }])
    );
  });

  it('on a crease the paper has works as it always did, and is the same object when nothing changes', () => {
    const crease = index.pieces.indexOf(pieceFrom(index.pieces, [0.5, 0], [0.5, 0.5])!);
    const set = collapseClick(held, index.pieces, crease, 'mountain');
    expect(set.picks).toMatchObject([{ a: [0.5, 0], b: [0.5, 0.5], to: 'mountain', was: 'open' }]);
    expect(set.lines).toBe(held.lines);
    // A precrease clicked with Open: already that, nothing taken.
    expect(collapseClick(held, index.pieces, crease, 'open')).toBe(held);
  });
});

describe('Collapse’s orders and refusals', () => {
  it('step through the listed orders as the chooser counts them, the last part fastest', () => {
    const components = [{ orders: 2 }, { orders: 3 }];
    expect([0, 1, 2, 3, 5].map((k) => collapseChoice(components, k))).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 2],
    ]);
    expect(collapseChoice([], 0)).toEqual([]);
  });

  const refused = (refusal: Record<string, unknown>) =>
    ({ status: 'refused', refusal }) as unknown as FoldEngineRefused;
  /** A vertex Edit's foldability check marks, as the bridge sends it. */
  const marks = (rule: string, x: number, y: number, k = 1) => ({
    id: `CheckCamv-${k}`,
    kind: 'CheckCamv',
    severity: 'error',
    point: { x, y },
    rule,
    violation_color: 'NotEnoughValley',
  });

  it('say why the creases do not fold, and where: the vertices as Edit’s check marks them', () => {
    // The engine's own check refuses at one vertex; Edit's marks it, and another the Collapse touches.
    const findings = [marks('Maekawa', 0.5, 0.5), marks('BigLittleBig', 0.25, 0.75, 2)];
    expect(
      collapseProblem(
        refused({
          code: 'collapse_not_flat_at_vertex',
          rule: 'maekawa',
          point: [0.5, 0.5],
          findings: [...findings, 7],
        })
      )
    ).toEqual({ problem: 'vertex', findings, points: [] });
    // Points that no vertex marks are dotted.
    expect(
      collapseProblem(refused({ code: 'import_no_order', points: [[0.2, 0.3], 'x'] }))
    ).toEqual({ problem: 'order', findings: [], points: [[0.2, 0.3]] });
    expect(
      collapseProblem(refused({ code: 'collapse_crease_missing', point: [0, 1] }))
    ).toMatchObject({ problem: 'other', findings: [], points: [[0, 1]] });
    // The layers refuse: the window says so, and what Edit marks is drawn beside the dots it
    // does not cover.
    const bigLittleBig = marks('BigLittleBig', 0.5, 0);
    expect(
      collapseProblem(
        refused({
          code: 'import_no_order',
          points: [
            [0.2, 0.3],
            [0.5, 0],
          ],
          findings: [bigLittleBig],
        })
      )
    ).toEqual({ problem: 'order', findings: [bigLittleBig], points: [[0.2, 0.3]] });
  });

  it('mark a refusal Edit’s check does not cover by its rule, or with none: its ✕', () => {
    // Core's own vertex refusal, by Edit's name for its rule.
    expect(
      collapseProblem(
        refused({ code: 'collapse_not_flat_at_vertex', rule: 'maekawa', point: [0.5, 0.5] })
      )
    ).toEqual({
      problem: 'vertex',
      findings: [
        {
          id: 'collapse_not_flat_at_vertex-1',
          kind: 'collapse_not_flat_at_vertex',
          severity: 'error',
          point: { x: 0.5, y: 0.5 },
          rule: 'Maekawa',
        },
      ],
      points: [],
    });
    const ruleOf = (rule: string) =>
      collapseProblem(refused({ code: 'collapse_not_flat_at_vertex', rule, point: [0, 0] }))
        .findings[0]?.rule;
    expect(['ends', 'maekawa', 'kawasaki'].map(ruleOf)).toEqual([
      'NumberOfFolds',
      'Maekawa',
      'Angles',
    ]);
    // The import's, which name points and no rule.
    const notFlat = collapseProblem(
      refused({ code: 'import_not_flat_foldable', points: [[0.1, 0.2], [0.3, 0.4], 'x'] })
    );
    expect(notFlat.problem).toBe('vertex');
    expect(notFlat.points).toEqual([]);
    expect(notFlat.findings.map(({ point, rule }) => ({ point, rule }))).toEqual([
      { point: { x: 0.1, y: 0.2 }, rule: undefined },
      { point: { x: 0.3, y: 0.4 }, rule: undefined },
    ]);
    expect(
      collapseProblem(refused({ code: 'import_ambiguous_overlap', points: [[0.5, 0.5]] }))
    ).toMatchObject({ problem: 'other', findings: [{ point: { x: 0.5, y: 0.5 } }], points: [] });
    // Beside Edit's marks, only the points they do not cover, after them.
    const maekawa = marks('Maekawa', 0.5, 0.5);
    expect(
      collapseProblem(
        refused({
          code: 'import_not_flat_foldable',
          points: [
            [0.1, 0.2],
            [0.5, 0.5],
          ],
          findings: [maekawa],
        })
      )
    ).toEqual({
      problem: 'vertex',
      findings: [
        maekawa,
        {
          id: 'import_not_flat_foldable-1',
          kind: 'import_not_flat_foldable',
          severity: 'error',
          point: { x: 0.1, y: 0.2 },
        },
      ],
      points: [],
    });
  });

  it('tell an end of a new crease inside the paper from an end of a crease the paper has', () => {
    const ends = refused({ code: 'collapse_not_flat_at_vertex', rule: 'ends', point: [0.3, 0.5] });
    const newEnds: [number, number][] = [
      [0, 0.5],
      [0.30000001, 0.5],
    ];
    expect(collapseProblem(ends, newEnds)).toMatchObject({
      problem: 'new-ends',
      findings: [{ point: { x: 0.3, y: 0.5 }, rule: 'NumberOfFolds' }],
      points: [],
    });
    expect(collapseProblem(ends, [[0.4, 0.5]]).problem).toBe('ends');
    expect(collapseProblem(ends).problem).toBe('ends');
    // A T, where a crease meets a fold from one side, breaks Maekawa: the paper's vertex wording.
    expect(
      collapseProblem(
        refused({ code: 'collapse_not_flat_at_vertex', rule: 'maekawa', point: [0.5, 0.5] }),
        [[0.5, 0.5]]
      ).problem
    ).toBe('vertex');
    expect(
      collapseProblem(
        refused({ code: 'collapse_new_line_on_line', list: 'newCreases', index: 0, point: [0, 0] })
      ).problem
    ).toBe('on-line');
    expect(
      collapseProblem(
        refused({ code: 'collapse_crease_twice', list: 'newMarks', index: 1, point: [0, 0] })
      ).problem
    ).toBe('twice');
    // Twice among the creases the paper has: the creases asked for are not the paper's.
    expect(
      collapseProblem(
        refused({ code: 'collapse_crease_twice', list: 'creases', index: 1, point: [0, 0] })
      ).problem
    ).toBe('other');
  });

  it('read Edit’s odd number of folds at a fold ending alone as a crease ending inside the paper', () => {
    // The engine's own check refuses at the first vertex Edit marks, by its rule.
    const vertices = (rule: string, ...findings: ReturnType<typeof marks>[]) =>
      refused({
        code: 'collapse_not_flat_at_vertex',
        rule,
        point: [findings[0]!.point.x, findings[0]!.point.y],
        findings,
      });
    // The book's fold, edge to edge, and a new valley short of the edges on either side of it.
    const fold: FoldCollapseStretch = { a: [0.5, 0], b: [0.5, 1] };
    const folds: FoldCollapseStretch[] = [
      fold,
      { a: [0.1, 0.5], b: [0.4, 0.5] },
      { a: [0.6, 0.5], b: [0.9, 0.5] },
    ];
    const newEnds: SheetPoint[] = [
      [0.1, 0.5],
      [0.4, 0.5],
      [0.6, 0.5],
      [0.9, 0.5],
    ];
    const ends = vertices(
      'ends',
      ...newEnds.map(([x, y], k) => marks('NumberOfFolds', x, y + 1e-9, k + 1))
    );
    expect(collapseProblem(ends, newEnds, folds)).toMatchObject({
      problem: 'new-ends',
      points: [],
    });
    // Ends of creases the paper has: a crease ends there.
    expect(collapseProblem(ends, [], folds).problem).toBe('ends');
    // A T: a new crease ending on the fold, three folds there, whether the fold is cut there or not.
    const t = vertices('maekawa', marks('NumberOfFolds', 0.5, 0.5));
    const across: FoldCollapseStretch = { a: [0.5, 0.5], b: [1, 0.5] };
    expect(collapseProblem(t, [[0.5, 0.5]], [fold, across]).problem).toBe('vertex');
    const cut: FoldCollapseStretch[] = [
      { a: [0.5, 0], b: [0.5, 0.5] },
      { a: [0.5, 0.5], b: [0.5, 1] },
      across,
    ];
    expect(collapseProblem(t, [[0.5, 0.5]], cut).problem).toBe('vertex');
    // An end beside another vertex: every vertex is counted.
    expect(
      collapseProblem(
        vertices('ends', marks('NumberOfFolds', 0.1, 0.5), marks('Maekawa', 0.5, 0.5, 2)),
        newEnds,
        folds
      ).problem
    ).toBe('vertex');
    // The folds not known: no end is read as one.
    expect(collapseProblem(ends, newEnds).problem).toBe('vertex');
  });

  it('mark what Edit’s 3D gate refuses: Edit’s 3D marks, then its ✕ at each point they do not cover', () => {
    /** A vertex Edit's 3D check marks, as the bridge sends it. */
    const closure = (rule: string, x: number, y: number, k = 1) => ({
      id: `CheckCamv-${k}`,
      kind: 'SpatialClosure',
      severity: 'error',
      point: { x, y },
      rule,
      residual_degrees: 30,
    });
    const notFoldable = (reason: string, points: [number, number][], findings?: unknown[]) =>
      refused({
        code: 'import_not_foldable_3d',
        reason,
        points,
        ...(findings ? { findings } : {}),
      });
    // A vertex that does not close at its angles: Edit's mark covers the point the gate names.
    const rigid = closure('Rigid', 0.5, 0.5);
    expect(collapseProblem(notFoldable('vertex_closure', [[0.5, 0.5]], [rigid]))).toEqual({
      problem: 'closure',
      findings: [rigid],
      points: [],
    });
    // Edit marks none: the gate's point is Edit's ✕.
    expect(collapseProblem(notFoldable('vertex_closure', [[0.25, 0.5]]))).toEqual({
      problem: 'closure',
      findings: [
        {
          id: 'import_not_foldable_3d-1',
          kind: 'import_not_foldable_3d',
          severity: 'error',
          point: { x: 0.25, y: 0.5 },
        },
      ],
      points: [],
    });
    // By the flat rules, at a vertex whose folds are all flat: worded as a flat refusal.
    expect(
      collapseProblem(notFoldable('flat_foldability', [[0.5, 0.5]], [marks('Maekawa', 0.5, 0.5)]))
        .problem
    ).toBe('vertex');
    // The paper through itself, and any other shape it cannot take: an ✕ at each point it names.
    const crossing = collapseProblem(
      notFoldable('local_crossing', [
        [0.2, 0.2],
        [0.8, 0.8],
      ])
    );
    expect(crossing.problem).toBe('crossing');
    expect(crossing.findings.map(({ point }) => point)).toEqual([
      { x: 0.2, y: 0.2 },
      { x: 0.8, y: 0.8 },
    ]);
    expect(collapseProblem(notFoldable('loop_not_closed', [])).problem).toBe('shape');
    expect(collapseProblem(notFoldable('open_in_one_plane', [[0.5, 0.25]])).problem).toBe('shape');
    // Edit marks the paper passing through itself at a vertex: its own sentence says so.
    const through = closure('SelfIntersection', 0.5, 0.5);
    expect(collapseProblem(notFoldable('local_crossing', [[0.5, 0.5]], [through]))).toEqual({
      problem: 'closure',
      findings: [through],
      points: [],
    });
    // No layer order in 3D: a sentence, by why, with what Edit marks beside it.
    expect(collapseProblem(refused({ code: 'import_3d_no_order', why: 'none' }))).toEqual({
      problem: 'order-3d',
      findings: [],
      points: [],
    });
    expect(
      collapseProblem(refused({ code: 'import_3d_no_order', why: 'refused', gate: 'faces_cross' }))
        .problem
    ).toBe('order-3d');
    expect(
      collapseProblem(refused({ code: 'import_3d_no_order', why: 'gave_up', findings: [rigid] }))
    ).toEqual({ problem: 'order-3d-slow', findings: [rigid], points: [] });
  });
});

describe('Collapse’s folds once it folds', () => {
  it('are every piece by the letter a pick sets it to, or else by what it is', () => {
    const piece = (
      a: SheetPoint,
      b: SheetPoint,
      now: FoldCollapsePiece['now'],
      line?: number
    ): FoldCollapsePiece => ({
      sheet: [a, b],
      now,
      letter: 'valley',
      mark: false,
      ...(line === undefined ? {} : { line }),
    });
    const fold = piece([0.5, 0], [0.5, 0.5], 'mountain');
    const precrease = piece([0.5, 0.5], [1, 1], 'open');
    const pieces = [
      fold,
      precrease,
      piece([0, 0.5], [0.5, 0.5], 'valley', 0),
      // An Auxiliary line folds nothing.
      piece([0.5, 0.5], [0.5, 1], 'open', 1),
    ];
    expect(collapseFolds(pieces, [])).toEqual([
      { a: [0.5, 0], b: [0.5, 0.5] },
      { a: [0, 0.5], b: [0.5, 0.5] },
    ]);
    // The precrease set to a valley folds; the fold opened folds no more.
    const set = (to: FoldCollapsePiece, letter: FoldCollapsePick['to']): FoldCollapsePick => ({
      a: to.sheet[0],
      b: to.sheet[1],
      to: letter,
      was: to.now,
      letter: 'valley',
    });
    expect(collapseFolds(pieces, [set(precrease, 'valley'), set(fold, 'open')])).toEqual([
      { a: [0.5, 0.5], b: [1, 1] },
      { a: [0, 0.5], b: [0.5, 0.5] },
    ]);
  });
});
