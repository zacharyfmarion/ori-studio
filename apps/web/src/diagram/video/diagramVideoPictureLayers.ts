/**
 * What a step's card draws (`stepDrawing`), taken apart for a video: the paper
 * with what shows in it, and the marks over it, each in pens of its own. Both
 * from the top left corner of the step's picture.
 *
 * Pure: no DOM, no store.
 */
import { annotationsAsPainted } from '../annotate/annotationPrimitives';
import { linesUnderMarks } from '../annotate/linesUnderMarks';
import { CARD_FRAME_PX, placeAnnotations } from '../annotate/paintAnnotations';
import { paintTurnGlyph } from '../annotate/turnGlyph';
import {
  isKnownAnnotation,
  type DiagramAnnotation,
  type DiagramDocument,
  type DiagramStep,
  type DiagramStyle,
  type DiagramTurn,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { paintSource, type PictureBox } from '../pictures/paintDiagramStep';
import { paintedFrameLongerPx, stepPictureFrame } from '../pictures/pictureFrame';
import { prefixIds } from '../pictures/prefixIds';
import { stepDrawing } from '../pictures/useStepPictureUrl';
import { mmToCssPx } from '../../lib/paper/paperSvg';
import { xrayPainter } from '../xray/xrayPaint';
import { nestedOn, paintZoomedPicture, zoomCull } from '../zoom/paintZoomed';
import { markPaper, stepAsDrawn } from '../zoom/stepView';

/** One of the two pictures, as markup. */
export interface DiagramVideoLayer {
  /** In CSS px, its pens as wide as they print. */
  markup: string;
  /** How many of them one of the step's picture's units is. */
  px: number;
  /** What it takes up of them. */
  box: PictureBox;
}

export interface DiagramVideoLayers {
  paper: DiagramVideoLayer | null;
  marks: DiagramVideoLayer | null;
}

/** One of a step's marks, and the picture of it alone. */
export interface DiagramVideoMark {
  mark: KnownDiagramAnnotation;
  layer: DiagramVideoLayer;
}

/** An enlarged step's paper is what lies near its outline, which nothing here cuts. */
export function diagramVideoStepLayers(
  entry: DiagramStep,
  assets: DiagramDocument['assets'],
  style: DiagramStyle,
  px: { paper: number; marks: number }
): DiagramVideoLayers {
  const painting = paintingOf(entry, assets, style, px);
  return painting
    ? { paper: painting.paper, marks: painting.marks(null) }
    : { paper: null, marks: null };
}

/** The same with a picture for each of its marks, as it is among the others, from the one under them all to the one over them. */
export function diagramVideoStepParts(
  entry: DiagramStep,
  assets: DiagramDocument['assets'],
  style: DiagramStyle,
  px: { paper: number; marks: number }
): { paper: DiagramVideoLayer | null; marks: DiagramVideoMark[] } {
  const painting = paintingOf(entry, assets, style, px);
  if (!painting) return { paper: null, marks: [] };
  const marks = annotationsAsPainted(painting.over).flatMap((mark) => {
    const layer = painting.marks(mark.id);
    return layer ? [{ mark, layer }] : [];
  });
  return { paper: painting.paper, marks };
}

interface StepPainting {
  paper: DiagramVideoLayer;
  /** The marks that are drawn over the paper. */
  over: readonly DiagramAnnotation[];
  /** Those, or the one of them with this id. */
  marks: (only: string | null) => DiagramVideoLayer | null;
}

/** Null for a step with no picture to paint. */
function paintingOf(
  entry: DiagramStep,
  assets: DiagramDocument['assets'],
  style: DiagramStyle,
  px: { paper: number; marks: number }
): StepPainting | null {
  const step = stepAsDrawn(entry);
  const drawing = stepDrawing(step, assets, style, linesUnderMarks(step, assets, style));
  const frame = stepPictureFrame(step, assets);
  const atOne = drawing && paintedFrameLongerPx(drawing.source);
  if (!drawing || !frame || !atOne) return null;
  const { source, zoomed, layers, xRays } = drawing;
  const picture = { x: 0, y: 0, ...frame };
  /** What the marks are drawn on. */
  const window = zoomed?.view.window ?? picture;
  const inPaper = step.annotations.filter(showsInPaper);
  const over = step.annotations.filter((mark) => !showsInPaper(mark));
  const sheet = { paper: markPaper(step, assets) };
  const windows = { ...sheet, xRays: xRays && xrayPainter(xRays, style) };

  const cull = zoomed && zoomCull(zoomed.view, (longer(window) * px.paper) / mmToCssPx(1));
  const painted = paintSource(source, style, undefined, px.paper / atOne, cull);
  if (!painted) return null;
  const onPaper = placeAnnotations(
    inPaper,
    scaled(window, px.paper),
    longer(window) * px.paper,
    style,
    layers,
    windows
  );
  const paper: DiagramVideoLayer = {
    markup: `${nestedOn(painted, scaled(picture, px.paper), 'paper-') ?? ''}${onPaper?.markup() ?? ''}`,
    px: px.paper,
    box: cull
      ? scaled(cull, px.paper)
      : holding([
          {
            x: -painted.frame.x,
            y: -painted.frame.y,
            width: painted.widthPx,
            height: painted.heightPx,
          },
          ...(onPaper?.inkBounds ? [onPaper.inkBounds] : []),
        ]),
  };

  /** The paper inside a close-up, `scale` times as large. */
  const closeUpPicture = (scale: number, on: PictureBox, idPrefix: string) => {
    const acrossPx = longer(window) * px.paper * scale;
    const larger = zoomed
      ? paintZoomedPicture(zoomed, style, { scale: acrossPx / CARD_FRAME_PX })
      : paintSource(source, style, undefined, acrossPx / atOne);
    const shown = placeAnnotations(inPaper, on, acrossPx, style, layers, windows);
    return `${(larger && nestedOn(larger, on, idPrefix)) ?? ''}${prefixIds(shown?.markup() ?? '', idPrefix)}`;
  };
  const marks = (only: string | null): DiagramVideoLayer | null => {
    const placed = placeAnnotations(
      over,
      scaled(window, px.marks),
      longer(window) * px.marks,
      style,
      layers,
      { ...sheet, only }
    );
    return placed?.inkBounds
      ? { markup: placed.markup({ closeUpPicture }), px: px.marks, box: placed.inkBounds }
      : null;
  };
  return { paper, over, marks };
}

/** A turn's symbol, on the square its pose has for it as on its card. */
export function diagramVideoTurnLayers(
  turn: DiagramTurn,
  style: DiagramStyle,
  px: { marks: number }
): DiagramVideoLayers {
  const glyph = paintTurnGlyph(turn, { x: 0, y: 0, width: px.marks, height: px.marks }, style);
  return {
    paper: null,
    marks: glyph && { markup: glyph.markup, px: px.marks, box: glyph.bounds },
  };
}

/** The least box that holds them all. */
export function holding(boxes: readonly PictureBox[]): PictureBox {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

export const scaled = ({ x, y, width, height }: PictureBox, by: number): PictureBox => ({
  x: x * by,
  y: y * by,
  width: width * by,
  height: height * by,
});

const longer = ({ width, height }: PictureBox) => Math.max(width, height);

/** Whether a mark changes how the paper itself looks. */
const showsInPaper = (mark: DiagramAnnotation) =>
  isKnownAnnotation(mark) && (mark.kind === 'x-ray' || mark.kind === 'shade');
