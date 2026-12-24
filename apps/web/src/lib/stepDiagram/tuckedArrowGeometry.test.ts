import { describe, expect, it } from 'vitest';
import { measurePath, pathPointAt, type Vec2 } from '../cubicBezier';
import { HOOK_INK_MM } from './hookedArrowGeometry';
import {
  arcEndPoint,
  arcExtent,
  arrowheadReach,
  arrowheadSize,
  createOverlayProjector,
  foldArrowArc,
  foldArrowDrawn,
  oneWayArrowDrawn,
  pathArrowDrawn,
  pathArrowSizes,
  projectPath,
  type DiagramArc,
  type DiagramCubic,
  type HiddenStretches,
  type SvgPoint,
} from './stepDiagramGeometry';
import type { DiagramHeadCover } from './stepDiagramModel';
import {
  HEAD_TUCK_MM,
  shareGoingUnder,
  tuckedFoldArrow,
  tuckedOneWayArrow,
  tuckedPathArrow,
} from './tuckedArrowGeometry';

/** A page's projector: 200 px to the sheet, y up, the default pens and marks, 1.25 px to the ink. */
const PROJECT = createOverlayProjector({ origin: [0, 0], ex: [200, 0], ey: [0, -200] }, 1.25);
/** How far past where its arrow goes under a tucked head's point reaches, in px here. */
const TUCK = (HEAD_TUCK_MM / HOOK_INK_MM) * PROJECT.ink;
const TOLERANCE = 1e-6;

const distance = (a: SvgPoint, b: SvgPoint) => Math.hypot(b.x - a.x, b.y - a.y);
const point = ([x, y]: Vec2): SvgPoint => ({ x, y });

/** How long an arc is as drawn, and the point a distance along it from its start. */
const arcLength = (arc: DiagramArc) => arc.radius * PROJECT.scale * arcExtent(arc);
function alongArc(arc: DiagramArc, at: number): SvgPoint {
  const angle = arc.from + (at / arcLength(arc)) * arcExtent(arc) * (arc.ccw ? 1 : -1);
  return PROJECT(arcEndPoint({ ...arc, to: angle }));
}

/** Where a stroke, `at` a distance along it, crosses the upright `x`, found between two distances either side. */
function crossing(at: (distance: number) => SvgPoint, x: number, from: number, to: number) {
  let [a, b] = [from, to];
  for (let i = 0; i < 60; i += 1) {
    const middle = (a + b) / 2;
    if (at(middle).x - x > 0 === at(a).x - x > 0) a = middle;
    else b = middle;
  }
  return (a + b) / 2;
}

/** A face over everything left of the upright `x` in sheet units, as the compile hands it on. */
const leftOf = (x: number): DiagramHeadCover => [
  [
    [-1, -1],
    [x, -1],
    [x, 2],
    [-1, 2],
  ],
];

/** One over everything right of it. */
const rightOf = (x: number): DiagramHeadCover => [
  [
    [x, -1],
    [2, -1],
    [2, 2],
    [x, 2],
  ],
];

/** An arc across the sheet's middle, tail on the left. */
const OUT = foldArrowArc([0.2, 0.5], [0.8, 0.5], [0.5, 0])!;
/** A straight path across the sheet's middle, tail on the left: 40 px to 160 px. */
const STRAIGHT: DiagramCubic[] = [
  [
    [0.2, 0.5],
    [0.4, 0.5],
    [0.6, 0.5],
    [0.8, 0.5],
  ],
];

describe('where an arrow goes under for its head', () => {
  it('is the start of the stretch behind its end, none with its end in front, 0 with nothing in front', () => {
    expect(shareGoingUnder(undefined)).toBeNull();
    expect(shareGoingUnder([[0.6, 1]])).toBe(0.6);
    expect(shareGoingUnder([[0, 0.3]])).toBeNull();
    expect(
      shareGoingUnder([
        [0, 0.2],
        [0.7, 1],
      ])
    ).toBe(0.7);
    expect(shareGoingUnder([[0, 1]])).toBe(0);
  });
});

describe('a valley or mountain arc arrow left out behind a flap', () => {
  const drawn = oneWayArrowDrawn(OUT, PROJECT, []);
  const size = arrowheadSize(OUT, PROJECT);

  it('stops where it goes under, its head laid as though the arc ran on a tuck past there', () => {
    const left = tuckedOneWayArrow(OUT, drawn, PROJECT, [[0.6, 1]], undefined)!;
    const under = 0.6 * arcLength(OUT);
    const stop = under + TUCK - arrowheadReach(size);
    // The notch on the arc where its stroke now stops, the head's axis along it there.
    expect(distance(left.head.notch, alongArc(OUT, stop))).toBeLessThan(TOLERANCE);
    expect(left.strokes).toHaveLength(1);
    expect(left.strokes[0]!.from).toBeCloseTo(OUT.from, 12);
    expect(distance(PROJECT(arcEndPoint(left.strokes[0]!)), left.head.notch)).toBeLessThan(
      TOLERANCE
    );
    // Its point a tuck past where the arc goes under, to within the arc's bend over a head's reach.
    expect(Math.abs(distance(left.head.tip, alongArc(OUT, under + TUCK)))).toBeLessThan(
      0.05 * size
    );
    expect(arrowheadReach(size)).toBeGreaterThan(TUCK);
  });

  it('keeps its head where it is when its tip is in front, and draws only its stretches in front', () => {
    const left = tuckedOneWayArrow(OUT, drawn, PROJECT, [[0, 0.4]], undefined)!;
    expect(left.head).toEqual(drawn.head);
    expect(left.strokes).toHaveLength(1);
    expect(
      distance(
        PROJECT(arcEndPoint({ ...OUT, to: left.strokes[0]!.from })),
        alongArc(OUT, 0.4 * arcLength(OUT))
      )
    ).toBeLessThan(1e-9);
    expect(left.strokes[0]!.to).toBeCloseTo(drawn.shaft!.to, 12);
  });

  it('runs its head on under a flap it stops just short of, and leaves one short of any other as laid', () => {
    const hidden: HiddenStretches = [[1, 1]];
    const end = alongArc(OUT, arcLength(OUT)).x;
    const near = tuckedOneWayArrow(OUT, drawn, PROJECT, hidden, rightOf((end + 2) / 200))!;
    expect(near.head.tip.x).toBeGreaterThan(end + 2);
    expect(near.head.tip.x).toBeLessThan(end + 2 + TUCK + 1e-9);
    expect(near.head.notch.x).toBeLessThan(end);
    expect(distance(PROJECT(arcEndPoint(near.strokes[0]!)), near.head.notch)).toBeLessThan(
      TOLERANCE
    );
    const far = tuckedOneWayArrow(OUT, drawn, PROJECT, hidden, rightOf((end + 10) / 200))!;
    expect(far.head).toEqual(drawn.head);
  });

  it('draws nothing with nothing in front, and nothing between two stretches behind but what is', () => {
    expect(tuckedOneWayArrow(OUT, drawn, PROJECT, [[0, 1]], undefined)).toBeNull();
    const both = tuckedOneWayArrow(
      OUT,
      drawn,
      PROJECT,
      [
        [0, 0.3],
        [0.7, 1],
      ],
      undefined
    )!;
    expect(both.strokes).toHaveLength(1);
    expect(
      distance(
        PROJECT(arcEndPoint({ ...OUT, to: both.strokes[0]!.from })),
        alongArc(OUT, 0.3 * arcLength(OUT))
      )
    ).toBeLessThan(1e-9);
  });
});

describe('a fold-and-unfold arc arrow left out behind a flap at its tail', () => {
  const drawn = foldArrowDrawn(OUT, PROJECT, [])!;
  const size = arrowheadSize(OUT, PROJECT);
  const back = drawn.wholeBack;

  it('tucks its head under where its return goes under the faces over the tail, not where its stroke out does', () => {
    // Under everything left of the edge, a way along from the tail at 0.2.
    const edge = 0.45;
    const edgePx = PROJECT([edge, 0]).x;
    const outUnder = crossing((at) => alongArc(OUT, at), edgePx, 0, arcLength(OUT));
    const hidden = [[0, outUnder / arcLength(OUT)] as const];
    const left = tuckedFoldArrow(OUT, drawn, PROJECT, hidden, leftOf(edge))!;
    const backUnder = crossing((at) => alongArc(back, at), edgePx, 0, arcLength(back));
    expect(
      distance(left.head.notch, alongArc(back, backUnder + TUCK - arrowheadReach(size)))
    ).toBeLessThan(1e-3);
    // Its point under the face, a tuck past its edge to within the return's bend.
    expect(left.head.tip.x).toBeLessThan(edgePx);
    expect(Math.abs(distance(left.head.tip, alongArc(back, backUnder + TUCK)))).toBeLessThan(
      0.05 * size
    );
    // The stroke out from the edge on; the return from beside the tip to the head's notch.
    const [going, returning] = left.strokes;
    expect(left.strokes).toHaveLength(2);
    expect(PROJECT(arcEndPoint({ ...OUT, to: going!.from })).x).toBeCloseTo(edgePx, 6);
    expect(distance(PROJECT(arcEndPoint(returning!)), left.head.notch)).toBeLessThan(1e-3);
    // The share the stroke out goes under at would have stopped the return short of the edge,
    // its head's point barely under it.
    const byShare = (1 - hidden[0]![1]) * arcLength(back);
    expect(backUnder - byShare).toBeGreaterThan(TUCK / 2);
  });

  it('keeps its return and its head as laid where the return’s end is under none of the faces', () => {
    const elsewhere: DiagramHeadCover = [
      [
        [2, 2],
        [3, 2],
        [3, 3],
        [2, 3],
      ],
    ];
    const left = tuckedFoldArrow(OUT, drawn, PROJECT, [[0, 0.1]], elsewhere)!;
    expect(left.head).toEqual(drawn.head);
    expect(left.strokes.at(-1)).toEqual(drawn.back);
    expect(tuckedFoldArrow(OUT, drawn, PROJECT, [[0, 1]], leftOf(0.3))).toBeNull();
  });

  it('tucks its head as far along its return as its stroke out goes under where no face says, at the fold line', () => {
    const left = tuckedFoldArrow(OUT, drawn, PROJECT, [[0, 0.4]], undefined)!;
    const stop = 0.6 * arcLength(back) + TUCK - arrowheadReach(size);
    expect(distance(left.head.notch, alongArc(back, stop))).toBeLessThan(TOLERANCE);
  });
});

describe('a path arrow left out behind a flap', () => {
  const path = projectPath(STRAIGHT, PROJECT);
  const length = measurePath(path).length;
  const sizes = pathArrowSizes(length, PROJECT);

  it('stops a valley arrow where it goes under, its point a tuck past there', () => {
    const drawn = pathArrowDrawn(STRAIGHT, 'valley', PROJECT, [])!;
    const left = tuckedPathArrow(path, 'valley', drawn, PROJECT, [[0.5, 1]], undefined)!;
    expect(left.head.tip.x).toBeCloseTo(100 + TUCK, 9);
    expect(left.head.tip.y).toBeCloseTo(-100, 9);
    const stop = length / 2 + TUCK - arrowheadReach(sizes.head);
    expect(distance(left.head.notch, point(pathPointAt(measurePath(path), stop)))).toBeLessThan(
      TOLERANCE
    );
    expect(left.shaft).toHaveLength(1);
    const shaft = left.shaft[0]!;
    expect(distance(point(shaft.at(-1)![3]), left.head.notch)).toBeLessThan(TOLERANCE);
    expect(left.back).toEqual([]);
  });

  it('keeps a mountain arrow’s head where it is with its tip in front, its one barb off the same side', () => {
    const drawn = pathArrowDrawn(STRAIGHT, 'mountain', PROJECT, [])!;
    const left = tuckedPathArrow(path, 'mountain', drawn, PROJECT, [[0, 0.25]], undefined)!;
    expect(left.head).toEqual(drawn.head);
    expect(left.inside).toEqual(drawn.inside);
    expect(point(left.shaft[0]![0]![0]).x).toBeCloseTo(70, 9);
    expect(tuckedPathArrow(path, 'mountain', drawn, PROJECT, [[0, 1]], undefined)).toBeNull();
  });

  it('tucks a fold-and-unfold arrow’s head under where its return goes under the faces over its tail', () => {
    const drawn = pathArrowDrawn(STRAIGHT, 'fold-unfold', PROJECT, [])!;
    // Under everything left of 0.3, 60 px: a sixth of the way along.
    const left = tuckedPathArrow(path, 'fold-unfold', drawn, PROJECT, [[0, 1 / 6]], leftOf(0.3))!;
    // The return runs back beside the stroke out, near enough straight there: its point a tuck past the edge.
    expect(Math.abs(left.head.tip.x - (60 - TUCK))).toBeLessThan(0.01);
    expect(left.inside).toEqual(left.head.notch);
    expect(point(left.shaft[0]![0]![0]).x).toBeCloseTo(60, 6);
    expect(left.back).toHaveLength(1);
    expect(distance(point(left.back[0]!.at(-1)!), left.head.notch)).toBeLessThan(1e-3);
  });

  it('runs its head on under a flap it stops just short of, at a fold-and-unfold arrow’s tail too', () => {
    const valley = pathArrowDrawn(STRAIGHT, 'valley', PROJECT, [])!;
    // Its tip at 160 px, and the flap 2 px past it.
    const near = tuckedPathArrow(path, 'valley', valley, PROJECT, [[1, 1]], rightOf(0.81))!;
    expect(near.head.tip.x).toBeCloseTo(162 + TUCK, 6);
    expect(near.shaft).toHaveLength(1);
    const far = tuckedPathArrow(path, 'valley', valley, PROJECT, [[1, 1]], rightOf(0.85))!;
    expect(far.head).toEqual(valley.head);
    const unfold = pathArrowDrawn(STRAIGHT, 'fold-unfold', PROJECT, [])!;
    const [end] = unfold.wholeBack!.at(-1)!;
    const cover = leftOf((end - 2) / 200);
    const back = tuckedPathArrow(path, 'fold-unfold', unfold, PROJECT, [[0, 0]], cover)!;
    expect(back.head.tip.x).toBeCloseTo(end - 2 - TUCK, 1);
    expect(back.shaft).toHaveLength(1);
  });

  it('starts a fold-and-unfold arrow’s stroke out where the arrow drawn whole starts it, at its tail when it starts there', () => {
    // Behind a flap across its middle, its tail and its tip in front.
    const hidden: HiddenStretches = [[0.4, 0.6]];
    const drawnFrom = (fromTail: boolean) =>
      pathArrowDrawn(STRAIGHT, 'fold-unfold', PROJECT, [], undefined, false, fromTail)!;
    for (const fromTail of [false, true]) {
      const drawn = drawnFrom(fromTail);
      const whole = drawn.shaft!;
      const left = tuckedPathArrow(path, 'fold-unfold', drawn, PROJECT, hidden, undefined)!;
      expect(left.shaft).toHaveLength(2);
      expect(distance(point(left.shaft[0]![0]![0]), point(whole[0]![0]))).toBeLessThan(TOLERANCE);
      expect(distance(point(left.shaft[1]!.at(-1)![3]), point(whole.at(-1)![3]))).toBeLessThan(
        TOLERANCE
      );
    }
    // At its tail, on the left at 40 px, rather than a ring's radius in.
    const fromTail = tuckedPathArrow(
      path,
      'fold-unfold',
      drawnFrom(true),
      PROJECT,
      hidden,
      undefined
    )!;
    expect(point(fromTail.shaft[0]![0]![0]).x).toBeCloseTo(40, 9);
    expect(sizes.rim).toBeGreaterThan(1);
  });
});
