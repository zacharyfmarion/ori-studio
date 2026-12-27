/**
 * Draws a step's crease pattern over a picture, next to the model
 * (`foldVideoPattern.ts`), as the app draws one on paper but for how heavy its
 * lines are: once for each step, style and size.
 */
import { drawPaperScene, type PaperCanvasContext } from '../../lib/paper/paperCanvas';
import { DEFAULT_PAPER_SIZE_MM } from '../../lib/paper/paperPage';
import type { PaperItem } from '../../lib/paper/paperScene';
import { ptToDevicePx, type PaperStyle, type Pen } from '../../lib/paper/paperStyle';
import {
  dashPeriod,
  mmToCssPx,
  penDashPt,
  penForRole,
  widestPenPt,
} from '../../lib/paper/paperSvg';
import { FOLD_VIDEO_CARD_SHARE, FOLD_VIDEO_PEN_EDGE, type FoldVideoSize } from './foldVideo';
import type { FoldVideoShownPattern } from './foldVideoFilm';
import type { FoldVideoBox } from './foldVideoLayout';
import { foldVideoPixelRatio } from './foldVideoPainter';
import { FoldVideoPrint } from './foldVideoPrint';

interface Printed {
  shown: FoldVideoShownPattern;
  style: PaperStyle;
  background: string;
}

export class FoldVideoPatternOverPaper {
  private readonly print: FoldVideoPrint;
  private printed: Printed | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.print = new FoldVideoPrint(gl);
  }

  /** In `style`, on a picture of that size and background. */
  draw(
    shown: FoldVideoShownPattern,
    style: PaperStyle,
    background: string,
    size: FoldVideoSize
  ): void {
    const { gl, print } = this;
    if (!isPrintOf(this.printed, { shown, style, background })) {
      const { box, draw } = placeFoldVideoPattern(shown, style, size);
      print.set(box, background, draw);
      this.printed = { shown, style, background };
    }
    print.lay(size.height, gl.ONE, gl.ZERO);
  }
}

const isPrintOf = (print: Printed | null, { shown, style, background }: Printed) =>
  print !== null &&
  print.shown.pattern === shown.pattern &&
  print.style === style &&
  print.background === background &&
  print.shown.box.x === shown.box.x &&
  print.shown.box.y === shown.box.y &&
  print.shown.box.width === shown.box.width &&
  print.shown.box.height === shown.box.height;

/** How many times as heavy as the style says the marks on the model are. */
const MARKS_WEIGHT =
  (FOLD_VIDEO_CARD_SHARE * FOLD_VIDEO_PEN_EDGE) / mmToCssPx(DEFAULT_PAPER_SIZE_MM);

/**
 * A style's pens with each line of a pattern as heavy as the same line on the
 * model. What is folded is an edge there, so no fold is thinner than one, and
 * what the step folds is as heavy as its marks, with dashes `dashes` times as
 * long as theirs. The creases the paper has already are as they are there, but
 * shown though the style hides a model's.
 */
function pensLikeTheModel(style: PaperStyle, dashes = 1): PaperStyle {
  const folded = (pen: Pen): Pen => ({ ...pen, width: Math.max(pen.width, style.edges.width) });
  const marked = (pen: Pen): Pen => ({
    ...pen,
    width: pen.width * MARKS_WEIGHT,
    dash: pen.dash?.map((run) => run * dashes) ?? null,
  });
  return {
    ...style,
    mountainFolds: folded(style.mountainFolds),
    valleyFolds: folded(style.valleyFolds),
    mountainDiagramCreases: marked(style.mountainDiagramCreases),
    valleyDiagramCreases: marked(style.valleyDiagramCreases),
    auxCreases: { ...style.auxCreases, visible: true },
  };
}

/** How many cycles of its dash a crease has to hold: with fewer, its gaps or a mountain's dots are at its ends, or gone. */
const LEAST_CYCLES = 1.25;

/**
 * An item of a pattern as it is drawn, and in which pens, where a unit of the
 * pattern is `pt` long. In dashes this heavy a short crease of the step's own
 * would come out solid, or a mountain as a valley: it has the dash shortened to
 * fit, and centred on its dot, if it has one.
 */
function withRoomForItsDash(
  item: PaperItem,
  style: PaperStyle,
  pt: number
): [item: PaperItem, inks: PaperStyle] {
  const inks = pensLikeTheModel(style);
  if (item.kind !== 'line' || !item.role.startsWith('diagram-')) return [item, inks];
  const pen = penForRole(inks, item.role);
  const dash = pen && penDashPt(pen);
  if (!dash) return [item, inks];
  const { a, b } = item;
  const cycles = (Math.hypot(b[0] - a[0], b[1] - a[1]) * pt) / dashPeriod(dash);
  if (cycles >= LEAST_CYCLES) return [item, inks];
  return [{ ...item, dashCentre: 'dot' }, pensLikeTheModel(style, cycles / LEAST_CYCLES)];
}

/** A crease pattern as large as its box holds, in the middle of it: what of the box it takes up, pens and all, and how it is drawn there. */
function placeFoldVideoPattern(
  { pattern, box }: Pick<FoldVideoShownPattern, 'pattern' | 'box'>,
  style: PaperStyle,
  size: FoldVideoSize
): { box: FoldVideoBox; draw: (pen: PaperCanvasContext) => void } {
  const unitsPerPt = ptToDevicePx(1, foldVideoPixelRatio(size));
  const pens = widestPenPt(pensLikeTheModel(style)) * unitsPerPt;
  const { minX, minY, maxX, maxY } = pattern.bounds;
  const scale = Math.min((box.width - pens) / (maxX - minX), (box.height - pens) / (maxY - minY));
  const width = (maxX - minX) * scale + pens;
  const height = (maxY - minY) * scale + pens;
  const x = box.x + (box.width - width) / 2;
  const y = box.y + (box.height - height) / 2;
  const [left, top] = [x + pens / 2, y + pens / 2];
  return {
    box: { x, y, width, height },
    draw: (pen) => {
      for (const each of pattern.items) {
        const [item, inks] = withRoomForItsDash(each, style, scale / unitsPerPt);
        drawPaperScene(pen, { ...pattern, items: [item] }, inks, {
          project: ([u, v]) => [left + (u - minX) * scale, top + (v - minY) * scale],
          unitsPerPt,
          foldedFigure: false,
        });
      }
    },
  };
}
