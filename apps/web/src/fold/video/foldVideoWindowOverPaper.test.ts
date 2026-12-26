import { describe, expect, it } from 'vitest';
import { GL_ENUMS, shaderScreenPoint } from '@treemaker/origami-simulator/testing';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { applyHomography, type FoldHomography } from '../canvas/placed/foldPlacedCamera';
import type { FoldVideoShot } from './foldVideo';
import { cameraOf, flapOver, shotOf } from './foldMovingPaper.testSupport';
import { foldVideoGl } from './foldVideoGl.testSupport';
import { windowOf } from './foldVideoPaper.fixtures';
import { foldVideoOutlineFrame, FoldVideoWindowOverPaper } from './foldVideoWindowOverPaper';

const size = { width: 1080, height: 1080 };
const window = windowOf({ centre: [0.7, 0.6], width: 0.8, height: 0.5, angle: 0.4 });

const seen = (from: { up: number; round?: number }): FoldVideoShot => ({
  ...shotOf(flapOver(), size, from),
  centre: [0.5, 0.5, 0],
});

describe('the frame of an outline', () => {
  /** Where the painter has a place of the paper, from the picture's bottom left. */
  const pixelOf = (shot: FoldVideoShot, u: number, v: number) => {
    const { x, y } = shaderScreenPoint([u, v, 0], cameraOf(shot, size), { perspectiveDepth: true });
    return [x, size.height - y] as const;
  };
  const depthOf = ([, , , , , , a, b, c]: FoldHomography, x: number, y: number) =>
    a * x + b * y + c;

  it.each([
    ['from straight above', { up: 90 }],
    ['leaning away', { up: 35, round: 30 }],
    ['from behind', { up: -50, round: -20 }],
  ])('has it upright about its middle, seen %s', (_, from) => {
    const shot = seen(from);
    const { toOutline, toPicture } = foldVideoOutlineFrame({ window, shot }, size);
    const [cos, sin] = [Math.cos(window.angle), Math.sin(window.angle)];
    for (const [a, b] of [
      [0, 0],
      [0.4, 0.25],
      [-0.4, 0.1],
    ] as const) {
      const [x, y] = pixelOf(shot, 0.7 + a * cos - b * sin, 0.6 + a * sin + b * cos);
      const [across, up] = applyHomography(toOutline, x, y);
      expect(across).toBeCloseTo(a, 4);
      expect(up).toBeCloseTo(b, 4);
      expect(depthOf(toOutline, x, y)).toBeGreaterThan(0);
      const drawn = applyHomography(toPicture, a, b);
      expect(drawn[0]).toBeCloseTo(x, 2);
      expect(drawn[1]).toBeCloseTo(y, 2);
    }
  });

  it('has what is over the horizon behind the eye', () => {
    const { toOutline } = foldVideoOutlineFrame({ window, shot: seen({ up: 4 }) }, size);
    expect(depthOf(toOutline, 540, 440)).toBeGreaterThan(0);
    expect(depthOf(toOutline, 540, 900)).toBeLessThan(0);
  });

  it.each([0, 0.3, -0.3])('has everything behind it seen %d degrees off edge on', (up) => {
    const { toOutline } = foldVideoOutlineFrame({ window, shot: seen({ up }) }, size);
    for (const y of [0, 539, 540, 541, 1080]) expect(depthOf(toOutline, 700, y)).toBeLessThan(0);
  });
});

describe('drawing an outline', () => {
  const { edges } = DEFAULT_PAPER_STYLE;

  function drawn(edge: 'whole' | 'cut', background = '#ffffff', across = size) {
    const on = foldVideoGl(across);
    new FoldVideoWindowOverPaper(on.gl).draw(
      { window: { ...window, edge }, shot: seen({ up: 90 }) },
      edges,
      background,
      across
    );
    return on;
  }

  it.each([
    ['on white', '#ffffff', [0, 0, 0]],
    ['light on a dark background', '#1e2430', [1, 1, 1]],
  ])('draws the line as it is over paper, and beside it %s', (_, background, beside) => {
    const inks = drawn('whole', background)
      .draws('outline')
      .map(({ uniforms, state }) => [state.depthFunc, uniforms.get('ink')]);
    expect(inks).toEqual([
      [GL_ENUMS.GREATER, [0, 0, 0]],
      [GL_ENUMS.LESS, beside],
    ]);
  });

  it.each([1080, 2160])('is as heavy as the paper’s edges in a picture %d wide', (width) => {
    const [line] = drawn('whole', '#ffffff', { width, height: (width * 16) / 9 }).draws('outline');
    expect(line!.uniforms.get('pen')![0]).toBeCloseTo((edges.width * width) / 405 / 2, 9);
  });

  it('looks for the paper only where a line is cut, and leaves the picture to be drawn on', () => {
    expect(drawn('whole').log).toEqual(['outline']);
    const { log, state } = drawn('cut');
    expect(log).toContain('copied');
    expect(state()).toMatchObject({
      colorMask: [true, true, true, true],
      depthMask: true,
      depthTest: true,
      blend: false,
    });
  });
});
