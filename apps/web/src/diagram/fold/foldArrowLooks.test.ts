import { describe, expect, it } from 'vitest';

import { edgeHookCubics } from '../../lib/stepDiagram/hookedArrowGeometry';
import { ARROW_BEND, arrowApex, type PicturePoint } from '../annotate/annotationModel';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import type { DiagramAnnotationKind, KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  edgeHookEnds,
  laidFoldArrows,
  markObstacle,
  mayHook,
  sideScore,
  type PictureEdge,
  type StepArrowPicture,
  type StepFoldArrow,
} from './foldArrowLooks';

const mm = mmInPictureUnits;

/** A square picture whose paper is all of it, seen from the front. */
const SQUARE: StepArrowPicture = {
  frame: { width: 1, height: 1 },
  onPaper: ([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1,
  front: true,
};

let ids = 0;
function arrow(
  kind: DiagramAnnotationKind,
  from: PicturePoint,
  to: PicturePoint,
  rest: Partial<KnownDiagramAnnotation> = {}
): KnownDiagramAnnotation {
  return { id: `annotation-${(ids += 1)}`, kind, from, to, bend: ARROW_BEND, ...rest };
}

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Every fold arrow among `marks`, as the step would hand them over. */
const allArrows = (marks: readonly KnownDiagramAnnotation[], facts: Partial<StepFoldArrow> = {}) =>
  marks.flatMap((mark, index) =>
    mark.kind === 'valley-arrow' || mark.kind === 'mountain-arrow' ? [{ ...facts, index }] : []
  );

/** A tail on an edge of the paper that moves (rule 1). */
const ON_EDGE: StepFoldArrow['tail'] = { on: 'edge' };

describe('whether a valley arrow is hooked', () => {
  const long = arrow('valley-arrow', [0.2, 0.5], [0.6, 0.5]);
  const onEdge = { tail: ON_EDGE };

  it('hooks one long enough, its tail on an edge or at a corner of the paper that moves, in front, on no circled point', () => {
    expect(mayHook(long, onEdge, [])).toBe(true);
    expect(mayHook(long, { tail: { on: 'corner', flap: [] } }, [])).toBe(true);
    // A circle 2 mm off its tail does not sit on it.
    expect(mayHook(long, onEdge, [[0.2 - mm(2), 0.5]])).toBe(true);
  });

  it('draws a plain arc from a tail inside a face: a loop starts on an edge', () => {
    expect(mayHook(long, {}, [])).toBe(false);
  });

  it('draws a plain arc for a bare sheet’s fold in half or a squash, a short arrow, one from behind a flap and one from a circled point', () => {
    expect(mayHook(long, { ...onEdge, plain: true }, [])).toBe(false);
    expect(mayHook(arrow('valley-arrow', [0.2, 0.5], [0.2 + mm(4.9), 0.5]), onEdge, [])).toBe(
      false
    );
    expect(mayHook(arrow('valley-arrow', [0.2, 0.5], [0.2 + mm(5.1), 0.5]), onEdge, [])).toBe(true);
    expect(mayHook({ ...long, behind: { from: 1 } }, onEdge, [])).toBe(false);
    // Only its tail counts: a tip that lands behind is still drawn hooked.
    expect(mayHook({ ...long, behind: { to: 2 } }, onEdge, [])).toBe(true);
    expect(mayHook(long, onEdge, [[0.2, 0.5 + mm(0.8)]])).toBe(false);
  });
});

describe('the side a fold arrow is laid on', () => {
  const plainArc = (from: PicturePoint, to: PicturePoint, bend = ARROW_BEND) => ({
    from,
    to,
    bend,
    hook: false,
  });

  it('keeps out of the step number’s corner, above the picture’s top left', () => {
    // Along the top edge near its left: bowed up, the arc would run where the number is set.
    const along = plainArc([0.02, 0.005], [0.32, 0.005]);
    expect(sideScore(along, 1, SQUARE, []).clear).toBe(0);
    expect(sideScore(along, -1, SQUARE, []).clear).toBe(1);
    // Along the top edge's right part the number is not there: either side is clear.
    const right = plainArc([0.6, 0.005], [0.9, 0.005]);
    expect(sideScore(right, 1, SQUARE, []).clear).toBe(1);
    // Down the left edge near the top, bowed out to the left, as well.
    const down = plainArc([0.005, 0.02], [0.005, 0.32]);
    expect(sideScore(down, -1, SQUARE, []).clear).toBe(0);
    expect(sideScore(down, 1, SQUARE, []).clear).toBe(1);
  });

  it('keeps out of the caption’s room under the picture', () => {
    const along = plainArc([0.6, 0.995], [0.3, 0.995]);
    // Running left, its left is down the page: past the bottom edge.
    expect(sideScore(along, 1, SQUARE, []).clear).toBe(0);
    expect(sideScore(along, -1, SQUARE, []).clear).toBe(1);
  });

  it('keeps clear of the step’s other marks: a push beside it', () => {
    const fold = plainArc([0.3, 0.5], [0.7, 0.5]);
    // A push standing just over the arc's apex: bowed up, the arc runs into it.
    const push = markObstacle(arrow('push-arrow', [0.5, 0.4], [0.5, 0.47]))!;
    expect(sideScore(fold, 1, SQUARE, [push]).clear).toBe(0);
    expect(sideScore(fold, -1, SQUARE, [push]).clear).toBe(1);
  });

  it('loops a hook off the paper where one side can', () => {
    // Up the paper's left edge, a hair inside it: one side loops off the paper, the other over it.
    const hook = {
      from: [0.004, 0.6] as PicturePoint,
      to: [0.004, 0.2] as PicturePoint,
      bend: ARROW_BEND,
      hook: true,
    };
    // Running up the page, its left is off the paper's left edge.
    expect(sideScore(hook, 1, SQUARE, []).loop).toBe(1);
    expect(sideScore(hook, -1, SQUARE, []).loop).toBe(0);
  });

  it('loops a hook off the paper before keeping out of the caption’s room, which the page makes room for', () => {
    // Along the bottom edge, running left, a hair inside it: off the paper is down, into the caption's room.
    const marks = [arrow('valley-arrow', [0.6, 0.996], [0.2, 0.996], { bend: -ARROW_BEND })];
    const hook = { from: marks[0]!.from, to: marks[0]!.to, bend: ARROW_BEND, hook: true };
    expect(sideScore(hook, 1, SQUARE, [])).toMatchObject({ loop: 1, clear: 0 });
    expect(sideScore(hook, -1, SQUARE, [])).toMatchObject({ loop: 0, clear: 1 });
    const [laid] = laidFoldArrows(marks, allArrows(marks, { tail: ON_EDGE }), SQUARE);
    expect(laid).toMatchObject({ hook: true });
    expect(laid!.bend).toBeGreaterThan(0);
  });

  it('loops a hook round a corner beyond it, never over the paper that moves', () => {
    // From a corner at the picture's middle, up the page; paper that moves laid, for the test, a millimetre to the
    // tail's left and behind it, where the loop on the left of its travel curls.
    const from: PicturePoint = [0.5, 0.5];
    const flap: PicturePoint[][] = [
      [
        [0.5 - mm(1), 0.5],
        [0.5 - mm(1), 0.6],
        [0.4, 0.6],
        [0.4, 0.5],
      ],
    ];
    const hook = { from, to: [0.5, 0.1] as PicturePoint, bend: ARROW_BEND, hook: true, flap };
    // Running up the page, its left is the left of the page: there its loop runs over the flap.
    expect(sideScore(hook, 1, SQUARE, []).loop).toBe(-1);
    expect(sideScore(hook, -1, SQUARE, []).loop).toBe(0);
    const marks = [arrow('valley-arrow', from, [0.5, 0.1])];
    const [laid] = laidFoldArrows(marks, [{ index: 0, tail: { on: 'corner', flap } }], SQUARE);
    expect(laid).toMatchObject({ hook: true });
    expect(laid!.bend).toBeLessThan(0);
  });

  it('bows an arc over the paper rather than off it', () => {
    const along = plainArc([0.3, 0.98], [0.7, 0.98]);
    // Running right, its left is up the page: over the paper.
    expect(sideScore(along, 1, SQUARE, []).paper).toBeGreaterThan(
      sideScore(along, -1, SQUARE, []).paper
    );
  });

  it('sags an arrow running sideways, and leaves a steep one to the rest', () => {
    const right = plainArc([0.3, 0.5], [0.7, 0.45]);
    // Running right, the side that bows down the page is its right.
    expect(sideScore(right, -1, SQUARE, []).down).toBe(1);
    expect(sideScore(right, 1, SQUARE, []).down).toBe(0);
    const left = plainArc([0.7, 0.5], [0.3, 0.45]);
    expect(sideScore(left, 1, SQUARE, []).down).toBe(1);
    // Steeper than 30°: neither side sags.
    const steep = plainArc([0.3, 0.7], [0.5, 0.3]);
    expect(sideScore(steep, 1, SQUARE, []).down).toBe(0);
    expect(sideScore(steep, -1, SQUARE, []).down).toBe(0);
  });

  it('keeps the side it was laid with where nothing else decides', () => {
    const laid = plainArc([0.3, 0.7], [0.5, 0.3], -ARROW_BEND);
    expect(sideScore(laid, -1, SQUARE, []).kept).toBe(1);
    expect(sideScore(laid, 1, SQUARE, []).kept).toBe(0);
  });

  it('weighs the terms in order: the paper before the sag', () => {
    // Paper over the picture's top four fifths; an arc running right along its bottom edge, laid sagging off it.
    const upper: StepArrowPicture = {
      ...SQUARE,
      onPaper: ([u, v]) => SQUARE.onPaper([u, v]) && v <= 0.8,
    };
    const marks = [arrow('valley-arrow', [0.3, 0.79], [0.7, 0.79], { bend: -ARROW_BEND })];
    const [laid] = laidFoldArrows(marks, allArrows(marks, { plain: true }), upper);
    // Bowed up over the paper, though sagging down is a sideways arrow's way, and the way it was laid.
    expect(laid!.bend).toBeGreaterThan(0);
  });
});

describe('a step’s fold arrows laid together', () => {
  it('hooks each valley arrow from an edge, its bend’s sign the side it loops to, and leaves one from inside a face an arc', () => {
    const marks = [arrow('valley-arrow', [0.3, 0.3], [0.5, 0.7])];
    const [laid] = laidFoldArrows(marks, allArrows(marks, { tail: ON_EDGE }), SQUARE);
    expect(laid).toMatchObject({
      kind: 'valley-arrow',
      hook: true,
      from: [0.3, 0.3],
      to: [0.5, 0.7],
    });
    expect(Math.abs(laid!.bend!)).toBeCloseTo(ARROW_BEND, 12);
    const [arc] = laidFoldArrows(marks, allArrows(marks), SQUARE);
    expect(arc!.hook).toBeUndefined();
  });

  it('leaves every other mark as it was, and a lone mountain arc on its side', () => {
    const marks = [
      arrow('valley-line', [0, 0.5], [1, 0.5]),
      arrow('fold-unfold-arrow', [0.2, 0.2], [0.2, 0.8]),
      arrow('mountain-arrow', [0.6, 0.2], [0.6, 0.8], { bend: -ARROW_BEND }),
    ];
    expect(laidFoldArrows(marks, allArrows(marks), SQUARE)).toEqual(marks);
  });

  it('gives a mirrored pair mirrored sides', () => {
    // Mirrored across the picture's vertical middle, both laid bowing the same way.
    const marks = [
      arrow('valley-arrow', [0.2, 0.7], [0.4, 0.3]),
      arrow('valley-arrow', [0.8, 0.7], [0.6, 0.3]),
    ];
    const [a, b] = laidFoldArrows(marks, allArrows(marks), SQUARE);
    expect(Math.sign(a!.bend!)).toBe(-Math.sign(b!.bend!));
  });

  it('breaks the mirror only where mirrored sides would make the two cross', () => {
    // Two plain arcs whose chords overlap: mirrored, both bow the same way and cross on the mirror line.
    const crossing = [
      arrow('valley-arrow', [0.3, 0.4], [0.6, 0.4]),
      arrow('valley-arrow', [0.7, 0.4], [0.4, 0.4]),
    ];
    const [a, b] = laidFoldArrows(crossing, allArrows(crossing, { plain: true }), SQUARE);
    // Each bowed its own way about the line they share: up for the one running right, down for the other.
    expect(Math.sign(a!.bend!)).toBe(Math.sign(b!.bend!));
    const apart = [
      arrow('valley-arrow', [0.1, 0.4], [0.3, 0.4]),
      arrow('valley-arrow', [0.9, 0.4], [0.7, 0.4]),
    ];
    const [c, d] = laidFoldArrows(apart, allArrows(apart, { plain: true }), SQUARE);
    expect(Math.sign(c!.bend!)).toBe(-Math.sign(d!.bend!));
  });

  it('stops two heads short of the point they both land on, a rabbit ear’s or a mirrored pair’s', () => {
    const meet: PicturePoint = [0.5, 0.5];
    const marks = [
      arrow('valley-arrow', [0.2, 0.8], meet),
      arrow('valley-arrow', [0.8, 0.8], meet),
    ];
    for (const facts of [{}, { plain: true as const }]) {
      const laid = laidFoldArrows(marks, allArrows(marks, facts), SQUARE);
      for (const mark of laid) {
        expect(distance(mark.to, meet)).toBeCloseTo(mm(0.6), 12);
        expect(mark.from).toEqual(marks.find((each) => each.id === mark.id)!.from);
      }
    }
    // Heads apart are left where they land.
    const apart = [
      arrow('valley-arrow', [0.2, 0.8], [0.45, 0.5]),
      arrow('valley-arrow', [0.8, 0.8], [0.55, 0.5]),
    ];
    const laid = laidFoldArrows(apart, allArrows(apart), SQUARE);
    expect(laid.map((mark) => mark.to)).toEqual([
      [0.45, 0.5],
      [0.55, 0.5],
    ]);
  });
});

describe('a turned repeat’s fold arrows', () => {
  const MIDDLE: PicturePoint = [0.5, 0.5];
  const CORNERS: readonly PicturePoint[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];

  /** The sides the step's fold arrows are laid on, in the order of its marks: the signs of their bends. */
  const sidesOf = (marks: readonly KnownDiagramAnnotation[]) =>
    marks
      .filter((mark) => mark.kind === 'valley-arrow' || mark.kind === 'mountain-arrow')
      .map((mark) => Math.sign(mark.bend!));

  /** `points` turned by `degrees` about the middle of the square, the way from its x axis to its y axis. */
  const turned = (points: readonly PicturePoint[], degrees: number): PicturePoint[] => {
    const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    return points.map(([u, v]) => [
      0.5 + cos * (u - 0.5) - sin * (v - 0.5),
      0.5 + sin * (u - 0.5) + cos * (v - 0.5),
    ]);
  };

  /** Each of `tails` folded onto the middle, laid on the sides `laidWith`, circled at its tail as a corner is. */
  const toTheMiddle = (
    kind: 'valley-arrow' | 'mountain-arrow',
    tails: readonly PicturePoint[],
    laidWith: readonly number[]
  ) => [
    ...tails.map((tail, k) => arrow(kind, tail, MIDDLE, { bend: laidWith[k]! * ARROW_BEND })),
    ...tails.map((tail) => arrow('circle', tail, tail)),
  ];

  it('bows four corners folded to the middle the same way round, a pinwheel, however they were laid', () => {
    for (const kind of ['valley-arrow', 'mountain-arrow'] as const) {
      for (const laidWith of [
        [1, 1, -1, -1],
        [1, -1, 1, -1],
        [-1, 1, 1, -1],
      ]) {
        const marks = toTheMiddle(kind, CORNERS, laidWith);
        const sides = sidesOf(laidFoldArrows(marks, allArrows(marks), SQUARE));
        // Every two of them mirror each other too, across one line or another: the turn holds them all on one side.
        expect(new Set(sides).size).toBe(1);
      }
      // On the side most of them were laid with, where nothing else decides.
      const most = toTheMiddle(kind, CORNERS, [-1, -1, 1, -1]);
      expect(sidesOf(laidFoldArrows(most, allArrows(most), SQUARE))).toEqual([-1, -1, -1, -1]);
    }
  });

  it('bows three arrows round a centre, or six, the same way round', () => {
    for (const count of [3, 6]) {
      const tails = Array.from(
        { length: count },
        (_, k) => turned([[0.5, 0.15]], (360 * k) / count)[0]!
      );
      const marks = toTheMiddle(
        'valley-arrow',
        tails,
        tails.map((_, k) => (k % 2 === 0 ? 1 : -1))
      );
      const sides = sidesOf(laidFoldArrows(marks, allArrows(marks), SQUARE));
      expect(sides).toHaveLength(count);
      expect(new Set(sides).size).toBe(1);
    }
  });

  it('chooses a turn’s side as one, by the side rules over all of it', () => {
    const marks = toTheMiddle('valley-arrow', CORNERS, [1, 1, 1, 1]);
    // A push standing over the first arc's apex on the side all four were laid with: that side runs into it.
    const apex = arrowApex(CORNERS[0]!, MIDDLE, ARROW_BEND);
    const push = arrow('push-arrow', [apex[0], apex[1] - 0.08], [apex[0], apex[1] - 0.02]);
    const first = { from: CORNERS[0]!, to: MIDDLE, bend: ARROW_BEND, hook: false };
    expect(sideScore(first, 1, SQUARE, [markObstacle(push)!]).clear).toBe(0);
    expect(sideScore(first, -1, SQUARE, [markObstacle(push)!]).clear).toBe(1);
    const all = [...marks, push];
    // All four turn the other way round, though only the first's side was blocked.
    expect(sidesOf(laidFoldArrows(all, allArrows(all), SQUARE))).toEqual([-1, -1, -1, -1]);
  });

  it('keeps two arrows a mirrored pair, a pair of opposite corners too: two make no turn', () => {
    for (const tails of [
      [CORNERS[0]!, CORNERS[2]!],
      [CORNERS[0]!, CORNERS[1]!],
    ]) {
      const marks = toTheMiddle('valley-arrow', tails, [1, 1]);
      const [a, b] = sidesOf(laidFoldArrows(marks, allArrows(marks), SQUARE));
      expect(a).toBe(-b!);
    }
  });

  it('mirrors an arrow that is no part of a turn with the turn’s: three turned, the fourth one’s mirror image', () => {
    // Plain arcs down from the top edge, left of its middle, turned a quarter at a time: the fourth of the turn
    // would run in from the left edge below its middle, but this one runs in above it, the first's mirror image
    // across the diagonal.
    const first: PicturePoint[] = [
      [0.45, 0.1],
      [0.45, 0.25],
    ];
    const [quarter, half] = [turned(first, 90), turned(first, 180)];
    const mirrored: PicturePoint[] = first.map(([u, v]) => [v, u]);
    const marks = [first, quarter, half, mirrored].map(([from, to]) =>
      arrow('valley-arrow', from!, to!, { bend: ARROW_BEND })
    );
    const sides = sidesOf(laidFoldArrows(marks, allArrows(marks, { plain: true }), SQUARE));
    expect(sides[1]).toBe(sides[0]);
    expect(sides[2]).toBe(sides[0]);
    expect(sides[3]).toBe(-sides[0]!);
  });

  it('takes no arrows set side by side for a turn: each keeps its own side', () => {
    const marks = [0, 0.3, 0.6].map((by, k) =>
      arrow('valley-arrow', [0.1 + by, 0.3], [0.2 + by, 0.5], {
        bend: (k === 1 ? -1 : 1) * ARROW_BEND,
      })
    );
    expect(sidesOf(laidFoldArrows(marks, allArrows(marks, { plain: true }), SQUARE))).toEqual([
      1, -1, 1,
    ]);
  });
});

describe('a mountain fold’s edge hook', () => {
  /** The picture's top edge, the paper below it, the walk having left it at its middle. */
  const TOP: PictureEdge = { at: [0.5, 0], along: [1, 0], out: [0, -1], reach: [-0.5, 0.5] };

  it('is a U 4 mm wide round the edge: its tail 1 mm and its tip 0.7 mm inside it', () => {
    for (const side of [1, -1] as const) {
      const { tail, tip } = edgeHookEnds(TOP, side);
      expect(tail[1]).toBeCloseTo(mm(1), 12);
      expect(tip[1]).toBeCloseTo(mm(0.7), 12);
      expect(Math.abs(tip[0] - tail[0])).toBeCloseTo(mm(4), 12);
      expect((tip[0] + tail[0]) / 2).toBeCloseTo(0.5, 12);
      // Its side, the left or right of its travel, is out past the edge: up the page.
      const travel: PicturePoint = [tip[0] - tail[0], tip[1] - tail[1]];
      const left: PicturePoint = [travel[1], -travel[0]];
      expect(Math.sign(left[1]) * side).toBe(-1);
    }
  });

  it('slides along the edge to stay on it near its end, and is centred on one too short for it', () => {
    const corner = { ...TOP, reach: [-mm(0.5), 0.5] as const };
    const { tail, tip } = edgeHookEnds(corner, 1);
    expect(Math.min(tail[0], tip[0])).toBeCloseTo(0.5 - mm(0.5), 12);
    const short = { ...TOP, reach: [-mm(1), mm(2)] as const };
    const ends = edgeHookEnds(short, 1);
    expect((ends.tail[0] + ends.tip[0]) / 2).toBeCloseTo(0.5 + mm(0.5), 12);
  });

  it('runs toward the longer stretch of its edge, hides its tip behind on the front, and marks nothing behind on the back', () => {
    const near = { ...TOP, at: [0.2, 0] as PicturePoint, reach: [-0.2, 0.8] as const };
    const marks = [arrow('mountain-arrow', [0.2, 0.3], [0.2, 0.1], { behind: { from: 1 } })];
    const [front] = laidFoldArrows(marks, [{ index: 0, edge: near }], SQUARE);
    expect(front).toMatchObject({
      kind: 'mountain-arrow',
      hook: true,
      behind: { to: 1 },
      behindLook: 'hidden',
    });
    // From its tail toward the paper's longer stretch, to the right.
    expect(front!.to[0]).toBeGreaterThan(front!.from[0]);
    expect(Math.abs(front!.bend!)).toBeCloseTo(ARROW_BEND, 12);
    const [back] = laidFoldArrows(marks, [{ index: 0, edge: near }], { ...SQUARE, front: false });
    expect(back!.behind).toBeUndefined();
    expect(back!.behindLook).toBeUndefined();
    expect(back!.hook).toBe(true);
  });

  it('leaves a mountain arrow between circled points an arc: it is what joins them', () => {
    const marks = [
      arrow('mountain-arrow', [0.2, 0.3], [0.2, 0.1]),
      arrow('circle', [0.2, 0.3], [0.2, 0.3]),
    ];
    const [laid] = laidFoldArrows(marks, [{ index: 0, edge: { ...TOP, at: [0.2, 0] } }], SQUARE);
    expect(laid).toEqual(marks[0]);
  });

  it('runs a mirrored pair’s two hooks mirrored', () => {
    const marks = [
      arrow('mountain-arrow', [0.2, 0.3], [0.2, 0.1]),
      arrow('mountain-arrow', [0.8, 0.3], [0.8, 0.1]),
    ];
    const edges: PictureEdge[] = [
      { ...TOP, at: [0.2, 0], reach: [-0.2, 0.8] },
      { ...TOP, at: [0.8, 0], reach: [-0.8, 0.2] },
    ];
    const [left, right] = laidFoldArrows(
      marks,
      edges.map((edge, index) => ({ index, edge })),
      SQUARE
    );
    // Each toward the middle of the edge, the other's mirror image.
    expect(left!.to[0]).toBeGreaterThan(left!.from[0]);
    expect(right!.to[0]).toBeLessThan(right!.from[0]);
    expect(left!.from[0] + right!.from[0]).toBeCloseTo(1, 12);
    expect(Math.sign(left!.bend!)).toBe(-Math.sign(right!.bend!));
  });
});

describe('a mountain fold’s edge hook, square to the fold', () => {
  const WALK: PicturePoint = [0, -1];
  const dot = (a: PicturePoint, b: PicturePoint) => a[0] * b[0] + a[1] * b[1];
  /**
   * An edge turned `degrees` from a level fold line below it, the paper under
   * it: the fold moves the paper up the page. Its stretch runs farther on
   * along it than back.
   */
  const turned = (degrees: number): PictureEdge => {
    const angle = (degrees * Math.PI) / 180;
    return {
      at: [0.5, 0.3],
      along: [Math.cos(angle), Math.sin(angle)],
      out: [Math.sin(angle), -Math.cos(angle)],
      reach: [-0.1, 0.3],
      walk: WALK,
    };
  };
  const drawn = arrow('mountain-arrow', [0.5, 0.6], [0.5, 0.4], { behind: { from: 1 } });
  const laid = (edge: PictureEdge) => laidFoldArrows([drawn], [{ index: 0, edge }], SQUARE)[0]!;
  /** A laid U's middle, from its tail to its far turn. */
  const middleOf = (mark: KnownDiagramAnnotation): PicturePoint => {
    const side = mark.bend! > 0 ? 1 : -1;
    const [first] = edgeHookCubics(
      { x: mark.from[0], y: mark.from[1] },
      { x: mark.to[0], y: mark.to[1] },
      side,
      INK_UNITS
    )!;
    return [first[3].x - mark.from[0], first[3].y - mark.from[1]];
  };
  /** How far a U's middle leans from the way the fold moves the paper, in degrees. */
  const leanOf = (mark: KnownDiagramAnnotation) => {
    const middle = middleOf(mark);
    return (Math.acos(dot(middle, WALK) / Math.hypot(...middle)) * 180) / Math.PI;
  };
  /** How deep inside the edge a point is. */
  const depthOf = (edge: PictureEdge, point: PicturePoint) =>
    dot([edge.at[0] - point[0], edge.at[1] - point[1]], edge.out);

  it('comes out as it did where its middle runs within 25° of the way the fold moves the paper', () => {
    for (const degrees of [0, 8, -8]) {
      const edge = turned(degrees);
      const { walk: _unsaid, ...alone } = edge;
      expect(laid(edge)).toEqual(laid(alone));
      expect(leanOf(laid(edge))).toBeLessThanOrEqual(25);
    }
  });

  it('runs the other way along its edge where that brings its middle within 25°', () => {
    // Toward its longer stretch, its middle would lean 45° from the fold's way; the other way, 15°.
    const edge = turned(30);
    const { walk: _unsaid, ...alone } = edge;
    expect(leanOf(laid(alone))).toBeGreaterThan(40);
    const mark = laid(edge);
    expect(leanOf(mark)).toBeLessThanOrEqual(25);
    expect(dot([mark.to[0] - mark.from[0], mark.to[1] - mark.from[1]], edge.along)).toBeLessThan(0);
    // Still round the edge, its tail 1 mm and its tip 0.7 mm inside it.
    expect(depthOf(edge, mark.from)).toBeCloseTo(mm(1), 9);
    expect(depthOf(edge, mark.to)).toBeCloseTo(mm(0.7), 9);
  });

  it('turns toward the fold’s way where neither way along its edge is within 25°, its ends inside the paper', () => {
    for (const degrees of [45, -45]) {
      const edge = turned(degrees);
      const mark = laid(edge);
      expect(mark).toMatchObject({ hook: true, behind: { to: 1 }, behindLook: 'hidden' });
      expect(leanOf(mark)).toBeLessThanOrEqual(25);
      // Each end at least as deep as a U along the edge has it, its far turn past the edge.
      expect(Math.min(depthOf(edge, mark.from), depthOf(edge, mark.to))).toBeGreaterThan(
        mm(0.7) - 1e-12
      );
      const middle = middleOf(mark);
      const top: PicturePoint = [mark.from[0] + middle[0], mark.from[1] + middle[1]];
      expect(-depthOf(edge, top)).toBeGreaterThan(mm(3) - 1e-12);
      // About where the walk left the paper.
      const halfway: PicturePoint = [
        (mark.from[0] + mark.to[0]) / 2,
        (mark.from[1] + mark.to[1]) / 2,
      ];
      expect(Math.abs(halfway[0] - edge.at[0])).toBeLessThan(mm(3));
    }
  });

  it('turns only as far as keeps its far turn past the edge', () => {
    const edge = turned(70);
    const mark = laid(edge);
    const middle = middleOf(mark);
    const top: PicturePoint = [mark.from[0] + middle[0], mark.from[1] + middle[1]];
    expect(-depthOf(edge, top)).toBeGreaterThan(mm(3) - 1e-12);
    // Nearer the fold's way than either way along the edge.
    const { walk: _unsaid, ...alone } = edge;
    expect(leanOf(mark)).toBeLessThan(leanOf(laid(alone)) - 10);
  });

  it('runs a mirrored pair’s turned hooks mirrored', () => {
    const left = turned(-45);
    const right: PictureEdge = {
      ...turned(45),
      at: [1 - left.at[0], left.at[1]],
      reach: [-left.reach[1], -left.reach[0]],
    };
    const marks = [
      arrow('mountain-arrow', [0.5, 0.6], [0.5, 0.4]),
      arrow('mountain-arrow', [0.5, 0.6], [0.5, 0.4]),
    ];
    // Their arrows as the step drew them, mirrored too.
    marks[0] = { ...marks[0]!, from: [0.4, 0.6], to: [0.4, 0.4] };
    marks[1] = { ...marks[1]!, from: [0.6, 0.6], to: [0.6, 0.4] };
    const [a, b] = laidFoldArrows(
      marks,
      [
        { index: 0, edge: { ...left, at: [0.4, 0.3] } },
        { index: 1, edge: { ...right, at: [0.6, 0.3] } },
      ],
      SQUARE
    );
    expect(a!.from[0] + b!.from[0]).toBeCloseTo(1, 9);
    expect(a!.from[1]).toBeCloseTo(b!.from[1], 9);
    expect(a!.to[0] + b!.to[0]).toBeCloseTo(1, 9);
    expect(Math.sign(a!.bend!)).toBe(-Math.sign(b!.bend!));
  });
});

describe('a mountain fold’s tip loop', () => {
  /** A tip at the top of the paper, folded behind down onto it. */
  const marks = [arrow('mountain-arrow', [0.5, 0.1], [0.5, 0.5], { behind: { to: 2 } })];

  it('runs from the tip to where it lands, looped over the tip, its way behind the still paper dotted', () => {
    const paper: StepArrowPicture = {
      ...SQUARE,
      onPaper: ([u, v]) => v >= 0.1 && v <= 1 && u >= 0 && u <= 1,
    };
    const [laid] = laidFoldArrows(marks, [{ index: 0, tip: true }], paper);
    expect(laid).toMatchObject({
      kind: 'mountain-arrow',
      from: [0.5, 0.1],
      to: [0.5, 0.5],
      hook: 'tip',
      behind: { to: 2 },
    });
    expect(laid!.behindLook).toBeUndefined();
    expect(Math.abs(laid!.bend!)).toBeCloseTo(ARROW_BEND, 12);
  });

  it('runs its body back across the paper on the side that keeps it over the paper', () => {
    // The tip is the paper's top right corner: running back down its left, the body stays on the paper.
    const corner: StepArrowPicture = {
      ...SQUARE,
      onPaper: ([u, v]) => v >= 0.1 && v <= 1 && u >= 0 && u <= 0.5,
    };
    const [laid] = laidFoldArrows(
      [{ ...marks[0]!, bend: ARROW_BEND }],
      [{ index: 0, tip: true }],
      corner
    );
    // Travelling down the page, the right of travel is toward the paper, to the left on the page.
    expect(laid!.bend).toBeLessThan(0);
  });

  it('wins over the edge the walk found, and leaves a mountain arrow between circled points an arc', () => {
    const edge: PictureEdge = { at: [0.5, 0.1], along: [1, 0], out: [0, -1], reach: [-0.4, 0.4] };
    const [laid] = laidFoldArrows(marks, [{ index: 0, tip: true, edge }], SQUARE);
    expect(laid!.hook).toBe('tip');
    const circled = [...marks, arrow('circle', [0.5, 0.5], [0.5, 0.5])];
    const [joining] = laidFoldArrows(circled, [{ index: 0, tip: true }], SQUARE);
    expect(joining).toEqual(circled[0]);
  });

  it('loops a mirrored pair of tips mirrored', () => {
    const pair = [
      arrow('mountain-arrow', [0.3, 0.1], [0.3, 0.5]),
      arrow('mountain-arrow', [0.7, 0.1], [0.7, 0.5]),
    ];
    const [a, b] = laidFoldArrows(
      pair,
      pair.map((_, index) => ({ index, tip: true as const })),
      SQUARE
    );
    expect([a!.hook, b!.hook]).toEqual(['tip', 'tip']);
    expect(Math.sign(a!.bend!)).toBe(-Math.sign(b!.bend!));
  });

  it('is kept clear of by the step’s other marks', () => {
    const [laid] = laidFoldArrows(marks, [{ index: 0, tip: true }], SQUARE);
    const obstacle = markObstacle(laid!);
    expect(obstacle).not.toBeNull();
    // Its curl, out past the tip, is part of what the others keep clear of.
    expect(Math.min(...obstacle!.points.map(([, v]) => v))).toBeLessThan(0.1 - mm(1.5));
  });
});
