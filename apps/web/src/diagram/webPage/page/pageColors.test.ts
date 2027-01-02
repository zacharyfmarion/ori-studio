import { describe, expect, it } from 'vitest';
import type { Hex } from '../../../lib/paper/paperStyle';
import { wcagContrast } from '../../../themes/paperBack';
import { PAPER_COLORS, pageColors } from './pageColors';

const ALL: readonly Hex[] = [
  ...PAPER_COLORS.map(([, color]) => color),
  ...(['#ffffff', '#000000', '#ffff00', '#808080', '#f4f4f0', '#00ff88', '#da80a4'] as const),
];

describe('a page’s colors', () => {
  it.each(ALL)('can be read on white and on the tint, for paper in %s', (paper) => {
    const { deep, field } = pageColors(paper, '#ffffff');
    expect(wcagContrast(deep, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrast(deep, field)).toBeGreaterThanOrEqual(4.5);
    // Letters in the page's own ink go on it too.
    expect(wcagContrast('#231f20', field)).toBeGreaterThanOrEqual(7);
  });

  it('are gray for gray paper', () => {
    const { deep } = pageColors('#808080', '#ffffff');
    const channels = [1, 3, 5].map((at) => parseInt(deep.slice(at, at + 2), 16));
    expect(Math.max(...channels) - Math.min(...channels)).toBeLessThanOrEqual(2);
  });
});
