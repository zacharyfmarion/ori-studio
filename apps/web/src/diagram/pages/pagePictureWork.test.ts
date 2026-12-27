import { expect, it, vi } from 'vitest';
import * as marks from '../annotate/markUnder';
import { DEFAULT_DIAGRAM_STYLE } from '../document/diagramDocument';
import { xrayCase } from '../xray/xray.cases';
import * as xray from '../xray/xrayScene';
import { annotatedXRaySurface } from '../xray/xrayPaint';
import { cellPicture, layoutPicture } from './pagePictures';
import { estimateTextSetter } from './estimateTextSetter';

it('does not reconstruct x-ray layers to paint or measure a picture without an x-ray mark', () => {
  const step = { ...xrayCase('crane-edge'), annotations: [] };
  const read = vi.spyOn(xray, 'xrayFacesOf');
  try {
    expect(annotatedXRaySurface(step)).toBeNull();
    expect(layoutPicture(step, {}, DEFAULT_DIAGRAM_STYLE)).not.toBeNull();
    expect(
      cellPicture(
        step,
        {},
        DEFAULT_DIAGRAM_STYLE,
        { pictureMm: { x: 10, y: 10, size: 60 }, mmPerUnit: null, frameMm: null },
        'page',
        { hanStyle: 'sc', runs: estimateTextSetter.runs }
      )
    ).not.toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(annotatedXRaySurface(xrayCase('crane-edge'))).not.toBeNull();
    expect(read).toHaveBeenCalledOnce();
  } finally {
    read.mockRestore();
  }
});

it('looks for where a mark goes under the paper only at sizes it could be drawn at', () => {
  const step = {
    ...xrayCase('stacked-1'),
    annotations: [
      {
        id: 'arrow',
        kind: 'valley-arrow' as const,
        from: [0.05, 0.4] as [number, number],
        to: [0.4, 0.4] as [number, number],
        under: { to: 1 },
      },
    ],
  };
  const read = vi.spyOn(marks, 'underPaper');
  try {
    expect(layoutPicture(step, {}, DEFAULT_DIAGRAM_STYLE)).not.toBeNull();
    const under = read.mock.results.map(({ value }) => value as marks.MarkUnderPaper | null);
    // As it prints, and a little smaller.
    expect(under).toHaveLength(2);
    for (const found of under) expect(found?.stretches).not.toHaveLength(0);
    // At the vast size its growth is held by, it would be looked for along millions of pens.
    for (const [, { ink }] of read.mock.calls) expect(ink).toBeGreaterThan(1e-4);
  } finally {
    read.mockRestore();
  }
});
