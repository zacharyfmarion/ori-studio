/**
 * A fold arrow's head in dots, as it is drawn under the paper.
 *
 * A head is only a few pens long, so the dots of its two long sides are nearer
 * each other than a stroke's. Its tip has one dot, turned the way the arrow
 * points, as has each barb, and its two sides share one row where they run too
 * near each other for two. A mountain fold's half head has its straight side in
 * the stroke's own row, which runs on to its tip, and the rest clear of that.
 *
 * Pure.
 */
import { dotsAlong, isClear, spaced, unit, type OutlineDot } from './outlineDots';
import { HIDDEN_STROKE_DASH, type SvgPoint } from './stepDiagramGeometry';

/** How far apart the dots from a barb to the tip are, in pens. */
const DOT_EVERY = 2;
/** How far apart those of its back are, clear of the others by the barb: a hidden stroke's. */
const BACK_DOT_EVERY = HIDDEN_STROKE_DASH[0] + HIDDEN_STROKE_DASH[1];
/** The nearest a half head's dots are to the line its stroke's row runs along, in pens. */
const OFF_ROW = 1.2;

/**
 * The dots of a head that are `held`, `corners` its corners in order from its
 * tip (`arrowheadCorners`), in a pen `pen` wide; a half head's but those already
 * in `row`, its stroke's, which goes on to its tip.
 */
export function headDots(
  corners: readonly SvgPoint[],
  pen: number,
  { row, held }: { row: readonly OutlineDot[]; held: (dot: OutlineDot) => boolean }
): OutlineDot[] {
  const [tip, barb, notch, other] = corners as [SvgPoint, SvgPoint, SvgPoint, SvgPoint?];
  const along = unit({ x: tip.x - notch.x, y: tip.y - notch.y });
  const side = (from: SvgPoint, to: SvgPoint) => dotsAlong([from, to], DOT_EVERY * pen);
  const back = (from: SvgPoint, to: SvgPoint) =>
    dotsAlong([from, to], BACK_DOT_EVERY * pen).slice(1, -1);
  if (!other) {
    const clear = ({ at }: OutlineDot) => {
      const off = Math.abs((at.x - notch.x) * along.y - (at.y - notch.y) * along.x);
      return off >= OFF_ROW * pen && isClear(at, row, pen);
    };
    const [corner, ...rest] = side(barb, tip);
    const others = [...rest.slice(0, -1), ...back(barb, notch)].filter(clear);
    return spaced(
      [corner!, ...others].filter(held).map((dot) => [dot]),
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
