/**
 * A white arrow's outline cut square across the arrow, for a part of it to be
 * drawn apart from the rest.
 *
 * The outline runs from its tip down one side to its tail and back up the other,
 * so a cut across the arrow is at two places round it, one on each side.
 *
 * Pure.
 */
import { apart } from './outlineDots';
import type { SvgPoint, WhiteArrowBand } from './stepDiagramGeometry';
import { middleOf } from './strokeUnder';

/** Some of an arrow, or all of it. */
export interface ArrowPart {
  /** All round it, to be filled. */
  outline: readonly SvgPoint[];
  /** What of that is the arrow's own outline, to be drawn in the pen, and not a cut: all of it, unless said. */
  sides?: readonly (readonly SvgPoint[])[];
}

export interface ArrowInParts {
  /** How long the arrow is, from its tail to its tip. */
  length: number;
  /** How far along it the notch of its tail goes, where it cannot be cut. */
  notch: number;
  /** The points so far along it that are `past` out from its two sides. */
  across(at: number, past?: number): [SvgPoint, SvgPoint];
  /** What of it is from one distance along it to another, and `past` a cut at either along its sides. */
  part(from: number, to: number, past?: number): ArrowPart;
  /** Whether a point on its outline is on that of such a part. */
  isOn(from: number, to: number): (at: SvgPoint) => boolean;
}

/** A place round an outline: how many corners on from its first, and what share of the way to the next. */
type Place = number;
/** Some of an outline, from one place round it on to another. */
type Stretch = readonly [from: Place, to: Place];

/** How far from its outline the side of an arrow is where a bend has folded it away, in half widths. */
const FOLDED = 1 / 16;
/** How many steps along an arrow it is looked at in for where its side is not. */
const STEPS = 200;

/** An arrow whose `outline`, its corners in order from its tip, is that of `band`. */
export function arrowInParts(outline: readonly SvgPoint[], band: WhiteArrowBand): ArrowInParts {
  const middle = middleOf(band.line.map(([x, y]) => ({ x, y })));
  const { length } = middle;
  const halfAt = halfAlong(band);
  const across = (at: number, past = 0): [SvgPoint, SvgPoint] => {
    const out = halfAt(at) + past;
    return [middle.at(at, out), middle.at(at, -out)];
  };
  const round = outline.length;
  const tail = nearestPlace(outline, middle.at(0), [0, round]).place;
  /** Its side down from its tip, and the one back up to it. */
  const sides: readonly Stretch[] = [
    [0, tail],
    [tail, round],
  ];
  /** Where a cut across it is on each side. */
  const cutAt = (at: number): [Place, Place] => {
    if (at <= 0) return [tail, tail];
    if (at >= length) return [0, round];
    return [cutOn(0, at), cutOn(1, at)];
  };
  const cutOn = (side: 0 | 1, at: number): Place => {
    const near = (along: number, on = sides[side]!) => {
      const { place, far } = nearestPlace(outline, across(along)[side], on);
      return { place, isFolded: far > FOLDED * halfAt(along) };
    };
    const { place, isFolded } = near(at);
    if (!isFolded) return place;
    // Folded away inside a bend tighter than the arrow is wide, which leaves a corner: the cut is at that.
    const past = (step: number): Place => {
      for (let along = at + step; along > 0 && along < length; along += step) {
        const next = near(along);
        if (!next.isFolded) return next.place;
      }
      return cutAt(step < 0 ? 0 : length)[side];
    };
    const [one, other] = [past(-length / STEPS), past(length / STEPS)];
    return near(at, [Math.min(one, other), Math.max(one, other)]).place;
  };
  const isAll = (from: number, to: number) => from <= 0 && to >= length;
  return {
    length,
    notch: band.notch,
    across,
    part: (from, to, past = 0) => {
      if (isAll(from, to)) return { outline };
      const on = (place: Place, by: number, side: 0 | 1) =>
        furtherOn(outline, place, by, sides[side]!);
      const [[downTo, upFrom], [downFrom, upTo]] = [cutAt(from), cutAt(to)];
      const down = cornersBetween(outline, on(downFrom, -past, 0), on(downTo, past, 0));
      const up = cornersBetween(outline, on(upFrom, -past, 1), on(upTo, past, 1));
      const joined = (one: SvgPoint[], other: SvgPoint[]) => [[...one, ...other.slice(1)]];
      return {
        outline: [...down, ...up],
        sides: from <= 0 ? joined(down, up) : to >= length ? joined(up, down) : [down, up],
      };
    },
    isOn: (from, to) => {
      if (isAll(from, to)) return () => true;
      const [[downTo, upFrom], [downFrom, upTo]] = [cutAt(from), cutAt(to)];
      return (at) => {
        const { place } = nearestPlace(outline, at, [0, round]);
        return (place >= downFrom && place <= downTo) || (place >= upFrom && place <= upTo);
      };
    },
  };
}

/** How far out from its middle a band reaches, so far along it. */
function halfAlong({ line, half }: WhiteArrowBand): (at: number) => number {
  const reached = [0];
  for (let i = 1; i < line.length; i += 1) {
    const [[x0, y0], [x1, y1]] = [line[i - 1]!, line[i]!];
    reached.push(reached[i - 1]! + Math.hypot(x1 - x0, y1 - y0));
  }
  return (at) => {
    if (at <= 0) return half[0]!;
    const next = reached.findIndex((far) => far >= at);
    if (next < 0) return half[half.length - 1]!;
    const share = (at - reached[next - 1]!) / (reached[next]! - reached[next - 1]!);
    return half[next - 1]! + (half[next]! - half[next - 1]!) * share;
  };
}

/** The place round some of an outline nearest a point, and how far off that is. */
function nearestPlace(
  outline: readonly SvgPoint[],
  { x, y }: SvgPoint,
  [from, to]: Stretch
): { place: Place; far: number } {
  let [place, far] = [from, apart(pointAt(outline, from), { x, y })];
  for (let i = Math.floor(from); i < to; i += 1) {
    const [a, b] = [pointAt(outline, i), pointAt(outline, i + 1)];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const share = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const next = Math.min(Math.max(i + share, i, from), i + 1, to);
    const off = apart(pointAt(outline, next), { x, y });
    if (off < far) [place, far] = [next, off];
  }
  return { place, far };
}

/** The place so far on round an outline from another, or back, and no further than some of it goes. */
function furtherOn(
  outline: readonly SvgPoint[],
  place: Place,
  by: number,
  [least, most]: Stretch
): Place {
  let [at, left] = [place, Math.abs(by)];
  while (left > 0 && (by > 0 ? at < most : at > least)) {
    const next = by > 0 ? Math.min(Math.floor(at) + 1, most) : Math.max(Math.ceil(at) - 1, least);
    const run = apart(pointAt(outline, at), pointAt(outline, next));
    if (run > left) return at + ((next - at) * left) / run;
    [at, left] = [next, left - run];
  }
  return at;
}

function pointAt(outline: readonly SvgPoint[], place: Place): SvgPoint {
  const i = Math.floor(place);
  const [a, b] = [outline[i % outline.length]!, outline[(i + 1) % outline.length]!];
  return { x: a.x + (b.x - a.x) * (place - i), y: a.y + (b.y - a.y) * (place - i) };
}

/** An outline from one place round it on to another. */
function cornersBetween(outline: readonly SvgPoint[], from: Place, to: Place): SvgPoint[] {
  const corners: SvgPoint[] = [];
  for (let i = Math.floor(from) + 1; i < to; i += 1) corners.push(pointAt(outline, i));
  return [pointAt(outline, from), ...corners, pointAt(outline, to)];
}
