/**
 * A part of a video's picture that stays the same for a while: drawn once on a
 * canvas of its own, and one rectangle to lay over the picture from then on.
 */
import type { FoldVideoBox } from './foldVideoLayout';
import { drawFoldVideoRectangle, foldVideoProgram } from './foldVideoProgram';

const VERTEX = `#version 300 es
out vec2 at;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D print;
in vec2 at;
out vec4 color;
void main() {
  color = texture(print, vec2(at.x, 1.0 - at.y));
}`;

export class FoldVideoPrint {
  private readonly program: WebGLProgram;
  private readonly texture: WebGLTexture;
  private readonly pen: OffscreenCanvasRenderingContext2D;
  /** The pixels of the picture it covers. */
  private place: FoldVideoBox = { x: 0, y: 0, width: 0, height: 0 };

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = foldVideoProgram(gl, VERTEX, FRAGMENT);
    this.texture = gl.createTexture();
    const pen = new OffscreenCanvas(1, 1).getContext('2d');
    if (!pen) throw new Error('This browser cannot draw on a canvas in the background.');
    this.pen = pen;
  }

  /** Prints anew: `draw` draws on the picture's own pixels, of which those of `box` are kept, on `ground`. */
  set(
    box: FoldVideoBox,
    ground: string,
    draw: (pen: OffscreenCanvasRenderingContext2D) => void
  ): void {
    const { gl, pen, texture } = this;
    const { x, y, width, height } = (this.place = wholePixels(box));
    pen.canvas.width = width;
    pen.canvas.height = height;
    pen.fillStyle = ground;
    pen.fillRect(0, 0, width, height);
    pen.translate(-x, -y);
    draw(pen);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pen.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Lays it over a picture of that height, the two mixed as `gl.blendFunc` says. */
  lay(pictureHeight: number, ...mix: [print: GLenum, picture: GLenum]): void {
    const { gl, program, texture } = this;
    const { x, y, width, height } = this.place;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    drawFoldVideoRectangle(gl, program, () => {
      gl.viewport(x, pictureHeight - y - height, width, height);
      gl.blendFunc(...mix);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
  }
}

/** The pixels a box touches. */
function wholePixels({ x, y, width, height }: FoldVideoBox): FoldVideoBox {
  const [left, top] = [Math.floor(x), Math.floor(y)];
  return {
    x: left,
    y: top,
    width: Math.ceil(x + width) - left,
    height: Math.ceil(y + height) - top,
  };
}
