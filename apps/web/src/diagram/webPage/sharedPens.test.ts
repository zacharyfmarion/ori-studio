// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { face, FIXTURE_PAGE, line, sceneOf, SQUARE } from '../../lib/paper/paperScene.fixtures';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { paperSceneToSvg } from '../../lib/paper/paperSvg';
import { withPensShared } from './sharedPens';

const drawn = (...lines: Parameters<typeof line>[]) =>
  paperSceneToSvg(
    sceneOf([face([SQUARE]), ...lines.map((each) => line(...each))]),
    DEFAULT_PAPER_STYLE,
    FIXTURE_PAGE
  ).svg;
/** Every line that is drawn, in order: its ends, and what it is drawn in. */
function linesOf(svg: string) {
  const page = new DOMParser().parseFromString(svg, 'image/svg+xml');
  return [...page.querySelectorAll('line, g[fill="none"] > path')].map((one) => {
    const ends = one.hasAttribute('d')
      ? one.getAttribute('d')!.slice(1).split(/[,L]/)
      : ['x1', 'y1', 'x2', 'y2'].map((name) => one.getAttribute(name));
    const pen = [...(one.tagName === 'line' ? one : one.parentElement!).attributes];
    const ink = pen.filter(({ name }) => name.startsWith('stroke'));
    return { ends, ink: ink.map(({ name, value }) => `${name}=${value}`) };
  });
}

describe('a picture whose lines share their pens', () => {
  it('has the same lines in the same pens, each on its own', () => {
    const svg = drawn(
      ['edge', [0, 0], [100, 0]],
      ['edge', [100, 0], [100, 100]],
      ['aux', [0, 50], [100, 50]],
      ['mountain', [50, 0], [50, 100]],
      ['mountain', [0, 0], [100, 100]],
      ['mountain', [0, 100], [100, 0]]
    );
    const shared = withPensShared(svg);
    expect(linesOf(shared)).toEqual(linesOf(svg));
    expect(linesOf(shared)).toHaveLength(6);
    expect(svg.match(/stroke-linecap/g)).toHaveLength(6);
    // The one between the others is alone in its pen.
    expect(shared.match(/stroke-linecap/g)).toHaveLength(3);
    expect(shared.match(/<line /g)).toHaveLength(1);
  });

  it('leaves a line as it is that says more of itself than what it is drawn in', () => {
    const own = '<line x1="0" y1="0" x2="9" y2="9" class="cut"/>'.repeat(2);
    expect(withPensShared(own)).toBe(own);
  });
});
