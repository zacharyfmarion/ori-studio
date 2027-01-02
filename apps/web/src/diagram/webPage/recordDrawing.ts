/**
 * A step as its card draws it, for a player to lay in the plane of its pose
 * (`RecordedDrawing`): what the video makes two bitmaps of
 * (`diagram/video/diagramVideoDrawing.ts`), as SVG, and each mark on its own, as
 * it goes with the layers it is on once a reader opens those.
 */
import { FOLD_VIDEO_PEN_EDGE } from '../../fold/video/foldVideo';
import { carryAnnotation, type PicturePoint } from '../annotate/annotationModel';
import { hidesLinesUnder, linesUnderMarks } from '../annotate/linesUnderMarks';
import {
  isTurn,
  type DiagramHanStyle,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { lengthOnCard } from '../fold/foldVideoMarks';
import { svgDocument } from '../pages/composeDiagramPage';
import type { PictureBox } from '../pictures/paintDiagramStep';
import { FINDING_COLORS, withPaperMarked } from '../player/paperFills';
import type { PlanePoint, RecordedDrawing, RecordedMark } from '../player/recordedDiagram';
import type { DiagramVideoDrawingRequest } from '../video/diagramVideoDrawing';
import {
  diagramVideoStepParts,
  diagramVideoTurnLayers,
  holding,
  scaled,
  type DiagramVideoLayer,
} from '../video/diagramVideoPictureLayers';
import { pictureSidesIn, pictureUnitIn } from '../video/diagramVideoPicturePlane';
import { inDiagramFonts } from '../video/diagramVideoPictureText';
import { viewOfStep } from '../zoom/stepView';
import { fromBox } from '../zoom/zoomFrames';
import type { MarkFootings } from './markFootings';
import { withPensShared } from './sharedPens';

/** Null for a step with nothing to draw. `footings` says what marks are on; null where nothing is known of the layers. */
export async function recordDrawing(
  request: DiagramVideoDrawingRequest,
  footings: MarkFootings | null
): Promise<RecordedDrawing | null> {
  const { entry, pose, span, style: paperStyle, hanStyle } = request;
  const unit = pictureUnitIn(pose.box);
  const px = { paper: (FOLD_VIDEO_PEN_EDGE * unit) / span, marks: lengthOnCard(unit, span) };
  const style = { style: paperStyle };
  if (isTurn(entry)) {
    const { marks } = diagramVideoTurnLayers(entry, style, px);
    if (!marks) return null;
    const taken = scaled(marks.box, 1 / marks.px);
    const sides = pictureSidesIn(pose.box, taken);
    const svg = await pictureOf(marks, taken, hanStyle);
    const glyph = { ...sides, svg, points: [], on: [], turns: false, isLine: false, line: null };
    return { ...sides, paper: null, marks: [glyph], reach: 0 };
  }
  const { paper, marks } = partsWithPaperMarked(entry, request, px);
  const drawn = [paper, ...marks.map(({ layer }) => layer)].flatMap((layer) =>
    layer ? scaled(layer.box, 1 / layer.px) : []
  );
  if (drawn.length === 0) return null;
  const taken = holding(drawn);
  /** From the units of what the step's marks are drawn on to the plane. */
  const inPlane = planeOf(entry, pose.box, unit);
  const recorded = await Promise.all(
    marks.map(async ({ mark, layer }): Promise<RecordedMark & { reach: number }> => {
      const box = scaled(layer.box, 1 / layer.px);
      const covering = linesUnderMarks({ ...entry, annotations: [mark] }, request.assets, style);
      const reach = (covering?.tolerance ?? 0) * unit;
      const points = pointsOf(mark).map(inPlane.fromMarks);
      const [from, to] = covering?.lines[0]?.map(inPlane.fromPicture) ?? [];
      const isLine = hidesLinesUnder(mark);
      return {
        ...pictureSidesIn(pose.box, box),
        svg: await pictureOf(layer, box, hanStyle),
        points,
        on: footings?.({ points, isLine, near: reach }) ?? points.map(() => null),
        turns: mark.text === undefined,
        isLine,
        line: from && to ? [...from, ...to] : null,
        reach,
      };
    })
  );
  return {
    ...pictureSidesIn(pose.box, taken),
    paper: paper && (await pictureOf(paper, taken, hanStyle)),
    marks: recorded.map(({ reach: _reach, ...mark }) => mark),
    reach: Math.max(0, ...recorded.map(({ reach }) => reach)),
  };
}

/** A step's parts, the paper that shows in them marked for a reader to color (`paperFills.ts`). */
function partsWithPaperMarked(
  entry: DiagramStep,
  { assets, style }: DiagramVideoDrawingRequest,
  px: { paper: number; marks: number }
): ReturnType<typeof diagramVideoStepParts> {
  const asked = diagramVideoStepParts(entry, assets, { style }, px);
  const finding = { style: { ...style, paper: FINDING_COLORS } };
  const found = diagramVideoStepParts(entry, assets, finding, px);
  const marked = <Layer extends DiagramVideoLayer | null>(layer: Layer, other: Layer): Layer =>
    layer && other ? { ...layer, markup: withPaperMarked(layer.markup, other.markup) } : layer;
  return {
    paper: marked(asked.paper, found.paper),
    marks: asked.marks.map(({ mark, layer }, k) => ({
      mark,
      layer: marked(layer, found.marks[k]?.layer ?? layer),
    })),
  };
}

/** What both the marks of a step and its picture are measured in, in the plane of its pose. */
function planeOf(
  entry: DiagramStep,
  { left, top }: DiagramVideoDrawingRequest['pose']['box'],
  unit: number
) {
  const { window } = viewOfStep(entry);
  const fromPicture = ([x, y]: PlanePoint): PlanePoint => [left + x * unit, top - y * unit];
  const fromMarks = (point: PicturePoint) => fromPicture(window ? fromBox(window, point) : point);
  return { fromPicture, fromMarks };
}

/** The points that a mark is carried by when the picture under it moves. */
function pointsOf(mark: KnownDiagramAnnotation): PicturePoint[] {
  const points = new Map<string, PicturePoint>();
  carryAnnotation(mark, {
    point: (at) => {
      points.set(at.join(), at);
      return at;
    },
    vector: (way) => way,
    corner: () => null,
    mirrors: false,
    turnDeg: 0,
  });
  return [...points.values()];
}

/** `within` is what it takes up, in the picture's units. */
async function pictureOf(
  layer: DiagramVideoLayer,
  within: PictureBox,
  hanStyle: DiagramHanStyle
): Promise<string> {
  const { markup, fonts } = await inDiagramFonts(withPensShared(layer.markup), hanStyle);
  const page = scaled(within, layer.px);
  return svgDocument({
    widthPt: page.width,
    heightPt: page.height,
    originPt: page,
    fonts,
    body: [markup],
  });
}
