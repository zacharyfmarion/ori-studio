import { describe, expect, it } from 'vitest';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import type { FoldActionGeometry, FoldScene } from '../../fold/engine/foldEngineWire';
import { squareScene } from '../../fold/sequence/foldScene.fixtures';
import type { Point } from '../../lib/geometry';
import { arrowPolyline } from '../annotate/annotationHit';
import { ARROW_BEND, type PicturePoint } from '../annotate/annotationModel';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  crossesWithin,
  footWithin,
  laidFoldArrows,
  sideScore,
  type StepArrowPicture,
} from './foldArrowLooks';
import { foldStepAction } from './foldStepMarkPlan';

/**
 * Where a precrease of a segment of its line runs its arrow from, and where an
 * arrow left at the engine's grip finds room within reach (rounds 6b and 7),
 * on flat sheets built here:
 *
 * - a partial precrease that creases a fifth of its line or more creases a
 *   segment, and its arrow crosses the line within that segment: from the
 *   corner that travels farthest where that corner's way crosses it, ends
 *   included; otherwise from the nearest corner whose way does, small near
 *   the crease, with room at the farthest that does (round 7); failing one,
 *   with the engine's ends across the middle of the segment, high on the
 *   flap, with room across the quarter whose paper reaches farther (round 7)
 *   — bowed to the side whose arc crosses within it. Less is a pinch, whose
 *   arrow says the move;
 * - where the paper's farthest point lands out of reach, the arrow left at
 *   the engine's grip has room where its paper travels farthest among the
 *   paper whose landing is within reach — for a segment, within it (round 7).
 */

type Pair = readonly [number, number];

const at = ([x, y]: Pair): Point => ({ x, y });

/** A flat sheet of one face, front up: its outline the convex `ring`, counter-clockwise. */
function flatSheet(ring: readonly Pair[]): FoldScene {
  const square = squareScene();
  const outline = ring.map(at);
  const next = (k: number) => outline[(k + 1) % outline.length]!;
  return {
    ...square,
    faces: [
      {
        ...square.faces[0]!,
        outline,
        points: outline.map((_, k) => k),
        edges: outline.map((from, k) => ({ from, to: next(k), kind: 'border' as const })),
      },
    ],
    subfaces: [{ polygon: outline, faces_top_to_bottom: [0] }],
    sheet_points: outline,
    creases: outline.map((from, k) => ({ ...square.creases[0]!, id: k, from, to: next(k) })),
  };
}

/** Where `point` lands folded over the line through `line`'s two points. */
function mirrored(point: Pair, [a, b]: readonly [Pair, Pair]): Pair {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const along = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy);
  return [2 * (a[0] + dx * along) - point[0], 2 * (a[1] + dy * along) - point[1]];
}

/** The engine's picture of a fold of a one-face sheet: its line — the stretch it creases — and its grip. */
function engineAction(
  kind: FoldActionGeometry['kind'],
  line: readonly [Pair, Pair],
  grip: Pair
): FoldActionGeometry {
  const [from, to] = [at(line[0]), at(line[1])];
  return {
    kind,
    direction: 'valley',
    line: [from, to],
    spans: [{ from, to, hidden: false }],
    moving: [0],
    grip: { at: at(grip), image: at(mirrored(grip, line)), hidden_at: 0, hidden_image: null },
  };
}

const expectAt = (point: Point | undefined, [x, y]: Pair) => {
  expect(point?.x).toBeCloseTo(x, 9);
  expect(point?.y).toBeCloseTo(y, 9);
};

/**
 * A sheet whose paper above the x-axis has three corners off it: the one that
 * travels farthest, (0.8, 1), over the right of the axis, and two nearer ones
 * over its left, (−0.6, 0.6) and (−1, 0.2). The axis crosses it from (−1, 0)
 * to (0.925, 0).
 */
const PENTAGON = flatSheet([
  [-1, -0.6],
  [1, -0.6],
  [0.8, 1],
  [-0.6, 0.6],
  [-1, 0.2],
]);

/** A valley precrease of a sheet's axis — the pentagon's by default — creasing it from `from` to `to`, the paper above it folding down. */
function creasingTheAxis(from: Pair, to: Pair, grip: Pair, sheet: FoldScene = PENTAGON) {
  const op: FoldOp = {
    kind: 'precrease',
    direction: 'valley',
    line: {
      via: 'free',
      through: [
        [-1, 0],
        [1, 0],
      ],
    },
    seed: { scope: 'all' },
    extent: {
      kind: 'segment',
      from: { kind: 'point', at: [...from] },
      to: { kind: 'point', at: [...to] },
    },
  };
  const placed = foldStepAction(engineAction('precrease', [from, to], grip), { op, parent: sheet });
  return { placed, tail: placed.tails?.grip?.front };
}

describe('a precrease of a segment of its line', () => {
  it('runs from the nearest corner whose way crosses the segment, where the one that travels farthest crosses outside it, with room at the farthest that does (round 7)', () => {
    // The left half of the axis creased: a segment, half its line across the paper.
    const { placed, tail } = creasingTheAxis([-1, 0], [0, 0], [-0.5, 0.25]);
    expect(placed.creasesSegment).toBe(true);
    // The corner that travels farthest lands across the dotted right half: set aside.
    expectAt(tail?.farthest?.grip.at, [0.8, 1]);
    // Of the two corners over the left half, the nearer the line runs to where it lands, small near the crease.
    expectAt(tail?.corner?.grip.at, [-1, 0.2]);
    expectAt(tail?.corner?.grip.image, [-1, -0.2]);
    // The farther, should that be too short to draw.
    expectAt(tail?.roomier?.grip.at, [-0.6, 0.6]);
    expectAt(tail?.roomier?.grip.image, [-0.6, -0.6]);
  });

  it('has no room elsewhere where one corner alone crosses the segment', () => {
    // Creased from (−0.7, 0) to the middle: (−0.6, 0.6) alone lies over it.
    const { tail } = creasingTheAxis([-0.7, 0], [0, 0], [-0.35, 0.25]);
    expectAt(tail?.corner?.grip.at, [-0.6, 0.6]);
    expect(tail?.roomier).toBeUndefined();
  });

  it('keeps the corner that travels farthest where its way crosses the segment at the segment’s end', () => {
    // Creased from (−0.2, 0) to the foot of (0.8, 1).
    const { placed, tail } = creasingTheAxis([-0.2, 0], [0.8, 0], [0.3, 0.3]);
    expect(placed.creasesSegment).toBe(true);
    expectAt(tail?.corner?.grip.at, [0.8, 1]);
    expect(tail?.farthest).toBeUndefined();
  });

  it('crosses the middle of the segment with the engine’s ends, high on the flap, where no corner’s way crosses it, with room across its quarter that reaches farther (round 7)', () => {
    // The middle of the axis creased: no corner of the paper above it lies over that stretch.
    const { placed, tail } = creasingTheAxis([-0.4, 0], [0.5, 0], [0.05, 0.3]);
    expect(placed.creasesSegment).toBe(true);
    expectAt(tail?.farthest?.grip.at, [0.8, 1]);
    // Above a point x of the axis, the paper reaches the top edge, the line from (−0.6, 0.6) to (0.8, 1); the
    // engine's tail is 0.7 of the way out.
    const top = (x: number) => 0.6 + ((x + 0.6) / 1.4) * 0.4;
    // Square out from the segment's middle, x = 0.05, rather than from the corner set aside, whose way crosses the
    // dotted rest of the line.
    expect(tail?.corner?.along).toBe(true);
    expectAt(tail?.corner?.grip.at, [0.05, 0.7 * top(0.05)]);
    expectAt(tail?.corner?.grip.image, [0.05, -0.7 * top(0.05)]);
    // Its quarter toward (0.8, 1), x = 0.275, reaches farther than the other, x = −0.175.
    expect(tail?.roomier?.along).toBe(true);
    expectAt(tail?.roomier?.grip.at, [0.275, 0.7 * top(0.275)]);
  });

  it('is a pinch where it creases less than a fifth of its line, its arrow from the corner that travels farthest', () => {
    // 0.3 of the 1.925 the axis runs across the paper.
    const { placed, tail } = creasingTheAxis([-1, 0], [-0.7, 0], [-0.85, 0.1]);
    expect(placed.creasesSegment).toBeUndefined();
    expect(placed.uncreased).toHaveLength(1);
    expectAt(tail?.corner?.grip.at, [0.8, 1]);
    expect(tail?.farthest).toBeUndefined();
  });

  it('finds an arrow left at the engine’s grip room within the segment, not where its paper travels farthest beyond it (round 7)', () => {
    // A rectangle whose top edge runs parallel to the axis: a whole edge travels farthest, no one corner.
    const rectangle = flatSheet([
      [-1, -0.5],
      [1, -0.5],
      [1, 0.5],
      [-1, 0.5],
    ]);
    // The axis creased over its left 0.6 of 2.
    const { placed, tail } = creasingTheAxis([-1, 0], [-0.4, 0], [-0.7, 0.25], rectangle);
    expect(placed.creasesSegment).toBe(true);
    expect(tail?.corner).toBeUndefined();
    expect(tail?.farthest).toBeUndefined();
    // The edge travels farthest across the middle of its stretch, x = 0, on the dotted rest of the line: the room is
    // across the segment's middle instead, x = −0.7, the paper reaching as far over both its quarters.
    expect(tail?.roomier?.along).toBe(true);
    expectAt(tail?.roomier?.grip.at, [-0.7, 0.35]);
    expectAt(tail?.roomier?.grip.image, [-0.7, -0.35]);
  });
});

describe('room within reach', () => {
  /**
   * A strip five times as tall as it is wide: an arrow may reach a quarter of
   * its height past it, so a point lands within reach up to y = 1.25.
   */
  const STRIP = flatSheet([
    [0, 0],
    [0.2, 0],
    [0.2, 1],
    [0, 1],
  ]);
  /** The bottom of the strip valley-folded up along y = `y`. */
  const foldedUpAt = (y: number) => {
    const op: FoldOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0, y],
          [0.2, y],
        ],
      },
      moving: [0.1, y / 2],
      seed: { scope: 'all' },
    };
    const line: readonly [Pair, Pair] = [
      [0, y],
      [0.2, y],
    ];
    return foldStepAction(engineAction('fold', line, [0.1, 0.3 * y]), { op, parent: STRIP }).tails
      ?.grip?.front;
  };

  it('has room where the paper whose landing is within reach travels farthest, where the farthest point lands out of reach', () => {
    // Folded up at 0.9, the bottom edge would land at 1.8: the arrow stays at the engine's grip.
    const tail = foldedUpAt(0.9);
    expect(tail?.corner).toBeUndefined();
    // The paper from y = 0.55 up lands within reach, at 1.25 at most: the edge there is the most room it gives.
    expect(tail?.roomier?.along).toBe(true);
    expect(tail?.roomier?.fromEdge?.grip.at.y).toBeCloseTo(0.55, 6);
    expect(tail?.roomier?.fromEdge?.grip.image.y).toBeCloseTo(1.25, 6);
    expect(tail?.roomier?.fromEdge?.grip.image.y).toBeLessThanOrEqual(1.25);
  });

  it('needs no room where the farthest point lands within reach: the arrow runs where the paper travels farthest', () => {
    // Folded up at 0.6, the bottom edge lands at 1.2.
    const tail = foldedUpAt(0.6);
    expect(tail?.corner?.along).toBe(true);
    expectAt(tail?.corner?.fromEdge?.grip.at, [0.1, 0]);
    expect(tail?.roomier).toBeUndefined();
  });
});

describe('the side a segment’s arrow is laid on', () => {
  /** A square picture, all paper. */
  const SQUARE: StepArrowPicture = {
    frame: { width: 1, height: 1 },
    onPaper: ([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1,
    front: true,
    paperArea: 1,
  };
  // The upper half of the picture's vertical middle line creased, and an arrow running left across its lower end.
  const creased: readonly [PicturePoint, PicturePoint] = [
    [0.5, 0],
    [0.5, 0.5],
  ];
  const from: PicturePoint = [0.95, 0.5];
  const to: PicturePoint = [0.05, 0.5];
  /** The arrow as the canvas draws it: an arc of `bend`, or hooked, its own loop over the tip. */
  const drawn = (bend: number, hook?: true) =>
    arrowPolyline({
      id: 'annotation-1',
      kind: 'fold-unfold-arrow',
      from,
      to,
      bend,
      ...(hook ? { hook } : {}),
    });

  it('reads where an arrow crosses the line, ends included', () => {
    // A positive bend bows to the left of travel: down the page, running left.
    expect(crossesWithin(drawn(ARROW_BEND), creased)).toBe(false);
    expect(crossesWithin(drawn(-ARROW_BEND), creased)).toBe(true);
    // Straight, it crosses at the segment's end.
    expect(crossesWithin(drawn(0), creased)).toBe(true);
    expect(footWithin(creased, [0.9, 0.5])).toBe(true);
    expect(footWithin(creased, [0.9, 0.51])).toBe(false);
  });

  it('scores the side whose arc crosses within the segment', () => {
    const arrow = { from, to, bend: ARROW_BEND, hook: false, creased };
    expect(sideScore(arrow, -1, SQUARE, []).creased).toBe(1);
    expect(sideScore(arrow, 1, SQUARE, []).creased).toBe(0);
    // Any other arrow scores neither side for it.
    const { creased: _none, ...plain } = arrow;
    expect(sideScore(plain, -1, SQUARE, []).creased).toBe(0);
  });

  it('scores the side whose loop crosses within the segment, for an arrow drawn looped over its tip', () => {
    // Scored with the loop it is drawn with: a fold-and-unfold arrow's own (round 7), not a valley hook's.
    const arrow = { from, to, bend: ARROW_BEND, hook: 'unfold' as const, creased };
    const sides = [1, -1] as const;
    const within = sides.map((side) => crossesWithin(drawn(side * ARROW_BEND, true), creased));
    // One way round crosses within the segment, the other past its end.
    expect(within).toContain(true);
    expect(within).toContain(false);
    for (const [k, side] of sides.entries())
      expect(sideScore(arrow, side, SQUARE, []).creased).toBe(within[k] ? 1 : 0);
  });

  it('bows to cross within the segment before it sags down the page or keeps the side it was laid with', () => {
    const mark: KnownDiagramAnnotation = {
      id: 'annotation-1',
      kind: 'fold-unfold-arrow',
      from,
      to,
      bend: ARROW_BEND,
    };
    // Laid with a positive bend, running sideways, it would sag down the page, as it was laid.
    const [sags] = laidFoldArrows([mark], [{ index: 0, plain: true }], SQUARE);
    expect(sags!.bend).toBeGreaterThan(0);
    const [crosses] = laidFoldArrows([mark], [{ index: 0, plain: true, creased }], SQUARE);
    expect(crosses!.bend).toBeLessThan(0);
  });
});
