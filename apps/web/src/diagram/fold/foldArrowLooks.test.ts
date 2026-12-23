import { describe, expect, it } from 'vitest';

import { cubicPoint, type Cubic } from '../../lib/cubicBezier';
import { EDGE_HOOK_REACH_MM } from '../../lib/stepDiagram/hookedArrowGeometry';
import {
  ARROW_BEND,
  arrowApex,
  hookedArrowCubics,
  type PicturePoint,
} from '../annotate/annotationModel';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import type { DiagramAnnotationKind, KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  cornerOf,
  edgeHookEnds,
  facingItsCorner,
  laidFoldArrows,
  markObstacle,
  mayHook,
  setInEnds,
  shortOfCircles,
  sideScore,
  tipHookEnds,
  tipLoopInSight,
  type PictureEdge,
  type PictureTip,
  type StepArrowPicture,
  type StepFoldArrow,
} from './foldArrowLooks';

const mm = mmInPictureUnits;

/** A square picture whose paper is all of it, seen from the front. */
const SQUARE: StepArrowPicture = {
  frame: { width: 1, height: 1 },
  onPaper: ([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1,
  front: true,
  paperArea: 1,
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

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/**
 * A tip of the paper that moves at `apex`, `degrees` wide, its middle the way `middle` (in degrees, y down), its
 * sides `reach` long: the triangle a corner folded in is, as the picture shows it.
 */
function tip(apex: PicturePoint, middle: number, degrees: number, reach = 0.3): PicturePoint[] {
  const side = (turn: number): PicturePoint => [
    apex[0] + reach * Math.cos(radians(middle + turn)),
    apex[1] + reach * Math.sin(radians(middle + turn)),
  ];
  return [apex, side(-degrees / 2), side(degrees / 2)];
}

/** Whether `point` is inside a convex ring or on its edge. */
const inRing = (ring: readonly PicturePoint[], [u, v]: PicturePoint) => {
  const crosses = ring.map(([ax, ay], k) => {
    const [bx, by] = ring[(k + 1) % ring.length]!;
    return (bx - ax) * (v - ay) - (by - ay) * (u - ax);
  });
  return crosses.every((cross) => cross >= -1e-12) || crosses.every((cross) => cross <= 1e-12);
};

/** A picture whose paper is `rings` alone, and the paper it draws `paperArea` (a fold's share of it, rule 1). */
const paperOf = (rings: readonly (readonly PicturePoint[])[], paperArea = 1): StepArrowPicture => ({
  ...SQUARE,
  onPaper: (point) => rings.some((ring) => inRing(ring, point)),
  paperArea,
});

describe('whether a valley arrow is hooked', () => {
  // A corner of the square's paper, the top right, folded in to land 0.3 along its middle.
  const APEX: PicturePoint = [1, 0];
  const corner = tip(APEX, 135, 90);
  const folded = arrow('valley-arrow', APEX, [1 - 0.3 / Math.SQRT2, 0.3 / Math.SQRT2]);
  const fromCorner = { tail: { on: 'corner' as const, flap: [corner] } };
  /** An arrow from `APEX`, `off` degrees off the way `middle` (in degrees, y down), 0.3 long. */
  const across = (middle: number, off = 0): KnownDiagramAnnotation =>
    arrow('valley-arrow', APEX, [
      APEX[0] + 0.3 * Math.cos(radians(middle + off)),
      APEX[1] + 0.3 * Math.sin(radians(middle + off)),
    ]);

  it('loops from a tip folded straight across: at most 100°, the arrow along its middle, the paper that moves under 45% of the paper drawn, open page round it', () => {
    expect(mayHook(folded, fromCorner, [], SQUARE)).toBe(true);
    // A circle 2 mm off its tail does not sit on it.
    expect(mayHook(folded, fromCorner, [[1 - mm(2), 0]], SQUARE)).toBe(true);
    // A tip as sharp as a kite's, folded across.
    const sharp = tip(APEX, 135, 30);
    expect(
      mayHook(across(135), { tail: { on: 'corner', flap: [sharp] } }, [], paperOf([sharp]))
    ).toBe(true);
  });

  it('draws a plain arc from a corner wider than 100°', () => {
    for (const [degrees, loops] of [
      [95, true],
      [110, false],
    ] as const) {
      const wide = tip(APEX, 180, degrees, 0.1);
      expect(
        mayHook(across(180), { tail: { on: 'corner', flap: [wide] } }, [], paperOf([wide]))
      ).toBe(loops);
    }
  });

  it('draws a plain arc where the fold takes the tip off the middle of its angle, along one of its edges', () => {
    const sharp = tip(APEX, 180, 60, 0.2);
    const facts = { tail: { on: 'corner' as const, flap: [sharp] } };
    for (const [off, loops] of [
      [8, true],
      [-8, true],
      [12, false],
      [-25, false],
    ] as const) {
      expect(mayHook(across(180, off), facts, [], paperOf([sharp]))).toBe(loops);
    }
  });

  it('draws a plain arc where the paper that moves is 45% of the paper drawn or more: a fold in half', () => {
    const area = 0.5 * 0.3 * 0.3;
    for (const [share, loops] of [
      [0.44, true],
      [0.46, false],
      [0.5, false],
    ] as const) {
      expect(mayHook(folded, fromCorner, [], { ...SQUARE, paperArea: area / share })).toBe(loops);
    }
    // Nothing known of the paper drawn: no loop.
    expect(mayHook(folded, fromCorner, [], { ...SQUARE, paperArea: 0 })).toBe(false);
  });

  it('draws a plain arc from a corner the picture draws paper beyond, but not for a hair of a layer along an edge', () => {
    // The same corner in the middle of the paper: paper all round it.
    const middle: PicturePoint = [0.5, 0.5];
    const buried = tip(middle, 135, 90);
    const facts = { tail: { on: 'corner' as const, flap: [buried] } };
    const run = arrow('valley-arrow', middle, [0.5 - 0.3 / Math.SQRT2, 0.5 + 0.3 / Math.SQRT2]);
    expect(mayHook(run, facts, [], SQUARE)).toBe(false);
    // The flap alone, drawn: open page round it.
    expect(mayHook(run, facts, [], paperOf([buried]))).toBe(true);
    // The flap alone, and a sliver of a lower layer out along its top edge.
    const sliver: PicturePoint[] = [
      [1, 0],
      [0.7, 0],
      [0.7, -mm(0.5)],
      [1, -mm(0.5)],
    ];
    expect(mayHook(folded, fromCorner, [], paperOf([corner, sliver], 1))).toBe(true);
  });

  it('draws a plain arc from an edge or inside a face, and for a bare sheet’s fold in half, a squash or flaps that share a tip', () => {
    expect(mayHook(folded, { tail: ON_EDGE }, [], SQUARE)).toBe(false);
    expect(mayHook(folded, {}, [], SQUARE)).toBe(false);
    expect(mayHook(folded, { ...fromCorner, plain: true }, [], SQUARE)).toBe(false);
  });

  it('draws a plain arc for a short arrow, one from behind a flap and one from a circled point', () => {
    const short = (length: number) =>
      arrow('valley-arrow', APEX, [1 - length / Math.SQRT2, length / Math.SQRT2]);
    expect(mayHook(short(mm(4.9)), fromCorner, [], SQUARE)).toBe(false);
    expect(mayHook(short(mm(5.1)), fromCorner, [], SQUARE)).toBe(true);
    expect(mayHook({ ...folded, behind: { from: 1 } }, fromCorner, [], SQUARE)).toBe(false);
    // Only its tail counts: a tip that lands behind is still drawn hooked.
    expect(mayHook({ ...folded, behind: { to: 2 } }, fromCorner, [], SQUARE)).toBe(true);
    expect(mayHook(folded, fromCorner, [[1, mm(0.8)]], SQUARE)).toBe(false);
  });
});

describe('a corner of the paper that moves', () => {
  it('is the angle its stack makes there, its middle between its two edges', () => {
    const corner = cornerOf([tip([0.5, 0.5], 90, 60)], [0.5, 0.5])!;
    expect(corner.angle).toBeCloseTo(radians(60), 12);
    expect(corner.middle[0]).toBeCloseTo(0, 12);
    expect(corner.middle[1]).toBeCloseTo(1, 12);
  });

  // A stack right of the corner and below it: a right angle at (0.5, 0.5).
  const right: PicturePoint[] = [
    [0.5, 0.5],
    [0.8, 0.5],
    [0.5, 0.8],
  ];

  it('adds up stacks that meet there, its middle between the outermost edges', () => {
    // Beside it, sharing the edge down from the corner, a stack 45° wide there.
    const beside: PicturePoint[] = [
      [0.5, 0.5],
      [0.5, 0.8],
      [0.35, 0.65],
    ];
    const corner = cornerOf([beside, right], [0.5, 0.5])!;
    expect(corner.angle).toBeCloseTo(radians(135), 12);
    // Between the right stack's top edge, along +x, and the other's edge down to the left.
    expect(corner.middle[0]).toBeCloseTo(Math.cos(radians(67.5)), 12);
    expect(corner.middle[1]).toBeCloseTo(Math.sin(radians(67.5)), 12);
  });

  it('is none where no stack has a corner there, or the paper runs straight through it', () => {
    expect(cornerOf([tip([0.5, 0.5], 90, 60)], [0.4, 0.5])).toBeNull();
    expect(cornerOf([], [0.5, 0.5])).toBeNull();
    const left: PicturePoint[] = [
      [0.5, 0.5],
      [0.5, 0.8],
      [0.2, 0.5],
    ];
    expect(cornerOf([left, right], [0.5, 0.5])).toBeNull();
  });
});

describe('a plain arc’s ends, set in so both can be seen', () => {
  const SET_IN = mm(3);
  // The square's paper folded along its diagonal: the top-left half's corner, (0, 0), onto the bottom right.
  const half: PicturePoint[] = [
    [0, 0],
    [1, 0],
    [0, 1],
  ];
  const diagonal = arrow('valley-arrow', [0, 0], [1, 1]);

  it('sets its tail into the paper along the middle of its corner, and stops its head short of a corner it lands on', () => {
    const { from, to } = setInEnds(diagonal, { on: 'corner', flap: [half] }, [], SQUARE.onPaper);
    const along = SET_IN / Math.SQRT2;
    expect(from[0]).toBeCloseTo(along, 12);
    expect(from[1]).toBeCloseTo(along, 12);
    expect(to[0]).toBeCloseTo(1 - along, 12);
    expect(to[1]).toBeCloseTo(1 - along, 12);
  });

  it('sets a tail on an edge square in from it, and leaves one it knows no way in from', () => {
    const fromEdge = arrow('valley-arrow', [0.5, 0], [0.5, 0.6]);
    const inward: PicturePoint = [0, 1];
    expect(setInEnds(fromEdge, { on: 'edge', inward }, [], SQUARE.onPaper).from).toEqual([
      0.5,
      SET_IN,
    ]);
    expect(setInEnds(fromEdge, { on: 'edge' }, [], SQUARE.onPaper)).toBe(fromEdge);
    expect(setInEnds(fromEdge, undefined, [], SQUARE.onPaper)).toBe(fromEdge);
  });

  it('stops a head short of an edge it lands on, along the arrow', () => {
    const toEdge = arrow('valley-arrow', [0.3, 0.5], [0.7, 1]);
    const { to } = setInEnds(toEdge, undefined, [], SQUARE.onPaper);
    const length = Math.hypot(0.4, 0.5);
    expect(to[0]).toBeCloseTo(0.7 - (0.4 / length) * SET_IN, 12);
    expect(to[1]).toBeCloseTo(1 - (0.5 / length) * SET_IN, 12);
  });

  it('leaves a head that lands inside the paper, even near an edge, or off it, on a circled point, or in a tuck’s pocket', () => {
    for (const head of [
      [0.5, 0.5],
      [0.5, 1 - mm(1)],
      [1.2, 0.5],
    ] as PicturePoint[]) {
      expect(
        setInEnds(arrow('valley-arrow', [0.2, 0.5], head), undefined, [], SQUARE.onPaper).to
      ).toEqual(head);
    }
    // A head that lands a hair inside an edge lands on it.
    const nearly = setInEnds(
      arrow('valley-arrow', [0.5, 0.5], [0.5, 1 - mm(0.3)]),
      undefined,
      [],
      SQUARE.onPaper
    );
    expect(nearly.to[1]).toBeCloseTo(1 - mm(0.3) - SET_IN, 12);
    expect(setInEnds(diagonal, undefined, [[1, 1]], SQUARE.onPaper).to).toEqual([1, 1]);
    const pocket: [number, number][][] = [
      [
        [0.8, 0.8],
        [1, 0.8],
        [1, 1],
      ],
    ];
    expect(setInEnds({ ...diagonal, pocket }, undefined, [], SQUARE.onPaper).to).toEqual([1, 1]);
  });

  it('leaves a circled tail on its point: the arrow joins the points the step names', () => {
    expect(
      setInEnds(diagonal, { on: 'corner', flap: [half] }, [[0, 0]], SQUARE.onPaper).from
    ).toEqual([0, 0]);
  });

  it('sets each end in by a fifth of a short arrow at most, and a tail still near the edges on to a quarter of it', () => {
    const length = mm(6);
    const toEdge = arrow('valley-arrow', [0.5, 1 - length], [0.5, 1]);
    expect(1 - setInEnds(toEdge, undefined, [], SQUARE.onPaper).to[1]).toBeCloseTo(length / 5, 12);
    // A fifth in along the middle of the square's corner is 0.85 mm from its edges: the tail goes on in, to a quarter
    // of the arrow at most, to keep clear of them (round 6).
    const short = arrow('valley-arrow', [0, 0], [length / Math.SQRT2, length / Math.SQRT2]);
    const { from } = setInEnds(short, { on: 'corner', flap: [half] }, [], SQUARE.onPaper);
    expect(Math.hypot(from[0], from[1])).toBeCloseTo(length / 4, 9);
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
    // From a sharp tip lying along that edge, with open page just round it — the picture, for the test, drawing
    // no paper within 1.1 mm of the tip but its own — and paper beyond that, where the other side's loop runs.
    const flap: PicturePoint[] = [
      [0.6, 0.996],
      [0.3, 0.99],
      [0.3, 1],
    ];
    const notched: StepArrowPicture = {
      ...SQUARE,
      onPaper: (point) =>
        inRing(flap, point) || (SQUARE.onPaper(point) && distance(point, flap[0]!) > mm(1.1)),
    };
    const [laid] = laidFoldArrows(
      marks,
      allArrows(marks, { tail: { on: 'corner', flap: [flap] } }),
      notched
    );
    expect(laid).toMatchObject({ hook: true });
    expect(laid!.bend).toBeGreaterThan(0);
  });

  it('loops a hook round a corner beyond it, never over the paper that moves', () => {
    // From a corner at the picture's middle, up the page; paper that moves laid, for the test, a millimetre to the
    // tail's left and behind it, where the loop on the left of its travel curls.
    const from: PicturePoint = [0.5, 0.5];
    const behind: PicturePoint[] = [
      [0.5 - mm(1), 0.5],
      [0.5 - mm(1), 0.6],
      [0.4, 0.6],
      [0.4, 0.5],
    ];
    const hook = {
      from,
      to: [0.5, 0.1] as PicturePoint,
      bend: ARROW_BEND,
      hook: true,
      flap: [behind],
    };
    // Running up the page, its left is the left of the page: there its loop runs over the flap.
    expect(sideScore(hook, 1, SQUARE, []).loop).toBe(-1);
    expect(sideScore(hook, -1, SQUARE, []).loop).toBe(0);
    // The tail a sharp tip of that paper, pointing down the page, the paper drawn that paper alone.
    const sharp: PicturePoint[] = [from, [0.49, 0.2], [0.51, 0.2]];
    const marks = [arrow('valley-arrow', from, [0.5, 0.1])];
    const [laid] = laidFoldArrows(
      marks,
      [{ index: 0, tail: { on: 'corner', flap: [sharp, behind] } }],
      paperOf([sharp, behind])
    );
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
  it('hooks a valley arrow from a tip folded across, its bend’s sign the side it loops to, its tail kept on the tip', () => {
    // The square's top-right corner folded in along the middle of its angle.
    const marks = [arrow('valley-arrow', [1, 0], [0.7, 0.3])];
    const facts = { tail: { on: 'corner' as const, flap: [tip([1, 0], 135, 90)] } };
    const [laid] = laidFoldArrows(marks, allArrows(marks, facts), SQUARE);
    expect(laid).toMatchObject({ kind: 'valley-arrow', hook: true, from: [1, 0], to: [0.7, 0.3] });
    expect(Math.abs(laid!.bend!)).toBeCloseTo(ARROW_BEND, 12);
  });

  it('draws one from an edge or inside a face as a plain arc, its ends set in, and leaves a mountain arrow’s ends', () => {
    // From the top edge to the bottom one.
    const valley = arrow('valley-arrow', [0.3, 0], [0.5, 1]);
    const [fromEdge] = laidFoldArrows(
      [valley],
      allArrows([valley], { tail: { on: 'edge', inward: [0, 1] } }),
      SQUARE
    );
    expect(fromEdge!.hook).toBeUndefined();
    expect(fromEdge!.from).toEqual([0.3, mm(3)]);
    expect(distance(fromEdge!.to, [0.5, 1])).toBeCloseTo(mm(3), 12);
    const [inside] = laidFoldArrows([valley], allArrows([valley]), SQUARE);
    expect(inside!.hook).toBeUndefined();
    expect(inside!.from).toEqual([0.3, 0]);
    const mountain = arrow('mountain-arrow', [0.3, 0], [0.5, 1]);
    const [laid] = laidFoldArrows(
      [mountain],
      allArrows([mountain], { tail: { on: 'edge', inward: [0, 1] } }),
      SQUARE
    );
    expect([laid!.from, laid!.to]).toEqual([mountain.from, mountain.to]);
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

  it('runs toward the longer stretch of its edge, puts its tip behind on the front, and marks nothing behind on the back', () => {
    const near = { ...TOP, at: [0.2, 0] as PicturePoint, reach: [-0.2, 0.8] as const };
    const marks = [arrow('mountain-arrow', [0.2, 0.3], [0.2, 0.1], { behind: { from: 1 } })];
    const [front] = laidFoldArrows(marks, [{ index: 0, edge: near }], SQUARE);
    expect(front).toMatchObject({
      kind: 'mountain-arrow',
      hook: true,
      behind: { to: 1 },
    });
    // From its tail toward the paper's longer stretch, to the right.
    expect(front!.to[0]).toBeGreaterThan(front!.from[0]);
    expect(Math.abs(front!.bend!)).toBeCloseTo(ARROW_BEND, 12);
    const [back] = laidFoldArrows(marks, [{ index: 0, edge: near }], { ...SQUARE, front: false });
    expect(back!.behind).toBeUndefined();
    expect(back!.hook).toBe(true);
  });

  it('hooks a mountain arrow between circled points as any other: all of the fold goes behind', () => {
    const fold = arrow('mountain-arrow', [0.2, 0.3], [0.2, 0.1]);
    const circles = [fold.from, fold.to].map((point) => arrow('circle', point, point));
    const arrows = [{ index: 0, edge: { ...TOP, at: [0.2, 0] as PicturePoint } }];
    const [bare] = laidFoldArrows([fold], arrows, SQUARE);
    expect(bare!.hook).toBe(true);
    expect(laidFoldArrows([fold, ...circles], arrows, SQUARE)).toEqual([bare, ...circles]);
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
  /** A laid U's middle, from its tail to its far turn: its reach out over the middle of its chord. */
  const middleOf = (mark: KnownDiagramAnnotation): PicturePoint => {
    const chord: PicturePoint = [mark.to[0] - mark.from[0], mark.to[1] - mark.from[1]];
    const out = (Math.sign(mark.bend!) * mm(EDGE_HOOK_REACH_MM)) / Math.hypot(...chord);
    return [chord[0] / 2 + chord[1] * out, chord[1] / 2 - chord[0] * out];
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
      expect(mark).toMatchObject({ hook: true, behind: { to: 1 } });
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
  /** A tip at the top of the paper folded behind, with no U to stand on it (`across`). */
  const marks = [arrow('mountain-arrow', [0.5, 0.1], [0.5, 0.5], { behind: { to: 2 } })];

  it('runs from the tip to where it lands, looped over the tip, its tip behind the still paper', () => {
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
    expect(Math.abs(laid!.bend!)).toBeCloseTo(ARROW_BEND, 12);
  });

  /** A picture whose paper is the left half of the square below 0.1: the tip at its top right corner. */
  const corner: StepArrowPicture = {
    ...SQUARE,
    onPaper: ([u, v]) => v >= 0.1 && v <= 1 && u >= 0 && u <= 0.5,
  };

  it('turns the way that goes behind no paper at all, where one way does: none of it dotted', () => {
    // The tip lands on the paper's right edge: running back down outside that edge, nothing of the loop goes
    // behind the paper that stays still, however it was laid.
    expect(tipLoopInSight([0.5, 0.1], [0.5, 0.5], corner.onPaper)).toBe(true);
    const [laid] = laidFoldArrows(
      [{ ...marks[0]!, bend: -ARROW_BEND }],
      [{ index: 0, tip: true }],
      corner
    );
    // Travelling down the page, the left of travel is away from the paper, to the right on the page.
    expect(laid!.bend).toBeGreaterThan(0);
  });

  it('runs its body back across the paper on the side that keeps it over the paper, where it goes behind it either way', () => {
    // The tip lands 5 mm inside the paper's right edge: behind the paper that stays still either way round.
    const inside = arrow('mountain-arrow', [0.5, 0.1], [0.4, 0.5], { behind: { to: 2 } });
    expect(tipLoopInSight(inside.from, inside.to, corner.onPaper)).toBe(false);
    const [laid] = laidFoldArrows([inside], [{ index: 0, tip: true }], corner);
    // Travelling down the page, the right of travel is toward the paper, to the left on the page.
    expect(laid!.bend).toBeLessThan(0);
  });

  it('goes behind paper wherever its tail is under a flap, whichever way it turns', () => {
    const under = { ...marks[0]!, bend: ARROW_BEND, behind: { from: 1, to: 2 } };
    const [laid] = laidFoldArrows([under], [{ index: 0, tip: true }], corner);
    expect(laid!.bend).toBeLessThan(0);
  });

  it('wins over the edge the walk found, whether or not the points are circled', () => {
    const edge: PictureEdge = { at: [0.5, 0.1], along: [1, 0], out: [0, -1], reach: [-0.4, 0.4] };
    const [laid] = laidFoldArrows(marks, [{ index: 0, tip: true, edge }], SQUARE);
    expect(laid!.hook).toBe('tip');
    const circled = [...marks, arrow('circle', [0.5, 0.5], [0.5, 0.5])];
    expect(laidFoldArrows(circled, [{ index: 0, tip: true, edge }], SQUARE)[0]).toEqual(laid);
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
    // Its loop, out past the tip, is part of what the others keep clear of.
    expect(Math.min(...obstacle!.points.map(([, v]) => v))).toBeLessThan(0.1 - mm(1));
  });
});

describe('a mountain fold’s U standing on a tip it lands behind the paper that stays still', () => {
  /**
   * A tip at `at` whose edges run back from it `degrees` apart, `left` of them
   * on the left of the walk, the walk out from the fold line running up the
   * page through it; each edge `reach` long.
   */
  const tipOf = (
    degrees: number,
    { at = [0.5, 0.2], left = degrees / 2, reach = 0.4 } = {} as {
      at?: PicturePoint;
      left?: number;
      reach?: number;
    }
  ): PictureTip => {
    const ray = (from: number) => {
      const angle = (from * Math.PI) / 180;
      return [at[0] + Math.sin(angle) * reach, at[1] + Math.cos(angle) * reach] as PicturePoint;
    };
    return { at, walk: [0, -1], sides: [ray(-left), ray(degrees - left)] };
  };
  /** How far a point is from the line of an edge of `tip`. */
  const offEdge = (tip: PictureTip, edge: 0 | 1, point: PicturePoint) => {
    const end = tip.sides[edge];
    const length = Math.hypot(end[0] - tip.at[0], end[1] - tip.at[1]);
    const cross =
      (end[0] - tip.at[0]) * (point[1] - tip.at[1]) - (end[1] - tip.at[1]) * (point[0] - tip.at[0]);
    return Math.abs(cross) / length;
  };
  /** The far turn of a U whose chord is level, above it: its top. */
  const topOf = (u: Cubic) =>
    Array.from({ length: 2001 }, (_, step) => cubicPoint(u, step / 2000)).reduce((top, at) =>
      at[1] < top[1] ? at : top
    );
  /** A U's far turn, as its curve draws it from its two ends on `side`. */
  const farTurn = ({ tail, tip }: { tail: PicturePoint; tip: PicturePoint }, side: 1 | -1) =>
    topOf(
      hookedArrowCubics({
        kind: 'mountain-arrow',
        from: tail,
        to: tip,
        bend: side,
        hook: true,
      })![0]!
    );

  it('stands on a right-angled tip at its print depth: its tail on one edge, its tip under the other, its arch as far above the tip as its ends lie apart', () => {
    const tip = tipOf(90);
    // Its ends 2·depth mm apart less the tip's set-in, 0.7 mm square to its edge; its arch 7.35 − depth mm above
    // the tip: the two are equal about 2.78 mm under it.
    const set = 0.7 / Math.cos(Math.PI / 4);
    const depth = (7.35 + set) / 3;
    expect(depth).toBeCloseTo(2.78, 2);
    for (const side of [1, -1] as const) {
      const ends = tipHookEnds(tip, side)!;
      expect(ends.standsOn).toEqual(tip.at);
      // Its chord level, square to the walk.
      expect(ends.tail[1]).toBeCloseTo(ends.tip[1], 12);
      expect(ends.tail[1] - tip.at[1]).toBeCloseTo(mm(depth), 12);
      const apart = ends.tip[0] - ends.tail[0];
      expect(apart).toBeCloseTo(side * mm(2 * depth - set), 12);
      expect(Math.abs(apart) / mm(1)).toBeCloseTo(4.57, 2);
      // The tail on its edge, the tip 0.7 mm inside the other, square to it: the left edge for side 1.
      const [tailEdge, tipEdge] = side === 1 ? ([0, 1] as const) : ([1, 0] as const);
      expect(offEdge(tip, tailEdge, ends.tail)).toBeCloseTo(0, 12);
      expect(offEdge(tip, tipEdge, ends.tip)).toBeCloseTo(mm(0.7), 12);
      // It reaches out along the walk, its far turn over the tip: 7.35 mm from its chord, as far past the tip as
      // its ends lie apart.
      const top = farTurn(ends, side);
      expect(tip.at[1] - top[1]).toBeCloseTo(Math.abs(apart), 6);
      expect(Math.abs(top[0] - tip.at[0])).toBeLessThan(mm(1));
    }
  });

  it('keeps no tip where its edges stop short of the depth the smallest print slides it to, and is laid as before', () => {
    // Its print depth is 2.78 mm; a print a third of the frame slides it three times as deep in the picture.
    const runsMm = (reach: number) => reach * Math.cos(Math.PI / 4);
    const short = tipOf(90, { reach: mm(11) });
    expect(runsMm(11)).toBeLessThan(3 * 2.78);
    const ends = tipHookEnds(short, 1)!;
    expect(ends.standsOn).toBeUndefined();
    // As deep under the tip as sets its ends 4 mm apart, as every U was laid before.
    expect(ends.tip[0] - ends.tail[0]).toBeCloseTo(mm(4), 12);
    expect(ends.tail[1] - short.at[1]).toBeCloseTo(mm((4 + 0.7 * Math.SQRT2) / 2), 12);
    const long = tipOf(90, { reach: mm(12) });
    expect(runsMm(12)).toBeGreaterThan(3 * 2.78);
    expect(tipHookEnds(long, 1)!.standsOn).toEqual(long.at);
  });

  it('is drawn where it is laid on the canvas, and on a page of any size as high above the tip as its ends lie apart', () => {
    const tip = tipOf(90);
    const [laid] = laidFoldArrows(
      [arrow('mountain-arrow', [0.5, 0.2], [0.5, 0.9])],
      [{ index: 0, tip: true, across: tip }],
      SQUARE
    );
    const near = (point: readonly number[]) => point.map((value) => expect.closeTo(value, 12));
    const [canvas] = hookedArrowCubics(laid!)!;
    expect(canvas![0]).toEqual(near(laid!.from));
    expect(canvas![3]).toEqual(near(laid!.to));
    // A page prints the frame at a share of its 50 mm: the ends slide out from the tip, the U keeps its print size,
    // its head 0.7 mm inside its edge.
    const depth = (7.35 + 0.7 * Math.SQRT2) / 3;
    for (const share of [0.43, 0.65, 1]) {
      const [drawn] = hookedArrowCubics(laid!, INK_UNITS / share)!;
      const perMm = mm(1) / share;
      const [tail, head, top] = [drawn![0], drawn![3], topOf(drawn!)];
      const apart = Math.hypot(head[0] - tail[0], head[1] - tail[1]) / perMm;
      expect(apart).toBeCloseTo(4.57, 2);
      expect((tip.at[1] - top[1]) / perMm).toBeCloseTo(apart, 5);
      expect((tail[1] - tip.at[1]) / perMm).toBeCloseTo(depth, 9);
      expect(offEdge(tip, laid!.bend! > 0 ? 1 : 0, [head[0], head[1]]) / perMm).toBeCloseTo(0.7, 9);
    }
  });

  it('stands on a narrower tip lower, its far turn kept 3 mm past the tip, the U narrower', () => {
    const tip = tipOf(45);
    const ends = tipHookEnds(tip, 1)!;
    expect(ends.standsOn).toEqual(tip.at);
    // 4.35 mm under the tip, as deep as keeps its far turn 3 mm past it: its ends there are the edges' 2 · 4.35 ·
    // tan 22.5° apart less the tip's set-in, under 4 mm.
    expect(ends.tail[1] - tip.at[1]).toBeCloseTo(mm(4.35), 9);
    expect(tip.at[1] - farTurn(ends, 1)[1]).toBeCloseTo(mm(3), 6);
    const width = ends.tip[0] - ends.tail[0];
    expect(width).toBeCloseTo(
      mm(2 * 4.35 * Math.tan(Math.PI / 8) - 0.7 / Math.cos(Math.PI / 8)),
      9
    );
    expect(width).toBeGreaterThan(mm(2));
  });

  it('runs its middle square to the fold line however the tip leans, and no deeper than the edges run', () => {
    // A right angle leaning off the walk: one edge 20° from it, the other 70°, 25 mm long — so it runs 8.6 mm deep
    // under the tip, as deep as a print a third of the frame slides the U's ends.
    const leaning = tipOf(90, { left: 20, reach: mm(25) });
    const ends = tipHookEnds(leaning, 1)!;
    expect(ends.standsOn).toEqual(leaning.at);
    expect(ends.tail[1]).toBeCloseTo(ends.tip[1], 12);
    const [steep, shallow] = [Math.PI / 9, (7 * Math.PI) / 18];
    // At its print depth: its arch, 7.35 − depth above the tip, as high as its ends lie apart.
    const spread = Math.tan(steep) + Math.tan(shallow);
    const set = 0.7 / Math.cos(shallow);
    const depth = (7.35 + set) / (1 + spread);
    expect(ends.tail[1] - leaning.at[1]).toBeCloseTo(mm(depth), 12);
    expect(ends.tip[0] - ends.tail[0]).toBeCloseTo(mm(depth * spread - set), 12);
    expect(ends.tip[0] - ends.tail[0]).toBeCloseTo(mm(7.35 - depth), 12);
    expect(offEdge(leaning, 0, ends.tail)).toBeCloseTo(0, 12);
    expect(offEdge(leaning, 1, ends.tip)).toBeCloseTo(mm(0.7), 12);
    // 20 mm long, the edge 70° off the walk runs 6.8 mm deep, short of the 6.9 mm a third-size print slides the
    // ends to: laid as before, its ends 4 mm apart, standing on no tip.
    const shorter = tipHookEnds(tipOf(90, { left: 20, reach: mm(20) }), 1)!;
    expect(shorter.standsOn).toBeUndefined();
    expect(shorter.tip[0] - shorter.tail[0]).toBeCloseTo(mm(4), 12);
    // Its edges stop 3 mm from the tip: it stands on no tip, its feet no deeper, the tail at the end of its edge.
    const short = tipOf(90, { reach: mm(3) });
    const stopped = tipHookEnds(short, 1)!;
    expect(stopped.standsOn).toBeUndefined();
    expect(stopped.tail[0]).toBeCloseTo(short.sides[0][0], 12);
    expect(stopped.tail[1]).toBeCloseTo(short.sides[0][1], 12);
  });

  it('cannot stand on a tip too narrow for a U 2 mm wide, or one whose edges do not run back from the walk', () => {
    expect(tipHookEnds(tipOf(30), 1)).toBeNull();
    expect(tipHookEnds(tipOf(30), -1)).toBeNull();
    // Both edges to the left of the walk.
    expect(tipHookEnds(tipOf(60, { left: 70 }), 1)).toBeNull();
  });

  /** A tip at the top of the picture folded behind, down past the middle, behind the paper that stays still. */
  const fold = arrow('mountain-arrow', [0.5, 0.2], [0.5, 0.9], { behind: { to: 2 } });

  it('is laid as the edge hook is stored, standing on its tip, its tip behind the paper on the front, on the side it was laid with', () => {
    const across = tipOf(90);
    for (const laidWith of [1, -1] as const) {
      const marks = [{ ...fold, bend: laidWith * ARROW_BEND }];
      const [laid] = laidFoldArrows(marks, [{ index: 0, tip: true, across }], SQUARE);
      const { tail, tip } = tipHookEnds(across, laidWith)!;
      expect(laid).toMatchObject({
        kind: 'mountain-arrow',
        from: tail,
        to: tip,
        hook: true,
        standsOn: across.at,
        behind: { to: 1 },
      });
      expect(laid!.bend).toBeCloseTo(laidWith * ARROW_BEND, 12);
      const [back] = laidFoldArrows(marks, [{ index: 0, tip: true, across }], {
        ...SQUARE,
        front: false,
      });
      expect(back!.behind).toBeUndefined();
      expect(back!.hook).toBe(true);
      expect(back!.standsOn).toEqual(across.at);
    }
    // Where its edges stop short of the smallest print's depth it stands on none: a U between its ends as laid.
    const [plain] = laidFoldArrows(
      [fold],
      [{ index: 0, tip: true, across: tipOf(90, { reach: mm(5) }) }],
      SQUARE
    );
    expect(plain).toMatchObject({ hook: true });
    expect(plain!.standsOn).toBeUndefined();
  });

  it('keeps the tip loop where the U cannot stand on the tip', () => {
    const [narrow] = laidFoldArrows([fold], [{ index: 0, tip: true, across: tipOf(30) }], SQUARE);
    expect(narrow).toMatchObject({ hook: 'tip', from: fold.from, to: fold.to });
  });

  it('stands on a tip the step circles as on any other', () => {
    const arrows = [{ index: 0, tip: true as const, across: tipOf(90) }];
    const [bare] = laidFoldArrows([fold], arrows, SQUARE);
    expect(bare!.standsOn).toBeDefined();
    const circled = [fold, ...[fold.from, fold.to].map((point) => arrow('circle', point, point))];
    expect(laidFoldArrows(circled, arrows, SQUARE)[0]).toEqual(bare);
  });

  it('faces a circled corner’s middle, by 25° at most, so that an end comes down either side of the circle', () => {
    // The walk runs up the page; the corner's middle, `off` degrees round from it.
    for (const [off, turned] of [
      [0, 0],
      [20, 20],
      [-20, -20],
      [40, 25],
    ] as const) {
      const corner = tipOf(90, { left: 45 + off });
      const { at, walk, sides } = facingItsCorner(corner);
      expect([at, sides]).toEqual([corner.at, corner.sides]);
      expect(walk[0]).toBeCloseTo(Math.sin((turned * Math.PI) / 180), 12);
      expect(walk[1]).toBeCloseTo(-Math.cos((turned * Math.PI) / 180), 12);
    }
    // On a corner folded nearly along one of its edges, square to the fold one end comes down 1.5 mm from the tip,
    // where its circle, 1 mm round it, is under the arrowhead; facing the corner, both ends are well clear of it.
    const corner = tipOf(90, { left: 78 });
    const nearest = (tip: PictureTip, side: 1 | -1) => {
      const ends = tipHookEnds(tip, side)!;
      return Math.min(
        ...[ends.tail, ends.tip].map(([x, y]) => Math.hypot(x - tip.at[0], y - tip.at[1]))
      );
    };
    for (const side of [1, -1] as const) {
      expect(nearest(corner, side)).toBeLessThan(mm(1.6));
      expect(nearest(facingItsCorner(corner), side)).toBeGreaterThan(mm(2.8));
    }
  });

  it('keeps an edge hook half its width off an end of its edge that is a circled corner', () => {
    // The walk leaves the paper 2.5 mm along the edge from that corner: the hook's nearer end would be 0.5 mm from it.
    const edge: PictureEdge = {
      at: [0.5, 0],
      along: [1, 0],
      out: [0, -1],
      reach: [-mm(2.5), 0.4],
    };
    const nearest = (each: PictureEdge) =>
      Math.min(
        ...([1, -1] as const)
          .map((side) => edgeHookEnds(each, side))
          .flatMap(({ tail, tip }) => [tail[0], tip[0]])
      ) -
      (0.5 - mm(2.5));
    expect(nearest(edge)).toBeCloseTo(mm(0.5), 12);
    expect(nearest(shortOfCircles(edge, [true, false]))).toBeCloseTo(mm(2), 12);
    expect(shortOfCircles(edge, [false, false])).toEqual(edge);
    // Between two circled corners with no room for that, in the middle.
    const short = shortOfCircles({ ...edge, reach: [-mm(2.5), mm(2.5)] }, [true, true]);
    const { tail, tip } = edgeHookEnds(short, 1);
    expect((tail[0] + tip[0]) / 2).toBeCloseTo(0.5, 12);
  });

  it('stands a mirrored pair’s two U’s mirrored, and a turn’s the same way round', () => {
    const pair = [
      arrow('mountain-arrow', [0.3, 0.2], [0.3, 0.9]),
      arrow('mountain-arrow', [0.7, 0.2], [0.7, 0.9]),
    ];
    const [a, b] = laidFoldArrows(
      pair,
      pair.map((mark, index) => ({
        index,
        tip: true as const,
        across: tipOf(90, { at: mark.from }),
      })),
      SQUARE
    );
    expect([a!.hook, b!.hook]).toEqual([true, true]);
    expect(Math.sign(a!.bend!)).toBe(-Math.sign(b!.bend!));
    expect(a!.from[0] + b!.from[0]).toBeCloseTo(1, 12);
    expect(a!.to[0] + b!.to[0]).toBeCloseTo(1, 12);
    // Four tips of a square turned a quarter at a time, each folded across toward the middle.
    const middle: PicturePoint = [0.5, 0.5];
    const tips = [0, 1, 2, 3].map((k) => {
      const angle = (k * Math.PI) / 2;
      const walk: PicturePoint = [Math.sin(angle), -Math.cos(angle)];
      const at: PicturePoint = [middle[0] + walk[0] * 0.3, middle[1] + walk[1] * 0.3];
      const side = (turn: number): PicturePoint => {
        const way: PicturePoint = [
          -walk[0] * Math.cos(turn) + walk[1] * Math.sin(turn),
          -walk[1] * Math.cos(turn) - walk[0] * Math.sin(turn),
        ];
        return [at[0] + way[0] * 0.2, at[1] + way[1] * 0.2];
      };
      return { at, walk, sides: [side(Math.PI / 4), side(-Math.PI / 4)] as const };
    });
    const turned = tips.map(({ at, walk }, k) =>
      arrow('mountain-arrow', at, [at[0] - walk[0] * 0.5, at[1] - walk[1] * 0.5], {
        bend: (k % 2 === 0 ? 1 : -1) * ARROW_BEND,
      })
    );
    const laid = laidFoldArrows(
      turned,
      tips.map((across, index) => ({ index, tip: true as const, across })),
      SQUARE
    );
    expect(laid.every((mark) => mark.hook === true)).toBe(true);
    expect(new Set(laid.map((mark) => Math.sign(mark.bend!))).size).toBe(1);
    // Each runs the same way round the middle: its travel, tail to tip, turning one way about it.
    const round = laid.map((mark) =>
      Math.sign(
        (mark.from[0] - middle[0]) * (mark.to[1] - mark.from[1]) -
          (mark.from[1] - middle[1]) * (mark.to[0] - mark.from[0])
      )
    );
    expect(new Set(round).size).toBe(1);
  });
});
