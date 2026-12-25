/** Lays one picture of a video over another, part of it showing. */
import type { FoldVideoSize } from './foldVideo';
import { drawFoldVideoRectangle, foldVideoProgram } from './foldVideoProgram';

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(4.0 * float(gl_VertexID & 1) - 1.0, 4.0 * float(gl_VertexID >> 1) - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D kept;
uniform float shown;
out vec4 color;
void main() {
  color = shown * vec4(texelFetch(kept, ivec2(gl_FragCoord.xy), 0).rgb, 1.0);
}`;

export class FoldVideoCrossfade {
  private readonly program: WebGLProgram;
  private readonly kept: WebGLTexture;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = foldVideoProgram(gl, VERTEX, FRAGMENT);
    this.kept = gl.createTexture();
  }

  /** Keep the picture on the canvas. */
  keep({ width, height }: FoldVideoSize): void {
    const { gl, kept } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, kept);
    gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, width, height, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** Lay the picture that was kept over the one there now, `shown` (0 to 1) of it. */
  lay(shown: number, { width, height }: FoldVideoSize): void {
    const { gl, program, kept } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, kept);
    drawFoldVideoRectangle(gl, program, () => {
      gl.viewport(0, 0, width, height);
      gl.uniform1f(gl.getUniformLocation(program, 'shown'), shown);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
  }
}
