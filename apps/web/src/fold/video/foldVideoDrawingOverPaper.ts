/**
 * What the Diagram draws of a step (`FoldVideoDrawing`), as flat pictures that
 * turn with its paper: the marks, which lie on the paper and are never hidden
 * by it, and the paper itself where the video has no other. It is seen from
 * the front alone, as the Diagram draws it.
 */
import type { FoldVideoDrawingPlace, FoldVideoShot, FoldVideoSize } from './foldVideo';
import type { FoldVideoShownDrawing } from './foldVideoFilm';
import { FOLD_VIDEO_LIGHT_INK } from './foldVideoInk';
import {
  BEHIND_PAPER,
  drawFoldVideoRectangle,
  foldVideoPlacePixel,
  foldVideoProgram,
} from './foldVideoProgram';
import type { FoldVideoOpenDrawings } from './foldVideoStudio';

const VERTEX = `#version 300 es
uniform vec4 corners[4];
out vec2 at;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = corners[gl_VertexID];
}`;

const MARKS = `#version 300 es
precision mediump float;
uniform sampler2D marks;
uniform bool light;
in vec2 at;
out vec4 color;
${FOLD_VIDEO_LIGHT_INK}
void main() {
  vec4 ink = texture(marks, vec2(at.x, 1.0 - at.y));
  color = vec4(light ? lightInk(ink) : ink.rgb, ink.a);
}`;

/** To the depth test, what is drawn over it lies on paper here, and on the empty picture around it. */
const PAPER = `#version 300 es
precision highp float;
uniform sampler2D paper;
in vec2 at;
out vec4 color;
void main() {
  color = texture(paper, vec2(at.x, 1.0 - at.y));
  gl_FragDepth = color.a < 0.5 ? 1.0 : 0.0;
}`;

/** Where a drawing lies in its plane, and where that is seen from. */
type Placed = Pick<FoldVideoShownDrawing, 'drawing' | 'shot'>;

export class FoldVideoDrawingOverPaper {
  private readonly marks: WebGLProgram;
  private readonly paper: WebGLProgram;
  private readonly sharpen: EXT_texture_filter_anisotropic | null;
  /** The pictures the graphics card has, each in a texture of its own. */
  private readonly prints = new Map<ImageBitmap, WebGLTexture>();
  /** The textures of those it no longer needs, for the next. */
  private readonly spare: WebGLTexture[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.marks = foldVideoProgram(gl, VERTEX, MARKS);
    this.paper = foldVideoProgram(gl, VERTEX, PAPER);
    this.sharpen = gl.getExtension('EXT_texture_filter_anisotropic');
  }

  /** Let go of every picture but those of `drawings`. */
  keep(drawings: FoldVideoOpenDrawings): void {
    const open = new Set([...drawings.values()].flatMap(({ paper, marks }) => [paper, marks]));
    for (const [picture, texture] of this.prints) {
      if (open.has(picture)) continue;
      this.prints.delete(picture);
      this.spare.push(texture);
    }
  }

  /** `light` for a background dark ink would be lost on: there the marks are drawn light, and on the paper as they are. */
  drawMarks(placed: Placed, picture: ImageBitmap, size: FoldVideoSize, light: boolean): void {
    const { gl, marks } = this;
    this.lay(marks, placed, picture, size, () => {
      gl.uniform1i(gl.getUniformLocation(marks, 'light'), 0);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (!light) {
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return;
      }
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.depthFunc(gl.GREATER);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.uniform1i(gl.getUniformLocation(marks, 'light'), 1);
      gl.depthFunc(gl.LESS);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.depthMask(true);
    });
  }

  /** The paper, on an empty picture. */
  drawPaper(placed: Placed, picture: ImageBitmap, size: FoldVideoSize): void {
    const { gl } = this;
    this.lay(this.paper, placed, picture, size, () => {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.ALWAYS);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
  }

  /** Has the picture lie in its plane, for `draw` to draw. */
  private lay(
    program: WebGLProgram,
    { drawing, shot }: Placed,
    picture: ImageBitmap,
    size: FoldVideoSize,
    draw: () => void
  ): void {
    // Seen from behind it is on the far side of the paper.
    if (shot.rotation[8] <= 0) return;
    const { gl } = this;
    this.bind(picture);
    drawFoldVideoRectangle(gl, program, () => {
      gl.viewport(0, 0, size.width, size.height);
      gl.uniform4fv(gl.getUniformLocation(program, 'corners'), cornersIn(drawing, shot, size));
      draw();
    });
  }

  /** Binds the picture's texture, with a copy of it made when there is none. */
  private bind(picture: ImageBitmap): void {
    const { gl, prints, sharpen } = this;
    const print = prints.get(picture);
    const texture = print ?? this.spare.pop() ?? gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (print) return;
    prints.set(picture, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // Paper that leans away is shrunk one way more than the other.
    if (sharpen) gl.texParameterf(gl.TEXTURE_2D, sharpen.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
}

/** The corners as a program takes them: bottom left, bottom right, top left, top right. */
function cornersIn(
  { left, right, bottom, top }: FoldVideoDrawingPlace,
  shot: FoldVideoShot,
  { width, height }: FoldVideoSize
): Float32Array {
  const corners = [
    [left, bottom],
    [right, bottom],
    [left, top],
    [right, top],
  ] as const;
  return Float32Array.from(
    corners.flatMap(([u, v]) => {
      const [x, y, w] = foldVideoPlacePixel(shot, u, v);
      return [(2 / width) * x, (2 / height) * y, BEHIND_PAPER * w, w];
    })
  );
}
