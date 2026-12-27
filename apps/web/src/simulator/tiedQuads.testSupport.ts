/**
 * Crease patterns whose faces can each be cut into two triangles as well one way
 * as the other, and other engines to cut them in: for tests that a simulated
 * sheet is one mesh, whichever browser meshes it.
 */
import type { FoldDocument as SimulatorFoldDocument } from '@treemaker/origami-simulator';
import type { FoldDocument } from '../engine/types';
import { foldArtifactsFromFold } from '../lib/creasePatternImport';
import { buildSegmentSimulationFold, resolveCpSegments } from '../lib/creasePatternSegmentation';

type Crease = [from: number, to: number, assignment: 'M' | 'V' | 'B'];

/**
 * A pattern as the crease-pattern kernel exports one, turned by the angle of a
 * 3-4-5 triangle: no side stays upright, where every engine's rounding agrees,
 * and the corners are the same to the last digit on any machine.
 */
function exported(points: [number, number][], creases: Crease[], faces: number[][]): FoldDocument {
  return {
    file_spec: 1.2,
    vertices_coords: points.map(([x, y]) => [0.6 * x - 0.8 * y, 0.8 * x + 0.6 * y]),
    edges_vertices: creases.map(([from, to]) => [from, to]),
    edges_assignment: creases.map(([, , assignment]) => assignment),
    faces_vertices: faces,
  } as FoldDocument;
}

/** A sheet folded across and down as a map is: 24 rectangles. */
export function mapPattern(): FoldDocument {
  const across = [0, 20, 50, 70, 100, 120, 150];
  const down = [0, 40, 100, 130, 200];
  const at = (row: number, column: number) => row * across.length + column;
  const creases: Crease[] = [];
  const faces: number[][] = [];
  down.forEach((_, row) =>
    across.forEach((_, column) => {
      const right = column + 1 < across.length;
      const up = row + 1 < down.length;
      const rowRim = row === 0 || !up;
      const columnRim = column === 0 || !right;
      if (right)
        creases.push([
          at(row, column),
          at(row, column + 1),
          rowRim ? 'B' : (row + column) % 2 ? 'M' : 'V',
        ]);
      if (up)
        creases.push([
          at(row, column),
          at(row + 1, column),
          columnRim ? 'B' : column % 2 ? 'M' : 'V',
        ]);
      if (right && up)
        faces.push([
          at(row, column),
          at(row, column + 1),
          at(row + 1, column + 1),
          at(row + 1, column),
        ]);
    })
  );
  return exported(
    down.flatMap((y) => across.map((x): [number, number] => [x, y])),
    creases,
    faces
  );
}

/** Squares one inside another, joined corner to corner: 16 trapezoids with two equal sides. */
export function nestedSquaresPattern(): FoldDocument {
  const sizes = [10, 30, 70, 100, 150];
  const at = (ring: number, corner: number) => ring * 4 + (corner % 4);
  const creases: Crease[] = [];
  const faces: number[][] = [[0, 1, 2, 3]];
  sizes.forEach((_, ring) => {
    const rim = ring + 1 === sizes.length;
    for (let corner = 0; corner < 4; corner += 1) {
      creases.push([at(ring, corner), at(ring, corner + 1), rim ? 'B' : ring % 2 ? 'M' : 'V']);
      if (rim) continue;
      creases.push([at(ring, corner), at(ring + 1, corner), corner % 2 ? 'M' : 'V']);
      faces.push([
        at(ring, corner),
        at(ring + 1, corner),
        at(ring + 1, corner + 1),
        at(ring, corner + 1),
      ]);
    }
  });
  return exported(
    sizes.flatMap((size): [number, number][] => [
      [-size, -size],
      [size, -size],
      [size, size],
      [-size, size],
    ]),
    creases,
    faces
  );
}

/** The one region of a pattern as the app hands it to the simulator to load. */
export function simulatedRegionOf(pattern: FoldDocument): SimulatorFoldDocument {
  const artifacts = foldArtifactsFromFold(pattern);
  const [segment] = resolveCpSegments(artifacts);
  return buildSegmentSimulationFold(artifacts, segment!) as unknown as SimulatorFoldDocument;
}

/** What the language leaves each engine to round, of what a pattern is meshed with. */
type EngineMath = Partial<Pick<Math, 'hypot' | 'acos' | 'atan2'>>;

/** `run`, in an engine that has `math` for its own. */
export function inEngineWith<T>(math: EngineMath, run: () => T): T {
  const { hypot, acos, atan2 } = Math;
  Object.assign(Math, math);
  try {
    return run();
  } finally {
    Object.assign(Math, { hypot, acos, atan2 });
  }
}

/** This engine's math, but for the last binary digit of each answer; 0 is exact in them all. */
function roundedOtherwise(change: (bits: bigint) => bigint): EngineMath {
  const { hypot, acos, atan2 } = Math;
  const view = new DataView(new ArrayBuffer(8));
  const otherwise = (value: number) => {
    if (value === 0) return value;
    view.setFloat64(0, value);
    view.setBigUint64(0, change(view.getBigUint64(0)));
    return view.getFloat64(0);
  };
  return {
    hypot: (...sides) => otherwise(hypot(...sides)),
    acos: (cosine) => otherwise(acos(cosine)),
    atan2: (y, x) => otherwise(atan2(y, x)),
  };
}

/** Engines that round one digit up, one down, and some answers up and others down. */
export const OTHER_ENGINES: readonly EngineMath[] = [
  roundedOtherwise((bits) => bits + 1n),
  roundedOtherwise((bits) => bits - 1n),
  roundedOtherwise((bits) => bits ^ 1n),
];

/**
 * An engine whose math is arithmetic, so that its last digits, and what they
 * once decided, are the same on every machine. Its arccosine is the chord of the
 * angle, which puts angles in the same order.
 */
export const ARITHMETIC_ENGINE: EngineMath = {
  hypot: (...sides) => {
    const most = Math.max(...sides.map(Math.abs));
    if (most === 0) return 0;
    return most * Math.sqrt(sides.reduce((sum, side) => sum + (side / most) * (side / most), 0));
  },
  acos: (cosine) => Math.sqrt(2 - 2 * cosine),
};
