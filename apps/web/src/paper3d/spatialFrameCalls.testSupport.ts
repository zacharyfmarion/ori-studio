/**
 * One frame of the spatial GPU plans against a recording renderer: the GPU
 * calls it issues and the triangles they draw, with no GPU. Shared by the
 * core's budget measurement (`spatialBudgets.measure.test.ts`) and the
 * folded pane's frame measurement (`fold/canvas/placed/foldPlacedFrame.measure.test.ts`).
 */
import type { CameraUniforms, MeshRenderer, RenderSettings } from '@treemaker/origami-simulator';
import type { Folded3dMesh } from './folded3dMesh';
import type { prepareSpatialDrawPlan } from './spatialDrawPlan';
import type { prepareSpatialInkPlan } from './spatialInkPlan';
import type { SpatialMaskCopy } from './spatialMaskCopy';
import { renderSpatialMesh } from './spatialMeshRenderer';

export const FRAME_SETTINGS = {
  frontColor: [1, 1, 1],
  backColor: [1, 1, 1],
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
} satisfies RenderSettings;

export interface FrameRecord {
  /** Draw calls (each half of a `MeshRenderer.render` call that has something in its range) and stencil clears. */
  calls: number;
  /** Triangles the face draws cover (`maskRange` or `faceRange`, in indices), and creases the edge draws cover (`edgeRange` is in edges). */
  triangles: number;
  segments: number;
}

type Range = { start: number; count: number };

/**
 * What one frame of these plans hands the GPU at `camera`, from a mesh built
 * with the mask copy whose runs are `maskRuns` (`spatialMaskCopy`, as
 * `FoldedMeshSource.create` makes it): a copied mask is one draw of its run.
 * Null records a mesh with no copy, every mask a draw per run.
 */
export function recordSpatialFrame(
  plan: ReturnType<typeof prepareSpatialDrawPlan>,
  ink: ReturnType<typeof prepareSpatialInkPlan>,
  order: NonNullable<Folded3dMesh['spatial']>,
  camera: CameraUniforms,
  maskRuns: SpatialMaskCopy['runs'] | null
): FrameRecord {
  let draws = 0,
    clears = 0,
    triangles = 0,
    segments = 0;
  const gl = new Proxy({ clear: () => void clears++ } as Record<string, unknown>, {
    get: (target, key) => target[key as string] ?? (() => undefined),
  }) as unknown as WebGL2RenderingContext;
  const mesh = {
    withDrawBatch: (draw: (state: WebGL2RenderingContext) => void) => draw(gl),
    render: (
      _c: unknown,
      used: RenderSettings,
      _t: unknown,
      options: { faceRange?: Range; maskRange?: Range; edgeRange?: Range } = {}
    ) => {
      // A run of the copy draws in place of `faceRange` (`MeshDrawOptions.maskRange`).
      const faces = options.maskRange ?? options.faceRange;
      if (used.showFaces && (faces?.count ?? 1) > 0) {
        draws++;
        triangles += (faces?.count ?? 0) / 3;
      }
      if (used.showEdges && (options.edgeRange?.count ?? 1) > 0) {
        draws++;
        segments += options.edgeRange?.count ?? 0;
      }
    },
  } as unknown as MeshRenderer;
  renderSpatialMesh(mesh, order, plan, ink, camera, FRAME_SETTINGS, null, null, null, maskRuns);
  return { calls: draws + clears, triangles, segments };
}
