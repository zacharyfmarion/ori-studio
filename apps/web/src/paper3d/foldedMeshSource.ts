import type { SpatialPlane } from '@oristudio/layer-spread';
import {
  DEFAULT_CREASE_DEPTH_BIAS,
  GlCore,
  MeshRenderer,
  viewDepthAxis,
  type CameraUniforms,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import type {
  Folded3dFaceRuns,
  Folded3dHingeGroup,
  Folded3dRange,
  Folded3dSkin,
} from './folded3dMesh';
import type { SpatialMeshOrder } from './folded3dMaterial';
import { renderSpatialMesh } from './spatialMeshRenderer';
import { spatialDrawLayout } from './spatialDrawLayout';
import {
  prepareSpatialDrawPlan,
  spatialDrawSchedule,
  type SpatialDrawPlane,
} from './spatialDrawPlan';
import { linesDrawnTwice, type SpatialLines } from './spatialHingeInk';
import { prepareSpatialInkPlan, type SpatialInkGroup } from './spatialInkPlan';
import { spatialMaskCopy, type SpatialMaskCopy } from './spatialMaskCopy';
import {
  resolveSpatialFaceClips,
  resolveSpatialFaceTints,
  type SpatialFaceClipTint,
  type SpatialFaceFills,
  type SpatialFaceTint,
} from './spatialFaceFills';
import { skinsTintRuns, tintedDrawPasses, type SkinsTintRuns } from './skinsFaceFills';

/**
 * A 3D folded figure as something the worker can draw, with no solver behind it.
 *
 * `MeshRenderer` reads every vertex from a position *texture* the solver
 * normally rewrites each step. A folded figure's geometry does not move, so the
 * texture is written once at load: after that a frame is a uniform change and a
 * draw. That is the whole reason a document can hold tens of live 3D figures
 * where it can only hold one running simulation — a figure costs a *mesh*, not a
 * session. Paper that does move, in a video of its folds, is this same mesh
 * posed again for each picture ({@link FoldedMeshSource.pose}).
 *
 * Shares the worker's one WebGL2 context, exactly as the solver sessions do:
 * `getContext('webgl2')` on an already-contexted canvas returns the context that
 * is already there, so every `GlCore` over `renderCanvas` wraps the same one.
 * Browsers cap contexts at four per worker, and that cap is why bitmap
 * presentation exists at all.
 */

/** Everything the worker needs to draw one folded figure, in transferable form. */
export interface Folded3dMeshPayload {
  spatial?: SpatialMeshOrder;
  displacement?: ArrayBuffer;
  /** RGBA position texture, `textureDim² × 4` floats. */
  positions: ArrayBuffer;
  textureDim: number;
  vertexCount: number;
  /** Triangle vertex indices, `Uint32`. */
  faceIndices: ArrayBuffer;
  /** Crease endpoint indices, `Uint32`, 2 per crease. */
  edgeIndices: ArrayBuffer;
  /** One assignment code per crease, `Uint8`. */
  edgeAssignments: ArrayBuffer;
  /** Per edge, the crease it is a piece of, `Float32` — `edgeCreaseRuns`, `MeshTopology.auxRuns`. */
  creaseRuns: ArrayBuffer;
  /**
   * Per crease, a vertex of the paper on either side, its own panel's first,
   * `Int32`. The lines then lie on that paper (`MeshTopology.edgeBeside`), and a
   * fold is as wide in a plane as between two of them (`nearerInkOwner`).
   */
  edgeBeside?: ArrayBuffer;
  /** Camera fit — the mesh is already centroid-relative, so this is the origin. */
  center: [number, number, number];
  radius: number;
  /** The unfolded sheet's extent in the mesh's units; see `Folded3dMesh.sheet`. */
  sheet: number;
  /**
   * The two visible surfaces of each plane, and the ranges that draw them — see
   * `Folded3dSkin`. An opaque figure draws one per plane, chosen by `up · eye`.
   */
  skins: Folded3dSkin[];
  /** Every determined layer once, for a translucent style. */
  translucent: Folded3dRange;
  /** Cells with no resolved order, drawn translucent over the rest. */
  undetermined: Folded3dRange;
  /** Face opacity for that second pass. */
  undeterminedFaceAlpha: number;
  /**
   * A skins mesh's kernel face per run of `faceIndices` (`Folded3dFaceRuns`,
   * `start` with its end sentinel), which its per-face fills split draws by.
   * Absent on a spatial mesh.
   */
  faceRuns?: { start: ArrayBuffer; face: ArrayBuffer };
  /** See `Folded3dMesh.perspectiveDepth`. A spatial mesh is always drawn so. */
  perspectiveDepth?: boolean;
}

export class FoldedMeshSource {
  /** Each material face's tint, or null for none; see {@link setFaceFills}. */
  private faceTints: (SpatialFaceTint | undefined)[] | null = null;
  /** Each material face's clipped tint, or null for none; see {@link setFaceFills}. */
  private faceClips: (SpatialFaceClipTint | undefined)[] | null = null;
  /** A skins mesh's tinted stretches, or null for none; see {@link setFaceFills}. */
  private skinsTints: SkinsTintRuns | null = null;
  /** A skins mesh's faces per run of indices, read only when fills arrive. */
  private faceRuns?: Folded3dFaceRuns;
  /** Whether a skins mesh is drawn at its true depth, which its creases' lift is converted to. */
  private perspectiveDepth = false;

  private constructor(
    private readonly core: GlCore,
    private readonly mesh: MeshRenderer,
    private readonly skins: readonly Folded3dSkin[],
    private readonly translucent: Folded3dRange,
    private readonly undetermined: Folded3dRange,
    private readonly undeterminedFaceAlpha: number,
    /**
     * Depth bits of the *default* framebuffer, which is what the layer
     * displacement is budgeted against — see `folded3dMesh.ts`. 24 everywhere we
     * have looked, but 16 is legal WebGL2 and at 16 a deep stack collides.
     */
    readonly depthBits: number,
    private readonly spatial?: SpatialMeshOrder,
    private readonly spatialPlan?: SpatialDrawPlane[],
    private readonly spatialInk?: SpatialInkGroup[],
    /** Where the mesh's mask copy holds each mask it copied (`spatialMaskCopy`). */
    private readonly maskRuns?: SpatialMaskCopy['runs'],
    /** Where the lines of a mesh with `edgeBeside` run now. */
    private readonly lines?: SpatialLines
  ) {}

  /** On the worker's canvas, or straight on a visible one, as the start screen's figure is. */
  static create(
    canvas: HTMLCanvasElement | OffscreenCanvas,
    payload: Folded3dMeshPayload
  ): FoldedMeshSource | null {
    const core = GlCore.create(canvas);
    if (!core) return null;
    const dim = payload.textureDim;
    const edgeIndices = new Uint32Array(payload.edgeIndices);
    const edgeBeside = payload.edgeBeside && new Int32Array(payload.edgeBeside);
    try {
      // A spatial mesh's triangles go to the GPU a display layer at a time,
      // so a layer's masks are runs (`spatialDrawLayout`); the plans and the
      // renderer use the ranges of that copy.
      const layout = payload.spatial
        ? spatialDrawLayout(withOwnPlanes(payload.spatial), new Uint32Array(payload.faceIndices))
        : null;
      const spatial = layout?.order;
      // One schedule for both plans: the ink's owners are the fill's masks.
      const spatialSchedule = spatial
        ? spatialDrawSchedule(spatial.ranges.length, spatial.planes)
        : undefined;
      const spatialPlan = spatial ? prepareSpatialDrawPlan(spatial, spatialSchedule) : undefined;
      const spatialInk =
        spatial && spatialPlan
          ? prepareSpatialInkPlan(spatial, spatialPlan, edgeIndices, spatialSchedule)
          : undefined;
      // Each mask the plans would write in more than one call, copied into one
      // run of a second index buffer the mesh holds beside its own, and freed
      // with it; a frame then writes it in one call.
      const maskCopy =
        layout && spatialPlan && spatialInk
          ? spatialMaskCopy(layout.faceIndices, spatialPlan, spatialInk)
          : null;
      if (payload.spatial) {
        core.gl.bindFramebuffer(core.gl.FRAMEBUFFER, null);
        // Three coverage bits and the ink's rank field in bits 3–7: the eight
        // a WebGL context asked for a stencil buffer always has.
        if (Number(core.gl.getParameter(core.gl.STENCIL_BITS)) < 8)
          throw new Error('Spatial visibility needs stencil coverage');
      }
      // `u_originalPosition` holds absolute rest positions and `u_lastPosition`
      // a displacement from them — the shader adds the two — so a static figure
      // puts its geometry in the first and zeros in the second. `u_lastVelocity`
      // carries per-node strain, which a folded figure has none of, but
      // `bindCommon` binds all three unconditionally and `getTexture` throws on a
      // name it does not know: a missing one is a hard failure at the first draw,
      // not a silently absent feature.
      //
      // `data: null` is zero-filled by the WebGL spec (unlike OpenGL ES), so the
      // two companions cost GPU memory and no JS allocation.
      core.createTexture('u_originalPosition', {
        width: dim,
        height: dim,
        data: new Float32Array(payload.positions),
      });
      core.createTexture('u_lastPosition', {
        width: dim,
        height: dim,
        data: payload.displacement ? new Float32Array(payload.displacement) : null,
      });
      core.createTexture('u_lastVelocity', { width: dim, height: dim, data: null });
      const mesh = new MeshRenderer(
        core,
        {
          faceIndices: layout?.faceIndices ?? new Uint32Array(payload.faceIndices),
          edgeIndices,
          edgeAssignments: new Uint8Array(payload.edgeAssignments),
          auxRuns: new Float32Array(payload.creaseRuns),
          ...(edgeBeside
            ? { edgeBeside, edgeTwice: linesDrawnTwice(spatialInk ?? [], edgeIndices) }
            : {}),
          textureDim: dim,
          ...(maskCopy ? { maskIndices: maskCopy.indices } : {}),
        },
        {
          sheet: payload.sheet,
          perspectiveDepth: !!payload.spatial || !!payload.perspectiveDepth,
        }
      );
      const source = new FoldedMeshSource(
        core,
        mesh,
        payload.skins,
        payload.translucent,
        payload.undetermined,
        payload.undeterminedFaceAlpha,
        readDepthBits(core),
        spatial,
        spatialPlan,
        spatialInk,
        maskCopy?.runs,
        edgeBeside && {
          positions: new Float32Array(payload.positions.slice(0)),
          ends: edgeIndices,
          beside: edgeBeside,
        }
      );
      if (!spatial && payload.faceRuns) {
        source.faceRuns = {
          start: new Uint32Array(payload.faceRuns.start),
          face: new Int32Array(payload.faceRuns.face),
        };
      }
      source.perspectiveDepth = !!payload.perspectiveDepth;
      return source;
    } catch {
      core.dispose();
      return null;
    }
  }

  /**
   * What GL actually gave us, which is not always what the canvas was set to —
   * a browser silently clamps a drawing buffer it cannot back (5760 for a canvas
   * set to 16384, no error, `isContextLost()` false). Reading it rather than
   * `canvas.width` is what keeps a render and its crop inside one rectangle;
   * past the clamp the crop reads nothing and the window goes transparent.
   * Identical to `WebglSolver.drawingBufferSize`, which is the point — the crop
   * path below it cannot tell the two kinds apart.
   */
  get drawingBufferSize(): { width: number; height: number } {
    return {
      width: this.core.gl.drawingBufferWidth,
      height: this.core.gl.drawingBufferHeight,
    };
  }

  /**
   * Tint chosen faces in every frame from now on, or none with null: a
   * spatial mesh's material faces, or the faces a skins mesh draws, by kernel
   * face (the two number faces alike), its skins split where a fill tints
   * them (`skinsFaceFills.ts`); a clipped fill only on its plane's side.
   */
  setFaceFills(fills: SpatialFaceFills | null): void {
    if (this.spatial) {
      this.faceTints = resolveSpatialFaceTints(fills, this.spatial.ranges.length);
      this.faceClips = resolveSpatialFaceClips(fills, this.spatial.ranges.length);
      return;
    }
    this.skinsTints = skinsTintRuns(this.faceRuns, fills);
  }

  /**
   * Move the paper of a spatial mesh: its vertices to `positions`, a whole
   * position texture as {@link Folded3dMeshPayload.positions} is, and each of
   * its planes to the frame `planes` has for it. Nothing is rebuilt: the plans
   * are made from which panels lie together and in what order, which a pose
   * leaves as it was, and a frame asks a plane only which side of it the eye is.
   */
  pose(
    positions: Float32Array,
    planes: readonly Readonly<Pick<SpatialPlane, 'normal' | 'origin'>>[]
  ): void {
    const plan = this.spatialPlan;
    if (planes.length !== plan?.length)
      throw new Error('A pose needs a frame for every plane of a spatial mesh');
    this.core.updateTexture('u_originalPosition', positions);
    this.lines?.positions.set(positions);
    for (let p = 0; p < plan.length; p += 1) {
      const { normal, origin } = plan[p]!.plane;
      for (let axis = 0; axis < 3; axis += 1) {
        normal[axis] = planes[p]!.normal[axis]!;
        origin[axis] = planes[p]!.origin[axis]!;
      }
    }
  }

  /** Draw the figure — see {@link folded3dDrawPasses} for the one-or-two decision. */
  render(
    camera: CameraUniforms,
    settings: RenderSettings,
    target: WebGLFramebuffer | null = null
  ): void {
    if (this.spatial) {
      renderSpatialMesh(
        this.mesh,
        this.spatial,
        this.spatialPlan!,
        this.spatialInk!,
        camera,
        settings,
        target,
        this.faceTints,
        this.faceClips,
        this.maskRuns ?? null,
        this.lines ?? null
      );
      return;
    }
    const passes = tintedDrawPasses(
      folded3dDrawPasses(
        {
          skins: this.skins,
          translucent: this.translucent,
          undetermined: this.undetermined,
          undeterminedFaceAlpha: this.undeterminedFaceAlpha,
        },
        settings,
        camera
      ),
      // A wireframe paints no paper, so it has nothing to tint.
      settings.showFaces ? this.skinsTints : null
    );
    const creaseDepthBias = this.perspectiveDepth
      ? perspectiveCreaseDepthBias(settings.creaseDepthBias ?? DEFAULT_CREASE_DEPTH_BIAS, camera)
      : settings.creaseDepthBias;
    for (const pass of passes) {
      this.mesh.render(
        camera,
        { ...settings, creaseDepthBias, showEdges: pass.showEdges, faceAlpha: pass.faceAlpha },
        target,
        {
          clear: pass.clear,
          faceRange: pass.faceRange ?? undefined,
          edgeRange: pass.edgeRange ?? undefined,
          ...(pass.tint ? { tint: pass.tint } : {}),
          ...(pass.tintClip ? { tintClip: pass.tintClip } : {}),
        }
      );
    }
  }

  dispose(): void {
    this.mesh.dispose();
    this.core.dispose();
  }
}

/** `order` with planes of its own, for {@link FoldedMeshSource.pose} to move and leave the payload's be. */
function withOwnPlanes(order: SpatialMeshOrder): SpatialMeshOrder {
  return {
    ...order,
    planes: order.planes.map((plane) => ({
      ...plane,
      normal: [...plane.normal],
      origin: [...plane.origin],
    })),
  };
}

/**
 * `bias`, a crease's lift off its paper (`RenderSettings.creaseDepthBias`), for
 * paper drawn at its true depth: the same distance at the figure's centre.
 * Unconverted it would be about eight times that, and creases tucked inside a
 * fold would show through the paper over them as specks.
 */
export function perspectiveCreaseDepthBias(bias: number, camera: CameraUniforms): number {
  const near = camera.camDist * 0.1;
  const far = camera.camDist + 2 * camera.depthRange;
  return (bias * camera.depthRange * 2 * far * near) / ((far - near) * camera.camDist ** 2);
}

/** One `MeshRenderer.render` call of a folded figure's frame. */
export interface Folded3dDrawPass {
  /** Clear colour and depth first. True on the first pass only. */
  clear: boolean;
  showEdges: boolean;
  faceAlpha: number;
  /** A run of `faceIndices`, or null for all of them. */
  faceRange: { start: number; count: number } | null;
  /** A run of the creases, in **edges**, or null for all of them. */
  edgeRange: { start: number; count: number } | null;
  /** The tint its faces are mixed toward (`tintedDrawPasses`); absent draws them as they are. */
  tint?: SpatialFaceTint;
  /** The tint its faces take on a plane's side, in place of {@link tint} (`tintedDrawPasses`). */
  tintClip?: SpatialFaceClipTint;
}

/**
 * Which side of a plane the eye is on.
 *
 * `up` against the view's depth axis — positive means the plane's `up` points
 * toward the viewer, so the eye sees the `+1` skin. Read off the view rotation
 * rather than by transforming a point, because this is a direction: it has no
 * centre and no translation.
 *
 * A single sign for the whole plane. Exact under an orthographic projection,
 * where every ray shares one direction; under the mesh renderer's perspective
 * (D7: a folded figure draws exactly as a simulation does, eye at
 * `3.2 · radius`) a plane seen nearly edge-on can show both sides at once,
 * and this picks the side its centre shows — the same approximation the
 * planes' far-to-near draw order already makes.
 */
function skinFacesEye(skin: Folded3dSkin, camera: CameraUniforms): boolean {
  const [ax, ay, az] = viewDepthAxis(camera.rotation);
  const depth = skin.up[0] * ax + skin.up[1] * ay + skin.up[2] * az;
  return skin.side === 1 ? depth >= 0 : depth < 0;
}

/**
 * How a folded figure's frame breaks into draws.
 *
 * **Opaque**: one pass per plane, drawing the skin that faces the eye — the top
 * face of each of that plane's cells, or the bottom, plus that layer's creases.
 * Inside a skin nothing is coplanar with anything else, so the depth buffer is
 * only ever deciding plane against plane. Cells the solver could not order have
 * no top and no bottom, so they follow in a translucent pass: saying "these
 * layers could be either way round" by seeing through them, rather than by
 * picking one order and drawing it confidently.
 *
 * **Translucent**: a single pass over every layer. The skins would hide most of
 * the stack, which is the opposite of what an X-ray style is for, and coplanar
 * layers are harmless here because translucent faces do not write depth — they
 * blend in draw order rather than competing for it.
 *
 * Consecutive planes that chose the same side are merged into one draw, so a
 * figure whose planes agree costs one pass rather than one per plane.
 *
 * Split out from {@link FoldedMeshSource.render} because it is the whole of the
 * decision and it is testable without a GL context, which the draw itself is not.
 */
export function folded3dDrawPasses(
  mesh: {
    skins: readonly Folded3dSkin[];
    translucent: Folded3dRange;
    undetermined: Folded3dRange;
    undeterminedFaceAlpha: number;
  },
  settings: Pick<RenderSettings, 'showFaces' | 'showEdges' | 'faceAlpha'>,
  camera: CameraUniforms
): Folded3dDrawPass[] {
  const passes: Folded3dDrawPass[] = [];
  const axis = viewDepthAxis(camera.rotation);
  const push = (range: Folded3dRange, faceAlpha: number): void => {
    if (range.faceIndexCount === 0 && range.edgeCount === 0) return;
    passes.push({
      clear: passes.length === 0,
      showEdges: settings.showEdges,
      faceAlpha,
      faceRange: { start: range.faceIndexStart, count: range.faceIndexCount },
      edgeRange: { start: range.edgeStart, count: range.edgeCount },
    });
  };

  // A translucent style shows the whole stack, so the skins say nothing it
  // wants. A wireframe draws no paper, so there is no occlusion to arrange
  // either — but it still wants one line per crease rather than one per layer,
  // which is what the skins give it.
  if (settings.showFaces && settings.faceAlpha < 1) {
    push(mesh.translucent, settings.faceAlpha);
    push(mesh.undetermined, settings.faceAlpha);
  } else {
    // Far-to-near. View depth grows toward the eye, so ascending order draws the
    // farthest plane first — and a nearer plane's paper then lands *after* a
    // farther plane's creases and covers them.
    //
    // This is what settles the fold line, and it settles it discretely. A fold
    // line lies in **both** planes it joins, so the two are at exactly the same
    // depth there by construction; every attempt to separate them with an
    // epsilon — a bias, then an inset — worked at most cameras and failed on the
    // set of directions where that epsilon's depth contribution vanished. Draw
    // order has no such set.
    const visible = mesh.skins
      .filter((skin) => skinFacesEye(skin, camera))
      .map((skin) => ({
        skin,
        depth: skin.centroid[0] * axis[0] + skin.centroid[1] * axis[1] + skin.centroid[2] * axis[2],
      }))
      .sort((l, r) => l.depth - r.depth)
      .map((entry) => entry.skin);

    // Which side of each plane the eye is on — the fact a hinge needs and a
    // single skin cannot know, because the far side of a bend belongs to a
    // different plane whose exposed layer is decided by this same test.
    const sideOfPlane = new Map<number, 1 | -1>();
    for (const skin of visible) sideOfPlane.set(skin.plane, skin.side);
    const hingeShows = (group: Folded3dHingeGroup): boolean =>
      sideOfPlane.get(group.partnerPlane) === group.requiredSide;

    let run: Folded3dRange | null = null;
    // Admitted hinge runs of the skins in the current merge, drawn right after
    // it — the same place in the order the skin's own creases occupy, so a
    // nearer plane's paper still lands on top of them.
    let runHinges: Folded3dHingeGroup[] = [];
    const flush = (): void => {
      if (run) push(run, settings.faceAlpha);
      run = null;
      if (settings.showEdges) {
        for (const group of runHinges) {
          passes.push({
            clear: passes.length === 0,
            showEdges: true,
            faceAlpha: settings.faceAlpha,
            faceRange: { start: 0, count: 0 },
            edgeRange: { start: group.edgeStart, count: group.edgeCount },
          });
        }
      }
      runHinges = [];
    };

    for (const skin of visible) {
      const admitted = skin.hingeGroups.filter(hingeShows);
      const next: Folded3dRange = {
        faceIndexStart: skin.faceIndexStart,
        faceIndexCount: skin.faceIndexCount,
        edgeStart: skin.edgeStart,
        edgeCount: skin.edgeCount,
      };
      // Only when the sort left them adjacent in the buffer, which it usually
      // does not — a merge that reordered the draws would undo the sort.
      if (
        run &&
        run.faceIndexStart + run.faceIndexCount === next.faceIndexStart &&
        run.edgeStart + run.edgeCount === next.edgeStart
      ) {
        run.faceIndexCount += next.faceIndexCount;
        run.edgeCount += next.edgeCount;
        runHinges.push(...admitted);
        continue;
      }
      flush();
      run = next;
      runHinges = [...admitted];
    }
    flush();
    push(mesh.undetermined, mesh.undeterminedFaceAlpha);
  }

  // The fallback creases sit at the head of the crease buffer and belong to no
  // layer, so no skin carries them. One extra draw, and only when there are any
  // — which there never are on a model whose faces all survived the kernel's
  // area bar.
  const fallback = mesh.skins.length > 0 ? mesh.skins[0]!.edgeStart : mesh.translucent.edgeStart;
  if (fallback > 0 && settings.showEdges) {
    passes.push({
      clear: passes.length === 0,
      showEdges: true,
      faceAlpha: settings.faceAlpha,
      faceRange: { start: 0, count: 0 },
      edgeRange: { start: 0, count: fallback },
    });
  }

  if (passes.length === 0) {
    // Nothing to draw, but the frame still has to be cleared or the previous
    // one shows through.
    passes.push({
      clear: true,
      showEdges: false,
      faceAlpha: settings.faceAlpha,
      faceRange: { start: 0, count: 0 },
      edgeRange: { start: 0, count: 0 },
    });
  }
  return passes;
}

/**
 * Depth bits of the default framebuffer.
 *
 * `DEPTH_BITS` reports the *bound* framebuffer, and this context spends most of
 * its life bound to one of the solver's depthless render targets — where the
 * honest answer is 0. Binding null first is the difference between reading the
 * number and reading "no depth buffer".
 */
function readDepthBits(core: GlCore): number {
  const gl = core.gl;
  const previous = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const bits = Number(gl.getParameter(gl.DEPTH_BITS) ?? 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, previous);
  return Number.isFinite(bits) ? bits : 0;
}

/**
 * Depth bits the layer displacement was budgeted for.
 *
 * At 24 the deepest model in the non-flat corpus (`plant_penguin.osf`, 14
 * layers) separates its layers by 258 depth units. At 16 that becomes 1.01 —
 * i.e. the deepest real model sits exactly on the resolution floor and its
 * layers start to collide. A 16-bit default framebuffer is legal WebGL2, so this
 * is reported rather than assumed.
 */
export const FOLDED_3D_REQUIRED_DEPTH_BITS = 24;
