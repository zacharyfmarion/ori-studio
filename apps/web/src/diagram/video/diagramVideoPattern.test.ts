import { describe, expect, it } from 'vitest';
import type { SheetStroke, SheetStrokeRole } from '../../cp-workspace/sheets/sheetThumbnail';
import type { PaperScene } from '../../lib/paper/paperScene';
import { diagramVideoPattern } from './diagramVideoPattern';

type Pair = [number, number];

const stroke = (role: SheetStrokeRole, [x1, y1]: Pair, [x2, y2]: Pair): SheetStroke => ({
  x1,
  y1,
  x2,
  y2,
  role,
});
/** The edge through `corners`, back to the first, its pieces in no order and running either way. */
const edge = (...corners: Pair[]): SheetStroke[] =>
  corners
    .map((from, k) => ({ from, to: corners[(k + 1) % corners.length]! }))
    .sort((a, b) => a.from[0] * 7 + a.from[1] - (b.from[0] * 7 + b.from[1]))
    .map(({ from, to }, k) => (k % 2 ? stroke('edge', to, from) : stroke('edge', from, to)));
const patternOf = (...strokes: SheetStroke[]): PaperScene | null =>
  diagramVideoPattern({ thumbnail: { viewBox: '0 0 100 100', strokes } });
const paperOf = (scene: PaperScene | null) =>
  scene?.items.flatMap((item) => (item.kind === 'face' ? item.rings : []));

describe('diagramVideoPattern', () => {
  it('lays the lines on the front of the paper, the creases that lie flat too', () => {
    const scene = patternOf(
      stroke('aux', [0, 50], [60, 50]),
      stroke('unassigned', [60, 50], [60, 100]),
      stroke('mountain', [0, 0], [60, 50]),
      stroke('valley', [60, 50], [100, 100]),
      ...edge([0, 0], [100, 0], [100, 100], [60, 100], [0, 100], [0, 50])
    )!;
    expect(
      scene.items.map((item) =>
        item.kind === 'line' ? item.role : item.kind === 'face' && item.side
      )
    ).toEqual(['front', ...['aux', 'aux', 'mountain', 'valley'], ...Array<string>(6).fill('edge')]);
    expect(paperOf(scene)).toEqual([
      [
        [0, 0],
        [100, 0],
        [100, 100],
        [60, 100],
        [0, 100],
        [0, 50],
      ],
    ]);
  });

  it('says which ends of a flat crease lie on the edge, where a style may pull them back', () => {
    // Rounded, as a link keeps it: an end on a slanting edge lies a hair off it.
    const scene = patternOf(
      stroke('aux', [33.3, 16.7], [50, 60]),
      stroke('aux', [50, 60], [50, 80]),
      ...edge([0, 33.3], [100, 0], [100, 100], [0, 100])
    )!;
    expect(
      scene.items.flatMap((item) =>
        item.kind === 'line' && item.role === 'aux' ? [item.onBoundary] : []
      )
    ).toEqual([
      [false, false],
      [false, false],
    ]);
    const touching = patternOf(
      stroke('aux', [33.3, 22.2], [50, 60]),
      stroke('aux', [50, 60], [50, 100]),
      ...edge([0, 33.3], [100, 0], [100, 100], [0, 100])
    )!;
    expect(
      touching.items.flatMap((item) =>
        item.kind === 'line' && item.role === 'aux' ? [item.onBoundary] : []
      )
    ).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it('follows a sheet of any shape round its outside, past cuts and holes', () => {
    const sheet: Pair[] = [
      [40, 0],
      [100, 0],
      [100, 100],
      [0, 100],
      [0, 60],
      [40, 60],
    ];
    const scene = patternOf(
      ...edge(...sheet),
      // A cut from a corner inwards, and one from another, with a fork.
      stroke('edge', [40, 0], [60, 30]),
      stroke('edge', [100, 100], [80, 80]),
      stroke('edge', [80, 80], [70, 80]),
      stroke('edge', [80, 80], [80, 70]),
      // A hole.
      ...edge([50, 65], [60, 65], [60, 75], [50, 75])
    );
    expect(paperOf(scene)).toEqual([sheet]);
  });

  it('is lines alone where the edges enclose nothing, and nothing without a line', () => {
    expect(paperOf(patternOf(stroke('edge', [0, 0], [100, 0])))).toEqual([]);
    expect(paperOf(patternOf(stroke('valley', [0, 0], [100, 100])))).toEqual([]);
    expect(patternOf()).toBeNull();
  });
});
