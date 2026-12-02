import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  IDENTITY_FOLDED_PLACEMENT,
  isFoldedFromCurrentCpSourceKind,
} from '../../engine/oristudioCpTypes';
import type {
  OristudioCpDocumentState,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureModel,
  FoldedFigurePlacement,
} from '../../engine/oristudioCpTypes';
import type { CanvasObjectBoxUpdate } from '../CanvasObjectOverlay';
import { foldedFigureAsTransformable } from '../canvasObjects/transformableObject';
import type { TransformableCanvasObject } from '../canvasObjects/transformableObject';
import { foldedFigureBox } from '../adapters/cpFoldedToScene';
import { useFoldedFigureSpreadReachVersion } from './foldedFigureSpreadReach';
import { isFoldedFigureStale } from './foldedFigureStaleness';
import {
  foldedFigureFlipState,
  isFoldedFigureReady,
  type FoldedAppearanceEdit,
  type FoldedFigureActionDeps,
  type FoldedModelGesture,
} from './foldedFigureActions';
import { foldedFigureStyleOptions } from './foldedFigureStyleEvent';
import { isFolded3dFigure } from './foldedFigureCapabilities';
import { canWindowFolded3dFigure, folded3dWindowIds } from './folded3dWindowFigures';
import { useWorkerGpuSupport } from '../../simulator/workerGpuSupport';
import {
  DEFAULT_FOLDED_3D_CAMERA,
  foldedFigureOtherSideCamera,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import {
  advanceFoldedFigureOrbit,
  beginFoldedFigureOrbit,
  foldedFigureOrbitChanged,
  foldedFigureOrbitClaimsPress,
} from './foldedFigureOrbitGesture';
import {
  clearFolded3dOrbit,
  getFolded3dOrbit,
  publishFolded3dOrbit,
} from './folded3dRuntime';
import { reproject3dSceneAt } from './folded3dReproject';
import {
  beginOrbitGesture,
  endOrbitGesture,
  recordOrbitMove,
  recordOrbitReproject,
} from '../../simulator/simulatorPerfProbe';
import { useFolded3dRehydration } from './useFolded3dRehydration';
import type { Vec2 } from '../annotations/annotationTransform';
import {
  clampSimulatorZoom,
  setUprightView,
  simulatorWheelZoomFactor,
  type SimulatorOrbitDrag,
  type SimulatorOrbitPoint,
} from '../../paper3d/orbit/simulatorOrbit';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { announceUprightSet } from '../../lib/uprightFeedback';
import {
  ANALYTICS_EVENTS,
  COUNT_BUCKETS,
  bucketCount,
  type FoldedFigureStyleOption,
} from '../../analytics/events';
import { track } from '../../analytics';
import type { GestureToken } from '../canvasObjects/gestureBracket';
import type { CanvasLayerBinding } from '../canvasObjects/canvasLayerBindings';
import { foldedFigureGesture } from './foldedFigureGesture';
import { foldedFigureMenuItemsWith } from './foldedFigureMenuItems';
import { queueFoldedModelWrite } from './foldedModelWriteQueue';
import { toggleHeldFacePick } from '../held/heldFacePick';
import { selectHeldFaceRow } from '../held/heldFaceRow';
import {
  deleteFoldedFigure,
  duplicateFoldedFigure,
  exportFoldedFigure,
  foldCreases,
  refoldFoldedFigure,
  setFoldedFigureDisplayStyle,
  showAnotherFoldedSolution,
} from './foldedFigureVerbs';
import { useSettingsStore } from '../../store/settingsStore';
import { effectiveObjectPaperStyle, setFoldedFigureAppearance } from '../paper/objectPaperStyle';
import { openFoldedFigureLayerOrder } from './openFoldedFigureLayerOrder';
import { foldSelectionWithLayerOrder } from './foldSelectionWithLayerOrder';

/**
 * How long a wheel must go quiet before a figure's zoom is written to the
 * document.
 *
 * A wheel gesture has no release, so this is what ends it. Long enough that a
 * trackpad's coast does not split into several undo entries, short enough that
 * letting go and pressing undo does what you expect.
 */
const FOLDED_3D_ZOOM_SETTLE_MS = 220;

/**
 * The camera a figure is currently drawn at.
 *
 * `camera` is absent on a figure folded before orbit existed and on one restored
 * from a file that never stored one, and the fold camera is the same default in
 * both cases — so this is the accessor rather than a `??` at each call site.
 */
function figureCamera(figure: OristudioCpFoldedFigureEntry): FoldedFigureCamera {
  return figure.camera ?? DEFAULT_FOLDED_3D_CAMERA;
}

/**
 * Where the figure is being drawn *right now*: the live orbit frame while a drag
 * is in flight, and the stored camera otherwise.
 *
 * The distinction is the whole of Phase 1. The store is written once per drag,
 * on release, so during a drag `figure.camera` is still the camera the press
 * started from — reading it as "the current camera" would make every move after
 * the first measure its change against the anchor rather than against the last
 * frame, and `foldedFigureOrbitChanged` would stop meaning "this move turned
 * something".
 */
function liveFigureCamera(figure: OristudioCpFoldedFigureEntry): FoldedFigureCamera {
  return getFolded3dOrbit(figure.id)?.camera ?? figureCamera(figure);
}

export interface UseFoldedFiguresOptions {
  /** The live CP document, for the staleness check. */
  cpDocument: OristudioCpDocumentState | null | undefined;
  /** Crease ids the Fold command should fold, from the CP selection. */
  selectedFoldLineIds: number[];
}

/**
 * The folded-figure binding layer: derived state, the undo-gesture protocol, and
 * the store-bound verbs that `foldedFigureActions` turns into a toolbar and a
 * context menu.
 *
 * The catalog itself is deliberately React-free and store-free; this is the
 * other half — the part that knows which store action each verb calls and that
 * every one of them must be bracketed by `runFoldedFigureAction` so it lands as
 * exactly one undo entry. Keeping it beside the catalog rather than in the panel
 * is what stops the panel accumulating a deps-memo per concern.
 */
export function useFoldedFigures({ cpDocument, selectedFoldLineIds }: UseFoldedFiguresOptions) {
  const { t } = useTranslation();
  const oristudioCpFoldedFigures = useWorkspaceStore((state) => state.oristudioCpFoldedFigures);
  const oristudioCpActiveFoldedFigureId = useWorkspaceStore(
    (state) => state.oristudioCpActiveFoldedFigureId
  );
  const oristudioCpFocusedFoldedFigureId = useWorkspaceStore(
    (state) => state.oristudioCpFocusedFoldedFigureId
  );
  const focusOristudioCpFoldedFigure = useWorkspaceStore(
    (state) => state.focusOristudioCpFoldedFigure
  );
  const setOristudioCpActiveFoldedFigure = useWorkspaceStore(
    (state) => state.setOristudioCpActiveFoldedFigure
  );
  const setOristudioCpFoldedFigurePlacement = useWorkspaceStore(
    (state) => state.setOristudioCpFoldedFigurePlacement
  );
  const setOristudioCpFolded3dCamera = useWorkspaceStore(
    (state) => state.setOristudioCpFolded3dCamera
  );
  const updateOristudioCpFoldedFigureModel = useWorkspaceStore(
    (state) => state.updateOristudioCpFoldedFigureModel
  );
  const setOristudioCpViewportOption = useWorkspaceStore(
    (state) => state.setOristudioCpViewportOption
  );
  const requestOristudioCpAction = useWorkspaceStore((state) => state.requestOristudioCpAction);
  const setOristudioCpSelection = useWorkspaceStore((state) => state.setOristudioCpSelection);
  const simulateOristudioCpCreaseRegion = useWorkspaceStore(
    (state) => state.simulateOristudioCpCreaseRegion
  );
  const canFoldSelectedModel = selectedFoldLineIds.length > 0;

  const activeFoldedFigure = useMemo(
    () =>
      oristudioCpFoldedFigures.find((figure) => figure.id === oristudioCpActiveFoldedFigureId) ??
      // Nothing selected: the toolbar acts on the most recent generated figure,
      // which is the one a just-completed fold produced. Tested through
      // `isFoldedFigureReady` rather than `snapshot?.wireframe`, which is the
      // flat witness and would skip every 3D figure — leaving the toolbar and
      // the menu acting on some older flat one.
      [...oristudioCpFoldedFigures]
        .reverse()
        .find(
          (figure) =>
            isFoldedFromCurrentCpSourceKind(figure.sourceKind) && isFoldedFigureReady(figure)
        ) ??
      null,
    [oristudioCpActiveFoldedFigureId, oristudioCpFoldedFigures]
  );

  const generatedFoldedFigures = useMemo(
    () =>
      oristudioCpFoldedFigures.filter((figure) =>
        isFoldedFromCurrentCpSourceKind(figure.sourceKind)
      ),
    [oristudioCpFoldedFigures]
  );

  /**
   * The figure the canvas has *selected*, for the floating toolbar.
   *
   * Deliberately not `activeFoldedFigure`: that memo falls back to the most
   * recent generated figure when nothing is selected, which is right for the
   * viewport toolbar (it acts on "the fold you just made") but would leave the
   * floating bar parked over that figure forever.
   */
  const selectedFoldedFigure = useMemo(
    () =>
      generatedFoldedFigures.find((figure) => figure.id === oristudioCpActiveFoldedFigureId) ??
      null,
    [generatedFoldedFigures, oristudioCpActiveFoldedFigureId]
  );

  /**
   * Which figures no longer match the creases they were folded from. Computed
   * here, once per document revision, rather than stamped onto every figure
   * during the edit — see `lib/foldedFigureStaleness.ts` for the ported test and
   * why the old always-stale flag was both wrong and unusable for refolding.
   */
  const staleFoldedFigureIds = useMemo(() => {
    const stale = new Set<string>();
    for (const figure of generatedFoldedFigures) {
      if (isFoldedFigureStale(cpDocument?.document, figure)) stale.add(figure.id);
    }
    return stale;
  }, [generatedFoldedFigures, cpDocument?.document]);

  /**
   * Give reopened 3D figures their geometry back, in the background.
   *
   * Here rather than in the panel because it is the same two derived values the
   * rest of this hook already owns — which figures came from these creases, and
   * which of them have drifted — and because a panel that mounted it would be
   * accumulating behaviour rather than composing it.
   *
   * The figure the user is working with goes first: focused if anything is,
   * otherwise selected.
   */
  useFolded3dRehydration({
    figures: generatedFoldedFigures,
    staleIds: staleFoldedFigureIds,
    priorityId: oristudioCpFocusedFoldedFigureId ?? oristudioCpActiveFoldedFigureId,
  });

  // The canvas drag's token on the layer's bracket (`foldedFigureGesture`),
  // so a whole drag records one undo entry. The bracket is module-level and
  // shared with the Properties pane; each gesture here (drag, orbit, zoom
  // burst, verb) holds its own token under its own owner, and a begin refused
  // because another owner holds the layer answers false. The continuous
  // appearance edits (a colour pick) are the pane's, through the same bracket
  // and the kernel write queue — see `useFoldedFigureProperties`.
  const gestureTokenRef = useRef<GestureToken | null>(null);

  // A Style-menu colour drag holds the same bracket under its own scope —
  // one control's run of changes, `folded-color:<figure>:front_color` — so
  // the whole drag records one entry and a canvas gesture cannot clobber it
  // (the bracket refuses a second owner). `endModelGesture` closes it; a
  // scope that is not open is a no-op, which is what lets a menu row commit
  // from blur and unmount both and record once.
  const menuGestureRef = useRef<{ gesture: FoldedModelGesture; token: GestureToken } | null>(
    null
  );

  const endOpenMenuGesture = useCallback(() => {
    const open = menuGestureRef.current;
    menuGestureRef.current = null;
    if (open && foldedFigureGesture.isOpen(open.token)) {
      void foldedFigureGesture.commit(open.token, open.gesture.label);
    }
  }, []);

  const beginFoldedFigureGesture = useCallback(() => {
    // A colour run nothing closed lands as its own entry first, rather than
    // holding the layer against the drag that follows it.
    endOpenMenuGesture();
    const token = foldedFigureGesture.begin('canvas');
    gestureTokenRef.current = token;
    return token !== null;
  }, [endOpenMenuGesture]);

  const commitFoldedFigureGesture = useCallback((label: string) => {
    const token = gestureTokenRef.current;
    gestureTokenRef.current = null;
    if (token) void foldedFigureGesture.commit(token, label);
  }, []);

  const cancelFoldedFigureGesture = useCallback(() => {
    const token = gestureTokenRef.current;
    gestureTokenRef.current = null;
    if (token) foldedFigureGesture.abort(token);
  }, []);

  /**
   * Run a discrete folded-figure action as one undo step: snapshot, act, record.
   * Every entry point that mutates a folded figure goes through this, so none of
   * them can quietly skip the undo stack the way they all used to. A verb
   * issued while another owner holds the layer — a drag in flight — is refused
   * rather than recorded against a baseline that is still moving.
   */
  const runFoldedFigureAction = useCallback(
    (label: string, action: () => void | Promise<unknown>) => {
      // A colour run still open is committed by whatever comes next, under
      // its own label, rather than refusing the verb.
      endOpenMenuGesture();
      void foldedFigureGesture.run('verb', label, action);
    },
    [endOpenMenuGesture]
  );

  const foldedGestureLabel = useCallback(
    (kind: 'move' | 'resize' | 'rotate' | 'crop') => {
      switch (kind) {
        case 'move':
          return t('panels:creasePattern.moveFoldedForm', 'Move folded form');
        case 'rotate':
          return t('panels:creasePattern.rotateFoldedForm', 'Rotate folded form');
        default:
          // A folded figure has no crop affordance, so any handle drag resizes.
          return t('panels:creasePattern.resizeFoldedForm', 'Resize folded form');
      }
    },
    [t]
  );

  // Folded figures are the third canvas-object kind. They keep their own
  // kernel-backed state, so only the box is shared with annotations; gestures
  // write back through the figure's web-side placement. A spread figure's box
  // takes its spread in once it is drawn (`foldedFigureSpreadReach.ts`).
  const spreadReach = useFoldedFigureSpreadReachVersion();
  const foldedFigureObjects = useMemo(
    () =>
      generatedFoldedFigures
        .map(foldedFigureAsTransformable)
        .filter((object): object is TransformableCanvasObject => object !== null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the reach is read through the boxes
    [generatedFoldedFigures, spreadReach]
  );

  /**
   * Which 3D figures are drawn as live GPU windows rather than as primitives in
   * the crease-pattern scene.
   *
   * One set, three consumers, and they must agree exactly: the window layer
   * mounts these, the canvas stops drawing these, and the orbit gesture stops
   * re-projecting these. A figure in two of the three is drawn twice or not at
   * all.
   *
   * Memoized on the figure list, which is also when a render model can first
   * appear — a fold adds the entry and the geometry together.
   *
   * Gated on the *worker's* GPU answer. These windows render from a worker GL
   * context, so the main-thread probe was answering someone else's question:
   * on WebKitGTK it says yes where the worker says no, and every figure then
   * became a live window that never drew instead of falling back to the 2D
   * reprojection that works everywhere. `null` (not yet probed) is treated as
   * no, which costs a reprojected frame or two before the windows appear —
   * the safe direction, since the opposite commits a canvas.
   */
  const gpuAvailable = useWorkerGpuSupport() === true;
  const folded3dWindowFigureIds = useMemo(
    () => folded3dWindowIds(generatedFoldedFigures, { gpuAvailable }),
    [generatedFoldedFigures, gpuAvailable]
  );

  const folded3dWindowFigures = useMemo(
    () => generatedFoldedFigures.filter((figure) => folded3dWindowFigureIds.has(figure.id)),
    [generatedFoldedFigures, folded3dWindowFigureIds]
  );

  /**
   * The focused figure's body takes no overlay gestures: its interior orbits the
   * camera, and the overlay polygon sits above it, so leaving it live means every
   * drag aimed at turning the model moves it instead. Handles are untouched, so a
   * focused figure can still be resized and rotated.
   *
   * The same shape inline simulations use, for the same reason — see
   * `useInlineSimulations`.
   */
  const foldedInertBodyIds = useMemo(
    () => new Set(oristudioCpFocusedFoldedFigureId ? [oristudioCpFocusedFoldedFigureId] : []),
    [oristudioCpFocusedFoldedFigureId]
  );

  /** The focused figure's transformable box, for the canvas' hit test. */
  const focusedFoldedBox = useMemo(() => {
    if (!oristudioCpFocusedFoldedFigureId) return null;
    return (
      foldedFigureObjects.find((object) => object.id === oristudioCpFocusedFoldedFigureId)?.box ??
      null
    );
  }, [foldedFigureObjects, oristudioCpFocusedFoldedFigureId]);

  const orbitDragRef = useRef<{
    id: string;
    drag: SimulatorOrbitDrag;
    /**
     * Whether this figure is drawn by the window layer, decided once at the
     * press. A windowed figure needs no re-projection, and asking again on every
     * move would walk the render model's cell table sixty times a second to
     * arrive at the same answer — the press is what fixes it, since a figure
     * cannot gain or lose its render model mid-drag.
     */
    windowed: boolean;
    /** The undo bracket, once the first move that turned the figure opened it. */
    token: GestureToken | null;
  } | null>(null);

  /** The live figure, read from the store rather than from a render-time list. */
  const figureById = useCallback(
    (id: string) =>
      useWorkspaceStore
        .getState()
        .oristudioCpFoldedFigures.find((candidate) => candidate.id === id),
    []
  );

  /**
   * Whether a canvas press at `point` (SVG user space, the space a folded
   * figure's box lives in) should turn the focused figure rather than reach the
   * tool under it.
   */
  const orbitClaimsPress = useCallback(
    (point: Vec2) =>
      oristudioCpFocusedFoldedFigureId !== null &&
      foldedFigureOrbitClaimsPress(
        oristudioCpFocusedFoldedFigureId,
        oristudioCpFocusedFoldedFigureId,
        focusedFoldedBox,
        point
      ),
    [focusedFoldedBox, oristudioCpFocusedFoldedFigureId]
  );

  /**
   * Anchor a turn. `point` is in **CSS pixels**, not the user-space point
   * {@link orbitClaimsPress} took — see `foldedFigureOrbitGesture`. The press
   * answers "is this on the figure" in the space the box lives in and "how far
   * has the hand moved" in the space the hand moves in, and those are not the
   * same space once the crease-pattern camera is zoomed or rotated.
   */
  const beginOrbit = useCallback(
    (point: SimulatorOrbitPoint) => {
      const id = oristudioCpFocusedFoldedFigureId;
      if (!id) return false;
      const figure = figureById(id);
      if (!figure) return false;
      const windowed = canWindowFolded3dFigure(figure, { gpuAvailable });
      // This surface orbits from the crease-pattern canvas rather than from
      // `SimulatorViewport` (whose own pointer handlers are switched off for a
      // folded window), so the gesture has to be opened here or a figure would
      // be the one surface the orbit readout never covered. The two paths cost
      // entirely different things, so the label names which one ran.
      beginOrbitGesture(windowed ? 'folded-3d-window' : 'folded-2d-reproject');
      orbitDragRef.current = {
        id,
        drag: beginFoldedFigureOrbit(liveFigureCamera(figure), point),
        windowed,
        // The undo snapshot is deliberately NOT taken here. A press and release
        // that never moves is a click, and snapshotting on press would put a
        // no-op entry on the stack that the user has to undo past. Taken on the
        // first move that actually turns the figure instead.
        token: null,
      };
      return true;
    },
    [figureById, gpuAvailable, oristudioCpFocusedFoldedFigureId]
  );

  /**
   * A move of the drag. Publishes to the side table, and deliberately **not** to
   * the store: a store write here produces a new `oristudioCpFoldedFigures`
   * array on every pointermove, which invalidates `staleFoldedFigureIds` (a walk
   * over every crease in the document), `foldedFigureObjects` and
   * `canvasObjects`, and re-renders the crease-pattern panel. See
   * `folded3dRuntime.ts`.
   */
  const advanceOrbit = useCallback(
    (point: SimulatorOrbitPoint) => {
      const session = orbitDragRef.current;
      if (!session) return;
      const figure = figureById(session.id);
      if (!figure) return;
      recordOrbitMove();
      const before = liveFigureCamera(figure);
      const next = advanceFoldedFigureOrbit(before, session.drag, point);
      if (!foldedFigureOrbitChanged(before, next)) return;
      if (!session.token) {
        session.token = foldedFigureGesture.begin('orbit');
        // Refused — another owner holds the layer. The turn goes on as a live
        // frame (the store is written on release either way), but nothing will
        // record it, so stop here rather than move the figure un-undoably.
        if (!session.token) return;
      }
      // A windowed figure is drawn by its mesh at the camera alone, so the
      // scene would be built and then thrown away — a BSP build and a
      // hidden-piece pass, per pointer move, for a picture nobody draws.
      //
      // Otherwise built here rather than in a render pass, because React's
      // commit is the wrong place for that work. Null when the figure has no
      // render model (reopened from a file), which the side table carries through
      // as "keep the picture you have".
      let scene = null;
      if (!session.windowed) {
        // Timed: this is the whole cost of turning an unwindowed figure, it runs
        // on this thread once per pointermove, and no worker counter can see it.
        const started = performance.now();
        scene = reproject3dSceneAt(figure, figure.displayStyle, next);
        recordOrbitReproject(performance.now() - started);
      }
      publishFolded3dOrbit(session.id, { camera: next, scene });
    },
    [figureById]
  );

  /**
   * The release. One store write, one undo entry, one analytics event — and the
   * live frame goes, so the store is the only camera again.
   */
  const commitOrbit = useCallback(() => {
    const session = orbitDragRef.current;
    orbitDragRef.current = null;
    // Before the early return: a press that never turned anything still opened a
    // gesture in `beginOrbit`, and leaving it open would attribute the next
    // drag's traffic to it.
    endOrbitGesture();
    if (!session) return;
    const live = getFolded3dOrbit(session.id);
    // The token is taken by the first move that changed the camera, and that
    // same move publishes the frame — so neither is ever set without the other,
    // and a press and release that never turned anything writes nothing at all.
    if (session.token && live) {
      // Synchronous up to its `set`, so the store carries the drag's final
      // camera before the history entry is recorded against the pre-drag one.
      void setOristudioCpFolded3dCamera(session.id, live.camera);
      void foldedFigureGesture.commit(
        session.token,
        t('panels:creasePattern.orbitFoldedForm', 'Turn folded form')
      );
      // Once per drag, and only for a drag that turned something. No properties:
      // the only numbers here are yaw and pitch, and an angle is a measured
      // value about someone's design, which the privacy contract keeps out of
      // analytics.
      track(ANALYTICS_EVENTS.foldedFigureOrbited);
    }
    // Dropped last, so the store already holds the camera the live frame was
    // drawing at: the canvas sees one change rather than a frame at the pre-drag
    // camera followed by a frame at the new one.
    clearFolded3dOrbit(session.id);
  }, [setOristudioCpFolded3dCamera, t]);

  /**
   * A drag that never got its release — the surface unmounted mid-gesture. The
   * live frame would otherwise outlive the pointer that owns it and keep
   * shadowing the stored camera.
   */
  useEffect(
    () => () => {
      const session = orbitDragRef.current;
      orbitDragRef.current = null;
      if (session) {
        clearFolded3dOrbit(session.id);
        // The bracket is module-level and would otherwise outlive the surface
        // that opened it, refusing every later gesture on the layer.
        if (session.token) foldedFigureGesture.abort(session.token);
      }
      const canvasToken = gestureTokenRef.current;
      gestureTokenRef.current = null;
      if (canvasToken) foldedFigureGesture.abort(canvasToken);
    },
    []
  );

  /**
   * A wheel burst over a focused window, in flight.
   *
   * A wheel has no release, so the burst is bounded by an idle timer instead —
   * the same shape as the drag, for the same two reasons: writing the store per
   * event would produce a new figures array sixty times a second, and it would
   * leave the user an undo entry per notch to press back through.
   */
  const zoomBurstRef = useRef<{ id: string; timer: number; token: GestureToken | null } | null>(
    null
  );

  /**
   * The store write that ends a zoom burst: one entry, one event, live frame
   * dropped. Mirrors {@link commitOrbit}, and deliberately not merged with it —
   * a drag ends when the pointer says so and a burst ends when it goes quiet.
   */
  const commitZoomRef = useRef(() => {});
  useEffect(() => {
    commitZoomRef.current = () => {
      const burst = zoomBurstRef.current;
      zoomBurstRef.current = null;
      if (!burst) return;
      window.clearTimeout(burst.timer);
      const live = getFolded3dOrbit(burst.id);
      if (live) {
        void setOristudioCpFolded3dCamera(burst.id, live.camera);
        if (burst.token) {
          void foldedFigureGesture.commit(
            burst.token,
            t('panels:creasePattern.zoomFoldedForm', 'Zoom folded form')
          );
        }
        // Once per burst. No properties: a zoom factor is a measured value about
        // someone's design, which the privacy contract keeps out of analytics.
        track(ANALYTICS_EVENTS.foldedFigureZoomed);
      }
      clearFolded3dOrbit(burst.id);
    };
  });

  /**
   * Whether a wheel at `point` should zoom the focused figure rather than the
   * crease pattern.
   *
   * The same hit test the orbit uses, and additionally only for a figure drawn
   * as a **window**: zoom is honoured by the mesh and by nothing else, so on a
   * figure still drawn from its stored picture the wheel would appear to do
   * nothing at all while also not panning the canvas.
   */
  const zoomClaimsWheel = useCallback(
    (point: Vec2) =>
      oristudioCpFocusedFoldedFigureId !== null &&
      folded3dWindowFigureIds.has(oristudioCpFocusedFoldedFigureId) &&
      foldedFigureOrbitClaimsPress(
        oristudioCpFocusedFoldedFigureId,
        oristudioCpFocusedFoldedFigureId,
        focusedFoldedBox,
        point
      ),
    [focusedFoldedBox, folded3dWindowFigureIds, oristudioCpFocusedFoldedFigureId]
  );

  /**
   * One wheel event, as the simulator's own zoom: same curve, same clamps, from
   * the module both surfaces read them from.
   *
   * Publishes to the side table, never to the store — this is transport, and it
   * is the identical argument the orbit records at length.
   */
  const zoomFocusedFigure = useCallback(
    (deltaY: number) => {
      const id = oristudioCpFocusedFoldedFigureId;
      if (!id) return;
      const figure = figureById(id);
      if (!figure) return;
      const before = liveFigureCamera(figure);
      const zoom = clampSimulatorZoom(before.zoom * simulatorWheelZoomFactor(deltaY));
      if (zoom === before.zoom) return;
      const burst = zoomBurstRef.current;
      let token: GestureToken | null;
      if (burst?.id !== id) {
        // A wheel that lands on a different figure ends the previous burst
        // properly rather than abandoning its live frame.
        if (burst) commitZoomRef.current();
        token = foldedFigureGesture.begin('zoom');
        // Refused: nothing could record the zoom, so the wheel does nothing.
        if (!token) return;
      } else {
        window.clearTimeout(burst.timer);
        token = burst.token;
      }
      zoomBurstRef.current = {
        id,
        timer: window.setTimeout(() => commitZoomRef.current(), FOLDED_3D_ZOOM_SETTLE_MS),
        token,
      };
      // No scene: only a windowed figure can be zoomed, and a window draws
      // from the camera alone.
      publishFolded3dOrbit(id, { camera: { ...before, zoom }, scene: null });
    },
    [figureById, oristudioCpFocusedFoldedFigureId]
  );

  /** A burst that never went quiet, because the surface went away. */
  useEffect(() => () => commitZoomRef.current(), []);

  const foldedOrbit = useMemo(
    () => ({
      focusedId: oristudioCpFocusedFoldedFigureId,
      focus: focusOristudioCpFoldedFigure,
      claimsPress: orbitClaimsPress,
      begin: beginOrbit,
      advance: advanceOrbit,
      commit: commitOrbit,
      claimsWheel: zoomClaimsWheel,
      zoom: zoomFocusedFigure,
    }),
    [
      advanceOrbit,
      beginOrbit,
      commitOrbit,
      focusOristudioCpFoldedFigure,
      orbitClaimsPress,
      oristudioCpFocusedFoldedFigureId,
      zoomClaimsWheel,
      zoomFocusedFigure,
    ]
  );

  const handleFoldedFigureBoxUpdate = useCallback(
    (id: string, patch: CanvasObjectBoxUpdate) => {
      const figure = useWorkspaceStore
        .getState()
        .oristudioCpFoldedFigures.find((candidate) => candidate.id === id);
      if (!figure) return;
      const base = foldedFigureBox({ ...figure, placement: IDENTITY_FOLDED_PLACEMENT });
      if (!base) return;
      const next: Partial<FoldedFigurePlacement> = {};
      if (patch.center) {
        // The overlay reports an absolute centre; placement stores the offset
        // from where the fold put the figure.
        next.offset = {
          x: patch.center.x - base.center.x,
          y: patch.center.y - base.center.y,
        };
      }
      if (patch.width !== undefined && base.width > 0) {
        // Resize is always proportional for a folded figure, so either extent
        // recovers the same scalar.
        next.scale = patch.width / base.width;
      }
      if (patch.rotation !== undefined) next.rotation = patch.rotation;
      setOristudioCpFoldedFigurePlacement(id, next);
    },
    [setOristudioCpFoldedFigurePlacement]
  );

  // Fold, and Fold with layer order…, on given creases: the selection
  // toolbar's sheet, or the selection `G` and its sibling key fold. A colour
  // run still open lands as its own entry first, as for every verb run
  // through `runFoldedFigureAction`.
  const handleFoldLines = useCallback(
    (lineIds: readonly number[]) => {
      endOpenMenuGesture();
      void foldCreases(lineIds, t);
    },
    [endOpenMenuGesture, t]
  );
  const handleFoldLinesWithLayerOrder = useCallback(
    (lineIds: readonly number[]) => {
      endOpenMenuGesture();
      void foldSelectionWithLayerOrder(lineIds, t);
    },
    [endOpenMenuGesture, t]
  );

  const handleFoldModel = useCallback(() => {
    if (canFoldSelectedModel) handleFoldLines(selectedFoldLineIds);
  }, [canFoldSelectedModel, handleFoldLines, selectedFoldLineIds]);

  const handleFoldModelWithLayerOrder = useCallback(() => {
    if (canFoldSelectedModel) handleFoldLinesWithLayerOrder(selectedFoldLineIds);
  }, [canFoldSelectedModel, handleFoldLinesWithLayerOrder, selectedFoldLineIds]);

  const trackStyled = useCallback(
    (figure: OristudioCpFoldedFigureEntry, options: readonly FoldedFigureStyleOption[]) => {
      for (const option of options) {
        track(ANALYTICS_EVENTS.foldedFigureStyled, {
          option,
          mode: isFolded3dFigure(figure) ? 'spatial' : 'flat',
        });
      }
    },
    []
  );

  /**
   * Write part of a figure's model from the Style menu. Without a gesture the
   * change is one entry through the layer's verb. With one, the first change
   * opens the bracket under `gesture.scope` and every change streams through
   * the kernel write queue — at most one round trip in flight per figure, the
   * rest coalesced — until {@link endFoldedModelGesture} commits, which drains
   * the queue and records once. A run refused because another owner holds the
   * layer (a pane slider, a canvas drag) writes nothing.
   */
  const updateFoldedModel = useCallback(
    (
      figure: OristudioCpFoldedFigureEntry,
      update: Partial<OristudioCpFoldedFigureModel>,
      gesture?: FoldedModelGesture
    ) => {
      if (!gesture) {
        trackStyled(figure, foldedFigureStyleOptions(update));
        runFoldedFigureAction(
          t('panels:creasePattern.changeFoldedModel', 'Change folded model'),
          () => updateOristudioCpFoldedFigureModel(figure.id, update)
        );
        return;
      }
      const open = menuGestureRef.current;
      if (
        !open ||
        open.gesture.scope !== gesture.scope ||
        !foldedFigureGesture.isOpen(open.token)
      ) {
        // Another run still open closes first, as its own entry. One event
        // per run, here, rather than one per pointer move.
        endOpenMenuGesture();
        const token = foldedFigureGesture.begin(gesture.scope);
        if (!token) return;
        menuGestureRef.current = { gesture, token };
        trackStyled(figure, foldedFigureStyleOptions(update));
      }
      queueFoldedModelWrite(figure.id, update);
    },
    [endOpenMenuGesture, runFoldedFigureAction, updateOristudioCpFoldedFigureModel, trackStyled, t]
  );

  const endFoldedModelGesture = useCallback(
    (scope: string) => {
      if (menuGestureRef.current?.gesture.scope !== scope) return;
      endOpenMenuGesture();
    },
    [endOpenMenuGesture]
  );

  /**
   * Pin a paper-style field on a figure from the Style menu, under the same
   * gesture protocol as {@link updateFoldedModel}: one entry through the
   * override verb without a gesture, one run per control with. The kernel
   * model follows through the paper-style mirror, so a colour drag is still a
   * queued round trip per coalesced tick and the bracket's commit still waits
   * for the kernel's answer. Counted once per run, never per pointer move.
   */
  const setFoldedAppearance = useCallback(
    (
      figure: OristudioCpFoldedFigureEntry,
      edit: FoldedAppearanceEdit,
      gesture?: FoldedModelGesture
    ) => {
      const surface = isFolded3dFigure(figure) ? 'folded-3d' : 'folded-flat';
      if (!gesture) {
        track(ANALYTICS_EVENTS.paperStyleOverridden, {
          surface,
          field: edit.field,
          reset: edit.value === undefined,
        });
        void setFoldedFigureAppearance(figure.id, edit.field, edit.value);
        return;
      }
      const open = menuGestureRef.current;
      if (
        !open ||
        open.gesture.scope !== gesture.scope ||
        !foldedFigureGesture.isOpen(open.token)
      ) {
        endOpenMenuGesture();
        const token = foldedFigureGesture.begin(gesture.scope);
        if (!token) return;
        menuGestureRef.current = { gesture, token };
        track(ANALYTICS_EVENTS.paperStyleOverridden, { surface, field: edit.field, reset: false });
      }
      useWorkspaceStore
        .getState()
        .setOristudioCpFoldedFigureAppearance(figure.id, edit.field, edit.value);
    },
    [endOpenMenuGesture]
  );

  // The display style, so a figure's effective style can be resolved for the
  // Style menu's colour rows and its switches know what clearing a pin hands
  // back; the rows re-render when it moves.
  const displayPaperStyle = useSettingsStore((state) => state.paperStyle.display);
  const foldedPaperStyle = useCallback(
    (figure: OristudioCpFoldedFigureEntry) => effectiveObjectPaperStyle(figure, displayPaperStyle),
    [displayPaperStyle]
  );

  const handleDuplicateFoldedFigure = useCallback(() => {
    if (!activeFoldedFigure) return;
    endOpenMenuGesture();
    void duplicateFoldedFigure(activeFoldedFigure.id, t);
  }, [activeFoldedFigure, endOpenMenuGesture, t]);

  /** Delete a folded figure by id, defaulting to the one the menu is acting on. */
  const handleDeleteFoldedFigure = useCallback(
    (figureId?: string) => {
      const id = figureId ?? activeFoldedFigure?.id;
      if (!id) return;
      void deleteFoldedFigure(id, t);
    },
    [activeFoldedFigure, t]
  );

  /**
   * The folded-figure verbs, shared by the floating toolbar and the right-click
   * menu (see `buildFoldedFigureActions`). Every call goes through
   * `runFoldedFigureAction` so each verb lands as exactly one undo entry.
   */
  const foldedFigureActionDeps = useMemo<Omit<FoldedFigureActionDeps, 't'>>(
    () => ({
      // One verb, two mechanisms. A flat figure turns the paper over, which is a
      // kernel model write; a 3D figure moves the eye to the antipodal camera,
      // which is a re-projection and reaches no kernel at all. Branching here
      // rather than in the catalog keeps the catalog store-free.
      // The fold camera, not the identity: a figure opens at the isometric the
      // simulator opens at, and "reset" means the view you were given, not a
      // view nobody chose.
      resetView: (figure) =>
        runFoldedFigureAction(
          t('panels:creasePattern.resetFoldedModelView', 'Reset folded model view'),
          () =>
            setOristudioCpFolded3dCamera(figure.id, {
              ...DEFAULT_FOLDED_3D_CAMERA,
              // Spread over the default rather than replacing it: an upright the
              // user set survives a reset, because which way the model is up is
              // a property of the model and not of the current look at it.
              // "Clear upright" is the verb that discards it, and it says so.
              orient: liveFigureCamera(figure).orient,
            })
        ),
      setUpright: (figure) => {
        runFoldedFigureAction(
          t('panels:creasePattern.setFoldedModelUpright', 'Set folded model upright'),
          () =>
            setOristudioCpFolded3dCamera(figure.id, setUprightView(liveFigureCamera(figure)))
        );
        announceUprightSet(t);
      },
      flip: (figure) =>
        isFolded3dFigure(figure)
          ? runFoldedFigureAction(
              t('panels:creasePattern.viewFoldedModelOtherSide', 'View from the other side'),
              () =>
                setOristudioCpFolded3dCamera(
                  figure.id,
                  foldedFigureOtherSideCamera(figure.camera)
                )
            )
          : runFoldedFigureAction(
              t('panels:creasePattern.flipFoldedModel', 'Flip folded model'),
              () =>
                updateOristudioCpFoldedFigureModel(figure.id, {
                  state: foldedFigureFlipState(figure),
                })
            ),
      setDisplayStyle: (figure, style) => {
        trackStyled(figure, ['display_style']);
        void setFoldedFigureDisplayStyle(figure.id, style, t);
      },
      updateModel: updateFoldedModel,
      endModelGesture: endFoldedModelGesture,
      paperStyle: foldedPaperStyle,
      inheritedPaperStyle: displayPaperStyle,
      setAppearance: setFoldedAppearance,
      // The Properties pane runs these same verbs (`foldedFigureVerbs.ts`); a
      // colour run the menu still has open is committed first, under its own
      // label, as `runFoldedFigureAction` does for every verb here.
      foldAnother: (figure) => {
        endOpenMenuGesture();
        void showAnotherFoldedSolution(figure.id, t);
      },
      duplicate: (figure) => {
        endOpenMenuGesture();
        void duplicateFoldedFigure(figure.id, t);
      },
      remove: (figure) => void deleteFoldedFigure(figure.id, t),
      // A chosen layer order refolds with it (H4), saying what it came to.
      refold: (figure) => {
        endOpenMenuGesture();
        void refoldFoldedFigure(figure.id, t);
      },
      // Derived, not stamped: an edit outside a figure's source region leaves it
      // alone, which is the whole point of porting Oriedita's box + content
      // check. Memoized on the document so a pan or a selection does not re-run
      // it, and never touched on the edit path.
      isStale: (figure) => staleFoldedFigureIds.has(figure.id),
      // Not wrapped in runFoldedFigureAction: saving a file changes nothing
      // about the document, so it is not an undo step.
      exportFigure: (figure) => exportFoldedFigure(figure.id, t),
      // Opening the dialog writes nothing; its Apply is the one entry, which
      // the verb brackets itself, after the dialog has answered.
      openLayerOrder: (figure) => {
        endOpenMenuGesture();
        void openFoldedFigureLayerOrder(figure.id, t);
      },
      // Arming the pick writes nothing; the pick it waits for is the entry.
      // Read from the store as the menu is built; the toolbar reads its own.
      holdStill: (figure) => {
        endOpenMenuGesture();
        toggleHeldFacePick(figure.id);
      },
      heldFace: (figure) => selectHeldFaceRow(useWorkspaceStore.getState(), figure.id),
      holdingStill: (figure) => useWorkspaceStore.getState().oristudioCpHeldFacePick?.figureId === figure.id,
      // What a 3D verdict offers to do about itself. None of the three is an
      // undo step: two only change what is shown, and the third opens a
      // simulation window, which records its own.
      runNoticeAction: (figure, notice) => {
        switch (notice.action?.id) {
          case 'show-issues':
            // The crossing's own vertices are exactly what CheckCamv reports as
            // `SpatialSelfIntersection`, already worded in every locale — so
            // this reveals an existing overlay rather than adding a second one.
            setOristudioCpViewportOption('camvIssuesVisible', true);
            requestOristudioCpAction('CheckCamv');
            return;
          case 'select-creases':
            setOristudioCpSelection({
              ...emptyOristudioCpSelection(),
              lines: [...notice.action.lineIds],
            });
            return;
          case 'simulate-instead': {
            // The **scoped** ids, exactly as the refusal dialog uses them: a
            // region is matched by every crease inside it, aux lines included,
            // so handing `sourceLineIds` — which is colour-filtered — to
            // `resolveInlineSimulationRegion` makes any region containing one
            // construction line resolve to null and fall through to the panel.
            // That is the one outcome the "simulate inline" decision exists to
            // prevent, and both doors have to honour it.
            const lineIds = notice.action.lineIds;
            if (lineIds.length === 0) return;
            track(ANALYTICS_EVENTS.foldSimulationRun, {
              source: 'fold-3d-no-layer-order',
              crease_count_bucket: bucketCount(lineIds.length, COUNT_BUCKETS),
            });
            void simulateOristudioCpCreaseRegion(lineIds);
            return;
          }
          // Layer constraints that need a look since an edit: the dialog, on them (D14).
          case 'review-layer-order':
            endOpenMenuGesture();
            void openFoldedFigureLayerOrder(figure.id, t, { via: 'review' });
            return;
          case undefined:
            return;
        }
      },
    }),
    [
      updateOristudioCpFoldedFigureModel,
      updateFoldedModel,
      endFoldedModelGesture,
      foldedPaperStyle,
      displayPaperStyle,
      setFoldedAppearance,
      trackStyled,
      setOristudioCpFolded3dCamera,
      endOpenMenuGesture,
      runFoldedFigureAction,
      setOristudioCpViewportOption,
      requestOristudioCpAction,
      setOristudioCpSelection,
      simulateOristudioCpCreaseRegion,
      staleFoldedFigureIds,
      t,
    ]
  );

  /**
   * The folded-figure layer as one {@link CanvasLayerBinding}. A press selects
   * *and* focuses (there is no second-press rule — adding one made turning the
   * model take two clicks); the press that focuses is still the press that
   * moves, because the body only goes inert for the next press. `focus` is a
   * no-op on a flat figure, so the selection is set either way.
   */
  const binding = useMemo<CanvasLayerBinding>(
    () => ({
      kinds: ['folded-figure'],
      transformables: foldedFigureObjects,
      // Figures are framed through the canvas's `foldedFigures` prop, which draws them.
      overlayBoxes: [],
      inertBodyIds: foldedInertBodyIds,
      select: (id) => {
        setOristudioCpActiveFoldedFigure(id);
        focusOristudioCpFoldedFigure(id);
      },
      release: () => setOristudioCpActiveFoldedFigure(null),
      applyBoxUpdate: handleFoldedFigureBoxUpdate,
      beginGesture: () => beginFoldedFigureGesture(),
      commitGesture: (_id, kind) => commitFoldedFigureGesture(foldedGestureLabel(kind)),
      cancelGesture: () => cancelFoldedFigureGesture(),
      remove: handleDeleteFoldedFigure,
      contextMenu: (id, deps) => {
        const figure = oristudioCpFoldedFigures.find((candidate) => candidate.id === id);
        if (!figure) return null;
        // Act on the *clicked* figure, not the active one, so the menu is
        // correct even before the selection this sets has settled.
        setOristudioCpActiveFoldedFigure(id);
        return {
          targetKind: 'folded-figure',
          build: () => foldedFigureMenuItemsWith(figure, foldedFigureActionDeps, deps.t),
        };
      },
    }),
    [
      foldedFigureObjects,
      foldedInertBodyIds,
      setOristudioCpActiveFoldedFigure,
      focusOristudioCpFoldedFigure,
      handleFoldedFigureBoxUpdate,
      beginFoldedFigureGesture,
      commitFoldedFigureGesture,
      cancelFoldedFigureGesture,
      foldedGestureLabel,
      handleDeleteFoldedFigure,
      oristudioCpFoldedFigures,
      foldedFigureActionDeps,
    ]
  );

  return {
    binding,
    figures: oristudioCpFoldedFigures,
    generated: generatedFoldedFigures,
    active: activeFoldedFigure,
    selected: selectedFoldedFigure,
    staleIds: staleFoldedFigureIds,
    transformableObjects: foldedFigureObjects,
    /** 3D figures drawn as GPU windows — see `folded3dWindowFigureIds`. */
    windowIds: folded3dWindowFigureIds,
    windowFigures: folded3dWindowFigures,
    /** Bodies the overlay must not take gestures for — see `foldedInertBodyIds`. */
    inertBodyIds: foldedInertBodyIds,
    /**
     * The orbit gesture, for the canvas to consult on a press that fell through
     * an inert body. `claimsPress` first; the other three only mean anything
     * once it has said yes.
     *
     * Memoised because it is passed straight through as a canvas prop, and the
     * canvas is the most render-sensitive surface in the app — a fresh object
     * every render would defeat memoising it later, at the point where someone
     * is memoising it precisely because it got slow.
     */
    orbit: foldedOrbit,
    actionDeps: foldedFigureActionDeps,
    canFoldSelectedModel,
    beginGesture: beginFoldedFigureGesture,
    commitGesture: commitFoldedFigureGesture,
    cancelGesture: cancelFoldedFigureGesture,
    gestureLabel: foldedGestureLabel,
    applyBoxUpdate: handleFoldedFigureBoxUpdate,
    foldModel: handleFoldModel,
    /** Fold with layer order… on the selection, for its key (row H5). */
    foldModelWithLayerOrder: handleFoldModelWithLayerOrder,
    /** Fold given creases, and Fold with layer order… on them: the selection toolbar's two fold verbs. */
    foldLines: handleFoldLines,
    foldLinesWithLayerOrder: handleFoldLinesWithLayerOrder,
    duplicate: handleDuplicateFoldedFigure,
    remove: handleDeleteFoldedFigure,
  };
}
