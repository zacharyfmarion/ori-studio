import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiagramAnnotateToolGlyph, DiagramAnnotationGlyph } from './DiagramAnnotateToolGlyph';

/** A glyph's part, by its data attribute: its path's points and its stroke's width (the icon's 1.5 unless said). */
function part(
  markup: string,
  name: string
): { points: [number, number][]; width: number; runs: number } {
  const element = new RegExp(`<path [^>]*data-glyph-part="${name}"[^>]*>`).exec(markup)![0];
  const d = /\sd="([^"]+)"/.exec(element)![1]!;
  const width = /stroke-width="([\d.]+)"/.exec(element);
  return {
    points: [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]),
    width: width ? Number(width[1]) : 1.5,
    runs: d.match(/M/g)!.length,
  };
}

describe('the right angle’s icon (RA7)', () => {
  it('draws the mark set into the corner of two lines, clear of them: the inset is what it shows', () => {
    const markup = renderToStaticMarkup(<DiagramAnnotationGlyph kind="right-angle" />);
    const lines = part(markup, 'lines');
    const mark = part(markup, 'mark');
    // The lines in a hairline: an ∟ whose corner is the vertex.
    expect(lines.width).toBe(1);
    const [, vertex] = lines.points;
    // The mark, its ∟ and its square, a clear gap inside each line, half of both strokes and more.
    expect(mark.runs).toBe(2);
    const clear = (lines.width + mark.width) / 2;
    for (const [x, y] of mark.points) {
      expect(x - vertex![0]).toBeGreaterThan(clear);
      expect(vertex![1] - y).toBeGreaterThan(clear);
    }
  });
});

describe('equal divisions’ icon (Revision 2)', () => {
  it('draws the template’s |\\|\\| symbol: a line in a hairline, three dividers straddling it, a tick leaning across each part', () => {
    const markup = renderToStaticMarkup(<DiagramAnnotationGlyph kind="divisions" />);
    const line = part(markup, 'line');
    const dividers = part(markup, 'dividers');
    const ticks = part(markup, 'ticks');
    expect(line.width).toBe(1);
    const [[x0, y], [x1]] = line.points as [[number, number], [number, number]];
    expect(dividers.runs).toBe(3);
    // Each divider square to the line and straddling it evenly; the end ones at its ends.
    for (let i = 0; i < 3; i += 1) {
      const [[ax, ay], [bx, by]] = [dividers.points[2 * i]!, dividers.points[2 * i + 1]!];
      expect(ax).toBe(bx);
      expect(y - ay).toBeCloseTo(by - y, 9);
    }
    expect([dividers.points[0]![0], dividers.points[4]![0]]).toEqual([x0, x1]);
    // A tick on each part, leaning 20° off square as a backslash does: down to the right.
    expect(ticks.runs).toBe(2);
    for (let i = 0; i < 2; i += 1) {
      const [[ax, ay], [bx, by]] = [ticks.points[2 * i]!, ticks.points[2 * i + 1]!];
      expect(bx - ax).toBeGreaterThan(0);
      expect((Math.atan2(bx - ax, by - ay) * 180) / Math.PI).toBeCloseTo(20, 0);
    }
  });
});

describe('the X-ray icon', () => {
  it('uses the requested radiation symbol with concentric rings', () => {
    const markup = renderToStaticMarkup(<DiagramAnnotationGlyph kind="x-ray" />);
    expect(markup).toContain('data-glyph-part="radiation"');
    expect(markup.match(/<circle/g)).toHaveLength(3);
    expect(markup.match(/<path/g)).toHaveLength(3);
  });
});

describe('the push arrow’s icon', () => {
  const shapeOf = (markup: string) => /data-glyph-shape="([a-z]+)"/.exec(markup)![1];

  it('is the push the tool lays, in the shape its tool hint is set to: a fishtail until Straight is chosen', () => {
    const tool = (pushShape?: 'straight' | 'fishtail') =>
      renderToStaticMarkup(
        <DiagramAnnotateToolGlyph tool="push-arrow" lineType="valley" pushShape={pushShape} />
      );
    expect(shapeOf(tool())).toBe('fishtail');
    expect(shapeOf(tool('straight'))).toBe('straight');
  });

  it('is a push’s own shape in the list: straight for one with none, as a push saved before the fishtail is', () => {
    const mark = (pushShape?: 'straight' | 'fishtail') =>
      renderToStaticMarkup(<DiagramAnnotationGlyph kind="push-arrow" pushShape={pushShape} />);
    expect(shapeOf(mark())).toBe('straight');
    expect(shapeOf(mark('fishtail'))).toBe('fishtail');
  });
});

describe('the eye’s icon', () => {
  it('is an eye from the front, not the mark’s profile: almond lids, an iris ring, a solid pupil with a highlight bitten out', () => {
    const markup = renderToStaticMarkup(<DiagramAnnotationGlyph kind="eye" />);
    const lids = part(markup, 'lids');
    // One closed almond, its corners level and either side of the middle, as wide as the other marks' icons.
    expect(lids.runs).toBe(1);
    const [[x0, y0], , [x1, y1]] = lids.points as [number, number][];
    expect(y0).toBe(y1);
    expect(x0! + x1!).toBe(20);
    expect(x1! - x0!).toBeGreaterThanOrEqual(15);
    // The iris a ring round the middle, the pupil inside it filled, not stroked.
    expect(markup).toMatch(/<circle cx="10" cy="10" r="[\d.]+" data-glyph-part="iris"/);
    const pupilElement = new RegExp('<path [^>]*data-glyph-part="pupil"[^>]*>').exec(markup)![0];
    expect(pupilElement).toContain('fill="currentColor"');
    expect(pupilElement).toContain('stroke="none"');
    // The pupil one outline: the long way round its circle, then back along the highlight's, which bites it.
    const pupil = /\sd="([^"]+)"/.exec(pupilElement)![1]!;
    expect(pupil.match(/A/g)).toHaveLength(2);
    expect(part(markup, 'pupil').runs).toBe(1);
  });
});
