/**
 * A step's words over the picture. Dark ones are printed on white and darken
 * what they lie on; light ones on black, and lighten it: around the letters
 * the picture is left as it is. They are set once for each step and size, and
 * are one rectangle to draw from then on.
 */
import type { FoldVideoCaption } from './foldVideoFilm';
import type { FoldVideoInkOnGround } from './foldVideoInk';
import { drawFoldVideoRectangle, foldVideoProgram } from './foldVideoProgram';
import { drawFoldVideoWords, setFoldVideoWords } from './foldVideoWords';

const VERTEX = `#version 300 es
out vec2 at;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D words;
in vec2 at;
out vec4 color;
void main() {
  color = texture(words, vec2(at.x, 1.0 - at.y));
}`;

interface Print {
  caption: FoldVideoCaption;
  ink: string;
}

export class FoldVideoWordsOverPaper {
  private readonly program: WebGLProgram;
  private readonly texture: WebGLTexture;
  private readonly pen: OffscreenCanvasRenderingContext2D;
  private printed: Print | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = foldVideoProgram(gl, VERTEX, FRAGMENT);
    this.texture = gl.createTexture();
    const pen = new OffscreenCanvas(1, 1).getContext('2d');
    if (!pen) throw new Error('This browser cannot draw text in the background.');
    this.pen = pen;
  }

  draw(caption: FoldVideoCaption, ink: FoldVideoInkOnGround, pictureHeight: number): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (!isPrintOf(this.printed, caption, ink.color)) this.print(caption, ink);
    const { x, y, width, height } = wholePixels(caption.box);
    drawFoldVideoRectangle(gl, this.program, () => {
      gl.viewport(x, pictureHeight - y - height, width, height);
      if (ink.light) gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);
      else gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
  }

  /** Sets the words on their own canvas and copies it to the texture that is bound. */
  private print(caption: FoldVideoCaption, { color, light }: FoldVideoInkOnGround): void {
    const { gl, pen } = this;
    const { number, sentence, box } = caption;
    const { x, y, width, height } = wholePixels(box);
    pen.canvas.width = width;
    pen.canvas.height = height;
    pen.fillStyle = light ? '#000000' : '#ffffff';
    pen.fillRect(0, 0, width, height);
    const inside = { ...box, x: box.x - x, y: box.y - y };
    drawFoldVideoWords(pen, setFoldVideoWords(pen, number, sentence, inside), inside, color);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pen.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.printed = { caption, ink: color };
  }
}

const isPrintOf = (print: Print | null, { step, box }: FoldVideoCaption, ink: string) =>
  print !== null &&
  print.ink === ink &&
  print.caption.step === step &&
  print.caption.box.x === box.x &&
  print.caption.box.y === box.y &&
  print.caption.box.width === box.width &&
  print.caption.box.height === box.height;

/** The pixels a box touches. */
function wholePixels({ x, y, width, height }: FoldVideoCaption['box']) {
  const [left, top] = [Math.floor(x), Math.floor(y)];
  return {
    x: left,
    y: top,
    width: Math.ceil(x + width) - left,
    height: Math.ceil(y + height) - top,
  };
}
