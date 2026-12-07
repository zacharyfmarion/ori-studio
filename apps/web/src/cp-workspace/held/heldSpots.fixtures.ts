import { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { foldedSheetCreases } from '../regions/layerOrderRegion';
import { heldSpotFor, type HeldSpotEntry } from './heldSpots';

/**
 * Two sheets of side 4, each with a mountain diagonal and a valley across
 * it, the left at `left` and the right at `right` (their least corners): the
 * `twoSheetsTestFixture.ts` shape, at a size a spot can sit inside a face of.
 * The right one has a crease more, so the two are not copies of each other
 * (a sheet that moved is found as the nearest unchanged copy of itself).
 */
export type Line = [number, number, number, number, string];

export const RIGHT_EXTRA: Line[] = [[0, 1, 4, 1, 'Red1']];

export const LEFT = { x: 0, y: 0 };
export const RIGHT = { x: 10, y: 0 };

function sheetLines({ x, y }: Point, extra: Line[] = []): Line[] {
  return [
    [x, y, x + 4, y, 'Black0'],
    [x + 4, y, x + 4, y + 4, 'Black0'],
    [x + 4, y + 4, x, y + 4, 'Black0'],
    [x, y + 4, x, y, 'Black0'],
    [x, y, x + 4, y + 4, 'Red1'],
    [x + 4, y, x, y + 4, 'Blue2'],
    ...extra.map(([ax, ay, bx, by, color]): Line => [x + ax, y + ay, x + bx, y + by, color]),
  ];
}

function line([ax, ay, bx, by, color]: Line): OristudioCpLineSegment {
  return {
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    active: '',
    color,
    selected: 0,
    customized: 0,
    customized_color: { red: 0, green: 0, blue: 0 },
  } as unknown as OristudioCpLineSegment;
}

/** A document of two sheets, the index the kernel builds for it, and each sheet's 1-based line ids. */
export function heldCanvas(
  left: Point,
  right: Point,
  leftExtra: Line[] = [],
  rightExtra: Line[] = RIGHT_EXTRA
) {
  const leftLines = sheetLines(left, leftExtra);
  const rightLines = sheetLines(right, rightExtra);
  const lines = [...leftLines, ...rightLines];
  const document = {
    crease_pattern: {
      line_segments: lines.map(line),
      circles: [],
      points: [],
      aux_line_segments: [],
      texts: [],
      grid: {},
    },
    metadata: {},
  } as unknown as OristudioCpDocumentSnapshot;
  const outline = ({ x, y }: Point) => [x, y, x + 4, y, x + 4, y + 4, x, y + 4];
  const index = new CpSheetIndex({
    bounds: new Float64Array([
      left.x,
      left.y,
      left.x + 4,
      left.y + 4,
      right.x,
      right.y,
      right.x + 4,
      right.y + 4,
    ]),
    outlineOffsets: new Uint32Array([0, 4, 8]),
    outlineCoords: new Float64Array([...outline(left), ...outline(right)]),
    lineCounts: new Uint32Array([leftLines.length, rightLines.length]),
    lineSheet: new Int32Array(lines.map((_, at) => (at < leftLines.length ? 0 : 1))),
  });
  const ids = (from: number, count: number) =>
    Array.from({ length: count }, (_, at) => from + at + 1);
  return {
    document,
    index,
    left: ids(0, leftLines.length),
    right: ids(leftLines.length, rightLines.length),
  };
}

/** A spot at `point` on the sheet `lines` (of `at`) lie on, keyed to it as it is. */
export function keyedHeldSpot(
  at: ReturnType<typeof heldCanvas>,
  lines: number[],
  point: Point
): HeldSpotEntry {
  const creases = foldedSheetCreases(at.document, at.index, lines);
  if (!creases) throw new Error('the lines lie on one sheet');
  return { kind: 'spot', spot: heldSpotFor(creases, point) };
}
