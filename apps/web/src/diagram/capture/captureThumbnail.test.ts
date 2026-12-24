import { describe, expect, it } from 'vitest';
import { readSheetThumbnail } from '../../cp-workspace/sheets/sheetThumbnail';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { storedCpSource } from '../document/diagramFile';
import { cpDocument, TWO_SQUARES, twoSquaresIndex, type FixtureLine } from './capture.fixtures';
import { chooseStepCreases } from './captureCreases';
import { creasesThumbnail } from './captureThumbnail';

/** The left square's thumbnail, of a pattern of these lines. */
function leftThumbnail(lines: FixtureLine[]) {
  const sheets = twoSquaresIndex({ lines });
  const [left] = sheetRegions(sheets);
  const scope = { kind: 'segment' as const, region: regionReferenceFor(left!) };
  const document = cpDocument(lines);
  const choice = chooseStepCreases(document, scope, sheets);
  if (choice.status !== 'found') throw new Error('the left square is a sheet');
  return { scope, choice, thumbnail: creasesThumbnail(document, choice.creases) };
}

describe('creasesThumbnail', () => {
  it('draws every line of the sheet, and the file reads it back', () => {
    const { scope, choice, thumbnail } = leftThumbnail(TWO_SQUARES);
    // Its four sides, its diagonal and its aux line: the lines drawn, not face edges.
    expect(thumbnail.strokes.map((entry) => entry.role).sort()).toEqual([
      'aux',
      'edge',
      'edge',
      'edge',
      'edge',
      'mountain',
    ]);
    expect(readSheetThumbnail(thumbnail)).not.toBeNull();
    expect(
      storedCpSource({
        kind: 'cp',
        scope,
        fingerprint: choice.creases.fingerprint,
        thumbnail,
        render: { mode: 'crease-pattern', rotationDeg: 0 },
      })
    ).not.toBeNull();
  });

  it('keeps a crease where it was drawn to a millionth of the sheet, and no longer in the file than that takes', () => {
    const third = 100 / 3;
    const { strokes } = leftThumbnail([...TWO_SQUARES, [0, third, 50, third, 'Red1']]).thumbnail;
    const values = strokes.flatMap(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]);
    for (const value of values) expect(Math.round(value * 10_000) / 10_000).toBe(value);
    const [top, bottom] = [Math.min(...values), Math.max(...values)];
    const crease = strokes.find(({ role, y1, y2 }) => role === 'mountain' && y1 === y2)!;
    expect(Math.abs((crease.y1 - top) / (bottom - top) - 1 / 3)).toBeLessThan(1.5e-6);
  });
});
