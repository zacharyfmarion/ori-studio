/**
 * Takes a video's pictures off their canvas as the encoder wants them
 * (`lib/video/i420.ts`). The graphics card works the numbers out: that leaves
 * less than half as much to fetch from it, and nothing to do afterwards.
 */
import { WebGlContextLostError } from '@treemaker/origami-simulator';
import { I420_NUMBERS, i420Length } from '../../lib/video/i420';
import type { FoldVideoSize } from './foldVideo';
import {
  copyFoldVideoPicture,
  drawFoldVideoRectangle,
  foldVideoProgram,
  WHOLE_PICTURE,
} from './foldVideoProgram';

/** One of the numbers, from the sum of `2 ** doublings` pixels. */
function numberOf(which: keyof typeof I420_NUMBERS, sum: string, doublings: number): string {
  const { shares, none } = I420_NUMBERS[which];
  const each = `${sum} * ivec3(${shares.join(', ')})`;
  const places = 16 + doublings;
  return `(total(${each}) + (${none} << ${places}) + (1 << ${places - 1})) >> ${places}`;
}

/** Writes the picture's bytes in their order, four to a pixel. */
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D drawn;
uniform ivec2 size;
out vec4 bytes;

int total(ivec3 each) {
  return each.r + each.g + each.b;
}

ivec3 pixel(ivec2 at) {
  // WebGL has the bottom row first.
  return ivec3(texelFetch(drawn, ivec2(at.x, size.y - 1 - at.y), 0).rgb * 255.0 + 0.5);
}

ivec3 four(int square) {
  int across = size.x / 2;
  ivec2 at = 2 * ivec2(square % across, square / across);
  return pixel(at) + pixel(at + ivec2(1, 0)) + pixel(at + ivec2(0, 1)) + pixel(at + 1);
}

int byteAt(int at) {
  int pixels = size.x * size.y;
  int squares = pixels / 4;
  if (at < pixels) {
    ivec3 color = pixel(ivec2(at % size.x, at / size.x));
    return ${numberOf('brightness', 'color', 0)};
  }
  if (at < pixels + squares) {
    ivec3 colors = four(at - pixels);
    return ${numberOf('blue', 'colors', 2)};
  }
  ivec3 colors = four(at - pixels - squares);
  return ${numberOf('red', 'colors', 2)};
}

void main() {
  ivec2 here = ivec2(gl_FragCoord.xy);
  int at = 4 * (here.y * size.x + here.x);
  bytes = vec4(byteAt(at), byteAt(at + 1), byteAt(at + 2), byteAt(at + 3)) / 255.0;
}`;

export class FoldVideoI420 {
  private readonly program: WebGLProgram;
  private readonly drawn: WebGLTexture;
  private readonly written: WebGLFramebuffer;
  private readonly store: WebGLRenderbuffer;
  private room = { width: 0, rows: 0 };
  private bytes = new Uint8Array(0);

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = foldVideoProgram(gl, WHOLE_PICTURE, FRAGMENT);
    this.drawn = gl.createTexture();
    this.written = gl.createFramebuffer();
    this.store = gl.createRenderbuffer();
  }

  /** The picture on the canvas, in an array that is used again for the next one. */
  read(size: FoldVideoSize): Uint8Array {
    const { gl, program, drawn, written } = this;
    const { width, height } = size;
    const rows = Math.ceil((3 * height) / 8);
    this.makeRoom(width, rows);
    copyFoldVideoPicture(gl, drawn, size);
    drawFoldVideoRectangle(gl, program, () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, written);
      gl.viewport(0, 0, width, rows);
      gl.uniform2i(gl.getUniformLocation(program, 'size'), width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, this.bytes);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    });
    if (gl.isContextLost()) throw new WebGlContextLostError();
    return this.bytes.subarray(0, i420Length(width, height));
  }

  private makeRoom(width: number, rows: number): void {
    if (this.room.width === width && this.room.rows === rows) return;
    const { gl, written, store } = this;
    gl.bindRenderbuffer(gl.RENDERBUFFER, store);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, rows);
    gl.bindFramebuffer(gl.FRAMEBUFFER, written);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, store);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bytes = new Uint8Array(4 * width * rows);
    this.room = { width, rows };
  }
}
