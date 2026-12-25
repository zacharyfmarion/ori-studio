import { describe, expect, it } from 'vitest';
import { flattenPath, type Cubic, type Vec2 } from '../cubicBezier';
import { arrowInParts, type ArrowPart } from './arrowParts';
import { apart } from './outlineDots';
import {
  whiteArrowBand,
  whiteArrowOutline,
  whiteArrowSize,
  type SvgPoint,
  type WhiteArrowTail,
} from './stepDiagramGeometry';

const SIZE = whiteArrowSize('regular', { ink: 1 });
const WIDE = whiteArrowSize('wide', { ink: 1 });
const TAILS = ['pointed', 'square', 'cleft'] as const;
const FLATNESS = 0.01;

const line = ([ax, ay]: Vec2, [bx, by]: Vec2): Cubic => {
  const at = (share: number): Vec2 => [ax + (bx - ax) * share, ay + (by - ay) * share];
  return [at(0), at(1 / 3), at(2 / 3), at(1)];
};
/** Straight across, 100 long, its middle at a height of 50. */
const STRAIGHT: Cubic[] = [line([0, 50], [100, 50])];
/** Round to the left and back: an arrow that curls. */
const CURL: Cubic[] = [
  [
    [120, 20],
    [0, 10],
    [0, 120],
    [120, 110],
  ],
];
/** Three with a kink tighter than they are wide, inside which their outline has a corner. */
const KINKED: Cubic[] = [
  [
    [28, 20],
    [59, 18],
    [74, 21],
    [36, 29],
  ],
  [
    [46, 80],
    [20, 57],
    [48, 63],
    [33, 86],
  ],
  [
    [14, 15],
    [74, 81],
    [48, 16],
    [54, 68],
  ],
];

function cut(path: readonly Cubic[], tail: WhiteArrowTail = 'square', size = SIZE) {
  const outline = whiteArrowOutline(path, size, tail, FLATNESS)!.map(([x, y]) => ({ x, y }));
  const band = whiteArrowBand(flattenPath(path, FLATNESS), size, tail)!;
  return { outline, ...arrowInParts(outline, band) };
}

const areaOf = (ring: readonly SvgPoint[]) =>
  Math.abs(
    ring.reduce((sum, a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      return sum + a.x * b.y - b.x * a.y;
    }, 0)
  ) / 2;
const longOf = (line: readonly SvgPoint[]) =>
  line.slice(1).reduce((sum, at, i) => sum + apart(line[i]!, at), 0);
const roundOf = (outline: readonly SvgPoint[]) => longOf([...outline, outline[0]!]);
const sidesLong = ({ sides = [] }: ArrowPart) => sides.reduce((sum, side) => sum + longOf(side), 0);
const reachOf = (points: readonly SvgPoint[]): Vec2 => {
  const xs = points.map(({ x }) => x);
  return [Math.min(...xs), Math.max(...xs)];
};

/** Points along a line, four between any two of its corners. */
const along = (corners: readonly SvgPoint[]) =>
  corners.slice(1).flatMap((b, i) => {
    const a = corners[i]!;
    return [0.2, 0.4, 0.6, 0.8].map((share) => ({
      x: a.x + (b.x - a.x) * share,
      y: a.y + (b.y - a.y) * share,
    }));
  });
/** How far a point is off an outline. */
const offOf = (outline: readonly SvgPoint[], { x, y }: SvgPoint) =>
  Math.min(
    ...outline.map((a, i) => {
      const b = outline[(i + 1) % outline.length]!;
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const share = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1);
      const on = Math.min(Math.max(share, 0), 1);
      return apart({ x, y }, { x: a.x + dx * on, y: a.y + dy * on });
    })
  );

describe('a white arrow cut in parts', () => {
  it('is the outline it was, all of it to be drawn, where it is not cut', () => {
    const arrow = cut(STRAIGHT);
    expect(arrow.part(0, arrow.length)).toEqual({ outline: arrow.outline });
    expect(arrow.part(0, arrow.length).outline).toBe(arrow.outline);
  });

  it('is cut square across, and each part is drawn round but for its cuts', () => {
    const arrow = cut(STRAIGHT);
    const half = SIZE.neck / 2;
    const [tail, middle, tip] = [arrow.part(0, 40), arrow.part(40, 60), arrow.part(60, 100)];
    const from = (start: number, end: number) => [expect.closeTo(start, 9), expect.closeTo(end, 9)];
    expect(reachOf(tail.outline)).toEqual(from(0, 40));
    expect(reachOf(middle.outline)).toEqual(from(40, 60));
    expect(reachOf(tip.outline)).toEqual(from(60, 100));
    // Round its tail, and round its head, in one line; along either side of what is between.
    expect(tail.sides).toHaveLength(1);
    expect(tip.sides).toHaveLength(1);
    expect(sidesLong(tail)).toBeCloseTo(40 + 2 * half + 40, 9);
    expect(middle.sides!.map(longOf)).toEqual([expect.closeTo(20, 9), expect.closeTo(20, 9)]);
    expect(areaOf(middle.outline)).toBeCloseTo(20 * 2 * half, 9);
  });

  it('has all of the arrow in its parts, once, wherever it is cut and however it bends', () => {
    for (const path of [STRAIGHT, CURL])
      for (const tail of TAILS) {
        const arrow = cut(path, tail);
        const { outline, length, notch } = arrow;
        for (let one = notch + 1; one < length; one += 7.3)
          for (const other of [one + 0.4, (one + length) / 2]) {
            const cuts = [0, one, Math.min(other, length), length];
            const parts = cuts.slice(1).map((to, i) => arrow.part(cuts[i]!, to));
            const sum = (of: (part: ArrowPart) => number) =>
              parts.reduce((all, part) => all + of(part), 0);
            // Its pen is 1 wide: neither is out by as much as would show.
            expect(Math.abs(sum(sidesLong) - roundOf(outline))).toBeLessThan(0.02);
            expect(Math.abs(sum(({ outline }) => areaOf(outline)) - areaOf(outline))).toBeLessThan(
              0.1
            );
          }
      }
  });

  it('has no line across it, wherever it is cut near a kink tighter than it is wide', () => {
    for (const path of KINKED)
      for (const tail of TAILS) {
        const { outline, length, notch, part } = cut([path], tail, WIDE);
        const cuts = Array.from({ length: 17 }, (_, i) => (length * i) / 16);
        const ends = [0, ...cuts.filter((at) => at > notch)];
        const drawn = ends.slice(1).flatMap((to, i) => part(ends[i]!, to).sides!.flatMap(along));
        expect(Math.max(...drawn.map((point) => offOf(outline, point)))).toBeLessThan(0.4);
      }
  });

  it('runs on past a cut along its sides, and not past its ends', () => {
    const arrow = cut(STRAIGHT);
    const [start, end] = reachOf(arrow.part(40, 60, 1.5).outline);
    expect(start).toBeCloseTo(38.5, 9);
    expect(end).toBeCloseTo(61.5, 9);
    expect(reachOf(arrow.part(0, 40, 1.5).outline)[0]).toBeCloseTo(0, 9);
    // Round a corner on its way, not across it: here into its head, and back out along the barb.
    const neck = 100 - SIZE.headLength;
    const { sides } = arrow.part(neck - 10, neck - 1, 3);
    for (const side of sides!) {
      expect(longOf(side)).toBeCloseTo(9 + 2 * 3, 6);
      expect(Math.max(...side.map(({ x }) => x))).toBeCloseTo(neck, 2);
    }
    // As far as its tip, and its tail, and no further.
    expect(areaOf(arrow.part(0, 99.9, 50).outline)).toBeCloseTo(areaOf(arrow.outline), 6);
  });

  it('can be cut anywhere past the notch of a cleft tail', () => {
    const { outline, notch, part } = cut(STRAIGHT, 'cleft');
    // On its middle, the deepest point of the cleft.
    const deepest = outline.filter(({ x, y }) => Math.abs(y - 50) < 1e-6 && x < 99)[0]!;
    expect(notch).toBeCloseTo(deepest.x, 2);
    expect(part(0, notch).outline).toContainEqual(deepest);
    expect(cut(STRAIGHT).notch).toBe(0);
  });

  it('has each point round it on one part', () => {
    for (const path of [STRAIGHT, CURL]) {
      const { outline, length, isOn } = cut(path);
      const at = 0.45 * length;
      const [inTail, inTip] = [isOn(0, at), isOn(at, length)];
      const sides = outline.map((a, i) => {
        const b = outline[(i + 1) % outline.length]!;
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      });
      expect(sides.every((point) => inTail(point) !== inTip(point))).toBe(true);
      expect(sides.filter(inTail).length).toBeGreaterThan(0);
      expect(sides.every(isOn(0, length))).toBe(true);
    }
    expect(cut(STRAIGHT).isOn(0, 45)({ x: 44, y: 50 + SIZE.neck / 2 })).toBe(true);
    expect(cut(STRAIGHT).isOn(0, 45)({ x: 46, y: 50 + SIZE.neck / 2 })).toBe(false);
  });
});
