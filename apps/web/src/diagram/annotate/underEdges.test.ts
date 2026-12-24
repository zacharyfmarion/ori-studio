/**
 * How every mark with a Depth is drawn where it goes under a flap, wherever the
 * flap's edge crosses it, however that slants, and at any size it is drawn at.
 */
import { describe, expect, it } from 'vitest';
import { documentPaperStyleOf } from '../../lib/paper/documentPaperStyle';
import { PT_TO_CSS_PX } from '../../lib/paper/paperStyle';
import { arrowAtDepths, arrowUnder } from '../../lib/stepDiagram/arrowUnder';
import { markRingWidth } from '../../lib/stepDiagram/labelLayout';
import { apart, dotOutline } from '../../lib/stepDiagram/outlineDots';
import {
  arrowheadCorners,
  strokedOutlinePoints,
  WHITE_ARROW_MITER_LIMIT,
  type SvgPoint,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { coverOfInk } from '../../lib/stepDiagram/paperOver';
import type { GoingUnder } from '../../lib/stepDiagram/stepDiagramModel';
import { lineUnder, ringUnder } from '../../lib/stepDiagram/strokeUnder';
import { whiteArrowDots, whiteArrowLaid } from '../../lib/stepDiagram/whiteArrowUnder';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramStyle,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import type { PicturePoint } from './annotationModel';
import { annotationDrawing } from './annotationPrimitives';
import { CANVAS_SIZES, markDepths } from './markUnder';
import { CARD_FRAME_PX } from './paintAnnotations';
import { pictureCover } from './pictureFlaps';
import type { PictureLayers } from './pictureGeometry';
import { underAny } from './tuckedHead.testSupport';

type Shape = Partial<KnownDiagramAnnotation> & Pick<KnownDiagramAnnotation, 'kind'>;
/** How a shape is tried: so many mm long, 25 where that is not said, and in a diagram in colour or not. */
interface Tried {
  long?: number;
  inColor?: boolean;
}

const SHAPES = [
  ['a valley arrow', { kind: 'valley-arrow', bend: -0.2 }],
  ['a straight mountain arrow', { kind: 'mountain-arrow' }],
  ['a mountain arrow looped at its tip', { kind: 'mountain-arrow', bend: 0.2, hook: 'tip' }],
  [
    'a fold-and-unfold arrow',
    { kind: 'fold-unfold-arrow', bend: -0.2, fromTail: true, tightReturn: true },
  ],
  ['a looped fold-and-unfold arrow', { kind: 'fold-unfold-arrow', bend: 0.2, hook: 'tail' }],
  ['a pleat arrow', { kind: 'pleat-arrow' }],
  ['a short valley arrow', { kind: 'valley-arrow', bend: 0.2 }, { long: 7 }],
  ['a short mountain arrow', { kind: 'mountain-arrow', bend: 0.2 }, { long: 7 }],
  [
    'a short fold-and-unfold arrow',
    { kind: 'fold-unfold-arrow', bend: -0.2, fromTail: true, tightReturn: true },
    { long: 7 },
  ],
  ['a white arrow', { kind: 'white-arrow', width: 'regular', tail: 'square', bend: -0.15 }],
  [
    'a solid arrow',
    { kind: 'white-arrow', width: 'narrow', tail: 'cleft', fill: 'black', bend: 0.1 },
  ],
  ['a valley line', { kind: 'valley-line' }],
  ['a mountain line', { kind: 'mountain-line' }],
  ['a solid line', { kind: 'solid-line' }],
  ['a circle', { kind: 'circle' }],
  ['a valley line in its own colour', { kind: 'valley-line' }, { inColor: true }],
  ['a mountain line in its own colour', { kind: 'mountain-line' }, { inColor: true }],
  ['a solid line in its own colour', { kind: 'solid-line', color: '#cc2200' }, { inColor: true }],
] as [string, Shape, Tried?][];

const PAPER = documentPaperStyleOf(DEFAULT_DIAGRAM_STYLE);
/** A diagram whose fold lines are in colours, not the ink of the paper's edges. */
const IN_COLOR: DiagramStyle = {
  style: {
    ...PAPER,
    valleyDiagramCreases: { ...PAPER.valleyDiagramCreases, color: '#0033cc' },
    mountainDiagramCreases: { ...PAPER.mountainDiagramCreases, color: '#cc2200' },
  },
};

/** A picture 50 mm wide, and half the pen its paper's edges are drawn in, in px. */
const MM = 1 / 50;
const HALF_EDGE = (PAPER.edges.width * PT_TO_CSS_PX) / 2;
/** How far over that line ink goes that is one in colour with it. */
const LAP = 0.5 * HALF_EDGE;

interface Drawn {
  /** What is solid of it. */
  front: SvgPoint[][];
  dots: SvgPoint[][];
  /** Its head, or the whole of a white arrow. */
  outlined: Outlined | null;
  pen: number;
}

/** Points round what is drawn of an outline: its ink, and what it is filled with where that is not its ink. */
interface Outlined {
  ink: SvgPoint[];
  fill: SvgPoint[];
  /** The paper that hides some of each; null for one that is all under it. */
  over: { ink: SvgPoint[][]; fill: SvgPoint[][] } | null;
}

/**
 * What is drawn of a mark on a picture so many times as large as a card's; null
 * for a circle in front there, as its ring is no larger on a large one.
 */
function drawnOf(
  mark: KnownDiagramAnnotation,
  layers: PictureLayers,
  size: number,
  style: DiagramStyle
): Drawn | null {
  const frame = { width: 1, height: 1 };
  const px = CARD_FRAME_PX * size;
  const { context, lines, primitives } = annotationDrawing([mark], frame, px, style, layers);
  const { project, marks } = context;
  const covers = ({ cover, lap = 0 }: Pick<GoingUnder, 'cover' | 'lap'>): Outlined['over'] => {
    const rings = (of: GoingUnder['cover']) =>
      of.map((ring) => ring.map((point) => project(point)));
    return { ink: rings(coverOfInk({ cover, lap })), fill: rings(cover) };
  };
  const parted = (ink: SvgPoint[][], pen: number, outlined: Outlined | null = null): Drawn => {
    const isDot = (outline: SvgPoint[]) =>
      outline.length === 4 &&
      outline.every((a, i) => Math.abs(apart(a, outline[(i + 1) % 4]!) - pen) < 1e-3 * pen);
    return {
      front: ink.filter((outline) => !isDot(outline)),
      dots: ink.filter(isDot),
      outlined,
      pen,
    };
  };
  if (lines.length > 0) {
    // Each of its pieces has its role: a mountain line's own dots, in front, are none of these.
    const [front, dots] = [false, true].map((isUnder) =>
      lines
        .filter(({ role }) => role.endsWith('-hidden') === isUnder)
        .flatMap(({ cut }) => outlinesOf(cut!.d))
    );
    return { front: front!, dots: dots!, outlined: null, pen: 2 * lines[0]!.halfWidth };
  }
  const primitive = primitives[0]!;
  const pen = project.pens.arrow.width * project.ink;
  if (primitive.kind === 'white-arrow') {
    const outline = whiteArrowLaid(primitive, project)!;
    const dots = whiteArrowDots(outline, primitive.under!, project, pen);
    const fill = along(outline, pen / 4);
    return parted(
      dots.map((dot) => dotOutline(dot, pen)),
      pen,
      {
        ink: [...fill, ...strokedOutlinePoints(outline, pen, WHITE_ARROW_MITER_LIMIT)],
        fill,
        over: covers(primitive.under!),
      }
    );
  }
  if (primitive.kind === 'line') {
    const { from, to, style, hidden, goesUnder } = primitive;
    const ink = project.pens[style];
    const under = { hidden: hidden!, goesUnder: goesUnder! };
    return parted(
      lineUnder([project(from), project(to)], under, project, ink),
      ink.width * project.ink
    );
  }
  if (primitive.kind === 'point') {
    const { at, hidden, goesUnder } = primitive;
    if (!hidden || !goesUnder) return null;
    const radius = project.marks.ringRadius * project.ink;
    const width = markRingWidth(project);
    return parted(ringUnder(at, radius, { hidden, goesUnder }, project, width), width);
  }
  const { ink, head } = arrowUnder(arrowAtDepths(primitive)!, project, marks)!;
  if (!head) return parted(ink, pen);
  const corners = arrowheadCorners(head.head, head.mountain);
  const sides = along(corners, pen / 4);
  return parted(ink, pen, {
    // A mountain fold's is an outline in the arrow's pen, any other all ink.
    ink: head.mountain ? [...sides, ...strokedOutlinePoints(corners, pen)] : sides,
    fill: head.mountain && !head.under ? sides : [],
    over: head.under ? null : covers(head.over ?? { cover: [] }),
  });
}

/** The outlines some path data draws, all of it lines. */
function outlinesOf(d: string): SvgPoint[][] {
  return d.split('Z').flatMap((outline) => {
    const numbers = outline.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
    const points = Array.from({ length: numbers.length / 2 }, (_, i) => ({
      x: numbers[2 * i]!,
      y: numbers[2 * i + 1]!,
    }));
    return points.length > 0 ? [points] : [];
  });
}

/** Points along an outline's sides, no further apart than `every`. */
function along(outline: readonly SvgPoint[], every: number): SvgPoint[] {
  return outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    const steps = Math.max(1, Math.ceil(apart(a, b) / every));
    return Array.from({ length: steps }, (_, k) => ({
      x: a.x + ((b.x - a.x) * k) / steps,
      y: a.y + ((b.y - a.y) * k) / steps,
    }));
  });
}

/** One place a mark goes under a flap: at one end, so many mm of it, under an edge that leans so far, in degrees. */
interface Place {
  end: 'from' | 'to';
  under: number;
  lean: number;
  size: number;
  hidden: boolean;
}

/** Where a mark so long goes under a flap: the mark, the picture's layers, and how far a point of a drawing is into the flap from its edge. */
function placed(shape: Shape, long: number, { end, under, lean, size, hidden }: Place) {
  // Across the middle, or a circle its edge cuts across.
  const [from, to] = [
    [25 - long / 2, 25.13],
    [25 + long / 2, 24.87],
  ] as const;
  const centre = [26 - under / 6, 25] as const;
  const isCircle = shape.kind === 'circle';
  const edge = isCircle ? 25 : end === 'to' ? to[0] - under : from[0] + under;
  const [sine, cosine] = [Math.sin, Math.cos].map((of) => of((lean * Math.PI) / 180)) as [
    number,
    number,
  ];
  const slant = 75 * (sine / cosine);
  const past = end === 'to' ? 150 : -100;
  const inPicture = ([x, y]: readonly [number, number]): PicturePoint => [x * MM, y * MM];
  const flap = (
    [
      [edge + slant, -50],
      [past, -50],
      [past, 100],
      [edge - slant, 100],
    ] as const
  ).map(inPicture);
  const layers: PictureLayers = { orders: [], covers: [pictureCover(flap, 1)] };
  const mark = {
    id: 'mark',
    ...shape,
    from: inPicture(isCircle ? centre : from),
    to: inPicture(isCircle ? centre : to),
    under: {
      [end]: 1,
      ...(hidden ? { hidden } : {}),
      ...(shape.kind.endsWith('-line') ? { ownPen: true } : {}),
    },
  } as KnownDiagramAnnotation;
  const px = CARD_FRAME_PX * MM * size;
  const into = ({ x, y }: SvgPoint) =>
    (end === 'to' ? 1 : -1) * ((x - edge * px) * cosine + (y - 25 * px) * sine);
  return { mark, layers, into };
}

/** What of the way a mark is drawn there is not as it should be; null where the flap is not over one end of it alone. */
function amiss(shape: Shape, place: Place, { long = 25, inColor = false }: Tried): string[] | null {
  if (place.under > long - 1) return null;
  const { mark, layers, into } = placed(shape, long, place);
  const { most } = markDepths(mark, { layers, marks: [mark], ...CANVAS_SIZES })!;
  const drawn = drawnOf(mark, layers, place.size, inColor ? IN_COLOR : DEFAULT_DIAGRAM_STYLE);
  if (!drawn || most.from + most.to !== 1) return null;
  const { front, dots, outlined, pen } = drawn;
  const wrong: string[] = [];
  const slight = 0.02 * pen;
  if (place.hidden && dots.length > 0) wrong.push('dots, though hidden');
  if (dots.flat().some((corner) => into(corner) < -HALF_EDGE)) wrong.push('a dot past the edge');
  const middles = dots.map(([a, , c]) => ({ x: (a!.x + c!.x) / 2, y: (a!.y + c!.y) / 2 }));
  if (middles.some((a, i) => middles.slice(i + 1).some((b) => apart(a, b) < 1.45 * pen)))
    wrong.push('two dots too near');
  const inkEnds = inColor ? -HALF_EDGE : LAP - HALF_EDGE;
  const furthest = Math.max(...front.flatMap((outline) => along(outline, pen / 4)).map(into));
  if (furthest > inkEnds + slight) wrong.push('solid over the line of the edge');
  if (!outlined?.over?.ink.length && front.length > 0 && furthest < inkEnds - slight)
    wrong.push('solid short of the edge');
  if (!outlined) return wrong;
  const { ink, fill, over } = outlined;
  if (!over) {
    if (ink.some((at) => into(at) < HALF_EDGE - slight)) wrong.push('a head under it on the edge');
    return wrong;
  }
  for (const [points, cover, ends, what] of [
    [ink, over.ink, inkEnds, 'a head'],
    [fill, over.fill, -HALF_EDGE, 'what fills a head'],
  ] as const)
    for (const at of points) {
      const isHidden = underAny(at, cover);
      if (!isHidden && into(at) > ends + slight) wrong.push(`${what} over the line of the edge`);
      if (isHidden && into(at) < ends - slight) wrong.push(`${what} hidden short of the edge`);
    }
  return [...new Set(wrong)];
}

describe('where a mark goes under a flap', () => {
  it.each(SHAPES)(
    '%s is solid as far as the line of its edge, and dotted or hidden from there',
    (_, shape, tried = {}) => {
      const isLine = shape.kind.endsWith('-line') || shape.kind === 'circle';
      const hasHidden = !isLine && shape.kind !== 'pleat-arrow';
      const ends = isLine ? (['from'] as const) : (['from', 'to'] as const);
      const { long = 25 } = tried;
      const wrong: string[] = [];
      let [places, partly] = [0, 0];
      for (const size of [1, 2.5])
        for (const lean of [-70, -35, 0, 45, 72])
          // By one end, across the middle, and by the head at the other.
          for (const under of [1.5, 4, long / 2, long - 3.4, long - 2.4])
            for (const end of ends)
              for (const hidden of hasHidden ? [false, true] : [false]) {
                const place = { end, under, lean, size, hidden };
                const found = amiss(shape, place, tried);
                places += 1;
                if (found) partly += 1;
                for (const what of found ?? []) wrong.push(`${what}: ${JSON.stringify(place)}`);
              }
      expect(wrong).toEqual([]);
      expect(partly / places).toBeGreaterThan(0.6);
    }
  );
});
