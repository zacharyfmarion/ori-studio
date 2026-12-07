import { beforeEach, describe, expect, it, vi } from 'vitest';

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const {
  creasePatternLineWidthBucket,
  creasePatternPngScaleName,
  creasePatternSpreadProperties,
  trackCreasePatternExported,
} = await import('../trackCreasePatternExport');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackCreasePatternExported', () => {
  it('sends the format, a PNG’s size, the line width’s bucket and the folded figure’s style, and nothing else', () => {
    trackCreasePatternExported({
      format: 'png',
      pngScale: 4,
      lineWidth: 1,
      foldedFigure: 'diagram',
    });
    expect(runtime.track).toHaveBeenCalledTimes(1);
    expect(runtime.track).toHaveBeenCalledWith('crease pattern exported', {
      format: 'png',
      png_scale: '4x',
      line_width: '1',
      folded_figure: 'diagram',
      folded_figure_layer_order: 'default',
      folded_figure_spread: 'none',
    });
  });

  it('sends no PNG size for an SVG, which has no pixels', () => {
    trackCreasePatternExported({ format: 'svg', pngScale: 4, lineWidth: 1, foldedFigure: 'none' });
    expect(runtime.track.mock.calls[0]?.[1]).not.toHaveProperty('png_scale');
  });

  it('reports a pattern saved without a figure as none', () => {
    trackCreasePatternExported({ format: 'svg', lineWidth: 2, foldedFigure: 'none' });
    expect(runtime.track).toHaveBeenCalledWith('crease pattern exported', {
      format: 'svg',
      line_width: '>1',
      folded_figure: 'none',
      folded_figure_layer_order: 'default',
      folded_figure_spread: 'none',
    });
  });

  it('says when the figure is in a layer order chosen in the Layer order dialog', () => {
    trackCreasePatternExported({
      format: 'svg',
      lineWidth: 1,
      foldedFigure: 'export-style',
      layerOrder: 'chosen',
    });
    expect(runtime.track).toHaveBeenCalledWith('crease pattern exported', {
      format: 'svg',
      line_width: '1',
      folded_figure: 'export-style',
      folded_figure_layer_order: 'chosen',
      folded_figure_spread: 'none',
    });
  });

  it('says how the figure’s layers were spread in the file, and whether as vector or a bitmap', () => {
    trackCreasePatternExported({
      format: 'svg',
      lineWidth: 0.25,
      foldedFigure: 'diagram',
      spread: { kind: 'connected', render: 'raster' },
    });
    expect(runtime.track).toHaveBeenLastCalledWith('crease pattern exported', {
      format: 'svg',
      line_width: '<1',
      folded_figure: 'diagram',
      folded_figure_layer_order: 'default',
      folded_figure_spread: 'connected',
      spread_render: 'raster',
    });
    // Enums only: never an amount, a reveal or a direction.
    for (const [, sent] of runtime.track.mock.calls) {
      expect(
        Object.values(sent as Record<string, unknown>).every((value) => typeof value === 'string')
      ).toBe(true);
    }
  });
});

describe('creasePatternLineWidthBucket', () => {
  it('puts the export’s quarters under 1, the canvas’s thinnest at 1, and the rest over', () => {
    expect([0.25, 0.5, 0.75].map(creasePatternLineWidthBucket)).toEqual(['<1', '<1', '<1']);
    expect(creasePatternLineWidthBucket(1)).toBe('1');
    expect([1.25, 2, 8].map(creasePatternLineWidthBucket)).toEqual(['>1', '>1', '>1']);
  });
});

describe('creasePatternPngScaleName', () => {
  it('names each size the Resolution menu offers, and nothing outside them', () => {
    expect([1, 2, 3, 4].map(creasePatternPngScaleName)).toEqual(['1x', '2x', '3x', '4x']);
    expect([0, 9, Number.NaN].map(creasePatternPngScaleName)).toEqual(['1x', '4x', '1x']);
  });
});

describe('creasePatternSpreadProperties', () => {
  it('names the kind and how it was written, and sends no render without a spread', () => {
    expect(creasePatternSpreadProperties({ kind: 'affine', render: 'vector' })).toEqual({
      folded_figure_spread: 'affine',
      spread_render: 'vector',
    });
    expect(creasePatternSpreadProperties(null)).toEqual({ folded_figure_spread: 'none' });
  });
});
