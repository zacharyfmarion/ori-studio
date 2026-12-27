import { describe, expect, it } from 'vitest';
import { sampleSheet, sheetSpanOf, type SampledMesh } from './sheetSamples';

type Point = readonly [number, number, number];

/** A sheet as the simulator lays one, flat in xz, its nodes at `flat`, moved in the model by `fold`. */
function mesh(
  flat: readonly Point[],
  triangles: readonly (readonly [number, number, number])[],
  fold: (point: Point) => Point = (point) => point
): SampledMesh {
  return {
    flat: Float32Array.from(flat.flat()),
    positions: Float32Array.from(flat.flatMap((point) => [...fold(point)])),
    triangles: Uint32Array.from(triangles.flat()),
  };
}

/** Each of `places` as its x, y and z in the model. */
function read(sheet: SampledMesh, places: readonly (readonly [number, number])[]): number[][] {
  const samples = sampleSheet(sheet, Float32Array.from(places.flat()));
  return places.map((_, index) => [...samples.slice(index * 3, index * 3 + 3)]);
}

/** A sheet 4 across and 2 deep, away from the origin, as two triangles. */
const CORNERS: readonly Point[] = [
  [10, 0, 5],
  [14, 0, 5],
  [14, 0, 7],
  [10, 0, 7],
];
const TWO = [
  [0, 1, 2],
  [0, 2, 3],
] as const;

describe('sampleSheet', () => {
  it('finds a place by how far across the sheet it lies, wherever the sheet is and whatever its size', () => {
    const places = [
      [0, 0],
      [1, 1],
      [0.25, 0.5],
      [0.9, 0.1],
    ] as const;
    expect(read(mesh(CORNERS, TWO), places)).toEqual([
      [10, 0, 5],
      [14, 0, 7],
      [11, 0, 6],
      [expect.closeTo(13.6, 5), 0, expect.closeTo(5.2, 5)],
    ]);
  });

  it('is where the model has a place, as far between its triangle’s corners as on the sheet', () => {
    // Stood on its long edge, and stretched along it.
    const stood = mesh(CORNERS, TWO, ([x, , z]) => [2 * (x - 10), z - 5, 0]);
    expect(read(stood, [[0.25, 0.75]])).toEqual([[2, 1.5, 0]]);
  });

  it('reads one place alike however the sheet is cut into triangles', () => {
    const fold = ([x, y, z]: Point): Point => [x - z, y + 0.5 * x, z + 2 * y];
    const fan: readonly Point[] = [...CORNERS, [11.7, 0, 5.9]];
    const cutAnew = mesh(
      fan,
      [
        [0, 1, 4],
        [1, 2, 4],
        [2, 3, 4],
        [3, 0, 4],
      ],
      fold
    );
    const places = Array.from(
      { length: 50 },
      (_, k) => [(k * 0.137) % 1, (k * 0.311) % 1] as const
    );
    const was = read(mesh(CORNERS, TWO, fold), places);
    read(cutAnew, places).forEach((point, index) =>
      point.forEach((value, axis) => expect(value).toBeCloseTo(was[index]![axis]!, 4))
    );
  });

  it('has nothing for a place off the paper, or one in a hole', () => {
    const triangle = mesh(CORNERS, [TWO[0]]);
    const [on, off] = read(triangle, [
      [0.75, 0.25],
      [0.25, 0.75],
    ]);
    expect(on).toEqual([13, 0, 5.5]);
    expect(off).toEqual([NaN, NaN, NaN]);
    expect(read(mesh([], []), [[0.5, 0.5]])).toEqual([[NaN, NaN, NaN]]);
  });

  it('passes over a triangle with no area, which holds no place', () => {
    const slit = mesh(CORNERS, [[0, 1, 1], ...TWO]);
    expect(read(slit, [[0.5, 0]])).toEqual([[12, 0, 5]]);
  });
});

describe('sheetSpanOf', () => {
  it('is how far a pattern reaches along the two axes it lies in, drawn flat or laid in space', () => {
    const drawn = [
      [-3, 1],
      [5, 1],
      [5, 4],
    ];
    expect(sheetSpanOf(drawn)).toEqual({ width: 8, height: 3 });
    expect(sheetSpanOf(drawn.map(([x, y]) => [x!, 0, -y!]))).toEqual({ width: 8, height: 3 });
    expect(sheetSpanOf([])).toEqual({ width: 0, height: 0 });
  });
});
