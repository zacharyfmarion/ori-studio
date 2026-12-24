/**
 * The canvas a video's pictures are drawn on (`foldVideoStudio.ts`): the paper,
 * and the step's words over it. One for the preview and the file alike.
 */
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import type { FoldVideoCaption, FoldVideoFrame } from './foldVideoFilm';
import { FoldVideoPainter } from './foldVideoPainter';
import type { FoldVideoCanvas } from './foldVideoStudio';
import { drawFoldVideoWords, setFoldVideoWords } from './foldVideoWords';

export class FoldVideoSurface implements FoldVideoCanvas {
  private readonly words: WordsOverPaper;

  private constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly gl: WebGL2RenderingContext,
    private readonly painter: FoldVideoPainter
  ) {
    this.words = new WordsOverPaper(gl);
  }

  /** Null where this browser cannot draw a video. */
  static open(): FoldVideoSurface | null {
    if (typeof OffscreenCanvas === 'undefined') return null;
    const canvas = new OffscreenCanvas(2, 2);
    const painter = FoldVideoPainter.on(canvas);
    // The painter's own context: a canvas has one.
    const gl = canvas.getContext('webgl2');
    return painter && gl && new FoldVideoSurface(canvas, gl, painter);
  }

  prepare(paper: FoldMovingPaper): void {
    this.painter.prepare(paper);
  }

  keep(papers: readonly FoldMovingPaper[]): void {
    this.painter.keep(papers);
  }

  draw({ size, paper, progress, shot, caption }: FoldVideoFrame, style: PaperStyle): void {
    const { canvas } = this;
    // Setting either, even to what it was, makes the browser start the canvas over.
    if (canvas.width !== size.width) canvas.width = size.width;
    if (canvas.height !== size.height) canvas.height = size.height;
    this.painter.draw(paper, progress, shot, style);
    if (caption) this.words.draw(caption, size.height);
  }

  take(): ImageBitmap {
    return this.canvas.transferToImageBitmap();
  }

  read(pixels: Uint8Array): void {
    const { gl, canvas } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  }
}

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

/**
 * A step's words, printed on the picture as ink is on paper: the white around
 * them leaves it as it is. They are set once for each step and size, and are
 * one rectangle to draw from then on.
 */
class WordsOverPaper {
  private readonly program: WebGLProgram;
  private readonly texture: WebGLTexture;
  private readonly pen: OffscreenCanvasRenderingContext2D;
  private set: FoldVideoCaption | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = compile(gl);
    this.texture = gl.createTexture();
    const pen = new OffscreenCanvas(1, 1).getContext('2d');
    if (!pen) throw new Error('This browser cannot draw text in the background.');
    this.pen = pen;
  }

  draw(caption: FoldVideoCaption, pictureHeight: number): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (!this.set || !sameCaption(this.set, caption)) this.print(caption);
    const { x, y, width, height } = wholePixels(caption.box);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(x, pictureHeight - y - height, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    gl.useProgram(this.program);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // As the painter leaves them (`MeshRenderer.render`).
    gl.blendFunc(gl.ONE, gl.ZERO);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** Sets the words on their own canvas and copies it to the texture that is bound. */
  private print(caption: FoldVideoCaption): void {
    const { gl, pen } = this;
    const { number, sentence, box } = caption;
    const { x, y, width, height } = wholePixels(box);
    pen.canvas.width = width;
    pen.canvas.height = height;
    pen.fillStyle = '#ffffff';
    pen.fillRect(0, 0, width, height);
    const inside = { ...box, x: box.x - x, y: box.y - y };
    drawFoldVideoWords(pen, setFoldVideoWords(pen, number, sentence, inside), inside);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pen.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.set = caption;
  }
}

const sameCaption = (a: FoldVideoCaption, b: FoldVideoCaption) =>
  a.step === b.step &&
  a.box.x === b.box.x &&
  a.box.y === b.box.y &&
  a.box.width === b.box.width &&
  a.box.height === b.box.height;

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

function compile(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) continue;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error(`The words could not be drawn: ${gl.getProgramInfoLog(program)}`);
  return program;
}
