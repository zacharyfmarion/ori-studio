/**
 * A step's words over the picture. Dark ones are printed on white and darken
 * what they lie on; light ones on black, and lighten it: around the letters
 * the picture is left as it is. They are set once for each step and size.
 */
import type { FoldVideoCaption } from './foldVideoFilm';
import type { FoldVideoInkOnGround } from './foldVideoInk';
import { FoldVideoPrint } from './foldVideoPrint';
import { drawFoldVideoWords, setFoldVideoWords } from './foldVideoWords';

interface Printed {
  caption: FoldVideoCaption;
  ink: string;
}

export class FoldVideoWordsOverPaper {
  private readonly print: FoldVideoPrint;
  private printed: Printed | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.print = new FoldVideoPrint(gl);
  }

  draw(
    caption: FoldVideoCaption,
    { color, light }: FoldVideoInkOnGround,
    pictureHeight: number
  ): void {
    const { gl, print } = this;
    if (!isPrintOf(this.printed, caption, color)) {
      const { number, sentence, box } = caption;
      print.set(box, light ? '#000000' : '#ffffff', (pen) =>
        drawFoldVideoWords(pen, setFoldVideoWords(pen, number, sentence, box), box, color)
      );
      this.printed = { caption, ink: color };
    }
    if (light) print.lay(pictureHeight, gl.ONE_MINUS_DST_COLOR, gl.ONE);
    else print.lay(pictureHeight, gl.DST_COLOR, gl.ZERO);
  }
}

const isPrintOf = (print: Printed | null, { step, box }: FoldVideoCaption, ink: string) =>
  print !== null &&
  print.ink === ink &&
  print.caption.step === step &&
  print.caption.box.x === box.x &&
  print.caption.box.y === box.y &&
  print.caption.box.width === box.width &&
  print.caption.box.height === box.height;
