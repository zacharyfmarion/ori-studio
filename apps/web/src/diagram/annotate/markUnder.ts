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
import { arrowPolyline, circleRadius, drawnArrowPolyline } from './annotationHit';
import { depthEnds, isArrowKind, type PicturePoint } from './annotationModel';
import { hiddenArcs, hiddenStretches, ringLine, type HiddenStretch } from './behindFlaps';
import { INK_UNITS } from './canvasInk';
import {
  arrowDepths,
  lineDepths,
  nearestDepths,
  type HiddenAtDepth,
  type MarkDepths,
} from './markDepth';
import { flapsOf, pictureCover } from './pictureFlaps';
import type { PictureLayers } from './pictureGeometry';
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
  /** The mark as it is drawn, where that is not between the ends it was laid with. */
  drawnAs?: KnownDiagramAnnotation;
}

/** The sizes the canvas draws a mark at. */
export const CANVAS_SIZES = { ink: INK_UNITS, ringRadius: circleRadius(INK_UNITS) };

/** How deep a mark can go at each end, and what of it each Depth hides; null for a kind that has none. */
export function markDepths(mark: KnownDiagramAnnotation, on: MarkOnFolds): MarkDepths | null {
  if (depthEnds(mark.kind).length === 0) return null;
  const { layers, marks } = on;
  const { window } = layers;
  const flaps = flapsOf(layers);
  const onPicture = (at: PicturePoint) => (window ? fromBox(window, at) : at);
  const canvas = markLine(mark, CANVAS_SIZES);
  const line = canvas.map(onPicture);
  const drawn = markLine(on.drawnAs ?? mark, on).map(onPicture);
  if (mark.kind === 'circle') {
    const along = mark.radius === undefined ? canvas : line;
    return lineDepths(line, flaps, { closed: true, drawn, along });
  }
  if (!depthEnds(mark.kind).includes('to')) return lineDepths(line, flaps, { drawn });
  const depths = arrowDepths(line, flaps, {
    // A fold-and-unfold arrow's head is on its return, back beside its tail.
    head: mark.kind === 'fold-unfold-arrow' ? 'from' : 'to',
    folds: marks.flatMap((line): [PicturePoint, PicturePoint][] =>
      isKnownAnnotation(line) && (line.kind === 'valley-line' || line.kind === 'mountain-line')
        ? [[onPicture(line.from), onPicture(line.to)]]
        : []
    ),
    drawn,
    ink: CANVAS_SIZES.ink * (window ? Math.max(window.width, window.height) : 1),
  });
  return window ? inWindow(depths, window) : depths;
}

/** An arrow's Depths on the whole picture, in the units of its enlarged step's window. */
function inWindow(depths: MarkDepths, window: PictureBox): MarkDepths {
  return {
    ...depths,
    hidden: (at) => {
      const { cover, ...under } = depths.hidden(at);
      const faces = cover.map(({ ring, order }) =>
        pictureCover(
          ring.map((point) => intoBox(window, point)),
          order
        )
      );
      return { ...under, cover: faces };
    },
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

/** What of a mark is under the paper; null for one in front. */
export function underPaper(mark: KnownDiagramAnnotation, on: MarkOnFolds): HiddenAtDepth | null {
  if (mark.under) return markDepths(mark, on)?.hidden(mark.under) ?? null;
  const stretches = behindStretches(mark, on);
  return stretches.length > 0 ? { stretches, head: false, cover: [] } : null;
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
    const near = nearestDepths(depths, dotted);
    if (dotted.length === 0 || near.from > 0 || near.to > 0) return near;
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
