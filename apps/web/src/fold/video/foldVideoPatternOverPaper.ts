/**
 * Draws a step's crease pattern over a picture, next to the model
 * (`foldVideoPattern.ts`): once for each step and size.
 *
 * In a look of its own, whatever the style of the model's paper. In a dense
 * pattern many folds are too short for a dash, so color says which way each
 * goes, and what the step folds is bright over the pale folds before it.
 */
import { drawPaperScene, type PaperCanvasContext } from '../../lib/paper/paperCanvas';
import type { PaperScene } from '../../lib/paper/paperScene';
import {
  DEFAULT_MOUNTAIN_COLOR,
  DEFAULT_PAPER_STYLE,
  DEFAULT_VALLEY_COLOR,
  ptToDevicePx,
  type Hex,
  type PaperStyle,
  type Pen,
} from '../../lib/paper/paperStyle';
import { widestPenPt } from '../../lib/paper/paperSvg';
import { mixHexColors } from '../../lib/rgbColor';
import type { FoldVideoSize } from './foldVideo';
import type { FoldVideoShownPattern } from './foldVideoFilm';
import type { FoldVideoBox } from './foldVideoLayout';
import { foldVideoPixelRatio } from './foldVideoPainter';
import { FoldVideoPrint } from './foldVideoPrint';

const PAPER: Hex = '#ffffff';
/** Solid, its ends round: folds that meet at an angle join without a gap. */
const pen = (width: number, color: Hex): Pen => ({ width, color, dash: null, cap: 'round' });
const pale = (color: Hex): Hex => mixHexColors(color, PAPER, 0.36);

/** What a pattern is drawn in. */
const PATTERN_STYLE: PaperStyle = {
  ...DEFAULT_PAPER_STYLE,
  paper: { front: PAPER, back: PAPER },
  edges: pen(0.5, '#231f20'),
  mountainFolds: pen(0.5, pale(DEFAULT_MOUNTAIN_COLOR)),
  valleyFolds: pen(0.5, pale(DEFAULT_VALLEY_COLOR)),
  mountainDiagramCreases: pen(1.125, DEFAULT_MOUNTAIN_COLOR),
  valleyDiagramCreases: pen(1.125, DEFAULT_VALLEY_COLOR),
  auxCreases: { visible: true, pen: pen(0.35, '#d3d5da') },
};

interface Printed {
  shown: FoldVideoShownPattern;
  background: string;
}

export class FoldVideoPatternOverPaper {
  private readonly print: FoldVideoPrint;
  private printed: Printed | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.print = new FoldVideoPrint(gl);
  }

  /** On a picture of that size and background. */
  draw(shown: FoldVideoShownPattern, background: string, size: FoldVideoSize): void {
    const { gl, print } = this;
    if (!isPrintOf(this.printed, { shown, background })) {
      const unitsPerPt = ptToDevicePx(1, foldVideoPixelRatio(size));
      const { box, draw } = placeFoldVideoPattern(shown.pattern, shown.box, unitsPerPt);
      print.set(box, background, draw);
      this.printed = { shown, background };
    }
    print.lay(size.height, gl.ONE, gl.ZERO);
  }
}

const isPrintOf = (print: Printed | null, { shown, background }: Printed) =>
  print !== null &&
  print.shown.pattern === shown.pattern &&
  print.background === background &&
  print.shown.box.x === shown.box.x &&
  print.shown.box.y === shown.box.y &&
  print.shown.box.width === shown.box.width &&
  print.shown.box.height === shown.box.height;

/**
 * A crease pattern as large as its box holds, in the middle of it: what of the
 * box it takes up, pens and all, and how it is drawn there. `unitsPerPt` is how
 * many pixels a pen of one point is wide.
 */
export function placeFoldVideoPattern(
  pattern: PaperScene,
  box: FoldVideoBox,
  unitsPerPt: number
): { box: FoldVideoBox; draw: (pen: PaperCanvasContext) => void } {
  const pens = widestPenPt(PATTERN_STYLE) * unitsPerPt;
  const { minX, minY, maxX, maxY } = pattern.bounds;
  const scale = Math.min((box.width - pens) / (maxX - minX), (box.height - pens) / (maxY - minY));
  const width = (maxX - minX) * scale + pens;
  const height = (maxY - minY) * scale + pens;
  const x = box.x + (box.width - width) / 2;
  const y = box.y + (box.height - height) / 2;
  const [left, top] = [x + pens / 2, y + pens / 2];
  return {
    box: { x, y, width, height },
    draw: (pen) =>
      drawPaperScene(pen, pattern, PATTERN_STYLE, {
        project: ([u, v]) => [left + (u - minX) * scale, top + (v - minY) * scale],
        unitsPerPt,
        foldedFigure: false,
      }),
  };
}
