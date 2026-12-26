/**
 * Draws a step's crease pattern over a picture, next to the model
 * (`foldVideoPattern.ts`), as the app draws one on paper: once for each step,
 * style and size.
 */
import { drawPaperScene, type PaperCanvasContext } from '../../lib/paper/paperCanvas';
import { ptToDevicePx, setPaperStyleField, type PaperStyle } from '../../lib/paper/paperStyle';
import { widestPenPt } from '../../lib/paper/paperSvg';
import type { FoldVideoSize } from './foldVideo';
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

/** A crease pattern as large as its box holds, in the middle of it: what of the box it takes up, pens and all, and how it is drawn there. */
function placeFoldVideoPattern(
  { pattern, box }: Pick<FoldVideoShownPattern, 'pattern' | 'box'>,
  style: PaperStyle,
  size: FoldVideoSize
): { box: FoldVideoBox; draw: (pen: PaperCanvasContext) => void } {
  // Its aux lines are the creases the paper has already: a style that hides a model's still shows these.
  const inks = setPaperStyleField(style, 'auxCreases.visible', true);
  const unitsPerPt = ptToDevicePx(1, foldVideoPixelRatio(size));
  const pens = widestPenPt(inks) * unitsPerPt;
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
      drawPaperScene(pen, pattern, inks, {
        project: ([u, v]) => [left + (u - minX) * scale, top + (v - minY) * scale],
        unitsPerPt,
        foldedFigure: false,
      }),
  };
}
