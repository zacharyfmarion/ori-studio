import { describe, expect, it } from 'vitest';

import { DIAGRAM_ARROWHEAD_INK } from '../../lib/stepDiagram/diagramInk';
import {
  arrowheadReach,
  createOverlayProjector,
  foldArrowDrawn,
  oneWayArrowDrawn,
  pathArrowBack,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { ARROW_BEND, arrowApex, type PicturePoint } from '../annotate/annotationModel';
import { compiledAnnotation } from '../annotate/annotationPrimitives';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import type { DiagramAnnotationKind, KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  clearedReturns,
  laidFoldArrows,
  type PictureLine,
  type StepArrowPicture,
  type StepUnfold,
} from './foldArrowLooks';
import { runOnStretches } from './foldLineSides';

/**
 * Rules 11 and 12 of the fold arrows' looks, measured on the heads a page
 * draws: every head kept off the picture's lines on the 50 mm frame and on a
 * 30 mm page; a fold-and-unfold arrow's return head moved with its whole
 * arrow, its shape kept, and no end of it off the circle it is on; a mirrored
 * pair, and a turn, moved as one.
 */

const mm = mmInPictureUnits;
/** A small page's print of the picture, as a share of the 50 mm frame: 30 mm. */
const SMALL = 0.6;
/** How clear a head keeps of a line: 1.5 mm on the frame; 0.5 mm as a 30 mm page prints it. */
const FRAME_CLEAR = mm(1.5);
const SMALL_CLEAR = mm(0.5 / SMALL);
/** A head as the frame draws it, tip to barbs, in picture units. */
const HEAD = DIAGRAM_ARROWHEAD_INK.length * INK_UNITS;
/** How much nearer a line a page's head may come besides, the rules reading its arc off points along it. */
const DRAWN = mm(0.02);

let ids = 0;
function mark(
  kind: DiagramAnnotationKind,
  from: PicturePoint,
  to: PicturePoint,
  rest: Partial<KnownDiagramAnnotation> = {}
): KnownDiagramAnnotation {
  return { id: `annotation-${(ids += 1)}`, kind, from, to, ...rest };
}

/** An arrow as the step lays it: its head kept its size however short it is. */
const arrow = (kind: DiagramAnnotationKind, from: PicturePoint, to: PicturePoint, bend: number) =>
  mark(kind, from, to, { bend, constantHead: true });

const line = (a: PicturePoint, b: PicturePoint, edge = false): PictureLine => ({ a, b, edge });

/** The unit square's outline. */
const SQUARE_EDGES = [
  line([0, 0], [1, 0], true),
  line([1, 0], [1, 1], true),
  line([1, 1], [0, 1], true),
  line([0, 1], [0, 0], true),
];

const onSquare = ([u, v]: PicturePoint) => u >= 0 && u <= 1 && v >= 0 && v <= 1;

/** A picture of the unit square's paper, the page showing `lines`. */
const pictureOf = (
  lines: readonly PictureLine[],
  onPaper: (point: PicturePoint) => boolean = onSquare
): StepArrowPicture => ({
  frame: { width: 1, height: 1 },
  onPaper,
  front: true,
  paperArea: 1,
  lines,
});

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const minus = (a: PicturePoint, b: PicturePoint): PicturePoint => [a[0] - b[0], a[1] - b[1]];

function toSegment(p: PicturePoint, a: PicturePoint, b: PicturePoint): number {
  const [dx, dy] = minus(b, a);
  const length = dx * dx + dy * dy;
  const t =
    length > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return distance(p, [a[0] + t * dx, a[1] + t * dy]);
}

const cross = (o: PicturePoint, a: PicturePoint, b: PicturePoint) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Whether segments pq and ab cross or touch. */
const meet = (p: PicturePoint, q: PicturePoint, a: PicturePoint, b: PicturePoint) =>
  cross(p, q, a) * cross(p, q, b) <= 0 && cross(a, b, p) * cross(a, b, q) <= 0;

/** How far a head's outline is from a line: 0 where they meet. */
function gap(head: readonly PicturePoint[], { a, b }: PictureLine): number {
  const sides = head.map((p, k) => [p, head[(k + 1) % head.length]!] as const);
  if (sides.some(([p, q]) => meet(p, q, a, b))) return 0;
  return Math.min(
    ...head.map((p) => toSegment(p, a, b)),
    ...sides.flatMap(([p, q]) => [toSegment(a, p, q), toSegment(b, p, q)])
  );
}

/**
 * The head a page printing the picture at `print` of the frame draws on an
 * arrow — a one-way arrow's, or a fold-and-unfold arrow's on its return — as
 * its tip and barbs, in picture units; and how much nearer a line it may come
 * than the head the rules measure (`off`). The rules lay a head's tip on the
 * end of the arc it ends; a page lays the head along the arc's way at its
 * notch, its tip out from that end by about its reach squared over twice the
 * arc's radius.
 */
function drawnHead(
  each: KnownDiagramAnnotation,
  print = 1
): { corners: PicturePoint[]; off: number } {
  const compiled = compiledAnnotation(each);
  if (compiled?.kind !== 'mark') throw new Error(`draws no mark: ${each.kind}`);
  const project = createOverlayProjector(
    { origin: [0, 0], ex: [1, 0], ey: [0, -1] },
    INK_UNITS / print
  );
  const { primitive } = compiled;
  const drawn =
    primitive.kind === 'fold-arrow'
      ? foldArrowDrawn(
          primitive.out,
          project,
          [],
          primitive.constantHead === true,
          primitive.fromTail === true,
          primitive.tightReturn === true
        )
      : primitive.kind === 'one-way-arrow'
        ? oneWayArrowDrawn(primitive.out, project, [], primitive.constantHead === true)
        : null;
  if (!drawn) throw new Error(`draws no plain arc: ${each.kind}`);
  const arc = 'back' in drawn ? drawn.back : drawn.shaft;
  const reach = arrowheadReach(HEAD / print);
  const corners = [drawn.head.tip, ...drawn.head.barbs].map(({ x, y }): PicturePoint => [x, y]);
  return { corners, off: (arc ? (reach * reach) / (2 * Math.abs(arc.radius)) : 0) + DRAWN };
}

/**
 * Points along the whole return a page printing the picture at `print` of
 * the frame (the frame itself by default) draws on a fold-and-unfold arrow,
 * from its turn to beside its tail, in picture units: the drawing's arc is
 * the picture's, y up.
 */
function returnPoints(each: KnownDiagramAnnotation, count = 40, print = 1): PicturePoint[] {
  const compiled = compiledAnnotation(each);
  if (compiled?.kind !== 'mark' || compiled.primitive.kind !== 'fold-arrow') {
    throw new Error(`draws no return: ${each.kind}`);
  }
  const project = createOverlayProjector(
    { origin: [0, 0], ex: [1, 0], ey: [0, -1] },
    INK_UNITS / print
  );
  const { out, constantHead, fromTail, tightReturn } = compiled.primitive;
  const drawn = foldArrowDrawn(
    out,
    project,
    [],
    constantHead === true,
    fromTail === true,
    tightReturn === true
  );
  if (!drawn) throw new Error('draws no return');
  const { center, radius, from, to, ccw } = drawn.wholeBack;
  const whole = 2 * Math.PI;
  const sweep = ((((ccw ? to - from : from - to) % whole) + whole) % whole) * (ccw ? 1 : -1);
  return Array.from({ length: count + 1 }, (_, k): PicturePoint => {
    const angle = from + (sweep * k) / count;
    return [center[0] + radius * Math.cos(angle), -(center[1] + radius * Math.sin(angle))];
  });
}

/** How near the head a page printing at `print` draws comes to `lines`. */
const nearest = (each: KnownDiagramAnnotation, lines: readonly PictureLine[], print = 1) =>
  Math.min(...lines.map((one) => gap(drawnHead(each, print).corners, one)));

/** That an arrow's head keeps clear of `lines` on the frame and on a 30 mm page, as near as a page draws the rules' head. */
function expectClear(each: KnownDiagramAnnotation, lines: readonly PictureLine[]) {
  for (const [print, clear] of [
    [1, FRAME_CLEAR],
    [SMALL, SMALL_CLEAR],
  ] as const) {
    expect(nearest(each, lines, print)).toBeGreaterThanOrEqual(clear - drawnHead(each, print).off);
  }
}

/** A step's fold-and-unfold arrow as rule 12 is given it: its fold's line, and the line its turn lands on. */
const unfoldOf = (
  each: KnownDiagramAnnotation,
  foldLine: readonly [PicturePoint, PicturePoint],
  lands: readonly [PicturePoint, PicturePoint] | null = null
): StepUnfold => ({ id: each.id, line: foldLine, lands });

/** A quarter turn about the square's middle. */
const quarter = ([u, v]: PicturePoint): PicturePoint => [1 - v, u];

describe('a fold-and-unfold arrow’s return head kept off the lines (rule 12)', () => {
  // Across the square's middle, bowing down: its return comes back below it, its head beside its tail, 1 mm under a
  // crease that runs across the square there. Its turn lands 1.5 mm short of a crease it lands on.
  const crease = line([0, 0.65], [1, 0.65]);
  const lines = [...SQUARE_EDGES, crease];
  const lands: [PicturePoint, PicturePoint] = [
    [0.73, 0.4],
    [0.73, 0.8],
  ];
  const across = () => arrow('fold-unfold-arrow', [0.3, 0.6], [0.7, 0.6], -ARROW_BEND);
  const foldLine: [PicturePoint, PicturePoint] = [
    [0.5, 0],
    [0.5, 1],
  ];

  it('slides the whole arrow along its fold line, its bow and its turn kept, until its head is clear', () => {
    const laid = across();
    expect(nearest(laid, [crease])).toBeLessThan(FRAME_CLEAR);
    const [moved] = clearedReturns([laid], [unfoldOf(laid, foldLine, lands)], pictureOf(lines));
    expectClear(moved!, lines);
    // Slid along its fold line, toward its bow, no farther than 4 mm: tail and turn alike.
    const by = minus(moved!.from, laid.from);
    expect(minus(moved!.to, laid.to)).toEqual(by);
    expect(Math.abs(by[0])).toBeLessThan(1e-12);
    expect(by[1]).toBeGreaterThan(0);
    expect(by[1]).toBeLessThanOrEqual(mm(4) + 1e-12);
    // Its bow and its turn's 1.5 mm short of the crease it lands on, as they were.
    expect(moved!.bend).toBe(laid.bend);
    expect(lands[0][0] - moved!.to[0]).toBeCloseTo(lands[0][0] - laid.to[0], 12);
  });

  it('never slides an arrow to lay its arc along a line, as rule 9 moves none', () => {
    const laid = across();
    const unfolds = [unfoldOf(laid, foldLine, lands)];
    // A crease just under the return's head: the least slide that clears it goes toward the bow, by over 1.5 mm.
    const near = [...SQUARE_EDGES, line([0, 0.67], [1, 0.67])];
    const [slid] = clearedReturns([laid], unfolds, pictureOf(near));
    const bottom = (each: KnownDiagramAnnotation) => arrowApex(each.from, each.to, each.bend!)[1];
    expect(bottom(slid!) - bottom(laid)).toBeGreaterThan(mm(1.5));
    // A crease where that slide would lay the bottom of the arc, well clear of its head.
    const under = line([0.42, bottom(slid!)], [0.58, bottom(slid!)]);
    const [kept] = clearedReturns([laid], unfolds, pictureOf([...near, under]));
    expect(kept).not.toEqual(slid);
    expect(Math.abs(bottom(kept!) - under.a[1])).toBeGreaterThan(mm(1));
  });

  it('never slides an arrow to lay its return along a line', () => {
    const laid = across();
    const unfolds = [unfoldOf(laid, foldLine, lands)];
    const near = [...SQUARE_EDGES, line([0, 0.67], [1, 0.67])];
    const [slid] = clearedReturns([laid], unfolds, pictureOf(near));
    // A crease on the chord of a stretch of that slide's return, some 6 mm of it: within half a millimetre of it
    // there, and over a millimetre from the return where it was laid.
    const stretch = (each: KnownDiagramAnnotation) => returnPoints(each).slice(14, 27);
    const off = (points: readonly PicturePoint[], { a, b }: PictureLine) =>
      points.map((p) => toSegment(p, a, b));
    const slidStretch = stretch(slid!);
    const over = line(slidStretch[0]!, slidStretch[slidStretch.length - 1]!);
    expect(Math.max(...off(slidStretch, over))).toBeLessThan(mm(0.5));
    expect(Math.min(...off(returnPoints(laid), over))).toBeGreaterThan(mm(1));
    const [kept] = clearedReturns([laid], unfolds, pictureOf([...near, over]));
    expect(kept).not.toEqual(slid);
    expect(Math.max(...off(stretch(kept!), over))).toBeGreaterThan(mm(1));
  });

  it('never moves an arrow to bring its return head within 1 mm of another arrow', () => {
    const laid = across();
    const unfolds = [unfoldOf(laid, foldLine, lands)];
    const [slid] = clearedReturns([laid], unfolds, pictureOf(lines));
    // Another arrow, straight, 0.6 mm under the head where the least move takes it: 1.6 mm under it as laid.
    const under = Math.max(...drawnHead(slid!).corners.map(([, v]) => v)) + mm(0.6);
    const other = mark('valley-arrow', [0.2, under], [0.45, under], { bend: 0 });
    const shaft = line(other.from, other.to);
    const off = (each: KnownDiagramAnnotation) => gap(drawnHead(each).corners, shaft);
    expect(off(slid!)).toBeLessThan(mm(1));
    expect(off(laid)).toBeGreaterThan(mm(1));
    const [kept] = clearedReturns([laid, other], unfolds, pictureOf(lines));
    expect(kept).not.toEqual(slid);
    expect(off(kept!)).toBeGreaterThan(mm(1));
  });

  it('leaves an arrow the frame finds clear, though a 30 mm page would draw its head over a crease', () => {
    const laid = across();
    const unfolds = [unfoldOf(laid, foldLine, lands)];
    const under = (y: number) => [...SQUARE_EDGES, line([0, y], [1, y])];
    // A crease 2.4 mm under the head as the frame draws it, under the head a 30 mm page draws: it stays.
    expect(nearest(laid, under(0.76))).toBeGreaterThan(FRAME_CLEAR);
    expect(nearest(laid, under(0.76), SMALL)).toBeLessThan(SMALL_CLEAR);
    expect(clearedReturns([laid], unfolds, pictureOf(under(0.76)))).toEqual([laid]);
    // The same crease nearer, where the frame finds the head on it: it moves.
    expect(nearest(laid, under(0.72))).toBeLessThan(FRAME_CLEAR);
    expect(clearedReturns([laid], unfolds, pictureOf(under(0.72)))).not.toEqual([laid]);
  });

  it('leaves an arrow as it is where any move that clears it would leave it too short to draw', () => {
    const laid = across();
    const [kept] = clearedReturns(
      [laid],
      [unfoldOf(laid, foldLine, lands)],
      pictureOf(lines),
      [],
      () => false
    );
    expect(kept).toEqual(laid);
  });

  /** The circles a step draws on the points it names. */
  const circlesOn = (...points: readonly PicturePoint[]) =>
    points.map((at) => mark('circle', at, at));

  it('never moves an end off a circled point, which the arrow joins', () => {
    // The square's bottom-left corner folded to its middle and back, bowed up over the left edge, its mirror image
    // beside it: each return comes back outside its edge, its head beside its corner, under 1.5 mm from that edge.
    const left = arrow('fold-unfold-arrow', [0, 1], [0.5, 0.5], ARROW_BEND);
    const right = arrow('fold-unfold-arrow', [1, 1], [0.5, 0.5], -ARROW_BEND);
    const unfolds = [
      unfoldOf(left, [
        [0, 0.5],
        [0.5, 1],
      ]),
      unfoldOf(right, [
        [1, 0.5],
        [0.5, 1],
      ]),
    ];
    const laid = (...circles: readonly PicturePoint[]) =>
      clearedReturns([left, right, ...circlesOn(...circles)], unfolds, pictureOf(SQUARE_EDGES), [
        [left.id, right.id],
      ]).slice(0, 2);
    expect(nearest(left, SQUARE_EDGES)).toBeLessThan(FRAME_CLEAR);
    // Uncircled, the two are shortened from their corners till those heads are clear.
    for (const [k, moved] of laid().entries()) {
      expectClear(moved, SQUARE_EDGES);
      expect(distance(moved.from, [left, right][k]!.from)).toBeGreaterThan(mm(1));
    }
    // Circled, each starts on its corner's circle and turns on the middle's.
    for (const [k, kept] of laid(left.from, right.from, left.to).entries()) {
      expect(kept.from).toEqual([left, right][k]!.from);
      expect(kept.to).toEqual([left, right][k]!.to);
    }
  });

  it('never slides an arrow whose turn alone is circled', () => {
    const laid = across();
    const unfolds = [unfoldOf(laid, foldLine, lands)];
    const [slid] = clearedReturns([laid], unfolds, pictureOf(lines));
    expect(slid!.to).not.toEqual(laid.to);
    const [kept] = clearedReturns([laid, ...circlesOn(laid.to)], unfolds, pictureOf(lines));
    expect(kept!.to).toEqual(laid.to);
  });

  it('sets an arrow in from a point circled on an edge, inside its ring, only till its head is seen clear of the edge', () => {
    // The middle of the square's bottom edge folded to the square's middle and back: level with that tail, its
    // return's head is on the edge.
    const laid = arrow('fold-unfold-arrow', [0.5, 1], [0.5, 0.5], ARROW_BEND);
    expect(nearest(laid, SQUARE_EDGES)).toBeLessThan(DRAWN);
    const setIn = (...circles: readonly PicturePoint[]) => {
      const [each] = clearedReturns(
        [laid, ...circlesOn(...circles)],
        [
          unfoldOf(laid, [
            [0, 0.75],
            [1, 0.75],
          ]),
        ],
        pictureOf(SQUARE_EDGES)
      );
      expect(each).toEqual({ ...laid, from: [expect.closeTo(0.5, 12), each!.from[1]] });
      return each!;
    };
    // Uncircled, as far as any head keeps from a line.
    expectClear(setIn(), SQUARE_EDGES);
    // Circled, by 0.5 mm as each page prints it, and no farther in than that takes: well inside the ring, 1 mm in
    // radius, which the stroke starts on.
    const held = setIn(laid.from, laid.to);
    for (const print of [1, SMALL]) {
      const { off } = drawnHead(held, print);
      expect(nearest(held, SQUARE_EDGES, print)).toBeGreaterThan(mm(0.5) / print - off);
    }
    expect(distance(held.from, laid.from)).toBeLessThan(mm(0.9));
  });

  it('leaves an arrow on its circled point where no move inside the ring clears its head', () => {
    const laid = across();
    const [tip] = drawnHead(laid).corners;
    for (const under of [
      // A crease along the arrow through its head, which only a slide takes it off.
      line([0, tip![1]], [1, tip![1]]),
      // One across it 0.8 mm in from its point, which its head clears farther in than the ring.
      line([laid.from[0] + mm(0.8), 0], [laid.from[0] + mm(0.8), 1]),
    ]) {
      const unfolds = [unfoldOf(laid, foldLine, lands)];
      const picture = pictureOf([...SQUARE_EDGES, under]);
      const [moved] = clearedReturns([laid], unfolds, picture);
      expect(distance(moved!.from, laid.from)).toBeGreaterThan(mm(1));
      expect(clearedReturns([laid, ...circlesOn(laid.from)], unfolds, picture)[0]).toEqual(laid);
    }
  });

  it('moves a mirrored pair as mirror images, though only one of them is near a line', () => {
    // Mirrored across the square's middle; the crease is under the left one alone.
    const left = arrow('fold-unfold-arrow', [0.1, 0.6], [0.4, 0.6], -ARROW_BEND);
    const right = arrow('fold-unfold-arrow', [0.9, 0.6], [0.6, 0.6], ARROW_BEND);
    const halfCrease = line([0, 0.65], [0.45, 0.65]);
    const pairLines = [...SQUARE_EDGES, halfCrease];
    expect(nearest(left, [halfCrease])).toBeLessThan(FRAME_CLEAR);
    expect(nearest(right, pairLines)).toBeGreaterThanOrEqual(FRAME_CLEAR);
    const [a, b] = clearedReturns(
      [left, right],
      [
        unfoldOf(left, [
          [0.25, 0],
          [0.25, 1],
        ]),
        unfoldOf(right, [
          [0.75, 0],
          [0.75, 1],
        ]),
      ],
      pictureOf(pairLines),
      [[left.id, right.id]]
    );
    expectClear(a!, pairLines);
    expectClear(b!, pairLines);
    const mirror = ([u, v]: PicturePoint): PicturePoint => [1 - u, v];
    expect(distance(a!.from, left.from)).toBeGreaterThan(0);
    expect(distance(mirror(a!.from), b!.from)).toBeLessThan(1e-12);
    expect(distance(mirror(a!.to), b!.to)).toBeLessThan(1e-12);
    expect(b!.bend).toBe(-a!.bend!);
  });

  it('moves a turn of four as one, each its own way, so they stay turned copies', () => {
    // A pinwheel of four, each from 1 mm inside an edge; only the left edge is a line, by the first one's head.
    const first = arrow('fold-unfold-arrow', [0.02, 0.3], [0.42, 0.3], ARROW_BEND);
    const firstFold: [PicturePoint, PicturePoint] = [
      [0.22, 0],
      [0.22, 1],
    ];
    const turns = [first];
    const folds = [firstFold];
    for (let k = 1; k < 4; k += 1) {
      const last = turns[k - 1]!;
      turns.push(arrow('fold-unfold-arrow', quarter(last.from), quarter(last.to), ARROW_BEND));
      const [a, b] = folds[k - 1]!;
      folds.push([quarter(a), quarter(b)]);
    }
    const left = [SQUARE_EDGES[3]!];
    expect(nearest(first, left)).toBeLessThan(FRAME_CLEAR);
    const moved = clearedReturns(
      turns,
      turns.map((each, k) => unfoldOf(each, folds[k]!)),
      pictureOf(left)
    );
    expectClear(moved[0]!, left);
    // Each tail on in along its arrow by the same, toward a head that stays.
    const by = distance(moved[0]!.from, first.from);
    expect(by).toBeGreaterThan(0);
    for (const [k, each] of moved.entries()) {
      expect(each.to).toEqual(turns[k]!.to);
      expect(distance(each.from, turns[k]!.from)).toBeCloseTo(by, 12);
      if (k > 0) {
        expect(distance(quarter(moved[k - 1]!.from), each.from)).toBeLessThan(1e-12);
        expect(distance(quarter(moved[k - 1]!.to), each.to)).toBeLessThan(1e-12);
      }
    }
  });

  it('turns a return that runs along an edge to the arrow’s other side', () => {
    // Down beside the left edge, bowing toward it: its return runs along the edge, 1 mm outside it.
    const beside = arrow('fold-unfold-arrow', [0.1, 0.3], [0.1, 0.7], -ARROW_BEND);
    const [turned] = clearedReturns(
      [beside],
      [
        unfoldOf(beside, [
          [0, 0.5],
          [1, 0.5],
        ]),
      ],
      pictureOf(SQUARE_EDGES)
    );
    expect(turned!.bend).toBe(ARROW_BEND);
    expect(turned!.from).toEqual(beside.from);
    expect(turned!.to).toEqual(beside.to);
    expectClear(turned!, SQUARE_EDGES);
    // Turned, its return runs along no edge: drawn as usual.
    expect(turned!.tightReturn).toBeUndefined();
  });

  /** The same arrow, its return drawn as usual. */
  function usualOf(each: KnownDiagramAnnotation): KnownDiagramAnnotation {
    const usual = { ...each };
    delete usual.tightReturn;
    return usual;
  }

  /** How far the return the frame draws runs within 1 mm and 10° of one of `edges`, at most. */
  const runAlong = (each: KnownDiagramAnnotation, edges: readonly PictureLine[]) =>
    runAlongPoints(returnPoints(each, 400), edges);

  /** How far a line through `points` runs within `near` (1 mm) and 10° of one of `edges`, at most. */
  function runAlongPoints(
    points: readonly PicturePoint[],
    edges: readonly PictureLine[],
    near = mm(1)
  ): number {
    let [run, longest] = [0, 0];
    for (let k = 1; k < points.length; k += 1) {
      const [p, q] = [points[k - 1]!, points[k]!];
      const middle: PicturePoint = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const along = edges.some(({ a, b }) => {
        const way = Math.abs(
          ((q[0] - p[0]) * (b[0] - a[0]) + (q[1] - p[1]) * (b[1] - a[1])) /
            (distance(p, q) * distance(a, b))
        );
        return toSegment(middle, a, b) <= near && way >= Math.cos((10 * Math.PI) / 180);
      });
      run = along ? run + distance(p, q) : 0;
      longest = Math.max(longest, run);
    }
    return longest;
  }

  /**
   * How far a line through `points`, drawn for a page printing the picture at
   * `print` of the frame, runs along one of `edges` as that page prints it, in
   * the frame's units: within 1 mm and 10° of it there, for more than 3 mm there.
   */
  function printedRun(
    points: readonly PicturePoint[],
    edges: readonly PictureLine[],
    print: number
  ): number {
    const run = runAlongPoints(points, edges, mm(1) / print) * print;
    return run > mm(3) ? run : 0;
  }

  /** A strip of paper `width` wide (22 mm), its left edge at `left`, and whether a point is on it. */
  const strip = (left: number, width = 0.44) => ({
    edges: [
      line([left, 0], [left + width, 0], true),
      line([left + width, 0], [left + width, 1], true),
      line([left + width, 1], [left, 1], true),
      line([left, 1], [left, 0], true),
    ],
    on: ([u, v]: PicturePoint) => u >= left && u <= left + width && v >= 0 && v <= 1,
  });
  /** A 40 mm arrow down the middle of a strip `width` wide, bowing `bend`, and its fold across the strip. */
  const downStrip = (left: number, bend: number, width = 0.44) => {
    const middle = left + width / 2;
    const down = arrow('fold-unfold-arrow', [middle, 0.1], [middle, 0.9], bend);
    const fold: [PicturePoint, PicturePoint] = [
      [left, 0.5],
      [left + width, 0.5],
    ];
    return { down, unfold: unfoldOf(down, fold) };
  };

  it('draws a return beside its arrow where it runs along an edge on either side', () => {
    // Its return runs within 1 mm of the edge it bows toward on pages printing it at 60% to the frame; turned, of
    // the other. Drawn beside its arrow, it runs along neither on any page.
    const { edges, on } = strip(0);
    const { down, unfold } = downStrip(0, -ARROW_BEND);
    expect(runAlong(down, edges)).toBeGreaterThan(mm(3));
    const [laid] = clearedReturns([down], [unfold], pictureOf(edges, on));
    expect(laid!.tightReturn).toBe(true);
    // Placed as it was; only its return is drawn nearer it, along the edge less, its head as clear.
    expect(usualOf(laid!)).toEqual(down);
    expect(runAlong(laid!, edges)).toBeLessThan(runAlong(down, edges));
    for (const print of [1, SMALL]) {
      expect(nearest(laid!, edges, print)).toBeGreaterThanOrEqual(
        Math.min(nearest(down, edges, print), print === 1 ? FRAME_CLEAR : SMALL_CLEAR) -
          drawnHead(laid!, print).off
      );
    }
  });

  it('draws a mirrored pair’s returns beside them together, so they stay mirror images', () => {
    // Two strips, mirrored across the square's middle, an arrow down each bowing out.
    const [left, right] = [strip(0), strip(0.56)];
    const [a, b] = [downStrip(0, -ARROW_BEND), downStrip(0.56, ARROW_BEND)];
    const [one, other] = clearedReturns(
      [a.down, b.down],
      [a.unfold, b.unfold],
      pictureOf([...left.edges, ...right.edges], (p) => left.on(p) || right.on(p)),
      [[a.down.id, b.down.id]]
    );
    expect(one!.tightReturn).toBe(true);
    expect(other!.tightReturn).toBe(true);
    expect(usualOf(one!)).toEqual(a.down);
    expect(usualOf(other!)).toEqual(b.down);
  });

  describe('an arrow that starts on a circle, its return along an edge', () => {
    // The square's bottom corners folded to the ones across and back: each return leaves its turn along the top edge.
    const corners: readonly PicturePoint[] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    const pair = [
      arrow('fold-unfold-arrow', [0, 1], [1, 0], ARROW_BEND),
      arrow('fold-unfold-arrow', [1, 1], [0, 0], -ARROW_BEND),
    ];
    const unfolds = [
      unfoldOf(pair[0]!, [corners[0]!, corners[2]!]),
      unfoldOf(pair[1]!, [corners[1]!, corners[3]!]),
    ];
    const laid = (
      circles: readonly PicturePoint[],
      shown: readonly PictureLine[],
      drawable?: () => boolean
    ) =>
      clearedReturns(
        [...pair, ...circlesOn(...circles)],
        unfolds,
        pictureOf(shown),
        [[pair[0]!.id, pair[1]!.id]],
        drawable
      ).slice(0, 2);

    it('draws its return beside it rather than along an edge, its head a gap a reader sees from it', () => {
      for (const [k, each] of laid(corners, SQUARE_EDGES).entries()) {
        expect(runAlong(pair[k]!, SQUARE_EDGES)).toBeGreaterThan(mm(3));
        expect(each.tightReturn).toBe(true);
        expect(usualOf(each)).toEqual(pair[k]);
        expect(runAlong(each, SQUARE_EDGES)).toBe(0);
        // Nearer the edge than a head that could be moved, by 0.5 mm or more as each page prints it.
        expect(nearest(each, SQUARE_EDGES)).toBeLessThan(FRAME_CLEAR);
        for (const print of [1, SMALL])
          expect(nearest(each, SQUARE_EDGES, print)).toBeGreaterThanOrEqual(mm(0.5) / print);
      }
    });

    it('leaves its return as drawn where beside it its head would come nearer a line than that', () => {
      // A lower layer's edge 0.5 mm outside the paper's on each side, which the heads as drawn keep 0.9 mm from.
      const layer = [-mm(0.5), 1 + mm(0.5)].map((x): PictureLine => ({
        a: [x, 0.8],
        b: [x, 1],
        edge: true,
      }));
      for (const [k, each] of laid(corners, [...SQUARE_EDGES, ...layer]).entries()) {
        expect(nearest(each, layer)).toBeGreaterThan(mm(0.5));
        expect(nearest({ ...each, tightReturn: true }, layer)).toBeLessThan(mm(0.5));
        expect(each).toEqual(pair[k]);
      }
    });

    it('leaves its return as drawn where beside it it would run along an edge still, if less far', () => {
      // A regular pentagon's corner folded to one across from it and back, bowed round the corner between them.
      const ring = [0, 1, 2, 3, 4].map((k): PicturePoint => {
        const [turn, radius] = [(k * 2 * Math.PI) / 5, 0.5 / Math.sin((2 * Math.PI) / 5)];
        return [0.5 + radius * Math.sin(turn), radius * (1 - Math.cos(turn))];
      });
      const edges = ring.map((a, k) => line(a, ring[(k + 1) % 5]!, true));
      const across = arrow('fold-unfold-arrow', ring[3]!, ring[1]!, -ARROW_BEND);
      const beside: KnownDiagramAnnotation = { ...across, tightReturn: true };
      expect(runAlong(beside, edges)).toBeGreaterThan(mm(3));
      expect(runAlong(beside, edges)).toBeLessThan(runAlong(across, edges));
      expect(nearest(beside, edges)).toBeLessThan(FRAME_CLEAR);
      const [each] = clearedReturns(
        [across, ...circlesOn(ring[3]!, ring[1]!)],
        [unfoldOf(across, [ring[2]!, [ring[0]![0] / 2, ring[4]![1] / 2]])],
        pictureOf(edges)
      );
      expect(each).toEqual(across);
    });

    it('leaves the return of one no circle holds as drawn where beside it its head would come nearer', () => {
      // Every move too short to draw: it stays where it is too, but on no point it must.
      expect(laid([], SQUARE_EDGES, () => false)).toEqual(pair);
    });
  });

  it('leaves a return as drawn where beside its arrow it would run along an edge on another page', () => {
    // An 18 mm strip: as drawn, its return runs along the edge it bows toward on a page printing it at 1.2 of the
    // frame; drawn beside its arrow, it would on one at 70%, where it now runs clear.
    const { edges, on } = strip(0, 0.36);
    const { down, unfold } = downStrip(0, -ARROW_BEND, 0.36);
    const along = (each: KnownDiagramAnnotation, print: number) =>
      printedRun(returnPoints(each, 400, print), edges, print);
    expect(along(down, 1.2)).toBeGreaterThan(mm(3));
    expect(along({ ...down, tightReturn: true }, 0.7)).toBeGreaterThan(along(down, 0.7));
    const [kept] = clearedReturns([down], [unfold], pictureOf(edges, on));
    expect(kept!.tightReturn).toBeUndefined();
  });

  /**
   * Points along the return a page printing its picture at `print` of the
   * frame draws on a looped fold-and-unfold arrow, from its turn to its head's tip.
   */
  function loopReturnPoints(each: KnownDiagramAnnotation, print = 1): PicturePoint[] {
    const compiled = compiledAnnotation(each);
    if (compiled?.kind !== 'mark' || compiled.primitive.kind !== 'path-arrow') {
      throw new Error(`draws no loop: ${each.kind}`);
    }
    const project = createOverlayProjector(
      { origin: [0, 0], ex: [1, 0], ey: [0, -1] },
      INK_UNITS / print
    );
    const [back] = pathArrowBack(compiled.primitive, project) ?? [];
    if (!back) throw new Error('draws no return');
    return Array.from({ length: 401 }, (_, k): PicturePoint => {
      const t = k / 400;
      const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
      const [x, y] = [0, 1].map((i) => back.reduce((sum, p, n) => sum + w[n]! * p[i]!, 0));
      return [x!, -y!];
    });
  }

  /** A 27.5 mm looped arrow down the square, `gap` inside its right edge, its return bowing out toward it. */
  function loopBeside(gap: number): KnownDiagramAnnotation {
    const loopOf = (bend: number) =>
      mark('fold-unfold-arrow', [1 - mm(gap), 0.2], [1 - mm(gap), 0.75], {
        bend,
        hook: true,
        constantHead: true,
      });
    const farthest = (each: KnownDiagramAnnotation) =>
      Math.max(...loopReturnPoints(each).map(([u]) => u));
    return [loopOf(ARROW_BEND), loopOf(-ARROW_BEND)].sort((a, b) => farthest(b) - farthest(a))[0]!;
  }

  /** How far a looped arrow's return runs along the square's right edge as a page printing at `print` prints it. */
  const loopAlong = (each: KnownDiagramAnnotation, print: number) =>
    printedRun(loopReturnPoints(each, print), [SQUARE_EDGES[1]!], print);

  /** A looped arrow as rule 12 lays it, folding across the square's middle. */
  const laidLoop = (loop: KnownDiagramAnnotation) =>
    clearedReturns(
      [loop],
      [
        unfoldOf(loop, [
          [0, 0.475],
          [1, 0.475],
        ]),
      ],
      pictureOf(SQUARE_EDGES)
    )[0]!;

  it('draws a looped arrow’s return beside its loop where it would run along an edge', () => {
    // 9 mm inside the right edge: on a page printing it at 70%, its return, its head 5.6 mm out beside the tail
    // there, bows on out along the edge.
    const loop = loopBeside(9);
    expect(loopAlong(loop, 0.7)).toBeGreaterThan(mm(3));
    const laid = laidLoop(loop);
    expect(laid.tightReturn).toBe(true);
    // Its loop where it was, its head's tip too; its return nearer it: along the edge less, and on no page farther.
    expect(usualOf(laid)).toEqual(loop);
    for (const print of [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2]) {
      const [before, after] = [loopReturnPoints(loop, print), loopReturnPoints(laid, print)];
      expect(distance(before.at(-1)!, after.at(-1)!)).toBeLessThan(1e-12);
      expect(loopAlong(laid, print)).toBeLessThanOrEqual(loopAlong(loop, print));
    }
    expect(loopAlong(laid, 0.7)).toBeLessThan(loopAlong(loop, 0.7));
  });

  it('leaves a looped arrow’s return as drawn where beside its loop it would run along the edge on another page', () => {
    // 7 mm inside: its return runs along the edge as the frame draws it; drawn beside its loop, it would on a page
    // at 70%, where it now runs clear.
    const loop = loopBeside(7);
    expect(loopAlong(loop, 1)).toBeGreaterThan(mm(3));
    expect(loopAlong({ ...loop, tightReturn: true }, 0.7)).toBeGreaterThan(loopAlong(loop, 0.7));
    expect(laidLoop(loop).tightReturn).toBeUndefined();
  });

  it('leaves a return as drawn where it runs along no edge', () => {
    const [kept] = clearedReturns(
      [across()],
      [unfoldOf(across(), foldLine, lands)],
      pictureOf(lines)
    );
    expect(kept!.tightReturn).toBeUndefined();
  });
});

describe('a fold-and-unfold arrow laid on the side its return’s head keeps clear (rule 2)', () => {
  // A mirrored pair folding up across y = 0.7, tails 13.7 mm apart. Bowed in, their returns end toward each other:
  // 3.6 mm apart as the frame draws them, on each other as a 30 mm page does.
  const fold = mark('valley-line', [0, 0.7], [1, 0.7]);
  const pair = (inward: boolean) => {
    const out = inward ? -ARROW_BEND : ARROW_BEND;
    return [
      arrow('fold-unfold-arrow', [0.363, 0.8], [0.363, 0.6], out),
      arrow('fold-unfold-arrow', [0.637, 0.8], [0.637, 0.6], -out),
    ] as const;
  };
  const headsOverlap = (a: KnownDiagramAnnotation, b: KnownDiagramAnnotation, print: number) => {
    const xs = (each: KnownDiagramAnnotation) => drawnHead(each, print).corners.map(([u]) => u);
    return Math.max(...xs(a)) >= Math.min(...xs(b));
  };
  const laidPair = (inward: boolean, lines: readonly PictureLine[]) => {
    const [left, right] = pair(inward);
    const [, a, b] = laidFoldArrows(
      [fold, left, right],
      [{ index: 1 }, { index: 2 }],
      pictureOf(lines)
    );
    return [a!, b!] as const;
  };

  it('never turns a pair to bow in where their return heads would meet on a small page', () => {
    const [inLeft, inRight] = pair(true);
    expect(headsOverlap(inLeft, inRight, 1)).toBe(false);
    expect(headsOverlap(inLeft, inRight, SMALL)).toBe(true);
    // Creases through the heads as laid, bowed out: bowed in, their heads would be clear on the frame.
    const creases = [line([0.28, 0.65], [0.28, 0.85]), line([0.72, 0.65], [0.72, 0.85])];
    const [outLeft] = pair(false);
    expect(nearest(outLeft, creases)).toBeLessThan(FRAME_CLEAR);
    expect(nearest(inLeft, creases)).toBeGreaterThanOrEqual(FRAME_CLEAR);
    const [a, b] = laidPair(false, [...SQUARE_EDGES, ...creases]);
    expect(a.bend).toBe(ARROW_BEND);
    expect(b.bend).toBe(-ARROW_BEND);
  });

  it('leaves a pair laid bowing in where their return heads meet on a small page', () => {
    const [a, b] = laidPair(true, SQUARE_EDGES);
    expect(a.bend).toBe(-ARROW_BEND);
    expect(b.bend).toBe(ARROW_BEND);
  });

  it('bows away from the edge its return would end on, where an arrow running sideways bows down', () => {
    // 3.5 mm over the bottom edge: bowed down, its return would come back onto that edge.
    const down = mark('valley-line', [0.5, 0], [0.5, 1]);
    const low = arrow('fold-unfold-arrow', [0.3, 0.93], [0.7, 0.93], -ARROW_BEND);
    const [, laid] = laidFoldArrows([down, low], [{ index: 1 }], pictureOf(SQUARE_EDGES));
    expect(arrowApex(laid!.from, laid!.to, laid!.bend!)[1]).toBeLessThan(0.93);
  });
});

describe('a head kept off the lines (rule 11)', () => {
  /** A valley arrow across a fold line at x = `foldAt`, laid alone with the step's fold line on the square. */
  const laidAcross = (
    from: PicturePoint,
    to: PicturePoint,
    foldAt: number,
    lines: readonly PictureLine[],
    onPaper?: (point: PicturePoint) => boolean
  ) => {
    const fold = mark('valley-line', [foldAt, 0], [foldAt, 1]);
    const valley = arrow('valley-arrow', from, to, -ARROW_BEND);
    const [, laid] = laidFoldArrows([fold, valley], [{ index: 1 }], pictureOf(lines, onPaper));
    return { valley, laid: laid! };
  };

  it('moves a head 0.5 mm short of a crease back until it is clear on a small page too', () => {
    const crease = line([0.61, 0], [0.61, 1]);
    const lines = [...SQUARE_EDGES, crease];
    const { valley, laid } = laidAcross([0.2, 0.5], [0.6, 0.5], 0.4, lines);
    expect(nearest(valley, [crease])).toBeLessThan(FRAME_CLEAR);
    expectClear(laid, lines);
    // Not across the crease, and no farther than 2.5 mm as the small page prints it.
    expect(laid.to[0]).toBeLessThan(0.61);
    expect(distance(laid.to, valley.to)).toBeLessThanOrEqual(mm(2.5) / SMALL + 1e-12);
  });

  it('leaves a head the frame finds clear, though a small page would draw it over a crease', () => {
    const valley = arrow('valley-arrow', [0.2, 0.5], [0.6, 0.5], -ARROW_BEND);
    // A crease across the shaft, 1.6 mm behind the head as the frame draws it.
    const behind = Math.min(...drawnHead(valley).corners.map(([u]) => u)) - mm(1.6);
    const crease = line([behind, 0], [behind, 1]);
    expect(nearest(valley, [crease], SMALL)).toBeLessThan(SMALL_CLEAR);
    const { laid } = laidAcross(valley.from, valley.to, 0.4, [...SQUARE_EDGES, crease]);
    expect(laid.to).toEqual(valley.to);
  });

  it('never moves a head onto its own fold line: one that would have to stays', () => {
    // A flap's edge 0.5 mm past the head: clearing it takes the head back by 1 mm.
    const flapEdge = line([0.51, 0], [0.51, 1], true);
    const lines = [...SQUARE_EDGES, flapEdge];
    // With its fold line well behind it, the head goes back off the edge.
    const far = laidAcross([0.3, 0.5], [0.5, 0.5], 0.35, lines);
    expect(nearest(far.valley, [flapEdge])).toBeLessThan(FRAME_CLEAR);
    expectClear(far.laid, lines);
    // With its fold line just behind its barbs, going back would lay it on that line, where it would read as stopping
    // at the fold: it stays.
    const near = laidAcross([0.3, 0.5], [0.5, 0.5], 0.43, lines);
    expect(near.laid.to).toEqual(near.valley.to);
  });

  it('leaves out an arrow whose head has no room but on its own fold line', () => {
    // A narrow strip, between creases 3.2 mm either side, folded up: a layer's edge lies 0.4 mm past the head, and
    // the strip's fold line just behind its barbs.
    const layerEdge = line([0, 0.68], [1, 0.68], true);
    const sides = [line([0.436, 0], [0.436, 1]), line([0.564, 0], [0.564, 1])];
    const lines = [...SQUARE_EDGES, layerEdge, ...sides];
    const fold = mark('valley-line', [0, 0.755], [1, 0.755]);
    const valley = arrow('valley-arrow', [0.5, 0.78], [0.5, 0.688], -ARROW_BEND);
    const longEnough = (each: KnownDiagramAnnotation) => distance(each.from, each.to) >= mm(4.22);
    const laid = (drawable: (each: KnownDiagramAnnotation) => boolean) =>
      laidFoldArrows([fold, valley], [{ index: 1 }], pictureOf(lines), [], drawable)[1]!;
    expect(nearest(valley, [layerEdge])).toBeLessThan(FRAME_CLEAR);
    // An arrow still long enough to draw wherever its head went stays: on its fold line it would read as stopping there.
    expect(laid(() => true).to).toEqual(valley.to);
    // This one, back off the edge onto its fold line, is too short to draw: it is left out, its line saying the fold.
    const moved = laid(longEnough);
    expect(longEnough(valley)).toBe(true);
    expect(longEnough(moved)).toBe(false);
    expect(nearest(moved, [layerEdge])).toBeGreaterThanOrEqual(FRAME_CLEAR - drawnHead(moved).off);
  });

  it('takes a head off the paper toward an arrow that comes from off it, to stop short outside', () => {
    // The paper is the middle of the frame; the arrow comes down from above it to land 1 mm inside its top edge.
    const inside = ([u, v]: PicturePoint) => u >= 0.2 && u <= 0.8 && v >= 0.2 && v <= 0.8;
    const edges = [
      line([0.2, 0.2], [0.8, 0.2], true),
      line([0.8, 0.2], [0.8, 0.8], true),
      line([0.8, 0.8], [0.2, 0.8], true),
      line([0.2, 0.8], [0.2, 0.2], true),
    ];
    const fold = mark('valley-line', [0, 0.5], [1, 0.5]);
    const valley = arrow('valley-arrow', [0.5, 0.05], [0.5, 0.22], -ARROW_BEND);
    expect(nearest(valley, edges)).toBe(0);
    const [, laid] = laidFoldArrows([fold, valley], [{ index: 1 }], pictureOf(edges, inside));
    expect(inside(laid!.to)).toBe(false);
    expect(laid!.to[1]).toBeLessThan(0.2);
    expectClear(laid!, edges);
  });

  it('never takes a head off the paper it lands on where the paper ends farther off than its clearance (round 7)', () => {
    // The paper is the lower middle of the frame; the arrow comes down from above it to land on a layer's edge 2.5 mm
    // inside the paper's top edge. Back along its arrow, 4 mm off the paper, it would clear both, but no longer show
    // where it lands; nothing on the paper clears it, so it stays where it was.
    const inside = ([u, v]: PicturePoint) => u >= 0.2 && u <= 0.8 && v >= 0.4 && v <= 0.8;
    const edges = [
      line([0.2, 0.4], [0.8, 0.4], true),
      line([0.8, 0.4], [0.8, 0.8], true),
      line([0.8, 0.8], [0.2, 0.8], true),
      line([0.2, 0.8], [0.2, 0.4], true),
    ];
    const layer = line([0.2, 0.45], [0.8, 0.45], true);
    const fold = mark('valley-line', [0, 0.6], [1, 0.6]);
    const valley = arrow('valley-arrow', [0.5, 0.05], [0.5, 0.45], -ARROW_BEND);
    expect(nearest(valley, [layer])).toBe(0);
    const [, laid] = laidFoldArrows(
      [fold, valley],
      [{ index: 1 }],
      pictureOf([...edges, layer], inside)
    );
    expect(laid!.to).toEqual(valley.to);
  });

  it('never pulls a head back across an edge it does not land by, onto other paper (round 7)', () => {
    // Two layers meeting at x = 0.56; the arrow runs right across that edge to land 2 mm past it, 0.25 mm short of a
    // crease. Only back on the other layer would it clear both: it stays where it was.
    const meet = line([0.56, 0], [0.56, 1], true);
    const crease = line([0.605, 0], [0.605, 1]);
    const lines = [...SQUARE_EDGES, meet, crease];
    const { valley, laid } = laidAcross([0.2, 0.5], [0.6, 0.5], 0.4, lines);
    expect(nearest(valley, [crease])).toBeLessThan(FRAME_CLEAR);
    expect(laid.to).toEqual(valley.to);
    // The same edge within 1.5 mm of its tip is one it lands by: it moves back across it, to stop short of it.
    const by = line([0.575, 0], [0.575, 1], true);
    const near = laidAcross([0.2, 0.5], [0.6, 0.5], 0.4, [...SQUARE_EDGES, by, crease]);
    expect(near.laid.to[0]).toBeLessThan(0.575);
    expectClear(near.laid, [by, crease]);
  });

  it('moves a turn’s heads as one, each turned with its copy', () => {
    // A pinwheel of four; a crease 0.5 mm past the first one's head alone.
    const first = arrow('valley-arrow', [0.3, 0.2], [0.7, 0.2], -ARROW_BEND);
    const turns = [first];
    for (let k = 1; k < 4; k += 1) {
      const last = turns[k - 1]!;
      turns.push(arrow('valley-arrow', quarter(last.from), quarter(last.to), -ARROW_BEND));
    }
    const crease = line([0.71, 0.05], [0.71, 0.35]);
    const lines = [...SQUARE_EDGES, crease];
    const laid = laidFoldArrows(
      turns,
      turns.map((_, index) => ({ index })),
      pictureOf(lines)
    );
    expect(nearest(first, [crease])).toBeLessThan(FRAME_CLEAR);
    expectClear(laid[0]!, lines);
    for (let k = 1; k < 4; k += 1) {
      expect(distance(quarter(laid[k - 1]!.to), laid[k]!.to)).toBeLessThan(1e-9);
      expect(distance(quarter(laid[k - 1]!.from), laid[k]!.from)).toBeLessThan(1e-9);
    }
    expect(distance(laid[0]!.to, first.to)).toBeGreaterThan(0);
  });

  it('moves a turn’s heads each back along its own arrow, where the lines round them are no turned copies (round 7)', () => {
    // A pinwheel of four, and four creases that all run down the page: one 0.5 mm past each head that runs across
    // them, one 0.5 mm beside each head that runs along them. One head's move straight in from its crease, turned onto
    // another, would slide that one along its line, off where its corner lands; back along each arrow cannot.
    const first = arrow('valley-arrow', [0.3, 0.2], [0.7, 0.2], -ARROW_BEND);
    const turns = [first];
    for (let k = 1; k < 4; k += 1) {
      const last = turns[k - 1]!;
      turns.push(arrow('valley-arrow', quarter(last.from), quarter(last.to), -ARROW_BEND));
    }
    const creases = [
      line([0.71, 0.05], [0.71, 0.35]),
      line([0.81, 0.55], [0.81, 0.85]),
      line([0.29, 0.65], [0.29, 0.95]),
      line([0.19, 0.15], [0.19, 0.45]),
    ];
    const lines = [...SQUARE_EDGES, ...creases];
    const laid = laidFoldArrows(
      turns,
      turns.map((_, index) => ({ index })),
      pictureOf(lines)
    );
    expect(nearest(first, [creases[0]!])).toBeLessThan(FRAME_CLEAR);
    expectClear(laid[0]!, lines);
    for (const [k, each] of laid.entries()) {
      // Moved straight back along its arrow's last few millimetres, toward its tail: within a hair of its arc as laid,
      // where a move along its line would leave it 2 mm off it.
      expect(distance(each.to, turns[k]!.to)).toBeGreaterThan(0);
      expect(offArc(each.to, turns[k]!)).toBeLessThan(mm(0.25));
      expect(distance(each.to, turns[k]!.from)).toBeLessThan(
        distance(turns[k]!.to, turns[k]!.from)
      );
      if (k > 0) expect(distance(quarter(laid[k - 1]!.to), each.to)).toBeLessThan(1e-9);
    }
  });
});

/** How far a point lies from the circle an arrow's arc as laid lies on: through its tail, its apex and its head. */
function offArc(point: PicturePoint, each: KnownDiagramAnnotation): number {
  const [a, b, c] = [each.from, arrowApex(each.from, each.to, each.bend!), each.to];
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const square = (p: PicturePoint) => p[0] * p[0] + p[1] * p[1];
  const centre: PicturePoint = [
    (square(a) * (b[1] - c[1]) + square(b) * (c[1] - a[1]) + square(c) * (a[1] - b[1])) / d,
    (square(a) * (c[0] - b[0]) + square(b) * (a[0] - c[0]) + square(c) * (b[0] - a[0])) / d,
  ];
  return Math.abs(distance(point, centre) - distance(a, centre));
}

describe('a head kept off the stretch a short fold line runs on along (rule 11, and rule 2 of the run-on)', () => {
  /** The stretches a short line runs on along on the frame (`print` 1) or a 30 mm page, as picture lines. */
  const stretchesOf = (
    marks: readonly KnownDiagramAnnotation[],
    onPaper: (point: PicturePoint) => boolean,
    print: number
  ) => runOnStretches(marks, onPaper, print).map(([a, b]) => line(a, b, true));

  it('moves a head off the stretch at the frame, as off the line, and leaves one the frame finds clear', () => {
    // A mountain line 2.5 mm long across the square's middle: it runs on equally past both ends.
    const short = mark('mountain-line', [0.45, 0.5], [0.5, 0.5]);
    const frameStretch = stretchesOf([short], onSquare, 1);
    const smallStretch = stretchesOf([short], onSquare, SMALL);
    // Coming up from below to 1 mm under the stretch past its `to` end.
    const valley = arrow('valley-arrow', [0.53, 0.8], [0.53, 0.5 + mm(1)], -ARROW_BEND);
    expect(nearest(valley, frameStretch)).toBeLessThan(FRAME_CLEAR);
    const [, laid] = laidFoldArrows([short, valley], [{ index: 1 }], pictureOf(SQUARE_EDGES));
    expect(laid!.to).not.toEqual(valley.to);
    expect(nearest(laid!, frameStretch)).toBeGreaterThanOrEqual(FRAME_CLEAR - drawnHead(laid!).off);
    expect(nearest(laid!, smallStretch, SMALL)).toBeGreaterThanOrEqual(
      SMALL_CLEAR - drawnHead(laid!, SMALL).off
    );
    // A line long enough at the frame runs on nowhere there: the same head stays.
    const long = mark('mountain-line', [0.2, 0.5], [0.5, 0.5]);
    expect(stretchesOf([long], onSquare, 1)).toEqual([]);
    const [, kept] = laidFoldArrows([long, valley], [{ index: 1 }], pictureOf(SQUARE_EDGES));
    expect(kept!.to).toEqual(valley.to);
  });

  it('leaves a head the frame finds clear of its stretch, though a 30 mm page’s longer run-on would meet it', () => {
    const short = mark('mountain-line', [0.45, 0.5], [0.5, 0.5]);
    const [frameEnd] = stretchesOf([short], onSquare, 1)
      .map(({ b }) => b)
      .filter(([u]) => u > 0.5);
    // Coming up from below to 0.7 mm under where the 30 mm page runs it on, 1.5 mm past where the frame stops.
    const valley = arrow(
      'valley-arrow',
      [frameEnd![0] + mm(1.5), 0.8],
      [frameEnd![0] + mm(1.5), 0.5 + mm(0.7)],
      -ARROW_BEND
    );
    expect(nearest(valley, stretchesOf([short], onSquare, 1))).toBeGreaterThanOrEqual(FRAME_CLEAR);
    expect(nearest(valley, stretchesOf([short], onSquare, SMALL), SMALL)).toBeLessThan(SMALL_CLEAR);
    const [, laid] = laidFoldArrows([short, valley], [{ index: 1 }], pictureOf(SQUARE_EDGES));
    expect(laid!.to).toEqual(valley.to);
  });

  it('lets a 30 mm page’s run-on go before it lets a head onto a line on that page', () => {
    // The paper is the square's left half; a mountain line 0.5 mm long ends on its right edge, so it runs on past
    // that end alone, out over blank page: 7.1 mm at the frame, 12.1 mm on a 30 mm page.
    const onLeft = ([u, v]: PicturePoint) => u >= 0 && u <= 0.5 && v >= 0 && v <= 1;
    const edges = [
      line([0, 0], [0.5, 0], true),
      line([0.5, 0], [0.5, 1], true),
      line([0.5, 1], [0, 1], true),
      line([0, 1], [0, 0], true),
    ];
    // Creases 2.6 mm either side of its way: a head that lies along it has no room to move aside.
    const creases = [0.5 - mm(2.6), 0.5 + mm(2.6)].map((v) => line([0.55, v], [0.95, v]));
    const lines = [...edges, ...creases];
    const short = mark('mountain-line', [0.49, 0.5], [0.5, 0.5]);
    const frameStretch = stretchesOf([short], onLeft, 1);
    const smallStretch = stretchesOf([short], onLeft, SMALL);
    const [frameEnd] = frameStretch.map(({ b }) => b);
    // An arrow along its way, nearly straight, its head 1.25 mm inside the frame's stretch: clearing that takes a move
    // back of more than 2.5 mm, farther than the frame alone moves a head — the arrow is too short, at 9.2 mm, to be
    // pulled back a quarter of it; clearing the 30 mm page's run-on would take over 4 mm more.
    const head = frameEnd![0] - mm(1.25);
    const valley = arrow('valley-arrow', [head + mm(9.2), 0.5], [head, 0.5], 0.01);
    expect(nearest(valley, frameStretch)).toBeLessThan(FRAME_CLEAR);
    expectClear(valley, lines);
    const [, laid] = laidFoldArrows([short, valley], [{ index: 1 }], pictureOf(lines, onLeft));
    const moved = distance(laid!.to, valley.to);
    expect(moved).toBeGreaterThan(mm(2.5));
    expect(moved).toBeLessThanOrEqual(mm(2.5) / SMALL + 1e-12);
    // Clear of the lines on both pages, and of the frame's run-on; not of the one a 30 mm page draws.
    expectClear(laid!, lines);
    expect(nearest(laid!, frameStretch)).toBeGreaterThanOrEqual(FRAME_CLEAR - drawnHead(laid!).off);
    expect(nearest(laid!, smallStretch, SMALL)).toBeLessThan(SMALL_CLEAR);
  });

  it('keeps a head off a stretch only on the paper it lands on (round 7, where the two rules meet)', () => {
    // The paper is the lower middle of the frame; a mountain line 2.5 mm long lies 2.5 mm under its top edge and runs
    // on past both its ends. An arrow comes down from above the paper to land on the stretch past the line's `to`
    // end, its head across the paper's edge.
    const inside = ([u, v]: PicturePoint) => u >= 0.2 && u <= 0.8 && v >= 0.4 && v <= 0.8;
    const edges = [
      line([0.2, 0.4], [0.8, 0.4], true),
      line([0.8, 0.4], [0.8, 0.8], true),
      line([0.8, 0.8], [0.2, 0.8], true),
      line([0.2, 0.8], [0.2, 0.4], true),
    ];
    const short = mark('mountain-line', [0.45, 0.45], [0.5, 0.45]);
    const fold = mark('valley-line', [0, 0.6], [1, 0.6]);
    const valley = arrow('valley-arrow', [0.53, 0.05], [0.53, 0.45], -ARROW_BEND);
    expect(nearest(valley, stretchesOf([short], inside, 1))).toBe(0);
    // Back along its arrow it would clear the stretch and the edge only off the paper: it stays where it lands.
    const [, , kept] = laidFoldArrows(
      [short, fold, valley],
      [{ index: 2 }],
      pictureOf(edges, inside)
    );
    expect(kept!.to).toEqual(valley.to);
    // Where the paper reaches on past it, the stretch alone moves it back, clear.
    const [, , moved] = laidFoldArrows(
      [short, fold, valley],
      [{ index: 2 }],
      pictureOf(SQUARE_EDGES)
    );
    expect(moved!.to[1]).toBeLessThan(valley.to[1]);
    expect(nearest(moved!, stretchesOf([short], onSquare, 1))).toBeGreaterThanOrEqual(
      FRAME_CLEAR - drawnHead(moved!).off
    );
  });
});
