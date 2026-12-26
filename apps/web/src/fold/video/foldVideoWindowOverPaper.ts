/**
 * The outline a zoomed step is seen through (`FoldVideoWindow`), drawn as the
 * Diagram draws it: what lies outside is painted over, and a line goes round it
 * in the pen of the paper's edges. One that is drawn only where it cuts through
 * paper runs on a little past it, or it would pass for an edge of the paper.
 */
import { ptToDevicePx, type Pen } from '../../lib/paper/paperStyle';
import { hexToUnitRgb } from '../../lib/paper/paperStyleResolve';
import { cross, dot, type FoldHomography, type Vec3 } from '../canvas/placed/foldPlacedCamera';
import type { FoldVideoSize } from './foldVideo';
import type { FoldVideoShownWindow } from './foldVideoFilm';
import { foldVideoInkOn, foldVideoLightInk } from './foldVideoInk';
import { foldVideoPixelRatio } from './foldVideoPainter';
import {
  BEHIND_PAPER,
  copyFoldVideoPicture,
  drawFoldVideoRectangle,
  foldVideoPlacePixel,
  foldVideoProgram,
  wholePictureAt,
} from './foldVideoProgram';

/** How far a cut line runs on past the paper, as a share of the outline's shorter side. */
const RUN_ON = 0.1;

/** Further off than `BEHIND_PAPER`: what is drawn next finds no paper where this has painted. */
const DEPTH = 0.995;

/** An outline seen edge on, or no more than this off it (in radians), is too thin to show anything. */
const EDGE_ON = 0.01;

/** A `vec3` place is one in the outline's own frame (`foldVideoOutlineFrame`), not yet divided by its `z`. */
const OUTLINE = `#version 300 es
precision highp float;
uniform mat3 toOutline;
/** Half its sides, and the radius of its corners. */
uniform vec3 shape;
/** Half the line's width, in pixels. */
uniform float pen;
uniform vec3 ink;
uniform vec3 ground;
/** Beside the paper, where a cut line runs on: how far, and what the paper is found with. */
uniform bool cut;
uniform float runOn;
uniform mat3 toPicture;
uniform vec2 size;
uniform highp sampler2D paper;
out vec4 color;

/**
 * The nearest way out of the outline from a place, and how far out it is, times
 * its z: that is above 0 for all that is not in front of the eye.
 */
vec3 outside(vec3 at) {
  vec2 past = abs(at.xy) - (shape.xy - shape.z) * at.z;
  float far = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - shape.z * at.z;
  vec2 way = min(past.x, past.y) > 0.0 ? normalize(past)
    : past.x > past.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  return vec3(way * sign(at.xy), far);
}

/**
 * How much further than a place on it the line runs on, coming from the paper
 * that lies one way round; below 0 past its end. It runs on for as long as it
 * was over that paper, up to runOn, so that no piece of it comes or goes at
 * once as the paper moves.
 */
float toEnd(vec2 at, float way, float pixel) {
  float pace = max(1.5 * pixel, runOn / 128.0);
  float over = 0.0;
  float off = 0.0;
  vec2 across = outside(vec3(at, 1.0)).xy;
  while (over < runOn && off < runOn + (pen + 1.0) * pixel) {
    vec3 seen = toPicture * vec3(at, 1.0);
    float here = textureLod(paper, seen.xy / (seen.z * size), 0.0).a;
    if (over > 0.0 && here == 0.0) break;
    over += here * pace;
    off += (1.0 - here) * pace;
    at += way * pace * vec2(-across.y, across.x);
    vec3 drift = outside(vec3(at, 1.0));
    across = drift.xy;
    at -= drift.z * across;
  }
  return min(over, runOn) - off;
}

void main() {
  vec3 at = toOutline * vec3(gl_FragCoord.xy, 1.0);
  vec3 past = outside(at);
  // In pixels: how far out it is, and how far past the line's end.
  float steep = length(vec2(dFdx(past.z), dFdy(past.z)));
  float off = past.z / steep;
  float ended = 0.0;
  if (cut && abs(off) < pen + 1.0) {
    vec2 on = (at.xy - past.z * past.xy) / at.z;
    float pixel = steep / at.z;
    ended = max(0.0, -max(toEnd(on, 1.0, pixel), toEnd(on, -1.0, pixel)) / pixel);
  }
  float line = clamp(pen + 0.5 - length(vec2(off, ended)), 0.0, min(2.0 * pen, 1.0));
  float over = (1.0 - line) * clamp(off + 0.5, 0.0, 1.0);
  if (line + over == 0.0) discard;
  color = vec4(line * ink + over * ground, line + over);
}`;

const NOTHING = `#version 300 es
precision mediump float;
out vec4 color;
void main() {
  color = vec4(0.0);
}`;

export class FoldVideoWindowOverPaper {
  private readonly outline: WebGLProgram;
  private readonly nothing: WebGLProgram;
  private readonly paper: WebGLTexture;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.outline = foldVideoProgram(gl, wholePictureAt(DEPTH), OUTLINE);
    this.nothing = foldVideoProgram(gl, wholePictureAt(BEHIND_PAPER), NOTHING);
    this.paper = gl.createTexture();
  }

  /** On a dark background the line is light where it leaves the paper. */
  draw(shown: FoldVideoShownWindow, edges: Pen, background: string, size: FoldVideoSize): void {
    const { gl, outline } = this;
    const { width, height, corner, edge } = shown.window;
    const { toOutline, toPicture } = foldVideoOutlineFrame(shown, size);
    const ink = hexToUnitRgb(edges.color);
    const besidePaper = foldVideoInkOn(background).light ? foldVideoLightInk(ink) : ink;
    const uniform = (name: string) => gl.getUniformLocation(outline, name);
    if (edge === 'cut') this.findPaper(size);
    drawFoldVideoRectangle(gl, outline, () => {
      gl.viewport(0, 0, size.width, size.height);
      gl.uniformMatrix3fv(uniform('toOutline'), true, toOutline);
      gl.uniformMatrix3fv(uniform('toPicture'), true, toPicture);
      gl.uniform2f(uniform('size'), size.width, size.height);
      gl.uniform3f(uniform('shape'), width / 2, height / 2, corner);
      gl.uniform1f(uniform('pen'), ptToDevicePx(edges.width, foldVideoPixelRatio(size)) / 2);
      gl.uniform1f(uniform('runOn'), RUN_ON * Math.min(width, height));
      gl.uniform3fv(uniform('ground'), hexToUnitRgb(background));
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.GREATER);
      gl.uniform3fv(uniform('ink'), ink);
      gl.uniform1i(uniform('cut'), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LESS);
      gl.uniform3fv(uniform('ink'), besidePaper);
      gl.uniform1i(uniform('cut'), Number(edge === 'cut'));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
  }

  /** Leaves a copy of the picture bound that is clear wherever there is no paper. */
  private findPaper(size: FoldVideoSize): void {
    const { gl } = this;
    gl.colorMask(false, false, false, true);
    drawFoldVideoRectangle(gl, this.nothing, () => {
      gl.viewport(0, 0, size.width, size.height);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.depthFunc(gl.LESS);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
    });
    copyFoldVideoPicture(gl, this.paper, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.colorMask(true, true, true, true);
  }
}

/** Has every pixel behind the eye, and so outside. */
const NOTHING_INSIDE: FoldHomography = [0, 0, 0, 0, 0, 0, 0, 0, -1];

/**
 * Takes a pixel, counted from the picture's bottom left, to its place in the
 * outline's own frame, whose middle is 0 and whose sides lie along the axes;
 * and back. What is in front of the eye has a `w` above 0 either way.
 */
export function foldVideoOutlineFrame(
  { window, shot }: FoldVideoShownWindow,
  size: FoldVideoSize
): { toOutline: FoldHomography; toPicture: FoldHomography } {
  const { centre, angle } = window;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const pixelAt = (a: number, b: number): Vec3 => {
    const [u, v] = [centre[0] + a * cos - b * sin, centre[1] + a * sin + b * cos];
    const [x, y, far] = foldVideoPlacePixel(shot, u, v);
    return [x + (size.width / 2) * far, y + (size.height / 2) * far, far];
  };
  const middle = pixelAt(0, 0);
  const [mx, my, mz] = middle;
  const [ax, ay, az] = pixelAt(1, 0);
  const [bx, by, bz] = pixelAt(0, 1);
  const across: Vec3 = [ax - mx, ay - my, az - mz];
  const up: Vec3 = [bx - mx, by - my, bz - mz];
  const back = [cross(up, middle), cross(middle, across), cross(across, up)];
  const facing = dot(across, back[0]!) / shot.scale ** 2;
  return {
    toOutline:
      Math.abs(facing) < EDGE_ON
        ? NOTHING_INSIDE
        : (back.flat().map((share) => Math.sign(facing) * share) as unknown as FoldHomography),
    toPicture: [across[0], up[0], mx, across[1], up[1], my, across[2], up[2], mz],
  };
}
