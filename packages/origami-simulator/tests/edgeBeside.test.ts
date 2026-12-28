import { describe, expect, it } from 'vitest';
import { AUX_LINES_KEY, type AuxLine } from '../src/auxOverlay.js';
import { trianglesBesideEdges } from '../src/edgeBeside.js';
import { prepareFoldModel } from '../src/prepare.js';
import {
  EDGE_QUAD_VERTICES,
  MeshRenderer,
  meshTopologyFor,
  type MeshTopology,
  type RenderSettings,
} from '../src/webgl/meshRenderer.js';
import type { GlCore } from '../src/webgl/glCore.js';
import { cameraUniforms } from '../src/webgl/camera.js';
import { createGlStateMachine, type GlDraw } from '../src/testingGl.js';

// Each half of a ribbon is laid on the paper on its side by the vertex shader,
// which no test in Node can run. These hold what the shader is told.

const CAMERA = cameraUniforms({ yaw: 0, pitch: 0.6, zoom: 1 }, [0, 0, 0], 1.4, 32, 32);

/** A square of two triangles: its outline, a fold across it, and the same line as a facet. */
const TOPOLOGY: MeshTopology = {
  faceIndices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
  edgeIndices: Uint32Array.from([0, 1, 0, 2, 0, 2, 2, 3]),
  edgeAssignments: Uint8Array.from([0, 4, 1, 0]),
  textureDim: 2,
};
const BESIDE = Int32Array.from([2, -1, 3, 1, 3, 1, 0, -1]);

const SETTINGS: RenderSettings = {
  frontColor: [1, 1, 1],
  backColor: [1, 1, 1],
  mountainColor: [0, 0, 0],
  valleyColor: [0, 0, 0],
  borderColor: [0, 0, 0],
  lightDir: [0, 0, 1],
  background: [1, 1, 1],
  showFaces: true,
  showEdges: true,
  lighting: false,
  edgeWidthPx: 2,
  mountainWidthPx: 2,
  valleyWidthPx: 2,
  faceAlpha: 1,
};

function drawn(topology: MeshTopology) {
  const machine = createGlStateMachine({ width: 32, height: 32 });
  const texture = machine.gl.createTexture();
  const core = { gl: machine.gl, getTexture: () => texture, contextLost: false };
  const mesh = new MeshRenderer(core as unknown as GlCore, topology);
  mesh.render(CAMERA, SETTINGS, null);
  const draws = machine.events.flatMap((event) => (event.kind === 'draw' ? [event.draw] : []));
  const lines = draws.find((draw) => draw.call === 'drawArrays')!;
  const told = (name: string) =>
    Array.from({ length: lines.count }, (_, vertex) => read(lines, name, vertex));
  const unfreed = () =>
    (machine.calls.get('createBuffer') ?? 0) - (machine.calls.get('deleteBuffer') ?? 0);
  return { mesh, told, unfreed };
}

/** What one vertex of the line pass reads for `name`, or null where the mesh gives it nothing. */
function read({ program, attributes, vertexArray }: GlDraw, name: string, vertex: number) {
  const location = program.attributes.get(name);
  if (location === undefined || !vertexArray.enabled.has(location)) return null;
  const { data, size, stride, offset } = attributes.get(location)!;
  const at = (vertex * (stride || 4 * size) + offset) / 4;
  return data!.slice(at, at + size);
}

const times = <T>(count: number, value: T) => Array.from({ length: count }, () => value);

describe('the paper beside an edge', () => {
  it('goes with every corner of the edge’s ribbon', () => {
    const { told } = drawn({ ...TOPOLOGY, edgeBeside: BESIDE });
    const ribbon = 2 * EDGE_QUAD_VERTICES;
    // The facet has no ribbon, and the edge after it keeps its own paper.
    expect(told('a_b')).toEqual([[1], [2], [3]].flatMap((end) => times(ribbon, end)));
    expect(told('a_beside')).toEqual(
      [
        [3, 0, 0],
        [4, 2, 0],
        [1, 0, 0],
      ].flatMap((beside) => times(ribbon, beside))
    );
  });

  it('says of which edges the paper across draws the line too', () => {
    const edgeTwice = Uint8Array.from([0, 0, 1, 0]);
    const { told } = drawn({ ...TOPOLOGY, edgeBeside: BESIDE, edgeTwice });
    expect(told('a_beside').map((beside) => beside![2])).toEqual(
      [0, 1, 0].flatMap((twice) => times(2 * EDGE_QUAD_VERTICES, twice))
    );
  });

  it('gives the ribbon a half for each side, which meet on the edge', () => {
    const sides = (topology: MeshTopology, quad: number) => {
      const from = quad * EDGE_QUAD_VERTICES;
      return new Set(
        drawn(topology)
          .told('a_side')
          .slice(from, from + EDGE_QUAD_VERTICES)
          .flat()
      );
    };
    const beside = { ...TOPOLOGY, edgeBeside: BESIDE };
    expect(sides(beside, 0)).toEqual(new Set([1, 0]));
    expect(sides(beside, 1)).toEqual(new Set([0, -1]));
    expect(sides(TOPOLOGY, 0)).toEqual(new Set([1, -1]));
  });

  it('is left out by a mesh that does not give it', () => {
    const { told } = drawn(TOPOLOGY);
    expect(told('a_beside')).toEqual(times(3 * EDGE_QUAD_VERTICES, null));
  });

  it('is let go of with the mesh', () => {
    const { mesh, unfreed } = drawn({ ...TOPOLOGY, edgeBeside: BESIDE });
    mesh.dispose();
    expect(unfreed()).toBe(0);
  });
});

describe('the triangles an edge lies on', () => {
  /** A square folded along (0,0)-(1,1) into triangles 0, 1, 2 and 0, 2, 3, with these lines on it. */
  const squareWith = (...lines: AuxLine[]): MeshTopology =>
    meshTopologyFor(
      prepareFoldModel(
        {
          vertices_coords: [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
          edges_vertices: [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 0],
            [0, 2],
          ],
          edges_assignment: ['B', 'B', 'B', 'B', 'V'],
          faces_vertices: [
            [0, 1, 2],
            [0, 2, 3],
          ],
          [AUX_LINES_KEY]: lines,
        },
        { auxLines: true }
      )
    );

  it('are the ones it is a side of', () => {
    expect(trianglesBesideEdges(squareWith())).toEqual([[0], [0], [1], [1], [0, 1]]);
  });

  it('are, for each piece of a line drawn on across a fold, the one it is on', () => {
    const topology = squareWith([
      [0.9, 0.1],
      [0.1, 0.9],
    ]);
    const pieces = trianglesBesideEdges(topology).slice(5);
    expect(pieces).toEqual([...topology.edgeTriangles!].slice(5).map((triangle) => [triangle]));
    expect(pieces.flat().sort()).toEqual([0, 1]);
  });
});
