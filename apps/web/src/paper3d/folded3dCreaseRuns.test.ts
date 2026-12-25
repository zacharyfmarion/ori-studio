import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EDGE_CODE, creaseRunAt, type CreaseRun, type Vec3 } from '@treemaker/origami-simulator';
import type {
  OristudioCpFolded3dAuxLines,
  OristudioCpFolded3dRenderModel,
} from '../engine/oristudioCpTypes';
import { folded3dCreaseRuns } from './folded3dCreaseRuns';
import { prepareSpatialMaterial, spatialRestMesh } from './folded3dMaterial';
import { folded3dMesh } from './folded3dMesh';

/**
 * A strip of paper 5 long and 1 wide, a flat crease across it at 1 and a square
 * fold at 2: two faces lying down, and the third, the last 3 of the strip,
 * standing up from the fold.
 */
const STRIP = {
  span: 5,
  material: {
    version: 1,
    sheet: [
      [0, 0],
      [1, 0],
      [2, 0],
      [5, 0],
      [5, 1],
      [2, 1],
      [1, 1],
      [0, 1],
    ],
    positions: [
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 0],
      [2, 0, 3],
      [2, 1, 3],
      [2, 1, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    faces: [
      [0, 1, 6, 7],
      [1, 2, 5, 6],
      [2, 3, 4, 5],
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 0],
      [1, 6],
      [2, 5],
    ],
    fold_degrees: [null, null, null, null, null, null, null, null, 0, 90],
  },
} as unknown as OristudioCpFolded3dRenderModel;
const [BORDER, FLAT_CREASE, FOLD] = [0, 8, 9];

const lines = (...pieces: [number, Vec3, Vec3][]): OristudioCpFolded3dAuxLines => ({
  faces: pieces.map(([face]) => face),
  points: pieces.flatMap(([, a, b]) => [...a, ...b]),
});

const near = ({ before, after, onBoundary }: CreaseRun) => ({
  before: expect.closeTo(before, 6),
  after: expect.closeTo(after, 6),
  onBoundary,
});

describe('folded3dCreaseRuns', () => {
  it('runs a line on over a flat crease, and ends it at a fold', () => {
    // Along the middle of the strip, a piece per face; the second runs backwards.
    const runs = folded3dCreaseRuns(
      STRIP,
      lines(
        [0, [0, 0.5, 0], [1, 0.5, 0]],
        [1, [2, 0.5, 0], [1, 0.5, 0]],
        [2, [2, 0.5, 0], [2, 0.5, 3]]
      )
    );
    const onBoundary: [boolean, boolean] = [true, true];
    expect(runs.onPiece(0, 0, 1)).toEqual(near({ before: 0, after: 1, onBoundary }));
    expect(runs.onPiece(1, 0, 1)).toEqual(near({ before: 0, after: 1, onBoundary }));
    // Past the fold it is a crease of its own, 3 long.
    expect(runs.onPiece(2, 0, 1)).toEqual(near({ before: 0, after: 0, onBoundary }));
    // A stretch of a piece sees the rest of the piece too: the second half of
    // the first is 0.5 long, with 0.5 behind it and 1 ahead.
    expect(runs.onPiece(0, 0.5, 1)).toEqual(near({ before: 1, after: 2, onBoundary }));
  });

  it('pulls in no end that lies inside a face, or on a flat crease', () => {
    const runs = folded3dCreaseRuns(
      STRIP,
      lines([2, [2, 0.2, 1], [2, 0.2, 2]], [1, [1, 0.5, 0], [2, 0.3, 0]])
    );
    expect(runs.onPiece(0, 0, 1)).toEqual(
      near({ before: 0, after: 0, onBoundary: [false, false] })
    );
    expect(runs.onPiece(1, 0, 1)).toEqual(near({ before: 0, after: 0, onBoundary: [false, true] }));
  });

  it('finds a flat crease from any stretch of it, read either way', () => {
    const runs = folded3dCreaseRuns(STRIP);
    expect(runs.onEdge(FLAT_CREASE, [1, 0, 0], [1, 1, 0])).toEqual(
      near({ before: 0, after: 0, onBoundary: [true, true] })
    );
    // The stretch from a quarter of the way along to the end, backwards.
    expect(runs.onEdge(FLAT_CREASE, [1, 1, 0], [1, 0.25, 0])).toEqual(
      near({ before: 0, after: 1 / 3, onBoundary: [true, true] })
    );
  });

  it('is read off a sheet once, whatever pose it is in', () => {
    const aux = lines([0, [0, 0.5, 0], [1, 0.5, 0]], [1, [1, 0.5, 0], [2, 0.5, 0]]);
    const onBoundary: [boolean, boolean] = [true, true];
    const long = near({ before: 0, after: 1, onBoundary });
    expect(folded3dCreaseRuns(STRIP, aux).onPiece(0, 0, 1)).toEqual(long);
    // The same sheet posed again, twice as large in space: its pieces' places there are not looked at.
    const material = STRIP.material!;
    const positions = material.positions.map((point) => point.map((x) => 2 * x) as Vec3);
    const posed = folded3dCreaseRuns(
      { ...STRIP, material: { ...material, positions } },
      { ...aux, points: [] }
    );
    expect(posed.onPiece(0, 0, 1)).toEqual(long);
    expect(posed.onEdge(FLAT_CREASE, [2, 0, 0], [2, 1, 0])).toEqual(
      near({ before: 0, after: 1, onBoundary })
    );
    // Other lines on it are read anew.
    const other = lines([0, [0, 0.5, 0], [1, 0.5, 0]]);
    expect(folded3dCreaseRuns(STRIP, other).onPiece(0, 0, 1)).toEqual(
      near({ before: 0, after: 0, onBoundary: [true, false] })
    );
  });

  it('has none for a paper edge or a fold, nor for a model without its sheet', () => {
    const runs = folded3dCreaseRuns(STRIP);
    expect(runs.onEdge(BORDER, [0, 0, 0], [1, 0, 0])).toBeNull();
    expect(runs.onEdge(FOLD, [2, 0, 0], [2, 1, 0])).toBeNull();
    const aux = lines([0, [0, 0.5, 0], [1, 0.5, 0]]);
    const unknown = folded3dCreaseRuns({ ...STRIP, material: undefined }, aux);
    expect(unknown.onEdge(FLAT_CREASE, [1, 0, 0], [1, 1, 0])).toBeNull();
    expect(unknown.onPiece(0, 0, 1)).toBeNull();
  });
});

describe('the runs a 3D figure’s meshes carry', () => {
  /**
   * The kernel's pinwheel. Its centre face (1) lies on its own in one cell of
   * the stack (x from 25 to 100, y down to −75) and under a folded arm in
   * another (x up to 25); a line across it at y = −40 crosses both.
   */
  const model = JSON.parse(
    readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '__fixtures__',
        'material',
        'pinwheel.rendermodel.json'
      ),
      'utf8'
    )
  ) as OristudioCpFolded3dRenderModel;
  const aux = lines([1, [0, -40, 0], [50, -40, 0]]);

  /** Every aux edge's length and the length of the crease it states it is a piece of. */
  function auxCreases(
    { positions, topology }: { positions: Float32Array; topology: MeshEdges },
    start = 0,
    count = topology.edgeAssignments.length
  ) {
    const found: { length: number; crease: number; retreats: number }[] = [];
    for (let edge = start; edge < start + count; edge += 1) {
      if (topology.edgeAssignments[edge] !== EDGE_CODE.aux) continue;
      const [a, b] = [0, 1].map((k) => topology.edgeIndices[2 * edge + k]! * 3) as [number, number];
      const length = Math.hypot(
        ...[0, 1, 2].map((axis) => positions[b + axis]! - positions[a + axis]!)
      );
      const { before, after, onBoundary } = creaseRunAt(topology.auxRuns!, edge);
      found.push({
        length: Math.round(length * 1e3) / 1e3,
        crease: Math.round(length * (1 + before + after) * 1e2) / 1e2,
        retreats: onBoundary.filter(Boolean).length,
      });
    }
    return found;
  }

  it('says so of every cell’s cut of a line', () => {
    const result = folded3dMesh(model, aux);
    if (result.kind !== 'mesh') throw new Error('pinwheel meshes');
    const { mesh } = result;
    // Every layer once: the line, cut at the edge of the arm that lies over it.
    const { edgeStart, edgeCount } = mesh.translucent;
    expect(auxCreases(mesh, edgeStart, edgeCount).sort((x, y) => x.length - y.length)).toEqual([
      { length: 25, crease: 50, retreats: 1 },
      { length: 25, crease: 50, retreats: 1 },
    ]);
  });

  it('says so of every triangle’s cut of a line', () => {
    const mesh = spatialRestMesh(model, prepareSpatialMaterial(model), aux);
    const cuts = auxCreases(mesh);
    expect(cuts.length).toBeGreaterThan(1);
    expect(cuts.reduce((sum, { length }) => sum + length, 0)).toBeCloseTo(50, 1);
    for (const cut of cuts) expect(cut).toMatchObject({ crease: 50, retreats: 1 });
  });
});

type MeshEdges = {
  edgeIndices: Uint32Array;
  edgeAssignments: Uint8Array;
  auxRuns?: Float32Array;
};
