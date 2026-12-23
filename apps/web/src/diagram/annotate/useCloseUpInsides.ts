import { useMemo } from 'react';
import {
  isKnownAnnotation,
  type DiagramAnnotation,
  type DiagramStyle,
} from '../document/diagramDocument';
import type { StepPictureSource } from '../pictures/paintDiagramStep';
import { closeUpPictureUrl, zoomedPictureUrl } from '../pictures/useStepPictureUrl';
import type { ZoomedSource } from '../zoom/paintZoomed';
import { xrayInsides, type XRayInsideDrawn, type XRayInsidesInput } from '../xray/useXRayInsides';
import { closeUpScale, type PictureFrame } from './annotationModel';
import {
  annotationDrawing,
  closeUpMarks,
  type AnnotationDrawing,
  type AnnotationPaper,
} from './annotationPrimitives';
import type { PictureLayers } from './pictureGeometry';

/** A close-up's inside as the Annotate canvas draws it (15f), in the drawing's px. */
export interface CloseUpInside {
  id: string;
  /** The close-up's ring, its inside clipped to it. */
  clip: { x: number; y: number; r: number };
  /** What the inside is filled with under the picture: the page's white. */
  ground: string;
  /** The picture painted again, larger, and where its box lands. */
  picture: { url: string; x: number; y: number; width: number; height: number } | null;
  /** The step's other marks drawn larger, and where their drawing's frame lands. */
  marks: { drawing: AnnotationDrawing; x: number; y: number };
  /**
   * Each x-ray's window its area takes in, drawn larger with the marks and
   * under them (Revision 3, R3-20 A), in their drawing's px.
   */
  xRays: readonly XRayInsideDrawn[];
}

/** What a canvas's close-ups' insides are drawn from. */
export interface CloseUpInsidesInput {
  /** The canvas's drawing, compiled with the frame `framePx` across. */
  drawing: AnnotationDrawing | null;
  /** The annotations as the canvas draws them, a drag's included. */
  shown: readonly DiagramAnnotation[];
  /** The step's, as the store has them: the scale each close-up's picture is painted at. */
  committed: readonly DiagramAnnotation[];
  source: StepPictureSource | null;
  /** An enlarged step's window: what its close-ups show of its picture (Revision 2). */
  zoomed?: ZoomedSource | null;
  style: DiagramStyle;
  layers: PictureLayers | null;
  /** A References picture's sheet (17b): a label's halo is filled with the face it stands on. */
  paper?: AnnotationPaper | null;
  pictureFrame: PictureFrame | null;
  framePx: number;
  /**
   * What each close-up draws the x-rays' windows its area takes in from
   * (R3-20 A), as the canvas draws its own (`useXRayInsides`): the step, its
   * enlarged view, and what every id they declare starts with. Without it,
   * none is drawn there.
   */
  xRays?: Pick<XRayInsidesInput, 'step' | 'zoom' | 'idPrefix'> | null;
}

/**
 * Each close-up's inside on the Annotate canvas (15f), as a page paints it:
 * the picture painted again at the close-up's scale, its pens at their print
 * weight, and the step's other marks — `shown`, a drag's included — drawn
 * larger with it. The picture is painted at the scale the step has the
 * close-up at (`committed`): a ring dragged stretches the picture it has
 * until the drag lands and it is painted again at the new one, and a move
 * only shifts it. On an enlarged step, its window painted again, clipped to
 * its frame with its boundary, as its card's close-ups are. Each x-ray's
 * window its area takes in is drawn with the marks, under them (R3-20 A).
 */
export function closeUpInsides({
  drawing,
  shown,
  committed,
  source,
  zoomed = null,
  style,
  layers,
  paper = null,
  pictureFrame,
  framePx,
  xRays = null,
}: CloseUpInsidesInput): readonly CloseUpInside[] {
  if (!drawing || drawing.closeUps.length === 0 || !pictureFrame) return [];
  return drawing.closeUps.map((closeUp, index): CloseUpInside => {
    const stored = committed.find((annotation) => annotation.id === closeUp.id);
    const paintedAt = stored && isKnownAnnotation(stored) ? closeUpScale(stored) : closeUp.scale;
    const painted = zoomed
      ? zoomedPictureUrl(zoomed, style, paintedAt)
      : source
        ? closeUpPictureUrl(source, style, paintedAt)
        : null;
    const { frame } = closeUp;
    // Its frame on the close-up's: a pixel for a pixel, unless painted at another scale.
    const m = painted
      ? Math.max(frame.width, frame.height) / Math.max(painted.frame.width, painted.frame.height)
      : 1;
    // The marks at the scale it is shown at, a drag's included, the windows its area takes in among them.
    const others = closeUpMarks(shown, drawing, closeUp);
    const marks = annotationDrawing(
      others,
      pictureFrame,
      framePx * closeUp.scale,
      style,
      layers,
      paper
    );
    return {
      id: closeUp.id,
      clip: closeUp.inset,
      ground: closeUp.ground,
      picture: painted && {
        url: painted.url,
        x: frame.x - painted.frame.x * m,
        y: frame.y - painted.frame.y * m,
        width: painted.widthPx * m,
        height: painted.heightPx * m,
      },
      marks: { drawing: marks, x: frame.x, y: frame.y },
      xRays: xRays
        ? xrayInsides({
            ...xRays,
            drawing: marks,
            shown: others,
            style,
            framePx: framePx * closeUp.scale,
            idPrefix: `${xRays.idPrefix}-close-up-${index}`,
          })
        : [],
    };
  });
}

/** {@link closeUpInsides}, worked out again only when what it is drawn from changes. */
export function useCloseUpInsides(input: CloseUpInsidesInput): readonly CloseUpInside[] {
  const {
    drawing,
    shown,
    committed,
    source,
    zoomed = null,
    style,
    layers,
    paper = null,
    pictureFrame,
    framePx,
    xRays = null,
  } = input;
  return useMemo(
    () =>
      closeUpInsides({
        drawing,
        shown,
        committed,
        source,
        zoomed,
        style,
        layers,
        paper,
        pictureFrame,
        framePx,
        xRays,
      }),
    [drawing, shown, committed, source, zoomed, style, layers, paper, pictureFrame, framePx, xRays]
  );
}
