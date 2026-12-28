import { describe, expect, it } from 'vitest';

import { ARROW_BEND, arrowApex, type PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import type { DiagramAnnotationKind, KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  clearedReturns,
  drawnPathLength,
  laidFoldArrows,
  SHORTEST_ARROW_PATH,
  type PictureLine,
  type StepArrowPicture,
  type StepUnfold,
} from './foldArrowLooks';

/**
 * Where the fold arrows' rules meet (round 6b): a tail rule 1 moved off a
 * line stays off it when rule 12 moves the arrow; rule 11 judges a head on
 * the arc from the tail as rule 1 draws it; rule 12 never turns a segment
 * precrease's arrow off the segment it crosses (rule 2); and a tail goes off
 * a crease as far as it must, though that leaves its arrow too short to draw
 * — no tail is moved less to keep its arrow drawn (round 7).
 */

const mm = mmInPictureUnits;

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
const pictureOf = (lines: readonly PictureLine[]): StepArrowPicture => ({
  frame: { width: 1, height: 1 },
  onPaper: onSquare,
  front: true,
  paperArea: 1,
  lines,
});

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const minus = (a: PicturePoint, b: PicturePoint): PicturePoint => [a[0] - b[0], a[1] - b[1]];

/** How far `p` is from the segment `ab`. */
function toSegment(p: PicturePoint, { a, b }: PictureLine): number {
  const [dx, dy] = minus(b, a);
  const length = dx * dx + dy * dy;
  const t =
    length > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return distance(p, [a[0] + t * dx, a[1] + t * dy]);
}

/** The square's middle, from side to side: a crease another fold left. */
const MIDDLE = line([0, 0.5], [1, 0.5]);
/** A fold line down the square's middle, the step's own fold. */
const DOWN: [PicturePoint, PicturePoint] = [
  [0.5, 0],
  [0.5, 1],
];

describe('rule 12 shortens an arrow along the line rule 1 moved its tail off', () => {
  // A square turned to stand on a corner. From near its right corner across it, the tail 0.8 mm off the crease
  // between the side corners, which runs along the arrow, as rule 1 leaves a tail it cannot take 1.5 mm clear; the
  // return head, beside the tail, lies over the corner's edges.
  const DIAMOND_EDGES = [
    line([0.5, 0], [1, 0.5], true),
    line([1, 0.5], [0.5, 1], true),
    line([0.5, 1], [0, 0.5], true),
    line([0, 0.5], [0.5, 0], true),
  ];
  const onDiamond = ([u, v]: PicturePoint) => Math.abs(u - 0.5) + Math.abs(v - 0.5) <= 0.5 + 1e-12;
  const fold = mark('valley-line', DOWN[0], DOWN[1]);
  const across = () => arrow('fold-unfold-arrow', [0.94, 0.5 + mm(0.8)], [0.06, 0.5], -ARROW_BEND);
  const unfoldOf = (each: KnownDiagramAnnotation): StepUnfold => ({
    id: each.id,
    line: DOWN,
    lands: null,
  });
  const cleared = (each: KnownDiagramAnnotation, lines: readonly PictureLine[]) =>
    clearedReturns([fold, each], [unfoldOf(each)], { lines, onPaper: onDiamond })[1]!;

  it('takes its tail on toward the head along that line, no nearer it', () => {
    const laid = across();
    const moved = cleared(laid, [...DIAMOND_EDGES, MIDDLE]);
    // Moved, so its head was not clear where it was laid, and the move clears it.
    expect(moved.from).not.toEqual(laid.from);
    // On toward its head, square to nothing but along the crease: 0.8 mm off it still.
    expect(moved.from[0]).toBeLessThan(laid.from[0]);
    expect(moved.from[1]).toBe(laid.from[1]);
    expect(toSegment(moved.from, MIDDLE)).toBeCloseTo(mm(0.8), 12);
    // Its turn and its bow where they were, and no deeper than a quarter of the arrow.
    expect(moved.to).toEqual(laid.to);
    expect(moved.bend).toBe(laid.bend);
    expect(distance(moved.from, laid.from)).toBeLessThanOrEqual(
      distance(laid.from, laid.to) / 4 + 1e-12
    );
  });

  it('shortens one no line runs beside along its chord, as before', () => {
    const laid = across();
    const moved = cleared(laid, DIAMOND_EDGES);
    expect(moved.from).not.toEqual(laid.from);
    const [cx, cy] = minus(laid.to, laid.from);
    const [mx, my] = minus(moved.from, laid.from);
    expect(Math.abs(cx * my - cy * mx)).toBeLessThan(1e-12);
    expect(mx * cx + my * cy).toBeGreaterThan(0);
  });
});

describe('rule 11 judges a head on the arc from the tail as rule 1 draws it', () => {
  it('moves the head of an arrow whose tail rule 1 took off a crease, the tail where rule 1 left it', () => {
    // A valley arrow across a fold line, its head 0.5 mm short of a crease and its tail 1 mm beside a short crease
    // that runs along it there.
    const fold = mark('valley-line', [0.4, 0], [0.4, 1]);
    const valley = arrow('valley-arrow', [0.2, 0.5], [0.6, 0.5], -ARROW_BEND);
    const ahead = line([0.61, 0], [0.61, 1]);
    const beside = line([0.12, 0.5 - mm(1)], [0.25, 0.5 - mm(1)]);
    const judged: PicturePoint[] = [];
    const drawable = (each: KnownDiagramAnnotation) => {
      judged.push(each.from);
      return true;
    };
    const [, laid] = laidFoldArrows(
      [fold, valley],
      [{ index: 1 }],
      pictureOf([...SQUARE_EDGES, ahead, beside]),
      [],
      drawable
    );
    // Rule 1 took the tail off the crease beside it; rule 11 took the head back off the crease ahead of it.
    expect(toSegment(laid!.from, beside)).toBeGreaterThan(mm(1));
    expect(laid!.to[0]).toBeLessThan(valley.to[0]);
    // Every arc rule 11 weighed ran from the tail as drawn.
    expect(judged.length).toBeGreaterThan(0);
    for (const from of judged) expect(from).toEqual(laid!.from);
  });
});

describe('rule 12 keeps a segment precrease’s arrow across its segment (rule 2)', () => {
  // Down beside the left edge, bowing toward it: its return runs along the edge, so rule 12 would turn it to bow the
  // other way. Its fold creases only the stretch of the middle line nearest that edge, which it crosses as laid.
  const beside = () => arrow('fold-unfold-arrow', [0.1, 0.3], [0.1, 0.7], -ARROW_BEND);
  const unfoldOf = (
    each: KnownDiagramAnnotation,
    creased?: readonly [PicturePoint, PicturePoint]
  ): StepUnfold => ({
    id: each.id,
    line: [MIDDLE.a, MIDDLE.b],
    lands: null,
    ...(creased ? { creased } : {}),
  });

  it('turns it where its fold creases the whole line', () => {
    const laid = beside();
    const [turned] = clearedReturns([laid], [unfoldOf(laid)], pictureOf(SQUARE_EDGES));
    expect(turned!.bend).toBe(ARROW_BEND);
  });

  it('never turns it off the segment it crosses', () => {
    const laid = beside();
    const segment: [PicturePoint, PicturePoint] = [
      [0, 0.5],
      [0.1, 0.5],
    ];
    const crossing = (each: KnownDiagramAnnotation) => {
      const [u] = arrowApex(each.from, each.to, each.bend!);
      return u > segment[0][0] && u < segment[1][0];
    };
    expect(crossing(laid)).toBe(true);
    const [kept] = clearedReturns([laid], [unfoldOf(laid, segment)], pictureOf(SQUARE_EDGES));
    expect(crossing(kept!)).toBe(true);
  });
});

describe('a tail near a crease is set in as deep as rule 1 says, though that leaves its arrow too short', () => {
  // A 30° corner of the paper that moves, a crease along its middle near the corner: the arrow from the corner along
  // its middle is set in onto the crease, and the corner is too narrow there for the tail to go off it.
  const C: PicturePoint = [0.5, 0.5];
  const towards = (degrees: number): PicturePoint => [
    Math.cos((degrees * Math.PI) / 180),
    Math.sin((degrees * Math.PI) / 180),
  ];
  const at = (way: PicturePoint, by: number): PicturePoint => [
    C[0] + way[0] * by,
    C[1] + way[1] * by,
  ];
  const flap = [C, at(towards(-30), 0.3), at(towards(0), 0.3)];
  const edges = [line(C, flap[1]!, true), line(C, flap[2]!, true)];
  const crease = line(C, at(towards(-15), mm(1.5)));

  it('leaves the arrow as short as its whole set-in makes it, for the step to leave out', () => {
    const short = mark('valley-arrow', C, at(towards(-15), mm(5)), { bend: ARROW_BEND });
    // 5.24 mm long from the corner: long enough to draw before its set-in, over the 4.22 mm a step draws.
    expect(drawnPathLength(short)).toBeGreaterThanOrEqual(SHORTEST_ARROW_PATH);
    const laid = laidFoldArrows(
      [short],
      [{ index: 0, plain: true, tail: { on: 'corner', flap: [flap] } }],
      {
        ...pictureOf([...edges, crease]),
        drawnLines: [...edges, crease].map(({ a, b }) => [a, b] as const),
      }
    )[0]!;
    // In along the corner's middle the whole fifth, 1 mm, or deeper: not set in less to keep it drawn (round 7), as
    // round 6b did. Its head where it lands, it is drawn 3.98 mm, too short to draw, which the step leaves out
    // (`foldStepPicture.ts`).
    expect(distance(laid.from, C)).toBeGreaterThanOrEqual(mm(1) - 1e-12);
    expect(toSegment(laid.from, crease)).toBeLessThan(1e-9);
    expect(laid.to).toEqual(short.to);
    expect(drawnPathLength(laid)).toBeLessThan(SHORTEST_ARROW_PATH);
  });
});
