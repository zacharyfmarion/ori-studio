/**
 * Spatial frames drawn by the real `MeshRenderer` on a WebGL2 state machine
 * with a rasteriser (`@treemaker/origami-simulator/testing`), for tests: what
 * a frame's GL state draws, where `spatialFrameEmulator.testSupport.ts` stands
 * in for the renderer and draws what its draws mean.
 *
 * A session is one mesh on one context, frame after frame, as
 * `FoldedMeshSource` draws them. With `batched: false` it draws every render
 * of a frame on its own, each setting its full state and putting it back, as a
 * render outside a draw batch does: the reference a batch's state copy is
 * held to.
 */
import {
  MeshRenderer,
  type CameraUniforms,
  type GlCore,
  type MeshTopology,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import {
  createGlRaster,
  createGlStateMachine,
  describeGlEvent,
  type GlRaster,
  type GlRasterFrame,
  type GlState,
  type GlStateMachine,
} from '@treemaker/origami-simulator/testing';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { prepareSpatialMaterial, spatialRestMesh, type SpatialMeshOrder } from './folded3dMaterial';
import { modelRadius } from './folded3dModelReader';
import { spatialDrawLayout } from './spatialDrawLayout';
import { prepareSpatialDrawPlan, type SpatialDrawPlane } from './spatialDrawPlan';
import type { SpatialFaceClipTint, SpatialFaceTint } from './spatialFaceFills';
import { precreasedStacks } from './spatialFrameEmulator.testSupport';
import { prepareSpatialInkPlan, type SpatialInkGroup } from './spatialInkPlan';
import { spatialMaskCopy } from './spatialMaskCopy';
import { renderSpatialMesh } from './spatialMeshRenderer';

/** A fixture's mesh and its plans, as `FoldedMeshSource.create` makes them. */
export interface SpatialFixture {
  name: string;
  /** Vertex positions at rest, xyz. */
  positions: ArrayLike<number>;
  /** The mesh laid out (`spatialDrawLayout`), without its mask copy. */
  topology: MeshTopology;
  order: SpatialMeshOrder;
  plan: SpatialDrawPlane[];
  ink: SpatialInkGroup[];
  radius: number;
}

function planned(
  name: string,
  positions: ArrayLike<number>,
  order: SpatialMeshOrder,
  topology: MeshTopology,
  radius: number
): SpatialFixture {
  const laid = spatialDrawLayout(order, topology.faceIndices);
  const plan = prepareSpatialDrawPlan(laid.order);
  const ink = prepareSpatialInkPlan(laid.order, plan, topology.edgeIndices);
  return {
    name,
    positions,
    topology: { ...topology, faceIndices: laid.faceIndices },
    order: laid.order,
    plan,
    ink,
    radius,
  };
}

/** A {@link precreasedStacks} mesh as a fixture, its creases all borders. */
export function stacksFixture(
  name: string,
  ...args: Parameters<typeof precreasedStacks>
): SpatialFixture {
  const { order, mesh } = precreasedStacks(...args);
  const creases = mesh.edgeIndices.length / 2;
  return planned(
    name,
    mesh.positions,
    order,
    {
      faceIndices: mesh.faceIndices,
      edgeIndices: mesh.edgeIndices,
      edgeAssignments: new Uint8Array(creases),
      auxEnds: new Uint8Array(creases),
      textureDim: Math.ceil(Math.sqrt(mesh.positions.length / 3)),
    },
    4
  );
}

/** A material fixture (`__fixtures__/material/<name>.rendermodel.json`) at rest. */
export async function materialFixture(name: string): Promise<SpatialFixture> {
  const model = (await import(`./__fixtures__/material/${name}.rendermodel.json`))
    .default as OristudioCpFolded3dRenderModel;
  const rest = spatialRestMesh(model, prepareSpatialMaterial(model));
  return planned(name, rest.positions, rest.spatial!, rest.topology, modelRadius(model));
}

export interface SpatialGlFrame {
  /** What the frame shows, pixel centre by pixel centre: a copy; null without a rasteriser. */
  frame: GlRasterFrame | null;
  /** Every draw and clear of the frame, as what it reads (`describeGlEvent`). */
  events: string[];
  /** The frame's WebGL calls, by name. */
  calls: Map<string, number>;
  /** The whole state just before the frame's draw batch opened, and just after it closed; null unbatched. */
  before: GlState | null;
  after: GlState | null;
}

export interface SpatialGlSessionOptions {
  /** One draw batch a frame, as shipped (the default), or every render on its own. */
  batched?: boolean;
  /** The mesh built with its mask copy, as `FoldedMeshSource.create` builds it (the default). */
  maskCopy?: boolean;
  /** Rasterise (the default), or only keep the state. */
  raster?: boolean;
  /** Called after each render with the context itself: a test's way to reach it behind a batch's back. */
  afterRender?: (gl: WebGL2RenderingContext) => void;
}

export interface SpatialGlSession {
  readonly machine: GlStateMachine;
  draw(
    camera: CameraUniforms,
    settings: RenderSettings,
    tints?: readonly (SpatialFaceTint | undefined)[] | null,
    clips?: readonly (SpatialFaceClipTint | undefined)[] | null
  ): SpatialGlFrame;
}

/** One mesh of `fixture` on a fresh context of `size`, as GlCore leaves one. See the module comment. */
export function spatialGlSession(
  fixture: SpatialFixture,
  size: { width: number; height: number },
  options: SpatialGlSessionOptions = {}
): SpatialGlSession {
  const { batched = true, raster = true } = options;
  const copy =
    (options.maskCopy ?? true)
      ? spatialMaskCopy(fixture.topology.faceIndices, fixture.plan, fixture.ink)
      : null;
  const topology: MeshTopology = copy?.indices.length
    ? { ...fixture.topology, maskIndices: copy.indices }
    : fixture.topology;
  const faceOf = new Int32Array(topology.faceIndices.length / 3);
  fixture.order.ranges.forEach((range, face) => {
    for (let k = 0; k < range.faceIndexCount / 3; k += 1)
      faceOf[range.faceIndexStart / 3 + k] = face;
  });
  const machine: GlStateMachine | GlRaster = raster
    ? createGlRaster(
        { positions: fixture.positions, topology, faceLabel: (t) => `f${faceOf[t]}` },
        size
      )
    : createGlStateMachine(size);
  const gl = machine.gl;
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  const textures = new Map(
    ['u_lastPosition', 'u_originalPosition', 'u_lastVelocity'].map((name) => [
      name,
      gl.createTexture(),
    ])
  );
  const core = { gl, getTexture: (name: string) => textures.get(name) } as unknown as GlCore;
  const mesh = new MeshRenderer(core, topology, { sheet: 1, perspectiveDepth: true });
  let before: GlState | null = null;
  let after: GlState | null = null;
  const openBatch = mesh.withDrawBatch.bind(mesh);
  mesh.withDrawBatch = batched
    ? (draw) => {
        before = machine.state();
        openBatch(draw);
        after = machine.state();
      }
    : (draw) => draw(gl);
  const render = mesh.render.bind(mesh);
  if (options.afterRender) {
    const afterRender = options.afterRender;
    mesh.render = (...args) => {
      render(...args);
      afterRender(gl);
    };
  }
  return {
    machine,
    draw(camera, settings, tints = null, clips = null) {
      const firstEvent = machine.events.length;
      const callsBefore = new Map(machine.calls);
      before = after = null;
      renderSpatialMesh(
        mesh,
        fixture.order,
        fixture.plan,
        fixture.ink,
        camera,
        settings,
        null,
        tints,
        clips,
        copy?.runs ?? null
      );
      const shown = raster ? (machine as GlRaster).frame() : null;
      return {
        frame: shown && {
          color: [...shown.color],
          depth: shown.depth.slice(),
          stencil: shown.stencil.slice(),
        },
        events: machine.events.slice(firstEvent).map(describeGlEvent),
        calls: new Map(
          [...machine.calls].map(([name, n]) => [name, n - (callsBefore.get(name) ?? 0)])
        ),
        before,
        after,
      };
    },
  };
}
