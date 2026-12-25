import type { FoldVideoSize } from './foldVideo';

/** The corners of a triangle that covers the whole picture. */
export const WHOLE_PICTURE = `#version 300 es
void main() {
  gl_Position = vec4(4.0 * float(gl_VertexID & 1) - 1.0, 4.0 * float(gl_VertexID >> 1) - 1.0, 0.0, 1.0);
}`;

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
