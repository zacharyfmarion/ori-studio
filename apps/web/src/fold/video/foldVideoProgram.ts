/** The program of one of the flat things drawn over a video's paper. Throws unless the context was lost, which shows elsewhere. */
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
    throw new Error(`What lies over the paper cannot be drawn: ${gl.getProgramInfoLog(program)}`);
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
