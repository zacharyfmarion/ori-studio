import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cameraUniforms, type CameraUniforms } from '@treemaker/origami-simulator';
import {
  FOLDED_3D_CELL_ATTR_STRIDE,
  FOLDED_3D_CELL_UNDETERMINED,
  type OristudioCpFolded3dRenderModel,
} from '../../engine/oristudioCpTypes';
import { folded3dMesh, type Folded3dMesh } from '../../paper3d/folded3dMesh';
import { folded3dDrawPasses } from '../../paper3d/foldedMeshSource';
import type { StartFigureSurface } from './startFigureAsset';
import { startFigureSurface } from './startFigureSurface';

/** Kernel answers, shared with the folded figure's own tests. */
function fixture(name: string): OristudioCpFolded3dRenderModel {
  // Vitest's root is `apps/web`.
  const file = resolve(process.cwd(), 'src/paper3d/__fixtures__', `${name}.rendermodel.json`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

function meshOf(model: OristudioCpFolded3dRenderModel): Folded3dMesh {
  const built = folded3dMesh(model);
  if (built.kind !== 'mesh') throw new Error('the fixture should be drawable');
  return built.mesh;
}

/** The same fold with one stack of paper the kernel could not order. */
function withUndecidedCell(model: OristudioCpFolded3dRenderModel): OristudioCpFolded3dRenderModel {
  const cell_attr = [...model.cell_attr];
  cell_attr[5] = FOLDED_3D_CELL_UNDETERMINED;
  expect(cell_attr.length).toBeGreaterThan(FOLDED_3D_CELL_ATTR_STRIDE);
  return { ...model, cell_attr };
}

const MODELS: ReadonlyArray<readonly [string, OristudioCpFolded3dRenderModel]> = [
  ...['hinge_90', 'strip_coupled', 'pinwheel', 'pinwheel_cyclic', 'box_90', 'spikes_small'].map(
    (name) => [name, fixture(name)] as const
  ),
  ['pinwheel with an undecided cell', withUndecidedCell(fixture('pinwheel'))],
];

/** Views from every side, none of them edge-on to a fixture's paper. */
const CAMERAS: CameraUniforms[] = [0.3, 1.3, 2.3, 3.3, 4.3, 5.3].flatMap((yaw) =>
  [-2.6, -1.1, 0.4, 1.9].map((pitch) =>
    cameraUniforms({ yaw, pitch, zoom: 1 }, [0, 0, 0], 1, 100, 100)
  )
);

type Point = [number, number, number];

/** One pass of a drawing: its triangles, then the creases drawn over them. */
interface Pass {
  triangles: Point[][];
  creases: Point[][];
}

/** What one view draws, as the points themselves, so two index buffers can be compared. */
function drawn(
  positions: ArrayLike<number>,
  faceIndices: ArrayLike<number>,
  edgeIndices: ArrayLike<number>,
  parts: Pick<Folded3dMesh, 'skins' | 'translucent' | 'undetermined'>,
  camera: CameraUniforms
): Pass[] {
  const passes = folded3dDrawPasses(
    { ...parts, undeterminedFaceAlpha: 0.5 },
    { showFaces: true, showEdges: true, faceAlpha: 1 },
    camera
  );
  /** Items `start` to `start + count` of an index buffer, each of `corners` points. */
  const points = (
    indices: ArrayLike<number>,
    corners: number,
    { start, count }: { start: number; count: number }
  ): Point[][] =>
    Array.from({ length: count }, (_, item) =>
      Array.from({ length: corners }, (__, corner) => {
        const vertex = indices[(start + item) * corners + corner]!;
        return [
          positions[vertex * 3]!,
          positions[vertex * 3 + 1]!,
          positions[vertex * 3 + 2]!,
        ] as Point;
      })
    );
  return passes.map(({ faceRange, edgeRange }) => {
    // A pass counts its faces in indices and its creases in creases.
    const { start, count } = faceRange ?? { start: 0, count: 0 };
    return {
      triangles: points(faceIndices, 3, { start: start / 3, count: count / 3 }),
      creases: points(edgeIndices, 2, edgeRange ?? { start: 0, count: 0 }),
    };
  });
}

const NOTHING = { faceIndexStart: 0, faceIndexCount: 0, edgeStart: 0, edgeCount: 0 };

const drawnSurface = (surface: StartFigureSurface, camera: CameraUniforms) =>
  drawn(
    surface.positions,
    surface.faceIndices,
    surface.edgeIndices,
    { skins: surface.skins, translucent: NOTHING, undetermined: surface.undetermined },
    camera
  );

const drawnMesh = (mesh: Folded3dMesh, camera: CameraUniforms) =>
  drawn(mesh.positions, mesh.topology.faceIndices, mesh.topology.edgeIndices, mesh, camera);

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** How far apart two triangles or two creases are, point for point. */
const mostApart = (a: readonly Point[], b: readonly Point[]) =>
  Math.max(...a.map((point, index) => apart(point, b[index]!)));

describe('startFigureSurface', () => {
  it.each(MODELS)('%s: draws what the folded figure does, from every side', (_name, model) => {
    const mesh = meshOf(model);
    const surface = startFigureSurface(model);
    const same = (a: readonly Point[], b: readonly Point[]) => mostApart(a, b) < 1e-4 * mesh.radius;
    for (const camera of CAMERAS) {
      const before = drawnMesh(mesh, camera);
      const after = drawnSurface(surface, camera);

      const paper = before.flatMap((pass) => pass.triangles);
      const kept = after.flatMap((pass) => pass.triangles);
      expect(paper.length).toBeGreaterThan(0);
      expect(kept).toHaveLength(paper.length);
      expect(paper.every((triangle, index) => same(triangle, kept[index]!))).toBe(true);

      // Every crease too, in the same order. The surface may draw others between them.
      const creases = after.flatMap((pass) => pass.creases);
      let at = 0;
      for (const crease of before.flatMap((pass) => pass.creases)) {
        while (at < creases.length && !same(crease, creases[at]!)) at += 1;
        expect(at, 'a crease is missing').toBeLessThan(creases.length);
        at += 1;
      }
    }
  });

  it.each(MODELS)('%s: holds nothing it does not draw', (_name, model) => {
    const surface = startFigureSurface(model);
    const { positions, faceIndices, edgeIndices, edgeAssignments, skins, undetermined } = surface;
    const total = (count: (run: typeof undetermined) => number) =>
      [...skins, undetermined].reduce((sum, run) => sum + count(run), 0);
    expect(faceIndices).toHaveLength(total((run) => run.faceIndexCount));
    expect(edgeIndices).toHaveLength(edgeAssignments.length * 2);
    // A fold's own creases are drawn through its groups, after the skin's.
    const hinges = new Map(
      skins.flatMap((skin) => skin.hingeGroups).map((group) => [group.edgeStart, group.edgeCount])
    );
    expect(edgeAssignments).toHaveLength(
      total((run) => run.edgeCount) + [...hinges.values()].reduce((sum, count) => sum + count, 0)
    );
    const used = new Set([...faceIndices, ...edgeIndices]);
    expect([...used].sort((a, b) => a - b)).toEqual(
      Array.from({ length: positions.length / 3 }, (_, vertex) => vertex)
    );
  });

  it('leaves out the layers folded inside', () => {
    // Four arms folded over a square: up to three layers deep, and all of it on one plane.
    const mesh = meshOf(fixture('pinwheel'));
    const surface = startFigureSurface(fixture('pinwheel'));
    expect(surface.positions.length).toBeLessThan(mesh.positions.length);
  });

  it('draws a fold over the paper that ends at it, from every side', () => {
    // A strip folded to a right angle. Seen from outside the bend, the nearer half hides the
    // other and ends at the fold. A line drawn only with the half behind would be under it.
    const surface = startFigureSurface(fixture('strip_coupled'));
    const fold = surface.skins.flatMap((skin) => skin.hingeGroups)[0]!;
    const ends = [0, 1].map((end) => {
      const vertex = surface.edgeIndices[fold.edgeStart * 2 + end]!;
      return surface.positions.slice(vertex * 3, vertex * 3 + 3) as Point;
    });
    const touches = (shape: readonly Point[]) =>
      ends.every((end) => shape.some((point) => apart(point, end) < 1e-4));
    /** The last pass that draws something along the fold. */
    const last = (passes: Pass[], what: keyof Pass) =>
      passes.map((pass) => pass[what].some(touches)).lastIndexOf(true);

    for (const camera of CAMERAS) {
      const passes = drawnSurface(surface, camera);
      expect(last(passes, 'triangles')).toBeGreaterThanOrEqual(0);
      expect(last(passes, 'creases')).toBeGreaterThanOrEqual(last(passes, 'triangles'));
    }
  });
});
