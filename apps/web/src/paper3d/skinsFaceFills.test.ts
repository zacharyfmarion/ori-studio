import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  cameraUniforms,
  type CameraUniforms,
  type MeshDrawOptions,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { folded3dMesh, type Folded3dMesh } from './folded3dMesh';
import { folded3dMeshPayload } from './folded3dWindow';
import { folded3dDrawPasses, FoldedMeshSource } from './foldedMeshSource';
import { skinsFaceCount, skinsTintRuns, tintedDrawPasses } from './skinsFaceFills';
import {
  resolveSpatialFaceClips,
  resolveSpatialFaceTints,
  type SpatialFaceFills,
  type SpatialFaceTint,
} from './spatialFaceFills';

/**
 * Per-face fills on the skins mesh, the fallback a state the material path
 * refuses draws (`implementation-plans/fold-3d-folds.md`, Phase 2, "Per-face
 * fills on the skins fallback"): the fills Fold's pane sets — other planes
 * dimmed after the first pick, a refusal's faces inked — split the skins'
 * draws at the faces they tint, and nothing else changes.
 *
 * WebGL2 does not exist in Node, so the worker's source is built over a GL
 * that records each draw it is asked for (`FoldedMeshSource.create` from the
 * very payload the runtime sends), and the frame is read as the index
 * stretches each draw paints and the tint it paints them with. Which face a
 * stretch draws is read back independently of the mesh's own record, from the
 * vertex each triangle starts at and the slot that owns it.
 */

const recorded = vi.hoisted(() => ({
  draws: [] as { settings: RenderSettings; options: MeshDrawOptions }[],
}));

vi.mock('@treemaker/origami-simulator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@treemaker/origami-simulator')>();
  const gl = {
    FRAMEBUFFER: 1,
    FRAMEBUFFER_BINDING: 2,
    DEPTH_BITS: 3,
    STENCIL_BITS: 4,
    bindFramebuffer: () => undefined,
    getParameter: (name: number) => (name === 3 ? 24 : name === 4 ? 8 : null),
  };
  class RecordingMeshRenderer {
    render(
      _camera: unknown,
      settings: RenderSettings,
      _target: unknown,
      options: MeshDrawOptions = {}
    ) {
      recorded.draws.push({ settings, options });
    }
    withDrawBatch(draw: (state: typeof gl) => void) {
      draw(gl);
    }
    dispose() {}
  }
  return {
    ...actual,
    GlCore: { create: () => ({ gl, createTexture: () => undefined, dispose: () => undefined }) },
    MeshRenderer: RecordingMeshRenderer,
  };
});

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__');
const NAMES = [
  'hinge_90',
  'strip_coupled',
  'pinwheel',
  'pinwheel_cyclic',
  'box_90',
  'spikes_small',
] as const;

function skinsOf(name: string): { model: OristudioCpFolded3dRenderModel; mesh: Folded3dMesh } {
  const model = JSON.parse(
    readFileSync(join(FIXTURES, `${name}.rendermodel.json`), 'utf8')
  ) as OristudioCpFolded3dRenderModel;
  // Built as Fold's pane builds its fallback: with its runs.
  const built = folded3dMesh(model, null, { faceRuns: true });
  if (built.kind !== 'mesh') throw new Error(`${name}: no mesh`);
  return { model, mesh: built.mesh };
}

/** The face each index of the buffer draws, read from the slot owning its triangle's first vertex. */
function facePerIndex(mesh: Folded3dMesh): Int32Array {
  const { faceIndices } = mesh.topology;
  const { vertexStart, face } = mesh.slots;
  const out = new Int32Array(faceIndices.length);
  for (let at = 0; at < faceIndices.length; at += 3) {
    const vertex = faceIndices[at]!;
    let lo = 0;
    let hi = mesh.slots.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (vertexStart[mid]! <= vertex) lo = mid;
      else hi = mid - 1;
    }
    out.fill(face[lo]!, at, at + 3);
  }
  return out;
}

const OPAQUE: RenderSettings = {
  frontColor: [1, 1, 1],
  backColor: [0.9, 0.9, 0.9],
  mountainColor: [1, 0, 0],
  valleyColor: [0, 0, 1],
  borderColor: [0, 0, 0],
  lightDir: [0, 0, 1],
  background: [0, 0, 0],
  showFaces: true,
  showEdges: true,
  lighting: true,
  edgeWidthPx: 1,
  mountainWidthPx: 1,
  valleyWidthPx: 1,
  faceAlpha: 1,
};
const TRANSLUCENT: RenderSettings = { ...OPAQUE, faceAlpha: 0.5 };

/** Views from above, below and the side, so every plane shows each of its skins. */
const VIEWS = [
  { yaw: 0.3, pitch: -0.6, zoom: 1 },
  { yaw: 0.3, pitch: 2.6, zoom: 1 },
  { yaw: 2.1, pitch: -1.9, zoom: 1 },
  { yaw: -1.2, pitch: 0.4, zoom: 1 },
];

/** Every face the mesh draws split in two fills: a dim over most, refused ink over a few, laid over the dim. */
function fillsFor(faces: number): SpatialFaceFills {
  const all = Array.from({ length: faces }, (_, f) => f);
  return [
    { faces: all.filter((f) => f % 3 !== 0), color: [0.1, 0.1, 0.1], mix: 0.18 },
    { faces: all.filter((f) => f % 4 === 1), color: [0.86, 0.33, 0.36], mix: 0.32 },
  ];
}

interface Painted {
  /** Each index painted, in draw order, with the tint it was painted with. */
  indices: { index: number; tint: SpatialFaceTint | undefined; alpha: number }[];
  /** Each crease draw: its range, and how many faces had been painted before it. */
  creases: { range: MeshDrawOptions['edgeRange']; after: number }[];
  clears: number[];
}

/** What a frame asked for, draw by draw (see the module notes). */
function paintedBy(draws: typeof recorded.draws): Painted {
  const painted: Painted = { indices: [], creases: [], clears: [] };
  draws.forEach(({ settings, options }, at) => {
    if (options.clear ?? true) painted.clears.push(at);
    if (settings.showFaces) {
      const { start, count } = options.faceRange ?? { start: 0, count: 0 };
      for (let i = start; i < start + count; i += 1)
        painted.indices.push({ index: i, tint: options.tint, alpha: settings.faceAlpha });
    }
    if (settings.showEdges && (options.edgeRange?.count ?? 1) > 0) {
      painted.creases.push({ range: options.edgeRange, after: painted.indices.length });
    }
  });
  return painted;
}

function frameOf(source: FoldedMeshSource, camera: CameraUniforms, settings: RenderSettings) {
  recorded.draws.length = 0;
  source.render(camera, settings);
  return [...recorded.draws];
}

describe('the skins mesh’s faces per run of indices', () => {
  for (const name of NAMES) {
    it(`names the face every index of ${name} draws, each index once`, () => {
      const { mesh } = skinsOf(name);
      const runs = mesh.faceRuns!;
      expect(runs.start).toHaveLength(runs.face.length + 1);
      expect(runs.start[0]).toBe(0);
      expect(runs.start[runs.face.length]).toBe(mesh.topology.faceIndices.length);
      const want = facePerIndex(mesh);
      for (let run = 0; run < runs.face.length; run += 1) {
        expect(runs.start[run + 1]!).toBeGreaterThan(runs.start[run]!);
        // Merged with the run before it when that drew the same face.
        if (run > 0) expect(runs.face[run]).not.toBe(runs.face[run - 1]);
        for (let i = runs.start[run]!; i < runs.start[run + 1]!; i += 1)
          expect(want[i]).toBe(runs.face[run]);
      }
    });
  }

  it('goes to the worker with a skins mesh, and never with a spatial one', () => {
    const { mesh } = skinsOf('box_90');
    const { payload, transferables } = folded3dMeshPayload(mesh);
    expect([...new Uint32Array(payload.faceRuns!.start)]).toEqual([...mesh.faceRuns!.start]);
    expect([...new Int32Array(payload.faceRuns!.face)]).toEqual([...mesh.faceRuns!.face]);
    expect(transferables).toContain(payload.faceRuns!.start);
    expect(payload.faceRuns!.start).not.toBe(mesh.faceRuns!.start.buffer);
    const spatial = {
      ...mesh,
      spatial: { planes: [], ranges: [], triangleFaces: [], edgeFaces: [] },
    };
    expect(folded3dMeshPayload(spatial).payload.faceRuns).toBeUndefined();
  });

  for (const name of NAMES) {
    it(`are recorded only when asked for, and change nothing else on ${name}`, () => {
      const { model, mesh } = skinsOf(name);
      // Edit's window, Pose and the Diagram's capture never tint: they build and send no runs.
      const built = folded3dMesh(model);
      if (built.kind !== 'mesh') throw new Error(`${name}: no mesh`);
      const plain = built.mesh;
      expect(plain.faceRuns).toBeUndefined();
      const { payload, transferables } = folded3dMeshPayload(plain);
      expect(payload.faceRuns).toBeUndefined();
      expect(transferables).toHaveLength(folded3dMeshPayload(mesh).transferables.length - 2);
      const { faceRuns, ...rest } = mesh;
      expect(faceRuns).toBeDefined();
      expect(plain).toEqual(rest);
    });
  }
});

describe('fills on the skins fallback', () => {
  it('splits nothing and asks for no tint with no fills, or none on a face drawn', () => {
    const { mesh } = skinsOf('box_90');
    const { payload } = folded3dMeshPayload(mesh);
    const passes = folded3dDrawPasses(
      payload,
      OPAQUE,
      cameraUniforms(VIEWS[0]!, [0, 0, 0], mesh.radius, 64, 64)
    );
    expect(tintedDrawPasses(passes, null)).toBe(passes);
    expect(skinsTintRuns(mesh.faceRuns, null)).toBeNull();
    expect(skinsTintRuns(mesh.faceRuns, [])).toBeNull();
    expect(
      skinsTintRuns(mesh.faceRuns, [{ faces: [10_000], color: [1, 0, 0], mix: 0.5 }])
    ).toBeNull();
    expect(skinsTintRuns(mesh.faceRuns, [{ faces: [0], color: [1, 0, 0], mix: 0 }])).toBeNull();
  });

  for (const name of NAMES) {
    it(`draws the frame it drew without fills, each face tinted as the material mesh would be, on ${name}`, () => {
      const { mesh } = skinsOf(name);
      const { payload } = folded3dMeshPayload(mesh);
      const source = FoldedMeshSource.create({} as OffscreenCanvas, payload);
      if (!source) throw new Error('no source');
      const faces = skinsFaceCount(mesh.slots.face);
      const fills = fillsFor(faces);
      const tints = resolveSpatialFaceTints(fills, faces)!;
      const want = facePerIndex(mesh);
      for (const settings of [OPAQUE, TRANSLUCENT]) {
        for (const view of VIEWS) {
          const camera = cameraUniforms(view, [0, 0, 0], mesh.radius, 64, 64);
          source.setFaceFills(null);
          const plainDraws = frameOf(source, camera, settings);
          const plain = paintedBy(plainDraws);
          // No fills draws exactly the passes the mesh always drew, and no tint.
          expect(plainDraws).toHaveLength(folded3dDrawPasses(payload, settings, camera).length);
          expect(plainDraws.every((draw) => draw.options.tint === undefined)).toBe(true);

          source.setFaceFills(fills);
          const tinted = paintedBy(frameOf(source, camera, settings));
          // The same paper in the same order, at the same alpha.
          expect(tinted.indices.map((p) => [p.index, p.alpha])).toEqual(
            plain.indices.map((p) => [p.index, p.alpha])
          );
          // Each index painted with its own face's composite tint, and no other.
          for (const { index, tint } of tinted.indices) expect(tint).toEqual(tints[want[index]!]);
          // The same creases, each after the same paper; the frame cleared once, first.
          expect(tinted.creases).toEqual(plain.creases);
          expect(tinted.clears).toEqual([0]);
          expect(plain.clears).toEqual([0]);
        }
      }
      // Something was tinted, and the frame only split where it was.
      source.setFaceFills(fills);
      const camera = cameraUniforms(VIEWS[0]!, [0, 0, 0], mesh.radius, 64, 64);
      const draws = frameOf(source, camera, OPAQUE);
      expect(draws.some((draw) => draw.options.tint)).toBe(true);
      source.setFaceFills(null);
      expect(frameOf(source, camera, OPAQUE).length).toBeLessThan(draws.length);
    });
  }

  it('cuts a fold’s moving faces at its line, as the material mesh does: their draws carry the clip, the rest none', () => {
    const { model, mesh } = skinsOf('box_90');
    const { payload } = folded3dMeshPayload(mesh);
    const source = FoldedMeshSource.create({} as OffscreenCanvas, payload)!;
    const want = facePerIndex(mesh);
    const camera = cameraUniforms(VIEWS[0]!, [0, 0, 0], mesh.radius, 64, 64);
    const shown = [
      ...new Set(
        paintedBy(frameOf(source, camera, OPAQUE)).indices.map(({ index }) => want[index]!)
      ),
    ];
    const moving = shown.slice(0, 2);
    expect(moving.length).toBe(2);
    const fills: SpatialFaceFills = [
      {
        faces: Array.from({ length: model.face_count }, (_, f) => f),
        color: [0.2, 0.2, 0.2],
        mix: 0.18,
      },
      { faces: moving, color: [0.33, 0.69, 0.64], mix: 0.3, clip: [0, 0, 1, 0] },
    ];
    const clips = resolveSpatialFaceClips(fills, skinsFaceCount(mesh.slots.face))!;
    source.setFaceFills(fills);
    const draws = frameOf(source, camera, OPAQUE);
    const clipOf = new Map<number, MeshDrawOptions['tintClip']>();
    for (const { settings, options } of draws) {
      if (!settings.showFaces) continue;
      const { start, count } = options.faceRange ?? { start: 0, count: 0 };
      for (let i = start; i < start + count; i += 1) clipOf.set(i, options.tintClip);
    }
    for (const [index, clip] of clipOf) expect(clip).toEqual(clips[want[index]!]);
    expect(
      [...clipOf]
        .filter(([, clip]) => clip)
        .map(([index]) => want[index]!)
        .every((face) => moving.includes(face))
    ).toBe(true);
    expect([...clipOf.values()].some(Boolean)).toBe(true);
  });

  it('leaves a wireframe as it was, since it paints no paper', () => {
    const { mesh } = skinsOf('box_90');
    const source = FoldedMeshSource.create(
      {} as OffscreenCanvas,
      folded3dMeshPayload(mesh).payload
    )!;
    const camera = cameraUniforms(VIEWS[0]!, [0, 0, 0], mesh.radius, 64, 64);
    const wireframe = { ...OPAQUE, showFaces: false };
    const plain = frameOf(source, camera, wireframe);
    source.setFaceFills(fillsFor(skinsFaceCount(mesh.slots.face)));
    const filled = frameOf(source, camera, wireframe);
    expect(filled.map((draw) => draw.options)).toEqual(plain.map((draw) => draw.options));
  });

  it('dims the paper of other planes, and inks a refusal’s faces over it, as Fold’s pane sets them', () => {
    const { model, mesh } = skinsOf('box_90');
    const { payload } = folded3dMeshPayload(mesh);
    const source = FoldedMeshSource.create({} as OffscreenCanvas, payload)!;
    const planeOf = (face: number) => model.face_attr[face * 4]!;
    const others = Array.from({ length: model.face_count }, (_, f) => f).filter(
      (f) => planeOf(f) !== 0
    );
    expect(others.length).toBeGreaterThan(0);
    const want = facePerIndex(mesh);
    const camera = cameraUniforms(VIEWS[0]!, [0, 0, 0], mesh.radius, 64, 64);
    // A face of another plane the frame shows: the refusal names it.
    const shown = paintedBy(frameOf(source, camera, OPAQUE)).indices.map(
      ({ index }) => want[index]!
    );
    const refused = [shown.find((face) => planeOf(face) !== 0)!];
    expect(refused[0]).toBeDefined();
    source.setFaceFills([
      { faces: others, color: [0.2, 0.2, 0.2], mix: 0.18 },
      { faces: refused, color: [0.86, 0.33, 0.36], mix: 0.32 },
    ]);
    const painted = paintedBy(frameOf(source, camera, OPAQUE));
    const seen = new Set<string>();
    for (const { index, tint } of painted.indices) {
      const face = want[index]!;
      const kind = face === refused[0] ? 'refused' : planeOf(face) !== 0 ? 'dimmed' : 'plain';
      seen.add(kind);
      if (kind === 'plain') expect(tint).toBeUndefined();
      else if (kind === 'dimmed')
        [0.2, 0.2, 0.2, 0.18].forEach((value, i) => expect(tint![i]).toBeCloseTo(value, 12));
      // The refused ink over the dim: one mix toward their composite.
      else expect(tint![3]).toBeCloseTo(1 - (1 - 0.18) * (1 - 0.32), 12);
    }
    expect(seen).toEqual(new Set(['plain', 'dimmed', 'refused']));
  });
});
