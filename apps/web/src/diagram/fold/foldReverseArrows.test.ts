import { describe, expect, it } from 'vitest';

import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import { diagonalHalfScene, squareScene } from '../../fold/sequence/foldScene.fixtures';
import { arcExtent, arcThroughPoints } from '../../lib/stepDiagram/stepDiagramGeometry';
import { ARROW_BEND, arrowApex, type PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import type { DiagramIdFactory, KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  drawnPathLength,
  laidFoldArrows,
  SHORTEST_ARROW_PATH,
  type StepArrowPicture,
  type StepFoldArrow,
} from './foldArrowLooks';
import { foldStepAction, type FoldStepAction } from './foldStepMarkPlan';
import { foldStepPicture } from './foldStepPicture';

/**
 * A reverse fold's arrow (`foldArrowLooks.ts`, rule 8; owner, rounds 6 and
 * 7): the valley arrow for an inside one, from the tip that swings itself —
 * an outside one's ends set in off the corners and its tail on in clear of
 * the edges — bent a little more, never past a cap, where that clears the
 * model, and left out where it lies wholly over the model. One that keeps the
 * engine's grip keeps that bend too.
 */

const mm = mmInPictureUnits;

/** The most a reverse fold's arc is bent to clear the model. */
const CAP = 0.25;

// Kind: an inside reverse fold draws the valley arrow.

const SQUARE_SHEET = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

function sequentialIds(): DiagramIdFactory {
  let next = 0;
  return (prefix) => `${prefix}-${(next += 1)}`;
}

/**
 * The square's diagonal fold as a reverse fold, the top-left corner swung onto
 * the bottom-right: its near layer turning `direction` as the viewer sees it,
 * the way the engine says an inside one's turns a mountain and an outside
 * one's a valley.
 */
const reverseFold = (
  reverse: 'inside' | 'outside',
  direction: 'valley' | 'mountain'
): FoldStepAction => ({
  kind: 'fold',
  direction,
  line: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
  spans: [{ from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, hidden: false }],
  moving: [0],
  grip: { at: { x: 0.25, y: 0.75 }, image: { x: 0.75, y: 0.25 }, hidden_at: 0, hidden_image: 1 },
  reverse,
});

/** The kinds of the marks a step draws for `action`, seen from `side`. */
const kindsSeen = (action: FoldStepAction, side: 'front' | 'back') =>
  foldStepPicture(
    {
      shown: squareScene(),
      own: { scene: diagonalHalfScene(), step: 1, sheet: SQUARE_SHEET },
      moment: 'before',
      action,
    },
    { mode: 'folded-flat', side, rotationDeg: 0, foldCase: 1 },
    sequentialIds()
  ).marks.map((mark) => mark.kind);

describe('a reverse fold’s arrow kind', () => {
  it('says which reverse fold an action is', () => {
    const op = (kind: 'inside-reverse' | 'outside-reverse'): FoldOp => ({
      kind,
      line: {
        via: 'free',
        through: [
          [0, 0.5],
          [1, 0.5],
        ],
      },
      moving: [0.5, 0.15],
      seed: { scope: 'all' },
    });
    const action = reverseFold('inside', 'valley');
    const placed = (kind: 'inside-reverse' | 'outside-reverse') =>
      foldStepAction(action, { op: op(kind), parent: squareScene() }).reverse;
    expect(placed('inside-reverse')).toBe('inside');
    expect(placed('outside-reverse')).toBe('outside');
  });

  it('draws an inside reverse fold’s arrow as the valley arrow from either side, its line as the fold turns', () => {
    const inside = reverseFold('inside', 'mountain');
    expect(kindsSeen(inside, 'front')).toEqual(['mountain-line', 'valley-arrow']);
    expect(kindsSeen(inside, 'back')).toEqual(['valley-line', 'valley-arrow']);
  });

  it('draws an outside reverse fold’s arrow as any fold’s, as its fold turns', () => {
    const outside = reverseFold('outside', 'valley');
    expect(kindsSeen(outside, 'front')).toEqual(['valley-line', 'valley-arrow']);
    expect(kindsSeen(outside, 'back')).toEqual(['mountain-line', 'mountain-arrow']);
  });
});

// Look: laid as the step lays it, on pictures built here.

/** Whether `point` is inside a convex ring or on its edge. */
const inRing = (ring: readonly PicturePoint[], [u, v]: PicturePoint) => {
  const crosses = ring.map(([ax, ay], k) => {
    const [bx, by] = ring[(k + 1) % ring.length]!;
    return (bx - ax) * (v - ay) - (by - ay) * (u - ax);
  });
  return crosses.every((cross) => cross >= -1e-12) || crosses.every((cross) => cross <= 1e-12);
};

/** A picture of the front whose paper is `rings` alone, and the lines it draws. */
const paperOf = (
  rings: readonly (readonly PicturePoint[])[],
  drawnLines: StepArrowPicture['drawnLines'] = []
): StepArrowPicture => ({
  frame: { width: 1, height: 1 },
  onPaper: (point) => rings.some((ring) => inRing(ring, point)),
  front: true,
  paperArea: 1,
  drawnLines,
});

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The arc a mark of `bend` draws from `from` to `to`, read at 48 steps along it, as the look reads it. */
function arcSamples(from: PicturePoint, to: PicturePoint, bend: number): PicturePoint[] {
  const arc = arcThroughPoints(from, arrowApex(from, to, bend), to);
  if (!arc) return [from, to];
  const sweep = arc.ccw ? arcExtent(arc) : -arcExtent(arc);
  return Array.from({ length: 49 }, (_, k) => {
    const angle = arc.from + (sweep * k) / 48;
    return [
      arc.center[0] + arc.radius * Math.cos(angle),
      arc.center[1] + arc.radius * Math.sin(angle),
    ];
  });
}

/** The tip that moves, at the right; where the fold lands it, a corner of the paper that stays, at the left. */
const TIP: PicturePoint = [0.9, 0.5];
const LANDS: PicturePoint = [0.1, 0.5];
/** The paper that moves: a 45° point at the tip, its top edge along the arrow's way. */
const FLAP: PicturePoint[] = [TIP, [0.5, 0.5], [0.5, 0.9]];
/** The paper that stays: a square under the arrow's way, its top-left corner where the tip lands. */
const BODY: PicturePoint[] = [
  [0.1, 0.5],
  [0.5, 0.5],
  [0.5, 0.9],
  [0.1, 0.9],
];
/** A bump of the paper that stays, `height` above the arrow's way, in its middle: [left, top, right, bottom]. */
const bumpBox = (height: number) => [0.4, 0.5 - height, 0.6, 0.5] as const;
const ringOf = ([left, top, right, bottom]: readonly [number, number, number, number]) => [
  [left, top] as PicturePoint,
  [right, top] as PicturePoint,
  [right, bottom] as PicturePoint,
  [left, bottom] as PicturePoint,
];
const fromBox = ([u, v]: PicturePoint, [left, top, right, bottom]: ReturnType<typeof bumpBox>) =>
  Math.hypot(Math.max(left - u, 0, u - right), Math.max(top - v, 0, v - bottom));

/**
 * The tip's reverse fold — an outside one unless `reverse` says — as the step
 * hands it over: its mark first among `others`, its tail at the tip.
 */
function laidSweep(
  picture: StepArrowPicture,
  others: readonly KnownDiagramAnnotation[] = [],
  flap: readonly PicturePoint[] = FLAP,
  ends: readonly [PicturePoint, PicturePoint] = [TIP, LANDS],
  reverse: 'inside' | 'outside' = 'outside'
): KnownDiagramAnnotation[] {
  const mark: KnownDiagramAnnotation = {
    id: 'annotation-1',
    kind: 'valley-arrow',
    from: ends[0],
    to: ends[1],
    bend: ARROW_BEND,
  };
  const arrows: StepFoldArrow[] = [
    { index: 0, reverse, sweep: true, tail: { on: 'corner', flap: [flap] } },
  ];
  return laidFoldArrows([mark, ...others], arrows, picture);
}

/** The tip's inside reverse fold: its arrow from the tip that swings. */
const laidInside = (
  picture: StepArrowPicture,
  flap: readonly PicturePoint[] = FLAP,
  ends: readonly [PicturePoint, PicturePoint] = [TIP, LANDS]
) => laidSweep(picture, [], flap, ends, 'inside');

/**
 * How deep a tail goes into a 45° tip along its middle: set in 3 mm, then on
 * in by 0.1 mm steps until it is 1.5 mm clear of the tip's edges (rule 1,
 * round 6) — past 1.5 mm / sin 22.5° = 3.92 mm, so 4 mm.
 */
const INTO_A_45_TIP = mm(4);

/** The tail as first set in, 3 mm into the tip along its middle, 22.5° below its top edge: what the bend is chosen from. */
const SET_IN_TAIL: PicturePoint = [
  TIP[0] - mm(3) * Math.cos(Math.PI / 8),
  TIP[1] + mm(3) * Math.sin(Math.PI / 8),
];

describe('a reverse fold’s arrow look', () => {
  it('sets an outside one’s ends in off the corners and the edges: its tail into the tip until clear of its edges, its head 3 mm short of the corner it lands on', () => {
    const [arrow] = laidSweep(paperOf([FLAP, BODY]));
    expect(distance(arrow!.from, TIP)).toBeCloseTo(INTO_A_45_TIP, 9);
    expect(inRing(FLAP, arrow!.from)).toBe(true);
    // Into the tip along its middle, 22.5° below its top edge (y down).
    const way = Math.atan2(arrow!.from[1] - TIP[1], TIP[0] - arrow!.from[0]);
    expect(way).toBeCloseTo(Math.PI / 8, 9);
    // Its head stopped short along the way from its tail as first set in, 3 mm into the tip.
    expect(distance(arrow!.to, LANDS)).toBeCloseTo(mm(3), 9);
  });

  it('keeps an arc’s own bend where that clears the model, bowed round the outside', () => {
    const [arrow] = laidSweep(paperOf([FLAP, BODY]));
    expect(Math.abs(arrow!.bend!)).toBeCloseTo(ARROW_BEND, 12);
    // Over the open page above the way, not over the paper below it.
    expect(arrowApex(arrow!.from, arrow!.to, arrow!.bend!)[1]).toBeLessThan(0.5);
  });

  it('bends a little more, by the least that clears the model by 1 mm', () => {
    const bump = bumpBox(0.08);
    const [arrow] = laidSweep(paperOf([FLAP, BODY, ringOf(bump)]));
    const bend = Math.abs(arrow!.bend!);
    expect(bend).toBeGreaterThan(ARROW_BEND + 0.005);
    expect(bend).toBeLessThanOrEqual(CAP + 1e-12);
    // Raised in steps of 0.01 from an arc's own.
    const steps = (bend - ARROW_BEND) / 0.01;
    expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-6);
    // Judged on the arc from its tail as set in, before the tail goes on in clear of the edges, last (rule 1).
    const nearest = (at: number) =>
      Math.min(
        ...arcSamples(SET_IN_TAIL, arrow!.to, Math.sign(arrow!.bend!) * at).map((point) =>
          fromBox(point, bump)
        )
      );
    // Clear of the bump by 1 mm where the arc is read, to within its 16 reads round each point; a step less is not.
    expect(nearest(bend)).toBeGreaterThan(mm(0.98));
    expect(nearest(bend - 0.01)).toBeLessThan(mm(1));
  });

  it('takes an outside one’s tail on in clear of the edges last: its bend and its head stay those its tail as set in gives', () => {
    const rings = [FLAP, BODY, ringOf(bumpBox(0.08))];
    const [clear] = laidSweep(paperOf(rings));
    // A layer's edge across the tip, 1 mm under its top edge: the tail goes on in past it, deeper than the tip alone takes it.
    const layer = { a: [0.5, 0.52] as PicturePoint, b: [0.9, 0.52] as PicturePoint, edge: true };
    const [deeper] = laidSweep({ ...paperOf(rings), lines: [layer] });
    expect(distance(clear!.from, TIP)).toBeCloseTo(INTO_A_45_TIP, 9);
    expect(distance(deeper!.from, TIP)).toBeGreaterThan(INTO_A_45_TIP + mm(1));
    expect(Math.abs(deeper!.from[1] - 0.52)).toBeGreaterThanOrEqual(mm(1.5) - 1e-9);
    // Along the same way in, the tip's middle.
    const way = Math.atan2(deeper!.from[1] - TIP[1], TIP[0] - deeper!.from[0]);
    expect(way).toBeCloseTo(Math.PI / 8, 9);
    expect(deeper!.to).toEqual(clear!.to);
    expect(deeper!.bend).toBe(clear!.bend);
  });

  it('keeps an arc’s own bend where nothing up to the cap clears the model, and crosses it', () => {
    const bump = bumpBox(0.2);
    const [arrow] = laidSweep(paperOf([FLAP, BODY, ringOf(bump)]));
    expect(Math.abs(arrow!.bend!)).toBeCloseTo(ARROW_BEND, 12);
    const over = arcSamples(arrow!.from, arrow!.to, arrow!.bend!).filter(
      (point) => fromBox(point, bump) === 0
    );
    expect(over.length).toBeGreaterThan(0);
  });

  it('draws no arrow where its arc lies wholly over the model either way, its line saying the fold alone', () => {
    const line: KnownDiagramAnnotation = {
      id: 'annotation-2',
      kind: 'mountain-line',
      from: [0.5, 0.2],
      to: [0.5, 0.8],
    };
    const everywhere: PicturePoint[] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    expect(laidSweep(paperOf([everywhere]), [line])).toEqual([line]);
  });

  it('is not slid off an edge its ends lie near, onto the model its bend keeps it off', () => {
    // A corner of a triangle reversed down inside it, onto its bottom point: the arrow's way runs along its side.
    const triangle: PicturePoint[] = [
      [0, 0],
      [1, 0],
      [0.5, 0.5],
    ];
    const corner: PicturePoint[] = [
      [0.5, 0],
      [1, 0],
      [0.75, 0.25],
    ];
    const edges = triangle.map((point, k) => [point, triangle[(k + 1) % 3]!] as const);
    const [arrow] = laidSweep(paperOf([triangle], edges), [], corner, [
      [1, 0],
      [0.5, 0.5],
    ]);
    // Its tail set in along the corner's middle, 22.5° below the top edge, on until clear of the corner's edges, and
    // its head stopped short along its way from the tail as first set in: neither moved off the side, which both lie
    // within 1.5 mm of.
    const intoTheCorner = (depth: number): PicturePoint => [
      1 - depth * Math.cos(Math.PI / 8),
      depth * Math.sin(Math.PI / 8),
    ];
    expect(arrow!.from[0]).toBeCloseTo(intoTheCorner(INTO_A_45_TIP)[0], 9);
    expect(arrow!.from[1]).toBeCloseTo(intoTheCorner(INTO_A_45_TIP)[1], 9);
    const setIn = intoTheCorner(mm(3));
    const way = distance(setIn, [0.5, 0.5]);
    expect(arrow!.to[0]).toBeCloseTo(0.5 + ((setIn[0] - 0.5) / way) * mm(3), 9);
    expect(arrow!.to[1]).toBeCloseTo(0.5 + ((setIn[1] - 0.5) / way) * mm(3), 9);
    // Bowed round the outside of the side, off the triangle.
    const apex = arrowApex(arrow!.from, arrow!.to, arrow!.bend!);
    expect(apex[0] + apex[1]).toBeGreaterThan(1);
  });
});

describe('an inside reverse fold’s arrow look', () => {
  it('starts on the tip that swings, on its edge — not set in — its head 3 mm short of the corner it lands on', () => {
    const [arrow] = laidInside(paperOf([FLAP, BODY]));
    expect(arrow!.from).toEqual(TIP);
    // Stopped short along its way from the tip.
    expect(distance(arrow!.to, LANDS)).toBeCloseTo(mm(3), 9);
    expect(arrow!.to[1]).toBeCloseTo(LANDS[1], 12);
  });

  it('keeps its tail on the tip where a layer’s edge or a crease runs by it', () => {
    const rings = [FLAP, BODY, ringOf(bumpBox(0.08))];
    // A layer's edge 1 mm under the tip's top edge, and a crease 0.5 mm in from the tip: an outside one's tail goes
    // on in past both.
    const layer = { a: [0.5, 0.52] as PicturePoint, b: [0.9, 0.52] as PicturePoint, edge: true };
    const crease = { a: [0.89, 0.5] as PicturePoint, b: [0.89, 0.51] as PicturePoint, edge: false };
    const lines = [layer, crease];
    const [inside] = laidInside({ ...paperOf(rings), lines });
    expect(inside!.from).toEqual(TIP);
    const [outside] = laidSweep({ ...paperOf(rings), lines });
    expect(distance(outside!.from, TIP)).toBeGreaterThan(INTO_A_45_TIP + mm(1));
  });

  it('bends by the least that clears the model by 1 mm, judged on its arc from the tip', () => {
    const bump = bumpBox(0.08);
    const [arrow] = laidInside(paperOf([FLAP, BODY, ringOf(bump)]));
    const bend = Math.abs(arrow!.bend!);
    expect(bend).toBeGreaterThan(ARROW_BEND + 0.005);
    expect(bend).toBeLessThanOrEqual(CAP + 1e-12);
    const steps = (bend - ARROW_BEND) / 0.01;
    expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-6);
    const nearest = (at: number) =>
      Math.min(
        ...arcSamples(TIP, arrow!.to, Math.sign(arrow!.bend!) * at).map((point) =>
          fromBox(point, bump)
        )
      );
    expect(nearest(bend)).toBeGreaterThan(mm(0.98));
    expect(nearest(bend - 0.01)).toBeLessThan(mm(1));
  });

  it('is measured for the small-arrow cut from the tip it starts on (round 7, where the two rules meet)', () => {
    // The tip lands 9 mm off: from the tip, its arc runs the 6 mm to its head, 3 mm short. With its tail set in off the
    // tip, as an outside fold's is, it would be under 3 mm, too short to draw.
    const near: PicturePoint = [TIP[0] - mm(9), TIP[1]];
    const [arrow] = laidInside(paperOf([FLAP, BODY]), FLAP, [TIP, near]);
    expect(arrow!.from).toEqual(TIP);
    expect(drawnPathLength(arrow!)).toBeGreaterThanOrEqual(SHORTEST_ARROW_PATH);
    const setIn: PicturePoint = [
      TIP[0] - INTO_A_45_TIP * Math.cos(Math.PI / 8),
      TIP[1] + INTO_A_45_TIP * Math.sin(Math.PI / 8),
    ];
    expect(distance(setIn, arrow!.to)).toBeLessThan(SHORTEST_ARROW_PATH);
  });

  it('is not slid off an edge its ends lie near: its tail stays on the corner it swings from', () => {
    const triangle: PicturePoint[] = [
      [0, 0],
      [1, 0],
      [0.5, 0.5],
    ];
    const corner: PicturePoint[] = [
      [0.5, 0],
      [1, 0],
      [0.75, 0.25],
    ];
    const edges = triangle.map((point, k) => [point, triangle[(k + 1) % 3]!] as const);
    const [arrow] = laidInside(paperOf([triangle], edges), corner, [
      [1, 0],
      [0.5, 0.5],
    ]);
    expect(arrow!.from).toEqual([1, 0]);
    const apex = arrowApex(arrow!.from, arrow!.to, arrow!.bend!);
    expect(apex[0] + apex[1]).toBeGreaterThan(1);
  });
});

describe('a reverse fold’s arrow from the engine’s grip', () => {
  /** A leg 6 mm wide standing up the page, all the paper the picture draws. */
  const leg = (halfWidth: number): PicturePoint[] => [
    [0.5 - halfWidth, 0.2],
    [0.5 + halfWidth, 0.2],
    [0.5 + halfWidth, 0.9],
    [0.5 - halfWidth, 0.9],
  ];
  /** Its fold's arrow from the grip low on the leg to where the fold lands it, high on it: 20 mm, both ends inside. */
  const GRIP: PicturePoint = [0.5, 0.75];
  const UP_THE_LEG: PicturePoint = [0.5, 0.35];

  const laidGrip = (picture: StepArrowPicture, reverse?: 'inside' | 'outside') =>
    laidFoldArrows(
      [{ id: 'annotation-1', kind: 'valley-arrow', from: GRIP, to: UP_THE_LEG, bend: ARROW_BEND }],
      [{ index: 0, ...(reverse ? { reverse } : {}) }],
      picture
    );

  it('bends by the least that takes it 1 mm clear of the model, though rule 10 would raise no plain arc so', () => {
    // An arc's own bow, 2.68 mm over the 20 mm chord, stays on the leg, 3 mm each side of it; 4.08 mm (0.204) takes its
    // middle 1.08 mm clear, a step less 0.88 mm.
    const [arrow] = laidGrip(paperOf([leg(0.06)]), 'inside');
    expect(Math.abs(arrow!.bend!)).toBeCloseTo(ARROW_BEND + 0.07, 9);
    expect(arrow!.from).toEqual(GRIP);
    // A plain arc there keeps its own bow: a raise that leaves the leg crosses its outline more often (rule 10).
    const [plain] = laidGrip(paperOf([leg(0.06)]));
    expect(Math.abs(plain!.bend!)).toBeCloseTo(ARROW_BEND, 9);
  });

  it('keeps an arc’s own bend where nothing up to the cap gets it clear of the model', () => {
    // 10 mm each side of the chord: the cap's 5 mm bow stays on the paper.
    const [arrow] = laidGrip(paperOf([leg(0.2)]), 'inside');
    expect(Math.abs(arrow!.bend!)).toBeCloseTo(ARROW_BEND, 9);
  });
});

// Where it starts: the step's own arrow, on a sequence built here.

/**
 * The square folded in half (`diagonalHalfScene`), a triangle with a 45° tip
 * at the origin, its tip reverse-folded across the line x = 0.4: the tip
 * swings along the bottom edge to (0.8, 0), its arrow from the tip.
 */
const tipReversed = (reverse: 'inside' | 'outside'): FoldStepAction => ({
  kind: 'fold',
  direction: reverse === 'inside' ? 'mountain' : 'valley',
  line: [
    { x: 0.4, y: 0 },
    { x: 0.4, y: 0.4 },
  ],
  spans: [{ from: { x: 0.4, y: 0 }, to: { x: 0.4, y: 0.4 }, hidden: false }],
  moving: [0, 1],
  grip: { at: { x: 0.2, y: 0.1 }, image: { x: 0.6, y: 0.1 }, hidden_at: 0, hidden_image: 1 },
  reverse,
  tails: {
    grip: {
      front: {
        corner: {
          grip: { at: { x: 0, y: 0 }, image: { x: 0.8, y: 0 }, hidden_at: 0, hidden_image: 1 },
          flap: [
            [
              { x: 0, y: 0 },
              { x: 0.4, y: 0 },
              { x: 0.4, y: 0.4 },
            ],
          ],
        },
      },
    },
  },
});

/** Where the arrow a step draws for `action` starts, and where its line runs, seen from the front. */
const drawnFor = (action: FoldStepAction) => {
  const { marks } = foldStepPicture(
    {
      shown: diagonalHalfScene(),
      own: { scene: diagonalHalfScene(), step: 1, sheet: SQUARE_SHEET },
      moment: 'before',
      action,
    },
    { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
    sequentialIds()
  );
  const arrow = marks.find((mark) => mark.kind.endsWith('-arrow'));
  const line = marks.find((mark) => mark.kind.endsWith('-line'));
  if (!arrow || !line || !('from' in arrow) || !('from' in line))
    throw new Error('the step draws no arrow or no line');
  return { tail: arrow.from, line: [line.from, line.to] as const };
};

/** The tip, as the picture draws it: as far along the bottom edge from the line's foot as the line is long. */
const tipOf = ([foot, top]: readonly [PicturePoint, PicturePoint]): PicturePoint => [
  foot[0] - distance(foot, top),
  foot[1],
];

describe('a reverse fold’s arrow, as the step draws it', () => {
  it('starts an inside reverse fold’s arrow on the tip that swings, on the paper’s edge', () => {
    const { tail, line } = drawnFor(tipReversed('inside'));
    const tip = tipOf(line);
    expect(tail[0]).toBeCloseTo(tip[0], 9);
    expect(tail[1]).toBeCloseTo(tip[1], 9);
  });

  it('sets an outside reverse fold’s tail into the paper off that tip, as a plain arc’s', () => {
    const { tail, line } = drawnFor(tipReversed('outside'));
    expect(distance(tail, tipOf(line))).toBeCloseTo(INTO_A_45_TIP, 9);
  });
});
