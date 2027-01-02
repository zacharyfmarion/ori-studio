import { transfer } from 'comlink';
import { lightStrength, type PaperStyle } from '../lib/paper/paperStyle';
import {
  PAPER_STYLE_POLICIES,
  lightVector,
  surfacePaperStyle,
} from '../lib/paper/paperStyleResolve';
import type { PaperScene } from '../lib/paper/paperScene';
import { widestPenCssPx } from '../lib/paper/paperSvg';
import { PreparedModelCache } from '../lib/preparedModelCache';
import { foldedObj, validFoldedMesh, type FoldedObjUnavailableReason } from '../lib/foldedExport';
import { sheetUvs, type SheetUvs } from '../lib/sheetUvs';
import {
  MAX_BITMAP_RENDER_EDGE,
  MAX_LIVE_FOLDED_MESHES,
  MAX_LIVE_SIMULATOR_SESSIONS,
  fitRenderWithin,
} from './simulatorLimits';
import {
  FOLDED_3D_REQUIRED_DEPTH_BITS,
  FoldedMeshSource,
  type Folded3dMeshPayload,
} from '../paper3d/foldedMeshSource';
import type { SpatialFaceFills } from '../paper3d/spatialFaceFills';
import {
  createFramingFollow,
  followFraming,
  framePins,
  framingHeldAfterPull,
  framingOf,
  type FramingFollow,
  type SimulatorFraming,
} from './framingFollow';
import {
  GlCore,
  OrigamiModel,
  ReferenceSolver,
  SimulationClock,
  WebglSolver,
  cameraUniforms,
  createSolverShape,
  edgeCreaseRuns,
  glContextAttributeOverrides,
  meshTopologyFor,
  meshToPaperScene,
  prepareFoldModel,
  setGlContextAttributeOverrides,
  sheetExtent,
  sourceFaceGroups,
  withAuxLinesMapped,
  withVirtualVertices,
  type CameraUniforms,
  type GlContextAttributeOverrides,
  type FoldDocument,
  type FoldedOrder,
  type FoldProfile,
  type OrbitView,
  type PickTopology,
  type PrepareFoldOptions,
  type RenderSettings,
  type SimulatorDiagnostics,
  type SimulatorOptions,
  type SimulationRecovery,
  type SolverBackend,
  type SolverShape,
  type PullOutcome,
} from '@treemaker/origami-simulator';
import { foldedOrderOf, type SheetFoldedOrder } from './foldedOrderMatch';
import {
  pickFacesInFrame,
  pullHitInFrame,
  pullRayInFrame,
  pullStartFor,
  type SimulatorPickQuery,
  type SimulatorPullStart,
  type SimulatorScreenPoint,
} from './pickQuery';
import { sampleSheet } from './sheetSamples';
import {
  facesAtPinPoints,
  pinPointsOf,
  shapeStateOf,
  SIMULATOR_SHAPE_MAX_BYTES,
  simulatorShapeBytes,
  simulatorSheetOf,
  solverShapeOf,
  type SimulatorPinSheet,
  type SimulatorShape,
  type SimulatorSheet,
} from './simulatorShape';

// The simulator's solver, off the main thread.
//
// Before this, the whole simulation ran inside requestAnimationFrame on the
// main thread with a fixed step count, so a single play tick on a 1089-vertex
// model took ~780ms and the tab stopped responding. The solver is not faster
// here -- that is the GPU port's job -- but it no longer competes with the UI,
// which is the difference between "slow" and "frozen".
//
// Control flows over comlink like every other worker in this app. Frame data
// does not: positions move as transferable ArrayBuffers that the caller hands
// back for reuse, so a 60fps loop performs no allocation and no structured
// clone. Deliberately NOT a SharedArrayBuffer ring -- see the plan; the GPU
// backend removes this transport entirely, so it only ever serves the
// no-WebGL2 fallback and simple is the right trade.

export type SimulatorBackendId = 'webgl2' | 'reference';

export interface SimulatorLoadOptions {
  prepare?: PrepareFoldOptions;
  solver?: SimulatorOptions;
  /** Solver milliseconds per tick. Higher than the main thread could afford. */
  budgetMs?: number;
  convergenceEpsilon?: number;
  /** Force the CPU reference backend (debugging, or a known-bad driver). */
  preferGpu?: boolean;
  /** GPU steps per tick (bounds async GPU work; overrides the default). */
  gpuStepsPerTick?: number;
  /**
   * Stable identity of this fold, so re-loading it skips `prepareFoldModel`.
   *
   * Switching the focused inline window means loading its model again, and
   * preparation is the expensive part — triangulation, edge indexing, crease
   * params — where stepping the solver afterwards is not. Omit it and every load
   * prepares from scratch, which is right for a source that actually changed.
   */
  modelKey?: string;
  /**
   * The camera and appearance to open on.
   *
   * Without it a session opens on whatever the most recent session was looking
   * through, or on the worker's own defaults when there is none — and a rebuild
   * after the fold went away has none, which is how a refresh turned the paper
   * blue. The runtime knows what it last forwarded and hands it over here, so
   * the opening settle is drawn right rather than drawn wrong and corrected a
   * message later.
   */
  view?: SimulatorOpeningView;
  /**
   * How the camera frames paper the tools have pinned or posed; see
   * {@link SimulatorFraming}. `'anchor'` when omitted, which is Simulate's.
   */
  framing?: SimulatorFraming;
  /**
   * A shape to put the paper in before the first frame, at the solver's
   * `foldPercent`, as {@link SimulatorWorkerApi.restoreShape} would. What it
   * did comes back as the model's `restored`.
   */
  shape?: SimulatorShape | null;
  /**
   * The layers of this sheet's finished fold, to draw it in from the first frame,
   * as {@link SimulatorWorkerApi.setFoldedOrder} would. By depth alone when omitted.
   */
  foldedOrder?: SheetFoldedOrder | null;
  /**
   * Send the paper with each frame whose framing has just measured it
   * ({@link SimulatorFramePayload.measured}), for a host that lays something of
   * its own against paper the GPU keeps: Pose's floor. It is the readback the
   * framing takes anyway, so it costs none of its own. Off when omitted.
   */
  sendMeasured?: boolean;
}

/** What a new session should look through, when its owner already knows. */
export interface SimulatorOpeningView {
  camera?: SimulatorCamera;
  settings?: RenderSettings;
}

/**
 * Steps per GPU tick. Small enough that one tick's shader passes finish well
 * inside a frame (so the convergence readback barely stalls), large enough that
 * the fold still converges in well under a second at 60 ticks/s.
 */
const GPU_STEPS_PER_TICK = 80;

/** Orbit view + viewport + look, forwarded from the panel for worker-side rendering. */
export interface SimulatorCamera {
  view: OrbitView;
  /** Drawing-buffer size in device pixels. */
  width: number;
  height: number;
}

/**
 * Everything the render side needs about topology, as flat typed arrays.
 *
 * The worker owns the prepared model now, so the main thread cannot reach into
 * it. Rather than ship a structured clone of arrays-of-arrays (which for a
 * 19k-edge model is tens of thousands of tiny objects), topology crosses once
 * at load as transferable buffers and is inflated on the other side.
 */
export interface SimulatorModelInfo {
  vertexCount: number;
  faceCount: number;
  edgeCount: number;
  creaseCount: number;
  /** Triangle indices, 3 per face. */
  indices: ArrayBuffer;
  /** 2 vertex indices per edge. */
  edgesVertices: ArrayBuffer;
  /** One {@link EDGE_ASSIGNMENT_CODES} index per edge. */
  edgesAssignment: ArrayBuffer;
  /**
   * One `EDGE_CODE` per edge — the render topology's codes, which tell a
   * source `F` crease (aux) from a triangulation diagonal (facet) where the
   * FOLD letter cannot. What the canvas-2D fallback draws aux creases and the
   * erode from, as the GPU edge pass does.
   */
  edgeCodes: ArrayBuffer;
  /**
   * Per edge, the crease it is a piece of (`edgeCreaseRuns`), `Float32` — so
   * the fallback erodes, and leaves out for its length, what the GPU pass does.
   */
  creaseRuns: ArrayBuffer;
  /**
   * The ends of aux lines drawn on the paper (`MeshTopology.virtual`): edge
   * indices from `start` name them, placed in triangles by `nodes` (`Uint32`)
   * and `weights` (`Float32`), 3 each. Null when the model draws none.
   */
  virtual: { start: number; nodes: ArrayBuffer; weights: ArrayBuffer } | null;
  /** `Int32`, per edge: the triangle a drawn-on aux line lies on, or -1. */
  edgeTriangles: ArrayBuffer;
  /** 3 edge indices per (triangulated) face; -1 where an edge was not found. */
  facesEdges: ArrayBuffer;
  /** The unfolded sheet's extent in world units, the unit erode and the shortest aux crease are fractions of. */
  sheet: number;
  /**
   * `Int32`, one per triangle: the crease-pattern face it belongs to
   * (`sourceFaceGroups`). What a pin names, and what a pick answers in — the
   * same ids on both sides because only the worker computes them.
   */
  faceGroups: ArrayBuffer;
  diagnostics: SimulatorDiagnostics;
  /** What the load's `shape` did; null when it was given none. */
  restored: SimulatorShapeRestore | null;
  /** Which solver actually got selected, for the UI's backend indicator. */
  backend: SimulatorBackendId;
  /** Quote this on later calls; see {@link SimulatorSessionToken}. */
  token: SimulatorSessionToken;
}

/** Index -> FOLD assignment letter, shared with the render side. */
export const EDGE_ASSIGNMENT_CODES = ['B', 'M', 'V', 'F', 'U', 'C', 'J'] as const;

export interface SimulatorFramePayload {
  /**
   * xyz per vertex. Transferred; hand it back via `recycled` to avoid churn.
   * Null in GPU-render mode — the worker drew straight to the canvas and the
   * main thread needs no positions.
   */
  positions: ArrayBuffer | null;
  /** rgb per vertex, only present when colours were requested. */
  colors: ArrayBuffer | null;
  /** True when the worker rendered this frame itself (GPU-render mode). */
  renderedInWorker: boolean;
  /**
   * The rendered frame, in bitmap-present mode. Transferred; the caller hands it
   * to a `bitmaprenderer` canvas. Null when the worker drew straight to a
   * transferred canvas, or when there was nothing to draw.
   */
  bitmap: ImageBitmap | null;
  /**
   * The camera the worker drew this frame with, in the pixels it was drawn in:
   * what a layer over or under this picture has to project through, as
   * {@link Folded3dMeshFrame.camera} is for a folded mesh's. Null when the main
   * thread draws the frame, and frames it.
   */
  camera: CameraUniforms | null;
  /**
   * The paper as the framing measured it for this frame, xyz per vertex, when
   * the load asked for it (`sendMeasured`): several times a second while the
   * paper moves and once as it comes to rest, null on every other frame.
   * Transferred.
   */
  measured: ArrayBuffer | null;
  step: number;
  stepsThisTick: number;
  elapsedMs: number;
  converged: boolean;
  /**
   * Whether the camera has arrived at the shape as it is (`framingFollow`). A
   * model can settle before its camera does, so the frame loop keeps asking for
   * frames until both have.
   */
  framed: boolean;
  maxVelocity: number;
  foldPercent: number;
  /**
   * Peak per-node mean axial strain for this frame, as a fraction. Computed once
   * per frame rather than per step, and defined identically on both backends so
   * the readout does not change meaning with the solver.
   */
  maxStrain: number;
  /**
   * What the solver's blow-up guard did this tick, if anything — `reset` sent a
   * non-finite model back to the flat sheet. Said rather than done silently, so
   * a pinned model jumping to flat can be explained.
   */
  recovered: SimulationRecovery | null;
  /** The paper holds a pose a pull left it in (`pull.ts`), rather than following the fold. */
  posed: boolean;
  /** What ended a pose since the last frame, said once; null when nothing did. */
  poseEnded: SimulatorPoseEnd | null;
  /**
   * The camera holds its framing: a pull is in hand, or the paper holds the pose
   * one left. The canvas-2D path frames on the main thread, and holds when this
   * says, as the worker's own camera does.
   */
  framingHeld: boolean;
}

/**
 * What ended a pose: the fold target moving (play, a scrub, a step, a jump), a
 * reset back to flat, an explicit request to let it spring back, or a shape
 * put back over it (`restoreShape`), which is the host's doing and no one's
 * gesture: analytics counts no `restore`.
 */
export type SimulatorPoseEnd = 'fold' | 'reset' | 'request' | 'restore';

/**
 * A shape read from a session (`readShape`), or why there is none: a pull is
 * in the hand, the sheet's order cannot be decided (`simulatorShape.ts`), or
 * the model is past {@link SIMULATOR_SHAPE_MAX_BYTES}.
 */
export type SimulatorShapeRead = SimulatorShape | 'pulling' | 'ambiguous' | 'too-large';

/**
 * What a restore did: the faces it pinned and whether the paper is posed, or
 * `mismatch` when the shape is not this sheet's, in which case nothing changed.
 */
export type SimulatorShapeRestore = { pins: number[]; posed: boolean } | 'mismatch';

/** A restore: the fold target, and the shape to put on it, or null for the free paper at that fold. */
export interface SimulatorRestoreRequest {
  foldPercent: number;
  shape: SimulatorShape | null;
}

/**
 * The frame the canvas-2D path drew, for a pull to be answered against. That
 * path frames on the main thread, so the worker never has its camera; the GPU
 * path answers against the camera its own last frame used.
 */
export interface SimulatorDrawnView {
  camera: CameraUniforms;
  perspective: boolean;
}

/** How a press went: whether it started a pull, and if not, why not. */
export interface SimulatorPullStartResult {
  outcome: SimulatorPullStart;
}

/** What a pull did once it ended. */
export interface SimulatorPullEndResult {
  movedCreases: number;
}

/** What a pin request did: how many faces it pinned, and how many it did not know. */
export interface SimulatorPinResult {
  applied: number;
  /** Face ids this model does not have; a non-zero count is a caller's bug. */
  dropped: number;
  /** The redrawn frame, in bitmap-present mode. */
  bitmap: ImageBitmap | null;
  /** The camera it was drawn with; null when the worker draws no frames. */
  camera: CameraUniforms | null;
}

/** Folded geometry snapshot handed to the exporters. */
export interface SimulatorExportGeometry {
  /** xyz per vertex, in the solver's normalized (centered, unit-radius) space. */
  positions: ArrayBuffer;
  /** 3 vertex indices per triangle. */
  triangles: ArrayBuffer;
  vertexCount: number;
  /** Fold percent the snapshot was taken at, for the exported file's metadata. */
  foldPercent: number;
  /** The aux lines drawn on the paper, where it holds them: 6 floats (two ends) per cut. */
  auxLines: ArrayBuffer;
}

interface Session {
  model: OrigamiModel;
  backend: SolverBackend;
  backendId: SimulatorBackendId;
  clock: SimulationClock;
  /**
   * The solver options in force: the load's, and every material push since.
   * The fold target is {@link foldPercent}, which other calls move too.
   */
  solver: SimulatorOptions;
  positionScratch: Float32Array;
  colorScratch: Float32Array;
  foldPercent: number;
  /** How this model is being looked at — see {@link SessionView}. */
  view: SessionView;
  /** How the camera takes pins and poses; fixed at load. */
  framing: SimulatorFraming;
  /** Whether its frames carry the paper as the framing measures it; fixed at load. */
  sendMeasured: boolean;
  /**
   * Present only when the panel transferred its canvas and the GPU solver was
   * selected: the solver renders straight to that canvas in the worker, so no
   * positions are transferred to the main thread. Absent means the panel draws
   * on the main thread from transferred positions (canvas-2D fallback).
   */
  gpuRender: WebglSolver | null;
  /** One per triangle: its crease-pattern face. See {@link SimulatorModelInfo.faceGroups}. */
  faceGroups: Int32Array;
  /**
   * The finished fold's layers, matched to this model's triangles, that every picture
   * and pick of it is made in; null for depth alone. See {@link SheetFoldedOrder}.
   */
  foldedOrder: FoldedOrder | null;
  /** The nodes the pins hold; null when nothing is pinned. What a pull pulls against. */
  pinnedNodes: Uint8Array | null;
  /** The faces those pins are, ascending: what a shape read names as points. */
  pinnedFaces: number[];
  /** The flat sheet's order and key, worked out the first time a shape needs it. */
  sheet: SimulatorSheet | null;
  /**
   * A pull has been let go and kept: the paper holds a pose. Not the backend's
   * `posed`, which is true from the press on, so a first pull still in the hand
   * is not yet a pose anyone can spring back from.
   */
  poseKept: boolean;
  /** What ended a pose since the last frame; reported once, then cleared. */
  poseEnded: SimulatorPoseEnd | null;
  /**
   * When this session was last spoken to, on a monotonic counter. Eviction picks
   * the least recently *used*, not the oldest loaded — with twenty windows open,
   * the oldest is simply the one placed first, which is as likely as any other to
   * be the one being looked at.
   */
  lastUsed: number;
}

/**
 * How a session is being looked at: the orbit camera, the frame it is drawn
 * into, the appearance the viewport asked for, and the model's own framing.
 *
 * Deliberately on {@link Session} rather than on the GPU renderer, even though
 * only the GPU path draws from it here. It is a property of the *view*, not of
 * whichever renderer happens to be attached — and a session that does not know
 * how it is being looked at cannot answer a question like "export this view",
 * which is exactly what happened on the canvas-2D path: `setCamera` and
 * `setRenderSettings` used to bail out early there, so the worker never learned
 * the camera at all. A fold profile forces that path even on a GPU machine.
 */
interface SessionView {
  view: OrbitView;
  /** Drawing-buffer size in device pixels. */
  width: number;
  height: number;
  settings: RenderSettings;
  /** The camera's fit: the shape as it is, eased — see {@link framing}. */
  center: [number, number, number];
  radius: number;
  fitted: boolean;
  /**
   * How the fit follows the shape as it folds (`framingFollow`); absent for a
   * folded figure, whose shape is final and whose fit is known at load.
   */
  framing?: FramingFollow;
  /**
   * When this view last actually drew, so the shared buffer can be sized from
   * the windows in use rather than from every window that exists.
   *
   * `-Infinity` until the first render: a window that has never drawn has no
   * claim on the buffer's size.
   */
  lastRenderedAt: number;
  /**
   * The camera the last frame was drawn with, in the pixels it was drawn in —
   * what a pick has to project through to answer for the picture on screen.
   */
  drawn?: CameraUniforms;
  /**
   * A folded figure's principal point, in the {@link width} × {@link height}
   * request's pixels (`Folded3dMeshCamera`). Absent for every solver session.
   */
  principal?: readonly [number, number];
}

const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  frontColor: [0.31, 0.51, 0.84],
  backColor: [0.95, 0.94, 0.9],
  mountainColor: [0.86, 0.12, 0.14],
  valleyColor: [0.11, 0.36, 0.85],
  borderColor: [0.16, 0.18, 0.2],
  lightDir: [-0.45, 0.58, 0.68],
  background: [0.05, 0.06, 0.07],
  showFaces: true,
  showEdges: true,
  lighting: true,
  edgeWidthPx: 3,
  mountainWidthPx: 3,
  valleyWidthPx: 3,
  faceAlpha: 1,
};

export interface SimulatorExportSnapshotOptions {
  token?: SimulatorSessionToken;
  /**
   * Device pixels per CSS pixel of the frame being exported. The view is held
   * in device pixels — the drawing buffer's size — and the scene is measured in
   * CSS pixels, so the same frame exports at the same size from every display.
   * Defaults to 1, which reads the buffer as CSS pixels.
   */
  devicePixelRatio?: number;
  /**
   * The view to export, when the caller knows it better than this session
   * does. Applied as {@link SimulatorWorkerApi.setCamera} and
   * {@link SimulatorWorkerApi.setRenderSettings} would be, minus the redraw.
   * The canvas-2D path never sends either — the main thread draws, so a message
   * per orbit frame would buy nothing — and without them the file was the
   * defaults at the opening camera. On the GPU path they are what was already
   * pushed, or a camera still queued behind an in-flight one, and either way
   * the newest. Of the settings only `showFaces` / `showEdges` reach the page:
   * the look comes from the style each scene is built with.
   */
  camera?: SimulatorCamera;
  settings?: RenderSettings;
}

/** What a scene of a frozen frame is built with. */
export interface SimulatorExportSceneOptions {
  /**
   * The style the page will be painted with — the app's export style or a
   * preset, with the object's overrides applied, resolved on the main thread
   * where the settings live. The scene takes its light and its widest pen.
   */
  style: PaperStyle;
  /** Mark the pieces no pixel shows: asked for only when the page drops them. */
  markHidden: boolean;
}

/** Everything a scene of a frame is built from. */
interface SceneFrame {
  positions: Float32Array;
  topology: ReturnType<typeof meshTopologyFor>;
  camera: CameraUniforms;
  sheet: ReturnType<typeof sheetExtent>;
  perspective: boolean;
  showFaces: boolean;
  showEdges: boolean;
  /** The order its layers are drawn in; null for depth alone. See {@link Session.foldedOrder}. */
  foldedOrder: FoldedOrder | null;
}

/** A frame frozen for an export dialog, with the session it came from. */
interface ExportSnapshot extends SceneFrame {
  session: Session;
  triangles: Uint32Array;
  foldPercent: number;
  sheetUvs: SheetUvs;
}

/** A model from a camera, framed in a square: a Diagram step's picture (`stillFrame`, `flatScene`, `shapeScene`). */
export interface SimulatorStillSceneOptions extends SimulatorExportSceneOptions {
  /** The camera, as a viewport's orbit holds it. */
  view: OrbitView;
  /** The square the scene is framed in, CSS px. */
  size: number;
}

/** A model in a shape a step saved (`SimulatorWorkerApi.shapeScene`). */
export interface SimulatorShapeSceneOptions extends SimulatorStillSceneOptions {
  /** The layers of the sheet's finished fold, to draw it in the order of; by depth alone when null. */
  foldedOrder: SheetFoldedOrder | null;
}

/** A live session's model where it is now (`SimulatorWorkerApi.sessionCapture`). */
export interface SimulatorSessionCaptureOptions extends SimulatorStillSceneOptions {
  token: SimulatorSessionToken;
  /**
   * Keep a pull in the hand first, as letting go would, so the capture is the
   * pose the hand left rather than no shape at all (`pulling`): what leaving
   * Pose mid-drag saves. In the same call, so no frame runs between the two.
   * Changes nothing when no pull is in the hand.
   */
  keepPull?: boolean;
}

/**
 * A live session's model as it is at one moment, read in one call so no tick
 * runs between its parts: what a Diagram step shown as Simulated saves in
 * Pose (D19).
 */
export interface SimulatorSessionCapture {
  /** The model from the camera, framed as `flatScene` frames the flat sheet; null when it draws nothing. */
  scene: PaperScene | null;
  /** The shape the scene was drawn from, or why there is none (`readShape`). */
  shape: SimulatorShapeRead;
  /** Whether the solver had settled: a shape saved before it had is still on its way somewhere. */
  settled: boolean;
}

/**
 * A frame as a paper scene, in a style's light and with its widest pen; null
 * when it draws nothing. One body for an export dialog's frozen frame and a
 * session-free flat one, so the two cannot drift.
 */
function sceneOfFrame(
  frame: SceneFrame,
  { style, markHidden }: SimulatorExportSceneOptions
): PaperScene | null {
  // As the simulator draws the style: the fields its policy applies, the
  // rest at their defaults. The inline-simulation policy applies the same
  // fields, so one policy serves both surfaces here.
  const drawn = surfacePaperStyle(style, PAPER_STYLE_POLICIES.simulator);
  const scene = meshToPaperScene(frame.positions, frame.topology, frame.camera, {
    sheet: frame.sheet,
    perspective: frame.perspective,
    // A page that keeps buried faces has no use for working out which show.
    markHidden,
    lighting: drawn.light.enabled,
    lightDir: lightVector(drawn.light.azimuth, drawn.light.elevation),
    lightStrength: lightStrength(drawn.light),
    lineWidth: widestPenCssPx(drawn),
    showFaces: frame.showFaces,
    showEdges: frame.showEdges,
    foldedOrder: frame.foldedOrder ?? undefined,
  });
  return scene.items.length === 0 ? null : scene;
}

/**
 * A model's positions from a camera, framed on their own shape in a `size`
 * square, with perspective whatever the screen draws: a Diagram step's
 * picture (D19), of the flat sheet (`flatScene`), of a shape a step saved
 * (`shapeScene`) or of a live session where it is now (`sessionCapture`). One
 * framing for all, so a step captured in Pose at 0% is the picture its
 * headless 0% is, on every machine.
 */
function stillFrame(
  positions: Float32Array,
  prepared: Parameters<typeof meshTopologyFor>[0],
  sheetPositions: Float32Array,
  view: OrbitView,
  size: number,
  foldedOrder: FoldedOrder | null
): SceneFrame {
  const { center, radius } = framingOf(positions);
  const edge = Math.max(1, size);
  return {
    positions,
    topology: meshTopologyFor(prepared),
    camera: cameraUniforms(view, center, radius, edge, edge),
    sheet: sheetExtent(sheetPositions),
    perspective: true,
    showFaces: true,
    showEdges: true,
    foldedOrder,
  };
}

/**
 * Identifies one loaded model, handed back by `load` and quoted by every later
 * call.
 *
 * The worker holds a single live session, and more than one consumer can ask it
 * to load: the Simulate panel, and any of the inline simulation windows on the
 * Edit canvas. Those calls are asynchronous, so a `tick` dispatched by the
 * window that just lost focus can arrive after its successor has loaded — and
 * would otherwise be answered with the *new* model's geometry, which the caller
 * would happily draw into the old window. Quoting a token makes that arrival
 * identifiable, and it is dropped instead.
 */
export type SimulatorSessionToken = number;

/**
 * Every loaded model, newest last. Keyed by the token `load` handed back.
 *
 * Originally there was one. That was enough while an unfocused inline simulation
 * only ever had to hold still: it kept the last frame its canvas received, which
 * costs nothing. But the crease-pattern camera keeps moving underneath it — pan
 * and zoom resize the window — and a bitmap rendered for the old size is then
 * scaled, so the fold goes soft when zoomed in and its creases go to threads
 * when zoomed out.
 *
 * Re-rendering needs the mesh, and the mesh lives in solver textures, so the
 * sessions have to stay. They are cheap to keep and cheap to draw: bitmap
 * presentation means they share a single GL context, and a settled model spends
 * no solver budget. Only the focused window ticks; the rest cost a draw when the
 * camera moves them, which is the whole point.
 */
const sessions = new Map<SimulatorSessionToken, Session>();
/** Frames frozen for open export dialogs, by the id `beginExportSnapshot` handed out. */
const exportSnapshots = new Map<number, ExportSnapshot>();
let exportSnapshotId = 0;
let sessionToken: SimulatorSessionToken = 0;
/** Ticks on every session access, so eviction can order by use. */
let useCounter = 0;

/**
 * How many models stay resident: {@link MAX_LIVE_SIMULATOR_SESSIONS}, which
 * counts every view that can be open at once and the reload overlap.
 *
 * Nothing should be evicted in practice. When something is, the owner reloads on
 * its next tick (see `useSimulatorRuntime`) rather than freezing — but that is a
 * recovery path, and a cap that keeps needing it is a cap that is too small.
 */
const MAX_LIVE_SESSIONS = MAX_LIVE_SIMULATOR_SESSIONS;

/**
 * Every 3D folded figure the worker can draw, keyed by its own token.
 *
 * Deliberately **not** in {@link sessions}, and the separation is load-bearing
 * rather than tidy. `load` seeds a new simulation's camera and render settings
 * from `latestSession()?.view`, so a folded figure in that map would make the
 * next simulation open at the figure's viewpoint and colours. And
 * `evictBeyondCap` would let figures evict a live window's *solver*, which loses
 * the fold position the user scrubbed to.
 *
 * The asymmetry runs the other way too, which is why a separate cap is right
 * rather than a shared one: evicting a solver session loses state the user
 * created, so the UI refuses past `MAX_CONCURRENT_SIMULATIONS`. Evicting a mesh
 * loses nothing at all — it is pure derived data, rebuilt by one upload — so
 * eviction here needs no cooperating UI constant, which is exactly the
 * two-numbers-held-equal-by-a-comment failure the inline-simulation plan records.
 */
const meshes = new Map<Folded3dMeshToken, MeshSession>();
let meshToken: Folded3dMeshToken = 0;

/**
 * Identifies one loaded folded-figure mesh. A separate space from
 * {@link SimulatorSessionToken}: the two are never accepted by the same call, so
 * a number from one can never be read as the other.
 */
export type Folded3dMeshToken = number;

interface MeshSession {
  source: FoldedMeshSource;
  view: SessionView;
  lastUsed: number;
}

export interface Folded3dMeshInfo {
  token: Folded3dMeshToken;
  /**
   * Depth bits of the default framebuffer. The layer displacement assumes 24;
   * reported rather than assumed so 16 fails loudly instead of as unexplained
   * shimmer on deep stacks. See `folded3dMesh.ts`.
   */
  depthBits: number;
  /** True when {@link depthBits} is below what the displacement was budgeted for. */
  shallowDepthBuffer: boolean;
}

/**
 * A folded figure's camera request: the orbit and frame every window sends,
 * and where the eye's axis meets that frame (`CameraUniforms.principal`), for
 * a pane that pans the picture without moving the eye. In the request's own
 * device pixels; a frame drawn smaller than asked scales it with the frame.
 */
export interface Folded3dMeshCamera extends SimulatorCamera {
  principal?: readonly [number, number];
}

/** One drawn frame. `null` from a call means the token is no longer known. */
export interface Folded3dMeshFrame {
  bitmap: ImageBitmap | null;
  /**
   * The camera this frame was drawn with, in the pixels it was drawn in — the
   * one a pick or an overlay on this picture has to project through. Its size
   * is the bitmap's, which can be smaller than the request when the shared
   * buffer cannot hold it (`fitRenderWithin`).
   */
  camera: CameraUniforms;
}

/**
 * A simulation's frame drawn again with no solver step behind it, for a new
 * camera, new settings or a pin pointed at. Its bitmap is null when the worker
 * drew straight to a transferred canvas.
 */
export type SimulatorRedraw = Folded3dMeshFrame;

/**
 * Anything {@link renderGpu} can draw: a solver session, or a static folded mesh.
 *
 * Two members, both of which `WebglSolver` already has. Widening to this is what
 * lets a folded figure reuse the sizing, viewport-fit and Y-flipped crop below
 * it — every line of which is there because the inline-simulation work measured
 * what happens without it — with no change at all to the simulation path.
 */
interface MeshRenderSource {
  readonly drawingBufferSize: { width: number; height: number };
  render(
    camera: CameraUniforms,
    settings: RenderSettings,
    target?: WebGLFramebuffer | null,
    options?: { highlight?: boolean }
  ): void;
}

/** The most recently loaded session, for callers with no token to quote. */
function latestSession(): Session | null {
  let latest: Session | null = null;
  for (const candidate of sessions.values()) latest = candidate;
  return latest;
}

function disposeSession(token: SimulatorSessionToken): void {
  const existing = sessions.get(token);
  if (!existing) return;
  existing.backend.dispose();
  sessions.delete(token);
  for (const [id, snapshot] of exportSnapshots) {
    if (snapshot.session === existing) exportSnapshots.delete(id);
  }
}

/** Each drawn-on aux line cut's two ends where `positions` hold the paper, 6 floats per cut. */
function auxLinesWhereHeld(
  prepared: OrigamiModel['prepared'],
  positions: Float32Array
): Float32Array {
  const overlay = prepared.auxOverlay;
  if (!overlay) return new Float32Array(0);
  const placed = withVirtualVertices(positions, {
    start: prepared.vertexCount,
    nodes: overlay.nodes,
    weights: overlay.weights,
  });
  const ends = new Float32Array(overlay.pieces.length * 3);
  overlay.pieces.forEach((end, i) => {
    ends.set(
      placed.subarray((prepared.vertexCount + end) * 3, (prepared.vertexCount + end) * 3 + 3),
      i * 3
    );
  });
  return ends;
}

/**
 * Uniformly scale a fold into a unit box before it reaches the solver.
 *
 * The GPU solver is float32 end to end — positions, velocities, and the
 * `readPixels` convergence readback — while `SimulationClock` tests convergence
 * as an **absolute** `maxVelocity < 1e-5`. Those two only coexist near unit
 * scale. At an Oriedita document's own coordinates a sheet runs to ~3900 units,
 * where the float32 step is ~2.4e-4: a velocity of 1e-5 is smaller than the
 * gap between representable positions, so the model can never be *observed* to
 * settle however still it is. Every settle then runs to its 20,000-step cap with
 * a pipeline-stalling readback every 20 steps — about half a second per region
 * switch, paid again on every visit because nothing converges to cache.
 *
 * This is why the crease pattern used to be normalized on import. It no longer
 * is: segmentation, region containment and canvas placement all have to agree
 * with the document's own coordinates, so the scaling belongs here, at the one
 * boundary that actually needs it. The solver only ever needs the shape —
 * `timeStepFor` derives its step from rest lengths, and the renderer fits its
 * own camera — so nothing downstream reads these numbers as document units.
 *
 * Aspect-preserving and translation-only otherwise, so folded geometry is
 * similar to the input rather than distorted.
 */
export function foldScaledForSolver(fold: FoldDocument): FoldDocument {
  const coords = fold.vertices_coords ?? [];
  if (coords.length === 0) return fold;

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const coord of coords) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = coord[axis] ?? 0;
      if (value < min[axis]!) min[axis] = value;
      if (value > max[axis]!) max[axis] = value;
    }
  }
  const span = Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!);
  // Already unit-ish, or degenerate: leave it exactly alone rather than
  // introduce rounding for nothing.
  if (!Number.isFinite(span) || span <= 0 || (span > 0.5 && span <= 2)) return fold;

  const scaled = (coord: readonly number[]) => [
    ((coord[0] ?? 0) - min[0]!) / span,
    ((coord[1] ?? 0) - min[1]!) / span,
    ((coord[2] ?? 0) - min[2]!) / span,
  ];
  // The aux lines drawn on the paper move with it, or they come loose.
  return withAuxLinesMapped({ ...fold, vertices_coords: coords.map(scaled) }, scaled);
}

/**
 * Drop the least recently used sessions until the cap is met.
 *
 * By use rather than by age: the map is insertion-ordered, so the first entry is
 * whichever window was opened first — no more likely to be idle than any other,
 * and quite likely the one being looked at. Whatever the user is working in has
 * just ticked, so it sorts last and is the final thing to go.
 */
function evictBeyondCap(): void {
  while (sessions.size > MAX_LIVE_SESSIONS) {
    let victim: SimulatorSessionToken | undefined;
    let oldestUse = Infinity;
    for (const [token, session] of sessions) {
      if (session.lastUsed < oldestUse) {
        oldestUse = session.lastUsed;
        victim = token;
      }
    }
    if (victim === undefined) break;
    disposeSession(victim);
  }
}

/**
 * Drop the least recently drawn meshes until the cap is met.
 *
 * Safe in a way {@link evictBeyondCap} is not: a mesh is derived entirely from a
 * render model the main thread still holds, so losing one costs a re-upload and
 * nothing else. The owner notices on its next draw — which answers `null` — and
 * loads it again.
 */
function evictMeshesBeyondCap(): void {
  while (meshes.size > MAX_LIVE_FOLDED_MESHES) {
    let victim: Folded3dMeshToken | undefined;
    let oldestUse = Infinity;
    for (const [token, mesh] of meshes) {
      if (mesh.lastUsed < oldestUse) {
        oldestUse = mesh.lastUsed;
        victim = token;
      }
    }
    if (victim === undefined) break;
    disposeMesh(victim);
  }
}

function disposeMesh(token: Folded3dMeshToken): void {
  const existing = meshes.get(token);
  if (!existing) return;
  existing.source.dispose();
  meshes.delete(token);
}

/** The mesh behind `token`, or null once it has been released or evicted. */
function meshFor(token: Folded3dMeshToken): MeshSession | null {
  const mesh = meshes.get(token) ?? null;
  if (mesh) mesh.lastUsed = ++useCounter;
  return mesh;
}

/**
 * Prepared models kept across loads, keyed by the caller's `modelKey`.
 *
 * Bounded, because a prepared model is the triangulated mesh plus its adjacency
 * — tens of megabytes on a large crease pattern — so an unbounded cache would
 * simply move the memory problem rather than solve it. Four is enough to make
 * alternating between a handful of open windows feel instant.
 */
const preparedModels = new PreparedModelCache(4);

/**
 * Set when the live session's GL context is lost, and cleared by the next
 * successful load.
 *
 * A lost context does not throw — GL calls become no-ops and reads return
 * zeros — so the solver would go on "converging" a flat, motionless mesh and the
 * panel would show a settled fold that is simply wrong. Failing every subsequent
 * call with this message routes it to the runtime's error state instead, which
 * is the only honest thing to show.
 */
let sessionFailure: string | null = null;

/**
 * The surface the GPU solver's context lives on, and how its frames get out.
 *
 * `'canvas'` — the caller transferred its own canvas via
 * `transferControlToOffscreen`. The worker draws straight to it and nothing
 * crosses back. One canvas can only be transferred once, so it is held here and
 * reused across model reloads.
 *
 * `'bitmap'` — the worker owns a private OffscreenCanvas and hands each frame
 * out as an ImageBitmap. This costs one transfer per frame, and buys the thing
 * inline windows need: **one** GL context serving any number of on-screen
 * surfaces, because the receiving canvases take a `bitmaprenderer` context,
 * which is not a WebGL context and so does not count against the four a worker
 * gets. Measured at 0.011ms per 512px frame — see `__simCapabilityProbe`.
 */
type PresentMode = 'canvas' | 'bitmap';

let renderCanvas: OffscreenCanvas | null = null;
let presentMode: PresentMode = 'canvas';

export interface PerfSnapshot {
  windowMs: number;
  backend: SimulatorBackendId;
  gpuRender: boolean;
  /** GPU draws issued this window (settle/tick + every setCamera/setRenderSettings). */
  renders: number;
  renderAvgMs: number;
  renderMaxMs: number;
  /** Reallocating the shared drawing buffer. Near zero once it has grown. */
  resizeAvgMs: number;
  /** Issuing the GL commands — the actual drawing. */
  drawAvgMs: number;
  /**
   * `createImageBitmap` — cropping the frame out of the shared canvas.
   *
   * The cost that does not have to scale with the window: a browser able to copy
   * a sub-rect on the GPU charges for the crop, one that cannot snapshots the
   * whole drawing buffer. Compare against {@link PerfSnapshot.canvas}.
   */
  snapshotAvgMs: number;
  snapshotMaxMs: number;
  /** Device-pixel size the window asked for, uncapped. */
  request: { width: number; height: number };
  /**
   * The largest size *any* live session or mesh currently wants — what the
   * buffer is actually sized from.
   *
   * Separate from {@link PerfSnapshot.request}, which is only the window that
   * drew last, because the two answer different questions and the gap between
   * them is the interesting part: a small `request` against a large `canvas`
   * says the buffer is being held up by something, and only this says by how
   * much and therefore whether the shrink policy is wrong or is being fed a
   * stale size by a window that is not drawing.
   */
  peak: { width: number; height: number };
  /** The shared render canvas. */
  canvas: { width: number; height: number };
  /** What GL actually backed it with, which the browser may clamp. */
  buffer: { width: number; height: number };
  /** The sub-rect actually rendered and cropped out. */
  crop: { width: number; height: number };
  /** setCamera calls this window — the orbit/zoom message rate. */
  cameraCalls: number;
  /** Solver ticks (budgeted frames) this window. */
  ticks: number;
  /** Models resident in the worker. Only the focused one ticks; the rest draw. */
  liveSessions: number;
  /**
   * Folded-figure meshes resident in the worker.
   *
   * A separate field rather than folded into `liveSessions`, because the two
   * cost different things: a session is a solver, a mesh is three textures and
   * two programs. `renders` and `renderAvgMs` above *do* count both, since they
   * are draws on one shared context and splitting them would misreport what that
   * context is doing.
   */
  liveMeshes: number;
  solveAvgMs: number;
  solveMaxMs: number;
  stepsTotal: number;
}

/** Distribution of one timing series, in ms. */
export interface GlBenchStat {
  p50: number;
  p95: number;
  max: number;
  mean: number;
}

/**
 * One arm of the context-attribute experiment.
 *
 * Carries the sizes as well as the timings, because a result is only meaningful
 * against the buffer it was measured at — and the sizes are what prove the arms
 * were comparable rather than accidentally measured at different buffers.
 */
export interface GlBenchResult {
  /**
   * Fraction of the frame that was actually painted, 0 to 1.
   *
   * The honesty check. A blank frame is fast, so timings alone can rank a
   * configuration that renders nothing as the winner — see `measureCoverage`.
   */
  coverage: number;
  attributes: { antialias: boolean; preserveDrawingBuffer: boolean };
  frames: number;
  request: { width: number; height: number };
  canvas: { width: number; height: number };
  buffer: { width: number; height: number };
  crop: { width: number; height: number };
  draw: GlBenchStat;
  /** `createImageBitmap`. Watched as closely as `draw`: a change that merely
   * moves cost from one to the other is not a win, and only the pair can tell. */
  snapshot: GlBenchStat;
  /** Reallocating the shared buffer — the price of sizing it to the caller. */
  resize: GlBenchStat;
  /** Wall time for the whole render call — the number that has to come down. */
  total: GlBenchStat;
}

/**
 * Fraction of the cropped frame that actually got painted, 0 to 1.
 *
 * A timing harness cannot see the failure mode this codebase has already been
 * bitten by: when the drawing buffer is larger than the browser will back, GL
 * reports no error, `isContextLost()` stays false, and `createImageBitmap`
 * hands back a fully transparent image. Every window blanks at once and every
 * measurement looks fine, because drawing nothing is fast.
 *
 * So a bench that only reports milliseconds can award first place to a
 * configuration that renders nothing at all. This is the guard: any arm whose
 * coverage is zero produced no pixels and its timings mean nothing.
 */
async function measureCoverage(source: MeshRenderSource, state: SessionView): Promise<number> {
  const bitmap = await renderGpu(source, state);
  if (!bitmap) return 0;
  try {
    const probe = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = probe.getContext('2d');
    if (!context) return 0;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let painted = 0;
    // Every 64th pixel: this runs once per arm, and a blank frame is blank
    // everywhere, so a full scan of four megapixels buys nothing.
    for (let i = 3; i < data.length; i += 4 * 64) {
      if (data[i]! > 0) painted += 1;
    }
    return painted / Math.max(1, Math.ceil(data.length / (4 * 64)));
  } finally {
    bitmap.close();
  }
}

function summarise(samples: readonly number[]): GlBenchStat {
  if (!samples.length) return { p50: 0, p95: 0, max: 0, mean: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return {
    p50: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1] ?? 0,
    mean: samples.reduce((sum, value) => sum + value, 0) / samples.length,
  };
}

// Cheap counters, always on (a few adds per op). getPerfStats() reads and
// resets them; the runtime only polls when the debug flag is set.
const ZERO_SIZE = { width: 0, height: 0 };

const perf = {
  windowStart: 0,
  renders: 0,
  renderTotalMs: 0,
  renderMaxMs: 0,
  // The three phases of a render, which the total cannot tell apart. See
  // `renderGpu`.
  resizeTotalMs: 0,
  drawTotalMs: 0,
  snapshotTotalMs: 0,
  snapshotMaxMs: 0,
  cameraCalls: 0,
  ticks: 0,
  solveTotalMs: 0,
  solveMaxMs: 0,
  stepsTotal: 0,
  // Sizes from the most recent render, not aggregates: they are step functions
  // that hold for long stretches, and what matters is the value in force.
  lastRequest: ZERO_SIZE as { width: number; height: number },
  lastCanvas: ZERO_SIZE as { width: number; height: number },
  lastBuffer: ZERO_SIZE as { width: number; height: number },
  lastCrop: ZERO_SIZE as { width: number; height: number },
};

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function resetPerf(at: number): void {
  perf.windowStart = at;
  perf.renders = 0;
  perf.renderTotalMs = 0;
  perf.renderMaxMs = 0;
  perf.resizeTotalMs = 0;
  perf.drawTotalMs = 0;
  perf.snapshotTotalMs = 0;
  perf.snapshotMaxMs = 0;
  perf.cameraCalls = 0;
  perf.ticks = 0;
  perf.solveTotalMs = 0;
  perf.solveMaxMs = 0;
  perf.stepsTotal = 0;
  // Deliberately not the `last*` sizes: they describe the state the next window
  // starts in, and zeroing them would blank the readout between renders.
}

function requireSession(): Session {
  if (sessionFailure) throw new Error(sessionFailure);
  const latest = latestSession();
  if (!latest) throw new Error('Simulator worker: no model loaded');
  return latest;
}

/**
 * The live session, or null when `token` refers to one that has been replaced.
 *
 * Callers that quote a stale token get a no-op rather than an error: being
 * superseded is the normal outcome of moving focus between inline windows, not a
 * fault worth surfacing.
 */
function sessionFor(token: SimulatorSessionToken | undefined): Session | null {
  if (sessionFailure) throw new Error(sessionFailure);
  const session = token === undefined ? latestSession() : (sessions.get(token) ?? null);
  if (session) session.lastUsed = ++useCounter;
  return session;
}

/**
 * Pick the solver backend.
 *
 * When the panel transfers its canvas (`renderCanvas`) and the model uses the
 * standard uniform fold target, the GPU solver runs *on that canvas* and renders
 * to it in the worker — positions never touch the CPU. A fold profile (our
 * addition, which the GPU path does not express), a Verlet request,
 * `preferGpu: false`, or no canvas / no WebGL2 falls back to the reference
 * solver with main-thread canvas-2D rendering.
 */
function createBackend(
  model: OrigamiModel,
  options: SimulatorLoadOptions,
  renderCanvas: OffscreenCanvas | null
): { backend: SolverBackend; backendId: SimulatorBackendId; gpuSolver: WebglSolver | null } {
  const solverOptions = options.solver ?? {};
  const hasFoldProfile = Boolean(solverOptions.foldProfile?.ranges?.length);

  // Verlet used to force the CPU backend; the GPU solver implements it now, so
  // only a fold profile (segment/sequence-step simulation) still needs the
  // reference solver.
  if (renderCanvas && options.preferGpu !== false && !hasFoldProfile) {
    try {
      if (WebglSolver.isSupported(renderCanvas)) {
        const solver = new WebglSolver(renderCanvas, model, solverOptions);
        solver.onContextLost(() => {
          sessionFailure =
            'The graphics context was lost, so the simulation stopped. Reload the model to restart it.';
        });
        return { backend: solver, backendId: 'webgl2', gpuSolver: solver };
      }
    } catch {
      // Any GPU setup failure (driver bug, lost context) falls through to the
      // reference solver rather than breaking the simulator.
    }
  }
  return {
    backend: new ReferenceSolver(model, solverOptions),
    backendId: 'reference',
    gpuSolver: null,
  };
}

/**
 * Whether a material push would change what the session's solver holds. The
 * fold target is compared with the session's own, since `setFoldPercent` and
 * `reset` move it too. A fold profile is an object, so one always counts.
 */
function changesSolver(active: Session, options: Partial<SimulatorOptions>): boolean {
  return (Object.keys(options) as Array<keyof SimulatorOptions>).some((key) => {
    if (key === 'foldProfile') return true;
    const held = key === 'foldPercent' ? active.foldPercent : active.solver[key];
    return !Object.is(held, options[key]);
  });
}

/**
 * Reuse the caller's returned buffer when it is the right size, otherwise
 * allocate. Steady state performs zero allocation; a resize costs one.
 */
function scratchFrom(recycled: ArrayBuffer | undefined, floats: number): Float32Array {
  if (recycled && recycled.byteLength === floats * 4) return new Float32Array(recycled);
  return new Float32Array(floats);
}

const api = {
  /**
   * Set the GL context attributes the *next* context will be created with.
   *
   * Only meaningful before a context exists, which in practice means before the
   * first `load` or `attachBitmapOutput`. Exists so `glBench` can cross
   * `antialias` against `preserveDrawingBuffer` on the real render path instead
   * of on a replica of it — see {@link GlContextAttributeOverrides}.
   */
  configureGl(overrides: GlContextAttributeOverrides): void {
    setGlContextAttributeOverrides(overrides);
  },

  /**
   * Render one fixed camera N times and report the distribution.
   *
   * The whole point is that it takes no gesture and no animation frame: the
   * cost under investigation is per-render, so N sequential renders measure it
   * exactly, and a scripted loop pins the camera, the buffer and the crop that a
   * hand-driven orbit would drift. It also bypasses the main thread's camera
   * coalescing by construction — that lives in the runtime hook, and this talks
   * to the session directly, so N calls really are N renders.
   *
   * Percentiles rather than a mean: the suspected cost may be charged on only
   * some frames, and an average would smear that into something that merely
   * looks like a uniformly slower renderer.
   */
  async glBench(options: {
    token?: SimulatorSessionToken;
    frames: number;
    warmup: number;
    /** Device-pixel size to request per render — what the window would ask for. */
    request: { width: number; height: number };
    /**
     * Alternate with a second size every frame.
     *
     * The worst case for sizing the buffer from the caller rather than from the
     * peak across windows: two windows in different quantisation buckets take
     * turns, so every render reallocates. Phase 1 rejected caller-sizing on
     * exactly this, before the standing cost of an oversized buffer was known —
     * so it is the trade that has to be re-priced, not re-argued.
     */
    alternateWith?: { width: number; height: number };
  }): Promise<GlBenchResult | null> {
    const active = sessionFor(options.token);
    const source = active?.gpuRender;
    if (!active || !source) return null;
    // Pinned rather than inherited: buffer size follows the largest request
    // across every live session, so leaving it to whatever the window last
    // reported is the one confound that would invalidate the comparison.
    active.view.width = options.request.width;
    active.view.height = options.request.height;

    const draw: number[] = [];
    const snapshot: number[] = [];
    const resize: number[] = [];
    const total: number[] = [];

    for (let frame = 0; frame < options.warmup + options.frames; frame += 1) {
      if (options.alternateWith) {
        const size = frame % 2 === 0 ? options.request : options.alternateWith;
        active.view.width = size.width;
        active.view.height = size.height;
      }
      const before = {
        draw: perf.drawTotalMs,
        snapshot: perf.snapshotTotalMs,
        resize: perf.resizeTotalMs,
      };
      const started = nowMs();
      // Straight at `renderGpu`, so this covers exactly the path a camera
      // message takes and nothing else.
      const bitmap = await renderGpu(source, active.view);
      const elapsed = nowMs() - started;
      // Closed immediately. 200 uncollected 2048-square bitmaps is gigabytes,
      // and the GC pressure would land inside the thing being measured.
      bitmap?.close();
      if (frame < options.warmup) continue;
      draw.push(perf.drawTotalMs - before.draw);
      snapshot.push(perf.snapshotTotalMs - before.snapshot);
      resize.push(perf.resizeTotalMs - before.resize);
      total.push(elapsed);
    }

    const buffer = source.drawingBufferSize;
    const crop = fitRenderWithin(active.view, buffer);
    return {
      coverage: await measureCoverage(source, active.view),
      attributes: glContextAttributeOverrides(),
      frames: options.frames,
      request: { ...options.request },
      canvas: renderCanvas
        ? { width: renderCanvas.width, height: renderCanvas.height }
        : { width: 0, height: 0 },
      buffer: { width: buffer.width, height: buffer.height },
      crop,
      draw: summarise(draw),
      snapshot: summarise(snapshot),
      resize: summarise(resize),
      total: summarise(total),
    };
  },

  /**
   * Whether this worker can actually render on the GPU.
   *
   * The question has to be asked *here*, because the answer differs by thread.
   * The main thread's `webglRenderSupported()` probes a `document` canvas, and on
   * WebKitGTK that says yes while a worker's OffscreenCanvas says no — so the
   * caller committing a canvas on the main-thread answer hands it to a renderer
   * that will never draw. The commitment is irreversible either way it is made
   * (`transferControlToOffscreen` puts the element in placeholder mode;
   * `bitmaprenderer` is exclusive), so the canvas-2D fallback then cannot touch
   * its own canvas: it throws `InvalidStateError` on the transferred one and
   * silently draws nothing on the bitmap one.
   *
   * Runs the same `GlCore.create` predicate `createBackend` does rather than a
   * lookalike, so the probe and the real path cannot drift apart.
   *
   * The context is explicitly released, not left to GC. Four per worker is the
   * whole budget, and a probe that kept one would evict a live session — the
   * same discipline `webglRenderSupported` follows on the main thread.
   */
  probeGpuRender(): boolean {
    if (typeof OffscreenCanvas === 'undefined') return false;
    try {
      const core = GlCore.create(new OffscreenCanvas(1, 1));
      if (!core) return false;
      core.dispose();
      core.gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Transfer a caller-owned canvas to the worker, once. The solver renders
   * straight to it and no pixels cross back.
   */
  attachCanvas(canvas: OffscreenCanvas): void {
    renderCanvas = canvas;
    presentMode = 'canvas';
  },

  /**
   * Render into a worker-private canvas and hand each frame back as an
   * ImageBitmap, instead of drawing to a transferred one.
   *
   * This is what lets many on-screen surfaces share a single GL context: the
   * receiving canvases hold `bitmaprenderer` contexts, which do not count
   * against the four WebGL contexts a worker is allowed. Resizing reuses the
   * same canvas, so switching size does not churn the context.
   */
  attachBitmapOutput(width: number, height: number): void {
    if (renderCanvas && presentMode === 'bitmap') {
      // Sized as a render is — see {@link sizeRenderCanvas}. The request can
      // grow the buffer, never shrink it below what the windows in use need.
      sizeRenderCanvas(width, height);
      return;
    }
    renderCanvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
    presentMode = 'bitmap';
  },

  load(fold: FoldDocument, options: SimulatorLoadOptions = {}): SimulatorModelInfo {
    // Open on the view the caller asked for; failing that, carry the camera and
    // render settings of the most recent session, so a model that replaces one
    // opens with the camera and palette already in use rather than the
    // defaults. The caller's answer comes first because the carry-over has a
    // gap: a session released before its replacement loads — the fold went
    // null in between — leaves nothing here to carry from. Only the fit
    // (center/radius) is model-specific and recomputed by refitOnce.
    const opening = options.view;
    const previous = latestSession()?.view;
    // A fresh load gets a fresh context, so a previous loss is no longer the
    // truth about this session.
    sessionFailure = null;
    sessionToken += 1;

    // Scaled first — see `foldScaledForSolver`.
    //
    // prepareFoldModel runs here rather than on the main thread: it is O(n)
    // heavy (earcut triangulation, edge indexing) and used to block the UI
    // before a single solver step had run. Prepared models are immutable, so a
    // keyed one is safe to share between loads; solver state is not cached and a
    // fresh backend is always built, so no fold state leaks across a switch.
    const prepareOptions = { ...(options.prepare ?? { triangulate: true }), auxLines: true };
    const prepared = options.modelKey
      ? preparedModels.get(options.modelKey, () =>
          prepareFoldModel(foldScaledForSolver(fold), prepareOptions)
        )
      : prepareFoldModel(foldScaledForSolver(fold), prepareOptions);
    const model = new OrigamiModel(prepared);
    const { backend, backendId, gpuSolver } = createBackend(model, options, renderCanvas);
    // The GPU tick is bounded by a fixed step COUNT, not a CPU-time budget. GPU
    // commands are async, so a CPU-time budget queues an unbounded pile of work
    // that the next convergence readback then has to flush in one synchronous
    // stall -- which was turning ~60 small ticks/s into ~4 giant ones. A modest
    // fixed count keeps each tick's GPU work small and the loop smooth. The CPU
    // reference solver keeps the time budget, which is correct for synchronous
    // work.
    const clock = new SimulationClock(
      gpuSolver
        ? {
            budgetMs: 1000, // effectively unlimited; the step cap is the real bound
            maxStepsPerFrame: options.gpuStepsPerTick ?? GPU_STEPS_PER_TICK,
            chunkSteps: 20,
            convergenceEpsilon: options.convergenceEpsilon,
          }
        : {
            budgetMs: options.budgetMs ?? 10,
            convergenceEpsilon: options.convergenceEpsilon,
          }
    );

    const topology = meshTopologyFor(prepared);
    const faceGroups = sourceFaceGroups(topology);

    const created: Session = {
      model,
      backend,
      backendId,
      clock,
      solver: { ...options.solver },
      faceGroups,
      positionScratch: new Float32Array(prepared.vertexCount * 3),
      colorScratch: new Float32Array(prepared.vertexCount * 3),
      foldPercent: options.solver?.foldPercent ?? 0,
      view: {
        view: opening?.camera?.view ?? previous?.view ?? { yaw: 0, pitch: 0.38, zoom: 1 },
        width: opening?.camera?.width ?? previous?.width ?? renderCanvas?.width ?? 512,
        height: opening?.camera?.height ?? previous?.height ?? renderCanvas?.height ?? 512,
        settings: opening?.settings ?? previous?.settings ?? DEFAULT_RENDER_SETTINGS,
        center: [0, 0, 0],
        radius: 1,
        fitted: false,
        framing: createFramingFollow(),
        lastRenderedAt: -Infinity,
      },
      framing: options.framing ?? 'anchor',
      sendMeasured: options.sendMeasured ?? false,
      // A fresh load counts as the most recent use, so a window that has just
      // opened is the last thing eviction would reach for rather than the first.
      lastUsed: ++useCounter,
      gpuRender: gpuSolver && renderCanvas ? gpuSolver : null,
      foldedOrder: null,
      pinnedNodes: null,
      pinnedFaces: [],
      sheet: null,
      poseKept: false,
      poseEnded: null,
    };
    sessions.set(sessionToken, created);
    evictBeyondCap();
    // Both before the first frame, so no frame ever shows the paper without them.
    applyFoldedOrder(created, options.foldedOrder ?? null);
    const restored = options.shape ? restore(created, created.foldPercent, options.shape) : null;

    const indices = prepared.indices.slice();

    // The render topology's edges: the mesh's, then any aux lines drawn on it,
    // which are flat lines (`F`) on ends of their own.
    const edgesVertices = Int32Array.from(topology.edgeIndices);
    const edgesAssignment = new Uint8Array(topology.edgeAssignments.length);
    edgesAssignment.fill(EDGE_ASSIGNMENT_CODES.indexOf('F'));
    prepared.edgesVertices.forEach((_edge, index) => {
      const code = EDGE_ASSIGNMENT_CODES.indexOf(prepared.edgesAssignment[index] ?? 'U');
      edgesAssignment[index] = code < 0 ? EDGE_ASSIGNMENT_CODES.indexOf('U') : code;
    });

    const edgeCodes = topology.edgeAssignments;
    const creaseRuns = edgeCreaseRuns(topology);
    const edgeTriangles =
      topology.edgeTriangles?.slice() ?? new Int32Array(edgeCodes.length).fill(-1);
    const virtual = topology.virtual
      ? {
          start: topology.virtual.start,
          nodes: topology.virtual.nodes.slice().buffer as ArrayBuffer,
          weights: topology.virtual.weights.slice().buffer as ArrayBuffer,
        }
      : null;

    const facesEdges = new Int32Array(prepared.faceCount * 3);
    facesEdges.fill(-1);
    prepared.facesEdges.forEach((face, faceIndex) => {
      for (let i = 0; i < 3 && i < face.length; i += 1) {
        facesEdges[faceIndex * 3 + i] = face[i] ?? -1;
      }
    });

    return transfer(
      {
        vertexCount: prepared.vertexCount,
        faceCount: prepared.faceCount,
        edgeCount: prepared.edgeCount,
        creaseCount: prepared.creaseParams.length,
        indices: indices.buffer as ArrayBuffer,
        edgesVertices: edgesVertices.buffer as ArrayBuffer,
        edgesAssignment: edgesAssignment.buffer as ArrayBuffer,
        edgeCodes: edgeCodes.buffer as ArrayBuffer,
        creaseRuns: creaseRuns.buffer as ArrayBuffer,
        virtual,
        edgeTriangles: edgeTriangles.buffer as ArrayBuffer,
        facesEdges: facesEdges.buffer as ArrayBuffer,
        sheet: sheetExtent(model.originalPositions),
        faceGroups: faceGroups.slice().buffer as ArrayBuffer,
        diagnostics: backend.readDiagnostics(),
        restored,
        backend: backendId,
        token: sessionToken,
      },
      [
        indices.buffer as ArrayBuffer,
        edgesVertices.buffer as ArrayBuffer,
        edgesAssignment.buffer as ArrayBuffer,
        edgeCodes.buffer as ArrayBuffer,
        creaseRuns.buffer as ArrayBuffer,
        edgeTriangles.buffer as ArrayBuffer,
        ...(virtual ? [virtual.nodes, virtual.weights] : []),
        facesEdges.buffer as ArrayBuffer,
      ]
    );
  },

  /**
   * Hold the given crease-pattern faces where they are, and nothing else: the
   * set replaces whatever was pinned. A face is held by fixing every node of
   * its triangles, so a crease between two pinned faces is frozen too.
   *
   * The ids must be this model's. The caller only sends pins for the model it
   * computed them against, and a token that names a replaced session answers
   * null, so ids from another model should never arrive; any that do are
   * dropped and counted rather than misapplied.
   */
  async setPinnedFaces(
    faces: readonly number[],
    token?: SimulatorSessionToken
  ): Promise<SimulatorPinResult | null> {
    const active = sessionFor(token);
    if (!active) return null;
    const { applied, dropped } = applyPins(active, faces);
    const { bitmap, camera } = active.gpuRender
      ? await renderGpuFrame(active.gpuRender, active.view)
      : { bitmap: null, camera: null };
    const result: SimulatorPinResult = { applied, dropped, bitmap, camera };
    return bitmap ? transfer(result, [bitmap]) : result;
  },

  /**
   * Draw these crease-pattern faces over every layer, in the pin tint, until
   * the next call: the pin a tool window row points at. It moves nothing, and
   * an export never shows it. Only a GPU-render session draws it; the
   * canvas-2D fallback draws its own on the main thread. Null for one of those,
   * and for a session that has gone.
   */
  async setEmphasizedFaces(
    faces: readonly number[],
    token?: SimulatorSessionToken
  ): Promise<SimulatorRedraw | null> {
    const active = sessionFor(token);
    if (!active?.gpuRender) return null;
    active.gpuRender.setEmphasisTriangles(trianglesOfFaces(active, faces));
    return drawFrame(active.gpuRender, active.view);
  },

  /**
   * The crease-pattern faces under a press or a box, against the frame this
   * session last drew — the camera it drew with and the positions as they are.
   *
   * GPU-render sessions only: the canvas-2D fallback frames and draws on the
   * main thread, so it answers its own picks there (`pickDrawnFrame`). Null
   * for a session that has not drawn, or one that has gone.
   */
  pickFaces(query: SimulatorPickQuery, token?: SimulatorSessionToken): number[] | null {
    const active = sessionFor(token);
    if (!active || !active.gpuRender || !active.view.drawn) return null;
    const positions = new Float32Array(active.model.prepared.vertexCount * 3);
    active.backend.readPositions(positions);
    return pickFacesInFrame(positions, pickTopologyOf(active), active.view.drawn, true, query);
  },

  /**
   * Grip the paper under a press and start pulling it. Refused — and answered
   * why — off the paper, on a pinned face, or with nothing pinned to pull
   * against. `drawn` is the canvas-2D path's frame; the GPU path answers against
   * the camera its own last frame used. The camera holds still until the pull
   * ends — kept, until its pose does — so the paper stays under the cursor
   * rather than the view rescaling beneath it. Null for a stale session.
   */
  beginPull(
    at: SimulatorScreenPoint,
    drawn?: SimulatorDrawnView,
    token?: SimulatorSessionToken
  ): SimulatorPullStartResult | null {
    const active = sessionFor(token);
    if (!active) return null;
    const camera = drawn?.camera ?? active.view.drawn;
    const perspective = drawn?.perspective ?? true;
    if (!camera) return { outcome: 'missed' };
    const positions = new Float32Array(active.model.prepared.vertexCount * 3);
    active.backend.readPositions(positions);
    const hit = pullHitInFrame(positions, pickTopologyOf(active), camera, perspective, at);
    const outcome = pullStartFor(hit, active.pinnedNodes);
    if (outcome !== 'pulling' || !hit) return { outcome };
    active.backend.beginPull({
      nodes: hit.nodes,
      weights: hit.weights,
      ray: pullRayInFrame(camera, perspective, at),
    });
    holdFraming(active, true);
    active.clock.invalidate();
    return { outcome };
  },

  /**
   * Draw the pull toward where the cursor is now. False when no pull is running
   * any more — the fold target moved underneath it — and null for a stale
   * session.
   */
  movePull(
    at: SimulatorScreenPoint,
    drawn?: SimulatorDrawnView,
    token?: SimulatorSessionToken
  ): boolean | null {
    const active = sessionFor(token);
    if (!active) return null;
    const camera = drawn?.camera ?? active.view.drawn;
    if (!active.backend.pulling || !camera) return false;
    active.backend.movePull(pullRayInFrame(camera, drawn?.perspective ?? true, at));
    active.clock.invalidate();
    return true;
  },

  /** Let go: keep the shape as a pose, or put the paper back. Null for a stale session. */
  endPull(outcome: PullOutcome, token?: SimulatorSessionToken): SimulatorPullEndResult | null {
    const active = sessionFor(token);
    if (!active) return null;
    return letGo(active, outcome);
  },

  /** Let a pose go: the paper springs back to the fold target. Null for a stale session. */
  releasePose(token?: SimulatorSessionToken): boolean | null {
    const active = sessionFor(token);
    if (!active) return null;
    endPose(active, 'request');
    return true;
  },

  /**
   * The paper's shape as it is now, keyed by its flat sheet (`simulatorShape.ts`),
   * or why there is none. Two readbacks on the GPU path and copies on the
   * CPU's; the sheet's order is worked out once per session. Null for a stale
   * session.
   */
  readShape(token?: SimulatorSessionToken): SimulatorShapeRead | null {
    const active = sessionFor(token);
    if (!active) return null;
    const read = shapeOf(active);
    return typeof read === 'string' ? read : transfer(read, [read.state.buffer as ArrayBuffer]);
  },

  /**
   * Put the paper in a shape at a fold target, in one call, so no frame shows
   * the one without the other:
   *
   * 1. A pose ends quietly (`poseEnded: 'restore'`, which no analytics counts).
   * 2. The fold target is set.
   * 3. With a shape, it is written, its pin points are found on the sheet and
   *    those faces pinned, and it is kept as a pose if it was one. It was at
   *    rest when read, so the solver is left settled and the paper stays
   *    exactly as written until something changes. With null, the pins are
   *    let go, the paper goes flat, and it folds to the target freely: the
   *    orientation pins left behind is not kept.
   *
   * A shape from another sheet answers `mismatch` and changes nothing. Null
   * for a stale session.
   */
  restoreShape(
    request: SimulatorRestoreRequest,
    token?: SimulatorSessionToken
  ): SimulatorShapeRestore | null {
    const active = sessionFor(token);
    if (!active) return null;
    return restore(active, request.foldPercent, request.shape);
  },

  /**
   * Move the fold target. A target that actually moves ends a pose and any pull
   * in progress: the fold control takes the paper back, however it is moved —
   * play, a scrub, a step, a jump.
   */
  setFoldPercent(percent: number, token?: SimulatorSessionToken): void {
    const active = sessionFor(token);
    if (!active) return;
    if (percent !== active.foldPercent) endPose(active, 'fold');
    active.backend.setFoldPercent(percent);
    active.foldPercent = percent;
    // A converged clock spends no budget, so a new target must un-converge it
    // or the model would simply never move to it.
    active.clock.invalidate();
  },

  setFoldProfile(profile: FoldProfile | null, token?: SimulatorSessionToken): void {
    const active = sessionFor(token);
    if (!active) return;
    active.backend.setFoldProfile(profile);
    active.clock.invalidate();
  },

  /**
   * Change what the solver is made of. A push that changes nothing does
   * nothing, the clock included: Simulate pushes the material it loaded with
   * again once the model is ready, after the opening settle, and un-settling
   * the clock for it ran the flat sheet on for a few hundred steps or for
   * none, depending on whether the runtime's loop saw the push or the settle's
   * reply last. Those steps decide which way a bistable fold goes.
   */
  setMaterial(options: Partial<SimulatorOptions>, token?: SimulatorSessionToken): void {
    const active = sessionFor(token);
    if (!active) return;
    if (!changesSolver(active, options)) return;
    active.solver = { ...active.solver, ...options };
    active.backend.setMaterial(options);
    if (options.foldPercent !== undefined) active.foldPercent = options.foldPercent;
    active.clock.invalidate();
  },

  /**
   * Back to flat — the paper *and* the target it was heading for.
   *
   * Zeroing the target here rather than leaving it to the caller is what makes
   * this safe to call. Every caller means "flat" and every one of them followed
   * this with a separate `setFoldPercent(0)`, which is a second round-trip to
   * the worker: for the frames in between, a flat sheet sat under the old
   * target with the clock freshly un-converged, so the solver drove it straight
   * back where it came from. Pressing play on a fully folded window snapped to
   * folded instead of replaying from the start.
   */
  reset(token?: SimulatorSessionToken): void {
    const active = sessionFor(token);
    if (!active) return;
    endPose(active, 'reset');
    active.backend.reset();
    active.backend.setFoldPercent(0);
    active.foldPercent = 0;
    active.clock.reset();
    measureAgain(active);
  },

  /**
   * Run one budgeted frame and return the resulting positions. The main thread
   * awaits this instead of doing the work itself, so its own frame stays free
   * regardless of how long the solve takes.
   */
  async tick(
    options: {
      withColors?: boolean;
      recycled?: ArrayBuffer;
      token?: SimulatorSessionToken;
    } = {}
  ): Promise<SimulatorFramePayload | null> {
    const active = sessionFor(options.token);
    if (!active) return null;
    const tick = active.clock.runFrame(active.backend);
    return readFrame(active, tick, options);
  },

  /**
   * Run to convergence ignoring the frame budget. Safe here in a way it never
   * was on the main thread; used for initial settle and for scrubbing to a new
   * fold target where an immediately-correct result beats an animated one.
   */
  async settle(
    maxSteps = 20_000,
    options: {
      withColors?: boolean;
      recycled?: ArrayBuffer;
      token?: SimulatorSessionToken;
    } = {}
  ): Promise<SimulatorFramePayload | null> {
    const active = sessionFor(options.token);
    if (!active) return null;
    const tick = active.clock.runToConvergence(active.backend, maxSteps);
    return readFrame(active, tick, options);
  },

  /**
   * The current folded geometry, for export. Positions are read on demand rather
   * than pushed with every frame: in GPU-render mode nothing crosses to the main
   * thread at all, so an exporter has no other way to see the fold. Triangles are
   * the solver's own (already triangulated) faces.
   */
  exportGeometry(): SimulatorExportGeometry {
    const active = requireSession();
    const { prepared } = active.model;
    const positions = new Float32Array(prepared.vertexCount * 3);
    active.backend.readPositions(positions);
    const triangles = prepared.indices.slice();
    const auxLines = auxLinesWhereHeld(prepared, positions);
    return transfer(
      {
        positions: positions.buffer as ArrayBuffer,
        triangles: triangles.buffer as ArrayBuffer,
        vertexCount: prepared.vertexCount,
        foldPercent: active.foldPercent,
        auxLines: auxLines.buffer as ArrayBuffer,
      },
      [
        positions.buffer as ArrayBuffer,
        triangles.buffer as ArrayBuffer,
        auxLines.buffer as ArrayBuffer,
      ]
    );
  },

  /**
   * Freeze the current view for an export dialog, and answer the id its
   * scenes are asked for by; null for a session that is not there.
   *
   * Here rather than on the main thread because this is where the complete
   * render state already lives: positions in the solver, the camera and
   * framing on {@link SessionView}. The positions are copied, so the solver
   * moving on — a fold still settling — changes nothing the dialog shows or
   * saves (E4 in `implementation-plans/paper-export-dialog.md`): every scene
   * of the snapshot is the frame the user opened the dialog on, the vector
   * sibling of {@link renderGpu} — same positions, same topology, same camera.
   *
   * Distinct from {@link exportGeometry}, which serves STL/OBJ and wants raw
   * geometry with no camera at all.
   */
  beginExportSnapshot(options: SimulatorExportSnapshotOptions = {}): number | null {
    const active = sessionFor(options.token);
    if (!active) return null;
    if (options.camera) {
      active.view.view = options.camera.view;
      active.view.width = options.camera.width;
      active.view.height = options.camera.height;
    }
    if (options.settings) active.view.settings = options.settings;
    const prepared = active.model.prepared;
    const positions = new Float32Array(prepared.vertexCount * 3);
    active.backend.readPositions(positions);
    // The GPU path's fit is the one on screen, following the shape. The
    // canvas-2D path frames on the main thread, where the worker cannot see
    // it, and frames the shape as it is — so fit here from the same positions
    // being exported.
    if (!active.gpuRender || !active.view.fitted) fitTo(positions, active.view);

    // The camera in CSS px: the view is held in device pixels — the drawing
    // buffer's size — and the scene is measured in CSS px, so the same frame
    // exports at the same size from every display.
    const dpr = Math.max(1, options.devicePixelRatio ?? 1);
    exportSnapshotId += 1;
    exportSnapshots.set(exportSnapshotId, {
      session: active,
      positions,
      triangles: prepared.indices.slice(),
      foldPercent: active.foldPercent,
      sheetUvs: sheetUvs(active.model.originalPositions),
      topology: meshTopologyFor(prepared),
      camera: cameraUniforms(
        active.view.view,
        active.view.center,
        active.view.radius,
        active.view.width / dpr,
        active.view.height / dpr
      ),
      sheet: sheetExtent(active.model.originalPositions),
      // The canvas-2D fallback is orthographic, so a machine drawing through it
      // exports the way its own screen looks.
      perspective: Boolean(active.gpuRender),
      showFaces: active.view.settings.showFaces,
      showEdges: active.view.settings.showEdges,
      foldedOrder: active.foldedOrder,
    });
    return exportSnapshotId;
  },

  /** Readiness is independent of whether the image preview shows any faces. */
  exportObjUnavailableReason(snapshotId: number): FoldedObjUnavailableReason | null {
    const snapshot = exportSnapshots.get(snapshotId);
    if (!snapshot) return 'expired-snapshot';
    if (!validFoldedMesh(snapshot)) return 'invalid-mesh';
    return snapshot.sheetUvs.reason;
  },

  /** Serialize the captured mesh in the worker, without consulting the live session. */
  exportObj(snapshotId: number): string | null {
    const snapshot = exportSnapshots.get(snapshotId);
    if (!snapshot || !snapshot.sheetUvs.uvs || !validFoldedMesh(snapshot)) return null;
    return foldedObj(snapshot, 'folded', snapshot.sheetUvs.uvs);
  },

  /**
   * A scene of a frozen frame, built with a style's light and widest pen, or
   * null when there is nothing to draw or the snapshot has gone. It crosses to
   * the main thread and is painted there, so a page option is a repaint with
   * no round trip.
   */
  exportScene(snapshotId: number, options: SimulatorExportSceneOptions): PaperScene | null {
    const snapshot = exportSnapshots.get(snapshotId);
    return snapshot ? sceneOfFrame(snapshot, options) : null;
  },

  /**
   * A model's scene before it folds — the flat sheet — from a camera, with no
   * session and no solver: what a Diagram step shown as Simulated shows at 0%
   * (D19). At rest a model is its original positions.
   */
  flatScene(fold: FoldDocument, options: SimulatorStillSceneOptions): PaperScene | null {
    const { prepared, originalPositions } = stillModel(fold);
    // In no order: a flat sheet's layers lie beside each other, not over.
    return sceneOfFrame(
      stillFrame(originalPositions, prepared, originalPositions, options.view, options.size, null),
      options
    );
  },

  /**
   * A model's scene in a shape it was saved in, from a camera, with no session
   * and no solver: a Diagram step shown as Simulated, given another step's
   * view (Copy view from) with nothing folded again. At the camera it was
   * saved at it is the picture {@link sessionCapture} took with the shape.
   * `mismatch` for a shape of another sheet, or of another mesh of this one,
   * as {@link restoreShape} says it.
   */
  shapeScene(
    fold: FoldDocument,
    shape: SimulatorShape,
    options: SimulatorShapeSceneOptions
  ): PaperScene | 'mismatch' | null {
    const model = stillModel(fold);
    const { prepared, originalPositions } = model;
    const solverShape = savedSolverShape(model, shape);
    if (!solverShape) return 'mismatch';
    return sceneOfFrame(
      stillFrame(
        shapePositions(model, solverShape),
        prepared,
        originalPositions,
        options.view,
        options.size,
        foldedOrderIn(model, options.foldedOrder)
      ),
      options
    );
  },

  /**
   * Where `places` on the flat sheet (`sheetSamples.ts`) are in a shape it was
   * saved in, or on the sheet itself for none, with no session and no solver:
   * the paper a view is carried by between two steps shown as Simulated.
   * `mismatch` as {@link shapeScene} says it.
   */
  shapeSamples(
    fold: FoldDocument,
    shape: SimulatorShape | null,
    places: Float32Array
  ): Float32Array | 'mismatch' {
    const model = stillModel(fold);
    const { prepared, originalPositions } = model;
    let positions = originalPositions;
    if (shape) {
      const solverShape = savedSolverShape(model, shape);
      if (!solverShape) return 'mismatch';
      positions = shapePositions(model, solverShape);
    }
    const samples = sampleSheet(
      { flat: originalPositions, positions, triangles: prepared.indices },
      places
    );
    return transfer(samples, [samples.buffer as ArrayBuffer]);
  },

  /**
   * Where `places` on the flat sheet are in a live session's model now, as
   * {@link shapeSamples} says of a saved one. Null when the session has gone.
   */
  sessionSamples(places: Float32Array, token?: SimulatorSessionToken): Float32Array | null {
    const active = sessionFor(token);
    if (!active) return null;
    const { prepared, originalPositions } = active.model;
    const samples = sampleSheet(
      {
        flat: originalPositions,
        positions: picturedPositions(active),
        triangles: prepared.indices,
      },
      places
    );
    return transfer(samples, [samples.buffer as ArrayBuffer]);
  },

  /**
   * A live session's model where the solver holds it now — its picture from a
   * camera, framed as {@link flatScene} frames the flat sheet, the shape it was
   * drawn from and whether the solver had settled — as it is this moment,
   * nothing settled first: what a Diagram step shown as Simulated saves in
   * Pose (D19). With `keepPull`, a pull in the hand is kept first. Null when
   * the session has gone.
   */
  sessionCapture(options: SimulatorSessionCaptureOptions): SimulatorSessionCapture | null {
    const active = sessionFor(options.token);
    if (!active) return null;
    if (options.keepPull && active.backend.pulling) letGo(active, 'keep');
    const { prepared, originalPositions } = active.model;
    const flat = picturedFlat(active);
    const scene = sceneOfFrame(
      stillFrame(
        picturedPositions(active),
        prepared,
        originalPositions,
        options.view,
        options.size,
        active.foldedOrder
      ),
      options
    );
    // The flat sheet's shape where the picture is the flat sheet, at rest: a
    // step saved at 0% opens on the sheet it shows.
    const shape = flat ? flatShapeOf(active) : shapeOf(active);
    const settled = flat || active.clock.converged;
    return transfer(
      { scene, shape, settled },
      typeof shape === 'string' ? [] : [shape.state.buffer as ArrayBuffer]
    );
  },

  /** Let a frozen frame go: its dialog closed. Snapshots also go with their session. */
  endExportSnapshot(snapshotId: number): void {
    exportSnapshots.delete(snapshotId);
  },

  diagnostics(): SimulatorDiagnostics {
    return requireSession().backend.readDiagnostics();
  },

  /**
   * Update the orbit camera and redraw. Called on every orbit/zoom: it runs no
   * solver work and no readback — just a re-draw with a new view — which is what
   * makes camera manipulation cheap at any model size.
   *
   * The camera is recorded whether or not a GPU renderer is attached; only the
   * redraw is skipped. On the canvas-2D path the main thread draws and there is
   * nothing to return, but the session still has to know how it is being looked
   * at — see {@link SessionView}.
   */
  async setCamera(
    camera: SimulatorCamera,
    token?: SimulatorSessionToken
  ): Promise<SimulatorRedraw | null> {
    const active = sessionFor(token);
    if (!active) return null;
    perf.cameraCalls += 1;
    active.view.view = camera.view;
    active.view.width = camera.width;
    active.view.height = camera.height;
    return active.gpuRender ? drawFrame(active.gpuRender, active.view) : null;
  },

  /** Update render settings (colours, faces/edges/lighting, x-ray) and redraw. */
  async setRenderSettings(
    settings: RenderSettings,
    token?: SimulatorSessionToken
  ): Promise<SimulatorRedraw | null> {
    const active = sessionFor(token);
    if (!active) return null;
    active.view.settings = settings;
    return active.gpuRender ? drawFrame(active.gpuRender, active.view) : null;
  },

  /**
   * Draw this sheet in the layer order of its finished fold, or by depth alone with
   * null, and redraw. Every picture and pick made of the session from here on goes by
   * it, an export's and a step's included. Only how the paper is shown changes: the
   * solve, the camera and whether the paper has settled are as they were.
   */
  async setFoldedOrder(
    order: SheetFoldedOrder | null,
    token?: SimulatorSessionToken
  ): Promise<SimulatorRedraw | null> {
    const active = sessionFor(token);
    if (!active) return null;
    applyFoldedOrder(active, order);
    return active.gpuRender ? drawFrame(active.gpuRender, active.view) : null;
  },

  /**
   * Snapshot of timing counters since the last call, then reset them. Polled by
   * the runtime when `localStorage.simPerf === '1'` and logged to the console.
   * Everything is measured in the worker, where the solve and the GPU draw
   * actually happen, so it reflects real cost rather than main-thread overhead.
   */
  getPerfStats(): PerfSnapshot {
    const now = nowMs();
    const windowMs = now - perf.windowStart;
    const snapshot: PerfSnapshot = {
      windowMs,
      backend: latestSession()?.backendId ?? 'reference',
      gpuRender: Boolean(latestSession()?.gpuRender),
      liveSessions: sessions.size,
      liveMeshes: meshes.size,
      renders: perf.renders,
      renderAvgMs: perf.renders ? perf.renderTotalMs / perf.renders : 0,
      renderMaxMs: perf.renderMaxMs,
      resizeAvgMs: perf.renders ? perf.resizeTotalMs / perf.renders : 0,
      drawAvgMs: perf.renders ? perf.drawTotalMs / perf.renders : 0,
      snapshotAvgMs: perf.renders ? perf.snapshotTotalMs / perf.renders : 0,
      snapshotMaxMs: perf.snapshotMaxMs,
      request: perf.lastRequest,
      // Read live rather than sampled at render time: it is the current state of
      // the session map, and the question it answers is what the buffer would be
      // sized to *now*.
      peak: peakRequestedSize(),
      canvas: perf.lastCanvas,
      buffer: perf.lastBuffer,
      crop: perf.lastCrop,
      cameraCalls: perf.cameraCalls,
      ticks: perf.ticks,
      solveAvgMs: perf.ticks ? perf.solveTotalMs / perf.ticks : 0,
      solveMaxMs: perf.solveMaxMs,
      stepsTotal: perf.stepsTotal,
    };
    resetPerf(now);
    return snapshot;
  },

  /**
   * Drop one model. Called when a window is closed, so its textures go with it
   * rather than waiting to be evicted by something else loading.
   */
  release(token: SimulatorSessionToken): void {
    disposeSession(token);
  },

  /**
   * Take a 3D folded figure's mesh, ready to draw. No solver, no clock, no tick
   * loop — the geometry is final, so the whole cost is one texture upload and
   * two program links.
   *
   * Returns null when there is no render surface or WebGL2 is unavailable, which
   * is a real answer: the caller keeps drawing the figure the way it does today,
   * from its stored snapshot.
   */
  loadFolded3dMesh(payload: Folded3dMeshPayload): Folded3dMeshInfo | null {
    if (!renderCanvas) return null;
    const source = FoldedMeshSource.create(renderCanvas, payload);
    if (!source) return null;
    meshToken += 1;
    const previous = latestSession()?.view;
    meshes.set(meshToken, {
      source,
      view: {
        view: { yaw: 0, pitch: 0, zoom: 1 },
        width: renderCanvas.width,
        height: renderCanvas.height,
        settings: previous?.settings ?? DEFAULT_RENDER_SETTINGS,
        center: payload.center,
        radius: payload.radius,
        // A folded figure's geometry is final, so its fit is known at load: the
        // mesh is centroid-relative and reports the same radius the figure's
        // frame was sized from. Nothing to settle and nothing to re-fit.
        fitted: true,
        lastRenderedAt: -Infinity,
      },
      lastUsed: ++useCounter,
    });
    evictMeshesBeyondCap();
    return {
      token: meshToken,
      depthBits: source.depthBits,
      // The displacement between stacked layers is budgeted against a 24-bit
      // buffer; at 16 the deepest real model's layers sit 1.01 units apart and
      // start to collide. Reported so that shows up as a fact rather than as
      // shimmer nobody can explain.
      shallowDepthBuffer: source.depthBits > 0 && source.depthBits < FOLDED_3D_REQUIRED_DEPTH_BITS,
    };
  },

  /**
   * Move a folded figure's camera and redraw it. Null once its mesh is gone.
   *
   * `fills` changes the faces it tints (`FoldedMeshSource.setFaceFills`):
   * absent keeps the ones it has, null clears them.
   */
  async setFolded3dMeshCamera(
    token: Folded3dMeshToken,
    camera: Folded3dMeshCamera,
    settings?: RenderSettings,
    fills?: SpatialFaceFills | null
  ): Promise<Folded3dMeshFrame | null> {
    const mesh = meshFor(token);
    if (!mesh) return null;
    perf.cameraCalls += 1;
    mesh.view.view = camera.view;
    mesh.view.width = camera.width;
    mesh.view.height = camera.height;
    mesh.view.principal = camera.principal;
    // Apply a coalesced camera/style update in one render, not two competing
    // bitmap requests. Existing camera-only callers retain the stored style.
    if (settings) mesh.view.settings = settings;
    if (fills !== undefined) mesh.source.setFaceFills(fills);
    return drawFrame(mesh.source, mesh.view);
  },

  /** Change a folded figure's colours or style, and `fills` as above, and redraw it. */
  async setFolded3dMeshRenderSettings(
    token: Folded3dMeshToken,
    settings: RenderSettings,
    fills?: SpatialFaceFills | null
  ): Promise<Folded3dMeshFrame | null> {
    const mesh = meshFor(token);
    if (!mesh) return null;
    mesh.view.settings = settings;
    if (fills !== undefined) mesh.source.setFaceFills(fills);
    return drawFrame(mesh.source, mesh.view);
  },

  /** Drop one mesh, when its window unmounts or its figure is deleted. */
  releaseFolded3dMesh(token: Folded3dMeshToken): void {
    disposeMesh(token);
  },

  dispose(): void {
    for (const token of [...sessions.keys()]) disposeSession(token);
    for (const token of [...meshes.keys()]) disposeMesh(token);
  },
};

async function readFrame(
  active: Session,
  tick: {
    steps: number;
    elapsedMs: number;
    converged: boolean;
    maxVelocity: number;
    recovered: SimulationRecovery | null;
  },
  options: { withColors?: boolean; recycled?: ArrayBuffer }
): Promise<SimulatorFramePayload> {
  perf.ticks += 1;
  perf.solveTotalMs += tick.elapsedMs;
  perf.stepsTotal += tick.steps;
  if (tick.elapsedMs > perf.solveMaxMs) perf.solveMaxMs = tick.elapsedMs;

  const scalars = {
    step: active.backend.stepCount,
    stepsThisTick: tick.steps,
    elapsedMs: tick.elapsedMs,
    converged: tick.converged,
    maxVelocity: tick.maxVelocity,
    foldPercent: active.foldPercent,
    maxStrain: active.backend.readDiagnostics().maxNodalStrain ?? 0,
    recovered: tick.recovered,
    posed: active.poseKept,
    poseEnded: takePoseEnded(active),
    framingHeld: active.view.framing?.held ?? false,
  };

  // GPU-render mode: the worker draws straight to the transferred canvas. No
  // positions cross to the main thread for the drawing -- the whole point of
  // this path. A host that asked for them gets the ones the framing read back
  // anyway (`sendMeasured`).
  if (active.gpuRender) {
    const { arrived, measured } = followFit(active.gpuRender, active.view, tick.converged);
    const { bitmap, camera } = await renderGpuFrame(active.gpuRender, active.view);
    const paper = active.sendMeasured && measured ? (measured.buffer as ArrayBuffer) : null;
    const payload: SimulatorFramePayload = {
      positions: null,
      colors: null,
      renderedInWorker: true,
      bitmap,
      camera,
      measured: paper,
      framed: arrived,
      ...scalars,
    };
    const moved = [bitmap, paper].filter((part) => part !== null);
    return moved.length > 0 ? transfer(payload, moved) : payload;
  }

  const floats = active.model.positions.length;
  const positions = scratchFrom(options.recycled, floats);
  active.backend.readPositions(positions);

  let colors: Float32Array | null = null;
  if (options.withColors) {
    colors = active.colorScratch;
    active.backend.readColors(colors);
    colors = colors.slice();
  }

  const transferables: ArrayBuffer[] = [positions.buffer as ArrayBuffer];
  if (colors) transferables.push(colors.buffer as ArrayBuffer);

  return transfer(
    {
      positions: positions.buffer as ArrayBuffer,
      colors: colors ? (colors.buffer as ArrayBuffer) : null,
      renderedInWorker: false,
      bitmap: null,
      camera: null,
      measured: null,
      // The canvas-2D path frames on the main thread, and redraws there until
      // its own camera arrives.
      framed: true,
      ...scalars,
    },
    transferables
  );
}

/**
 * Draw the current GPU state. No readback in either mode: the mesh is drawn from
 * a position texture, so nothing crosses to the CPU.
 *
 * Kind-agnostic by design — a running solver and a static folded mesh both
 * satisfy {@link MeshRenderSource}, and everything below this line (the
 * shared, capped and quantised canvas, the aspect-preserving viewport fit,
 * the Y-flipped crop) is the same for both because each of those exists for a
 * reason that has nothing to do with what is being drawn.
 *
 * Returns an ImageBitmap in bitmap-present mode and null when drawing straight
 * to a transferred canvas. This is the single fork between the two paths —
 * solver, camera, settings and MeshRenderer are identical either side of it.
 */
/**
 * Size the shared drawing buffer for a render.
 *
 * Two costs pull against each other. Resizing a drawing buffer reallocates it,
 * ~2.2ms and a stall on the GPU process: sized to each request, that was paid on
 * *every* render, once per frame while a window zooms and once per message when
 * two windows of different sizes take turns. And every render pays for the
 * buffer's whole area, because WebKit clears all of it after each read (see
 * {@link nextRenderCanvasSize}).
 *
 * So in bitmap mode, where the canvas is scratch shared by every window and each
 * render takes the corner it needs, the buffer grows at once, a power of two at
 * a time, while the sizes asked for are changing, and is handed back to the
 * power of two the windows in use need at most once per {@link SHRINK_HOLD_MS};
 * once their size has held for that long it is fitted to the largest. A zoom
 * reallocates it a handful of times, a long zoom out stops paying for its
 * largest size as it goes, and a view that stays one size pays for about its
 * own pixels. The fit is made by a render, so a view that only draws when it is
 * resized keeps the buffer it was drawn into until it next draws at a size that
 * has held — the first frame of an orbit or of playback. The frame is the same
 * either way: its viewport and crop come from the view, not the buffer. See
 * `implementation-plans/inline-simulation-performance.md`.
 *
 * In canvas mode it stays exact: the transferred canvas *is* the visible
 * surface, and a buffer larger than the drawing would be stretched across it by
 * the compositor.
 */
/** Floor, so a window measured mid-collapse still renders something usable. */
const MIN_BITMAP_RENDER_EDGE = 128;

/** A requested edge as the buffer can serve it: at least the floor, at most the cap. */
function servedEdge(edge: number): number {
  return Math.min(MAX_BITMAP_RENDER_EDGE, Math.max(MIN_BITMAP_RENDER_EDGE, Math.ceil(edge)));
}

/**
 * Quantised edge the *canvas* grows to while sizes are changing.
 *
 * Grow-only alone does nothing for a monotonically increasing sequence, and
 * zooming in is exactly that — every frame wants a few more pixels than the
 * last, so the buffer reallocated every frame regardless, at 3.6ms when small
 * and 95ms by the time it reached 8192. Snapped to powers of two, each axis
 * grows at most four times in a gesture.
 *
 * Deliberately *not* used for the render viewport. Quantising each axis
 * separately changes the aspect ratio — a 257x255 window would render 512x256
 * and be stretched to twice its width on the way to the screen — and setting a
 * viewport costs nothing, so there is nothing to buy by rounding it.
 */
export function bitmapCanvasEdge(edge: number): number {
  return Math.min(MAX_BITMAP_RENDER_EDGE, 2 ** Math.ceil(Math.log2(servedEdge(edge))));
}

/**
 * The step a steady buffer is fitted to.
 *
 * Fine enough that the buffer is within a few percent of the view: Pose's
 * 1900x1344 render gets 1920x1344, where its power of two, 2048x2048, ran a pull
 * in WebKit at half Simulate's frame rate. Coarse enough that a window measured
 * a pixel differently does not reallocate.
 */
const STEADY_CANVAS_STEP = 64;

/** Edge the *canvas* is fitted to once sizes have held steady. */
export function steadyCanvasEdge(edge: number): number {
  return Math.min(
    MAX_BITMAP_RENDER_EDGE,
    Math.ceil(servedEdge(edge) / STEADY_CANVAS_STEP) * STEADY_CANVAS_STEP
  );
}

/**
 * How long the largest request must hold its size before the buffer is fitted
 * to it, and how long a shrink waits after the buffer last changed size while
 * sizes are still changing.
 *
 * Grows are instant; only shrinking and fitting wait. Long enough that a
 * gesture ends first — so a zoom or a window resize fits the buffer once, not
 * once per frame — and short enough that letting go of a zoom returns the frame
 * rate before the next thing you try feels slow.
 */
const SHRINK_HOLD_MS = 750;

export function nextRenderCanvasSize(options: {
  current: { width: number; height: number };
  requested: { width: number; height: number };
  mode: PresentMode;
  /**
   * Whether the request has held its size (see {@link renderCanvasResize}): the
   * buffer is then fitted to it, shrinking as well as growing. Omitted or false,
   * it only grows, a power of two at a time — what a caller that cannot see the
   * *other* windows' sizes must ask for.
   */
  steady?: boolean;
}): { width: number; height: number } | null {
  const { current, requested, mode, steady = false } = options;
  if (mode === 'canvas') {
    const width = Math.max(1, Math.floor(requested.width));
    const height = Math.max(1, Math.floor(requested.height));
    if (current.width === width && current.height === height) return null;
    return { width, height };
  }
  if (steady) {
    // Worth a reallocation whenever it changes the size. With
    // `preserveDrawingBuffer: false`, reading the canvas each frame obliges the
    // browser to clear the whole drawing buffer before the next draw, four
    // samples deep under multisampling. That clear is the browser's — no
    // scissor of ours bounds it — and it is charged on every render for as long
    // as the buffer stays big.
    //
    // Measured in WebKit: 234x234 windows drawing into a 2048x2048 buffer cost
    // ~7ms per render against 0.69ms at 512x512, and Pose's 1900x1344 view
    // pulled at 20 frames/s in its 2048x2048 power of two against 29–30 fitted
    // to 1920x1344 (Simulate, 32–36). Chromium fast-paths the clear and shows
    // none of this, which is why it went unseen.
    const width = steadyCanvasEdge(requested.width);
    const height = steadyCanvasEdge(requested.height);
    if (current.width === width && current.height === height) return null;
    return { width, height };
  }
  // Against the served edge, so a request past the cap fits a capped buffer
  // rather than "growing" it to the size it already is.
  if (
    current.width >= servedEdge(requested.width) &&
    current.height >= servedEdge(requested.height)
  ) {
    return null;
  }
  return {
    width: Math.max(current.width, bitmapCanvasEdge(requested.width)),
    height: Math.max(current.height, bitmapCanvasEdge(requested.height)),
  };
}

/**
 * How recently a window must have drawn to have a say in the buffer's size.
 *
 * Comfortably longer than a frame, so a window being orbited or stepped always
 * counts, and comfortably shorter than a person's attention, so one that has
 * stopped stops paying for its size almost immediately.
 */
const ACTIVE_RENDER_MS = 1000;

/**
 * The largest render any window *in use* currently wants.
 *
 * The buffer is shared, so its size is a property of a set rather than of
 * whichever window is drawing now: sizing it to the caller alone makes two
 * windows of different sizes thrash it against each other on every message,
 * which is the regression `inline-simulation-performance.md` removed and which
 * this deliberately does not reintroduce.
 *
 * The set is the mistake being fixed. It was every *live* window, and liveness
 * is not use — an inline window that was zoomed large once and then left alone
 * kept its claim forever, pinning the buffer at its 2048 cap. Measured in the
 * desktop shell: the window being dragged wanted 783px, the peak said 3648, and
 * every render cost ~25ms instead of ~8ms because of a window nobody was
 * looking at. A render costs buffer area regardless of what is drawn into it,
 * so that is a tax the whole session pays for one idle neighbour.
 *
 * Recency is what distinguishes the two. A window that is drawing still gets
 * its size honoured on the frame it asks — that is what stops the thrash — and
 * one that has not drawn for {@link ACTIVE_RENDER_MS} stops holding the buffer
 * up for everyone else. Fitting still waits for the peak to hold for
 * `SHRINK_HOLD_MS`, so a window that goes quiet and comes back costs a few
 * reallocations, not a stream of them.
 */
function peakRequestedSize(at = nowMs()): { width: number; height: number } {
  const views: Array<Pick<SessionView, 'width' | 'height' | 'lastRenderedAt'>> = [];
  for (const session of sessions.values()) views.push(session.view);
  for (const mesh of meshes.values()) views.push(mesh.view);
  return activePeakSize(views, at);
}

/**
 * The peak over the views that have drawn recently, as a pure function.
 *
 * Exported and taking the views and the clock explicitly, for the same reason
 * {@link renderCanvasResize} is: the interesting half of this policy is *which
 * windows count*, and that is exactly the half a test driving the session map
 * could not reach. jsdom has no `OffscreenCanvas`, so there is no way to build
 * real sessions there at all.
 */
export function activePeakSize(
  views: ReadonlyArray<{ width: number; height: number; lastRenderedAt: number }>,
  at: number,
  activeWithinMs = ACTIVE_RENDER_MS
): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const view of views) {
    if (at - view.lastRenderedAt > activeWithinMs) continue;
    width = Math.max(width, view.width);
    height = Math.max(height, view.height);
  }
  return { width, height };
}

/**
 * The largest that what the windows in use need has been since it last
 * changed size, and since when: the clock a fit waits on (see
 * {@link renderCanvasResize} for what counts as a change). And when the buffer
 * last changed size: the clock a shrink waits on while sizes change. Carried
 * from render to render and kept by {@link renderCanvasResize}.
 */
export interface PeakHold {
  width: number;
  height: number;
  since: number;
  resizedAt: number;
}

/** A hold that has seen no request yet, so the first one starts its clock. */
export function createPeakHold(): PeakHold {
  return { width: 0, height: 0, since: -Infinity, resizedAt: -Infinity };
}

/**
 * The whole resize policy, render by render.
 *
 * Exported and taking every input explicitly — the time, the peak and the hold,
 * rather than reading a clock and a session map — because the interesting half
 * of this policy is *when the buffer is fitted*, and a test that calls
 * {@link nextRenderCanvasSize} with the flag already set proves nothing about
 * whether anything ever sets it. jsdom has no `OffscreenCanvas`, so driving
 * `sizeRenderCanvas` itself is not an option; this is the seam that makes the
 * reachable behaviour testable instead of just the leaf.
 */
export function renderCanvasResize(options: {
  current: { width: number; height: number };
  /** What the window being drawn asked for. */
  callerRequest: { width: number; height: number };
  /** The largest request across the windows in use; zeros if none has a size. */
  peak: { width: number; height: number };
  mode: PresentMode;
  /** The hold so far; its clocks restart here (see {@link PeakHold}). */
  hold: PeakHold;
  /** When this render is. */
  at: number;
}): { width: number; height: number } | null {
  const { current, callerRequest, peak, mode, hold, at } = options;
  // Canvas mode is not shared: the buffer *is* the visible surface, it must
  // match the drawing exactly or the compositor stretches it, and there is one
  // consumer. The peak is a bitmap-mode idea and consulting it here could size
  // the visible canvas to some other window's request.
  if (mode === 'canvas') {
    return nextRenderCanvasSize({ current, requested: callerRequest, mode });
  }
  // What the windows in use need: the largest of them, and the caller, which a
  // window being attached is not among yet. A peak of zero means no window has
  // been given a size yet: the caller's request stands rather than the buffer
  // collapsing to the floor.
  const need = {
    width: Math.max(peak.width, callerRequest.width),
    height: Math.max(peak.height, callerRequest.height),
  };
  // That changing size is a gesture under way — a zoom, a window being
  // resized, a window starting or stopping — and the buffer is not fitted to a
  // size that is about to change again. Told by the size it would be fitted to
  // (`steadyCanvasEdge`), so a window measured a pixel differently, back and
  // forth, is the same size; and by growing past the largest it has been since
  // the hold began, so a zoom in too slow to leave a fitted size within the
  // hold is not fitted, then grown again a frame later, once per 64 px.
  const largest = {
    width: Math.max(hold.width, need.width),
    height: Math.max(hold.height, need.height),
  };
  if (
    steadyCanvasEdge(need.width) !== steadyCanvasEdge(largest.width) ||
    steadyCanvasEdge(need.height) !== steadyCanvasEdge(largest.height)
  ) {
    hold.width = need.width;
    hold.height = need.height;
    hold.since = at;
  } else if (largest.width !== hold.width || largest.height !== hold.height) {
    hold.width = largest.width;
    hold.height = largest.height;
    hold.since = at;
  }
  // Once it has held, the buffer is fitted to it. Until then, a window that
  // needs more pixels gets them on the frame it asks, and the buffer is handed
  // back to what the windows need at most once per SHRINK_HOLD_MS, so a long
  // zoom out, or a window that draws only as it is resized, stops paying for
  // the largest size the gesture passed through.
  const next =
    at - hold.since >= SHRINK_HOLD_MS
      ? nextRenderCanvasSize({ current, requested: need, mode, steady: true })
      : (nextRenderCanvasSize({ current, requested: callerRequest, mode }) ??
        (at - hold.resizedAt >= SHRINK_HOLD_MS ? shrunkRenderCanvas(current, need) : null));
  if (next) hold.resizedAt = at;
  return next;
}

/**
 * The buffer handed back to the power of two `need` asks for while sizes are
 * changing, each axis no larger than it is (growth is the caller's, above);
 * null when that is no smaller.
 */
function shrunkRenderCanvas(
  current: { width: number; height: number },
  need: { width: number; height: number }
): { width: number; height: number } | null {
  const width = Math.min(current.width, bitmapCanvasEdge(need.width));
  const height = Math.min(current.height, bitmapCanvasEdge(need.height));
  return width === current.width && height === current.height ? null : { width, height };
}

/** The shared buffer's hold. */
const peakHold = createPeakHold();

function sizeRenderCanvas(width: number, height: number, at = nowMs()): void {
  if (!renderCanvas) return;
  const next = renderCanvasResize({
    current: renderCanvas,
    callerRequest: { width, height },
    peak: peakRequestedSize(at),
    mode: presentMode,
    hold: peakHold,
    at,
  });
  if (!next) return;
  renderCanvas.width = next.width;
  renderCanvas.height = next.height;
}

async function renderGpu(
  source: MeshRenderSource,
  state: SessionView
): Promise<ImageBitmap | null> {
  return (await renderGpuFrame(source, state)).bitmap;
}

/**
 * The camera a frame of `state` is drawn with in a `width` × `height` render:
 * the view's own, with a folded figure's principal point scaled from the
 * request's pixels to the render's, per axis, as the bitmap is stretched back
 * to the window's box. Pure, so the scaling is testable without a GL context.
 */
export function drawnCamera(
  state: Pick<SessionView, 'view' | 'center' | 'radius' | 'width' | 'height' | 'principal'>,
  width: number,
  height: number
): CameraUniforms {
  const principal = state.principal;
  // A degenerate request draws 1 px (`fitRenderWithin`); its shift is moot.
  const along = (offset: number, drawn: number, requested: number) =>
    requested > 0 ? (offset * drawn) / requested : 0;
  return principal
    ? cameraUniforms(state.view, state.center, state.radius, width, height, [
        along(principal[0], width, state.width),
        along(principal[1], height, state.height),
      ])
    : cameraUniforms(state.view, state.center, state.radius, width, height);
}

/** One frame and the camera it was drawn with, ready to transfer. */
async function drawFrame(source: MeshRenderSource, state: SessionView): Promise<Folded3dMeshFrame> {
  const frame = await renderGpuFrame(source, state);
  return frame.bitmap ? transfer(frame, [frame.bitmap]) : frame;
}

/**
 * Draw one frame and snapshot it, with the camera it was drawn with — read
 * here rather than off `state.drawn` afterwards, which a frame requested while
 * this one awaited its snapshot would already have replaced.
 */
async function renderGpuFrame(
  source: MeshRenderSource,
  state: SessionView
): Promise<{ bitmap: ImageBitmap | null; camera: CameraUniforms }> {
  // Timed as a whole. It used to start after the resize, which is exactly the
  // work that turned out to dominate — the instrumentation meant to catch this
  // could not see it.
  const started = nowMs();
  // Stamped before the resize, so this render's own size counts towards the peak
  // it is about to be sized against. Stamping afterwards would let a window's
  // first frame back be measured as though the window were still idle.
  state.lastRenderedAt = started;
  // The canvas is quantised so it rarely reallocates; the viewport inside it is
  // the window's true shape, because changing a viewport is free and the bitmap
  // is stretched to the window's box when it is presented. Rounding the viewport
  // too is what squashed the fold: a 257x255 window rendered 512x256.
  sizeRenderCanvas(state.width, state.height);
  const resized = nowMs();
  // What GL actually gave us, which is not always what the canvas was set to —
  // see {@link WebglSolver.drawingBufferSize}. Rendering or cropping past this
  // reads nothing back and shows an empty window with no error anywhere.
  const buffer = source.drawingBufferSize;
  const { width, height } = fitRenderWithin(state, buffer);
  const camera = drawnCamera(state, width, height);
  // Interactive frames carry the pinned highlight; an export never comes
  // through here, so it never does.
  source.render(camera, state.settings, null, { highlight: true });
  state.drawn = camera;
  const drawn = nowMs();
  // The render fills the viewport at the buffer's bottom-left; a bitmap's origin
  // is top-left, so the crop is measured down from the top of the buffer.
  const bitmap =
    presentMode === 'bitmap' && renderCanvas
      ? await createImageBitmap(renderCanvas, 0, buffer.height - height, width, height)
      : null;
  // render() issues GL commands but they run async on the GPU; this measures the
  // CPU-side command cost, which is what would block the worker. A readPixels
  // would be needed to time actual GPU work, and that would itself stall.
  const elapsed = nowMs() - started;
  perf.renders += 1;
  perf.renderTotalMs += elapsed;
  if (elapsed > perf.renderMaxMs) perf.renderMaxMs = elapsed;
  // Split three ways, because the total cannot distinguish the failure modes and
  // they have opposite fixes. `snapshot` is the one to watch: a browser that
  // cannot copy a sub-rect on the GPU snapshots the *whole* drawing buffer here,
  // so it scales with the shared canvas rather than with the window — and the
  // sizes below are what make that visible instead of inferred.
  perf.resizeTotalMs += resized - started;
  perf.drawTotalMs += drawn - resized;
  const snapshotMs = nowMs() - drawn;
  perf.snapshotTotalMs += snapshotMs;
  if (snapshotMs > perf.snapshotMaxMs) perf.snapshotMaxMs = snapshotMs;
  perf.lastRequest = { width: state.width, height: state.height };
  perf.lastCanvas = renderCanvas
    ? { width: renderCanvas.width, height: renderCanvas.height }
    : { width: 0, height: 0 };
  perf.lastBuffer = buffer;
  perf.lastCrop = { width, height };
  return { bitmap, camera };
}

/**
 * Frame the shape as it is, eased (`framingFollow`), and say whether the
 * camera has arrived. The positions are read back only when a measure is due —
 * a few times a second while the model moves, and once when it settles — so the
 * render path stays free of readbacks in between. `measured` is what was read
 * for this frame, null when no measure was due.
 */
function followFit(
  solver: WebglSolver,
  state: SessionView,
  settled: boolean
): { arrived: boolean; measured: Float32Array | null } {
  state.framing ??= createFramingFollow();
  let measured: Float32Array | null = null;
  const { framing, arrived } = followFraming(
    state.framing,
    nowMs(),
    () => {
      measured = new Float32Array(solver.vertexCount * 3);
      solver.readPositions(measured);
      return framingOf(measured, state.framing?.anchor);
    },
    settled
  );
  state.center = [framing.center[0], framing.center[1], framing.center[2]];
  state.radius = framing.radius;
  state.fitted = true;
  return { arrived, measured };
}

/**
 * Have the next frame measure the paper, whenever it was last measured. Paper
 * put somewhere at once — flat, or in a stored shape — can already be at rest,
 * and a shape that settled before is otherwise not measured again so soon: the
 * camera would stay on the paper as it was.
 */
function measureAgain(active: Session): void {
  (active.view.framing ??= createFramingFollow()).measuredSettled = false;
}

/** The triangles of these crease-pattern faces; ids this model does not have find none. */
function trianglesOfFaces(active: Session, faces: readonly number[]): number[] {
  const wanted = new Set(faces);
  const triangles: number[] = [];
  for (let triangle = 0; triangle < active.faceGroups.length; triangle += 1) {
    if (wanted.has(active.faceGroups[triangle]!)) triangles.push(triangle);
  }
  return triangles;
}

/**
 * Hold exactly these faces: fix their triangles' nodes, tint them, and frame
 * them as the session frames pins. Ids this model does not have are dropped
 * and counted.
 */
function applyPins(
  active: Session,
  faces: readonly number[]
): { applied: number; dropped: number } {
  const known = new Set(active.faceGroups);
  const pinned = new Set(faces.filter((face) => known.has(face)));
  const { indices, vertexCount } = active.model.prepared;
  const mask = new Uint8Array(vertexCount);
  const triangles: number[] = [];
  for (let triangle = 0; triangle < active.faceGroups.length; triangle += 1) {
    if (!pinned.has(active.faceGroups[triangle]!)) continue;
    triangles.push(triangle);
    for (let corner = 0; corner < 3; corner += 1) mask[indices[triangle * 3 + corner]!] = 1;
  }
  const nodes: number[] = [];
  for (let node = 0; node < vertexCount; node += 1) if (mask[node]) nodes.push(node);

  active.backend.setFixedNodes(nodes.length > 0 ? mask : null);
  active.pinnedNodes = nodes.length > 0 ? mask : null;
  active.pinnedFaces = [...pinned].sort((a, b) => a - b);
  active.gpuRender?.setHighlightTriangles(triangles);
  // Hold the camera to the pins from where it is framing now, so the pinned
  // region stays put on screen, unless this session frames the shape; see
  // `framePins`.
  framePins(
    (active.view.framing ??= createFramingFollow()),
    active.framing,
    nodes.length > 0 ? Uint32Array.from(nodes) : null,
    () => {
      const positions = new Float32Array(vertexCount * 3);
      active.backend.readPositions(positions);
      return positions;
    }
  );
  // Released faces have somewhere to go, and a settled clock would not let them.
  active.clock.invalidate();
  return { applied: pinned.size, dropped: new Set(faces).size - pinned.size };
}

/** Take up a finished fold's layer order, or none, for every picture and pick of a session. */
function applyFoldedOrder(active: Session, order: SheetFoldedOrder | null): void {
  active.foldedOrder = foldedOrderIn(active.model, order);
  active.gpuRender?.setFoldedOrder(active.foldedOrder);
}

/** A finished fold's layer order, matched to a model's own triangles; null for none. */
function foldedOrderIn(
  { prepared, originalPositions }: OrigamiModel,
  order: SheetFoldedOrder | null
): FoldedOrder | null {
  return order && foldedOrderOf(order, { flat: originalPositions, triangles: prepared.indices });
}

/** What a press on a session's paper is tested against: the paper as its pictures show it. */
function pickTopologyOf(active: Session): PickTopology {
  return {
    indices: active.model.prepared.indices,
    faceGroups: active.faceGroups,
    foldedOrder: active.foldedOrder ?? undefined,
  };
}

/** The flat sheet's order and key, once per session. */
function sheetOf(active: Session): SimulatorSheet {
  return (active.sheet ??= modelSheetOf(active.model));
}

/** A model's flat sheet: its order and key. */
function modelSheetOf({
  prepared,
  originalPositions,
}: Pick<OrigamiModel, 'prepared' | 'originalPositions'>): SimulatorSheet {
  return simulatorSheetOf({
    flat: originalPositions,
    triangles: prepared.indices,
    edges: prepared.edgesVertices,
    creases: prepared.creaseParams,
  });
}

/** A shape a step saved, as `model`'s solver holds one; null for a shape of another sheet, or of another mesh of this one. */
function savedSolverShape(model: OrigamiModel, shape: SimulatorShape): SolverShape | null {
  const sheet = modelSheetOf(model);
  return sheet.key !== null && sheet.key === shape.sheet ? solverShapeOf(sheet, shape.state) : null;
}

/** Where a shape has each node, as both solvers hold them: a shape is each node's way from the flat sheet. */
function shapePositions({ originalPositions }: OrigamiModel, shape: SolverShape): Float32Array {
  return originalPositions.map((flat, at) => flat + shape.offsets[at]!);
}

/**
 * A model for a step's paper with no session (`flatScene`, `shapeScene`,
 * `shapeSamples`): prepared as a load prepares one, but afresh, not through
 * `preparedModels`.
 * That small cache is the live windows', and a step's capture must not evict
 * one of theirs.
 */
function stillModel(fold: FoldDocument): OrigamiModel {
  return new OrigamiModel(
    prepareFoldModel(foldScaledForSolver(fold), { triangulate: true, auxLines: true })
  );
}

function pinSheetOf(active: Session): SimulatorPinSheet {
  return {
    flat: active.model.originalPositions,
    triangles: active.model.prepared.indices,
    faceGroups: active.faceGroups,
  };
}

/** The shape a session's paper is in; see {@link SimulatorWorkerApi.readShape}. */
function shapeOf(active: Session): SimulatorShapeRead {
  // Mid-gesture: the paper is under the cursor, not anywhere it was left.
  if (active.backend.pulling) return 'pulling';
  const { vertexCount, creaseParams } = active.model.prepared;
  if (simulatorShapeBytes(vertexCount, creaseParams.length) > SIMULATOR_SHAPE_MAX_BYTES)
    return 'too-large';
  const sheet = sheetOf(active);
  if (sheet.key === null) return 'ambiguous';
  const solverShape = createSolverShape(vertexCount, creaseParams.length);
  active.backend.readShape(solverShape);
  return {
    sheet: sheet.key,
    pins: pinPointsOf(sheet, pinSheetOf(active), active.pinnedFaces),
    posed: active.poseKept,
    state: shapeStateOf(sheet, solverShape),
  };
}

/**
 * Whether a session is its flat sheet, for a step's picture: at 0%, drawn from
 * where it started rather than from the solver's float noise around it — noise
 * that can split a face the flat sheet draws whole, so a step posed back to 0%
 * would not be the picture `flatScene` gives it. Unless something holds it off
 * the sheet: pins keep their faces where they were pinned, through a scrub
 * back to 0%, and a pull (in the hand or kept) is not the fold target.
 */
function picturedFlat(active: Session): boolean {
  return active.foldPercent === 0 && !active.backend.posed && !active.pinnedNodes;
}

/** Where a step's picture has each node of a session's model: its flat sheet ({@link picturedFlat}), or as the solver holds it. */
function picturedPositions(active: Session): Float32Array {
  if (picturedFlat(active)) return active.model.originalPositions;
  const positions = new Float32Array(active.model.prepared.vertexCount * 3);
  active.backend.readPositions(positions);
  return positions;
}

/** The flat sheet as a session's shape: every node where it started, every crease unfolded. */
function flatShapeOf(active: Session): SimulatorShapeRead {
  const read = shapeOf(active);
  if (typeof read !== 'string') read.state.fill(0);
  return read;
}

/** Put a shape on a session at a fold target; see {@link SimulatorWorkerApi.restoreShape}. */
function restore(
  active: Session,
  foldPercent: number,
  shape: SimulatorShape | null
): SimulatorShapeRestore {
  if (shape === null) {
    endPose(active, 'restore');
    applyPins(active, []);
    active.backend.reset();
    active.backend.setFoldPercent(foldPercent);
    active.foldPercent = foldPercent;
    active.clock.reset();
    holdFraming(active, false);
    measureAgain(active);
    return { pins: [], posed: false };
  }
  // Everything checked before anything changes: a mismatch leaves the paper be.
  const sheet = sheetOf(active);
  if (sheet.key === null || sheet.key !== shape.sheet) return 'mismatch';
  const solverShape = solverShapeOf(sheet, shape.state);
  const faces = facesAtPinPoints(sheet, pinSheetOf(active), shape.pins);
  if (!solverShape || !faces) return 'mismatch';

  endPose(active, 'restore');
  active.backend.setFoldPercent(foldPercent);
  active.foldPercent = foldPercent;
  active.backend.writeShape(solverShape, shape.posed);
  applyPins(active, faces);
  active.poseKept = shape.posed;
  // The restored shape is framed afresh, held by nothing.
  holdFraming(active, false);
  measureAgain(active);
  // Read at rest, so at rest: nothing steps it until something changes.
  active.clock.markSettled();
  return { pins: faces, posed: shape.posed };
}

/** Let go of a pull: keep its shape as a pose, or put the paper back; see {@link SimulatorWorkerApi.endPull}. */
function letGo(active: Session, outcome: PullOutcome): SimulatorPullEndResult {
  const pulling = active.backend.pulling;
  const { movedCreases } = active.backend.endPull(outcome);
  if (pulling && outcome === 'keep') active.poseKept = true;
  // A pose keeps the camera where the pull left it, so letting go moves
  // nothing on screen: the view follows the shape again when the pose ends.
  // A session framing the shape follows it from the moment the hand lets go.
  holdFraming(active, framingHeldAfterPull(active.framing, active.poseKept));
  active.clock.invalidate();
  return { movedCreases };
}

/**
 * End a pose and any pull in progress. Why is remembered for the next frame to
 * say only when there was a kept pose to end: a pull still in the hand that the
 * fold takes back was never one.
 */
function endPose(active: Session, why: SimulatorPoseEnd): void {
  if (!active.backend.posed && !active.backend.pulling) return;
  active.backend.releasePose();
  holdFraming(active, false);
  if (active.poseKept) active.poseEnded = why;
  active.poseKept = false;
  active.clock.invalidate();
}

function takePoseEnded(active: Session): SimulatorPoseEnd | null {
  const ended = active.poseEnded;
  active.poseEnded = null;
  return ended;
}

/** Freeze the camera's follow while a pull runs or its pose holds; see `FramingFollow.held`. */
function holdFraming(active: Session, held: boolean): void {
  (active.view.framing ??= createFramingFollow()).held = held;
}

/** Frame a set of positions, which is what makes the camera's scale meaningful. */
function fitTo(positions: Float32Array, state: SessionView): void {
  const { center, radius } = framingOf(positions);
  state.center = center;
  state.radius = radius;
  state.fitted = true;
}

export type SimulatorWorkerApi = typeof api;

/**
 * Re-exported for the tests that pinned them here. `sheetExtent` lives in the
 * simulator package now, beside the renderer that erodes by it; the pen width
 * with the painter.
 */
export { sheetExtent };
export { widestPenCssPx } from '../lib/paper/paperSvg';

/**
 * The worker API as a plain object, usable without a Worker.
 *
 * `simulatorWorker.ts` is a three-line comlink wrapper around this, which keeps
 * the session logic testable in jsdom (where `Worker` does not exist) and
 * runnable in Node.
 */
export function createSimulatorSession(): SimulatorWorkerApi {
  return api;
}
