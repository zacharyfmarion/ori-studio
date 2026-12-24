import { describe, expect, it } from 'vitest';
import type { Point3, SpatialPlane } from '@oristudio/layer-spread';
import {
  cameraUniforms,
  type MeshDrawOptions,
  type MeshRenderer,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import type { SpatialMeshOrder } from './folded3dMaterial';
import { prepareSpatialDrawPlan } from './spatialDrawPlan';
import { linesDrawnTwice, nearerInkOwner, type SpatialLines } from './spatialHingeInk';
import { prepareSpatialInkPlan } from './spatialInkPlan';
import { renderSpatialMesh } from './spatialMeshRenderer';

// The fold runs from (0, 0, 0) to (0, 1, 0). What is round it, its two panels
// and the eye, is so many degrees from the table on its right.

const round = (degrees: number, y: number): Point3 => {
  const turn = (degrees * Math.PI) / 180;
  return [Math.cos(turn), y, Math.sin(turn)];
};

/** The fold, as each of its panels has it, then a line on the panel over them. */
const ENDS = Uint32Array.from([0, 1, 1, 0, 0, 2]);

const linesOf = (one: number, other: number): SpatialLines => ({
  positions: Float32Array.from(
    ([[0, 0, 0], [0, 1, 0], round(one, 0.4), round(other, 0.7)] as Point3[]).flatMap((place) => [
      ...place,
      0,
    ])
  ),
  ends: ENDS,
  beside: Int32Array.from([2, 3, 3, 2, 1, -1]),
});

const triangle = (faces: number[], orders: [number, number][], normal: Point3): SpatialPlane => ({
  faces,
  groups: faces,
  orders,
  normal,
  origin: [0, 0, 0],
  witnesses: [],
});

/** Three panels a triangle each: 0 on the table, 1 on top of it, and 2, folded to 0 along the fold and turned to `angle`. */
function sandwich(angle: number): SpatialMeshOrder {
  const [x, , z] = round(angle, 0);
  return {
    planes: [triangle([0, 1], [[0, 1]], [0, 0, 1]), triangle([2], [], [-z, 0, x])],
    ranges: [0, 1, 2].map((face) => ({
      faceIndexStart: 3 * face,
      faceIndexCount: 3,
      edgeStart: 0,
      edgeCount: 0,
    })),
    triangleFaces: [0, 1, 2],
    edgeFaces: [0, 2, 1],
  };
}

describe('the panel a fold is the edge of', () => {
  const group = prepareSpatialInkPlan(sandwich(90), prepareSpatialDrawPlan(sandwich(90)), ENDS)[0]!;
  const edgeOf = (one: number, other: number, eye: number) => {
    const [x, , z] = round(eye, 0);
    const nearer = nearerInkOwner(group, linesOf(one, other), [5 * x, 0.5, 5 * z]);
    return nearer && ['one', 'other'][group.owners.indexOf(nearer)];
  };

  it('is neither where they are seen on either side of it', () => {
    expect(edgeOf(0, 180, 90)).toBeNull();
    expect(edgeOf(0, 100, 90)).toBeNull();
    expect(edgeOf(0, 100, -90)).toBeNull();
  });

  it('is the nearer where they are seen on one side of it', () => {
    expect(edgeOf(0, 60, 90)).toBe('other');
    expect(edgeOf(60, 0, 90)).toBe('one');
    expect(edgeOf(0, 60, -90)).toBe('one');
    expect(edgeOf(180, 120, 90)).toBe('other');
  });

  it('is not asked of a line on one panel', () => {
    const line = { ...group, owners: [group.owners[0]!] };
    expect(nearerInkOwner(line, linesOf(0, 60), [0, 0.5, 5])).toBeNull();
  });
});

describe('the lines that are drawn twice', () => {
  const twice = (order: SpatialMeshOrder, ends: Uint32Array) =>
    Array.from(
      linesDrawnTwice(prepareSpatialInkPlan(order, prepareSpatialDrawPlan(order), ends), ends)
    );

  it('are those two panels of one plane share', () => {
    const order = { ...sandwich(180), edgeFaces: [0, 1, 1] };
    expect(twice(order, ENDS)).toEqual([1, 1, 0]);
  });

  it('are not the folds between two planes, which are drawn once', () => {
    expect(twice(sandwich(60), ENDS)).toEqual([0, 0, 0]);
  });
});

describe('a fold with paper inside it', () => {
  /** The panels that hide each line in turn, the flap at `angle`, seen from straight above. */
  function hidden(angle: number, lines: SpatialLines | null): number[][] {
    const order = sandwich(angle);
    const plan = prepareSpatialDrawPlan(order);
    const ink = prepareSpatialInkPlan(order, plan, ENDS);
    const camera = cameraUniforms({ yaw: 0, pitch: Math.PI / 2, zoom: 1 }, [0, 0, 0], 2, 64, 64);
    const by: number[][] = [];
    let masked: number[] = [];
    const gl = new Proxy({} as Record<string, unknown>, {
      get: (_, key) => (key === 'clear' ? () => (masked = []) : () => undefined),
    }) as unknown as WebGL2RenderingContext;
    const mesh = {
      withDrawBatch: (draw: (state: WebGL2RenderingContext) => void) => draw(gl),
      render: (_camera: unknown, used: RenderSettings, _: unknown, options?: MeshDrawOptions) => {
        if (used.showEdges && options?.edgeRange) by.push([...masked]);
        if (used.showFaces && options?.faceRange) masked.push(options.faceRange.start / 3);
      },
    } as unknown as MeshRenderer;
    const settings = { showFaces: true, showEdges: true } as RenderSettings;
    renderSpatialMesh(mesh, order, plan, ink, camera, settings, null, null, null, null, lines);
    return by;
  }

  it('shows wherever its nearer panel does, on a mesh that knows where its lines run', () => {
    expect(hidden(60, linesOf(0, 60))[0]).toEqual([]);
  });

  it('is hidden by it where the flap lies away from it, and on every other mesh', () => {
    expect(hidden(150, linesOf(0, 150))[0]).toEqual([1]);
    expect(hidden(60, null)[0]).toEqual([1]);
  });

  it('hides no line but itself', () => {
    expect(hidden(150, linesOf(0, 150))[1]).toEqual([]);
    expect(hidden(60, linesOf(0, 60))[1]).toEqual([]);
  });
});
