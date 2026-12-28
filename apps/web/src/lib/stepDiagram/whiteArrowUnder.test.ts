import { describe, expect, it } from 'vitest';
import type { DiagramWhiteArrowWidth } from './diagramInk';
import {
  createOverlayProjector,
  whiteArrowSize,
  type DiagramCubic,
  type SvgPoint,
  type WhiteArrowTail,
} from './stepDiagramGeometry';
import type { PaperCover, StepDiagramPrimitive, WhiteArrowUnder } from './stepDiagramModel';
import { apart } from './outlineDots';
import { WHITE_ARROW_TUCK, whiteArrowInk, whiteArrowLaid } from './whiteArrowUnder';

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
/** Under some paper that can hide all of it, its tip from so far along it. */
const underPaper = (tip?: number, cover: PaperCover = [PAPER]): WhiteArrowUnder => ({
  papers: [{ cover, edge: 0, part: [0, 1] }],
  ...(tip === undefined ? {} : { tip }),
});
const HEAD = whiteArrowSize('regular', project).headLength;
/** The pen it is drawn in. */
const PEN = 1;
const laid = (primitive: ReturnType<typeof arrow>) => whiteArrowLaid(primitive, project)!;
const tipOf = (outline: readonly SvgPoint[]) => Math.max(...outline.map(({ x }) => x));
const widthOf = (outline: readonly SvgPoint[]) =>
  Math.max(...outline.map(({ y }) => y)) - Math.min(...outline.map(({ y }) => y));
/** The middles of its dots. */
const dotsOf = (primitive: ReturnType<typeof arrow>) =>
  (whiteArrowInk(primitive, project, PEN)?.dots ?? []).map(({ at }) => at);

describe('a white arrow under the paper', () => {
  it('is the same outline, a dot on each corner of what the paper is over, and even gaps between', () => {
    const under = underPaper(TIP);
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
      dotsOf(arrow(underPaper(TIP, cover)))
    );
    expect(two).toEqual(one);
  });

  it('reaches at least a quarter of its head past the edge, run straight on if it stops nearer', () => {
    for (const past of [0.5, 0, -2]) {
      // Its tip `past` over the edge, or short of it.
      const long = EDGE - 20 + past;
      const under = arrow(underPaper((EDGE - 20) / long), { long });
      const tip = EDGE + WHITE_ARROW_TUCK * HEAD;
      expect(tipOf(laid(under))).toBeCloseTo(tip, 6);
      expect(widthOf(laid(under))).toBeCloseTo(widthOf(laid(arrow())), 6);
      // With a dot on it.
      expect(dotsOf(under).some((dot) => apart(dot, { x: tip, y: Y * 200 }) < PEN / 2)).toBe(true);
    }
    // One that is far enough past it already is not moved.
    expect(tipOf(laid(arrow(underPaper(TIP))))).toBeCloseTo(120, 6);
  });

  it('ends a quarter of its head past the edge when it is left out there, at its own size', () => {
    const left = arrow({ ...underPaper(TIP), leftOut: true });
    expect(dotsOf(left)).toEqual([]);
    expect(tipOf(laid(left))).toBeCloseTo(EDGE + WHITE_ARROW_TUCK * HEAD, 6);
    expect(widthOf(laid(left))).toBeCloseTo(widthOf(laid(arrow())), 6);
    // Its tail alone under the paper: the whole arrow, for the paper to clip.
    const tail = arrow({ ...underPaper(), leftOut: true });
    expect(laid(tail)).toEqual(laid(arrow()));
    expect(dotsOf(tail)).toEqual([]);
  });

  it('is drawn smaller, left out, where what is in front is too short, as any short one is', () => {
    const { neck, headLength, headWidth } = whiteArrowSize('regular', project);
    const at = (edge: number) => laid(arrow({ ...underPaper(edge / LONG), leftOut: true }));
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
    expect(laid(arrow({ ...underPaper(0), leftOut: true }))).toBeNull();
    expect(dotsOf(arrow(underPaper(0)))).not.toEqual([]);
  });
});

describe('a white arrow that curls back over the paper one of its ends is under', () => {
  /** Three legs of 90: out to the left along 20, down, and back to the right along 110. */
  const CORNERS = [
    [0.6, -0.1],
    [0.15, -0.1],
    [0.15, -0.55],
    [0.6, -0.55],
  ] as const;
  const curl = (under?: WhiteArrowUnder) => ({
    ...arrow(under),
    path: CORNERS.slice(1).map((b, i): DiagramCubic => [CORNERS[i]!, CORNERS[i]!, b, b]),
  });
  const MIDDLE = 65;
  /** Over the last 40 of either end, from 80 on. */
  const RIGHT: PaperCover = [
    [
      [0.4, 1],
      [2, 1],
      [2, -2],
      [0.4, -2],
    ],
  ];
  const paper = (from: number, to: number, cover = RIGHT) => ({
    cover,
    edge: 0,
    part: [from, to] as const,
  });
  const TIP_FROM = 230 / 270;
  const inkOf = (under: WhiteArrowUnder) => whiteArrowInk(curl(under), project, PEN)!;
  const outlines = (under: WhiteArrowUnder) => inkOf(under).parts.map(({ outline }) => outline);
  const ys = (outline: readonly SvgPoint[]) => outline.map(({ y }) => y);

  it('has all of its tail in front, and only its tip dotted, or hidden', () => {
    for (const leftOut of [false, true]) {
      const under: WhiteArrowUnder = {
        papers: [paper(0.5, 1)],
        tip: TIP_FROM,
        ...(leftOut ? { leftOut } : {}),
      };
      const { parts, dots } = inkOf(under);
      expect(parts.map((part) => part.under)).toEqual([[], under.papers]);
      const [tail, tip] = parts.map(({ outline }) => outline);
      // Right to its end, over the paper, and round that; half a pen on past where it is cut.
      expect(tipOf(tail!)).toBeCloseTo(120, 6);
      expect(parts[0]!.sides).toHaveLength(1);
      expect(Math.max(...ys(tail!))).toBeLessThan(MIDDLE + PEN);
      expect(Math.min(...ys(tip!))).toBeGreaterThan(MIDDLE - PEN);
      expect(dots.length > 0).toBe(!leftOut);
      for (const { at } of dots) expect(at.y).toBeGreaterThan(MIDDLE);
    }
  });

  it('has all of its tip in front where its tail is the end under it', () => {
    const under: WhiteArrowUnder = { papers: [paper(0, 0.5)] };
    const { parts, dots } = inkOf(under);
    expect(parts.map((part) => part.under)).toEqual([under.papers, []]);
    expect(tipOf(parts[1]!.outline)).toBeCloseTo(tipOf(laid(curl())), 6);
    expect(dots.length).toBeGreaterThan(0);
    for (const { at } of dots) expect(at.y).toBeLessThan(MIDDLE);
  });

  it('has each end under its own paper with both of them under it, and its dots once', () => {
    const papers = [paper(0, 0.5), paper(0.5, 1)];
    const { parts, dots } = inkOf({ papers, tip: TIP_FROM });
    expect(parts.map((part) => part.under)).toEqual([[papers[0]], [papers[1]]]);
    // As many as the whole of it has under that paper.
    expect(dots).toHaveLength(inkOf({ papers: [paper(0, 1)], tip: TIP_FROM }).dots.length);
  });

  it('is cut half way between what the paper touches of it, wherever its part is said to end there', () => {
    const [one, other] = [0.35, 0.65].map((from) =>
      outlines({ papers: [paper(from, 1)], tip: TIP_FROM })
    );
    expect(one).toHaveLength(2);
    expect(other).toEqual(one);
  });

  it('is cut where that part ends under paper that touches it all the way', () => {
    const everywhere: PaperCover = [
      [
        [-1, 1],
        [2, 1],
        [2, -2],
        [-1, -2],
      ],
    ];
    const [tail, tip, ...more] = outlines({ papers: [paper(0.5, 1, everywhere)], tip: TIP_FROM });
    expect(more).toEqual([]);
    // Across its middle, each over that by half its pen.
    expect(Math.max(...ys(tail!))).toBeCloseTo(MIDDLE + PEN / 2, 6);
    expect(Math.min(...ys(tip!))).toBeCloseTo(MIDDLE - PEN / 2, 6);
  });

  it('stays in one, drawn as it was, under paper that can hide all of it or touches it once', () => {
    const papers = [paper(0, 1)];
    expect(inkOf({ papers, tip: TIP_FROM }).parts).toEqual([
      { outline: laid(curl()), under: papers },
    ]);
    // Across it, straight: half way along, and touched from there on.
    const straight = [{ ...paper(0.2, 1), cover: [PAPER] }];
    expect(
      whiteArrowInk(arrow({ papers: straight, tip: TIP }), project, PEN)!.parts.map(
        ({ outline, sides, under }) => ({ outline, sides, under })
      )
    ).toEqual([{ outline: laid(arrow()), sides: undefined, under: straight }]);
  });

  it('is cut past the notch of a cleft tail, and not in it', () => {
    // Straight across: over the first of its tail, in front of it there, and from 5 along it on.
    const across = (from: number, to: number): PaperCover[number] => [
      [from / 200, 0],
      [to / 200, 0],
      [to / 200, -0.5],
      [from / 200, -0.5],
    ];
    const papers = [paper(0.03, 1, [across(-100, 21), across(25, 200)])];
    const primitive = arrow({ papers, tip: 0.05 }, { tail: 'cleft' });
    const { parts } = whiteArrowInk(primitive, project, PEN)!;
    expect(parts.map(({ under }) => under)).toEqual([[], papers]);
    const [tail, rest] = parts.map(({ outline }) => outline.map(({ x }) => x));
    // Its notch goes in this far, on the middle of its tail.
    const notch = Math.max(
      ...laid(primitive)
        .filter(({ x, y }) => x < 60 && Math.abs(y - Y * 200) < 1e-6)
        .map(({ x }) => x)
    );
    expect(notch).toBeGreaterThan(26);
    expect(tail).toContain(notch);
    expect(Math.min(...rest!)).toBeCloseTo(notch - PEN / 2, 2);
  });
});
