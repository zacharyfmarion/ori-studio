import { spatialPlaneSide, type Point3 } from '@oristudio/layer-spread';
import type {
  MeshRenderer,
  CameraUniforms,
  RenderSettings,
} from '@treemaker/origami-simulator';
import type { SpatialMeshOrder } from './folded3dMaterial';
import type { SpatialDrawPlane } from './spatialDrawPlan';
import type { SpatialInkField, SpatialInkGroup } from './spatialInkPlan';
import { RANK_BITS, RANK_SHIFT } from './spatialInkRank';
import { sameSpatialFaceClip, type SpatialFaceClipTint, type SpatialFaceTint } from './spatialFaceFills';
import type { SpatialMaskCopy } from './spatialMaskCopy';

type Range = { start: number; count: number };

/** Two coverage bits reused per plane, plus one shared-crease blocker bit,
 * and the ink's rank field above them (`spatialInkRank.ts`), which a run of
 * creases tests in place of its owner's mask where its plan says so.
 * Survivor coverage is written even on
 * depth failure: another plane must never resurrect a locally buried layer.
 * All planes share the actual geometric depth buffer.
 *
 * `faceTints` (`resolveSpatialFaceTints`) tints the draws that paint a face's
 * paper, and `faceClips` (`resolveSpatialFaceClips`) the side of a plane on
 * them a clipped fill reaches; coverage and mask passes write no colour and
 * take none. Null draws every face as it is, with no tint uniform touched.
 *
 * `maskRuns` is the `runs` of the mask copy the mesh was built with (its
 * `maskIndices`, `spatialMaskCopy`): a mask found there is written in one
 * call from the copy, any other a call per run of the face buffer. Null
 * writes every mask from the face buffer. */
export function renderSpatialMesh(
  gl: WebGL2RenderingContext,
  mesh: MeshRenderer,
  order: SpatialMeshOrder,
  plan: readonly SpatialDrawPlane[],
  inkPlan: readonly SpatialInkGroup[],
  camera: CameraUniforms,
  settings: RenderSettings,
  target: WebGLFramebuffer | null,
  faceTints: readonly (SpatialFaceTint | undefined)[] | null = null,
  faceClips: readonly (SpatialFaceClipTint | undefined)[] | null = null,
  maskRuns: SpatialMaskCopy['runs'] | null = null
): void {
  const eye = camera.center.map(
    (v, i) => v + camera.camDist * camera.rotation[6 + i]!
  ) as Point3;
  mesh.render(
    camera,
    { ...settings, showFaces: false, showEdges: false },
    target
  );
  const clear = (bits: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, camera.width, camera.height);
    gl.stencilMask(bits);
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
  };
  const fillSettings = {
    ...settings,
    faceAlpha: 1,
    showFaces: true,
    showEdges: false,
  };
  const inkSettings = {
    ...settings,
    faceAlpha: 1,
    showFaces: false,
    showEdges: settings.showEdges,
  };
  /** Paint `faces` in order, one draw per run of them that lies end to end
   * in the index buffer with one tint and one clip: the same triangles in
   * the same order under the same state, which is the same picture as a draw
   * per face. */
  const draw = (
    faces: readonly number[],
    configureDrawState: (gl: WebGL2RenderingContext) => void,
    paints = false
  ) => {
    let start = 0,
      count = 0,
      tint: SpatialFaceTint | undefined,
      clip: SpatialFaceClipTint | undefined;
    const flush = () => {
      if (count)
        mesh.render(camera, fillSettings, target, {
          clear: false,
          faceRange: { start, count },
          configureDrawState,
          tint,
          ...(clip ? { tintClip: clip } : {}),
        });
    };
    for (const face of faces) {
      const range = order.ranges[face]!;
      const own = paints ? faceTints?.[face] : undefined;
      const ownClip = paints ? faceClips?.[face] : undefined;
      if (count && start + count === range.faceIndexStart && sameTint(tint, own) && sameSpatialFaceClip(clip, ownClip)) {
        count += range.faceIndexCount;
        continue;
      }
      flush();
      start = range.faceIndexStart;
      count = range.faceIndexCount;
      tint = own;
      clip = ownClip;
    }
    flush();
  };
  /** Write a mask, a union of runs of the face buffer, under `state`: one
   * call from the mesh's copy of it where there is one, else a call a run.
   * The same triangles either way (`spatialMaskCopy`), and every state a
   * mask is written under replaces with a constant and tests no bit it
   * writes, with colour, depth writes and the depth test off, so which call
   * carries a triangle changes no sample. */
  const stamp = (
    ranges: readonly Range[],
    state: (g: WebGL2RenderingContext) => void
  ) => {
    const copied = maskRuns?.get(ranges);
    if (copied)
      mesh.render(camera, fillSettings, target, {
        clear: false,
        maskRange: copied,
        configureDrawState: state,
      });
    else
      for (const faceRange of ranges)
        mesh.render(camera, fillSettings, target, {
          clear: false,
          faceRange,
          configureDrawState: state,
        });
  };
  const mark = (g: WebGL2RenderingContext) => {
    g.colorMask(false, false, false, false);
    g.depthMask(false);
    g.disable(g.DEPTH_TEST);
    g.enable(g.STENCIL_TEST);
    g.stencilMask(1);
    g.stencilFunc(g.ALWAYS, 1, 1);
    g.stencilOp(g.KEEP, g.KEEP, g.REPLACE);
  };
  /** One value of a rank field, over whatever the stencil's rank bits held. */
  const rankValue = (value: number) => (g: WebGL2RenderingContext) => {
    g.colorMask(false, false, false, false);
    g.depthMask(false);
    g.disable(g.DEPTH_TEST);
    g.enable(g.STENCIL_TEST);
    g.stencilMask(RANK_BITS);
    g.stencilFunc(g.ALWAYS, value << RANK_SHIFT, RANK_BITS);
    g.stencilOp(g.KEEP, g.KEEP, g.REPLACE);
  };
  /** An ink owner's mask on its plane's side, into bit 2. */
  const ownerMask = (cyclic: boolean) => (g: WebGL2RenderingContext) => {
    g.colorMask(false, false, false, false);
    g.depthMask(false);
    g.disable(g.DEPTH_TEST);
    g.enable(g.STENCIL_TEST);
    g.stencilMask(4);
    // A cycle masks ink only where this plane has a survivor.
    // Empty survivor coverage retains its physical fallback.
    g.stencilFunc(cyclic ? g.EQUAL : g.ALWAYS, 6, 2);
    g.stencilOp(g.KEEP, g.KEEP, g.REPLACE);
  };
  const ownerMasks = [ownerMask(false), ownerMask(true)] as const;
  const survivor =
    (paint: boolean, masked = true) =>
    (g: WebGL2RenderingContext) => {
      g.colorMask(paint, paint, paint, paint);
      g.depthMask(paint);
      g.enable(g.DEPTH_TEST);
      if (!masked) {
        g.disable(g.STENCIL_TEST);
        return;
      }
      g.enable(g.STENCIL_TEST);
      g.stencilMask(2);
      g.stencilFunc(g.EQUAL, 2, 1);
      g.stencilOp(g.KEEP, g.REPLACE, g.REPLACE);
    };
  const fallback = (g: WebGL2RenderingContext) => {
    g.enable(g.STENCIL_TEST);
    g.stencilMask(0);
    g.stencilFunc(g.EQUAL, 0, 2);
    g.stencilOp(g.KEEP, g.KEEP, g.KEEP);
  };
  const sides = new Map(plan.map((p) => [p, spatialPlaneSide(p.plane, eye)]));
  let coveragePlane: SpatialDrawPlane | null = null;
  const coverage = (plane: SpatialDrawPlane) => {
    if (coveragePlane === plane) return;
    clear(3);
    for (const { faces, maskRanges } of plane[sides.get(plane)!]) {
      clear(1);
      stamp(maskRanges, mark);
      draw(faces, survivor(false));
    }
    coveragePlane = plane;
  };
  try {
    mesh.withDrawBatch(() => {
      for (const entry of plan) {
        const { plane, cyclic } = entry;
        const groups = entry[sides.get(entry)!];
        if (cyclic) clear(3);
        for (const { faces, blockers, maskRanges } of groups) {
          if (cyclic || blockers.length) clear(1);
          stamp(maskRanges, mark);
          draw(
            faces,
            survivor(settings.showFaces, cyclic || blockers.length > 0),
            settings.showFaces
          );
        }
        // Only all-masked pixels have bit 2 clear.
        if (cyclic) draw(plane.faces, fallback, true);
      }
      if (!settings.showEdges) return;
      const stroke = (
        edgeRange: { start: number; count: number },
        stencil: (g: WebGL2RenderingContext) => void
      ) =>
        mesh.render(camera, inkSettings, target, {
          clear: false,
          edgeRange,
          configureDrawState: (g) => {
            g.colorMask(true, true, true, true);
            g.depthMask(false);
            g.enable(g.DEPTH_TEST);
            g.enable(g.STENCIL_TEST);
            g.stencilMask(0);
            stencil(g);
            g.stencilOp(g.KEEP, g.KEEP, g.KEEP);
          },
        });
      // The rank field the stencil holds: only a load of another replaces it.
      let resident: SpatialInkField | null = null;
      for (const group of inkPlan) {
        const rank = group.rank?.[sides.get(group.owners[0]!.plane)!];
        if (rank) {
          if (resident !== rank.field) {
            clear(RANK_BITS);
            // Values bottom first, each over the last: only one value's own
            // runs may share a call.
            for (const { ranges, value } of rank.field.draws)
              stamp(ranges, rankValue(value));
            resident = rank.field;
          }
          // Shown where no layer at the run's rank or over covers the pixel.
          stroke(group.edges, (g) =>
            g.stencilFunc(g.GEQUAL, rank.ref << RANK_SHIFT, RANK_BITS)
          );
          continue;
        }
        clear(4);
        for (const owner of group.owners) {
          const ranges = owner[sides.get(owner.plane)!];
          if (!ranges.length) continue;
          if (owner.plane.cyclic) coverage(owner.plane);
          stamp(ranges, ownerMasks[owner.plane.cyclic ? 1 : 0]);
        }
        stroke(group.edges, (g) => g.stencilFunc(g.EQUAL, 0, 4));
      }
    });
  } finally {
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }
}

/** Whether two faces' tints set the same uniforms: none, or equal values. */
function sameTint(
  a: SpatialFaceTint | undefined,
  b: SpatialFaceTint | undefined
): boolean {
  return a === b || (!!a && !!b && a.every((v, i) => v === b[i]));
}
