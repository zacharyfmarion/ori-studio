/**
 * Annotations painted onto a picture (D8): compiled at the size the picture
 * is painted at, placed on its frame by a uniform scale and a shift, and
 * drawn by the paper painter — its lines in the style's pens, its marks as
 * markup — exactly as a step's own lines and References' marks are.
 *
 * A card's picture opens at the size every picture does (`stepScenePage`),
 * so its annotations are drawn as if the frame were that size; a page's at
 * the size it prints at.
 *
 * A close-up's inside (15f) is the picture painted again, larger: only a
 * surface has the picture, so each paints it (`CloseUpPicture`), and it is
 * drawn here under the marks, clipped to the close-up's ring.
 *
 * An x-ray's window (Revision 3) is the step's picture without its top
 * layers: only a step whose picture has layers can draw one, so a surface
 * that has them hands its painter in (`XRayPainter`, made by
 * `xray/xrayPaint.ts`), and its windows are drawn here under everything else
 * — inside a close-up too, larger, where its area takes one in (R3-20 A).
 * Without one, no x-ray is drawn, rim included, nor counted in the reach
 * (R3-18b A).
 *
 * Pure: no DOM, no store.
 */
import { PT_TO_CSS_PX } from '../../lib/paper/paperStyle';
import { paperSceneSvgBody } from '../../lib/paper/paperSvg';
import { CARD_FRAME_PX } from './canvasInk';
import {
  isKnownAnnotation,
  type DiagramAnnotation,
  type DiagramStyle,
} from '../document/diagramDocument';
import { diagramSurfaceStyle } from '../pictures/diagramPaperStyle';
import type { PaintedPicture, PictureBox } from '../pictures/paintDiagramStep';
import { prefixIds } from '../pictures/prefixIds';
import { SVG_NS } from '../upload/svgSanitize';
import { frameOf } from './annotationModel';
import {
  annotationDrawing,
  annotationReach,
  annotationScene,
  closeUpMarks,
  marksReach,
  type AnnotationDrawing,
  type AnnotationPaper,
} from './annotationPrimitives';
import type { PictureLayers } from './pictureGeometry';

// The frame a card's annotations are drawn at: `canvasInk.ts` owns it with the ink drawn there.
export { CARD_FRAME_PX };

/** Whether a step has an annotation this build draws. */
export function hasDrawnAnnotations(annotations: readonly DiagramAnnotation[]): boolean {
  return annotations.some(isKnownAnnotation);
}

export interface PaintedAnnotations {
  /** The elements, in the target's units: lines and marks, round-joined as a page's are. */
  markup: string;
  /** What they reach, in the target's units: past the frame where an arrow starts off it. */
  bounds: PictureBox;
}

/**
 * What a surface paints inside a close-up (15f): its picture `scale` times
 * the size it paints it at — its pens at their print weight — its frame on
 * `frame`, in the target's units, every id it declares under `idPrefix`, so
 * the picture and its copy never share one. Null when it has nothing there.
 */
export type CloseUpPicture = (scale: number, frame: PictureBox, idPrefix: string) => string | null;

/** Where a drawing lands on a surface: its frame's box, in the surface's units, and the drawing's px across its longer side. */
export interface DrawingPlace {
  box: PictureBox;
  framePx: number;
}

/**
 * How a surface paints a step's x-rays (Revision 3, 18f): each window of
 * `drawing` — compiled from `annotations`, placed on `place` — under the
 * marks: its inside and rim, or in Pose its rim alone (R3-19 A), every id it
 * declares starting with `idPrefix`. Made by `xrayPainter` for a step whose
 * picture has layers.
 */
export type XRayPainter = (
  drawing: AnnotationDrawing,
  annotations: readonly DiagramAnnotation[],
  place: DrawingPlace,
  idPrefix: string
) => string;

/** What a surface paints with the marks, beyond them. */
export interface AnnotationPaint {
  /**
   * The picture inside each close-up (15f). Without it a close-up is its
   * rings and the line between them, as Pose ghosts it over the picture it
   * is posing.
   */
  closeUpPicture?: CloseUpPicture | null;
  /** How the marks' text is set — a page's fonts — on every mark's markup, never on a picture's. */
  setText?: (markup: string) => string;
  /** A References picture's sheet (17b): a label's halo is filled with the face it stands on. */
  paper?: AnnotationPaper | null;
  /**
   * The step's x-rays' windows (Revision 3, 18f), on a picture with layers.
   * Without it none is drawn, rim included, and none counts in the reach:
   * nothing prints a window that shows nothing (R3-18b A).
   */
  xRays?: XRayPainter | null;
}

/**
 * The annotations drawn on `box` — the picture's frame, in the target's own
 * units — compiled with the frame's longer side `framePx` CSS px across, a
 * mark behind a flap dotted under it on a picture whose `layers` are given
 * (15e), and under them each close-up's inside, where `paint` paints the
 * picture (15f). Null when they draw nothing.
 */
export function paintAnnotations(
  annotations: readonly DiagramAnnotation[],
  box: PictureBox,
  framePx: number,
  style: DiagramStyle,
  layers: PictureLayers | null = null,
  paint: AnnotationPaint = {}
): PaintedAnnotations | null {
  const placed = placeAnnotations(annotations, box, framePx, style, layers, {
    paper: paint.paper,
    xRays: paint.xRays,
  });
  return placed && { markup: placed.markup(paint), bounds: placed.bounds };
}

/**
 * Annotations compiled and placed on a picture's frame, their markup not yet
 * made: what they reach, and the markup made from that one compile when a
 * surface draws them. A page measures a step's marks for its room and then
 * draws the same marks where the picture settled (`cellPicture`): one
 * compile serves both, where painting twice compiled and drew them twice.
 */
export interface PlacedAnnotations {
  /** What they reach, in the target's units: past the frame where an arrow starts off it. */
  bounds: PictureBox;
  /** What they reach without the frame, in the target's units ({@link marksReach}); null where nothing. */
  inkBounds: PictureBox | null;
  /**
   * Their markup, as {@link paintAnnotations} makes it with `paint`'s
   * close-up insides and text setting, from the compile `bounds` measured.
   */
  markup: (paint?: Omit<AnnotationPaint, 'paper' | 'xRays'>) => string;
}

/**
 * {@link paintAnnotations}' marks compiled on `box`, a label's halo filled
 * by `paper`, an x-ray's window drawn by `xRays` (Revision 3), and measured,
 * their markup left to make when it is asked for. `only` the one of them with
 * that id is drawn, where it says one ({@link annotationDrawing}); a close-up
 * shows the others inside it all the same. Null when they draw nothing.
 */
export function placeAnnotations(
  annotations: readonly DiagramAnnotation[],
  box: PictureBox,
  framePx: number,
  style: DiagramStyle,
  layers: PictureLayers | null = null,
  {
    paper = null,
    xRays = null,
    only = null,
  }: Pick<AnnotationPaint, 'paper' | 'xRays'> & { only?: string | null } = {}
): PlacedAnnotations | null {
  const frame = frameOf(box.width, box.height);
  if (!frame || !(framePx > 0)) return null;
  const drawing = annotationDrawing(annotations, frame, framePx, style, layers, paper, only);
  const scene = annotationScene(drawing);
  // An x-ray's window, where this surface draws it: under every other mark.
  const windows = xRays && drawing.xRays.length > 0 ? xRays : null;
  if (!scene && !windows) return null;
  // Target units per drawing px: the frame's size there over its size here.
  const k = Math.max(box.width, box.height) / framePx;
  const reach = annotationReach(drawing, { xRays: windows !== null });
  const ink = marksReach(drawing, { xRays: windows !== null });
  const onBox = (at: { x: number; y: number; width: number; height: number }) => ({
    x: box.x + at.x * k,
    y: box.y + at.y * k,
    width: at.width * k,
    height: at.height * k,
  });
  return {
    bounds: onBox(reach),
    inkBounds: ink && onBox(ink),
    markup: (paint = {}) => {
      const setText = paint.setText ?? ((markup: string) => markup);
      const body = scene
        ? paperSceneSvgBody(scene, diagramSurfaceStyle(style), {
            project: ([x, y]) => [box.x + x * k, box.y + y * k],
            unitsPerPt: k * PT_TO_CSS_PX,
            keepHiddenFaces: true,
            foldedFigure: false,
          })
        : '';
      const xrays = windows
        ? windows(drawing, annotations, { box, framePx }, 'annotation-x-ray-')
        : '';
      const insides = paint.closeUpPicture
        ? closeUpInsides(drawing, annotations, { box, framePx, k }, style, layers, {
            picture: paint.closeUpPicture,
            setText,
            paper,
            xRays: windows,
          })
        : '';
      return `<g stroke-linejoin="round">\n${xrays}${insides}${setText(body)}\n</g>`;
    },
  };
}

/** What a surface paints a close-up's inside with, beyond its marks: as {@link AnnotationPaint} says. */
interface CloseUpPaint {
  /** The picture painted again, larger. */
  picture: CloseUpPicture;
  /** How the marks' text is set. */
  setText: (markup: string) => string;
  /** A References picture's sheet. */
  paper: AnnotationPaper | null;
  /** The step's x-rays' windows, where the surface draws them. */
  xRays: XRayPainter | null;
}

/**
 * Each close-up's inside (15f), in the target's units, for the marks to be
 * drawn over: the page's white, the picture painted again by the surface,
 * and the step's other marks drawn with it, larger — their pens and heads
 * at their print weight — under them each x-ray's window its area takes in,
 * where the surface draws windows (Revision 3, R3-20 A), as on the canvas —
 * all clipped to the close-up's ring, whose pen the marks draw over its edge.
 */
function closeUpInsides(
  drawing: AnnotationDrawing,
  annotations: readonly DiagramAnnotation[],
  { box, framePx, k }: { box: PictureBox; framePx: number; k: number },
  style: DiagramStyle,
  layers: PictureLayers | null,
  { picture, setText, paper, xRays }: CloseUpPaint
): string {
  if (drawing.closeUps.length === 0) return '';
  return drawing.closeUps
    .map((closeUp, index) => {
      const id = `annotation-close-up-${index}`;
      const [x, y, r] = [
        box.x + closeUp.inset.x * k,
        box.y + closeUp.inset.y * k,
        closeUp.inset.r * k,
      ];
      const frame = {
        x: box.x + closeUp.frame.x * k,
        y: box.y + closeUp.frame.y * k,
        width: closeUp.frame.width * k,
        height: closeUp.frame.height * k,
      };
      // The marks at `scale` times the frame, the windows its area takes in among them, in the same pens: a target
      // unit per drawing px as here.
      const others = closeUpMarks(annotations, drawing, closeUp);
      const marks = paintAnnotations(others, frame, framePx * closeUp.scale, style, layers, {
        setText,
        paper,
        xRays,
      });
      const ring = `cx="${num(x)}" cy="${num(y)}" r="${num(r)}"`;
      return (
        `<defs><clipPath id="${id}"><circle ${ring}/></clipPath></defs>` +
        `<g clip-path="url(#${id})"><circle ${ring} fill="${closeUp.ground}"/>` +
        `${picture(closeUp.scale, frame, `${id}-`) ?? ''}${marks ? prefixIds(marks.markup, `${id}-`) : ''}</g>\n`
      );
    })
    .join('');
}

/**
 * A painted picture with its annotations drawn over it, as one SVG document,
 * or the picture itself when they draw nothing. The document grows to hold
 * whatever reaches past the picture — an arrow that starts off it — as a
 * page and a step's file do: an `<img>` cannot paint outside its own box.
 * `opacity` ghosts them, as Pose shows them (D8); `layers`, the picture's,
 * dot a mark behind a flap (15e). `paintAt` paints the picture `scale` times
 * as large, for a close-up's inside (15f); without it, as ghosted in Pose,
 * a close-up is its rings. `paper`, a References picture's sheet, fills a
 * label's halo with the face it stands on (17b); `xRays`, on a picture with
 * layers, draws each x-ray's window (Revision 3) — in Pose its rim alone.
 */
export function annotatedPicture(
  painted: PaintedPicture,
  annotations: readonly DiagramAnnotation[],
  style: DiagramStyle,
  opacity = 1,
  layers: PictureLayers | null = null,
  paintAt: ((scale: number) => PaintedPicture | null) | null = null,
  { paper = null, xRays = null }: Pick<AnnotationPaint, 'paper' | 'xRays'> = {}
): string {
  const closeUpPicture: CloseUpPicture | null =
    paintAt &&
    ((scale, frame, idPrefix) => {
      const larger = paintAt(scale);
      if (!larger || !(larger.frame.width > 0)) return null;
      // Nested whole, its frame on the close-up's: as large as it was painted, near enough exactly.
      const m = frame.width / larger.frame.width;
      const at = { x: frame.x - larger.frame.x * m, y: frame.y - larger.frame.y * m };
      const body = prefixIds(larger.svg.replace(/^\s*<\?xml[^>]*\?>\s*/, ''), idPrefix);
      return (
        `<svg x="${num(at.x)}" y="${num(at.y)}" width="${num(larger.widthPx * m)}" height="${num(larger.heightPx * m)}" ` +
        `viewBox="0 0 ${num(larger.widthPx)} ${num(larger.heightPx)}" overflow="visible">${body}</svg>`
      );
    });
  const drawn = paintAnnotations(annotations, painted.frame, CARD_FRAME_PX, style, layers, {
    closeUpPicture,
    paper,
    xRays,
  });
  if (!drawn) return painted.svg;
  const { widthPx, heightPx, svg } = painted;
  const { bounds } = drawn;
  const x = Math.min(0, bounds.x);
  const y = Math.min(0, bounds.y);
  const width = Math.max(widthPx, bounds.x + bounds.width) - x;
  const height = Math.max(heightPx, bounds.y + bounds.height) - y;
  // Nested whole, at the origin, its own size: the box grows round it.
  const picture = svg.replace(/^\s*<\?xml[^>]*\?>\s*/, '');
  const marks = opacity < 1 ? `<g opacity="${opacity}">${drawn.markup}</g>` : drawn.markup;
  return (
    `<svg xmlns="${SVG_NS}" width="${num(width)}" height="${num(height)}" ` +
    `viewBox="${num(x)} ${num(y)} ${num(width)} ${num(height)}">${picture}${marks}</svg>`
  );
}

function num(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000);
}
