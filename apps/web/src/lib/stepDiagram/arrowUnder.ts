/**
 * A fold or pleat arrow at its Depths (`goesUnder`), as it is drawn, in the
 * projector's units.
 *
 * Each of its strokes is cut along the paper's edge where it goes under
 * (`strokeUnder`), and so is its head (`arrowheadUnder`). Under the paper the
 * arrow is in dots, or, left out there (Behind: Hidden), not drawn.
 *
 * A fold-and-unfold arrow's return runs back a little to one side of its stroke
 * out, so where it goes under is found on the return itself. Where its end is
 * under none of the paper there, the return and its head are in front. The two
 * share one row of dots by the turn, where they run too near each other for two.
 *
 * Pure.
 */
import { flattenPath, measurePath, type Vec2 } from '../cubicBezier';
import {
  headEnd,
  type ArrowStroke,
  type CarryingStroke,
  type HeadEnd,
  type SolidHead,
} from './arrowheadUnder';
import { apart, dotOutline, ROWS_APART, sharedRow, spaced, type OutlineDot } from './outlineDots';
import {
  arcEndPoint,
  arcExtent,
  arrowheadReach,
  foldArrowDrawn,
  insideOf,
  oneWayArrowDrawn,
  pathArrowBack,
  pathArrowDrawn,
  pathArrowFromTail,
  pathArrowPath,
  pleatArrowDrawn,
  projectPath,
  strokePieces,
  type DiagramArc,
  type DiagramProjector,
  type DiagramRing,
  type SvgPoint,
} from './stepDiagramGeometry';
import type { StepDiagramPrimitive } from './stepDiagramModel';
import {
  middleOf,
  runsUnderPaper,
  stretchesUnder,
  strokeParts,
  type Middle,
  type StretchUnder,
  type StrokePart,
  type StrokePens,
} from './strokeUnder';

export type ArrowPrimitive = Extract<
  StepDiagramPrimitive,
  { kind: 'fold-arrow' | 'one-way-arrow' | 'path-arrow' | 'pleat-arrow' }
>;

/** An arrow at its Depths, as {@link arrowUnder} draws it; null for any other primitive. */
export function arrowAtDepths(primitive: StepDiagramPrimitive): ArrowPrimitive | null {
  switch (primitive.kind) {
    case 'fold-arrow':
    case 'one-way-arrow':
    case 'path-arrow':
    case 'pleat-arrow':
      return primitive.goesUnder ? primitive : null;
    default:
      return null;
  }
}

export interface ArrowUnder {
  /** Its strokes in front, and its dots, as closed outlines to fill. */
  ink: SvgPoint[][];
  /** Its head, where any of it is solid. */
  head: SolidHead | null;
}

/** How finely an arc is drawn in lines, in ink, as a white arrow's sides are. */
const FLATNESS_INK = 0.01;

interface LaidArrow {
  /** A fold-and-unfold arrow's stroke out, which carries no head. */
  out: ArrowStroke | null;
  /** The stroke its head is on: from beside its tip, a fold-and-unfold arrow's return. */
  carrying: CarryingStroke;
}

/**
 * An arrow at its Depths as `project` draws it, landing on the rings at
 * `marks`. Null for one nothing of which is drawn.
 */
export function arrowUnder(
  primitive: ArrowPrimitive,
  project: DiagramProjector,
  marks: readonly DiagramRing[]
): ArrowUnder | null {
  const arrow = laidArrow(primitive, project, marks);
  if (!arrow) return null;
  const { hidden = [], goesUnder = [], headDotted = false } = primitive;
  const leftOut = primitive.kind !== 'pleat-arrow' && primitive.leftOut === true;
  if (leftOut && strokePieces(0, 1, hidden).every((piece) => piece.hidden)) return null;
  const { cap, width } = project.pens.arrow;
  const pens = { pen: width * project.ink, round: cap === 'round' };
  const stretches = stretchesUnder({ hidden, goesUnder }, project, pens.pen);
  const { out, carrying } = arrow;
  const own = out ? turnedRound(stretches) : stretches;
  const end = headEnd(carrying, own, project, pens, { headDotted, leftOut });
  if (!end) return null;
  const before = out ? strokeOut(out, stretches, pens) : [];
  const dots = out ? dotsTurned(before, end, pens.pen) : [...dotsOf(end.stroke), ...end.dots];
  return {
    ink: [
      ...[...before, ...end.stroke].flatMap((part) => (part.hidden ? [] : part.outlines)),
      ...(leftOut ? [] : dots.map((dot) => dotOutline(dot, pens.pen))),
    ],
    head: end.solid,
  };
}

function strokeOut(
  { line, from, to }: ArrowStroke,
  stretches: readonly StretchUnder[],
  pens: StrokePens
): StrokePart[] {
  return strokeParts(line, runsUnderPaper(line, line.length, stretches, pens), pens, { from, to });
}

/** Some stretches of a mark in turn from its other end. */
function turnedRound(stretches: readonly StretchUnder[]): StretchUnder[] {
  return stretches
    .map((stretch) => ({ ...stretch, start: 1 - stretch.end, end: 1 - stretch.start }))
    .reverse();
}

/**
 * The dots of a stroke out, its return and the head on that, none too near
 * another: the two in one row by the turn, where that is under the paper.
 */
function dotsTurned(
  out: readonly StrokePart[],
  { stroke: back, dots: head }: HeadEnd,
  pen: number
): OutlineDot[] {
  const [there, home] = [dotsOf(out.slice(-1)).reverse(), dotsOf(back.slice(0, 1))];
  const [last, first] = [there[0], home[0]];
  const meet = last && first && apart(last.at, first.at) < ROWS_APART * pen;
  const row = meet ? sharedRow(there, home, ROWS_APART * pen) : [];
  const inTurn = [
    ...head,
    ...row,
    ...there.slice(row.length),
    ...home.slice(row.length),
    ...dotsOf(out.slice(0, -1)),
    ...dotsOf(back.slice(1)),
  ];
  return spaced(
    inTurn.map((dot) => [dot]),
    pen
  );
}

function dotsOf(parts: readonly StrokePart[]): OutlineDot[] {
  return parts.flatMap((part) => (part.hidden ? part.dots : []));
}

/** An arrow's strokes and its head as it would be drawn in front. */
function laidArrow(
  primitive: ArrowPrimitive,
  project: DiagramProjector,
  marks: readonly DiagramRing[]
): LaidArrow | null {
  const constant = primitive.constantHead === true;
  const flat = FLATNESS_INK * project.ink;
  const whole = () => null;
  switch (primitive.kind) {
    case 'fold-arrow': {
      const { out } = primitive;
      const [fromTail, tight] = [primitive.fromTail === true, primitive.tightReturn === true];
      const arrow = foldArrowDrawn(out, project, marks, constant, fromTail, tight);
      if (!arrow) return null;
      return {
        out: arcStroke(out, arrow.out, project, flat),
        carrying: {
          ...arcStroke(arrow.wholeBack, arrow.back, project, flat),
          aside: true,
          head: arrow.head,
          mountain: whole,
        },
      };
    }
    case 'one-way-arrow': {
      const { out, fold } = primitive;
      const { shaft, head } = oneWayArrowDrawn(out, project, marks, constant);
      const centre = fold === 'mountain' ? project(out.center) : null;
      return {
        out: null,
        carrying: {
          ...arcStroke(out, shaft, project, flat),
          aside: false,
          head,
          mountain: () => centre,
        },
      };
    }
    case 'path-arrow': {
      const { fold } = primitive;
      const path = pathArrowPath(primitive, project);
      const arrow = pathArrowDrawn(
        path,
        fold,
        project,
        marks,
        pathArrowBack(primitive, project),
        constant,
        pathArrowFromTail(primitive)
      );
      if (!arrow) return null;
      const { start } = arrow;
      const along = projectPath(path, project);
      const out: ArrowStroke = {
        line: polyline(flattenPath(along, flat)),
        from: start,
        to: arrow.shaft ? start + measurePath(arrow.shaft).length : start,
      };
      if (arrow.wholeBack) {
        const line = polyline(arrow.wholeBack);
        const to = arrow.back ? polyline(arrow.back).length : 0;
        const carrying = { line, from: 0, to, aside: true, head: arrow.head, mountain: whole };
        return { out, carrying };
      }
      return {
        out: null,
        carrying: {
          ...out,
          aside: false,
          head: arrow.head,
          mountain: (head, stop) => {
            if (fold !== 'mountain') return null;
            if (stop === null) return arrow.inside;
            const size = apart(head.tip, head.notch) / arrowheadReach(1);
            return insideOf(measurePath(along), stop, size, head);
          },
        },
      };
    }
    case 'pleat-arrow': {
      const { from, to, kinks, mirrored } = primitive;
      const arrow = pleatArrowDrawn(from, to, kinks, mirrored, project, constant);
      if (!arrow) return null;
      return {
        out: null,
        carrying: {
          line: middleOf(arrow.bolt),
          from: 0,
          to: arrow.shaft ? middleOf(arrow.shaft).length : 0,
          aside: true,
          head: arrow.head,
          mountain: whole,
        },
      };
    }
  }
}

/** An arc as a stroke, of which `drawn`, a stretch of the same circle, is drawn: none of it, with none. */
function arcStroke(
  arc: DiagramArc,
  drawn: DiagramArc | null,
  project: DiagramProjector,
  flat: number
): ArrowStroke {
  const [radius, extent] = [arc.radius * project.scale, arcExtent(arc)];
  const steps = Math.max(1, Math.ceil(extent / (2 * Math.acos(Math.max(0, 1 - flat / radius)))));
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const angle = arc.from + (arc.ccw ? 1 : -1) * extent * (i / steps);
    return project(arcEndPoint({ ...arc, to: angle }));
  });
  const from = drawn && drawn.from !== arc.from ? arcExtent({ ...arc, to: drawn.from }) : 0;
  const to = drawn ? from + arcExtent(drawn) : 0;
  return { line: middleOf(points), from: from * radius, to: to * radius };
}

function polyline(points: readonly Vec2[]): Middle {
  return middleOf(points.map(([x, y]) => ({ x, y })));
}
