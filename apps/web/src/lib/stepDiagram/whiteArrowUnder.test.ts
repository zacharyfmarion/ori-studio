import { describe, expect, it } from 'vitest';
import type { DiagramWhiteArrowWidth } from './diagramInk';
import {
  createOverlayProjector,
  whiteArrowDrawn,
  whiteArrowSize,
  type SvgPoint,
  type WhiteArrowTail,
} from './stepDiagramGeometry';
import type { StepDiagramPrimitive, WhiteArrowUnder } from './stepDiagramModel';
import { apart } from './outlineDots';
import { WHITE_ARROW_TUCK, whiteArrowDots, whiteArrowLaid } from './whiteArrowUnder';

/** A drawing 200 units across at an ink of one, its primitives' y up. */
const project = createOverlayProjector({ origin: [0, 0], ex: [200, 0], ey: [0, -200] }, 1);
const LONG = 100;
/** Straight across it, from 20 to 120, half way down; under paper that starts at 80 unless told otherwise. */
const FROM = 0.1;
const Y = 0.25;
const arrow = (
  under?: WhiteArrowUnder,
  {
    long = LONG,
    width = 'regular',
    tail = 'square',
  }: { long?: number; width?: DiagramWhiteArrowWidth; tail?: WhiteArrowTail } = {}
): Extract<StepDiagramPrimitive, { kind: 'white-arrow' }> => {
  const [a, b] = [
    [FROM, -Y],
    [FROM + long / 200, -Y],
  ] as const;
  const third = (b[0] - a[0]) / 3;
  return {
    kind: 'white-arrow',
    path: [[a, [a[0] + third, -Y], [b[0] - third, -Y], b]],
    width,
    tail,
    fill: 'white',
    ...(under ? { under } : {}),
  };
};
const EDGE = 80;
const PAPER = [
  [0.4, 0],
  [1, 0],
  [1, -0.5],
  [0.4, -0.5],
] as const;
const TIP = (EDGE - 20) / LONG;
const HEAD = whiteArrowSize('regular', project).headLength;
/** The pen it is drawn in. */
const PEN = 1;
const laid = (primitive: ReturnType<typeof arrow>) => whiteArrowLaid(primitive, project)!;
const tipOf = (outline: readonly SvgPoint[]) => Math.max(...outline.map(({ x }) => x));
const widthOf = (outline: readonly SvgPoint[]) =>
  Math.max(...outline.map(({ y }) => y)) - Math.min(...outline.map(({ y }) => y));
/** The middles of its dots. */
const dotsOf = (primitive: ReturnType<typeof arrow>) =>
  whiteArrowDots(laid(primitive), primitive.under!, project, PEN).map(({ at }) => at);

describe('a white arrow under the paper', () => {
  it('is, in front, the outline it always was', () => {
    for (const tail of ['pointed', 'square', 'cleft'] as const)
      for (const width of ['narrow', 'regular', 'wide'] as const) {
        const primitive = arrow(undefined, { tail, width });
        expect(laid(primitive)).toEqual(whiteArrowDrawn(primitive.path, width, tail, project));
      }
  });

  it('is the same outline, a dot on each corner of what the paper is over, and even gaps between', () => {
    const under = { cover: [PAPER], tip: TIP };
    expect(laid(arrow(under))).toEqual(laid(arrow()));
    const { neck, headWidth } = whiteArrowSize('regular', project);
    const [middle, half, barb, back] = [Y * 200, neck / 2, headWidth / 2, 120 - HEAD];
    const dots = dotsOf(arrow(under));
    const corners = [[120, middle]];
    for (const side of [1, -1])
      corners.push([back, middle + side * barb], [back, middle + side * half]);
    for (const [x, y] of corners)
      expect(dots.filter((dot) => apart(dot, { x: x!, y: y! }) < PEN / 2)).toHaveLength(1);
    // Along the shaft, clear of the edge there.
    const along = dots.filter(({ x, y }) => y > middle && x < back - PEN).map(({ x }) => x);
    expect(Math.min(...along)).toBeGreaterThan(EDGE + PEN);
    const gaps = along.slice(1).map((x, i) => Math.abs(x - along[i]!));
    for (const gap of gaps) {
      expect(gap).toBeCloseTo(gaps[0]!, 6);
      expect(gap / PEN).toBeCloseTo(3, 0);
    }
  });

  it('has the same dots where two faces over it overlap or meet', () => {
    const [left, right] = [
      [
        [0.4, 0],
        [0.5, 0],
        [0.5, -0.5],
        [0.4, -0.5],
      ],
      [
        [0.45, 0],
        [1, 0],
        [1, -0.5],
        [0.45, -0.5],
      ],
    ] as [number, number][][];
    const [one, two] = [[PAPER], [left!, right!]].map((cover) =>
      dotsOf(arrow({ cover, tip: TIP }))
    );
    expect(two).toEqual(one);
  });

  it('reaches at least a quarter of its head past the edge, run straight on if it stops nearer', () => {
    for (const past of [0.5, 0, -2]) {
      // Its tip `past` over the edge, or short of it.
      const long = EDGE - 20 + past;
      const under = arrow({ cover: [PAPER], tip: (EDGE - 20) / long }, { long });
      const tip = EDGE + WHITE_ARROW_TUCK * HEAD;
      expect(tipOf(laid(under))).toBeCloseTo(tip, 6);
      expect(widthOf(laid(under))).toBeCloseTo(widthOf(laid(arrow())), 6);
      // With a dot on it.
      expect(dotsOf(under).some((dot) => apart(dot, { x: tip, y: Y * 200 }) < PEN / 2)).toBe(true);
    }
    // One that is far enough past it already is not moved.
    expect(tipOf(laid(arrow({ cover: [PAPER], tip: TIP })))).toBeCloseTo(120, 6);
  });

  it('ends a quarter of its head past the edge when it is left out there, at its own size', () => {
    const left = arrow({ cover: [PAPER], tip: TIP, leftOut: true });
    expect(dotsOf(left)).toEqual([]);
    expect(tipOf(laid(left))).toBeCloseTo(EDGE + WHITE_ARROW_TUCK * HEAD, 6);
    expect(widthOf(laid(left))).toBeCloseTo(widthOf(laid(arrow())), 6);
    // Its tail alone under the paper: the whole arrow, for the paper to clip.
    const tail = arrow({ cover: [PAPER], leftOut: true });
    expect(laid(tail)).toEqual(laid(arrow()));
    expect(dotsOf(tail)).toEqual([]);
  });

  it('is drawn smaller, left out, where what is in front is too short, as any short one is', () => {
    const { neck, headLength, headWidth } = whiteArrowSize('regular', project);
    const at = (edge: number) => laid(arrow({ cover: [PAPER], tip: edge / LONG, leftOut: true }));
    // Three quarters of its head, and the least shaft a short arrow in front has.
    const enough = 0.75 * headLength + 1.5 * neck;
    expect(widthOf(at(enough + 0.1))).toBeCloseTo(headWidth, 6);
    const small = at(enough / 2);
    expect(widthOf(small)).toBeCloseTo(headWidth / 2, 6);
    expect(tipOf(small)).toBeCloseTo(20 + enough / 2 + (WHITE_ARROW_TUCK * headLength) / 2, 6);
    const short = laid(arrow(undefined, { long: (headLength + 1.5 * neck) / 2 }));
    expect(widthOf(short)).toBeCloseTo(widthOf(small), 6);
  });

  it('is not drawn at all where it is left out from its tail on', () => {
    expect(laid(arrow({ cover: [PAPER], tip: 0, leftOut: true }))).toBeNull();
    expect(dotsOf(arrow({ cover: [PAPER], tip: 0 }))).not.toEqual([]);
  });
});
