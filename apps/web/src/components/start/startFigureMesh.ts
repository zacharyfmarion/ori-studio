import {
  GlCore,
  MeshRenderer,
  cameraUniforms,
  textureSizeFor,
  viewDepthAxis,
  type CameraUniforms,
  type MeshTopology,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import { packFolded3dPositionTexture } from '../../paper3d/folded3dMesh';
import { FOLDED_3D_CREASE_DEPTH_BIAS, folded3dMeshPayload } from '../../paper3d/folded3dWindow';
import type { Folded3dRange, Folded3dSkin } from '../../paper3d/folded3dMesh';
import type { SpatialMeshOrder } from '../../paper3d/folded3dMaterial';
import { UNDETERMINED_FACE_ALPHA } from '../../paper3d/folded3dStyle';
import { FoldedMeshSource, folded3dDrawPasses } from '../../paper3d/foldedMeshSource';
import {
  figurePaper,
  LAYERED_FIGURE_VERSION,
  type StartFigureAsset,
  type StartFigureLayers,
  type StartFigureSurface,
  type StartFigureView,
} from './startFigureAsset';
import { START_FIGURE_PITCH } from './startFigureOrbit';

/**
 * The start figure as a WebGL2 mesh on a plain canvas.
 *
 * A model with its layers spread is drawn by `FoldedMeshSource`, as it is in the app.
 * One as it was folded is drawn the same way with one thing changed, which side of a
 * plane shows ({@link skinsSeenFrom}). Its geometry is `folded3dMesh`'s — the same
 * triangulation, the same choice of layers, the same crease assignments an in-app
 * folded figure gets, built when the figure's file was made (`startFigureSurface.ts`)
 * — and it is drawn by the same `MeshRenderer` through the same `cameraUniforms` and
 * `RenderSettings`. None of that is written twice, which is what makes the start
 * screen's figure and the editor's the same picture rather than two that resemble
 * each other.
 *
 * `MeshRenderer` reads every vertex from a position *texture* via `texelFetch`.
 * A frozen figure writes that texture once at load and never again, which is
 * what makes a frame a uniform change and a draw or two rather than a solve.
 *
 * Deliberately module-scoped and dynamically imported by `StartFigure`: nothing
 * else on the welcome route needs `MeshRenderer`, and a static import would put
 * the shaders in the entry chunk for a decoration.
 */
export class StartFigureMesh {
  private disposed = false;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly frame: TurntableFrame,
    private readonly drawing: StartFigureDrawing
  ) {}

  /**
   * Build a mesh, or `null` when this machine cannot draw one: a start screen must
   * never take the page down over a decoration.
   */
  static create(
    canvas: HTMLCanvasElement,
    asset: StartFigureAsset,
    framing: StartFigureFraming = {}
  ): StartFigureMesh | null {
    const { view } = asset;
    const { positions, frame } = standFigure(figurePaper(asset).positions, view, framing);
    const drawing =
      asset.version === LAYERED_FIGURE_VERSION
        ? drawLayers(canvas, positions, asset.layers, view.orient, frame)
        : drawSurface(canvas, positions, asset.surface, view.orient);
    return drawing && new StartFigureMesh(canvas, frame, drawing);
  }

  /** True once the context has gone away; the caller falls back to the image. */
  get lost(): boolean {
    return this.disposed || (this.canvas.getContext('webgl2')?.isContextLost() ?? true);
  }

  /**
   * Match the drawing buffer to the element's CSS size.
   *
   * Returns whether anything changed, so the caller can skip a redraw. Called
   * from a `ResizeObserver` rather than per frame: reading a rect forces layout,
   * and a 60fps loop paying for a full flush to learn something that only
   * changes on resize is the cost `canvas2dFrame` documents.
   */
  resize(cssWidth: number, cssHeight: number, dpr: number): boolean {
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width === width && this.canvas.height === height) return false;
    this.canvas.width = width;
    this.canvas.height = height;
    return true;
  }

  /**
   * Draw one frame.
   *
   * The start screen only ever turns the figure, so it gives a yaw. A pitch is for
   * the tuner, which looks at a model from anywhere while it is being stood up.
   */
  render(view: { yaw: number; pitch?: number }, settings: RenderSettings): void {
    if (this.lost) return;
    this.drawing.render(
      turntableCamera(this.frame, view, this.canvas.width, this.canvas.height),
      // A crease only has to beat the one face it lies on. Same rule as the
      // figure window.
      { ...settings, creaseDepthBias: FOLDED_3D_CREASE_DEPTH_BIAS }
    );
  }

  /** Fires once if the context is lost, so the caller can drop to the image. */
  onContextLost(handler: () => void): void {
    this.canvas.addEventListener('webglcontextlost', handler, { once: true });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.drawing.dispose();
  }
}

/** What draws a figure's paper, once it is set up on a machine that can. */
interface StartFigureDrawing {
  render(camera: CameraUniforms, settings: RenderSettings): void;
  dispose(): void;
}

/** The two surfaces of each plane of paper. */
function drawSurface(
  canvas: HTMLCanvasElement,
  positions: Float32Array,
  surface: StartFigureSurface,
  angles: StartFigureView['orient']
): StartFigureDrawing | null {
  let core: GlCore | null = null;
  try {
    core = GlCore.create(canvas);
    if (!core) return null;
    const topology = topologyOf(surface);
    const { textureDim } = topology;
    // `u_originalPosition` holds rest positions and `u_lastPosition` a
    // displacement the shader adds to them; a static figure puts its geometry
    // in the first and zeros in the second. `u_lastVelocity` carries per-node
    // strain, which a frozen figure has none of — but `bindCommon` binds all
    // three unconditionally and `getTexture` throws on a name it does not
    // know, so a missing one is a hard failure at the first draw rather than a
    // silently absent feature. `data: null` is zero-filled by the WebGL spec.
    core.createTexture('u_originalPosition', {
      width: textureDim,
      height: textureDim,
      data: packFolded3dPositionTexture(positions, textureDim),
    });
    core.createTexture('u_lastPosition', {
      width: textureDim,
      height: textureDim,
      data: null,
    });
    core.createTexture('u_lastVelocity', {
      width: textureDim,
      height: textureDim,
      data: null,
    });
    const gl = core;
    const mesh = new MeshRenderer(core, topology, { sheet: surface.sheet });
    const skins = orientSkins(surface.skins, angles);
    return {
      render(camera, settings) {
        // One pass normally; two when the kernel could not decide some cell's layer
        // order, so those cells draw translucent over the resolved stack. Shared with
        // the worker's folded figures rather than re-decided here — drawing an
        // undetermined stack opaque is drawing an order, and the wrong one.
        for (const pass of folded3dDrawPasses(
          {
            skins: skinsSeenFrom(skins, camera),
            // Every layer at once, for a see-through style. This figure is never drawn
            // in one, and its file leaves the hidden layers out.
            translucent: NOTHING,
            undetermined: surface.undetermined,
            undeterminedFaceAlpha: UNDETERMINED_FACE_ALPHA,
          },
          settings,
          camera
        )) {
          mesh.render(
            camera,
            { ...settings, showEdges: pass.showEdges, faceAlpha: pass.faceAlpha },
            null,
            {
              clear: pass.clear,
              faceRange: pass.faceRange ?? undefined,
              edgeRange: pass.edgeRange ?? undefined,
            }
          );
        }
      },
      dispose() {
        mesh.dispose();
        gl.dispose();
      },
    };
  } catch {
    core?.dispose();
    return null;
  }
}

/** The layers of a spread model, drawn as the app draws a spread figure. */
function drawLayers(
  canvas: HTMLCanvasElement,
  positions: Float32Array,
  layers: StartFigureLayers,
  angles: StartFigureView['orient'],
  { centre, radius }: TurntableFrame
): StartFigureDrawing | null {
  const { payload } = folded3dMeshPayload({
    positions,
    topology: topologyOf(layers),
    spatial: orientOrder(layersOrder(layers), angles),
    center: centre,
    radius,
    sheet: layers.sheet,
    skins: [],
    translucent: NOTHING,
    undetermined: NOTHING,
  });
  return FoldedMeshSource.create(canvas, payload);
}

/** What a figure's paper is made of, as the renderer takes it. */
function topologyOf(paper: StartFigureSurface | StartFigureLayers): MeshTopology {
  return {
    faceIndices: Uint32Array.from(paper.faceIndices),
    edgeIndices: Uint32Array.from(paper.edgeIndices),
    edgeAssignments: Uint8Array.from(paper.edgeAssignments),
    textureDim: textureSizeFor(paper.positions.length / 3),
  };
}

/** A spread model's layers and the order they lie in, as the app's own code takes them. */
export function layersOrder({ plane, ranges, orders }: StartFigureLayers): SpatialMeshOrder {
  const each = ranges.map((_, layer) => layer);
  return {
    planes: [{ ...plane, faces: each, groups: each, orders, witnesses: [] }],
    ranges,
    triangleFaces: ranges.flatMap((run, layer) =>
      Array<number>(run.faceIndexCount / 3).fill(layer)
    ),
    edgeFaces: ranges.flatMap((run, layer) => Array<number>(run.edgeCount).fill(layer)),
  };
}

const NOTHING: Folded3dRange = {
  faceIndexStart: 0,
  faceIndexCount: 0,
  edgeStart: 0,
  edgeCount: 0,
};

/** What a model's entry in `startFigures.ts` says about how it is framed. */
export interface StartFigureFraming {
  perspective?: boolean;
  /** How far it sways either side of the view it rests at, in radians. */
  sway?: number;
}

/** A figure stood up, and the frame it turns in. */
export function standFigure(
  positions: readonly number[],
  view: StartFigureView,
  { perspective = false, sway }: StartFigureFraming = {}
): { positions: Float32Array; frame: TurntableFrame } {
  const upright = orient(Float32Array.from(positions), view.orient);
  const centre: [number, number, number] = sway ? swayCentre(upright, view.yaw, sway) : [0, 0, 0];
  return { positions: upright, frame: turntableFrame(upright, { centre, perspective }) };
}

/** How a turning figure is framed. */
export interface TurntableFrame {
  /** The point it turns about, which is the middle of the frame. */
  centre: [number, number, number];
  /** The radius it is fitted to. */
  radius: number;
  /** How far off the eye is. */
  eyeDistance: number;
}

/** The camera a framed figure is drawn with. */
export function turntableCamera(
  { centre, radius, eyeDistance }: TurntableFrame,
  { yaw, pitch = START_FIGURE_PITCH }: { yaw: number; pitch?: number },
  width: number,
  height: number
): CameraUniforms {
  return {
    ...cameraUniforms({ yaw, pitch, zoom: 1 }, centre, radius, width, height),
    camDist: eyeDistance,
  };
}

/**
 * The point a swaying figure turns about.
 *
 * A figure that goes all the way round turns about its own centre, as a thing on a
 * turntable does. One that sways is only ever seen from one side, and there its centre
 * can be a long way from the middle of what shows: an open card's is on its thicker
 * cover, with the other hanging out past it.
 *
 * So its axis goes where its outline is centred at both ends of the sway, which also
 * keeps it centred, near enough, in between. The eye is level with the middle of its
 * height.
 */
export function swayCentre(
  positions: Float32Array,
  yaw: number,
  sway: number
): [number, number, number] {
  const middle = (along: (x: number, y: number, z: number) => number): number => {
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      const at = along(positions[i]!, positions[i + 1]!, positions[i + 2]!);
      low = Math.min(low, at);
      high = Math.max(high, at);
    }
    return (low + high) / 2;
  };
  // Across the screen, a point is at `x·cos + z·sin`.
  const across = (angle: number) => middle((x, _y, z) => x * Math.cos(angle) + z * Math.sin(angle));
  const [from, to] = [yaw - sway, yaw + sway];
  const [first, last] = [across(from), across(to)];
  const turn = Math.sin(to - from);
  return [
    (first * Math.sin(to) - last * Math.sin(from)) / turn,
    middle((_x, y) => y),
    (last * Math.cos(from) - first * Math.cos(to)) / turn,
  ];
}

/**
 * The frame that just contains the figure **on screen**, at every yaw.
 *
 * `folded3dMesh` reports the bounding *sphere*, which is what a free orbit needs:
 * tumble a model any way at all and the sphere is the only shape guaranteed to
 * hold it. This figure does not tumble. It turns about one axis, and for that
 * motion the sphere is far too generous — it reserves room for the model's longest
 * diagonal in a direction the camera never looks from, which shows as a band of
 * empty frame under the figure and a smaller figure than the space allows.
 *
 * A vertex `swing` from the axis goes round a circle seen edge-on. Without
 * perspective it reaches `swing` to either side and stays at its own height. With
 * the eye at a distance `D`, whatever is nearer than the axis grows by
 * `D / (D − depth)`:
 *
 * - its height is greatest when it is nearest, at `D / (D − swing)`;
 * - its reach is greatest a little to the side of nearest, where the line of sight
 *   touches the circle, at `swing / √(1 − (swing / D)²)`.
 *
 * Taking the larger of the two over every vertex fits them all, at every angle,
 * with nothing to spare. Computed from the *oriented* positions, so it follows
 * whatever `--orient` the file was made with.
 *
 * The eye of a figure drawn in perspective is where the app puts it for any folded
 * model: at a fixed multiple of the bounding sphere.
 */
export function turntableFrame(
  positions: Float32Array,
  { centre, perspective }: { centre: [number, number, number]; perspective: boolean }
): TurntableFrame {
  const swings: number[] = [];
  const heights: number[] = [];
  let sphere = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const swing = Math.hypot(positions[i]! - centre[0], positions[i + 2]! - centre[2]);
    const height = Math.abs(positions[i + 1]! - centre[1]);
    swings.push(swing);
    heights.push(height);
    sphere = Math.max(sphere, Math.hypot(swing, height));
  }
  const app = cameraUniforms({ yaw: 0, pitch: 0, zoom: 1 }, [0, 0, 0], sphere, 1, 1);
  const eyeDistance = perspective ? app.camDist : app.depthRange * ORTHOGRAPHIC_EYE_DISTANCE;

  let radius = 1e-3;
  swings.forEach((swing, vertex) => {
    const near = swing / eyeDistance;
    radius = Math.max(radius, swing / Math.sqrt(1 - near * near), heights[vertex]! / (1 - near));
  });
  return { centre, radius, eyeDistance };
}

/**
 * Stand the model up, once, in model space.
 *
 * `folded3dMesh` hands back a figure in the *paper's* frame: `toSimBasis` puts
 * the paper normal on the renderer's vertical, which is right for a folded
 * figure in the editor, where the reader is looking down at a stack. A hero
 * figure wants the opposite — the design's own line of symmetry vertical, so it
 * stands up and so the orbit's yaw turns it like a turntable rather than
 * tumbling it about an axis that means nothing to the shape.
 *
 * Applied to the finished mesh rather than to the render model, and after the
 * layer displacement rather than before, because a rigid rotation of the whole
 * figure cannot disturb an ordering that is already baked into the positions.
 * Rotating the kernel's `ring_points` instead would have meant rotating
 * `face_normals` and `plane_frames` in step, with three chances to disagree.
 *
 * Intrinsic Z-Y-X, which is only a convention; the angles come from the
 * generator and are chosen by eye against the real render.
 */
function rotator(
  angles: readonly [number, number, number] | undefined
): ((x: number, y: number, z: number) => [number, number, number]) | null {
  if (!angles || angles.every((angle) => angle === 0)) return null;
  const [rx, ry, rz] = angles;
  const [cx, sx] = [Math.cos(rx), Math.sin(rx)];
  const [cy, sy] = [Math.cos(ry), Math.sin(ry)];
  const [cz, sz] = [Math.cos(rz), Math.sin(rz)];
  return (x0, y0, z0) => {
    // Rx
    const y1 = cx * y0 - sx * z0;
    const z1 = sx * y0 + cx * z0;
    // Ry
    const x2 = cy * x0 + sy * z1;
    const z2 = -sy * x0 + cy * z1;
    // Rz
    return [cz * x2 - sz * y1, sz * x2 + cz * y1, z2];
  };
}

export function orient(
  positions: Float32Array,
  angles: readonly [number, number, number] | undefined
): Float32Array {
  const rotate = rotator(angles);
  if (!rotate) return positions;
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = rotate(positions[i]!, positions[i + 1]!, positions[i + 2]!);
    out[i] = x;
    out[i + 1] = y;
    out[i + 2] = z;
  }
  return out;
}

/**
 * The same rotation, applied to what the **skins** carry.
 *
 * Not optional, and not cosmetic. A skin holds two vectors that are not
 * positions: `up`, which `folded3dDrawPasses` dots against the view axis to pick
 * which of a plane's two surfaces faces the eye, and `centroid`, which orders
 * the planes far-to-near. Leaving them in the model's original frame while the
 * geometry is drawn rotated asks those questions in one frame and answers them
 * about another — so the wrong surface of a plane gets drawn, and the paper in
 * front stops covering the paper behind. On the start figure, whose `orient` is
 * most of a half-turn, that shows as the figure's back rendering through its
 * front at some yaws and not others.
 *
 * `orient` is a rigid rotation, so a direction stays a direction and `up` stays
 * unit length; nothing here needs renormalising.
 */
export function orientSkins(
  skins: readonly Folded3dSkin[],
  angles: readonly [number, number, number] | undefined
): readonly Folded3dSkin[] {
  const rotate = rotator(angles);
  if (!rotate) return skins;
  return skins.map((skin) => ({
    ...skin,
    up: rotate(skin.up[0], skin.up[1], skin.up[2]),
    centroid: rotate(skin.centroid[0], skin.centroid[1], skin.centroid[2]),
  }));
}

/** The same again, for the planes a spread model's layers lie in. */
export function orientOrder(
  order: SpatialMeshOrder,
  angles: readonly [number, number, number] | undefined
): SpatialMeshOrder {
  const rotate = rotator(angles);
  if (!rotate) return order;
  return {
    ...order,
    planes: order.planes.map((plane) => ({
      ...plane,
      normal: rotate(...plane.normal),
      origin: rotate(...plane.origin),
    })),
  };
}

/**
 * The skins as one camera sees them: each turned to the eye, or away from it.
 *
 * `folded3dDrawPasses` picks the side of a plane to draw by comparing its `up` with the
 * one direction the view looks in. In perspective that is not quite the question. What
 * counts is which side of the plane the eye is on, and for a plane away from the middle
 * the two part ways near edge-on: over the last seven degrees of a turn, the card's front
 * cover was drawn from behind, solid green with a white tree. So it is answered here,
 * from where the eye is, and handed over as an `up` that points straight at the reader
 * or straight away.
 */
export function skinsSeenFrom(
  skins: readonly Folded3dSkin[],
  { center, rotation, camDist }: Pick<CameraUniforms, 'center' | 'rotation' | 'camDist'>
): readonly Folded3dSkin[] {
  const towards = viewDepthAxis(rotation);
  const away: [number, number, number] = [-towards[0], -towards[1], -towards[2]];
  return skins.map((skin) => {
    // The centroid is on the plane, and any point of it would do.
    const eyeAbove = skin.up.reduce(
      (sum, up, axis) =>
        sum + up * (center[axis]! + towards[axis]! * camDist - skin.centroid[axis]!),
      0
    );
    return { ...skin, up: eyeAbove >= 0 ? towards : away };
  });
}

/**
 * Eye distance as a multiple of `depthRange`, far enough that the shader's
 * `camDist / (camDist - depth)` collapses to 1. Same value and same reason as
 * `foldedMeshSource.ts`.
 */
const ORTHOGRAPHIC_EYE_DISTANCE = 5_000;
