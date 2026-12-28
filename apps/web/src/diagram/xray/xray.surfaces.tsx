import { renderToStaticMarkup } from 'react-dom/server';
import { DiagramCloseUpInsides } from '../../components/diagram/DiagramCloseUpInsides';
import { DiagramXRayInsides } from '../../components/diagram/DiagramXRayInsides';
import { PT_TO_CSS_PX } from '../../lib/paper/paperStyle';
import { annotationDrawing } from '../annotate/annotationPrimitives';
import { CARD_FRAME_PX } from '../annotate/canvasInk';
import { closeUpInsides } from '../annotate/useCloseUpInsides';
import { DEFAULT_DIAGRAM_STYLE, type DiagramStep } from '../document/diagramDocument';
import { estimateTextSetter } from '../pages/estimateTextSetter';
import { cellPicture } from '../pages/pagePictures';
import { paintSource, stepPictureSource, type PictureBox } from '../pictures/paintDiagramStep';
import { annotatedStepUrl, posedZoomUrl, zoomedStepUrl } from '../pictures/useStepPictureUrl';
import { paintZoomedPicture, zoomedSource } from '../zoom/paintZoomed';
import { markGeometry, viewFrame, viewOfStep } from '../zoom/stepView';
import { xrayInsides } from './useXRayInsides';
import { xraySurfaceOf } from './xrayPaint';

const style = DEFAULT_DIAGRAM_STYLE;

/** A page cell 60 mm square, its picture fitted to it: what a page, print, the PDF, the sheet and a step file draw through. */
export const XRAY_CELL = { pictureMm: { x: 10, y: 20, size: 60 }, mmPerUnit: null, frameMm: null };

/** One surface's x-rays: where its drawing's frame lands, in its units, its units per pt, and each window it paints. */
export interface XRaySurfaceDrawn {
  frame: PictureBox;
  unitsPerPt: number;
  /** Each window's markup (`xrayWindowMarkup`), in the surface's units: its inside and rim, or in Pose its rim. */
  windows: string[];
  /** Everything the surface draws, its windows among it. */
  markup: string;
}

/**
 * One close-up's windows on a surface (R3-20 A): the frame its inside draws
 * the picture on, `scale` times the picture's, in the units its windows'
 * markup is in, and each window it paints there.
 */
export interface XRayCloseUpDrawn {
  frame: PictureBox;
  windows: string[];
}

/** Where each group of `markup` that opens with the tag `open` holds its insides: past the tag, to its close. */
function groupRanges(markup: string, open: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (let at = markup.indexOf(open); at >= 0; at = markup.indexOf(open, at + 1)) {
    const tags = /<g[\s>]|<\/g>/g;
    tags.lastIndex = at + open.length;
    let depth = 1;
    let end = markup.length;
    for (let tag = tags.exec(markup); tag; tag = tags.exec(markup)) {
      depth += tag[0] === '</g>' ? -1 : 1;
      if (depth === 0) {
        end = tag.index;
        break;
      }
    }
    ranges.push([at + open.length, end]);
  }
  return ranges;
}

/** What is inside each group of `markup` that opens with the tag `open`, its own groups included. */
export function groupsIn(markup: string, open: string): string[] {
  return groupRanges(markup, open).map(([start, end]) => markup.slice(start, end));
}

/**
 * The tags a card's or a page's close-ups' insides open with (15f): each its
 * ring's clip, named under whatever prefix the surface gives its ids.
 */
function closeUpOpens(markup: string): string[] {
  return [...new Set(markup.match(/<g clip-path="url\(#[^)"]*annotation-close-up-\d+\)">/g))];
}

/** What each close-up's inside holds in a card's or a page's markup: the picture painted again, its windows, its marks. */
export function closeUpsIn(markup: string): string[] {
  return closeUpOpens(markup).flatMap((open) => groupsIn(markup, open));
}

/** The windows a surface's markup holds outside its close-ups: what is inside each `data-x-ray-window` group. */
export function xrayWindowsIn(markup: string): string[] {
  const insides = closeUpOpens(markup)
    .flatMap((open) => groupRanges(markup, open))
    .sort(([a], [b]) => a - b);
  let outside = '';
  let at = 0;
  for (const [start, end] of insides) {
    outside += markup.slice(at, start);
    at = end;
  }
  return groupsIn(outside + markup.slice(at), '<g data-x-ray-window="">');
}

/** An SVG data URL's document. */
function fromDataUrl(url: string | null): string {
  if (!url) throw new Error('no picture');
  const base64 = url.slice(url.indexOf(',') + 1);
  return new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
}

/**
 * A step's x-rays as each surface paints them (Revision 3, 18f), from the
 * functions those surfaces call, as they call them:
 *
 * - `canvas`: the Annotate canvas's insides (`xrayInsides`), the drawing's
 *   frame at the origin, `CARD_FRAME_PX` across;
 * - `card`: a step card's picture (`annotatedStepUrl`, or an enlarged step's
 *   `zoomedStepUrl`), as `useStepPictureUrl` asks for it;
 * - `page`: a page cell ({@link XRAY_CELL}, `cellPicture`), what the Pages
 *   view, print, the PDF, the one-sheet SVG and a ZIP's step files draw —
 *   its frame and reach in its markup's own units, before the shift that
 *   settles it in its room;
 * - `pose`: Pose's ghost of the card (`annotatedStepUrl` at 0.3, or an
 *   enlarged step's `posedZoomUrl`), each window its rim alone (R3-19 A).
 *
 * Each with the frame its marks land on, in its units, and its units per pt;
 * all but Pose, whose close-ups are their rings, with each close-up's
 * windows (R3-20 A) apart from the picture's own.
 */
export function xraySurfaces(step: DiagramStep) {
  const source = stepPictureSource(step, {})!;
  const zoomed = zoomedSource(step, {});
  const layers = markGeometry(step, {}, style).layers;
  const { annotations } = step;
  const frame = viewFrame(viewOfStep(step), {})!;

  // The canvas: its drawing compiled on the view's frame, its windows drawn at the origin, and each close-up's at the
  // origin of its own drawing, `scale` times the frame.
  const zoom = viewOfStep(step).zoom;
  const drawing = annotationDrawing(annotations, frame, CARD_FRAME_PX, style, layers);
  const insides = xrayInsides({
    step,
    drawing,
    shown: annotations,
    zoom,
    style,
    framePx: CARD_FRAME_PX,
    idPrefix: 'x',
  });
  const closeUps = closeUpInsides({
    drawing,
    shown: annotations,
    committed: annotations,
    source,
    zoomed,
    style,
    layers,
    pictureFrame: frame,
    framePx: CARD_FRAME_PX,
    xRays: { step, zoom, idPrefix: 'x' },
  });
  const canvas: XRaySurfaceDrawn & { closeUps: XRayCloseUpDrawn[] } = {
    frame: { x: 0, y: 0, width: drawing.width, height: drawing.height },
    unitsPerPt: PT_TO_CSS_PX,
    windows: insides.map((inside) => inside.markup),
    markup: renderToStaticMarkup(
      <g>
        <DiagramXRayInsides insides={insides} />
        <DiagramCloseUpInsides insides={closeUps} style={style} />
      </g>
    ),
    closeUps: closeUps.map(({ marks, xRays }) => ({
      frame: { x: 0, y: 0, width: marks.drawing.width, height: marks.drawing.height },
      windows: xRays.map((inside) => inside.markup),
    })),
  };
  // Each close-up's frame on a surface whose drawing's frame is `box`: as `paintAnnotations` places it.
  const closeUpsOn = (box: PictureBox, markup: string): XRayCloseUpDrawn[] => {
    const k = Math.max(box.width, box.height) / CARD_FRAME_PX;
    const painted = closeUpsIn(markup);
    return drawing.closeUps.map(({ frame: at }, index) => ({
      frame: {
        x: box.x + at.x * k,
        y: box.y + at.y * k,
        width: at.width * k,
        height: at.height * k,
      },
      windows: xrayWindowsIn(painted[index] ?? ''),
    }));
  };

  // A card, as the hook paints it, at one: its frame where the picture is painted.
  const xRays = xraySurfaceOf(step);
  const cardMarkup = fromDataUrl(
    zoomed
      ? zoomedStepUrl(zoomed, annotations, style, false, layers, xRays)
      : annotatedStepUrl(source, annotations, style, 1, false, layers, xRays)
  );
  const cardFrame = (zoomed ? paintZoomedPicture(zoomed, style) : paintSource(source, style))!
    .frame;
  const card: XRaySurfaceDrawn & { closeUps: XRayCloseUpDrawn[] } = {
    frame: cardFrame,
    unitsPerPt: (Math.max(cardFrame.width, cardFrame.height) / CARD_FRAME_PX) * PT_TO_CSS_PX,
    windows: xrayWindowsIn(cardMarkup),
    markup: cardMarkup,
    closeUps: closeUpsOn(cardFrame, cardMarkup),
  };

  // A page's cell, in pt: its frame and what it reaches in its markup's own units, before the shift that settles it
  // in its room (a `translate` round the whole).
  const cell = cellPicture(step, {}, style, XRAY_CELL, 'c0-', {
    hanStyle: 'sc',
    runs: estimateTextSetter.runs,
  })!;
  const settled = /^<g transform="translate\(([-\d.]+) ([-\d.]+)\)">/.exec(cell.markup);
  const [dx, dy] = settled ? [Number(settled[1]), Number(settled[2])] : [0, 0];
  const pageFrame = { ...cell.framePt, x: cell.framePt.x - dx, y: cell.framePt.y - dy };
  const page: XRaySurfaceDrawn & { boundsPt: PictureBox; closeUps: XRayCloseUpDrawn[] } = {
    frame: pageFrame,
    unitsPerPt: 1,
    windows: xrayWindowsIn(cell.markup),
    markup: cell.markup,
    boundsPt: { ...cell.boundsPt, x: cell.boundsPt.x - dx, y: cell.boundsPt.y - dy },
    closeUps: closeUpsOn(pageFrame, cell.markup),
  };

  // Pose's ghost of the card: the rims alone, on the whole picture — an enlarged step's too, its marks on its window
  // there (`posedZoomPicture`).
  const rims = xraySurfaceOf(step, 'rim');
  const poseMarkup = fromDataUrl(
    zoomed
      ? posedZoomUrl(zoomed, annotations, style, 0.3, false, rims)
      : annotatedStepUrl(source, annotations, style, 0.3, false, null, rims)
  );
  const pose = {
    frame: paintSource(zoomed ? zoomed.source : source, style)!.frame,
    windows: xrayWindowsIn(poseMarkup),
    markup: poseMarkup,
  };
  return { canvas, card, page, pose };
}
