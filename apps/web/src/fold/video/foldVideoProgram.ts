import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { applyMat3, type Vec3 } from '../canvas/placed/foldPlacedCamera';
import type { FoldVideoShot, FoldVideoSize } from './foldVideo';

/** Behind all of the paper (`FoldVideoShot.radius`) and in front of the empty picture: the depth test tells which of the two is there. */
export const BEHIND_PAPER = 0.99;

/** The corners of a triangle that covers the whole picture, `depth` far off: from -1 to 1, which is the empty picture's. */
export const wholePictureAt = (depth: number) => `#version 300 es
void main() {
  gl_Position = vec4(4.0 * float(gl_VertexID & 1) - 1.0, 4.0 * float(gl_VertexID >> 1) - 1.0, ${depth.toFixed(3)}, 1.0);
}`;

export const WHOLE_PICTURE = wholePictureAt(0);

/** One of the programs a video has beside the painter's. Throws unless the context was lost, which shows elsewhere. */
export function foldVideoProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string
): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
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
    throw new Error(`The video’s pictures cannot be made: ${gl.getProgramInfoLog(program)}`);
  return program;
}

/** Draws the program's rectangle with whatever is bound, over the picture, and leaves the context as the painter does (`MeshRenderer.render`). */
export function drawFoldVideoRectangle(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  draw: () => void
): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.useProgram(program);
  gl.bindVertexArray(null);
  draw();
  gl.blendFunc(gl.ONE, gl.ZERO);
  gl.disable(gl.BLEND);
  gl.enable(gl.DEPTH_TEST);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

/** Copies the picture on the canvas to a texture, and leaves that bound. */
export function copyFoldVideoPicture(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  { width, height }: FoldVideoSize
): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, width, height, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
}

/**
 * Where a place in the plane of a drawing is drawn, as the paper's own would be
 * (`meshRenderer.ts`, `FACE_VERT`): how many pixels right of the picture's
 * middle and up from it, both times the third number, how far off it is.
 */
export function foldVideoPlacePixel(
  { rotation, centre, radius, scale, principal }: FoldVideoShot,
  u: number,
  v: number
): Vec3 {
  const eye = radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  const [x, y, z] = applyMat3(rotation, [u - centre[0], v - centre[1], -centre[2]]);
  const w = (eye - z) / eye;
  return [scale * x + principal[0] * w, scale * y - principal[1] * w, w];
}
