import { describe, expect, it } from 'vitest';
import { MeshRenderer, type MeshTopology, type RenderSettings } from '../src/webgl/meshRenderer.js';
import type { GlCore } from '../src/webgl/glCore.js';
import { cameraUniforms } from '../src/webgl/camera.js';
import { createGlRaster } from '../src/testingGlRaster.js';

// Every mesh on a context draws with one pair of programs. These hold that to
// what a pair of its own would give: the same picture whoever drew before, for
// as long as the mesh lives.

const SIZE = 32;
const CAMERA = cameraUniforms({ yaw: 0.4, pitch: -0.5, zoom: 1 }, [0, 0, 0], 1.4, SIZE, SIZE);

const POSITIONS = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
const TOPOLOGY: MeshTopology = {
  faceIndices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
  edgeIndices: Uint32Array.from([0, 1, 1, 2, 2, 3, 3, 0, 0, 2]),
  edgeAssignments: Uint8Array.from([0, 0, 0, 0, 3]),
  textureDim: 2,
};

const PLAIN: RenderSettings = {
  frontColor: [1, 1, 0.9],
  backColor: [0.9, 0.9, 1],
  mountainColor: [1, 0, 0],
  valleyColor: [0, 0, 1],
  borderColor: [0, 0, 0],
  lightDir: [0, 0, 1],
  background: [0.2, 0.2, 0.2],
  showFaces: true,
  showEdges: true,
  lighting: true,
  edgeWidthPx: 2,
  mountainWidthPx: 2,
  valleyWidthPx: 2,
  faceAlpha: 1,
};
const TRANSLUCENT_WITH_AUX: RenderSettings = {
  ...PLAIN,
  faceAlpha: 0.5,
  showAux: true,
  auxWidthPx: 1,
};

function context() {
  const raster = createGlRaster(
    { positions: POSITIONS, topology: TOPOLOGY },
    { width: SIZE, height: SIZE }
  );
  const texture = raster.gl.createTexture();
  const core = () =>
    ({ gl: raster.gl, getTexture: () => texture, contextLost: false }) as unknown as GlCore;
  const calls = (name: string) => raster.calls.get(name) ?? 0;
  return { raster, calls, core, mesh: (on = core()) => new MeshRenderer(on, TOPOLOGY) };
}

describe('the programs the meshes of one context share', () => {
  it('links them once, however many meshes the context holds', () => {
    const { calls, mesh } = context();
    mesh();
    mesh();
    mesh();
    expect(calls('linkProgram')).toBe(2);
  });

  it('draws a mesh as if no other had drawn before it', () => {
    const shared = context();
    const first = shared.mesh();
    const second = shared.mesh();
    first.setHighlightTriangles([1]);
    first.setEmphasisTriangles([0]);
    first.render(CAMERA, TRANSLUCENT_WITH_AUX, null, {
      tint: [1, 0, 0, 0.5],
      tintClip: { plane: [1, 0, 0, 0], tint: [0, 1, 0, 0.5] },
      highlight: true,
    });
    second.render(CAMERA, PLAIN, null);

    const alone = context();
    alone.mesh().render(CAMERA, PLAIN, null);
    expect(shared.raster.frame().color).toEqual(alone.raster.frame().color);
  });

  it('goes on drawing after another mesh is gone, and frees them with the last', () => {
    const { calls, mesh } = context();
    const first = mesh();
    const second = mesh();
    first.dispose();
    first.dispose();
    expect(() => second.render(CAMERA, PLAIN, null)).not.toThrow();
    expect(calls('deleteProgram')).toBe(0);
    second.dispose();
    expect(calls('deleteProgram')).toBe(2);
    expect(() => mesh().render(CAMERA, PLAIN, null)).not.toThrow();
    expect(calls('linkProgram')).toBe(4);
  });

  it('are others for simulated paper, freed with the last mesh of it', () => {
    const { calls, core, mesh } = context();
    const layered = mesh();
    const [first, second] = [0, 1].map(
      () => new MeshRenderer(core(), TOPOLOGY, { simulated: true })
    );
    expect(calls('linkProgram')).toBe(2 + 3);
    for (const each of [layered, first!, second!]) each.render(CAMERA, PLAIN, null);
    // One target to look at their frames with, whichever of them is drawn.
    expect(calls('createFramebuffer')).toBe(1);
    first!.dispose();
    expect(() => second!.render(CAMERA, PLAIN, null)).not.toThrow();
    expect(calls('deleteProgram') + calls('deleteFramebuffer')).toBe(0);
    second!.dispose();
    expect(calls('deleteProgram')).toBe(3);
    expect(calls('deleteFramebuffer')).toBe(1);
    expect(() => layered.render(CAMERA, PLAIN, null)).not.toThrow();
  });

  it('links them again on a context that was lost and restored', () => {
    const { calls, core, mesh } = context();
    const lost = core();
    const before = mesh(lost);
    Object.assign(lost, { contextLost: true });
    const after = mesh();
    expect(calls('linkProgram')).toBe(4);
    before.dispose();
    expect(() => after.render(CAMERA, PLAIN, null)).not.toThrow();
    // The next mesh joins the new pair, not the one that went with the loss.
    mesh();
    expect(calls('linkProgram')).toBe(4);
  });
});
