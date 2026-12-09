import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useKeptAtCommit } from '../../../hooks/useKeptAtCommit';
import { useRenderLoopGuard } from '../../../hooks/useRenderLoopGuard';
import {
  frontmostFaceAt,
  multiplyMat3,
  viewRotationFor,
  type CameraUniforms,
  type Mat3,
  type PickTopology,
} from '@treemaker/origami-simulator';
import { trackFoldViewOrbited } from '../../../analytics/trackFold';
import type { CpSurfaceOrbit } from '../../../cp-workspace/surface/cpSurfaceInput';
import type {
  PaperPanePictureHost,
  PaperPanePictureShown,
} from '../../../cp-workspace/surface/PaperPane';
import type { CpSurfacePaperFrame } from '../../../cp-workspace/surface/useCpSurface';
import type { UserBounds } from '../../../cp-workspace/renderer/camera';
import type { ViewTransform } from '../../../cp-workspace/renderer/types';
import type { Point } from '../../../lib/geometry';
import type { PaperScene } from '../../../lib/paper/paperScene';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import { pickSkinsMesh } from '../../../paper3d/folded3dSkinsPick';
import { pickSpatialMesh } from '../../../paper3d/folded3dSpatialScene';
import { folded3dWindowRenderSettings } from '../../../paper3d/folded3dWindow';
import type { SimulatorOrbitView } from '../../../paper3d/orbit/simulatorOrbit';
import { useOrbitCamera, type OrbitViewCubeBinding } from '../../../paper3d/orbit/useOrbitCamera';
import type { Folded3dMesh } from '../../../paper3d/folded3dMesh';
import type {
  Folded3dMeshFrameSource,
  Folded3dMeshRuntime,
} from '../../../paper3d/useFolded3dMeshRuntime';
import type { SpatialFaceFills } from '../../../paper3d/spatialFaceFills';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import type { FoldPlacedDrawn } from './foldPlacedMap';
import type { FoldPlacedMesh } from './foldPlacedMesh';
import type { RenderSettings } from '@treemaker/origami-simulator';
import { simulatorDevicePixelRatio } from '../../../simulator/simulatorDevicePixelRatio';
import { useWorkerGpuSupport } from '../../../simulator/workerGpuSupport';
import {
  releaseSimulatorClient,
  retainSimulatorClient,
} from '../../../store/workspaceStore/simulatorRuntime';
import { foldStepLandsAtTurnView, type FoldTurn3d } from '../../document/foldSequenceDocument';
import { useFoldSessionState } from '../../session/useFoldSession';
import { useFoldTools } from '../../tools/foldToolState';
import { foldRingsSource, type FoldRingsBinding } from '../../tools/rotate/foldRingsSource';
import { FOLD_RING_RADIUS } from '../../tools/rotate/foldRotateRings';
import { FOLD_TURN_NONE } from '../../tools/rotate/foldTurnGimbal';
import {
  foldPendingTurnOf,
  foldTurnPendingOn,
  useFoldTurnPending,
  type FoldTurnPicture,
} from '../../tools/rotate/foldTurnPending';
import { foldedDisplayOffset } from '../foldPaneScenes';
import type { FoldStateView } from '../useFoldStateView';
import { clearFoldEye, foldEyeMemo, foldOrbitOf, setFoldOrbit } from './foldOrbitStore';
import { FOLD_ORBIT_INPUT } from './foldOrbitInput';
import { foldPaneSwitch, type FoldPaneLast, type FoldSwitchPivot } from './foldPaneSwitch';
import {
  FOLD_TOP_VIEW,
  FOLD_TURNTABLE,
  IDENTITY,
  applyMat3,
  displayToOrbitDirection,
  dot,
  foldFlatHomography,
  foldHomeOrient,
  foldHomeRotation,
  foldHomographyCss,
  foldOrbitAnglesOf,
  foldOrbitAnglesOfView,
  foldOrbitRotation,
  foldOrbitView,
  foldPlacedBounds,
  foldPlacedCamera,
  foldPlacedCameraUniforms,
  foldPointerInDrawnFrame,
  foldUntiltedHomeRotation,
  kernelDirectionToModel,
  kernelToModel,
  type FoldKernelFrame,
  type FoldOrbitAngles,
  type FoldPaneFrame,
  type FoldPlacedCameraRequest,
  type FoldPlacedPivot,
  type Vec3,
} from './foldPlacedCamera';
import {
  foldPlacedCpuCuts,
  foldPlacedCpuScene,
  foldUserPointOf,
  sameFoldPlacedCpuPicture,
  type FoldPlacedCpuInputs,
} from './foldPlacedCpuScene';
import { foldFramePivot, foldFramedMesh, foldFrameReach } from './foldCameraFrame';
import { foldFloorHeight, foldFloorSource, foldFloorUp, type FoldFloorBinding } from './foldFloor';
import { foldPlacedMesh } from './foldPlacedMesh';
import { foldPosedMesh } from './foldPlacedSpread';
import {
  FOLD_TURN_VIEW,
  foldEyeDirection,
  foldLandedDefaultView,
  foldOrbitTurnAt,
  foldRaisedHinge,
  foldSnapAt,
  isFoldOrbitStill,
} from './foldPlacedViews';
import { foldShownFrameMotion, foldShownKey, type FoldShownAt } from './foldShownFrames';
import {
  registerFoldViewVerbs,
  type FoldFacePaperAt,
  type FoldResetViewTo,
  type FoldViewVerbs,
} from './foldViewVerbs';
import { useFoldCameraFrame } from './useFoldCameraFrame';
import { useFoldPlacedSpread, type FoldPlacedSpread } from './useFoldPlacedSpread';
import { useFoldPlacedTurn, type FoldPlacedTurnWindow } from './useFoldPlacedTurn';

/** How long the camera takes to turn into 3D and back, and to turn a model over: about a quarter second (D9). */
export const FOLD_VIEW_TWEEN_MS = 250;

/** A frame at 60 Hz: the main-thread picture is built at most once in this long, the rest at the next frame. */
const FOLD_CPU_FRAME_MS = 16;

/**
 * What the pane asks of the 3D paper core's runtime: the camera of each
 * frame, and a redraw at the same camera once the frame it painted is gone
 * (a flat state a preview keeps 3D clears it, and drops frames).
 */
export type FoldPlacedRuntime = Pick<Folded3dMeshRuntime, 'setCamera' | 'invalidate'>;

/**
 * How a 3D state is drawn: `gpu` by the core's runtime in the simulator's
 * worker; `cpu` as the core's vector scene on the pane's own main-thread
 * canvas, where the worker cannot draw (the worker-GPU probe says no, as on
 * WebKitGTK, or a mesh it was handed failed to load); null while the probe
 * has not answered.
 */
export type FoldPlacedDrawer = 'gpu' | 'cpu' | null;

/**
 * The main-thread picture of a 3D state (the `cpu` drawer): a scene in the
 * pane's user space, which `PaperPane` paints. Published outside React, so
 * an orbit frame re-renders the pane and nothing above it. `shown` is null
 * before the first frame, and its scene null where the vector scene could
 * not be built (the pane says 3D cannot be drawn here).
 */
export interface FoldPlacedCpuPicture {
  subscribe: (listener: () => void) => () => void;
  shown: () => { scene: PaperScene | null } | null;
}

/**
 * The 3D layer `PaperPane` draws under its transparent tool canvas: the
 * view (`FoldPlacedPaper`) runs the core's runtime on `mesh` in `settings`,
 * paints each frame through `paint`, and attaches the runtime while it is
 * mounted; the 2D camera's frames come in through `onFrame`. On the `cpu`
 * drawer no runtime runs: the pane paints `cpu`'s scene itself.
 */
export interface FoldPlacedLayer {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onFrame: (frame: CpSurfacePaperFrame) => void;
  mesh: Folded3dMesh;
  settings: RenderSettings;
  /** A frame of the runtime's, with the camera it was drawn at and the mesh and settings it was drawn from. */
  paint: (bitmap: ImageBitmap, camera: CameraUniforms, drawn?: Folded3dMeshFrameSource) => void;
  attach: (runtime: FoldPlacedRuntime | null) => void;
  drawer: FoldPlacedDrawer;
  cpu: FoldPlacedCpuPicture;
  /** The runtime could not load the mesh (no GPU there after all): the `cpu` drawer takes over. Stable. */
  failed: () => void;
  /**
   * Colour laid over chosen faces of the mesh (`setFaceFills`; on the `cpu`
   * drawer the painter's per-face inks, its picture cut where a fill is
   * clipped): the tool's tint, paper of other planes than the picks' dimmed,
   * refused ink. Kept while the camera turns, so it turns with the model.
   */
  fills: SpatialFaceFills | null;
  /**
   * The floor under the paper (`implementation-plans/fold-3d-hold-still.md`,
   * L31), as the frame on screen shows it: the 3D state's, at the paper's
   * lowest point, or the table under a flat state a preview keeps 3D. Stable.
   */
  floor: FoldFloorBinding;
}

/**
 * The frame on screen once the camera has settled on it (no drag turning it,
 * no turn in flight, the frame the pane last asked for): what the 3D picks'
 * map is built at (`foldPlacedMap`), with the state and mesh it shows — the
 * state's mesh as built, and the mesh as drawn (`mesh`, its spread posed).
 * A new pose of the spread is a new settled frame.
 */
export interface FoldPlacedSettled extends FoldPlacedDrawn {
  scene: FoldPlacedScene;
  built: FoldPlacedMesh;
}

/** What the folded pane needs to draw and turn a 3D state. */
export interface FoldPlacedPane {
  /** Whether the pane is 3D: the predicate's answer, held until the flat state's own picture is in. */
  placed: boolean;
  /** The 3D layer, while a 3D state is drawn; null otherwise. */
  layer: FoldPlacedLayer | null;
  /**
   * The floor on the way back to 2D (L31), when the 3D layer that carries it
   * is gone: the table under the flat picture as the camera turns it to the
   * top view, fading out as the eye comes over it. The pane mounts it under
   * the moved picture. Null otherwise, and never with a 3D layer. Stable
   * while it is not null.
   */
  floor: FoldFloorBinding | null;
  /** What the flat painter draws: the flat state shown, the last one while the entry crossfades, nothing over a 3D state. */
  paperScene: PaperScene | null;
  /** Where the pane's frame is shown while a 3D state is drawn: its display offset. Null otherwise. */
  offset: Point | null;
  /** What Fit frames while a 3D state is drawn: its bounding sphere, the same at every orbit. Null otherwise. */
  contentBounds: UserBounds | null;
  /** Which 3D state is drawn, for the pane's keep-in-view across steps (`useCpSurface`); null otherwise. */
  keepInViewKey: string | null;
  /** The pane's orbit mode (`cpSurfaceInput`): stable; on while 3D. */
  orbit: () => CpSurfaceOrbit | null;
  /** The pane's canvas, read for Face this paper: where it is, and where the pointer was over it. Stable. */
  onCanvas: (canvas: HTMLCanvasElement | null) => void;
  /**
   * The flat picture moved (`PaperPane`'s `picture`): turned by the camera
   * while a flat state is shown 3D (the hand-off back to 2D, a preview kept
   * 3D), faded while a 3D state comes in. Stable.
   */
  picture: PaperPanePictureHost;
  /** A press on the pane: a camera still turning in or out settles where it was going. Stable. */
  settle: () => void;
  /** A drag is turning the model: the pane's overlays hide until it settles. */
  orbiting: boolean;
  /**
   * The camera has turned past the frame the picks were last placed at (a
   * tween, a view verb), or is turning the flat picture back to the top view:
   * the pane's overlays hide until it settles there.
   */
  turning: boolean;
  /** The settled frame on screen, while a 3D state is drawn; null otherwise. */
  settled: FoldPlacedSettled | null;
  /** The view cube's binding, while the pane is 3D on a wide pane; null otherwise. */
  cube: OrbitViewCubeBinding | null;
  /** The 3D view verbs while the pane is 3D (the ⋯ menu's rows, the keys); null otherwise. */
  verbs: FoldViewVerbs | null;
  /** The 3D state's layer spread (D17): `unavailable` where it cannot spread, which the pane says. */
  spreadStatus: FoldPlacedSpread['status'];
  /**
   * The Rotate tool's rings on a 3D state (`implementation-plans/fold-3d-hold-still.md`,
   * section 5), while its own picture is up and the camera has settled into
   * 3D; null otherwise.
   */
  rings: FoldRingsBinding | null;
  /** What the 3D Rotate window shows and sets, while Rotate is in hand on a 3D state; null otherwise. */
  turnWindow: FoldPlacedTurnWindow | null;
}

/** The paper's triangles, as `frontmostFaceAt` reads them: which face each is does not matter, only that it is paper. */
function coverageTopology(mesh: Folded3dMesh): PickTopology {
  const indices = mesh.topology.faceIndices;
  return { indices, faceGroups: new Int32Array(indices.length / 3) };
}

/** A tilt as a key: two equal tilts are one home. */
const tiltKeyOf = (tilt: readonly (readonly number[])[] | undefined) =>
  tilt ? tilt.map((row) => row.join(',')).join(';') : '';

const sameMat3 = (a: Mat3 | undefined, b: Mat3) =>
  a !== undefined && a.every((value, k) => value === b[k]);

type Phase = 'flat' | 'entering' | 'placed' | 'leaving';

/** Where the pivot is drawn at one end of a tween: a point of the display frame, or a device px of the pane. */
type PivotEnd = { display: Vec3 } | { device: readonly [number, number] };

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const easeInOut = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;

/** Where the camera is a fraction `progress` of the way from one orbit to another. */
type OrbitPath = (from: FoldOrbitAngles, to: FoldOrbitAngles, progress: number) => FoldOrbitAngles;

function paneDevice(frame: FoldPaneFrame, point: Vec3): [number, number] {
  const { origin, ex, ey } = frame.view;
  return [
    origin[0] + point[0] * ex[0] + point[1] * ey[0],
    origin[1] + point[0] * ex[1] + point[1] * ey[1],
  ];
}

const pivotDevice = (frame: FoldPaneFrame, end: PivotEnd): readonly [number, number] =>
  'device' in end ? end.device : paneDevice(frame, end.display);

/** The room a camera is turned in: its orbit's angles alone, the 2D camera's roll included (`foldOrbitRotation`). */
const roomOf = ({ view }: FoldPlacedCameraRequest): Mat3 =>
  foldOrbitRotation({ yaw: view.yaw, pitch: view.pitch, roll: view.roll ?? 0 });

/** The newest value that was not null, kept across renders where it is, as of the last commit. */
function useLastPresent<T>(value: T | null): T | null {
  return useKeptAtCommit<T>((last) => value ?? last);
}

/**
 * The folded pane's 3D side (`implementation-plans/fold-3d-folds.md`, "The
 * pane turns 3D", "The 3D paper core", step 5): the 3D paper as the pane's
 * external layer, drawn by the core's GPU runtime from the state's spatial
 * scene at rest, under the style's light, in Edit's perspective; the orbit
 * camera (`useOrbitCamera` with D9's input policy) over the pane's own 2D
 * camera through the adapter (`foldPlacedCamera`); the per-sequence orbit
 * store; and the switch between 2D and 3D, which `foldPaneSwitch` decides
 * and this runs:
 *
 * - into 3D, a tween from the top view — where the 3D picture lies exactly
 *   where the flat painter's did (D15, D16) — to the kept orbit or the
 *   state's default view, the last flat picture fading out over it;
 * - across 3D states, the orbit kept relative to the home camera, a re-base
 *   followed; where the home camera turned (Turn over, Rotate), a tween from
 *   the picture on screen to that orbit;
 * - back to 2D, a tween to the top view of the flat painter's own picture,
 *   turned by the camera (`foldFlatHomography`: a flat state lies in one
 *   plane, so its picture under the camera is a projective map of itself),
 *   until it lies face on and the flat painter carries on unchanged.
 *
 * The 3D picture stays up until the next state's own picture is in, flat or
 * 3D, as the flat painter's does. Its layers spread as the step's spread
 * says (D17, `useFoldPlacedSpread`). Where the worker cannot draw, the same
 * picture at the same camera is the core's vector scene on the pane's own
 * canvas (`foldPlacedCpuScene`).
 */
export function useFoldPlacedPane(options: {
  view: FoldStateView;
  sequenceId: string;
  style: PaperStyle;
  /** What the flat painter would draw now (`useFoldCanvasPaint`'s folded scene). */
  flatScene: PaperScene | null;
  /** The phone layout: no cube. */
  phone: boolean;
  /** The spatial spread amount the step's spread draws a 3D state at (`foldPlacedSpreadAmount`); 0 for none. */
  spread?: number;
  /** Colour laid over chosen faces of the mesh, for as long as it is drawn. */
  faceFills?: SpatialFaceFills | null;
  /** Told each frame the camera settles on (`settled`), for the picks' map: held above, where the tools read it. */
  onSettled?: (settled: FoldPlacedSettled) => void;
}): FoldPlacedPane {
  const { view, sequenceId, style, flatScene, phone, spread: spreadAmount = 0 } = options;
  const faceFills = options.faceFills ?? null;
  const placed = view.placed === true;
  const flatShown = view.flatShown === true;
  const placedShown = view.placedShown === true;
  const pictureless = view.pictureless === true;
  const steps = useFoldSessionState((snapshot) => snapshot.sequence?.steps ?? null);
  const nodes = useFoldSessionState((snapshot) => snapshot.nodes);

  // 3D until the flat state's own picture is in: the last 3D picture stays up meanwhile.
  // Not for a step that can have no picture: none is coming, and the pane shows none.
  const scene3d = useLastPresent(view.placedScene ?? null);
  const guardHeld = useRenderLoopGuard('useFoldPlacedPane held');
  const [held, setHeld] = useState(placed);
  if (placed && !held) setHeld(guardHeld(true));
  else if (!placed && held && (flatShown || pictureless || scene3d === null))
    setHeld(guardHeld(false));
  const on = placed || held;

  const flipped = view.summary?.view.flipped ?? false;
  const rotation = view.summary?.view.rotation ?? 0;
  const tilt = view.summary?.view.tilt;
  const tiltKey = tiltKeyOf(tilt);
  // E's key: what keeps the camera's frame (`foldNextFrame`), which a 3D turn's tilt leaves alone (L14).
  const frameKey = `${flipped}|${rotation}`;
  // H's key: the home and the switch see a 3D turn (fold-3d-hold-still.md §5, "Why the landing equals the preview").
  const homeKey = tiltKey ? `${frameKey}|${tiltKey}` : frameKey;
  const home = useMemo(
    () => foldHomeRotation(tilt ? { flipped, rotation, tilt } : { flipped, rotation }),
    // The tilt is read through its key: an equal tilt is the same home.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flipped, rotation, tiltKey]
  );
  // E, the home without the tilt: the pivot is placed by it, so a 3D turn turns the model in place (L14).
  const untilted = useMemo(
    () => foldUntiltedHomeRotation({ flipped, rotation }),
    [flipped, rotation]
  );
  const built = useMemo(
    () => (on && scene3d ? foldPlacedMesh(scene3d.spatial) : null),
    [on, scene3d]
  );
  // The kernel frame is the sheet's, the same for every state of a sequence: a flat state keeps the last.
  const kernel = useLastPresent<FoldKernelFrame>(built?.kernel ?? null);
  const shownCursor = view.shown?.cursor ?? view.cursorId;
  const shownPreview = view.shown?.preview ?? null;
  const shown = useMemo<FoldShownAt>(
    () => ({ cursor: shownCursor, preview: shownPreview }),
    [shownCursor, shownPreview]
  );
  const shownKey = foldShownKey(shown);
  // The Rotate tool on a 3D state (fold-3d-hold-still.md §5, §6): its pending turn T·P is composed into the
  // camera — the orient is that of T·P·H, the orbit the user's — so the preview is the landing, pixel for pixel.
  const rotating = useFoldTools((state) => state.tool === 'rotate') && placed;
  const shownSummary = view.summary;
  const turnPicture = useMemo<FoldTurnPicture | null>(
    () =>
      shownSummary ? { sequence: sequenceId, cursor: shownCursor, summary: shownSummary } : null,
    [sequenceId, shownCursor, shownSummary]
  );
  // An applied turn stays composed with Rotate put down (L30), until the new state's own picture replaces it.
  const pendingOn = useFoldTurnPending((state) =>
    rotating || (placed && state.applied !== null) ? foldTurnPendingOn(state, turnPicture) : null
  );
  const pendingTurn = useMemo(
    () => foldPendingTurnOf(pendingOn),
    // The turn is read through its parts: a ring taken in hand turns nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pendingOn?.turn, pendingOn?.upright]
  );
  const ringTurn = pendingOn?.turn ?? FOLD_TURN_NONE;
  const shownHome = useMemo(
    () => (pendingTurn ? multiplyMat3(pendingTurn, home) : home),
    [pendingTurn, home]
  );
  const orient = useMemo(
    () => (kernel ? foldHomeOrient(shownHome, kernel) : IDENTITY),
    [shownHome, kernel]
  );
  // What the camera turns about and stands back from: kept while each state is one fold from the last,
  // so the paper a fold left where it was holds its place on screen (owner, 2026-11-30).
  const frame = useFoldCameraFrame({
    on,
    scene: scene3d,
    built,
    placedShown,
    flatShown,
    sequence: sequenceId,
    frameKey,
    shown,
    steps,
    rebaseOf: (id) => nodes.get(id)?.rebase,
  });
  const hasMesh = built !== null;
  // Placed by E, so a 3D turn happens about the frame's centre and D15's shrink reads the same height (L14).
  const pivot = useMemo<FoldPlacedPivot | null>(
    () => (hasMesh && frame ? foldFramePivot(frame, untilted) : null),
    [hasMesh, frame, untilted]
  );
  const switchPivot = useMemo<FoldSwitchPivot | null>(
    () => (frame && pivot ? { model: kernelToModel(frame.kernel, frame.centre), ...pivot } : null),
    [frame, pivot]
  );
  // How far the paper reaches from a centre kept from another state's mesh: what Fit frames.
  const reach = useMemo(
    () =>
      frame && built && scene3d && frame.centre !== built.centroid
        ? foldFrameReach(scene3d.spatial.render, frame.centre)
        : undefined,
    [frame, built, scene3d]
  );
  const sheet = view.summary?.sheet;
  const offset = useMemo(
    () => (scene3d && sheet ? foldedDisplayOffset(scene3d, sheet) : null),
    [scene3d, sheet]
  );
  const report = view.shown?.report ?? null;
  // Whether what landed the state shown — the preview, or the step on screen — has it seen at the turn view.
  const atTurnView = useMemo(
    () =>
      foldStepLandsAtTurnView(
        shownPreview ??
          (shownCursor === null ? null : steps?.find((entry) => entry.id === shownCursor))
      ),
    [shownPreview, shownCursor, steps]
  );
  // The raised flap D9's view looks at; not asked at the turn view, which looks at none.
  const hinge = useMemo(
    () => (!atTurnView && scene3d ? foldRaisedHinge(scene3d.spatial, home, report) : null),
    [atTurnView, scene3d, home, report]
  );
  // The one default view (D9, L28): the turn view after a 3D turn, as Import CP reads it too (`foldImportUp`).
  const defaultView = useMemo(
    () => foldLandedDefaultView(atTurnView, () => hinge),
    [atTurnView, hinge]
  );
  // Where Reset view goes (L28): the turn view at a state a 3D turn landed, and while a turn is pending (after a
  // Set upright press, the new upright from the front); the state's default view otherwise, which looks at its
  // raised flap or, with none, is the top view (D9). The ⋯ menu says which.
  const resetsTo: FoldResetViewTo =
    atTurnView || pendingTurn !== null ? 'turn' : hinge ? 'flap' : 'top';
  // The last flat picture shown, for the crossfade into 3D.
  const lastFlat = useLastPresent<PaperScene>(on ? null : flatScene);

  // The layers spread as the step says (D17): the rest mesh until the spread mesh's solve is in.
  const spread = useFoldPlacedSpread(scene3d?.spatial ?? null, built, spreadAmount);
  // The mesh as the core draws it: turned about the camera's frame, which can be another state's.
  const drawnMesh = useMemo(
    () => (spread.mesh && built && frame ? foldFramedMesh(spread.mesh, built, frame) : spread.mesh),
    [spread.mesh, built, frame]
  );
  // Who draws: the worker's GPU, or the pane's own canvas where the worker cannot (asked only while 3D).
  const gpu = useWorkerGpuSupport(on);
  const [gpuFailed, setGpuFailed] = useState(false);
  const drawer: FoldPlacedDrawer = gpu === false || gpuFailed ? 'cpu' : gpu === true ? 'gpu' : null;
  const render = scene3d?.spatial.render ?? null;
  // The worker the probe starts is the one the runtime draws in: held from the first 3D render until the
  // pane goes flat or draws on its own canvas, so the probe letting go of it does not end it just before
  // the runtime would start another.
  const holdsWorker = on && drawer !== 'cpu';
  useEffect(() => {
    if (!holdsWorker) return;
    try {
      retainSimulatorClient();
    } catch {
      // No `Worker` here (jsdom, SSR): nothing to hold. The count was taken all the same, and is given back below.
    }
    return releaseSimulatorClient;
  }, [holdsWorker]);

  const phaseRef = useRef<Phase>('flat');
  const [phase, setPhaseState] = useState<Phase>('flat');
  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
  // The Rotate tool's rings are offered on its own 3D picture, drawn, once the camera is in 3D (§5);
  // never where no turn could be added (a read-only sequence), as the window's fields are not.
  const readOnly = useFoldSessionState((snapshot) => snapshot.readOnly);
  const ringsUp =
    rotating &&
    !readOnly &&
    on &&
    placedShown &&
    !flatShown &&
    built !== null &&
    phase === 'placed';

  // --- What the camera's frames read, outside React.
  const liveNow = {
    orient,
    home,
    kernel,
    pivot,
    defaultView,
    resetsTo,
    sequenceId,
    on,
    flatShown,
    drawer,
    mesh: drawnMesh,
    amount: spread.amount,
    render,
    style,
    built,
    scene3d,
    // The fields' turn, which nests the rings, and whether they are up.
    ringTurn,
    ringsUp,
  };
  const live = useRef(liveNow);
  useLayoutEffect(() => {
    live.current = liveNow;
  });
  const frameRef = useRef<(FoldPaneFrame & { userView: ViewTransform }) | null>(null);
  const orbitViewRef = useRef<SimulatorOrbitView>(foldOrbitView(FOLD_TOP_VIEW, orient));
  /** Where the pivot is drawn while the camera follows a re-base, device px; null for its own place. */
  const pivotAtRef = useRef<readonly [number, number] | null>(null);
  /** The pivot a flat state is turned about: eased back to the top view, or kept 3D by a preview. */
  const warpRef = useRef<FoldPlacedPivot | null>(null);
  /** The flat picture's opacity while it fades out over the 3D one coming in; null when it does not fade. */
  const fadeRef = useRef<number | null>(null);
  /** What shows the pane's drawn picture moved (`PaperPane`'s `picture`), while the pane is mounted. */
  const showRef = useRef<((shown: PaperPanePictureShown | null) => void) | null>(null);
  const surfaceRef = useRef<HTMLCanvasElement | null>(null);
  const bitmapRef = useRef<HTMLCanvasElement | null>(null);
  const drawnRef = useRef<CameraUniforms | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const tweenRef = useRef<number | null>(null);
  /** The orbit a Turn over or a Rotate is turning the camera to; null when the camera is not turning on its own that way. */
  const turnToRef = useRef<FoldOrbitAngles | null>(null);
  /** Where the pivot was last drawn in 3D, device px: where a turn of the home camera starts it. */
  const lastPivotRef = useRef<readonly [number, number] | null>(null);
  const pressedViewRef = useRef<SimulatorOrbitView | null>(null);
  const [orbiting, setOrbiting] = useState(false);
  /** The camera the pane last asked the 3D layer for: its rotation, and the pivot it was asked about. */
  const requestRef = useRef<{ rotation: readonly number[]; pivot: FoldPlacedPivot } | null>(null);
  const onSettledRef = useRef(options.onSettled);
  useLayoutEffect(() => {
    onSettledRef.current = options.onSettled;
  });
  const settledRef = useRef<FoldPlacedSettled | null>(null);
  const [settled, setSettled] = useState<FoldPlacedSettled | null>(null);
  // A listener that comes in late is told the frame on screen, where it is the shown scene's: the tools,
  // when a posed preview lets go and the step it was committed as shows the frame the answer settled on.
  // Otherwise nothing would reach them until the camera settles on another frame, and no pick would land.
  const lateListener = options.onSettled;
  useLayoutEffect(() => {
    const kept = settledRef.current;
    if (
      lateListener &&
      kept &&
      kept.scene === live.current.scene3d &&
      kept.built === live.current.built
    )
      lateListener(kept);
  }, [lateListener]);
  const [turning, setTurning] = useState(false);
  /** The drawn mesh posed at the drawn spread, built once per pose. */
  const posedRef = useRef<{ mesh: Folded3dMesh; amount: number; posed: Folded3dMesh } | null>(null);
  const posedMesh = useCallback((mesh: Folded3dMesh, amount: number): Folded3dMesh => {
    const kept = posedRef.current;
    if (kept && kept.mesh === mesh && kept.amount === amount) return kept.posed;
    const posed = foldPosedMesh(mesh, amount);
    posedRef.current = { mesh, amount, posed };
    return posed;
  }, []);
  /**
   * Whether the frame on screen is one the camera has settled on (see
   * {@link FoldPlacedSettled}): kept, and the overlays shown, when it is;
   * the overlays hidden while a frame shows the camera elsewhere.
   */
  const checkSettled = useCallback(() => {
    const drawn = drawnRef.current;
    const request = requestRef.current;
    const frame = frameRef.current;
    const {
      built: mesh,
      scene3d: scene,
      on: is3d,
      flatShown: flat,
      mesh: drawnMesh,
      amount,
    } = live.current;
    if (!drawn || !request || !frame || !mesh || !scene || !drawnMesh || !is3d || flat) return;
    // The paper where it is drawn: the spread mesh posed at the spread drawn, as the GPU and the main-thread picture pose it.
    const posed = posedMesh(drawnMesh, amount);
    const kept = settledRef.current;
    const sameEye = (camera: CameraUniforms) =>
      camera.camDist === drawn.camDist &&
      camera.rotation.every((value, k) => Math.abs(value - (drawn.rotation[k] ?? NaN)) <= 1e-12) &&
      camera.center.every((value, k) => value === drawn.center[k]);
    const pressed = pressedViewRef.current;
    const still =
      phaseRef.current === 'placed' &&
      pivotAtRef.current === null &&
      (pressed === null || pressed === orbitViewRef.current) &&
      request.rotation.every((value, k) => Math.abs(value - (drawn.rotation[k] ?? NaN)) <= 1e-12);
    if (!still) {
      if (!kept || !sameEye(kept.camera)) setTurning(true);
      return;
    }
    setTurning(false);
    // Pan and zoom move the picture with the pane's frame: the frame the picks were placed at still holds.
    if (
      kept &&
      kept.built === mesh &&
      kept.mesh === posed &&
      kept.scene === scene &&
      kept.pivot === request.pivot &&
      sameEye(kept.camera)
    ) {
      return;
    }
    const next: FoldPlacedSettled = {
      camera: drawn,
      pivot: request.pivot,
      turn: Math.atan2(frame.view.ex[1], frame.view.ex[0]),
      mesh: posed,
      built: mesh,
      scene,
    };
    settledRef.current = next;
    setSettled(next);
    onSettledRef.current?.(next);
  }, [posedMesh]);

  // --- The main-thread picture (the `cpu` drawer), published outside React.
  const cpuRef = useRef<{
    inputs: FoldPlacedCpuInputs;
    shown: { scene: PaperScene | null };
  } | null>(null);
  const cpuListeners = useRef(new Set<() => void>());
  const cpu = useMemo<FoldPlacedCpuPicture>(
    () => ({
      subscribe: (listener) => {
        cpuListeners.current.add(listener);
        return () => cpuListeners.current.delete(listener);
      },
      shown: () => cpuRef.current?.shown ?? null,
    }),
    []
  );
  // --- The 3D layer: the core's runtime, on the mesh while a 3D state is drawn.
  const shows3d = on && !flatShown && built !== null;
  const drawn3d = shows3d && (phase === 'entering' || phase === 'placed');
  // The core's runtime, held by the 3D view while it is mounted (`FoldPlacedPaper`):
  // the simulator's worker is started only for a 3D state, never for flat folding.
  const runtimeRef = useRef<FoldPlacedRuntime | null>(null);
  /** The Rotate tool's rings as each frame on screen shows them: told every camera asked for and painted. */
  const ringsSource = useMemo(() => foldRingsSource(), []);
  /** The fields' turn the rings were last asked with: a commit that brings another asks them again. */
  const ringsAskedRef = useRef<FoldTurn3d | null>(null);
  /** The floor (L31) as each frame on screen shows it: told, as the rings are, every camera asked for and painted. */
  const floorSource = useMemo(() => foldFloorSource(), []);
  const paint = useCallback(
    (bitmap: ImageBitmap, camera: CameraUniforms, drawn?: Folded3dMeshFrameSource) => {
      const canvas = bitmapRef.current;
      const context = canvas && !live.current.flatShown ? canvas.getContext('2d') : null;
      // A flat state a preview keeps 3D is the flat picture's, turned: a 3D frame still on its way is
      // dropped. So is one with no canvas to draw it on. Either way it is not on screen: the runtime is
      // told, so the same camera draws it again, and nothing settles on it.
      if (!canvas || !context) {
        bitmap.close();
        runtimeRef.current?.invalidate();
        return;
      }
      if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
      if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      drawnRef.current = camera;
      checkSettled();
      // The rings and the floor with every frame, turning or not: they stay with the model while it turns (§5, L31).
      // The floor at the height asked for the mesh and spread this frame shows: one camera can draw two.
      ringsSource.painted(camera);
      floorSource.painted(
        camera,
        drawn ? { mesh: drawn.mesh, amount: drawn.settings?.displacementScale } : null
      );
    },
    [checkSettled, ringsSource, floorSource]
  );
  // The style's light, as Edit's folded figure and the Diagram's 3D pictures are lit (D14);
  // the spread a uniform on the mesh, as Pose poses it (D17). Set always: the core reads none as 1.
  const settings = useMemo(
    () => ({
      ...folded3dWindowRenderSettings({
        style,
        displayStyle: 'Paper5',
        devicePixelRatio: simulatorDevicePixelRatio(),
      }),
      displacementScale: spread.amount,
    }),
    [style, spread.amount]
  );

  /** When the last main-thread picture was built, and the one deferred to the next animation frame. */
  const cpuBuiltAtRef = useRef(-Infinity);
  const cpuDeferredRef = useRef<number | null>(null);
  /** The planes the main-thread picture cuts its faces at for the layer's clipped fills (`foldPlacedCpuCuts`). */
  const cpuCutsRef = useRef<FoldPlacedCpuInputs['cuts']>(null);
  /** The newest `push`, for a deferred build to draw at the camera the pane has by then. */
  const pushRef = useRef<() => void>(() => undefined);
  /**
   * The main-thread picture for this frame: the core's vector scene of the
   * posed mesh at the camera the worker would draw with, carried into user
   * space, and rebuilt only when what it shows moved, not on a pan or a zoom
   * (`sameFoldPlacedCpuPicture`). The camera of the frame on
   * screen is taken at once (what Face this paper picks through, and what
   * the picks' settled frame is placed at); the
   * picture is built now, or — when one was built less than a frame ago —
   * once at the next animation frame, at the newest camera. An orbit reports
   * every pointer move, and near the face cap a build takes most of a second
   * (the PR's measurement), so a drag never queues one build a move behind it.
   *
   * Whether the picture on screen is this camera's: built now, or the same
   * picture carried to it (a pan, a zoom); not while one waits to be built.
   */
  const paintCpu = useCallback(
    (
      frame: FoldPaneFrame & { userView: ViewTransform },
      request: ReturnType<typeof foldPlacedCamera>,
      orbitView: SimulatorOrbitView
    ): boolean => {
      const { mesh, amount, render, style: shownStyle } = live.current;
      if (!mesh || !render) return false;
      const posed = posedMesh(mesh, amount);
      const camera = foldPlacedCameraUniforms(request, posed);
      drawnRef.current = camera;
      const pivotAt = pivotAtRef.current
        ? foldUserPointOf(frame.userView, pivotAtRef.current)
        : null;
      // Faces a clipped fill reaches are cut where the GPU cuts them, at rest: the tint is on the picture at every orbit.
      const cuts = cpuCutsRef.current ?? null;
      const inputs: FoldPlacedCpuInputs = {
        mesh,
        amount,
        orbit: orbitView,
        style: shownStyle,
        pivotAt,
        cuts,
      };
      if (cpuDeferredRef.current !== null) return false;
      if (sameFoldPlacedCpuPicture(cpuRef.current?.inputs ?? null, inputs)) return true;
      if (performance.now() - cpuBuiltAtRef.current < FOLD_CPU_FRAME_MS) {
        cpuDeferredRef.current = requestAnimationFrame(() => {
          cpuDeferredRef.current = null;
          // Due now: built at the camera the pane has by then.
          cpuBuiltAtRef.current = -Infinity;
          pushRef.current();
        });
        return false;
      }
      let scene: PaperScene | null = null;
      try {
        scene = foldPlacedCpuScene(
          posed,
          render,
          camera,
          frame.userView,
          shownStyle,
          cuts ? { rest: mesh.positions, planes: cuts } : null
        );
      } catch {
        // A scene the vector path cannot build: nothing drawn, and the pane says so, rather than a broken pane.
      }
      cpuRef.current = { inputs, shown: { scene } };
      cpuBuiltAtRef.current = performance.now();
      for (const listener of cpuListeners.current) listener();
      return true;
    },
    [posedMesh]
  );
  /** The floor's height (L32) for the paper as drawn, kept until the mesh, its pose or the orient moves. */
  const floorHeightRef = useRef<{ mesh: Folded3dMesh; up: Vec3; height: number | null } | null>(
    null
  );
  const floorHeight = useCallback((posed: Folded3dMesh, orient: Mat3): number | null => {
    const up = foldFloorUp(orient);
    const kept = floorHeightRef.current;
    if (kept && kept.mesh === posed && kept.up.every((value, k) => value === up[k]))
      return kept.height;
    // One pass over the vertices, never one a frame: an orbit moves neither.
    const height = foldFloorHeight(posed, up);
    floorHeightRef.current = { mesh: posed, up, height };
    return height;
  }, []);
  useEffect(
    () => () => {
      if (cpuDeferredRef.current !== null) cancelAnimationFrame(cpuDeferredRef.current);
    },
    []
  );

  /**
   * Draw at the camera now: the 3D layer, and the flat painter's picture —
   * turned by the camera (a flat state while 3D), faded (the way into 3D), or
   * as drawn. The pane moves a copy of its picture; its canvas never moves.
   */
  const push = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const orbitView = orbitViewRef.current;
    const warp = warpRef.current;
    const fade = fadeRef.current;
    showRef.current?.(
      warp || fade !== null
        ? {
            transform: warp
              ? foldHomographyCss(
                  foldFlatHomography(frame, warp, orbitView, pivotAtRef.current),
                  frame.viewport.dpr
                )
              : 'none',
            opacity: fade ?? 1,
          }
        : null
    );
    const {
      pivot: meshPivot,
      on: is3d,
      flatShown: flat,
      drawer: by,
      mesh: shownMesh,
      amount,
    } = live.current;
    // A flat picture the camera turns lies on the table: the floor at its plane, turned by the same camera.
    const onTable = (turned: FoldPlacedPivot) => {
      const request = foldPlacedCamera(frame, turned, orbitView, pivotAtRef.current);
      floorSource.placed(
        foldPlacedCameraUniforms(request, { center: [0, 0, 0], radius: turned.radius }),
        roomOf(request),
        -turned.kernelPerUnit * turned.display[2]
      );
    };
    if (!is3d) {
      // The way back to 2D: the flat picture turns to the top view on the table, which fades out as the eye
      // comes over it (L31, L33). The flat pane has no floor: its picture carries its own ground.
      if (warp && phaseRef.current === 'leaving') onTable(warp);
      else floorSource.clear();
      return;
    }
    if (flat || !meshPivot) {
      // A flat state a preview keeps 3D: the floor is the table, under its picture turned by the same camera.
      if (warp) onTable(warp);
      else if (flat) floorSource.clear();
      return;
    }
    const request = foldPlacedCamera(frame, meshPivot, orbitView, pivotAtRef.current);
    lastPivotRef.current = [
      request.width / 2 + request.principal[0],
      request.height / 2 + request.principal[1],
    ];
    const rotation = viewRotationFor(request.view);
    // The room, which the orbit alone turns (the 2D camera's roll included), never the turn the model is shown with.
    const room = roomOf(request);
    const { ringsUp: rings, ringTurn } = live.current;
    if (rings) {
      // The rings sit in the room; the fields' turn nests them (§5).
      ringsSource.asked(rotation, room, ringTurn, FOLD_RING_RADIUS * meshPivot.radius);
      ringsAskedRef.current = ringTurn;
    }
    // The floor at the lowest point of the paper as this camera draws it: its orient carries the shown turn (L32).
    const floor = shownMesh
      ? floorHeight(posedMesh(shownMesh, amount), request.view.orient ?? IDENTITY)
      : null;
    if (by === 'cpu') {
      // The pane's own picture is drawn at this camera now: its frame settles as a GPU frame does, for the picks' map.
      requestRef.current = { rotation, pivot: meshPivot };
      const onScreen = paintCpu(frame, request, orbitView);
      checkSettled();
      if (rings && drawnRef.current) ringsSource.painted(drawnRef.current);
      // The floor with the picture on screen: one still to be built leaves it at the last one's camera.
      if (onScreen && drawnRef.current) floorSource.placed(drawnRef.current, room, floor);
      return;
    }
    const runtime = runtimeRef.current;
    if (!runtime) return;
    // The camera asked of the runtime: the frame it paints back settles when it shows this camera, and shows this floor.
    requestRef.current = { rotation, pivot: meshPivot };
    floorSource.asked(rotation, room, floor, shownMesh ? { mesh: shownMesh, amount } : null);
    runtime.setCamera(request.view, request.width, request.height, request.principal);
    // The frame on screen, when it is of this camera's turn already (rings just up, a pan): the rings at once.
    if (rings && drawnRef.current) ringsSource.painted(drawnRef.current);
  }, [paintCpu, checkSettled, ringsSource, floorSource, floorHeight, posedMesh]);
  useLayoutEffect(() => {
    pushRef.current = push;
  }, [push]);
  const attach = useCallback(
    (runtime: FoldPlacedRuntime | null) => {
      runtimeRef.current = runtime;
      push();
    },
    [push]
  );

  const onView = useCallback(
    (next: SimulatorOrbitView) => {
      orbitViewRef.current = next;
      push();
      // The user's orbit, kept for the sequence as it moves; never while the camera turns on its own
      // (into 3D, out of it, or a model turned over), which is on its way to an orbit already kept.
      if (phaseRef.current === 'placed' && live.current.on && turnToRef.current === null) {
        setFoldOrbit(live.current.sequenceId, foldOrbitAnglesOfView(next));
      }
    },
    [push]
  );
  const orbit = useOrbitCamera({
    initialView: foldOrbitView(FOLD_TOP_VIEW, orient),
    onView,
    interactive: on,
    input: FOLD_ORBIT_INPUT,
    perfSurface: 'fold-pane',
    turntable: FOLD_TURNTABLE,
  });

  const clearWarp = useCallback(() => {
    warpRef.current = null;
    push();
  }, [push]);
  const setFade = useCallback(
    (opacity: number | null) => {
      fadeRef.current = opacity;
      push();
    },
    [push]
  );

  const stopTween = useCallback(() => {
    if (tweenRef.current !== null) cancelAnimationFrame(tweenRef.current);
    tweenRef.current = null;
  }, []);

  /**
   * Turn from `from` to `to` over {@link FOLD_VIEW_TWEEN_MS} along `path`
   * (the view cube's snap into 3D and out, one turn about one axis for a
   * model turned over or rotated), the pivot easing from where `pivotFrom`
   * says it is drawn to where `pivotTo` does, `step` told each frame's
   * progress and `done` at the end; at once under reduced motion.
   */
  const tween = useCallback(
    (
      from: FoldOrbitAngles,
      to: FoldOrbitAngles,
      pivotFrom: PivotEnd | null,
      pivotTo: PivotEnd | null,
      step: (progress: number) => void,
      done: () => void,
      path: OrbitPath = foldSnapAt
    ) => {
      stopTween();
      const frameAt = (progress: number) => {
        const frame = frameRef.current;
        if (pivotFrom && pivotTo && frame && progress < 1) {
          const t = easeInOut(progress);
          const a = pivotDevice(frame, pivotFrom);
          const b = pivotDevice(frame, pivotTo);
          pivotAtRef.current = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        } else pivotAtRef.current = null;
        orbit.setView(foldOrbitView(path(from, to, progress), live.current.orient));
        step(progress);
      };
      if (reducedMotion()) {
        frameAt(1);
        done();
        return;
      }
      const started = performance.now();
      frameAt(0);
      // Timed on the clock it started on: a frame's own timestamp can be from before `started`.
      const tick = () => {
        const progress = Math.min(
          1,
          Math.max(0, (performance.now() - started) / FOLD_VIEW_TWEEN_MS)
        );
        frameAt(progress);
        if (progress >= 1) {
          tweenRef.current = null;
          done();
        } else tweenRef.current = requestAnimationFrame(tick);
      };
      tweenRef.current = requestAnimationFrame(tick);
    },
    [orbit, stopTween]
  );

  const [fading, setFading] = useState(false);
  const endEntry = useCallback(() => {
    setPhase('placed');
    pivotAtRef.current = null;
    setFade(null);
    setFading(false);
    setFoldOrbit(live.current.sequenceId, foldOrbitAnglesOfView(orbit.view()));
    checkSettled();
  }, [orbit, setPhase, setFade, checkSettled]);

  const endLeave = useCallback(() => {
    setPhase('flat');
    pivotAtRef.current = null;
    clearWarp();
    orbit.setView(foldOrbitView(FOLD_TOP_VIEW, live.current.orient));
  }, [clearWarp, orbit, setPhase]);

  /** A model turned over or rotated has turned to the orbit kept relative to its new home camera. */
  const endTurn = useCallback(() => {
    turnToRef.current = null;
    pivotAtRef.current = null;
  }, []);

  /** Finish a turn into 3D, back, or of a model turned over, where it was going: a press during it takes the camera from there. */
  const settle = useCallback(() => {
    if (tweenRef.current === null) return;
    stopTween();
    const turnTo = turnToRef.current;
    if (phaseRef.current === 'leaving') endLeave();
    else if (phaseRef.current === 'entering') {
      orbit.setView(
        foldOrbitView(
          foldOrbitOf(live.current.sequenceId) ?? live.current.defaultView,
          live.current.orient
        )
      );
      endEntry();
    } else if (turnTo) {
      endTurn();
      orbit.setView(foldOrbitView(turnTo, live.current.orient));
    }
  }, [stopTween, endLeave, endEntry, endTurn, orbit]);

  // --- The Rotate tool on a 3D state: its rings, its window, its verbs. Before the switch, whose effect
  // reads the eye it puts back and the turn on screen.
  /** The posed mesh's triangles for the rings' coverage test, built once per pose. */
  const coverageRef = useRef<{ mesh: Folded3dMesh; topology: PickTopology } | null>(null);
  const covered = useCallback(
    (camera: CameraUniforms, point: readonly [number, number]) => {
      const { mesh, amount } = live.current;
      if (!mesh) return false;
      // The paper where it is drawn: the spread mesh posed at the spread drawn (L5).
      const posed = posedMesh(mesh, amount);
      let kept = coverageRef.current;
      if (!kept || kept.mesh !== posed) {
        kept = { mesh: posed, topology: coverageTopology(posed) };
        coverageRef.current = kept;
      }
      const at = { x: point[0], y: point[1] };
      return (
        frontmostFaceAt(posed.positions, kept.topology, camera, at, { perspective: true }) !== null
      );
    },
    [posedMesh]
  );
  const {
    rings: turnRings,
    window: turnWindow,
    shownTurnRef,
  } = useFoldPlacedTurn({
    rotating,
    offered: ringsUp,
    picture: turnPicture,
    orbit,
    frame: () => ({ home: live.current.home, kernel: live.current.kernel }),
    settle,
    covered,
    source: ringsSource,
    readOnly,
  });

  // --- The switch: what `foldPaneSwitch` decides, run.
  const last = useRef<FoldPaneLast | null>(null);
  useLayoutEffect(() => {
    const before = last.current;
    const onScreen = foldOrbitAnglesOfView(orbit.view());
    // The picture on screen under the home camera the switch last saw: turned by the turn composed into the
    // camera, once the turn has left the camera's orient — a 3D turn's step landing (§5, Apply 3), whose
    // `turnFrom` is then the user's orbit, and nothing moves (`isFoldOrbitStill`).
    const composed = shownTurnRef.current;
    const shownOrbit =
      composed && !pendingTurn
        ? foldOrbitAnglesOf(multiplyMat3(foldOrbitRotation(onScreen), composed))
        : onScreen;
    const { next, change } = foldPaneSwitch(last.current, {
      sequence: sequenceId,
      on,
      flatShown,
      placedShown,
      pictureless,
      shown,
      shownKey,
      home,
      homeKey,
      pivot: placedShown ? switchPivot : null,
      // The user's orbit: a model turning over on its own is on its way to it.
      orbit: turnToRef.current ?? onScreen,
      shownOrbit,
      stored: foldOrbitOf(sequenceId),
      defaultView,
      motion: (from) =>
        foldShownFrameMotion(steps ?? [], (id) => nodes.get(id)?.rebase, from, shown),
    });
    if (next) last.current = next;
    switch (change.kind) {
      case 'none':
        return;
      case 'enter': {
        // The kept orbit, or the state's default view the first time the sequence is 3D.
        setFoldOrbit(sequenceId, change.to);
        if (warpRef.current) warpRef.current = null;
        turnToRef.current = null;
        setPhase('entering');
        // On the pane's own canvas the 3D picture is the canvas's, so there is no flat copy to fade over it.
        const crossfade = change.crossfade && live.current.drawer !== 'cpu';
        setFading(crossfade);
        const pivotFrom = change.pivotFrom && pivot ? { display: change.pivotFrom } : null;
        tween(
          change.from,
          change.to,
          pivotFrom,
          pivotFrom && pivot ? { display: pivot.display } : null,
          (progress) => {
            if (crossfade) setFade(1 - progress);
          },
          endEntry
        );
        return;
      }
      case 'stay': {
        if (phaseRef.current === 'leaving') settle();
        if (change.warp) warpRef.current = change.warp;
        else if (warpRef.current) clearWarp();
        if (phaseRef.current !== 'entering') {
          // A turn still on its way gives way to the new state's: from the picture on screen.
          if (turnToRef.current) {
            stopTween();
            endTurn();
          }
          const start = lastPivotRef.current;
          // Undo right after a 3D turn applied after a Set upright press: the eye from before the press (§6, Q5).
          const memo = foldEyeMemo();
          const undone =
            memo !== null &&
            memo.parent !== undefined &&
            memo.sequence === sequenceId &&
            before?.shown.cursor === memo.node &&
            shown.cursor === memo.parent &&
            shown.preview === null;
          const to = undone ? memo.orbit : change.orbit;
          // From the picture on screen: where it is not the orbit the camera goes to.
          const from = undone ? (change.turnFrom ?? change.orbit) : change.turnFrom;
          if (undone) {
            clearFoldEye();
            setFoldOrbit(sequenceId, memo.orbit);
          }
          if (from && pivot && start && !(undone && isFoldOrbitStill(from, to))) {
            // Turn over or Rotate, or a re-base: from the picture on screen, the pivot where it was drawn,
            // to the orbit kept relative to the new home camera, the pivot (a flat picture's, turned) at its new place.
            turnToRef.current = to;
            const pivotTo = { display: (change.warp ?? pivot).display };
            tween(from, to, { device: start }, pivotTo, () => undefined, endTurn, foldOrbitTurnAt);
          } else {
            orbit.setView(foldOrbitView(to, orient));
          }
          if (change.rebased && !undone) setFoldOrbit(sequenceId, change.orbit);
        }
        push();
        return;
      }
      case 'leave': {
        stopTween();
        turnToRef.current = null;
        setFading(false);
        fadeRef.current = null;
        setPhase('leaving');
        warpRef.current = change.warp;
        tween(
          change.from,
          FOLD_TOP_VIEW,
          change.pivotFrom ? { display: change.pivotFrom } : null,
          { display: change.warp.display },
          () => undefined,
          endLeave
        );
        return;
      }
      case 'flat':
        stopTween();
        turnToRef.current = null;
        setFading(false);
        fadeRef.current = null;
        endLeave();
        return;
    }
  }, [
    on,
    flatShown,
    placedShown,
    pictureless,
    shown,
    shownKey,
    home,
    homeKey,
    pivot,
    switchPivot,
    orbit,
    orient,
    sequenceId,
    defaultView,
    steps,
    nodes,
    settle,
    clearWarp,
    setFade,
    push,
    stopTween,
    tween,
    endEntry,
    endLeave,
    endTurn,
    setPhase,
    pendingTurn,
    shownTurnRef,
  ]);

  // The turn composed into the camera follows the pending one (§5, "Preview, exactly"): its orient is that
  // of T·P·H, and the orbit stays the user's. After the switch, which reads the picture on screen through
  // the turn composed before; a switch that set its own camera already has this orient.
  useLayoutEffect(() => {
    const composed = shownTurnRef.current;
    shownTurnRef.current = pendingTurn;
    if (composed === pendingTurn) return;
    const now = orbit.view();
    if (sameMat3(now.orient, orient)) return;
    orbit.setView({ ...now, orient });
  }, [pendingTurn, orient, orbit, shownTurnRef]);

  // Set upright, and Cancel after one, move the camera before React commits the turn they leave
  // (`useFoldPlacedTurn`): the rings were asked with the last commit's turn, and the camera composes this
  // one already, so nothing above asks again. Asked again, the frame on screen draws them with it at once (§6).
  useLayoutEffect(() => {
    if (live.current.ringsUp && ringsAskedRef.current !== ringTurn) push();
  }, [ringTurn, push]);

  // A turn in flight would call into a pane that has gone.
  useEffect(() => () => stopTween(), [stopTween]);

  // --- The pane's orbit mode: D9's presses, the analytics, the overlays.
  const endTurning = useCallback(() => {
    pressedViewRef.current = null;
    setOrbiting(false);
    checkSettled();
  }, [checkSettled]);
  const orbitInput = useMemo<CpSurfaceOrbit>(
    () => ({
      down: (event) => {
        const taken = orbit.pointer.down(event);
        if (taken) pressedViewRef.current = orbit.view();
        return taken;
      },
      move: (event) => {
        const followed = orbit.pointer.move(event);
        // Past the slop the camera has moved: the overlays hide until it settles.
        if (followed && pressedViewRef.current && orbit.view() !== pressedViewRef.current)
          setOrbiting(true);
        return followed;
      },
      up: (event) => {
        const release = orbit.pointer.up(event);
        if (release === 'turned') trackFoldViewOrbited();
        endTurning();
        return release;
      },
      cancel: () => {
        const dropped = orbit.pointer.cancel();
        endTurning();
        return dropped;
      },
    }),
    [orbit, endTurning]
  );
  const orbitMode = useCallback(
    () => (live.current.on && phaseRef.current !== 'leaving' ? orbitInput : null),
    [orbitInput]
  );

  // --- The pane's canvas, read only: where it is, and where the pointer last was over it.
  const trackPointer = useCallback((event: PointerEvent) => {
    pointerRef.current = { x: event.clientX, y: event.clientY };
  }, []);
  const onCanvas = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      surfaceRef.current?.removeEventListener('pointermove', trackPointer);
      surfaceRef.current = canvas;
      canvas?.addEventListener('pointermove', trackPointer);
    },
    [trackPointer]
  );

  // Every frame the pane draws, 3D or flat: the camera the 3D layer and the moved flat picture follow.
  const onFrame = useCallback(
    (frame: CpSurfacePaperFrame) => {
      frameRef.current = { view: frame.view, viewport: frame.viewport, userView: frame.userView };
      push();
    },
    [push]
  );
  const picture = useMemo<PaperPanePictureHost>(
    () => ({
      onFrame,
      bind: (show) => {
        showRef.current = show;
        push();
      },
    }),
    [onFrame, push]
  );
  // A new mesh, pivot, spread, drawer or light draws at the camera the pane already has; so do the rings, once up.
  useEffect(() => {
    push();
  }, [push, pivot, built, flatShown, drawn3d, drawnMesh, spread.amount, drawer, style, ringsUp]);

  // --- The view verbs: the ⋯ menu's rows and the keys. While the pane is 3D, a flat state a preview keeps 3D included.
  const viewing3d = on && (phase === 'entering' || phase === 'placed');
  const facePaper = useCallback(
    (paperAt: FoldFacePaperAt): boolean => {
      const { mesh, amount } = live.current;
      const drawn = drawnRef.current;
      const surface = surfaceRef.current;
      // A flat state shown while 3D has no mesh of its own to face.
      if (live.current.flatShown || !built || !mesh || !drawn || !surface || !scene3d) return false;
      const box = surface.getBoundingClientRect();
      const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      // The key's paper is where the pointer last was on the picture; a menu row's, picked off it, the middle's.
      const client = (paperAt === 'pointer' ? pointerRef.current : null) ?? middle;
      const at = foldPointerInDrawnFrame(client, box, drawn);
      // The paper as it is drawn, spread included; the skins fallback has its own pick (no spatial order).
      const posed = posedMesh(mesh, amount);
      const point: [number, number] | null = at ? [at.x, at.y] : null;
      const hit = point
        ? posed.spatial
          ? pickSpatialMesh(posed, drawn, point)
          : pickSkinsMesh(posed, drawn, point)
        : null;
      if (!hit) return false;
      const normals = scene3d.spatial.render.face_normals;
      // The model as it is shown: a pending 3D turn included.
      const normal = applyMat3(
        shownHome,
        kernelDirectionToModel(built.kernel, [
          normals[hit.face * 3] ?? 0,
          normals[hit.face * 3 + 1] ?? 0,
          normals[hit.face * 3 + 2] ?? 0,
        ])
      );
      const eye = foldEyeDirection(foldOrbitAnglesOfView(orbit.view()));
      const facing: Vec3 = dot(normal, eye) >= 0 ? normal : [-normal[0], -normal[1], -normal[2]];
      orbit.lookFrom(displayToOrbitDirection(facing));
      return true;
    },
    [built, scene3d, shownHome, orbit, posedMesh]
  );
  const verbs = useMemo<FoldViewVerbs | null>(
    () =>
      viewing3d
        ? {
            topView: () => {
              orbit.lookFrom([0, 1, 0]);
              return true;
            },
            resetView: () => {
              // The turn view, or the state's own default view: by the answer the ⋯ menu's title gives (L28, D9).
              const { resetsTo: to, defaultView: stateView, orient: shownOrient } = live.current;
              orbit.turnTo(foldOrbitView(to === 'turn' ? FOLD_TURN_VIEW : stateView, shownOrient));
              return true;
            },
            // Fixed for these verbs: new ones are made when it changes, so the menu built from them is current.
            resetsTo,
            facePaper,
          }
        : null,
    [viewing3d, orbit, facePaper, resetsTo]
  );
  useEffect(() => (verbs ? registerFoldViewVerbs(verbs) : undefined), [verbs]);

  // While the pane is 3D its 3D view stays mounted, a flat state a preview keeps 3D included: the
  // runtime is not restarted when the tool lets go, and the view counts as shown once. Over a flat
  // state it draws nothing; the flat picture, turned, is the pane's.
  const keptMesh = viewing3d && built ? drawnMesh : null;
  const showsFlatWhile3d = keptMesh !== null && flatShown;
  useEffect(() => {
    const canvas = bitmapRef.current;
    if (!showsFlatWhile3d || !canvas) return;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    // The frame it showed is gone: back on the 3D state, the camera it was drawn at draws again.
    runtimeRef.current?.invalidate();
  }, [showsFlatWhile3d]);
  const mesh = drawn3d ? drawnMesh : keptMesh;
  const failed = useCallback(() => setGpuFailed(true), []);
  // Fills name the faces of the state they were made for: none over another state's mesh. The spread mesh
  // is the state's own faces, vertex for vertex (`spatialBaseMesh`), so they hold over it too. Kept while the
  // camera turns: they are on the mesh, and turn with it.
  const fills = drawn3d && settled?.built === built ? faceFills : null;
  // The main-thread picture cuts the faces a clipped fill reaches where it reaches them: a new cut is a new picture.
  const cpuCuts = useMemo(
    () => (drawer === 'cpu' && mesh ? foldPlacedCpuCuts(fills, mesh) : null),
    [drawer, mesh, fills]
  );
  useLayoutEffect(() => {
    cpuCutsRef.current = cpuCuts;
  });
  // Drawn at the camera the pane has: rebuilt only when the planes moved (`sameFoldPlacedCpuPicture`), not a colour.
  useEffect(() => {
    push();
  }, [cpuCuts, push]);
  const layer = useMemo<FoldPlacedLayer | null>(
    () =>
      mesh
        ? {
            canvasRef: bitmapRef,
            onFrame,
            mesh,
            settings,
            paint,
            attach,
            drawer,
            cpu,
            failed,
            fills,
            floor: floorSource,
          }
        : null,
    [mesh, onFrame, settings, paint, attach, drawer, cpu, failed, fills, floorSource]
  );
  const contentBounds = useMemo(
    () => (drawn3d && pivot && offset ? foldPlacedBounds(pivot, offset, reach) : null),
    [drawn3d, pivot, offset, reach]
  );
  // The flat painter: the flat state shown; the last one held while a 3D state comes in and fades out over it; nothing over 3D.
  const paperScene =
    phase === 'flat' || phase === 'leaving'
      ? on && !flatShown
        ? lastFlat
        : flatScene
      : phase === 'entering'
        ? fading
          ? lastFlat
          : null
        : flatShown
          ? flatScene
          : null;
  return {
    placed: on,
    layer,
    // From the commit the pane stops being 3D, before the switch has started the turn back: the
    // ground under the paper stays the floor's throughout, and goes with it once the pane is flat.
    floor: phase === 'leaving' || (!on && phase !== 'flat') ? floorSource : null,
    paperScene,
    offset: drawn3d ? offset : null,
    contentBounds,
    keepInViewKey: drawn3d && placedShown ? `placed:${shownKey}` : null,
    orbit: orbitMode,
    onCanvas,
    picture,
    settle,
    orbiting,
    // Back to 2D, the flat picture turns to the top view: a layer drawn in its frame would sit where it is going.
    turning: (drawn3d && turning) || phase === 'leaving',
    settled: drawn3d && settled?.built === built ? settled : null,
    cube: viewing3d && !phone ? orbit.cube : null,
    verbs,
    spreadStatus: drawn3d ? spread.status : 'idle',
    rings: turnRings,
    turnWindow,
  };
}
