/**
 * A white or solid arrow with a Depth (`WhiteArrowUnder`), as it is drawn, in
 * the projector's units.
 *
 * What of it is in front is drawn as ever, clipped by the paper over it. Under
 * the paper its outline goes on in dots, or, left out, not at all; nothing is
 * filled there, white or black.
 *
 * Some paper hides only what goes under it. An arrow that curls back can have
 * its tail in front of the very flap its tip is under, or close beside it: it is
 * cut in two between them, and each part clipped by the paper over that alone.
 *
 * A tip that goes under reaches at least a quarter of its head past the edge,
 * as a fold arrow's does, and one that would stop nearer is run straight on to
 * there, so that going under always shows. Left out, the arrow is laid as
 * though its path ended there, and drawn smaller where what is in front is too
 * short for it, as any short one is ({@link whiteArrowFit}).
 *
 * Pure.
 */
import {
  flattenPath,
  measurePath,
  pathPointAt,
  pathTangentAt,
  trimPath,
  type Cubic,
  type PathMeasure,
  type Vec2,
} from '../cubicBezier';
import { arrowInParts, type ArrowInParts, type ArrowPart } from './arrowParts';
import { outlineDots, type OutlineDot } from './outlineDots';
import { paperOver, type PaperOver } from './paperOver';
import {
  projectPath,
  whiteArrowBand,
  whiteArrowFit,
  whiteArrowOutline,
  whiteArrowSize,
  WHITE_ARROW_FLATTEN_INK,
  type DiagramProjector,
  type SvgPoint,
  type WhiteArrowBand,
} from './stepDiagramGeometry';
import type { GoingUnder, StepDiagramPrimitive, WhiteArrowPaper } from './stepDiagramModel';

type WhiteArrow = Extract<StepDiagramPrimitive, { kind: 'white-arrow' }>;

/** A white arrow as it is drawn: the whole of it in one part, or, in turn from its tail, in several. */
export interface WhiteArrowInk {
  parts: (ArrowPart & {
    /** The papers over it. */
    under: readonly GoingUnder[];
  })[];
  /** Its dots under them. */
  dots: OutlineDot[];
}

/** How much of its head a tip reaches past the edge it goes under: as much as a fold arrow's (`HEAD_TUCK_MM`). */
export const WHITE_ARROW_TUCK = 0.25;
/** How far apart along an arrow it is looked at for some paper that touches it, in pens. */
const EVERY = 1 / 4;
/** How far its ink is out from its outline there, in pens: more than half of one, for a side that slants. */
const INK_OUT = 3 / 4;

/**
 * A white arrow's outline as it is drawn, whole: the paper over it clips what
 * shows of it. The one place its drawn shape is decided, so its drawing and the
 * room a page leaves it agree. Null for a path of no length, and for one left
 * out with none of it in front.
 */
export function whiteArrowLaid(arrow: WhiteArrow, project: DiagramProjector): SvgPoint[] | null {
  return laidOut(arrow, project)?.outline ?? null;
}

/**
 * A white arrow as `project` draws it in a pen `pen` wide. Its dots are whole
 * ones, clear of the line the paper's edge is drawn in. Null where
 * {@link whiteArrowLaid} is.
 */
export function whiteArrowInk(
  arrow: WhiteArrow,
  project: DiagramProjector,
  pen: number
): WhiteArrowInk | null {
  const laid = laidOut(arrow, project);
  if (!laid) return null;
  const { papers = [], leftOut = false } = arrow.under ?? {};
  const parts = partsUnder(laid, papers, project, pen);
  const dots = leftOut || papers.length === 0 ? [] : outlineDots(laid.outline, pen);
  return {
    parts: parts.map(({ part, under }) => ({ ...part, under })),
    dots: parts.flatMap(({ under, isOn }) => {
      const over = under.map((paper) => paperOver(paper, project, pen));
      return dots.filter((dot) => over.some(({ holds }) => holds(dot)) && isOn(dot.at));
    }),
  };
}

/** The parts an arrow is cut in, each with the papers over it. */
function partsUnder(
  { outline, band, length }: Laid,
  papers: readonly WhiteArrowPaper[],
  project: DiagramProjector,
  pen: number
): { part: ArrowPart; under: readonly WhiteArrowPaper[]; isOn: (at: SvgPoint) => boolean }[] {
  const whole = { part: { outline }, under: papers, isOn: () => true };
  if (papers.every(({ part: [from, to] }) => from <= 0 && to >= 1)) return [whole];
  const arrow = arrowInParts(outline, band());
  const over = papers.map((paper) => {
    const touched = runsTouched(arrow, paperOver(paper, project, pen), pen);
    const [from, to] = reachOf(paper, touched, arrow, length);
    return { paper, from, to };
  });
  const ends = new Set([0, arrow.length, ...over.flatMap(({ from, to }) => [from, to])]);
  const cuts = [...ends].sort((a, b) => a - b);
  return cuts.slice(1).map((to, i) => {
    const from = cuts[i]!;
    const under = over.filter((own) => own.from < to && own.to > from).map(({ paper }) => paper);
    // Over a cut by half a pen from either side, so that no light shows between two parts.
    return { part: arrow.part(from, to, pen / 2), under, isOn: arrow.isOn(from, to) };
  });
}

type Run = [from: number, to: number];

/** How much of an arrow some paper is over: up to half way to whatever it touches of the rest. */
function reachOf(
  { part }: WhiteArrowPaper,
  touched: readonly Run[],
  arrow: ArrowInParts,
  length: number
): Run {
  // To its very ends, whose ink is past them, and whose tip may be laid on past its path's.
  const from = part[0] > 0 ? part[0] * length : -Infinity;
  const to = part[1] < 1 ? part[1] * length : Infinity;
  const within = (low: number, high: number) =>
    touched.flatMap(([start, end]): Run[] =>
      start < high && end >= low ? [[Math.max(start, low), Math.min(end, high)]] : []
    );
  const [before, own, after] = [within(-Infinity, from), within(from, to), within(to, Infinity)];
  const between = (one: number, other: number) =>
    Math.min(Math.max((one + other) / 2, arrow.notch), arrow.length);
  return [
    before.length > 0 ? between(before.at(-1)![1], own[0]?.[0] ?? from) : 0,
    after.length > 0 ? between(own.at(-1)?.[1] ?? to, after[0]![0]) : arrow.length,
  ];
}

/** The runs of an arrow whose ink some paper touches. */
function runsTouched(arrow: ArrowInParts, { crosses }: PaperOver, pen: number): Run[] {
  const out = INK_OUT * pen;
  const long = arrow.length + 2 * out;
  const steps = Math.ceil(long / (EVERY * pen));
  const runs: Run[] = [];
  let isTouched = false;
  for (let i = 0; i <= steps; i += 1) {
    const at = (long * i) / steps - out;
    const wasTouched = isTouched;
    isTouched = crosses(...arrow.across(at, out));
    if (!isTouched) continue;
    if (wasTouched) runs.at(-1)![1] = at;
    else runs.push([at, at]);
  }
  return runs;
}

/** A white arrow as it is laid. */
interface Laid {
  outline: SvgPoint[];
  /** What that is the outline of. */
  band: () => WhiteArrowBand;
  /** How long its path is, which it may be laid short of, or on past. */
  length: number;
}

function laidOut({ path, width, tail, under }: WhiteArrow, project: DiagramProjector): Laid | null {
  const whole = measurePath(projectPath(path, project));
  const { length } = whole;
  const size = whiteArrowSize(width, project);
  let fit = whiteArrowFit(length, size);
  let end = length;
  if (under?.tip !== undefined) {
    const edge = under.tip * length;
    if (under.leftOut) {
      const shown = { ...size, headLength: (1 - WHITE_ARROW_TUCK) * size.headLength };
      fit = Math.min(fit, whiteArrowFit(edge, shown));
    }
    const tucked = edge + WHITE_ARROW_TUCK * size.headLength * fit;
    end = under.leftOut ? tucked : Math.max(end, tucked);
  }
  if (!(fit > 0)) return null;
  const drawn = pathTo(whole, end);
  const flatness = WHITE_ARROW_FLATTEN_INK * project.ink;
  const ring = whiteArrowOutline(drawn, size, tail, flatness, fit);
  if (!ring) return null;
  return {
    outline: ring.map(([x, y]) => ({ x, y })),
    // There is one wherever there is an outline.
    band: () => whiteArrowBand(flattenPath(drawn, flatness), size, tail, fit)!,
    length,
  };
}

/** A path as far as `end` along it, and straight on past its own. */
function pathTo(path: PathMeasure, end: number): readonly Cubic[] {
  if (end <= path.length) return end === path.length ? path.path : trimPath(path, 0, end);
  const [x, y] = pathPointAt(path, path.length);
  const [dx, dy] = pathTangentAt(path, path.length) ?? [1, 0];
  const on = (share: number): Vec2 => [
    x + dx * (end - path.length) * share,
    y + dy * (end - path.length) * share,
  ];
  return [...path.path, [on(0), on(1 / 3), on(2 / 3), on(1)]];
}
