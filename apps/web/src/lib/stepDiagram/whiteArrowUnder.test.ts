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
import { whiteArrowInk, WHITE_ARROW_TUCK, type WhiteArrowInk } from './whiteArrowUnder';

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
const tipOf = ({ outline }: WhiteArrowInk) => Math.max(...outline.map(({ x }) => x));
const widthOf = ({ outline }: WhiteArrowInk) =>
  Math.max(...outline.map(({ y }) => y)) - Math.min(...outline.map(({ y }) => y));
const drawn = (primitive: ReturnType<typeof arrow>) => whiteArrowInk(primitive, project)!;
const ends = (points: readonly SvgPoint[]) =>
  [points[0]!, points[points.length - 1]!].map(({ x, y }) => [x, y].map((v) => +v.toFixed(3)));

describe('a white arrow under the paper', () => {
  it('is, in front, the outline it always was', () => {
    for (const tail of ['pointed', 'square', 'cleft'] as const)
      for (const width of ['narrow', 'regular', 'wide'] as const) {
        const primitive = arrow(undefined, { tail, width });
        expect(drawn(primitive)).toEqual({
          outline: whiteArrowDrawn(primitive.path, width, tail, project),
          dotted: [],
        });
      }
  });

  it('is the same outline, dotted where the paper is over it, a run from each of its corners to the next', () => {
    const { outline, dotted } = drawn(arrow({ cover: [PAPER], tip: TIP }));
    expect(outline).toEqual(drawn(arrow()).outline);
    const { neck, headWidth } = whiteArrowSize('regular', project);
    const [middle, half, barb, back] = [Y * 200, neck / 2, headWidth / 2, 120 - HEAD];
    const sides = [
      [
        [120, middle],
        [back, middle + barb],
      ],
      [
        [back, middle + barb],
        [back, middle + half],
      ],
      [
        [back, middle + half],
        [EDGE, middle + half],
      ],
      [
        [EDGE, middle - half],
        [back, middle - half],
      ],
      [
        [back, middle - half],
        [back, middle - barb],
      ],
      [
        [back, middle - barb],
        [120, middle],
      ],
    ];
    const near = (at: number[]) => at.map((v) => expect.closeTo(v, 3));
    expect(dotted.map(({ points }) => ends(points))).toEqual(sides.map((side) => side.map(near)));
    for (const { points, length } of dotted) {
      const [[ax, ay], [bx, by]] = ends(points) as [[number, number], [number, number]];
      expect(length).toBeCloseTo(Math.hypot(bx - ax, by - ay), 2);
    }
  });

  it('is dotted once where two faces over it overlap or meet', () => {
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
    const [one, two] = [[PAPER], [left!, right!]].map(
      (cover) => drawn(arrow({ cover, tip: TIP })).dotted
    );
    const near = one!.map(({ length }) => expect.closeTo(length, 6));
    expect(two!.map(({ length }) => length)).toEqual(near);
  });

  it('dots a curved side as one run, however many lines it is drawn in', () => {
    const bent = {
      ...arrow({
        cover: [
          [
            [-1, 1],
            [2, 1],
            [2, -2],
            [-1, -2],
          ],
        ],
        tip: 0,
      }),
      path: [
        [
          [0.1, -0.4],
          [0.2, -0.1],
          [0.5, -0.1],
          [0.6, -0.4],
        ],
      ] as const,
    };
    const { outline, dotted } = drawn(bent);
    expect(outline.length).toBeGreaterThan(20);
    // Its two long sides, its tail, and the four of its head.
    expect(dotted).toHaveLength(7);
  });

  it('reaches at least a quarter of its head past the edge, run straight on if it stops nearer', () => {
    for (const past of [0.5, 0, -2]) {
      // Its tip `past` over the edge, or short of it.
      const long = EDGE - 20 + past;
      const under = { cover: [PAPER], tip: (EDGE - 20) / long };
      const laid = drawn(arrow(under, { long }));
      expect(tipOf(laid)).toBeCloseTo(EDGE + WHITE_ARROW_TUCK * HEAD, 6);
      expect(widthOf(laid)).toBeCloseTo(widthOf(drawn(arrow())), 6);
      expect(laid.dotted).toHaveLength(2);
    }
    // One that is far enough past it already is not moved.
    expect(tipOf(drawn(arrow({ cover: [PAPER], tip: TIP })))).toBeCloseTo(120, 6);
  });

  it('ends a quarter of its head past the edge when it is left out there, at its own size', () => {
    const left = drawn(arrow({ cover: [PAPER], tip: TIP, leftOut: true }));
    expect(left.dotted).toEqual([]);
    expect(tipOf(left)).toBeCloseTo(EDGE + WHITE_ARROW_TUCK * HEAD, 6);
    expect(widthOf(left)).toBeCloseTo(widthOf(drawn(arrow())), 6);
    // Its tail alone under the paper: the whole arrow, for the paper to clip.
    const tail = drawn(arrow({ cover: [PAPER], leftOut: true }));
    expect(tail).toEqual({ outline: drawn(arrow()).outline, dotted: [] });
  });

  it('is drawn smaller, left out, where what is in front is too short, as any short one is', () => {
    const { neck, headLength, headWidth } = whiteArrowSize('regular', project);
    const at = (edge: number) => drawn(arrow({ cover: [PAPER], tip: edge / LONG, leftOut: true }));
    // Three quarters of its head, and the least shaft a short arrow in front has.
    const enough = 0.75 * headLength + 1.5 * neck;
    expect(widthOf(at(enough + 0.1))).toBeCloseTo(headWidth, 6);
    const small = at(enough / 2);
    expect(widthOf(small)).toBeCloseTo(headWidth / 2, 6);
    expect(tipOf(small)).toBeCloseTo(20 + enough / 2 + (WHITE_ARROW_TUCK * headLength) / 2, 6);
    const short = drawn(arrow(undefined, { long: (headLength + 1.5 * neck) / 2 }));
    expect(widthOf(short)).toBeCloseTo(widthOf(small), 6);
  });

  it('is not drawn at all where it is left out from its tail on', () => {
    expect(whiteArrowInk(arrow({ cover: [PAPER], tip: 0, leftOut: true }), project)).toBeNull();
    expect(drawn(arrow({ cover: [PAPER], tip: 0 })).dotted).not.toEqual([]);
  });
});
