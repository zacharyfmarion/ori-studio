/**
 * A step as its card draws it, for a video to lay down in the plane of its pose
 * (`FoldVideoDrawing`): the paper in one picture, the marks in another.
 */
import {
  FOLD_VIDEO_PEN_EDGE,
  type FoldVideoDrawing,
  type FoldVideoPose,
} from '../../fold/video/foldVideo';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import { svgToBitmap } from '../../lib/svgToPng';
import {
  isTurn,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramHanStyle,
} from '../document/diagramDocument';
import { cardSharpness, lengthOnCard } from '../fold/foldVideoMarks';
import { svgDocument } from '../pages/composeDiagramPage';
import {
  diagramVideoStepLayers,
  diagramVideoTurnLayers,
  holding,
  scaled,
  type DiagramVideoLayer,
} from './diagramVideoPictureLayers';
import { pictureSidesIn, pictureUnitIn } from './diagramVideoPicturePlane';
import { inDiagramFonts } from './diagramVideoPictureText';

export interface DiagramVideoDrawingRequest {
  /** A step, or a turn that has no paper on either side to turn: that is its symbol alone. */
  entry: DiagramEntry;
  assets: DiagramDocument['assets'];
  pose: FoldVideoPose;
  /** How much of the paper a picture of the video is across there (`FoldVideoStudio.spans`): the pens are as heavy in every step. */
  span: number;
  /** The video's, in place of the document's: but for its light, which a 3D picture has from when it was captured. */
  style: PaperStyle;
  /** The document's. */
  hanStyle: DiagramHanStyle;
}

/** Null for a step with nothing to draw. */
export async function diagramVideoDrawing({
  entry,
  assets,
  pose: { box },
  span,
  style: paperStyle,
  hanStyle,
}: DiagramVideoDrawingRequest): Promise<FoldVideoDrawing | null> {
  const unit = pictureUnitIn(box);
  const px = { paper: (FOLD_VIDEO_PEN_EDGE * unit) / span, marks: lengthOnCard(unit, span) };
  const style = { style: paperStyle };
  const { paper, marks } = isTurn(entry)
    ? diagramVideoTurnLayers(entry, style, px)
    : diagramVideoStepLayers(entry, assets, style, px);
  const drawn = [paper, marks].flatMap((layer) => (layer ? scaled(layer.box, 1 / layer.px) : []));
  if (drawn.length === 0) return null;
  const all = holding(drawn);
  const pixels = px.marks * cardSharpness(scaled(all, px.marks));
  const [width, height] = [Math.round(all.width * pixels), Math.round(all.height * pixels)];
  /** What both pictures take up of the step's, in whole pixels. */
  const taken = { ...all, width: width / pixels, height: height / pixels };

  const pictureOf = async (layer: DiagramVideoLayer | null) => {
    if (!layer) return null;
    const { markup, fonts } = await inDiagramFonts(layer.markup, hanStyle);
    const page = scaled(taken, layer.px);
    const svg = svgDocument({
      widthPt: page.width,
      heightPt: page.height,
      originPt: page,
      fonts,
      body: [markup],
    });
    return svgToBitmap(svg, width, height);
  };
  const [paperPicture, marksPicture] = await Promise.all([pictureOf(paper), pictureOf(marks)]);
  return {
    ...pictureSidesIn(box, taken),
    paper: paperPicture,
    marks: marksPicture,
    lines: new Float32Array(),
    reach: 0,
  };
}
