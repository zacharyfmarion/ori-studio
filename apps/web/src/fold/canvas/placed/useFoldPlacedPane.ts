import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { viewRotationFor, type CameraUniforms } from '@treemaker/origami-simulator';
import { trackFoldViewOrbited } from '../../../analytics/trackFold';
import type { CpSurfaceOrbit } from '../../../cp-workspace/surface/cpSurfaceInput';
import type { PaperPanePictureHost, PaperPanePictureShown } from '../../../cp-workspace/surface/PaperPane';
import type { CpSurfacePaperFrame } from '../../../cp-workspace/surface/useCpSurface';
import type { UserBounds } from '../../../cp-workspace/renderer/camera';
import type { Point } from '../../../lib/geometry';
import type { PaperScene } from '../../../lib/paper/paperScene';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import { pickSpatialMesh } from '../../../paper3d/folded3dSpatialScene';
import { folded3dWindowRenderSettings } from '../../../paper3d/folded3dWindow';
import type { SimulatorOrbitView } from '../../../paper3d/orbit/simulatorOrbit';
import { useOrbitCamera, type OrbitViewCubeBinding } from '../../../paper3d/orbit/useOrbitCamera';
import { viewCubeSnapAt } from '../../../paper3d/orbit/viewCube/viewCubeTween';
import type { Folded3dMesh } from '../../../paper3d/folded3dMesh';
import type { Folded3dMeshRuntime } from '../../../paper3d/useFolded3dMeshRuntime';
import type { SpatialFaceFills } from '../../../paper3d/spatialFaceFills';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import type { FoldPlacedDrawn } from './foldPlacedMap';
import type { FoldPlacedMesh } from './foldPlacedMesh';
import type { RenderSettings } from '@treemaker/origami-simulator';
import { simulatorDevicePixelRatio } from '../../../simulator/simulatorDevicePixelRatio';
import { useFoldSessionState } from '../../session/useFoldSession';
import { foldedDisplayOffset } from '../foldPaneScenes';
import type { FoldStateView } from '../useFoldStateView';
import { foldOrbitOf, setFoldOrbit } from './foldOrbitStore';
import { FOLD_ORBIT_INPUT } from './foldOrbitInput';
import { foldPaneSwitch, type FoldPaneLast, type FoldSwitchPivot } from './foldPaneSwitch';
import {
  FOLD_TOP_VIEW,
  IDENTITY,
  applyMat3,
  displayToOrbitDirection,
  dot,
  foldFlatHomography,
  foldHomeOrient,
  foldHomeRotation,
  foldHomographyCss,
  foldOrbitAnglesOfView,
  foldOrbitView,
  foldPlacedBounds,
  foldPlacedCamera,
  foldPointerInDrawnFrame,
  kernelDirectionToModel,
  kernelToModel,
  type FoldKernelFrame,
  type FoldOrbitAngles,
  type FoldPaneFrame,
  type FoldPlacedPivot,
  type Vec3,
} from './foldPlacedCamera';
import { foldMeshPivot, foldPlacedMesh } from './foldPlacedMesh';
import { foldDefaultView, foldEyeDirection, foldRaisedHinge } from './foldPlacedViews';
import { foldShownFrameMotion, foldShownKey, type FoldShownAt } from './foldShownFrames';
import { registerFoldViewVerbs, type FoldViewVerbs } from './foldViewVerbs';

/** How long the camera takes to turn into 3D and back: about a quarter second (D9). */
export const FOLD_VIEW_TWEEN_MS = 250;

/** What the pane asks of the 3D paper core's runtime: the camera of each frame. */
export type FoldPlacedRuntime = Pick<Folded3dMeshRuntime, 'setCamera'>;

/**
 * The 3D layer `PaperPane` draws under its transparent tool canvas: the
 * view (`FoldPlacedPaper`) runs the core's runtime on `mesh` in `settings`,
 * paints each frame through `paint`, and attaches the runtime while it is
 * mounted; the 2D camera's frames come in through `onFrame`.
 */
export interface FoldPlacedLayer {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onFrame: (frame: CpSurfacePaperFrame) => void;
  mesh: Folded3dMesh;
  settings: RenderSettings;
  paint: (bitmap: ImageBitmap, camera: CameraUniforms) => void;
  attach: (runtime: FoldPlacedRuntime | null) => void;
  /** Colour laid over chosen faces of the mesh (`setFaceFills`): paper of other planes than the picks' dimmed. */
  fills: SpatialFaceFills | null;
}

/**
 * The frame on screen once the camera has settled on it (no drag turning it,
 * no turn in flight, the frame the pane last asked for): what the 3D picks'
 * map is built at (`foldPlacedMap`), with the state and mesh it shows.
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
   * tween, a view verb): the pane's overlays hide until it settles there.
   */
  turning: boolean;
  /** The settled frame on screen, while a 3D state is drawn; null otherwise. */
  settled: FoldPlacedSettled | null;
  /** The view cube's binding, while the pane is 3D on a wide pane; null otherwise. */
  cube: OrbitViewCubeBinding | null;
  /** The 3D view verbs while the pane is 3D (the ⋯ menu's rows, the keys); null otherwise. */
  verbs: FoldViewVerbs | null;
}

type Phase = 'flat' | 'entering' | 'placed' | 'leaving';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const easeInOut = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;

function paneDevice(frame: FoldPaneFrame, point: Vec3): [number, number] {
  const { origin, ex, ey } = frame.view;
  return [origin[0] + point[0] * ex[0] + point[1] * ey[0], origin[1] + point[0] * ex[1] + point[1] * ey[1]];
}

/** The newest value that was not null, kept across renders where it is. */
function useLastPresent<T>(value: T | null): T | null {
  const [kept, setKept] = useState<T | null>(value);
  if (value !== null && value !== kept) setKept(value);
  return value ?? kept;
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
 *   followed;
 * - back to 2D, a tween to the top view of the flat painter's own picture,
 *   turned by the camera (`foldFlatHomography`: a flat state lies in one
 *   plane, so its picture under the camera is a projective map of itself),
 *   until it lies face on and the flat painter carries on unchanged.
 *
 * The 3D picture stays up until the next state's own picture is in, flat or
 * 3D, as the flat painter's does.
 */
export function useFoldPlacedPane(options: {
  view: FoldStateView;
  sequenceId: string;
  style: PaperStyle;
  /** What the flat painter would draw now (`useFoldCanvasPaint`'s folded scene). */
  flatScene: PaperScene | null;
  /** The phone layout: no cube. */
  phone: boolean;
  /** Colour laid over chosen faces of the mesh, for as long as it is drawn. */
  faceFills?: SpatialFaceFills | null;
  /** Told each frame the camera settles on (`settled`), for the picks' map: held above, where the tools read it. */
  onSettled?: (settled: FoldPlacedSettled) => void;
}): FoldPlacedPane {
  const { view, sequenceId, style, flatScene, phone } = options;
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
  const [held, setHeld] = useState(placed);
  if (placed && !held) setHeld(true);
  else if (!placed && held && (flatShown || pictureless || scene3d === null)) setHeld(false);
  const on = placed || held;

  const flipped = view.summary?.view.flipped ?? false;
  const rotation = view.summary?.view.rotation ?? 0;
  const homeKey = `${flipped}|${rotation}`;
  const home = useMemo(() => foldHomeRotation({ flipped, rotation }), [flipped, rotation]);
  const built = useMemo(() => (on && scene3d ? foldPlacedMesh(scene3d.spatial) : null), [on, scene3d]);
  // The kernel frame is the sheet's, the same for every state of a sequence: a flat state keeps the last.
  const kernel = useLastPresent<FoldKernelFrame>(built?.kernel ?? null);
  const orient = useMemo(() => (kernel ? foldHomeOrient(home, kernel) : IDENTITY), [home, kernel]);
  const pivot = useMemo<FoldPlacedPivot | null>(() => (built ? foldMeshPivot(built, home) : null), [built, home]);
  const switchPivot = useMemo<FoldSwitchPivot | null>(
    () => (built && pivot ? { model: kernelToModel(built.kernel, built.centroid), ...pivot } : null),
    [built, pivot]
  );
  const sheet = view.summary?.sheet;
  const offset = useMemo(() => (scene3d && sheet ? foldedDisplayOffset(scene3d, sheet) : null), [scene3d, sheet]);
  const report = view.shown?.report ?? null;
  const defaultView = useMemo(
    () => foldDefaultView(scene3d ? foldRaisedHinge(scene3d.spatial, home, report) : null),
    [scene3d, home, report]
  );
  // The last flat picture shown, for the crossfade into 3D.
  const lastFlat = useLastPresent<PaperScene>(on ? null : flatScene);

  // --- What the camera's frames read, outside React.
  const live = useRef({ orient, pivot, defaultView, sequenceId, on, flatShown, built, scene3d });
  useLayoutEffect(() => {
    live.current = { orient, pivot, defaultView, sequenceId, on, flatShown, built, scene3d };
  });
  const frameRef = useRef<FoldPaneFrame | null>(null);
  const orbitViewRef = useRef<SimulatorOrbitView>(foldOrbitView(FOLD_TOP_VIEW, orient));
  const phaseRef = useRef<Phase>('flat');
  const [phase, setPhaseState] = useState<Phase>('flat');
  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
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
  const [turning, setTurning] = useState(false);
  /**
   * Whether the frame on screen is one the camera has settled on (see
   * {@link FoldPlacedSettled}): kept, and the overlays shown, when it is;
   * the overlays hidden while a frame shows the camera elsewhere.
   */
  const checkSettled = useCallback(() => {
    const drawn = drawnRef.current;
    const request = requestRef.current;
    const frame = frameRef.current;
    const { built: mesh, scene3d: scene, on: is3d, flatShown: flat } = live.current;
    if (!drawn || !request || !frame || !mesh || !scene || !is3d || flat) return;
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
    if (kept && kept.built === mesh && kept.scene === scene && kept.pivot === request.pivot && sameEye(kept.camera)) return;
    const next: FoldPlacedSettled = {
      camera: drawn,
      pivot: request.pivot,
      turn: Math.atan2(frame.view.ex[1], frame.view.ex[0]),
      built: mesh,
      scene,
    };
    settledRef.current = next;
    setSettled(next);
    onSettledRef.current?.(next);
  }, []);

  // --- The 3D layer: the core's runtime, on the mesh while a 3D state is drawn.
  const shows3d = on && !flatShown && built !== null;
  const drawn3d = shows3d && (phase === 'entering' || phase === 'placed');
  const paint = useCallback((bitmap: ImageBitmap, camera: CameraUniforms) => {
    const canvas = bitmapRef.current;
    // A flat state a preview keeps 3D is the flat picture's, turned: a 3D frame still on its way is dropped.
    if (!canvas || live.current.flatShown) {
      bitmap.close();
      return;
    }
    if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
    if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (context) {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0);
    }
    bitmap.close();
    drawnRef.current = camera;
    checkSettled();
  }, [checkSettled]);
  // The style's light, as Edit's folded figure and the Diagram's 3D pictures are lit (D14).
  const settings = useMemo(
    () => folded3dWindowRenderSettings({ style, displayStyle: 'Paper5', devicePixelRatio: simulatorDevicePixelRatio() }),
    [style]
  );
  // The core's runtime, held by the 3D view while it is mounted (`FoldPlacedPaper`):
  // the simulator's worker is started only for a 3D state, never for flat folding.
  const runtimeRef = useRef<FoldPlacedRuntime | null>(null);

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
              ? foldHomographyCss(foldFlatHomography(frame, warp, orbitView, pivotAtRef.current), frame.viewport.dpr)
              : 'none',
            opacity: fade ?? 1,
          }
        : null
    );
    const { pivot: meshPivot, on: is3d, flatShown: flat } = live.current;
    const runtime = runtimeRef.current;
    if (runtime && is3d && !flat && meshPivot) {
      const request = foldPlacedCamera(frame, meshPivot, orbitView, pivotAtRef.current);
      requestRef.current = { rotation: viewRotationFor(request.view), pivot: meshPivot };
      runtime.setCamera(request.view, request.width, request.height, request.principal);
    }
  }, []);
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
      // The user's orbit, kept for the sequence as it moves; never while the camera turns in or out on its own.
      if (phaseRef.current === 'placed' && live.current.on) setFoldOrbit(live.current.sequenceId, foldOrbitAnglesOfView(next));
    },
    [push]
  );
  const orbit = useOrbitCamera({
    initialView: foldOrbitView(FOLD_TOP_VIEW, orient),
    onView,
    interactive: on,
    input: FOLD_ORBIT_INPUT,
    perfSurface: 'fold-pane',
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
   * Turn from `from` to `to` over {@link FOLD_VIEW_TWEEN_MS}, the pivot easing
   * from `pivotFrom` to where `pivotTo` says it lies, `step` told each frame's
   * progress and `done` at the end; at once under reduced motion.
   */
  const tween = useCallback(
    (
      from: FoldOrbitAngles,
      to: FoldOrbitAngles,
      pivotFrom: Vec3 | null,
      pivotTo: Vec3 | null,
      step: (progress: number) => void,
      done: () => void
    ) => {
      stopTween();
      const frameAt = (progress: number) => {
        const frame = frameRef.current;
        if (pivotFrom && pivotTo && frame && progress < 1) {
          const t = easeInOut(progress);
          const a = paneDevice(frame, pivotFrom);
          const b = paneDevice(frame, pivotTo);
          pivotAtRef.current = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        } else pivotAtRef.current = null;
        const orient = live.current.orient;
        orbit.setView(viewCubeSnapAt(foldOrbitView(from, orient), foldOrbitView(to, orient), progress));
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
        const progress = Math.min(1, Math.max(0, (performance.now() - started) / FOLD_VIEW_TWEEN_MS));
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

  /** Finish a turn into 3D or back where it was going: a press during it takes the camera from there. */
  const settle = useCallback(() => {
    if (tweenRef.current === null) return;
    stopTween();
    if (phaseRef.current === 'leaving') endLeave();
    else if (phaseRef.current === 'entering') {
      orbit.setView(foldOrbitView(foldOrbitOf(live.current.sequenceId) ?? live.current.defaultView, live.current.orient));
      endEntry();
    }
  }, [stopTween, endLeave, endEntry, orbit]);

  // --- The switch: what `foldPaneSwitch` decides, run.
  const last = useRef<FoldPaneLast | null>(null);
  const shownCursor = view.shown?.cursor ?? view.cursorId;
  const shownPreview = view.shown?.preview ?? null;
  const shown = useMemo<FoldShownAt>(() => ({ cursor: shownCursor, preview: shownPreview }), [shownCursor, shownPreview]);
  const shownKey = foldShownKey(shown);
  useLayoutEffect(() => {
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
      orbit: foldOrbitAnglesOfView(orbit.view()),
      stored: foldOrbitOf(sequenceId),
      defaultView,
      motion: (from) => foldShownFrameMotion(steps ?? [], (id) => nodes.get(id)?.rebase, from, shown),
    });
    if (next) last.current = next;
    switch (change.kind) {
      case 'none':
        return;
      case 'enter': {
        // The kept orbit, or the state's default view the first time the sequence is 3D.
        setFoldOrbit(sequenceId, change.to);
        if (warpRef.current) warpRef.current = null;
        setPhase('entering');
        setFading(change.crossfade);
        tween(change.from, change.to, change.pivotFrom, change.pivotFrom ? (pivot?.display ?? null) : null, (progress) => {
          if (change.crossfade) setFade(1 - progress);
        }, endEntry);
        return;
      }
      case 'stay':
        if (phaseRef.current === 'leaving') settle();
        if (change.warp) warpRef.current = change.warp;
        else if (warpRef.current) clearWarp();
        if (phaseRef.current !== 'entering') {
          orbit.setView(foldOrbitView(change.orbit, orient));
          if (change.rebased) setFoldOrbit(sequenceId, change.orbit);
        }
        push();
        return;
      case 'leave': {
        stopTween();
        setFading(false);
        fadeRef.current = null;
        setPhase('leaving');
        warpRef.current = change.warp;
        tween(change.from, FOLD_TOP_VIEW, change.pivotFrom, change.warp.display, () => undefined, endLeave);
        return;
      }
      case 'flat':
        stopTween();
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
    setPhase,
  ]);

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
        if (followed && pressedViewRef.current && orbit.view() !== pressedViewRef.current) setOrbiting(true);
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
      frameRef.current = { view: frame.view, viewport: frame.viewport };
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
  // A new mesh or pivot draws at the camera the pane already has.
  useEffect(() => {
    push();
  }, [push, pivot, built, flatShown, drawn3d]);

  // --- The view verbs: the ⋯ menu's rows and the keys. While the pane is 3D, a flat state a preview keeps 3D included.
  const viewing3d = on && (phase === 'entering' || phase === 'placed');
  const facePaper = useCallback((): boolean => {
    const mesh = built?.mesh;
    const drawn = drawnRef.current;
    const surface = surfaceRef.current;
    // A flat state shown while 3D has no mesh of its own to face.
    if (live.current.flatShown || !built || !mesh?.spatial || !drawn || !surface || !scene3d) return false;
    const box = surface.getBoundingClientRect();
    const client = pointerRef.current ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const at = foldPointerInDrawnFrame(client, box, drawn);
    const hit = at ? pickSpatialMesh(mesh, drawn, [at.x, at.y]) : null;
    if (!hit) return false;
    const normals = scene3d.spatial.render.face_normals;
    const normal = applyMat3(
      home,
      kernelDirectionToModel(built.kernel, [normals[hit.face * 3] ?? 0, normals[hit.face * 3 + 1] ?? 0, normals[hit.face * 3 + 2] ?? 0])
    );
    const eye = foldEyeDirection(foldOrbitAnglesOfView(orbit.view()));
    const facing: Vec3 = dot(normal, eye) >= 0 ? normal : [-normal[0], -normal[1], -normal[2]];
    orbit.lookFrom(displayToOrbitDirection(facing));
    return true;
  }, [built, scene3d, home, orbit]);
  const verbs = useMemo<FoldViewVerbs | null>(
    () =>
      viewing3d
        ? {
            topView: () => {
              orbit.lookFrom([0, 1, 0]);
              return true;
            },
            resetView: () => {
              orbit.turnTo(foldOrbitView(live.current.defaultView, live.current.orient));
              return true;
            },
            facePaper,
          }
        : null,
    [viewing3d, orbit, facePaper]
  );
  useEffect(() => (verbs ? registerFoldViewVerbs(verbs) : undefined), [verbs]);

  // While the pane is 3D its 3D view stays mounted, a flat state a preview keeps 3D included: the
  // runtime is not restarted when the tool lets go, and the view counts as shown once. Over a flat
  // state it draws nothing; the flat picture, turned, is the pane's.
  const keptMesh = viewing3d && built ? built.mesh : null;
  const showsFlatWhile3d = keptMesh !== null && flatShown;
  useEffect(() => {
    const canvas = bitmapRef.current;
    if (!showsFlatWhile3d || !canvas) return;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }, [showsFlatWhile3d]);
  const mesh = drawn3d ? built.mesh : keptMesh;
  // Fills name the faces of the mesh they were made for: none over another one.
  const fills = drawn3d && settled?.built.mesh === mesh ? faceFills : null;
  const layer = useMemo<FoldPlacedLayer | null>(
    () => (mesh ? { canvasRef: bitmapRef, onFrame, mesh, settings, paint, attach, fills } : null),
    [mesh, onFrame, settings, paint, attach, fills]
  );
  const contentBounds = useMemo(
    () => (drawn3d && pivot && offset ? foldPlacedBounds(pivot, offset) : null),
    [drawn3d, pivot, offset]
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
    paperScene,
    offset: drawn3d ? offset : null,
    contentBounds,
    keepInViewKey: drawn3d && placedShown ? `placed:${shownKey}` : null,
    orbit: orbitMode,
    onCanvas,
    picture,
    settle,
    orbiting,
    turning: drawn3d && turning,
    settled: drawn3d && settled?.built === built ? settled : null,
    cube: viewing3d && !phone ? orbit.cube : null,
    verbs,
  };
}
