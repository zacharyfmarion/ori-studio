/**
 * Draws the paper of a video (`foldVideo.ts`): any moment of a fold, seen from
 * anywhere, with every layer in its place.
 *
 * A paper is made into meshes once, one for each of its orders
 * (`foldMovingMesh.ts`), and a picture only moves their vertices. All of them
 * share the canvas's one drawing context.
 */
import {
  GlCore,
  WebGlContextLostError,
  type CameraUniforms,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import { hexToUnitRgb } from '../../lib/paper/paperStyleResolve';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { folded3dWindowRenderSettings } from '../../paper3d/folded3dWindow';
import { FoldedMeshSource } from '../../paper3d/foldedMeshSource';
import type { FoldMovingPaper, FoldStacking } from '../engine/foldEngineMotionWire';
import type { FoldVideoShot, FoldVideoSize } from './foldVideo';
import {
  foldCoveringTriangles,
  foldMovingMesh,
  foldStackingPayload,
  placeFoldPaper,
  turnFoldPlanes,
  type FoldMovingMesh,
  type FoldPlaneFrame,
} from './foldMovingMesh';
import {
  foldPartingPlanes,
  foldStageAt,
  type FoldMovingStage,
  type FoldPartingPlanes,
} from './foldMovingStage';

/** The short edge, in pixels, of a picture whose lines are as wide as the style says. */
const PEN_EDGE = 540;

/** How many of a picture's pixels one of those its lines are measured in is. */
export const foldVideoPixelRatio = ({ width, height }: FoldVideoSize) =>
  Math.min(width, height) / PEN_EDGE;

/**
 * The most triangles that may hide others in one picture: four times what the
 * deepest stack the engine sets in motion has. Paper it only has at rest can be
 * any size, and past this a slow graphics card takes seconds over a picture.
 */
const MOST_COVERING = 10_000_000;

/** Paper with too many layers on each other to draw. */
export class FoldPaperTooDeepError extends Error {
  constructor() {
    super('This paper has too many layers on each other to draw');
    this.name = 'FoldPaperTooDeepError';
  }
}

/** How a picture looks, whatever paper it is of. */
export interface FoldVideoInk {
  style: PaperStyle;
  /** The color behind the paper, as `#rrggbb`. */
  background: string;
}

/** A paper in one of its orders, with the context's own copy of it. */
interface PaintedStage {
  source: FoldedMeshSource;
  lead: Uint32Array;
  planes: readonly FoldPlaneFrame[];
}

interface PaintedPaper {
  mesh: FoldMovingMesh;
  parting: FoldPartingPlanes;
  /** Paper at rest has the goal's alone. */
  stages: Partial<Record<FoldMovingStage, PaintedStage>> & { goal: PaintedStage };
}

export class FoldVideoPainter {
  private readonly papers = new Map<FoldMovingPaper, PaintedPaper>();
  /** Pointed anew for every picture. */
  private readonly camera: CameraUniforms = {
    center: [0, 0, 0],
    rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    scale: 1,
    width: 1,
    height: 1,
    depthRange: 1,
    camDist: 1,
  };
  private pens: (FoldVideoInk & { pixelRatio: number; settings: RenderSettings }) | null = null;

  private constructor(
    private readonly canvas: OffscreenCanvas | HTMLCanvasElement,
    private readonly core: GlCore
  ) {}

  /** Null where this browser cannot draw it. */
  static on(canvas: OffscreenCanvas | HTMLCanvasElement): FoldVideoPainter | null {
    const core = GlCore.create(canvas);
    return core && new FoldVideoPainter(canvas, core);
  }

  /** Have a paper's meshes ready before it is drawn. Throws {@link FoldPaperTooDeepError}. */
  prepare(paper: FoldMovingPaper): void {
    this.painted(paper);
  }

  /** Draw the paper `progress` (0 to 1) of the way along, filling the canvas. */
  draw(paper: FoldMovingPaper, progress: number, shot: FoldVideoShot, ink: FoldVideoInk): void {
    if (this.core.contextLost) throw new WebGlContextLostError();
    const { mesh, parting, stages } = this.painted(paper);
    const camera = this.aim(shot);
    const stage = stages[foldStageAt(paper, parting, progress, camera)] ?? stages.goal;
    placeFoldPaper(mesh, progress);
    turnFoldPlanes(mesh, stage.lead, stage.planes);
    stage.source.pose(mesh.places, stage.planes);
    stage.source.render(camera, this.settings(ink));
  }

  /** Clear the canvas to `background`, for a picture with no paper in it. */
  clear(background: string): void {
    if (this.core.contextLost) throw new WebGlContextLostError();
    const { gl } = this.core;
    gl.clearColor(...hexToUnitRgb(background), 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /** Let go of every paper but these. */
  keep(papers: readonly FoldMovingPaper[]): void {
    for (const [paper, { stages }] of this.papers) {
      if (papers.includes(paper)) continue;
      for (const { source } of Object.values(stages)) source.dispose();
      this.papers.delete(paper);
    }
  }

  dispose(): void {
    this.keep([]);
    this.core.dispose();
  }

  private painted(paper: FoldMovingPaper): PaintedPaper {
    const painted = this.papers.get(paper) ?? this.paint(paper);
    this.papers.set(paper, painted);
    return painted;
  }

  private paint(paper: FoldMovingPaper): PaintedPaper {
    const mesh = foldMovingMesh(paper);
    const { start, moving, goal, start_marks, marks } = paper;
    for (const stacking of [start, moving, goal]) {
      if (stacking && foldCoveringTriangles(mesh, stacking) > MOST_COVERING) {
        throw new FoldPaperTooDeepError();
      }
    }
    return {
      mesh,
      parting: foldPartingPlanes(mesh),
      stages: {
        ...(start && { start: this.stage(mesh, start, start_marks) }),
        ...(moving && { moving: this.stage(mesh, moving, start_marks) }),
        goal: this.stage(mesh, goal, marks.length / 4),
      },
    };
  }

  private stage(mesh: FoldMovingMesh, stacking: FoldStacking, marks: number): PaintedStage {
    const payload = foldStackingPayload(mesh, stacking, marks);
    const source = FoldedMeshSource.create(this.canvas, payload);
    if (!source) {
      throw this.core.contextLost
        ? new WebGlContextLostError()
        : new Error('This paper could not be made into a mesh');
    }
    return { source, lead: stacking.lead, planes: payload.spatial.planes };
  }

  private aim({ rotation, centre, radius, scale, principal }: FoldVideoShot): CameraUniforms {
    const { camera, canvas } = this;
    for (let axis = 0; axis < 3; axis += 1) camera.center[axis] = centre[axis]!;
    camera.rotation = rotation;
    camera.scale = scale;
    camera.width = canvas.width;
    camera.height = canvas.height;
    camera.depthRange = 2 * radius;
    camera.camDist = FOLDED_3D_CAMERA_DISTANCE_FACTOR * radius;
    camera.principal = principal;
    return camera;
  }

  private settings({ style, background }: FoldVideoInk): RenderSettings {
    const pixelRatio = foldVideoPixelRatio(this.canvas);
    if (
      this.pens?.style !== style ||
      this.pens.background !== background ||
      this.pens.pixelRatio !== pixelRatio
    ) {
      const settings: RenderSettings = {
        ...folded3dWindowRenderSettings({
          style,
          displayStyle: 'Paper5',
          devicePixelRatio: pixelRatio,
        }),
        background: hexToUnitRgb(background),
        backgroundAlpha: 1,
      };
      this.pens = { style, background, pixelRatio, settings };
    }
    return this.pens.settings;
  }
}
