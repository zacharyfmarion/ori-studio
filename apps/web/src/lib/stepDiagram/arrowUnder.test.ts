import { describe, expect, it } from 'vitest';
import { arrowUnder, type ArrowPrimitive, type ArrowUnder } from './arrowUnder';
import { HEAD_TUCK_MM } from './arrowheadUnder';
import { HOOK_INK_MM } from './hookedArrowGeometry';
import { apart } from './outlineDots';
import {
  arcEndPoint,
  arcExtent,
  arrowheadCorners,
  arrowheadReach,
  arrowheadSize,
  createOverlayProjector,
  foldArrowArc,
  foldArrowDrawn,
  oneWayArrowDrawn,
  pathArrowDrawn,
  pathArrowSizes,
  type DiagramArc,
  type DiagramCubic,
  type SvgPoint,
} from './stepDiagramGeometry';
import type { PaperCover } from './stepDiagramModel';

/** A page's projector: 200 px to the sheet, y up, the default pens and marks, 1.25 px to the ink. */
const PROJECT = createOverlayProjector({ origin: [0, 0], ex: [200, 0], ey: [0, -200] }, 1.25);
const PEN = PROJECT.pens.arrow.width * PROJECT.ink;
/** How far past where its arrow goes under a tucked head's point reaches, in px here. */
const TUCK = (HEAD_TUCK_MM / HOOK_INK_MM) * PROJECT.ink;
/** How nearly a curve is followed by the lines it is cut up in, in px. */
const NEAR = 0.02;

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

/** Paper over everything from one upright to another, in sheet units. */
const between = (x0: number, x1: number): PaperCover => [
  [
    [x0, -1],
    [x1, -1],
    [x1, 2],
    [x0, 2],
  ],
];
const leftOf = (x: number) => between(-1, x);
const rightOf = (x: number) => between(x, 2);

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

/** A stretch of an arrow under some paper, none of it said where it goes under at a fold line. */
const under = (start: number, end: number, cover: PaperCover = []) =>
  ({ hidden: [[start, end]], goesUnder: [{ cover, edge: 0 }] }) as const;
const valley = { kind: 'one-way-arrow', out: OUT, fold: 'valley' } as const;
const unfold = { kind: 'fold-arrow', out: OUT } as const;
const straight = (fold: 'valley' | 'mountain' | 'fold-unfold') =>
  ({ kind: 'path-arrow', path: STRAIGHT, fold }) as const;

const drawn = (primitive: ArrowPrimitive) => arrowUnder(primitive, PROJECT, []);
const leftOut = (primitive: ArrowPrimitive) =>
  drawn({ ...primitive, leftOut: true } as ArrowPrimitive);

const isDot = (outline: readonly SvgPoint[]) =>
  outline.length === 4 &&
  outline.every((a, i) => Math.abs(apart(a, outline[(i + 1) % 4]!) - PEN) < 1e-6);
/** The middles of an arrow's dots. */
const dotsOf = ({ ink }: ArrowUnder) =>
  ink.filter(isDot).map(([a, , c]) => ({ x: (a!.x + c!.x) / 2, y: (a!.y + c!.y) / 2 }));
/** Its strokes in front, as outlines. */
const strokesOf = ({ ink }: ArrowUnder) => ink.filter((outline) => !isDot(outline));
/** From where to where some points are, across the page. */
const across = (points: readonly SvgPoint[]) => {
  const xs = points.map(({ x }) => x);
  return [Math.min(...xs), Math.max(...xs)] as const;
};

describe('a valley or mountain arrow left out under the paper', () => {
  const front = oneWayArrowDrawn(OUT, PROJECT, []);
  const size = arrowheadSize(OUT, PROJECT);

  it('stops where it goes under, its head laid as though it ran on a tuck past there', () => {
    const { ink, head } = leftOut({ ...valley, ...under(0.6, 1) })!;
    const goesUnder = 0.6 * arcLength(OUT);
    // The notch on the arc where its stroke now stops.
    const stop = alongArc(OUT, goesUnder + TUCK - arrowheadReach(size));
    expect(apart(head!.head.notch, stop)).toBeLessThan(NEAR);
    expect(ink).toHaveLength(1);
    expect(across(ink[0]!)[1] - stop.x).toBeLessThan(PEN / 2);
    // Its point a tuck past where the arc goes under, to within the arc's bend over a head's reach.
    expect(apart(head!.head.tip, alongArc(OUT, goesUnder + TUCK))).toBeLessThan(0.05 * size);
    expect(arrowheadReach(size)).toBeGreaterThan(TUCK);
  });

  it('keeps its head where it is when its tip is in front, and draws only what is', () => {
    const { ink, head } = leftOut({ ...valley, ...under(0, 0.4) })!;
    expect(head!.head).toEqual(front.head);
    expect(ink).toHaveLength(1);
    expect(across(ink[0]!)[0]).toBeCloseTo(alongArc(OUT, 0.4 * arcLength(OUT)).x, 0);
  });

  it('runs its head on under a flap it stops just short of, and leaves one short of any other as laid', () => {
    const end = alongArc(OUT, arcLength(OUT)).x;
    const near = leftOut({ ...valley, ...under(1, 1, rightOf((end + 2) / 200)) })!.head!;
    expect(near.head.tip.x).toBeGreaterThan(end + 2);
    expect(near.head.tip.x).toBeLessThan(end + 2 + TUCK + NEAR);
    expect(near.head.notch.x).toBeLessThan(end);
    const far = leftOut({ ...valley, ...under(1, 1, rightOf((end + 10) / 200)) })!.head!;
    expect(far.head).toEqual(front.head);
  });

  it('draws nothing with nothing in front, and between two stretches under the paper only what is', () => {
    expect(leftOut({ ...valley, ...under(0, 1) })).toBeNull();
    const { ink } = leftOut({
      ...valley,
      hidden: [
        [0, 0.3],
        [0.7, 1],
      ],
      goesUnder: [
        { cover: [], edge: 0 },
        { cover: [], edge: 0 },
      ],
    })!;
    expect(ink).toHaveLength(1);
    expect(across(ink[0]!)[0]).toBeCloseTo(alongArc(OUT, 0.3 * arcLength(OUT)).x, 0);
  });

  it('has a mountain arrow’s one barb off the same side wherever its head is laid', () => {
    const whole = pathArrowDrawn(STRAIGHT, 'mountain', PROJECT, [])!;
    const tail = leftOut({ ...straight('mountain'), ...under(0, 0.25) })!.head!;
    expect(tail).toMatchObject({ head: whole.head, mountain: whole.inside });
    const barb = ({ head, mountain }: { head: typeof whole.head; mountain: SvgPoint | null }) =>
      Math.sign(arrowheadCorners(head, mountain)[1]!.y - head.tip.y);
    const tip = leftOut({ ...straight('mountain'), ...under(0.5, 1) })!.head!;
    expect(barb(tip)).toBe(barb(tail));
    expect(tip.head.tip.x).toBeCloseTo(100 + TUCK, 6);
  });
});

describe('a fold-and-unfold arrow left out under the paper at its tail', () => {
  const front = foldArrowDrawn(OUT, PROJECT, [])!;
  const size = arrowheadSize(OUT, PROJECT);
  const back = front.wholeBack;

  it('tucks its head under where its return goes under, not where its stroke out does', () => {
    // Under everything left of the edge, a way along from the tail at 0.2.
    const edge = 0.45;
    const edgePx = PROJECT([edge, 0]).x;
    const outUnder = crossing((at) => alongArc(OUT, at), edgePx, 0, arcLength(OUT));
    const { ink, head } = leftOut({
      ...unfold,
      ...under(0, outUnder / arcLength(OUT), leftOf(edge)),
    })!;
    const backUnder = crossing((at) => alongArc(back, at), edgePx, 0, arcLength(back));
    const stop = backUnder + TUCK - arrowheadReach(size);
    expect(apart(head!.head.notch, alongArc(back, stop))).toBeLessThan(NEAR);
    // Its point under the paper, a tuck past the edge to within the return's bend.
    expect(head!.head.tip.x).toBeLessThan(edgePx);
    expect(apart(head!.head.tip, alongArc(back, backUnder + TUCK))).toBeLessThan(0.05 * size);
    // Its stroke out from the edge on, and its return from beside its tip to the head.
    const [going, returning] = ink;
    expect(ink).toHaveLength(2);
    expect(across(going!)[0]).toBeGreaterThan(edgePx - NEAR);
    expect(across(going!)[0]).toBeLessThan(edgePx + PEN);
    expect(across(returning!)[0]).toBeLessThan(head!.head.notch.x + PEN);
    // The share its stroke out goes under at would have stopped the return short of the edge.
    const byShare = (1 - outUnder / arcLength(OUT)) * arcLength(back);
    expect(backUnder - byShare).toBeGreaterThan(TUCK / 2);
  });

  it('keeps its return and its head as laid where the return’s end is under none of that paper', () => {
    const { head } = leftOut({ ...unfold, ...under(0, 0.1, between(2, 3)) })!;
    expect(head!.head).toEqual(front.head);
    expect(leftOut({ ...unfold, ...under(0, 1, leftOf(0.3)) })).toBeNull();
  });

  it('tucks its head as far along its return as its stroke out goes under at a fold line', () => {
    const { head } = leftOut({ ...unfold, ...under(0, 0.4) })!;
    const stop = 0.6 * arcLength(back) + TUCK - arrowheadReach(size);
    expect(apart(head!.head.notch, alongArc(back, stop))).toBeLessThan(NEAR);
  });

  it('finds where its return goes under a slanted edge as well on a large picture as a small one', () => {
    // An edge so slanted that the return crosses it well before the stroke out does.
    const slanted: PaperCover = [
      [
        [0.1, 0.1],
        [2, 0.95],
        [2, 2],
        [0.1, 2],
      ],
    ];
    for (const scale of [200, 1000]) {
      const project = createOverlayProjector(
        { origin: [0, 0], ex: [scale, 0], ey: [0, -scale] },
        1.25
      );
      const out = foldArrowArc([0.2, 0.2], [0.8, 0.2], [0.5, -0.6])!;
      const { ink } = arrowUnder(
        { kind: 'fold-arrow', out, ...under(0.02, 0.3, slanted), leftOut: true },
        project,
        []
      )!;
      const edgeAt = (x: number) => -(0.1 + ((x / scale - 0.1) * 0.85) / 1.9) * scale;
      for (const { x, y } of ink.flat()) expect(y - edgeAt(x)).toBeGreaterThan(-NEAR);
    }
  });
});

describe('an arrow along a path left out under the paper', () => {
  it('stops where it goes under, its point a tuck past there', () => {
    const { ink, head } = leftOut({ ...straight('valley'), ...under(0.5, 1) })!;
    expect(head!.head.tip.x).toBeCloseTo(100 + TUCK, 6);
    expect(head!.head.tip.y).toBeCloseTo(-100, 6);
    const { head: size } = pathArrowSizes(120, PROJECT);
    expect(head!.head.notch.x).toBeCloseTo(100 + TUCK - arrowheadReach(size), 6);
    expect(ink).toHaveLength(1);
  });

  it('tucks a fold-and-unfold arrow’s head under where its return goes under the paper over its tail', () => {
    // Under everything left of 0.3, 60 px: a sixth of the way along.
    const { ink, head } = leftOut({ ...straight('fold-unfold'), ...under(0, 1 / 6, leftOf(0.3)) })!;
    // Its return runs back beside its stroke out, near enough straight there.
    expect(head!.head.tip.x).toBeCloseTo(60 - TUCK, 1);
    expect(ink).toHaveLength(2);
    expect(across(ink[0]!)[0]).toBeCloseTo(60, 2);
  });

  it('runs its head on under a flap it stops just short of, at a fold-and-unfold arrow’s tail too', () => {
    // Its tip at 160 px, and the flap 2 px past it.
    const near = leftOut({ ...straight('valley'), ...under(1, 1, rightOf(0.81)) })!;
    expect(near.head!.head.tip.x).toBeCloseTo(162 + TUCK, 2);
    const far = leftOut({ ...straight('valley'), ...under(1, 1, rightOf(0.85)) })!;
    expect(far.head!.head).toEqual(pathArrowDrawn(STRAIGHT, 'valley', PROJECT, [])!.head);
    const [end] = pathArrowDrawn(STRAIGHT, 'fold-unfold', PROJECT, [])!.wholeBack!.at(-1)!;
    const back = leftOut({ ...straight('fold-unfold'), ...under(0, 0, leftOf((end - 2) / 200)) })!;
    expect(back.head!.head.tip.x).toBeCloseTo(end - 2 - TUCK, 1);
  });

  it('starts a fold-and-unfold arrow’s stroke out where the arrow drawn whole does, at its tail when it starts there', () => {
    // Under a flap across its middle, its tail and its tip in front.
    const starts = [false, true].map((fromTail) => {
      const { ink } = leftOut({
        ...straight('fold-unfold'),
        ...under(0.4, 0.6),
        ...(fromTail ? { fromTail } : {}),
      })!;
      const [whole] = pathArrowDrawn(
        STRAIGHT,
        'fold-unfold',
        PROJECT,
        [],
        undefined,
        false,
        fromTail
      )!.shaft!;
      const [start] = across(ink[0]!);
      // A round cap past its end.
      expect(start).toBeCloseTo(whole![0][0] - PEN / 2, 1);
      return start;
    });
    expect(starts[1]).toBeCloseTo(40 - PEN / 2, 1);
    expect(starts[0]! - starts[1]!).toBeGreaterThan(1);
  });
});

describe('an arrow in dots under the paper', () => {
  /** An arrow whose head is under everything right of `edge`, in the sheet's units. */
  const headUnder = (primitive: ArrowPrimitive, edge: number) =>
    drawn({
      ...primitive,
      ...under((edge - 0.2) / 0.6, 1, rightOf(edge)),
      headDotted: true,
    } as ArrowPrimitive)!;

  it('stops solid at the paper’s edge, and its dots are all past it', () => {
    for (const fold of ['valley', 'mountain'] as const) {
      const arrow = headUnder(straight(fold), 0.5);
      expect(arrow.head).toBeNull();
      const [stroke, ...more] = strokesOf(arrow);
      expect(more).toEqual([]);
      expect(across(stroke!)[1]).toBeCloseTo(100, 2);
      const [first, last] = across(dotsOf(arrow));
      expect(first - 100).toBeGreaterThan(PEN);
      expect(first - 100).toBeLessThan(3 * PEN);
      // One on its tip, 160 px along.
      expect(last).toBeCloseTo(160, 6);
    }
  });

  it('has one dot on each corner of its head, and a fold arrow’s the same to either side of it', () => {
    const [whole] = (['valley', 'mountain'] as const).map((fold) => {
      const { head, inside } = pathArrowDrawn(STRAIGHT, fold, PROJECT, [])!;
      const dots = dotsOf(headUnder(straight(fold), 0.5));
      const on = (at: SvgPoint) => dots.filter((dot) => apart(dot, at) < 0.5 * PEN).length;
      const [tip, barb, , other] = arrowheadCorners(head, fold === 'mountain' ? inside : null);
      expect([tip!, barb!, ...(other ? [other] : [])].map(on)).toEqual(other ? [1, 1, 1] : [1, 1]);
      return dots;
    });
    // Mirrored in the line it runs along, 100 px down.
    for (const { x, y } of whole!)
      expect(whole!.some((dot) => apart(dot, { x, y: -200 - y }) < 1e-6)).toBe(true);
  });

  it('lays a head that would stop at an edge far enough on for the dot on its tip to be clear of it', () => {
    // Its tip a hair past the edge, 160 px along.
    const arrow = headUnder(straight('valley'), 0.798);
    const [, tip] = across(dotsOf(arrow));
    expect(tip).toBeGreaterThan(160);
    expect(tip - 0.798 * 200).toBeGreaterThan(PEN);
  });

  it('is solid where its head reaches past the paper, and nowhere under it', () => {
    // Under a strip that ends by its head's notch, too far back for all of it to be under there.
    const cover = between(0.5, 0.765);
    const arrow = drawn({ ...straight('valley'), ...under(0.5, 1, cover), headDotted: true })!;
    expect(arrow.head).toMatchObject({ over: { cover }, under: false });
    for (const { x } of dotsOf(arrow)) expect(x).toBeLessThan(0.765 * 200 - PEN / 2);
  });

  it('has a head too small for dots solid there, with the paper’s face inside a mountain fold’s', () => {
    const tiny: DiagramCubic[] = [
      [
        [0.5, 0.5],
        [0.51, 0.5],
        [0.53, 0.5],
        [0.54, 0.5],
      ],
    ];
    for (const fold of ['valley', 'mountain'] as const) {
      const arrow = { kind: 'path-arrow', path: tiny, fold } as const;
      const whole = pathArrowDrawn(tiny, fold, PROJECT, [])!;
      const hidden = { ...under(0, 1, between(-1, 2)), headDotted: true } as const;
      expect(drawn({ ...arrow, ...hidden })!.head).toMatchObject({
        head: whole.head,
        under: true,
        over: null,
      });
      expect(drawn({ ...arrow, ...hidden, constantHead: true })!.head).toBeNull();
    }
  });

  it('shares one row by a fold-and-unfold arrow’s turn, no two dots nearer than the rest', () => {
    const arrow = drawn({ ...unfold, ...under(0.6, 1, rightOf(0.57)) })!;
    const dots = dotsOf(arrow);
    expect(dots.length).toBeGreaterThan(10);
    const nearest = dots.map((a, i) =>
      Math.min(...dots.flatMap((b, j) => (i === j ? [] : [apart(a, b)])))
    );
    expect(Math.min(...nearest)).toBeGreaterThan(1.5 * PEN);
    // Its head at the tail's end, in front.
    expect(arrow.head).toMatchObject({ under: false, over: null });
  });

  it('cuts a pleat arrow at every edge its bolt crosses', () => {
    const pleat = {
      kind: 'pleat-arrow',
      from: [0.2, 0.5],
      to: [0.8, 0.5],
      kinks: 1,
      mirrored: false,
    } as const;
    const bolt = drawn({ ...pleat, ...under(0, 1, between(-1, 2)) })!;
    expect(strokesOf(bolt)).toEqual([]);
    // Under everything right of its middle, where it doubles back over the edge.
    const half = drawn({ ...pleat, ...under(0.5, 1, rightOf(0.5)), headDotted: true })!;
    const solid = strokesOf(half);
    expect(solid.length).toBeGreaterThan(0);
    for (const outline of solid) expect(across(outline)[1]).toBeLessThan(100 + NEAR);
    for (const { x } of dotsOf(half)) expect(x).toBeGreaterThan(100 + PEN / 2);
  });
});
