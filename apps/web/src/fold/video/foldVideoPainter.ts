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
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { folded3dWindowRenderSettings } from '../../paper3d/folded3dWindow';
import { FoldedMeshSource } from '../../paper3d/foldedMeshSource';
import type { FoldMovingPaper, FoldStacking } from '../engine/foldEngineMotionWire';
import type { FoldVideoShot } from './foldVideo';
import {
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

/** A paper in one of its orders, with the context's own copy of it. */
interface PaintedStage {
  source: FoldedMeshSource;
  lead: Uint32Array;
  planes: readonly FoldPlaneFrame[];
}

interface PaintedPaper {
  mesh: FoldMovingMesh;
  parting: FoldPartingPlanes;
  stages: Record<FoldMovingStage, PaintedStage | null>;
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
  private pens: { style: PaperStyle; shortEdge: number; settings: RenderSettings } | null = null;

  private constructor(
    private readonly canvas: OffscreenCanvas | HTMLCanvasElement,
    private readonly core: GlCore
  ) {}

  /** Null where this browser cannot draw it. */
  static on(canvas: OffscreenCanvas | HTMLCanvasElement): FoldVideoPainter | null {
    const core = GlCore.create(canvas);
    return core && new FoldVideoPainter(canvas, core);
  }

  /** Have a paper's meshes ready before it is drawn. */
  prepare(paper: FoldMovingPaper): void {
    this.painted(paper);
  }

  /** Draw the paper `progress` (0 to 1) of the way along, filling the canvas on a white ground. */
  draw(paper: FoldMovingPaper, progress: number, shot: FoldVideoShot, style: PaperStyle): void {
    if (this.core.contextLost) throw new WebGlContextLostError();
    const { mesh, parting, stages } = this.painted(paper);
    const camera = this.aim(shot);
    const stage = stages[foldStageAt(paper, parting, progress, camera)];
    if (!stage) return;
    placeFoldPaper(mesh, progress);
    turnFoldPlanes(mesh, stage.lead, stage.planes);
    stage.source.pose(mesh.places, stage.planes);
    stage.source.render(camera, this.settings(style));
  }

  /** Let go of every paper but these. */
  keep(papers: readonly FoldMovingPaper[]): void {
    for (const [paper, { stages }] of this.papers) {
      if (papers.includes(paper)) continue;
      for (const stage of Object.values(stages)) stage?.source.dispose();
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
    return {
      mesh,
      parting: foldPartingPlanes(mesh),
      stages: {
        start: start && this.stage(mesh, start, start_marks),
        moving: moving && this.stage(mesh, moving, start_marks),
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

  private settings(style: PaperStyle): RenderSettings {
    const shortEdge = Math.min(this.canvas.width, this.canvas.height);
    if (this.pens?.style !== style || this.pens.shortEdge !== shortEdge) {
      const settings: RenderSettings = {
        ...folded3dWindowRenderSettings({
          style,
          displayStyle: 'Paper5',
          devicePixelRatio: shortEdge / PEN_EDGE,
        }),
        background: [1, 1, 1],
        backgroundAlpha: 1,
      };
      this.pens = { style, shortEdge, settings };
    }
    return this.pens.settings;
  }
}
