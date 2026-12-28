import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import type { FoldOverlayInks } from '../canvas/foldPaneOverlays';
import type { FoldPickIndex } from '../canvas/foldPicking';
import type { FoldPlacedMap } from '../canvas/placed/foldPlacedMap';
import type { FoldModelLine, SheetPoint } from '../document/foldSequenceDocument';
import { repeatOverlay } from './repeatCanvas';
import {
  repeatAxisAtPlaced,
  repeatAxisLinesPlaced,
  repeatDrawnLinePlaced,
} from './repeatCanvasPlaced';

/**
 * Repeat on a 3D state's picture (`repeatCanvasPlaced.ts`; plan
 * `fold-3d-repeat`, R14 and cases P1–P3), over a stub of the frame's map:
 * an axis on the paper the eye sees, face by face; the axis under the pointer
 * by distances on the pane, which perspective scales; a line drawn that is
 * no axis, cell by cell on the face the eye sees there.
 */

const INKS: FoldOverlayInks = {
  accent: [0, 0, 1, 1],
  mark: [0, 0, 0, 1],
  outline: [1, 1, 1, 1],
  selection: [1, 0.8, 0.4, 1],
};
/** The sheet: two unit squares side by side along x. */
const SHEET: SheetPoint[] = [
  [0, 0],
  [2, 0],
  [2, 1],
  [0, 1],
];
/** Across both squares, halfway up. */
const ACROSS: FoldModelLine = { n: [0, 1], d: 0.5 };

/** Face `k`: the unit square at x = k. */
const square = (k: number): SheetPoint[] => [
  [k, 0],
  [k + 1, 0],
  [k + 1, 1],
  [k, 1],
];
const holds = (face: number, [x, y]: SheetPoint) =>
  x >= face - 1e-9 && x <= face + 1 + 1e-9 && y >= -1e-9 && y <= 1 + 1e-9;

/**
 * The reads Repeat makes of a frame's map, over one plane of unit squares
 * side by side along x: `seen`, whether the eye sees a face's paper at a
 * sheet point (no nearer paper covers it); `draw`, where the frame drew it.
 */
function stubMap({
  faces = 2,
  seen = () => true,
  draw = (_, [x, y]) => ({ x, y }),
}: {
  faces?: number;
  seen?: (face: number, at: SheetPoint) => boolean;
  draw?: (face: number, at: SheetPoint) => Point;
} = {}): FoldPlacedMap {
  return {
    planes: 1,
    planeFaces: (plane: number) => (plane === 0 ? Array.from({ length: faces }, (_, k) => k) : []),
    faceRing: (face: number) => square(face),
    visibleOn: (face: number, at: SheetPoint) => holds(face, at) && seen(face, at),
    sheetOn: (face: number, at: SheetPoint) => (holds(face, at) ? draw(face, at) : null),
  } as unknown as FoldPlacedMap;
}

const xsOf = (stroke: readonly [Point, Point]) => stroke.map((end) => end.x).sort((a, b) => a - b);
/** A stroke's ends' x, in order, are `xs`. */
const expectXs = (stroke: { a: Point; b: Point }, xs: readonly [number, number]) =>
  xsOf([stroke.a, stroke.b]).forEach((x, k) => expect(x).toBeCloseTo(xs[k]!, 12));

describe('Repeat’s axes on a 3D state’s paper', () => {
  it('P1: draws an axis across two faces, one of them hidden, as one stroke, where the frame drew the face the eye sees', () => {
    // Each face drawn on its own layer, lifted by its own amount, as a spread draws them.
    const draw = (face: number, [x, y]: SheetPoint): Point => ({ x, y: y + face * 0.01 });
    const strokes = repeatAxisLinesPlaced(stubMap({ seen: (face) => face === 1, draw }), ACROSS);
    expect(strokes).toHaveLength(1);
    const [stroke] = strokes;
    const [left, right] = xsOf(stroke!);
    expect(left).toBeCloseTo(1, 12);
    expect(right).toBeCloseTo(2, 12);
    for (const end of stroke!) expect(end.y).toBeCloseTo(0.51, 12);
    // Both seen: a stroke on each face; neither: none.
    expect(repeatAxisLinesPlaced(stubMap({ draw }), ACROSS)).toHaveLength(2);
    expect(repeatAxisLinesPlaced(stubMap({ seen: () => false }), ACROSS)).toEqual([]);
    // Off the paper, none.
    expect(repeatAxisLinesPlaced(stubMap(), { n: [0, 1], d: 3 })).toEqual([]);
  });

  it('P1, a narrow flap in front: leaves out what it covers, though it is narrower than a sample’s gap, in perspective too', () => {
    /** The axis x = ½, across face 0 alone; face 1 drawn in front of it as a band, `band` high on the pane. */
    const AXIS: FoldModelLine = { n: [1, 0], d: 0.5 };
    const strokesUnder = (band: readonly [number, number], face0: (at: SheetPoint) => Point) => {
      const draw = (face: number, [x, y]: SheetPoint): Point =>
        face === 1 ? { x: 2 * (x - 1), y: band[0] + (band[1] - band[0]) * y } : face0([x, y]);
      const seen = (face: number, at: SheetPoint) => {
        const { y } = face0(at);
        return face === 1 || !(y > band[0] && y < band[1]);
      };
      return repeatAxisLinesPlaced(stubMap({ seen, draw }), AXIS).map((stroke) =>
        stroke.map((end) => end.y).sort((a, b) => a - b)
      );
    };
    const expectSpans = (spans: number[][], ys: readonly [number, number, number, number]) => {
      expect(spans).toHaveLength(2);
      const [low, high] = [...spans].sort((a, b) => a[0]! - b[0]!);
      // Its edges where the band's are drawn.
      [...low!, ...high!].forEach((y, k) => expect(y).toBeCloseTo(ys[k]!, 9));
    };
    // Face 0 as the sheet: covered from 0.40 to 0.43 on the sheet, between two even samples (0.375 and 0.5).
    expectSpans(
      strokesUnder([0.4, 0.43], ([x, y]) => ({ x, y })),
      [0, 0.4, 0.43, 1]
    );
    // In perspective, farther up the sheet drawn smaller: the band covers the sheet from 0.214 to 0.235, between 0.125 and 0.25.
    expectSpans(
      strokesUnder([0.3, 0.32], ([x, y]) => ({ x: x / (0.5 + y), y: y / (0.5 + y) })),
      [0, 0.3, 0.32, 2 / 3]
    );
  });

  it('leaves out what nearer paper covers of a face, to within a sixteenth of a sample’s gap', () => {
    // Face 0 covered left of x = 0.3, along a stroke of length 1: 8 samples, each change halved 4 times.
    const [stroke, ...more] = repeatAxisLinesPlaced(
      stubMap({ faces: 1, seen: (_, [x]) => x > 0.3 }),
      ACROSS
    );
    expect(more).toEqual([]);
    const [left, right] = xsOf(stroke!);
    expect(Math.abs(left! - 0.3)).toBeLessThan(1 / 8 / 16);
    expect(right).toBeCloseTo(1, 12);
  });

  it('works an axis out once per map: the overlay and the hover read the same strokes', () => {
    const map = stubMap();
    expect(repeatAxisLinesPlaced(map, ACROSS)).toBe(
      repeatAxisLinesPlaced(map, { n: [0, 1], d: 0.5 })
    );
    expect(repeatAxisLinesPlaced(stubMap(), ACROSS)).not.toBe(repeatAxisLinesPlaced(map, ACROSS));
  });

  it('draws the axes on both panes: across the sheet on the crease pattern, on the paper as drawn on the 3D pane', () => {
    const overlay = repeatOverlay(null, SHEET, [ACROSS], 0, -1, [], null, INKS, {
      map: stubMap({ seen: (face) => face === 0 }),
    });
    expect(overlay.creasePattern.strokes).toHaveLength(1);
    expectXs(overlay.creasePattern.strokes[0]!, [0, 2]);
    expect(overlay.folded.strokes).toHaveLength(1);
    expectXs(overlay.folded.strokes[0]!, [0, 1]);
    // The taken axis, in Edit's selection colour on both.
    for (const stroke of [...overlay.creasePattern.strokes, ...overlay.folded.strokes])
      expect(stroke.color).toEqual([1, 0.8, 0.4, 0.95]);
  });

  it('P2: finds the axis under the pointer by its distance on the pane, which perspective scales', () => {
    // One face seen in perspective: paper farther up the sheet is deeper, drawn smaller.
    const draw = (_: number, [x, y]: SheetPoint): Point => ({ x: x / (0.5 + y), y: y / (0.5 + y) });
    const map = stubMap({ faces: 1, draw });
    const near: FoldModelLine = { n: [0, 1], d: 0.1 };
    const far: FoldModelLine = { n: [0, 1], d: 0.9 };
    const axes = [near, far];
    const radius = 0.05;
    // 0.04 off the near axis on the sheet, within the radius there: 0.052 off it on the pane, where near paper is drawn larger.
    expect(repeatAxisAtPlaced(map, axes, draw(0, [0.5, 0.14]), radius)).toBe(-1);
    expect(repeatAxisAtPlaced(map, axes, draw(0, [0.5, 0.12]), radius)).toBe(0);
    // 0.15 off the far axis on the sheet, three radii there: 0.043 off it on the pane.
    const offFar = draw(0, [0.5, 0.75]);
    expect(repeatAxisAtPlaced(map, axes, offFar, radius)).toBe(1);
    // An axis that is no choice is never under the pointer.
    expect(repeatAxisAtPlaced(map, axes, offFar, radius, (k) => k !== 1)).toBe(-1);
  });

  it('takes the nearest of two axes drawn within the radius, and none where no stroke is', () => {
    const map = stubMap();
    const low: FoldModelLine = { n: [0, 1], d: 0.48 };
    expect(repeatAxisAtPlaced(map, [low, ACROSS], { x: 0.5, y: 0.495 }, 0.05)).toBe(1);
    expect(repeatAxisAtPlaced(map, [low, ACROSS], { x: 0.5, y: 0.485 }, 0.05)).toBe(0);
    // Hidden paper draws no stroke: nothing there to be under the pointer.
    expect(
      repeatAxisAtPlaced(
        stubMap({ seen: (face) => face === 1 }),
        [ACROSS],
        { x: 0.5, y: 0.5 },
        0.05
      )
    ).toBe(-1);
  });
});

describe('a line drawn on a 3D state that is no axis', () => {
  // The first pick's plane: two cells along x, each a stack of two faces (top first); every face's sheet is the plane's frame.
  const cell = (k: number): Point[] => square(k).map(([x, y]) => ({ x, y }));
  const index = {
    scene: { face_transforms: [0, 1, 2, 3].map(() => [1, 0, 0, 0, 1, 0]) },
    subfaces: [
      { polygon: cell(0), stack: [0, 1] },
      { polygon: cell(1), stack: [2, 3] },
    ],
    placed: {
      plane: 0,
      frame: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] },
      toPane: (point: Point) => point,
    },
  } as unknown as FoldPickIndex;
  /** The frame: each face drawn on its own layer, the eye seeing face 1 over the first cell and face 2 over the second. */
  const map = {
    planes: 0,
    planeFaces: () => [],
    sheetOn: (face: number, [x, y]: SheetPoint) => ({ x, y: y + face * 0.01 }),
    visibleOn: (face: number) => face === 1 || face === 2,
  } as unknown as FoldPlacedMap;

  it('P3: is shown refused face by face, on the face the eye sees in each cell, in the pick’s accent and on that pane alone', () => {
    const overlay = repeatOverlay(
      index,
      SHEET,
      [],
      -1,
      -1,
      [],
      { sheet: ACROSS, pane: 'folded', drawn: ACROSS },
      INKS,
      { map }
    );
    expect(overlay.creasePattern.strokes).toEqual([]);
    const strokes = overlay.folded.strokes;
    expect(strokes).toHaveLength(2);
    const [first, second] = strokes;
    expectXs(first!, [0, 1]);
    expect(first!.a.y).toBeCloseTo(0.51, 12);
    expectXs(second!, [1, 2]);
    expect(second!.a.y).toBeCloseTo(0.52, 12);
    // A refusal, not an axis: the pick's accent, fainter than a pick.
    for (const stroke of strokes) {
      expect(stroke.color).toEqual([0, 0, 1, 0.55]);
      expect(stroke.widthMul).toBe(1.6);
    }
  });

  it('draws nothing off the paper, nor without the plane its first pick fixed', () => {
    const off: FoldModelLine = { n: [0, 1], d: 3 };
    expect(
      repeatOverlay(
        index,
        SHEET,
        [],
        -1,
        -1,
        [],
        { sheet: off, pane: 'folded', drawn: off },
        INKS,
        { map }
      ).folded.strokes
    ).toEqual([]);
    expect(repeatDrawnLinePlaced(null, map, ACROSS)).toEqual([]);
    const flat = { ...index, placed: undefined } as unknown as FoldPickIndex;
    expect(repeatDrawnLinePlaced(flat, map, ACROSS)).toEqual([]);
  });
});
