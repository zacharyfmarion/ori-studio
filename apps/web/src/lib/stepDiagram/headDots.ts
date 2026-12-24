/**
 * A fold arrow's head in dots, as it is drawn under the paper.
 *
 * A head is only a few pens long, so the dots of its two long sides are nearer
 * each other than a stroke's. Its tip has one dot, turned the way the arrow
 * points, as have each barb and its notch, where the dots of its stroke stop.
 * Where its sides run too near each other for a row each, a whole head's share
 * one, and a mountain fold's half head has only that of its slant side.
 *
 * Pure.
 */
import { apart, dotsAlong, isClear, spaced, unit, type OutlineDot } from './outlineDots';
import { HIDDEN_STROKE_DASH, type SvgPoint } from './stepDiagramGeometry';

/** How far apart the dots from a barb to the tip are, in pens. */
const DOT_EVERY = 2;
/** How far apart those of its back, and of a half head's straight side, are: a hidden stroke's. */
const STROKE_DOT_EVERY = HIDDEN_STROKE_DASH[0] + HIDDEN_STROKE_DASH[1];
/** How finely a half head's straight side is gone along for where its dots can start and end, in pens. */
const STEP = 1 / 8;

/**
 * The dots of a head that are `held`, `corners` its corners in order from its
 * tip (`arrowheadCorners`), in a pen `pen` wide.
 */
export function headDots(
  corners: readonly SvgPoint[],
  pen: number,
  held: (dot: OutlineDot) => boolean
): OutlineDot[] {
  const [tip, barb, notch, other] = corners as [SvgPoint, SvgPoint, SvgPoint, SvgPoint?];
  const along = unit({ x: tip.x - notch.x, y: tip.y - notch.y });
  const side = (from: SvgPoint, to: SvgPoint) => dotsAlong([from, to], DOT_EVERY * pen);
  const back = (from: SvgPoint, to: SvgPoint) =>
    dotsAlong([from, to], STROKE_DOT_EVERY * pen).slice(1, -1);
  if (!other) {
    const slant = [{ at: tip, along }, ...side(barb, tip).slice(0, -1)];
    const straight = rowClearOf(slant, [notch, tip], pen, held);
    const inTurn = [...slant, ...straight, ...back(barb, notch)];
    return spaced(
      inTurn.map((dot) => [dot].filter(held)),
      pen
    );
  }
  const pairs = (left: readonly OutlineDot[], right: readonly OutlineDot[]) =>
    left.map((a, k): OutlineDot[] => {
      const b = right[k]!;
      if (isClear(a.at, [b], pen)) return [a, b];
      return [{ at: { x: (a.at.x + b.at.x) / 2, y: (a.at.y + b.at.y) / 2 }, along }];
    });
  const sides = pairs(side(barb, tip), side(other, tip));
  const [barbs, point] = [sides[0]!, sides[sides.length - 1]!];
  const between = [
    ...sides.slice(1, -1).reverse(),
    ...pairs(back(barb, notch), back(other, notch)),
  ];
  const inTurn = [point, barbs, [{ at: notch, along }], ...between];
  return spaced(
    inTurn.map((dots) => dots.filter(held)),
    pen
  );
}

/**
 * A row along a side from where it is `held`, on as far as it is clear of some
 * other dots: only its first, with no room for two.
 */
function rowClearOf(
  others: readonly OutlineDot[],
  side: readonly SvgPoint[],
  pen: number,
  held: (dot: OutlineDot) => boolean
): OutlineDot[] {
  const places = dotsAlong(side, STEP * pen).filter(held);
  const [first, last] = [places[0], places.filter(({ at }) => isClear(at, others, pen)).pop()];
  if (!first || !last) return [];
  if (apart(first.at, last.at) < DOT_EVERY * pen) return [first];
  return dotsAlong([first.at, last.at], STROKE_DOT_EVERY * pen);
}
