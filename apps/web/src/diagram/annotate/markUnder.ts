/**
 * How deep in the folds a step's mark goes, and what of it that puts under the
 * paper: its Depths (`markDepth.ts`) read along the line it is drawn along, on
 * the whole picture where its step is enlarged, or, for a mark saved before it
 * had them, its ends behind a flap (`behindFlaps.ts`).
 *
 * Pure.
 */
import {
  isKnownAnnotation,
  type DiagramAnnotation,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { asideReach } from '../../lib/stepDiagram/arrowheadUnder';
import {
  whiteArrowBand,
  whiteArrowSize,
  type WhiteArrowBand,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { arrowPolyline, circleRadius, drawnArrowPolyline } from './annotationHit';
import { DEFAULT_WHITE_ARROW, depthEnds, isArrowKind, type PicturePoint } from './annotationModel';
import { bandDepths } from './bandDepth';
import { hiddenArcs, hiddenStretches, ringLine, type HiddenStretch } from './behindFlaps';
import { INK_UNITS } from './canvasInk';
import type { FoldLine } from './edgeCover';
import {
  arrowDepths,
  lengthOf,
  lineDepths,
  nearestDepths,
  sidesOf,
  type CoverOver,
  type HiddenAtDepth,
  type MarkDepths,
} from './markDepth';
import { flapsOf } from './pictureFlaps';
import type { PictureLayers } from './pictureGeometry';
import { colorsApart } from './shadeColor';
import { fromBox, intoBox } from '../zoom/zoomFrames';
import type { PictureBox } from '../zoom/zoomModel';

/** What a mark goes under, and the sizes it is drawn at, in picture units. */
export interface MarkOnFolds {
  layers: PictureLayers;
  /** The step's marks, whose fold lines part an arrow's tail from its tip. */
  marks: readonly DiagramAnnotation[];
  /** One ink, which a hook is sized in. */
  ink: number;
  /** The radius of a circle that says none. */
  ringRadius: number;
  /** The pens it is drawn in and beside; as wide as nothing, unsaid. */
  pens?: UnderPens;
  /** The mark as it is drawn, where that is not between the ends it was laid with. */
  drawnAs?: KnownDiagramAnnotation;
}

/** The pens a mark's cut along the paper's edge is made to: those the edge and the step's fold lines are drawn in, and an arrow's. */
type UnderPens = Record<'edge' | 'valley' | 'mountain' | 'arrow', UnderPen>;

interface UnderPen {
  /** How wide it is, in picture units. */
  width: number;
  color: string;
}

const NO_PEN: UnderPen = { width: 0, color: '#000000' };
const NO_PENS: UnderPens = { edge: NO_PEN, valley: NO_PEN, mountain: NO_PEN, arrow: NO_PEN };

/** How much of half a line's pen a mark of much the same colour goes over it, where it stops there. */
const LAP = 0.5;
/** How far apart two colours can look (`colorsApart`) and be much the same: black and a dark grey are. */
const SAME_COLOR = 20;

/** How far to either side of a mark, and past its ends, the paper over it is wanted, in ink: as far as its head reaches, laid on under an edge. */
const ROOM_INKS = 14;

/** The sizes the canvas draws a mark at. */
export const CANVAS_SIZES = { ink: INK_UNITS, ringRadius: circleRadius(INK_UNITS) };

/** How deep a mark can go at each end, and what of it each Depth hides; null for a kind that has none. */
export function markDepths(mark: KnownDiagramAnnotation, on: MarkOnFolds): MarkDepths | null {
  if (depthEnds(mark.kind).length === 0) return null;
  const { layers, marks, pens = NO_PENS } = on;
  const { window } = layers;
  const flaps = flapsOf(layers);
  const onPicture = (at: PicturePoint) => (window ? fromBox(window, at) : at);
  const unit = window ? Math.max(window.width, window.height) : 1;
  const half = ({ width }: UnderPen) => (width / 2) * unit;
  const color = mark.color ?? (foldPen(mark, pens) ?? pens.arrow).color;
  const lapOver = (pen: UnderPen) =>
    colorsApart(color, pen.color) < SAME_COLOR ? LAP * half(pen) : 0;
  const folds = marks.flatMap((line): FoldLine[] => {
    const pen = isKnownAnnotation(line) && foldPen(line, pens);
    return pen ? [[onPicture(line.from), onPicture(line.to), half(pen), lapOver(pen)]] : [];
  });
  const [edge, lap] = [half(pens.edge), lapOver(pens.edge)];
  const inUnits = (depths: MarkDepths) => (window ? inWindow(depths, window) : depths);
  if (mark.kind === 'white-arrow') {
    const band = arrowBand(mark, CANVAS_SIZES.ink * unit, onPicture);
    const drawn = arrowBand(on.drawnAs ?? mark, on.ink * unit, onPicture);
    if (!band || !drawn) return null;
    const pen = pens.arrow.width * unit;
    return inUnits(bandDepths(band, flaps, { folds, drawn, edge, lap, pen }));
  }
  const returns = mark.kind === 'fold-unfold-arrow';
  // Its strokes run to one side of the line it is read along.
  const aside = returns || mark.kind === 'pleat-arrow';
  const canvas = markLine(mark, CANVAS_SIZES);
  const line = canvas.map(onPicture);
  const drawn = markLine(on.drawnAs ?? mark, on).map(onPicture);
  const ink = on.ink * unit;
  const room = aside ? asideReach(lengthOf(sidesOf(drawn)), ink) : ROOM_INKS * ink;
  const reading = { edge, lap, room };
  if (mark.kind === 'circle') {
    const along = mark.radius === undefined ? canvas : line;
    return inUnits(lineDepths(line, flaps, { closed: true, drawn, along, ...reading }));
  }
  if (!depthEnds(mark.kind).includes('to'))
    return inUnits(lineDepths(line, flaps, { drawn, ...reading }));
  return inUnits(
    arrowDepths(line, flaps, {
      // A fold-and-unfold arrow's head is on its return, back beside its tail.
      head: returns ? 'from' : 'to',
      folds,
      drawn,
      ink: CANVAS_SIZES.ink * unit,
      ...reading,
    })
  );
}

/** The pen a fold line of a step is drawn in; null for any other mark. */
function foldPen({ kind }: KnownDiagramAnnotation, pens: UnderPens): UnderPen | null {
  if (kind === 'valley-line') return pens.valley;
  return kind === 'mountain-line' ? pens.mountain : null;
}

/** A white or solid arrow as the band it is drawn as, at one `ink` of the whole picture; null for one of no length. */
function arrowBand(
  arrow: KnownDiagramAnnotation,
  ink: number,
  onPicture: (at: PicturePoint) => PicturePoint
): WhiteArrowBand | null {
  const line = arrow.path ? arrowPolyline(arrow) : [arrow.from, arrow.to];
  const { width, tail } = DEFAULT_WHITE_ARROW;
  const size = whiteArrowSize(arrow.width ?? width, { ink });
  return whiteArrowBand(line.map(onPicture), size, arrow.tail ?? tail);
}

/** A mark's Depths on the whole picture, the paper over it in the units of its enlarged step's window. */
function inWindow(depths: MarkDepths, window: PictureBox): MarkDepths {
  const unit = Math.max(window.width, window.height);
  return {
    ...depths,
    covers: (at) =>
      depths.covers(at).map(({ cover, edge, lap = 0, ...part }) => ({
        ...part,
        cover: cover.map((ring) => ring.map((point) => intoBox(window, point))),
        edge: edge / unit,
        lap: lap / unit,
      })),
  };
}

/** The line a mark is drawn along at these sizes, its points the same places along it at every size. */
function markLine(
  mark: KnownDiagramAnnotation,
  { ink, ringRadius }: Pick<MarkOnFolds, 'ink' | 'ringRadius'>
): readonly PicturePoint[] {
  if (mark.kind === 'circle') return ringLine(mark.from, mark.radius ?? ringRadius);
  return isArrowKind(mark.kind) ? drawnArrowPolyline(mark, ink) : [mark.from, mark.to];
}

/** What of a mark is under the paper, and, at its Depths, the paper over that. */
export interface MarkUnderPaper extends HiddenAtDepth {
  covers?: readonly CoverOver[];
}

/** What of a mark is under the paper; null for one in front. */
export function underPaper(mark: KnownDiagramAnnotation, on: MarkOnFolds): MarkUnderPaper | null {
  if (mark.under) {
    const depths = markDepths(mark, on);
    return depths && { ...depths.hidden(mark.under), covers: depths.covers(mark.under) };
  }
  const stretches = behindStretches(mark, on);
  return stretches.length > 0 ? { stretches, head: false } : null;
}

/**
 * The Depths a mark is drawn at, or, for one with ends behind a flap, those
 * that draw it most nearly: never both 0 for one dotted where no Depth takes
 * it, which would read as in front already.
 */
export function depthsShown(
  mark: KnownDiagramAnnotation,
  depths: MarkDepths,
  on: MarkOnFolds
): { from: number; to: number } {
  if (!mark.under) {
    const dotted = behindStretches(mark, on);
    if (dotted.length === 0) return { from: 0, to: 0 };
    const near = nearestDepths(depths, dotted);
    if (near.from > 0 || near.to > 0) return near;
    const { from: tail, to: tip } = mark.behind!;
    return depths.shape === 'arrow' ? { from: tail ? 1 : 0, to: tip ? 1 : 0 } : { from: 1, to: 0 };
  }
  const { from = 0, to = 0 } = mark.under;
  return { from: Math.min(from, depths.most.from), to: Math.min(to, depths.most.to) };
}

/** Where a mark with ends behind a flap is under it, as it has been drawn since before it had Depths. */
function behindStretches(
  mark: KnownDiagramAnnotation,
  { layers, ringRadius }: MarkOnFolds
): HiddenStretch[] {
  const { kind, behind, from, to, radius = ringRadius } = mark;
  if (!behind || depthEnds(kind).length === 0) return [];
  if (kind === 'circle') return behind.from ? hiddenArcs(from, radius, behind.from, layers) : [];
  return hiddenStretches(isArrowKind(kind) ? arrowPolyline(mark) : [from, to], behind, layers);
}
