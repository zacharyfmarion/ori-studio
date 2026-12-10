import { describe, expect, it } from 'vitest';
import type { FoldEngineRefused, FoldScene } from '../engine/foldEngineWire';
import type { FoldIsometry } from '../engine/foldEngineWire';
import { applyIsometry } from '../canvas/foldCanvasGeometry';
import {
  collapseLineAt,
  collapseLines,
  collapsePieceAt,
  collapsePieceIndex,
  collapsePieces,
  type FoldCollapsePiece,
} from './creaseCollapsePieces';
import {
  clickLine,
  collapseCreaseCount,
  collapseLetterOnSheet,
  collapsePicksKey,
  collapseStretches,
  pickOf,
  picksOn,
} from './creaseCollapsePicks';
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

/**
 * A flat square precreased along x = 1/3, x = 2/3 and y = 1/2, every crease
 * flat: the creases alone, which is all the pieces and lines read.
 */
function precreased(): FoldScene {
  const t = 1 / 3;
  const u = 2 / 3;
  const line = (id: number, from: [number, number], to: [number, number]) => ({
    id,
    from: { x: from[0], y: from[1] },
    to: { x: to[0], y: to[1] },
    kind: 'flat',
    letter: 'valley',
    made_at: 1,
  });
  return {
    creases: [
      line(0, [0, 0.5], [t, 0.5]),
      line(1, [t, 0.5], [u, 0.5]),
      line(2, [u, 0.5], [1, 0.5]),
      line(3, [t, 0], [t, 0.5]),
      line(4, [t, 0.5], [t, 1]),
      line(5, [u, 0], [u, 0.5]),
      line(6, [u, 0.5], [u, 1]),
    ],
    crease_marks: [],
  } as unknown as FoldScene;
}

/** The square's border vertices, where every crease of {@link precreased} ends. */
const EDGE = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
  [0, 0.5],
  [1, 0.5],
  [1 / 3, 0],
  [2 / 3, 0],
  [1 / 3, 1],
  [2 / 3, 1],
].map(([x, y]) => ({ x: x!, y: y! }));

/** A piece by its ends, with what it is now: for lines made by hand. */
const made = (
  a: [number, number],
  b: [number, number],
  now: FoldCollapsePiece['now'] = 'open'
): FoldCollapsePiece => ({ sheet: [a, b], now, letter: 'valley', mark: false });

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

describe('Collapse’s lines', () => {
  const at = (pieces: readonly FoldCollapsePiece[], a: [number, number], b: [number, number]) =>
    pieces.indexOf(pieceFrom(pieces, a, b)!);

  it('run on through the flat creases they cross, their pieces in order along them', () => {
    const pieces = collapsePieces(precreased());
    const { lines, lineOf } = collapseLines(pieces, EDGE);
    const left = at(pieces, [0, 0.5], [1 / 3, 0.5]);
    const middle = at(pieces, [1 / 3, 0.5], [2 / 3, 0.5]);
    const right = at(pieces, [2 / 3, 0.5], [1, 0.5]);
    // The horizontal, and each vertical through it.
    expect(lines).toHaveLength(3);
    expect(lines[lineOf[left]!]).toEqual([left, middle, right]);
    expect(lines[lineOf[at(pieces, [1 / 3, 0], [1 / 3, 0.5])]!]).toHaveLength(2);
    // A click sets its line; with Alt held, the piece alone.
    const index = { lines, lineOf };
    expect(collapseLineAt(index, middle, false)).toEqual([left, middle, right]);
    expect(collapseLineAt(index, middle, true)).toEqual([middle]);
  });

  it('end where a fold meets them, and carry on across a crease mark’s end', () => {
    const pieces = collapsePieces(scene());
    const { lines, lineOf } = collapseLines(pieces, EDGE);
    const line = (a: [number, number], b: [number, number]) =>
      lines[lineOf[at(pieces, a, b)]!]!.map((k) => pieces[k]!.sheet);
    // The mountain's halves run on through the flat diagonal.
    expect(line([0.5, 0], [0.5, 0.5])).toHaveLength(2);
    // The diagonal ends at the mountain, which may change its letter there…
    expect(line([0.5, 0.5], [1, 1])).toHaveLength(1);
    // …and runs on where the pinch ends on it.
    expect(line([0, 0], [0.25, 0.25])).toHaveLength(2);
  });

  it('join nothing at the paper’s edge, between letters, or where pieces lie one over another', () => {
    const halves = [made([0, 0.5], [0.5, 0.5]), made([0.5, 0.5], [1, 0.5])];
    expect(collapseLines(halves, []).lines).toEqual([[0, 1]]);
    expect(collapseLines(halves, [{ x: 0.5, y: 0.5 }]).lines).toHaveLength(2);
    // A mountain meeting a valley, and open halves where a fold ends.
    const letters = [made([0, 0.5], [0.5, 0.5], 'mountain'), made([0.5, 0.5], [1, 0.5], 'valley')];
    expect(collapseLines(letters, []).lines).toHaveLength(2);
    expect(collapseLines([...halves, made([0.5, 0.5], [0.5, 1], 'valley')], []).lines).toHaveLength(
      3
    );
    // A third piece along the line, over one of the halves: none of them joins.
    expect(collapseLines([...halves, made([0.5, 0.5], [0.8, 0.5])], []).lines).toHaveLength(3);
  });
});

describe('Collapse’s picks', () => {
  const pieces = collapsePieces(scene());
  const diagonal = pieceFrom(pieces, [0.5, 0.5], [1, 1])!;
  const fold = pieceFrom(pieces, [0.5, 0], [0.5, 0.5])!;

  it('set a piece to the letter in hand, set it again, or let it go', () => {
    const valley = clickLine([], [diagonal], 'valley');
    expect(valley).toEqual([
      { a: diagonal.sheet[0], b: diagonal.sheet[1], to: 'valley', was: 'open', letter: 'valley' },
    ]);
    // Again with another letter: set to that one.
    const mountain = clickLine(valley, [diagonal], 'mountain');
    expect(pickOf(mountain, diagonal)?.to).toBe('mountain');
    expect(mountain).toHaveLength(1);
    // Again with the same letter: let go.
    expect(clickLine(mountain, [diagonal], 'mountain')).toEqual([]);
    // A precrease clicked with Open, a mountain with Mountain: already that, nothing taken.
    expect(clickLine([], [diagonal], 'open')).toEqual([]);
    expect(clickLine([], [fold], 'mountain')).toEqual([]);
    // A mountain opened, then clicked with Mountain: back to what it is.
    const opened = clickLine([], [fold], 'open');
    expect(opened).toMatchObject([{ to: 'open', was: 'mountain', letter: 'mountain' }]);
    expect(clickLine(opened, [fold], 'mountain')).toEqual([]);
  });

  it('set a whole line, or let all of it go', () => {
    const grid = collapsePieces(precreased());
    const { lines } = collapseLines(grid, EDGE);
    const line = lines.find((each) => each.length === 3)!.map((k) => grid[k]!);
    const set = clickLine([], line, 'valley');
    expect(set.map((pick) => pick.to)).toEqual(['valley', 'valley', 'valley']);
    expect(clickLine(set, line, 'valley')).toEqual([]);
    // A piece set alone, then the line: all of it to the letter in hand.
    const one = clickLine([], [line[1]!], 'mountain');
    expect(clickLine(one, line, 'valley').map((pick) => pick.to)).toEqual([
      'valley',
      'valley',
      'valley',
    ]);
    expect(clickLine(clickLine([], [line[0]!], 'valley'), line, 'valley')).toHaveLength(3);
  });

  it('read the letter in hand from the side of the paper clicked', () => {
    expect(collapseLetterOnSheet('valley', true)).toBe('valley');
    expect(collapseLetterOnSheet('valley', false)).toBe('mountain');
    expect(collapseLetterOnSheet('mountain', false)).toBe('valley');
    expect(collapseLetterOnSheet('open', false)).toBe('open');
  });

  it('count a run of one letter along a line as one crease', () => {
    const grid = collapsePieces(precreased());
    const index = { pieces: grid, ...collapseLines(grid, EDGE) };
    const [horizontal, ...verticals] = [...index.lines].sort((p, q) => q.length - p.length);
    const line = horizontal!.map((k) => grid[k]!);
    const whole = clickLine([], line, 'valley');
    expect(collapseCreaseCount(whole, index)).toBe(1);
    const vertical = verticals[0]!.map((k) => grid[k]!);
    expect(collapseCreaseCount(clickLine(whole, vertical, 'mountain'), index)).toBe(2);
    // Its middle set to the other letter alone: three runs; let go, two.
    expect(collapseCreaseCount(clickLine(whole, [line[1]!], 'mountain'), index)).toBe(3);
    expect(collapseCreaseCount(clickLine(whole, [line[1]!], 'valley'), index)).toBe(2);
    expect(collapseCreaseCount([], index)).toBe(0);
  });

  it('are asked for as stretches, keyed whatever their order, and let go when the paper has no piece for them', () => {
    const picks = clickLine(clickLine([], [diagonal], 'valley'), [fold], 'open');
    expect(collapseStretches(picks)).toEqual([
      { a: diagonal.sheet[0], b: diagonal.sheet[1], to: 'valley' },
      { a: fold.sheet[0], b: fold.sheet[1], to: 'open' },
    ]);
    expect(collapsePicksKey(picks)).toBe(collapsePicksKey([...picks].reverse()));
    expect(picksOn(picks, pieces)).toBe(picks);
    expect(picksOn(picks, [fold])).toEqual([picks[1]]);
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

  it('say why the creases do not fold, and where', () => {
    const refused = (refusal: Record<string, unknown>) =>
      ({ status: 'refused', refusal }) as unknown as FoldEngineRefused;
    expect(
      collapseProblem(
        refused({ code: 'collapse_not_flat_at_vertex', rule: 'maekawa', point: [0.5, 0.5] })
      )
    ).toEqual({
      problem: 'vertex',
      points: [[0.5, 0.5]],
    });
    expect(
      collapseProblem(refused({ code: 'import_no_order', points: [[0.2, 0.3], 'x'] }))
    ).toEqual({ problem: 'order', points: [[0.2, 0.3]] });
    expect(
      collapseProblem(refused({ code: 'collapse_crease_missing', point: [0, 1] })).problem
    ).toBe('other');
  });
});
