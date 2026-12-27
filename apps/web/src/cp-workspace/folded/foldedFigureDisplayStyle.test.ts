import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import type {
  OristudioCpFoldedFigureDisplayStyle,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { foldedFigureStyleBlock, refoldedDisplayStyle } from './foldedFigureDisplayStyle';

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;
type Style = OristudioCpFoldedFigureDisplayStyle;

/** A flat figure drawn in `displayStyle`, whose fold landed in `landed`: Paper with an order, X-ray without. */
const flat = (displayStyle: Style, landed: Style) =>
  ({
    displayStyle,
    snapshot: {
      display_style: landed,
      outcome: landed === 'Paper5' ? 'Solved' : 'Contradiction',
      discovered_fold_cases: landed === 'Paper5' ? 1 : 0,
    },
    folded3d: null,
  }) as OristudioCpFoldedFigureEntry;
/** A 3D figure drawn in `displayStyle`, whose layers have no order. */
const spatial = (displayStyle: Style) =>
  ({
    displayStyle,
    snapshot: null,
    folded3d: { verdict: { verdict: 'no_layer_order' }, discovered_fold_cases: 0 },
  }) as unknown as OristudioCpFoldedFigureEntry;

describe('the style a refold leaves a figure in', () => {
  it.each<[from: string, figure: OristudioCpFoldedFigureEntry, landed: Style, style: Style]>([
    ['Paper, folding still', flat('Paper5', 'Paper5'), 'Paper5', 'Paper5'],
    ['Paper, its order lost', flat('Paper5', 'Paper5'), 'Transparent3', 'Transparent3'],
    [
      'X-ray for want of an order, and no order yet',
      flat('Transparent3', 'Transparent3'),
      'Transparent3',
      'Transparent3',
    ],
    [
      'X-ray for want of an order, now found',
      flat('Transparent3', 'Transparent3'),
      'Paper5',
      'Paper5',
    ],
    ['X-ray that was picked', flat('Transparent3', 'Paper5'), 'Paper5', 'Transparent3'],
    ['Wireframe, its order lost', flat('Wire2', 'Paper5'), 'Transparent3', 'Wire2'],
    ['Wireframe, an order found', flat('Wire2', 'Transparent3'), 'Paper5', 'Wire2'],
    ['3D in Paper, flat with no order', spatial('Paper5'), 'Transparent3', 'Transparent3'],
    ['3D in X-ray, which was picked', spatial('Transparent3'), 'Paper5', 'Transparent3'],
  ])('%s', (_from, figure, landed, style) => {
    expect(refoldedDisplayStyle(figure, landed).displayStyle).toBe(style);
  });

  it('keeps a picked X-ray through a fold that lands in X-ray itself', () => {
    const unordered = {
      ...flat('Transparent3', 'Transparent3'),
      ...refoldedDisplayStyle(flat('Transparent3', 'Paper5'), 'Transparent3'),
    };
    expect(refoldedDisplayStyle(unordered, 'Paper5').displayStyle).toBe('Transparent3');
  });

  it('follows the fold again once Paper is picked', () => {
    const paper = { ...flat('Paper5', 'Paper5'), displayStylePicked: true as const };
    const unordered = {
      ...flat('Transparent3', 'Transparent3'),
      ...refoldedDisplayStyle(paper, 'Transparent3'),
    };
    expect(unordered.displayStyle).toBe('Transparent3');
    expect(refoldedDisplayStyle(unordered, 'Paper5').displayStyle).toBe('Paper5');
  });

  it('lets go of a style no longer offered, which nothing draws', () => {
    expect(refoldedDisplayStyle(flat('Development4', 'Paper5'), 'Paper5').displayStyle).toBe(
      'Paper5'
    );
  });
});

describe('the styles a figure has', () => {
  const held = (figure: OristudioCpFoldedFigureEntry) =>
    (['Paper5', 'Wire2', 'Transparent3'] as const).filter(
      (style) => foldedFigureStyleBlock(figure, style, t) !== null
    );

  it('holds Paper back from a flat fold with no layer order, and nothing else', () => {
    expect(held(flat('Transparent3', 'Transparent3'))).toEqual(['Paper5']);
    expect(held(flat('Paper5', 'Paper5'))).toEqual([]);
    expect(held(spatial('Paper5'))).toEqual([]);
  });

  it('holds nothing back while there is no fold to ask', () => {
    const folding = { displayStyle: 'Paper5', snapshot: null } as OristudioCpFoldedFigureEntry;
    expect(held(folding)).toEqual([]);
  });
});
