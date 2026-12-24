/**
 * The end of an arrow at its Depths that has its head (`arrowUnder`), in the
 * projector's units.
 *
 * Under the paper a head drawn full size is in dots, one on each of its corners
 * (`headDots`); a short arrow's smaller one is solid, as dots would not read as
 * a head. What of a head reaches past an edge is in front. Left out there
 * (Behind: Hidden), a head is laid where its arrow goes under, with its point
 * under the paper's edge.
 *
 * A head that goes under always shows that it does: one that would stop at an
 * edge is laid a little further along, so that the dot on its tip is clear of
 * that.
 *
 * Pure.
 */
import { headDots } from './headDots';
import { HOOK_INK_MM } from './hookedArrowGeometry';
import { apart, isClear, unit, type OutlineDot } from './outlineDots';
import type { PaperOver } from './paperOver';
import {
  arrowheadAt,
  arrowheadCorners,
  arrowheadReach,
  headReadsInDots,
  type Arrowhead,
  type DiagramProjector,
  type SvgPoint,
} from './stepDiagramGeometry';
import type { GoingUnder } from './stepDiagramModel';
import {
  middleOf,
  runsUnderPaper,
  strokeParts,
  type Cut,
  type Middle,
  type PaperThere,
  type StretchUnder,
  type StrokePart,
  type StrokePens,
  type UnderRun,
} from './strokeUnder';

/** A stroke of an arrow: the line its stretches are measured along, and what of that is drawn. */
export interface ArrowStroke {
  line: Middle;
  from: number;
  to: number;
}

/** The stroke that carries an arrow's head, and that head as it is drawn in front. */
export interface CarryingStroke extends ArrowStroke {
  /** Whether it runs to one side of the line its arrow's Depth is read along: a return, or a pleat arrow's bolt. */
  aside: boolean;
  head: Arrowhead;
  /** What a mountain fold's barb stands away from, its head laid so far along the line; null for a whole head. */
  mountain(head: Arrowhead, stop: number | null): SvgPoint | null;
}

export interface SolidHead {
  head: Arrowhead;
  /** What a mountain fold's one barb stands away from; null for a whole head. */
  mountain: SvgPoint | null;
  /** Whether it is under the paper, and shows it inside a mountain fold's outline. */
  under: boolean;
  /** The paper over part of it, which hides that; null for none. */
  over: GoingUnder | null;
}

/** That end of an arrow as it is drawn: its stroke in its pieces, what of its head is solid, and the dots of that. */
export interface HeadEnd {
  stroke: StrokePart[];
  solid: SolidHead | null;
  dots: OutlineDot[];
}

/**
 * How far past the paper's edge a tucked head's point reaches, in mm as it
 * prints: the paper hides the point while the rest of the head still reads.
 */
export const HEAD_TUCK_MM = 0.7;

/** How near the notch of a head the paper's edge can cross it, in heads. */
const HEAD_NEAR = 1.5;
/** How much of a small head can be in front, of its length, and it still be laid on under the paper whole. */
const SLIGHT = 0.25;
/** The least gap between a stroke's dots and a solid head, in pens: from the middle of a mountain fold's outline, half of one more. */
const DOT_FROM_HEAD = 1.5;
/** The least of {@link asideReach}, in ink. */
const ASIDE_REACH_INK = 36;

/**
 * How far along a stroke that runs to one side of where its Depth is read the
 * edge it goes under is looked for, `length` of it where one ink is `ink`: half
 * of it, so that it is found at every size a picture is drawn at.
 */
export function asideReach(length: number, ink: number): number {
  return Math.max(ASIDE_REACH_INK * ink, length / 2);
}

/** A head where it is laid along its stroke. */
interface LaidHead {
  head: Arrowhead;
  mountain: SvgPoint | null;
  /** How far along the stroke's line its notch is. */
  stop: number;
}

interface HeadStroke extends ArrowStroke {
  pens: StrokePens;
  /** Its head as it is drawn in front. */
  drawn: LaidHead;
  /** How long that is, and how much of it is before its notch. */
  size: number;
  reach: number;
  /** Its head laid so far along it. */
  headAt(stop: number): LaidHead;
  /** Its line as far as a head, and straight on to the tip of that. */
  toTip(laid: LaidHead): Middle;
  /** Where it is under the paper along its line, or along that to a head's tip. */
  runsOn(line: Middle): UnderRun[];
}

/**
 * That end of an arrow with `stretches` of it under the paper, its head too
 * where the last of them reaches it, `leftOut` there or not. Null for one left
 * out with none of its stroke in front.
 */
export function headEnd(
  carrying: CarryingStroke,
  stretches: readonly StretchUnder[],
  project: DiagramProjector,
  pens: StrokePens,
  { headDotted, leftOut }: { headDotted: boolean; leftOut: boolean }
): HeadEnd | null {
  const { line, aside } = carrying;
  const stroke = headStroke(carrying, stretches, project, pens);
  const { drawn, reach } = stroke;
  const last = stretches[stretches.length - 1];
  const runs = stroke.runsOn(leftOut ? line : stroke.toTip(drawn));
  const inDots = headReadsInDots(drawn.head, project);
  if (last?.end !== 1) return headInFront(stroke, runs, { inDots, leftOut });
  const { into, over } = runs[runs.length - 1]!;
  const tuck = (HEAD_TUCK_MM / HOOK_INK_MM) * project.ink;
  // One that stops short of the paper it is said to go under, too far off or none there, is in front.
  const missed = into && !into.atEdge && over.paper.hasEdge && (aside || last.start === 1);
  if (missed || (into && into.at > line.length + reach - tuck))
    return headInFront(stroke, runs.slice(0, -1), { inDots, leftOut });
  if (leftOut) return headLeftOut(stroke, runs, tuck);
  return headUnder(stroke, { into, over }, headDotted && inDots);
}

function headStroke(
  { aside, head, mountain, ...stroke }: CarryingStroke,
  stretches: readonly StretchUnder[],
  project: DiagramProjector,
  pens: StrokePens
): HeadStroke {
  const { line, from, to } = stroke;
  const reach = apart(head.tip, head.notch);
  const size = reach / arrowheadReach(1);
  return {
    ...stroke,
    pens,
    drawn: { head, mountain: mountain(head, null), stop: to },
    size,
    reach,
    headAt: (stop) => {
      const [a, b] = [line.at(stop - size / 16), line.at(stop + size / 16)];
      const head = arrowheadAt(line.at(stop), { x: b.x - a.x, y: b.y - a.y }, size);
      return { head, mountain: mountain(head, stop), stop };
    },
    toTip: ({ head: { notch, tip }, stop }) =>
      middleOf(stop > from ? [...line.beside(0, stop, 0).slice(0, -1), notch, tip] : [notch, tip]),
    runsOn: (along) =>
      runsUnderPaper(
        along,
        line.length,
        stretches,
        pens,
        aside ? asideReach(line.length, project.ink) : undefined
      ),
  };
}

/**
 * A head in front, what of its back is under the paper its arrow has just come
 * out from in dots: all of it, where the arrow comes out no sooner than its tip.
 */
function headInFront(
  stroke: HeadStroke,
  runs: readonly UnderRun[],
  { inDots, leftOut }: { inDots: boolean; leftOut: boolean }
): HeadEnd {
  const { drawn, from, to, size, pens } = stroke;
  const { head, mountain } = drawn;
  const parts = strokeParts(stroke.toTip(drawn), runs, pens, { from, to });
  const whole = { stroke: parts, solid: solid(drawn), dots: [] };
  const last = runs[runs.length - 1];
  if (!last?.out) return whole;
  const { out, over } = last;
  const { touches, holds } = over.paper;
  const near = to - out.at < HEAD_NEAR * size && arrowheadCorners(head, mountain).some(touches);
  if (!near) return whole;
  const isUnder = out.at > to && out.atEdge && touches(head.tip);
  if (isUnder && !leftOut)
    return inDots
      ? headUnder(stroke, last, true)
      : { ...whole, solid: { ...solid(drawn), under: true } };
  // It has come round over that paper, in front.
  if (!isUnder && (touches(head.tip) || (out.at < to && touches(head.notch)))) return whole;
  return { ...dotted(drawn, parts, pens.pen, (dot) => holds(dot)), solid: solid(drawn, over) };
}

/** A head left out under the paper, laid where its arrow goes under, its point `tuck` past the paper's edge. */
function headLeftOut(
  { line, from, reach, headAt, pens }: HeadStroke,
  runs: readonly UnderRun[],
  tuck: number
): HeadEnd | null {
  const { into, over } = runs[runs.length - 1]!;
  // All of the stroke is behind, a return's too, though its stroke out is not.
  if (!into) return null;
  const tip = into.at + (into.atEdge ? over.reach : 0) + tuck;
  const laid = headAt(Math.min(Math.max(0, tip - reach), line.length));
  return {
    stroke: strokeParts(line, runs, pens, { from, to: laid.stop }),
    solid: solid(laid, over),
    dots: [],
  };
}

/** A head under the paper `over` it, which its arrow goes `into`, or is under from its other end on. */
function headUnder(
  stroke: HeadStroke,
  { into, over }: { into: Cut | null; over: PaperThere },
  inDots: boolean
): HeadEnd {
  const { drawn, from, to, reach, pens } = stroke;
  const { paper } = over;
  const { pen } = pens;
  // One too small for dots to read as a head is solid, all of it under; with much of it in front, it is as any other is.
  if (!inDots && to > (into?.at ?? 0) - SLIGHT * reach) {
    const laid = laidNear(stroke, (laid) => isUnder(laid, paper, pen));
    if (laid) {
      const { mountain, stop } = laid;
      const line = stroke.toTip(laid);
      const dotsTo = stop - (DOT_FROM_HEAD + (mountain ? 0.5 : 0)) * pen;
      return {
        stroke: strokeParts(line, stroke.runsOn(line), pens, { from, to: stop, dotsTo }),
        solid: { ...solid(laid), under: true },
        dots: [],
      };
    }
  }
  const tipHeld =
    (gap?: number) =>
    ({ head: { tip, notch } }: LaidHead) =>
      paper.holds({ at: tip, along: unit({ x: tip.x - notch.x, y: tip.y - notch.y }) }, gap);
  const clear = laidNear(stroke, tipHeld());
  const laid = clear ?? laidNear(stroke, tipHeld(0)) ?? drawn;
  const { head, mountain, stop } = laid;
  const line = stroke.toTip(laid);
  const shows = showsPast(arrowheadCorners(head, mountain), paper, pen);
  const parts = strokeParts(line, stroke.runsOn(line), pens, {
    from,
    // As far as its head, or, with none of that to see in front, the paper's edge.
    to: shows && !mountain ? stop : line.length,
    dotsTo: mountain ? line.length : stop,
  });
  return {
    ...dotted(laid, parts, pen, (dot) => paper.holds(dot, clear ? undefined : 0)),
    solid: shows ? solid(laid, over) : null,
  };
}

/** The nearest to where it is drawn, along its stroke, that a head is laid as is wanted: up to about its own length on, or half that back. */
function laidNear(
  { from, to, size, pens: { pen }, drawn, headAt }: HeadStroke,
  wanted: (laid: LaidHead) => boolean
): LaidHead | null {
  if (wanted(drawn)) return drawn;
  for (let by = pen / 4; by <= size + 4 * pen; by += pen / 4) {
    for (const stop of by <= size / 2 && to - by > from ? [to + by, to - by] : [to + by]) {
      const laid = headAt(stop);
      if (wanted(laid)) return laid;
    }
  }
  return null;
}

/** A head as it is in front, all but what of it some paper is over. */
function solid({ head, mountain }: LaidHead, over?: PaperThere): SolidHead {
  return { head, mountain, under: false, over: over?.said ?? null };
}

/** A head's dots, those `held`, and its stroke's pieces with only the dots that are clear of them. */
function dotted(
  { head, mountain }: LaidHead,
  stroke: readonly StrokePart[],
  pen: number,
  held: (dot: OutlineDot) => boolean
): Pick<HeadEnd, 'stroke' | 'dots'> {
  const last = stroke[stroke.length - 1];
  const row = last?.hidden ? last.dots : [];
  const dots = headDots(arrowheadCorners(head, mountain), pen, { row, held });
  // A half head's straight side is its stroke's own row.
  const clear = ({ at }: OutlineDot) => mountain !== null || isClear(at, dots, pen);
  return {
    stroke: stroke.map((part) => (part.hidden ? { ...part, dots: part.dots.filter(clear) } : part)),
    dots,
  };
}

/** Whether all of a head is under some paper, clear of its edge. */
function isUnder({ head, mountain }: LaidHead, paper: PaperOver, pen: number): boolean {
  const [tip, ...rest] = arrowheadCorners(head, mountain);
  const along = unit({ x: head.tip.x - head.notch.x, y: head.tip.y - head.notch.y });
  // Its barbs first: they are the last of it to go under.
  return round([...rest, tip!], pen).every((at) => paper.holds({ at, along }));
}

/** Points along a head's sides, near enough each other to see what of it some paper is over. */
function round(corners: readonly SvgPoint[], every: number): SvgPoint[] {
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const steps = Math.max(1, Math.ceil(apart(a, b) / every));
    return Array.from({ length: steps }, (_, k) => ({
      x: a.x + ((b.x - a.x) * k) / steps,
      y: a.y + ((b.y - a.y) * k) / steps,
    }));
  });
}

/** Whether enough of a head shows past the paper over it to see: a dot's worth. */
function showsPast(corners: readonly SvgPoint[], paper: PaperOver, pen: number): boolean {
  const by = pen / 2;
  return round(corners, by).some(({ x, y }) =>
    [
      [0, 0],
      [by, 0],
      [-by, 0],
      [0, by],
      [0, -by],
    ].every(([dx, dy]) => !paper.touches({ x: x + dx!, y: y + dy! }))
  );
}
