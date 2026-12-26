/**
 * What the Diagram draws on a step's flat paper, as one clear picture for a
 * video to lay there before the step folds (`fold/video/foldVideo.ts`): the
 * marks a pull gives the step, on its layers unspread, as the video shows
 * them. The pen is as heavy beside the picture in every step, however large
 * the step's paper is drawn there.
 */
import { flatSceneOf } from '../../fold/engine/foldEngineWire';
import type { FoldVideoDrawingOf } from '../../fold/video/foldVideoDrawingsSource';
import { svgToBitmap } from '../../lib/svgToPng';
import { CARD_FRAME_PX } from '../annotate/canvasInk';
import { hidesLinesUnder, markReach } from '../annotate/linesUnderMarks';
import { placeAnnotations } from '../annotate/paintAnnotations';
import { SVG_NS } from '../upload/svgSanitize';
import { FOLD_PULL_RENDER } from './foldPull';
import { readFoldStepCapture } from './foldStepCapture';
import { foldStepPicture, pictureLayers, pictureOnState } from './foldStepPicture';

/** The share of a video's picture a card would take up with its marks as heavy as the video's. */
const CARD_SHARE = 0.75;
/** The picture's pixels for each of a card's, and the most it has across, for marks that reach far past the paper. */
const SHARPNESS = 9;
const LONGEST = 2048;

/** How long `length` of the paper is on that card, in CSS px, where the video's picture is `span` of it across. */
export const lengthOnCard = (length: number, span: number): number =>
  (CARD_FRAME_PX * length) / (CARD_SHARE * span);

/** How many pixels a picture that takes up `box` of the card has for each of the card's. */
export const cardSharpness = ({ width, height }: { width: number; height: number }): number =>
  Math.min(SHARPNESS, LONGEST / Math.max(width, height));

/**
 * Null for a step the Diagram draws no lines or arrows for: one of 3D paper, a
 * turn, or a Repeat, whose callout says what the video's own words do.
 */
export const foldVideoMarks: FoldVideoDrawingOf = async (session, asked, t) => {
  const { sequence, step, span, style: paperStyle } = asked;
  const style = { style: paperStyle };
  const read = await readFoldStepCapture(session, { sequence, step, moment: 'before' }, t);
  if (read.status !== 'ready')
    throw new Error(`The step’s marks could not be read: ${read.status}`);
  const { repeat: _callout, ...input } = read.input.picture;
  if (!input.action || !flatSceneOf(input.shown)) return null;
  const { captured, marks } = foldStepPicture(input, FOLD_PULL_RENDER);
  const paper = pictureOnState(captured);
  if (!paper || marks.length === 0) return null;
  const { origin, unit, frame } = paper;
  // The frame's own size on that card, on which a pen is what it is on any.
  const framePx = lengthOnCard(unit, span);
  const card = { x: 0, y: 0, width: frame.width * framePx, height: frame.height * framePx };
  const layers = pictureLayers(captured, FOLD_PULL_RENDER);
  const placed = placeAnnotations(marks, card, framePx, style, layers);
  const box = placed?.inkBounds;
  if (!placed || !box) return null;

  const scale = cardSharpness(box);
  const svg =
    `<svg xmlns="${SVG_NS}" width="${box.width}" height="${box.height}" ` +
    `viewBox="${box.x} ${box.y} ${box.width} ${box.height}">${placed.markup()}</svg>`;
  const onPaper = ([u, v]: readonly [number, number]) =>
    [origin.x + unit * u, origin.y - unit * v] as const;
  const [left, top] = onPaper([box.x / framePx, box.y / framePx]);
  const [right, bottom] = onPaper([(box.x + box.width) / framePx, (box.y + box.height) / framePx]);
  const lines = marks.filter(hidesLinesUnder);
  return {
    paper: null,
    marks: await svgToBitmap(svg, box.width * scale, box.height * scale),
    left,
    right,
    bottom,
    top,
    lines: Float32Array.from(lines.flatMap(({ from, to }) => [...onPaper(from), ...onPaper(to)])),
    reach: markReach(style) * CARD_SHARE * span,
  };
};
