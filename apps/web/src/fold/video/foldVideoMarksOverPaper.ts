/**
 * The marks the Diagram draws on a step's paper (`FoldVideoMarks`), laid on it:
 * one flat picture, turned with the paper and never hidden by it. It is seen
 * from the front alone, as the Diagram draws it.
 */
import type { FoldVideoMarksPlace, FoldVideoShot, FoldVideoSize } from './foldVideo';
import { applyMat3 } from '../canvas/placed/foldPlacedCamera';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { drawFoldVideoRectangle, foldVideoProgram } from './foldVideoProgram';

const VERTEX = `#version 300 es
uniform vec4 corners[4];
out vec2 at;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = corners[gl_VertexID];
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D marks;
uniform float shown;
uniform bool light;
in vec2 at;
out vec4 color;
void main() {
  vec4 ink = texture(marks, vec2(at.x, 1.0 - at.y));
  color = shown * vec4(light ? ink.a - ink.rgb : ink.rgb, ink.a);
}`;

/** Behind all of the paper (`FoldVideoShot.radius`) and in front of the empty picture: which of the two is there decides the ink. */
const DEPTH = 0.99;

export class FoldVideoMarksOverPaper {
  private readonly program: WebGLProgram;
  private readonly texture: WebGLTexture;
  private readonly sharpen: EXT_texture_filter_anisotropic | null;
  private printed: ImageBitmap | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = foldVideoProgram(gl, VERTEX, FRAGMENT);
    this.texture = gl.createTexture();
    this.sharpen = gl.getExtension('EXT_texture_filter_anisotropic');
  }

  /** `light` for a background dark ink would be lost on: there the marks are drawn light, and on the paper as they are. */
  draw(
    { marks, shown, shot }: { marks: FoldVideoMarksPlace; shown: number; shot: FoldVideoShot },
    picture: ImageBitmap,
    size: FoldVideoSize,
    light: boolean
  ): void {
    // Seen from behind they are on the far side of the paper.
    if (shot.rotation[8] <= 0) return;
    const { gl, program } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (this.printed !== picture) this.print(picture);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    drawFoldVideoRectangle(gl, program, () => {
      gl.viewport(0, 0, size.width, size.height);
      gl.uniform4fv(uniform('corners'), cornersIn(marks, shot, size));
      gl.uniform1f(uniform('shown'), shown);
      gl.uniform1i(uniform('light'), 0);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (!light) {
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return;
      }
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.depthFunc(gl.GREATER);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.uniform1i(uniform('light'), 1);
      gl.depthFunc(gl.LESS);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.depthMask(true);
    });
  }

  /** Copies the picture to the texture that is bound. */
  private print(picture: ImageBitmap): void {
    const { gl, sharpen } = this;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // Paper that leans away is shrunk one way more than the other.
    if (sharpen) gl.texParameterf(gl.TEXTURE_2D, sharpen.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    this.printed = picture;
  }
}

/** The corners as the paper's own would be drawn (`meshRenderer.ts`, `FACE_VERT`): bottom left, bottom right, top left, top right. */
function cornersIn(
  { left, right, bottom, top }: FoldVideoMarksPlace,
  { rotation, centre, radius, scale, principal }: FoldVideoShot,
  { width, height }: FoldVideoSize
): Float32Array {
  const eye = radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  const corners = [
    [left, bottom],
    [right, bottom],
    [left, top],
    [right, top],
  ] as const;
  return Float32Array.from(
    corners.flatMap(([u, v]) => {
      const [x, y, z] = applyMat3(rotation, [u - centre[0], v - centre[1], -centre[2]]);
      const w = (eye - z) / eye;
      return [
        (2 / width) * (scale * x + principal[0] * w),
        (2 / height) * (scale * y - principal[1] * w),
        DEPTH * w,
        w,
      ];
    })
  );
}
