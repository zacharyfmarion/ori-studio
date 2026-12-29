import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { KnownCreases } from './captureCreases';
import { registerCanvasSessionEnder } from '../../cp-workspace/canvasObjects/canvasSessions';
import { foldedFigureCameraOf } from '../../paper3d/folded3dCamera';
import type { SimulatorOrbitView } from '../../paper3d/orbit/simulatorOrbit';
import type { PaperFloorBinding } from '../../paper3d/paperFloor';
import { DEFAULT_SIMULATOR_SETTINGS, simulatorMaterialOptions } from '../../lib/simulatorSettings';
import { FoldPlayhead } from '../../simulator/foldPlayhead';
import type {
  SimulatorSessionCaptureOptions,
  SimulatorShapeRestore,
} from '../../simulator/simulatorSession';
import type { SimulatorViewportHandle } from '../../simulator/SimulatorViewport';
import type { SimulatorShortcutId } from '../../keyboard/shortcuts';
import {
  runSimulatorShortcut,
  useSimulatorShortcuts,
  type SimulatorShortcutHandlers,
  type SimulatorVerbSource,
} from '../../simulator/useSimulatorShortcuts';
import {
  useSimulatorRuntime,
  type SimulatorFrameView,
  type SimulatorRuntime,
} from '../../simulator/useSimulatorRuntime';
import { useWorkerGpuSupport } from '../../simulator/workerGpuSupport';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { SIMULATED_FRAME_PX } from '../../store/workspaceStore/diagramPatternSources';
import {
  releaseSimulatorClient,
  retainSimulatorClient,
} from '../../store/workspaceStore/simulatorRuntime';
import {
  stepById,
  type DiagramCpScope,
  type DiagramScenePicture,
  type DiagramSimulatedShape,
  type DiagramSimulatedView,
} from '../document/diagramDocument';
import { diagramPaperStyle, SIMULATED_FOLD_EDGE_ANGLE } from '../pictures/diagramPaperStyle';
import { stepDiagramStyle } from '../pictures/stepDiagramStyle';
import { surelyDrawnNow } from '../pictures/storedScene';
import type { PaperLight } from '../../lib/paper/paperStyle';
import { trackDiagramSimulationFoldedAgain, trackDiagramSimulationResumed } from '../../analytics';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import { appliedViewOf, turnedAs, type AppliedStepView } from './applyView';
import {
  publishOpenSimulator,
  publishSimulatedOrderSwitch,
  registerSimulatedSaveNow,
  type OpenSimulator,
} from './openLinkedPose';
import {
  afterHistoryMoves,
  sameCamera,
  type PoseController,
  type SimulatedCapture,
  type SimulatedSave,
} from './poseController';
import { SIMULATED_SAMPLES, simulatedPaperOf, type SimulatedPaperMap } from './simulatedPoseCarry';
import { savedShapeOf, simulatorShapeOf, storedSimulatedShape } from './simulatedShape';
import { sameSpatialView } from './spatialPoseCarry';
import { useDiagramSimulatedHand, type DiagramSimulatedHand } from './useDiagramSimulatedHand';
import { useSimulatedFoldedOrder, type FoldedOrderHost } from './useSimulatedFoldedOrder';
import type { PoseTurn } from './usePoseTurn';
import { useSimulatedModel, type OwnSimulatorPattern } from './useSimulatedModel';
import { useSimulatedPoseRoom, type SimulatedPoseRoom } from './useSimulatedPoseRoom';

/** Fold % per arrow press and per Step: Simulate's and an inline window's. */
const FOLD_STEP_PERCENT = 5;

/** How often the fold readout follows the playhead while it plays. */
const READOUT_INTERVAL_MS = 66;

/**
 * The simulator's own defaults, not the Simulate workspace's settings: a step's
 * picture must not change with a reader's preferences, and its 0% picture
 * takes none either.
 */
const MATERIAL = simulatorMaterialOptions(DEFAULT_SIMULATOR_SETTINGS);

/** The render edge the shared canvas opens at, before the view reports its size. */
const INITIAL_RENDER_EDGE = 512;

/** What a fold % is stored to: a tenth of a percent, so a pause mid-play is one pose. */
function storedPercent(percent: number): number {
  return Math.round(percent * 10) / 10;
}

/** Whether a pose is where another is, to well under what a drag or a slider step moves. */
function samePose(
  a: { foldPercent: number; view: DiagramSimulatedView },
  b: { foldPercent: number; view: DiagramSimulatedView }
): boolean {
  return Math.abs(a.foldPercent - b.foldPercent) < 0.05 && sameCamera(a.view, b.view);
}

/**
 * Whether a step Pose cannot put positions back on is, untouched, as the step
 * already is: at 0%, the flat sheet a fold from flat is; or one whose shape is
 * another build's, which an untouched Pose never replaces.
 */
function keptWithoutPositions(render: DiagramSimulatedPoseRender): boolean {
  return (
    render.foldPercent === 0 || (render.shape !== undefined && savedShapeOf(render.shape) === null)
  );
}

/**
 * The step's picture where an earlier build may have drawn it, for this one to
 * draw again from the same positions; else null. No earlier one drew the
 * finished fold's order, and a bitmap does not tell.
 */
function earlierPicture(
  stepId: string,
  render: DiagramSimulatedPoseRender
): DiagramScenePicture | null {
  const { diagram } = useWorkspaceStore.getState();
  const step = diagram ? stepById(diagram, stepId) : null;
  // The step the view shows, not one of its id in a diagram opened over this one.
  if (step?.source?.kind !== 'cp' || step.source.render !== render) return null;
  const { picture } = step;
  if (picture?.kind !== 'scene' || render.foldedOrder || keptWithoutPositions(render)) return null;
  return surelyDrawnNow(picture) ? null : picture;
}

/**
 * Whether the worker refused a step's positions though its creases are the
 * ones it was posed on: another build's mesh of the same sheet, one that
 * merged or cut it differently. Pose then keeps its picture until Fold Again.
 * Not at 0%, where a fold from flat is the flat sheet the step shows.
 */
function shapeOutdated(
  render: DiagramSimulatedPoseRender,
  restored: SimulatorShapeRestore | null,
  stale: boolean
): boolean {
  return restored === 'mismatch' && !stale && render.foldPercent !== 0;
}

/**
 * What tells one stored shape from another at the same fold % and camera:
 * its positions, pins and pose, as the step stores them. Empty for none.
 */
function shapeKey(shape: DiagramSimulatedShape | undefined): string {
  return shape ? `${String(shape.state)}|${String(shape.pins ?? '')}|${shape.posed === true}` : '';
}

/**
 * A save the view handed over and has not yet seen land: a step's render
 * landing that matches one is the view's own pose, or one it has moved on
 * from, never a change to follow.
 */
interface SentSave {
  foldPercent: number;
  view: DiagramSimulatedView;
  /** Its shape's {@link shapeKey} once its capture answered; undefined before, null for no capture. */
  shape: string | null | undefined;
  /** Drawn with the Folded layer order setting on. */
  foldedOrder: boolean;
  /** The light it gives the step (null, the diagram's), until it has: a save after it is drawn in it too. */
  light?: PaperLight | null;
  /** The view's count of edits when it was captured (`editsRef`). */
  edits: number;
  /** The paper was still when captured: settled, or held. */
  still: boolean;
}

/**
 * What a save gives the step beside its pose: a light it is drawn in, another
 * step's view, which it is drawn from, or a switch turned, which counted it.
 */
type SaveGives = Pick<SimulatedSave, 'light' | 'counted'> & { view?: DiagramSimulatedView };

/** A hand change waiting for the paper to rest (`commitAtRest`). */
interface WaitingCommit {
  /** A frame since the change said the paper is moving: a converged frame after it is a rest. */
  moved: boolean;
  /** It came to rest while a pull was in the hand: it commits when the pull ends. */
  rested: boolean;
}

/**
 * Where Pose's simulator is:
 * - `loading`: the region's model is being built, or the solver is loading it;
 * - `ready`: live, and the transport and the keys are its;
 * - `outdated`: the step's positions are another build's mesh of its sheet
 *   (`shapeOutdated`): its picture shows until Fold Again, the solver paused;
 * - `no-pattern`: no crease pattern is open to fold the region from;
 * - `missing`: the region is not in the crease pattern any more;
 * - `unavailable`: the region has no model the simulator can fold, or the
 *   pattern could not be segmented;
 * - `no-gpu`: the simulator's worker has no WebGL2, so nothing can be drawn
 *   live (an inline window is GPU-only for the same reason);
 * - `error`: the solver failed.
 */
export type DiagramSimulatedPoseStatus =
  'loading' | 'ready' | 'outdated' | 'no-pattern' | 'missing' | 'unavailable' | 'no-gpu' | 'error';

/** A step's simulated render, as Pose opens it and follows it. */
export interface DiagramSimulatedPoseRender {
  foldPercent: number;
  view: DiagramSimulatedView;
  shape?: DiagramSimulatedShape;
  /** Its layers are drawn in the finished fold's order. */
  foldedOrder?: true;
}

export interface DiagramSimulatedPose {
  status: DiagramSimulatedPoseStatus;
  error: string | null;
  viewportRef: RefObject<SimulatorViewportHandle | null>;
  runtime: Pick<SimulatorRuntime, 'gpuActive' | 'setRenderSettings'>;
  /** The viewport moved its camera: drawn, and saved with the rest when Pose saves. */
  pushCamera: (view: SimulatorOrbitView, width: number, height: number) => void;
  /** The camera the view shows, as the step would store it; null before the first draw. */
  view: DiagramSimulatedView | null;
  /** The view's size in the device px it draws at; null before the first draw. */
  size: { width: number; height: number } | null;
  /**
   * Whether the view shows the pose the step's picture was captured at,
   * settled or held there, and the hands have changed nothing since.
   */
  atStored: boolean;
  /**
   * Opened on positions the step saved before its solver settled, and nothing
   * has moved them since: the model is held where it was saved, its solver
   * still, until {@link resume} — or play, a scrub, a step, Back to Flat.
   */
  held: boolean;
  /** Let held positions go on: the solver resumes from them, at rest, toward their fold %. */
  resume: () => void;
  /** Fold an `outdated` step again from flat, at its fold % and camera: from then on, leaving Pose saves it. */
  foldAgain: () => void;
  playing: boolean;
  /** The fold %, as the slider and the readout show it. */
  foldPercent: number;
  togglePlay: () => void;
  /** Fold on to the next {@link FOLD_STEP_PERCENT}. */
  step: () => void;
  scrub: (percent: number) => void;
  /** Back to flat, the camera kept. */
  rewind: () => void;
  /**
   * Run one of the simulator's verbs as its key runs it (`runSimulatorShortcut`),
   * through the very handlers the keys have: the context menu's rows, which
   * say where they came from.
   */
  runVerb: (id: SimulatorShortcutId, source: SimulatorVerbSource) => void;
  /**
   * The simulator's tools on the step (`useDiagramSimulatedHand`): the
   * canvas's input and tint, the rail's and the bar's descriptors. Live only
   * while {@link status} is `ready`.
   */
  hand: DiagramSimulatedHand;
  /** Turn Model on the model: its rings, their gesture, and what they turned. */
  turn: PoseTurn;
  /** The floor under the model (`useSimulatedPoseRoom`), for the stage to lay under the canvas with the rings. */
  floor: PaperFloorBinding;
}

/**
 * Pose's live simulator for a step shown as Simulated (D19): the region's
 * model in the simulator's worker, opened on the positions the step saved —
 * held there, still, as they were — or, for a step saved without them or one
 * whose creases changed since, folded from flat at the step's fold % and
 * camera; for positions another build meshed differently, its picture until
 * Fold Again; the transport, the simulator's tools (`hand`) and its keys
 * while it is shown.
 *
 * Nothing is captured as the model moves or rests on its own: orbits, scrubs
 * and play make many small rests. Leaving Pose — Done, Escape, another step —
 * saves what it shows at that moment, through `onSave`, which is the step's
 * pose controller: the positions, the picture drawn from them at the camera
 * shown, the fold % and whether the solver had settled, read in one worker
 * call, the worker held until it answers; a pull in the hand is kept first.
 * So does Refresh on the step while it is open here
 * (`registerSimulatedSaveNow`), and Copy view from's Apply, once the view is
 * turned to the other step's (`publishOpenSimulator`). A view untouched since
 * it opened on the step's own positions — or since its own last save landed —
 * saves nothing, unless the step's picture is out of date (`wantsSave`) or, on
 * leaving, an earlier build may have drawn it (`earlierPicture`) and this one
 * draws it otherwise: what it shows is the step as it is.
 *
 * What the hands do is one deliberate act each, so each commits on its own
 * (`commitAtRest`): once the paper comes to rest after it, as one "Adjust
 * pose" undo step through the same capture and controller, never with a pull
 * in the hand. A later change before that rest replaces the wait, and a
 * restore — an undo, Reset, Fold Again — drops it.
 *
 * The model is the one the step's 0% picture is drawn from
 * (`useSimulatedModel`), so 0% here and headless are one picture, framed
 * on its shape (D3) as the picture is.
 *
 * With the step's Folded layer order on, its layers are drawn in the order of
 * the finished fold (`useSimulatedFoldedOrder`), live and saved alike.
 */
export function useDiagramSimulatedPose({
  stepId,
  scope,
  known,
  own = null,
  render,
  onSave,
  wantsSave,
  readFoldedOrder,
  foldKey,
  turnModel = false,
}: {
  stepId: string;
  scope: DiagramCpScope;
  /** What the step remembers of its creases: its sheet is found wherever it is now. */
  known: KnownCreases;
  /** The step's own pattern, for one that has its own; null or absent for Edit's. */
  own?: OwnSimulatorPattern | null;
  /** The step's simulated pose: what the view opens at, and follows on an undo. */
  render: DiagramSimulatedPoseRender;
  /** Commit a save, and say what it came to; null for one replaced before its turn, or never made. */
  onSave: (save: SimulatedSave) => Promise<DiagramCaptureOutcome | null>;
  /** Whether a save would commit anything, `untouched` the view still the step's own positions. */
  wantsSave: (untouched: boolean) => boolean;
  /** The layers of its finished fold (`PoseController.foldedOrder`). */
  readFoldedOrder?: PoseController['foldedOrder'];
  /** Which finished fold the step has now (`finishedFoldKey`). */
  foldKey?: string;
  /** Turn Model is on, and the step's pose can change: its rings on the model. */
  turnModel?: boolean;
}): DiagramSimulatedPose {
  const model = useSimulatedModel({ stepId, scope, known, own });
  const { stale, fold } = model;

  const gpu = useWorkerGpuSupport();
  const bitmapOutput = useMemo(
    () => (gpu === true ? { width: INITIAL_RENDER_EDGE, height: INITIAL_RENDER_EDGE } : null),
    [gpu]
  );
  const drawable = gpu === true ? fold : null;

  const orderHostRef = useRef<FoldedOrderHost>({ draw: () => {}, save: () => {} });
  const foldedOrder = useSimulatedFoldedOrder({
    on: render.foldedOrder === true,
    fold: drawable,
    foldKey,
    read: readFoldedOrder,
    hostRef: orderHostRef,
  });
  const {
    drawn: drawnInOrder,
    drawnIn: orderDrawnIn,
    kept: keptOrder,
    follow: followOrder,
  } = foldedOrder;

  const viewportRef = useRef<SimulatorViewportHandle | null>(null);
  const playheadRef = useRef(new FoldPlayhead(render.foldPercent));
  const [foldPercent, setFoldPercentShown] = useState(render.foldPercent);
  const [playing, setPlaying] = useState(false);
  const [view, setView] = useState<DiagramSimulatedView | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [settled, setSettled] = useState(false);
  const [held, setHeld] = useState(false);
  const [outdated, setOutdated] = useState(false);

  // Read when Pose saves: refs, so a frame or a drag re-renders nothing.
  const viewRef = useRef<DiagramSimulatedView | null>(null);
  const convergedRef = useRef(false);
  const playingRef = useRef(false);
  const readyRef = useRef(false);
  /** The render the view last went to: the one it opened on, or one it followed. */
  const followedRef = useRef(render);
  /** The finished fold the step had then: another with the same pose is a layer order applied, or its undo. */
  const followedFoldRef = useRef(foldKey);
  /**
   * The model is in the step's own stored positions: put back, or its own
   * save landed, and nothing has moved the fold, the hands or let held ones
   * go on since.
   */
  const ownShapeRef = useRef(false);
  /** The positions shown were saved unsettled and nothing has let them go on: {@link DiagramSimulatedPose.held}. */
  const heldRef = useRef(false);
  /** The step's positions were refused as another build's and Fold Again is not pressed: status `outdated`. */
  const outdatedRef = useRef(false);
  const staleRef = useRef(stale);
  /**
   * The saves handed over and not yet seen come back, oldest first: a save of
   * one of them landing is the view's own pose, or one it has moved on from,
   * never a change to follow. Told by fold %, camera and shape, so two hand
   * commits at one fold and camera are two, and an undo between them is
   * followed.
   */
  const sentRef = useRef<SentSave[]>([]);
  /**
   * The view's changes to the paper so far — the fold moved, or the hands —
   * so a save that lands with none made since its capture leaves the view the
   * step's own again, and leaving adds no second, identical undo step.
   */
  const editsRef = useRef(0);
  /** A hand change waiting for the paper to rest; see {@link WaitingCommit}. */
  const waitRef = useRef<WaitingCommit | null>(null);
  /**
   * Bumped by each hand change, restore and leave: a hand commit's capture
   * that answers at another count is dropped, the paper it read replaced.
   */
  const commitsRef = useRef(0);
  /**
   * The saves handed over as they were asked for so far, which no hand commit
   * is. One made while a hand commit was being captured holds that paper too,
   * and what it was made for besides — a light, a view, the layer order — so
   * the commit is dropped, not landed over it as the step was before.
   */
  const handedRef = useRef(0);
  /**
   * Restores on their way — an undo's or Fold Again's — until each answers.
   * A hand change the worker answers meanwhile was made on the paper they
   * replace, so it commits nothing.
   */
  const restoringRef = useRef(0);
  /** The hands, once bound: what the frames, the follow and Fold Again tell them. */
  const handRef = useRef<DiagramSimulatedHand | null>(null);
  /** The floor and Turn Model's rings, once up: what each frame tells them, and what a save asks of them. */
  const roomRef = useRef<SimulatedPoseRoom | null>(null);
  const lastPublishedRef = useRef(0);
  const captureRef = useRef<SimulatorRuntime['stillCapture'] | null>(null);
  /** Set the solver going from where it is; see `wake`. */
  const wakeRef = useRef<() => void>(() => {});
  const handOver = useRef({ onSave, wantsSave });
  useLayoutEffect(() => {
    handOver.current = { onSave, wantsSave };
    staleRef.current = stale;
  }, [onSave, wantsSave, stale]);
  /** The hands changed the paper since the step's record: the ghost waits until it lands. */
  const [handMoved, setHandMoved] = useState(false);

  const hold = useCallback((next: boolean) => {
    heldRef.current = next;
    setHeld(next);
  }, []);

  const markOutdated = useCallback((next: boolean) => {
    outdatedRef.current = next;
    setOutdated(next);
  }, []);

  /**
   * What a save of the view now asks the worker for: the fold % and camera
   * shown — the stored camera while the view is still at it, so float noise
   * is no change — or the camera it is being given; in the style the step is
   * drawn in, in its own light or in the one it is being given (null, the
   * diagram's), by this save (`gives`) or by one still on its way; null with
   * no diagram.
   */
  const captureRequest = useCallback(
    (keepPull: boolean, gives: SaveGives = {}) => {
      const { diagram } = useWorkspaceStore.getState();
      if (!diagram) return null;
      const light =
        gives.light !== undefined
          ? gives.light
          : sentRef.current.filter((sent) => sent.light !== undefined).at(-1)?.light;
      // A step gone by now has nothing to save; the controller drops what lands for it.
      const step = stepById(diagram, stepId) ?? {};
      const drawn = stepDiagramStyle(
        diagram.style,
        light === undefined ? step : light === null ? {} : { light }
      );
      const stored = followedRef.current;
      const shown = gives.view ?? viewRef.current ?? stored.view;
      const atStoredCamera = sameCamera(shown, stored.view);
      const view = atStoredCamera ? stored.view : shown;
      const options: Omit<SimulatorSessionCaptureOptions, 'token'> = {
        view,
        size: SIMULATED_FRAME_PX,
        style: diagramPaperStyle(drawn),
        markHidden: true,
        foldEdgeAngle: SIMULATED_FOLD_EDGE_ANGLE,
        ...(keepPull ? { keepPull: true } : {}),
      };
      return {
        view,
        foldPercent: storedPercent(playheadRef.current.value),
        atStoredCamera,
        options,
        // The light its save gives the step: again, where one on its way does, since it may overtake that one.
        lit: light === undefined ? {} : { light },
      };
    },
    [stepId]
  );

  /** Hand a save over, `sent` telling it as the view's own when it lands. */
  const send = useCallback((sent: SentSave, handed: SimulatedSave): ReturnType<typeof onSave> => {
    sentRef.current.push(sent);
    // The step has its light once it lands, or a save that overtook it gives it.
    return handOver.current.onSave(handed).finally(() => void delete sent.light);
  }, []);

  /**
   * Save the model as it is shown now: the worker asked at once for its
   * picture, its positions and whether it had settled, held until it answers,
   * and the save handed over with the fold % and camera shown. Leaving keeps
   * a pull in the hand first, in the same worker call. Nothing when there is
   * no model up, or nothing a save would commit: what it `gives` the step
   * always is something.
   */
  const save = useCallback(
    (leaving: boolean, gives: SaveGives = {}): ReturnType<typeof onSave> | undefined => {
      // An outdated step's picture stays until Fold Again: what the paused solver holds was never shown.
      if (outdatedRef.current) return;
      const capture = captureRef.current;
      const request = captureRequest(leaving, gives);
      if (!capture || !request || !readyRef.current) return;
      // A pull in the hand is the hand's change, though not yet let go.
      const pulling = handRef.current?.pulling() ?? false;
      const inOrder = drawnInOrder();
      const drawnIn = orderDrawnIn();
      // A light or a view given, or a switch turned, is a change of its own, whatever the paper did.
      const changesNothing =
        gives.light === undefined && gives.view === undefined && !gives.counted;
      const untouched =
        changesNothing &&
        ownShapeRef.current &&
        request.atStoredCamera &&
        !pulling &&
        keptOrder() === (followedRef.current.foldedOrder === true);
      const due = handOver.current.wantsSave(untouched);
      // Nothing due: a picture an earlier build may have drawn is drawn again, unless a save on its way draws it.
      const replaces =
        leaving && !due && sentRef.current.length === 0
          ? earlierPicture(stepId, followedRef.current)
          : null;
      if (!due && !(replaces && handOver.current.wantsSave(false))) return;
      const { view, foldPercent, lit } = request;
      // Held positions are the unsettled ones they were saved as, whatever the still solver says.
      const unsettled = heldRef.current;
      const sent: SentSave = {
        foldPercent,
        view,
        shape: undefined,
        foldedOrder: inOrder,
        ...lit,
        edits: editsRef.current,
        still: false,
      };
      retainSimulatorClient();
      const pending: Promise<SimulatedCapture | null> = capture(request.options)
        .then((captured): SimulatedCapture | null => {
          if (!captured) {
            sent.shape = null;
            return null;
          }
          const shape = storedSimulatedShape(captured.shape, captured.settled && !unsettled);
          // Known before the controller writes the render, which the follow compares it with.
          sent.shape = shapeKey(shape);
          sent.still = captured.settled || unsettled;
          return shape ? { scene: captured.scene, shape } : { scene: captured.scene };
        })
        .catch(() => {
          sent.shape = null;
          return null;
        })
        .finally(releaseSimulatorClient);
      const turned = roomRef.current?.turn.source.turned();
      handedRef.current += 1;
      return send(sent, {
        foldPercent,
        view,
        capture: pending,
        foldedOrder: inOrder,
        ...(drawnIn ? { drawnIn } : {}),
        ...lit,
        ...(gives.view ? { viewApplied: true } : {}),
        ...(gives.counted ? { counted: true } : {}),
        ...(replaces ? { replaces } : {}),
        ...(turned ? { turned } : {}),
      });
    },
    [stepId, captureRequest, send, drawnInOrder, orderDrawnIn, keptOrder]
  );

  /** Turn to look the way another step's view does, and save what is shown from there: {@link OpenSimulator.applyView}. */
  const applyView = useCallback(
    async (view: DiagramSimulatedView, light?: PaperLight | null): Promise<AppliedStepView> => {
      const shown = viewRef.current;
      if (!shown || !readyRef.current) return 'not-applied';
      const turned = turnedAs(shown, view);
      viewportRef.current?.setView(turned);
      return appliedViewOf((await save(false, { light, view: turned })) ?? null);
    },
    [save]
  );

  /** Drop the hand commit waiting, and its capture if one is on its way: the paper it was of is gone. */
  const cancelCommit = useCallback(() => {
    waitRef.current = null;
    commitsRef.current += 1;
  }, []);

  // Leaving Pose — Done, Escape, another step — saves what it shows, a pull
  // in the hand kept as letting go would keep it; a hand commit still waiting
  // goes, the leave's capture being newer. Declared before the runtime, so
  // this runs before the runtime lets its model go: the capture is asked for
  // first, and the worker answers in order.
  useEffect(
    () => () => {
      cancelCommit();
      save(true);
    },
    [save, cancelCommit]
  );

  /** The view changed the paper — the fold, or the hands: not the step's positions now, and held ones go on. */
  const changed = useCallback(() => {
    editsRef.current += 1;
    ownShapeRef.current = false;
    if (heldRef.current) hold(false);
  }, [hold]);

  /**
   * Commit the hand change waiting, now that the paper rests: captured at
   * once, and handed over as its own undo step once the worker answers at
   * rest. A later change, a restore or leaving drops it; a capture that finds
   * the paper moving, or under a pull, waits for the next rest instead.
   */
  const fire = useCallback(() => {
    if (!waitRef.current) return;
    waitRef.current = null;
    const capture = captureRef.current;
    const request = captureRequest(false);
    if (!capture || !request || outdatedRef.current || !readyRef.current) return;
    if (!handOver.current.wantsSave(false)) return;
    const asked = commitsRef.current;
    const handed = handedRef.current;
    const edits = editsRef.current;
    const inOrder = drawnInOrder();
    const drawnIn = orderDrawnIn();
    const turned = roomRef.current?.turn.source.turned();
    retainSimulatorClient();
    void capture(request.options)
      .then((captured) => {
        if (commitsRef.current !== asked || !captured) return;
        if (captured.shape === 'pulling' || !captured.settled) {
          waitRef.current = { moved: false, rested: false };
          // A pull ends on its own; a paper read moving is woken to find its rest.
          if (captured.shape !== 'pulling') wakeRef.current();
          return;
        }
        if (handedRef.current !== handed) return;
        const shape = storedSimulatedShape(captured.shape, true);
        const { foldPercent, view, lit } = request;
        const committed: SimulatedCapture = shape
          ? { scene: captured.scene, shape }
          : { scene: captured.scene };
        void send(
          {
            foldPercent,
            view,
            shape: shapeKey(shape),
            foldedOrder: inOrder,
            ...lit,
            edits,
            still: true,
          },
          {
            foldPercent,
            view,
            capture: Promise.resolve(committed),
            foldedOrder: inOrder,
            ...(drawnIn ? { drawnIn } : {}),
            ...lit,
            ...(turned ? { turned } : {}),
          }
        );
      })
      .catch(() => undefined)
      .finally(releaseSimulatorClient);
  }, [captureRequest, send, drawnInOrder, orderDrawnIn]);

  const handleFrame = useCallback(
    (frame: SimulatorFrameView) => {
      viewportRef.current?.showFrame(frame);
      // In the task that presents the frame: the floor and the rings move with the paper, never ahead of it.
      roomRef.current?.painted(frame);
      handRef.current?.tools.observeFrame(frame);
      const wasConverged = convergedRef.current;
      convergedRef.current = frame.converged;
      if (frame.converged !== wasConverged) setSettled(frame.converged);
      const wait = waitRef.current;
      if (!wait) return;
      // A converged frame before the paper has moved may be one asked for before the change.
      if (!frame.converged) wait.moved = true;
      else if (wait.moved) {
        wait.rested = true;
        // Never under the pointer: a pull in the hand commits once it ends.
        if (!(handRef.current?.pulling() ?? false) && !playingRef.current) fire();
      }
    },
    [fire]
  );

  // The step's positions, for the model to open on: put back before its first
  // frame, and counted settled there, so nothing moves them until something
  // changes. Read at load, as the fold % is.
  const storedShape = render.shape;
  const initialShape = useMemo(() => simulatorShapeOf(storedShape), [storedShape]);

  const runtime = useSimulatorRuntime({
    fold: foldedOrder.waiting ? null : drawable,
    // Read when a model loads: the step's pose at first, the playhead's after.
    solverOptions: { ...MATERIAL, foldPercent },
    triangulate: true,
    canvas: null,
    bitmapOutput,
    paused: outdated,
    // Pinned or posed paper is framed on its shape, as the step's picture is (D3).
    framing: 'shape',
    // Turn Model's floor lies under it, and its rings are covered by it.
    sendMeasured: true,
    initialShape,
    onFrame: handleFrame,
  });
  const {
    setFoldPercent,
    setCamera,
    reset,
    restoreShape: putBack,
    stillCapture,
    setFoldedOrder,
    samplePaper,
    status: runtimeStatus,
    model: loaded,
  } = runtime;
  useLayoutEffect(() => {
    captureRef.current = stillCapture;
    readyRef.current = runtimeStatus === 'ready';
  }, [stillCapture, runtimeStatus]);
  useLayoutEffect(() => {
    orderHostRef.current = {
      draw: setFoldedOrder,
      save: () => {
        // Paper in the hand can be saved only once it is let go of and rests: with what the hands did.
        if (handRef.current?.pulling()) waitRef.current ??= { moved: false, rested: true };
        if (!waitRef.current) void save(false, { counted: true });
      },
    };
  }, [setFoldedOrder, save]);

  /** Put the paper back (the runtime's `restoreShape`), on its way until the worker answers: see {@link restoringRef}. */
  const restoreShape = useCallback(
    async (...args: Parameters<typeof putBack>) => {
      restoringRef.current += 1;
      try {
        return await putBack(...args);
      } finally {
        restoringRef.current -= 1;
      }
    },
    [putBack]
  );

  /**
   * Set the solver going from where it is: the same fold target again, which
   * the worker takes as a new one, so a paper a pin edit left still moves on
   * and comes to rest. Nothing while play moves the fold anyway.
   */
  const wake = useCallback(() => {
    if (!playingRef.current) setFoldPercent(playheadRef.current.value);
  }, [setFoldPercent]);
  useLayoutEffect(() => {
    wakeRef.current = wake;
  }, [wake]);

  /**
   * The hands changed the paper (`onHandChange`): commit it once it rests.
   * A later change before that rest replaces this wait. Held positions go
   * on, as Resume lets them, and a pin edit on settled paper, which the
   * worker answers without moving it, is woken to find its rest. Nothing
   * while a restore is on its way: the change was of the paper it replaces.
   */
  const commitAtRest = useCallback(() => {
    if (restoringRef.current > 0) return;
    changed();
    setHandMoved(true);
    cancelCommit();
    waitRef.current = { moved: false, rested: false };
    wake();
  }, [changed, cancelCommit, wake]);

  /** A pull left the hand: a commit that came to rest under it goes now. */
  const onPullEnd = useCallback(() => {
    if (waitRef.current?.rested && !playingRef.current) fire();
  }, [fire]);

  const status: DiagramSimulatedPoseStatus =
    model.status === 'no-pattern' || model.status === 'missing'
      ? model.status
      : gpu === false
        ? 'no-gpu'
        : model.status === 'none'
          ? 'unavailable'
          : runtimeStatus === 'error'
            ? 'error'
            : runtimeStatus === 'ready'
              ? outdated
                ? 'outdated'
                : 'ready'
              : 'loading';

  // The tools act only on a step that is up and current: never while it
  // loads, nor on an outdated one's picture.
  const hand = useDiagramSimulatedHand({
    stepId,
    runtime,
    viewportRef,
    ready: status === 'ready',
    commitAtRest,
    onPullEnd,
  });
  useLayoutEffect(() => {
    handRef.current = hand;
  }, [hand]);
  const { adoptRestored } = hand.tools;

  // The stage's: up while there is a model to show, or one on its way.
  const state = status === 'ready' || status === 'loading' || status === 'outdated' ? status : null;
  const room = useSimulatedPoseRoom({
    stepId,
    turnModel,
    live: state !== null,
    triangles: status === 'ready' ? loaded : null,
    stored: render.view,
    viewportRef,
  });
  useLayoutEffect(() => {
    roomRef.current = room;
  });
  const { ask: askRoom } = room;

  // A model up: on the step's own positions when they were put back — held
  // there if they were saved unsettled — waiting on Fold Again when they are
  // another build's mesh of the same sheet, or folded from flat when the step
  // has none, or they are another sheet's. Its pins and pose are adopted by
  // the binding as it loads (`pinsOnLoad: 'restored'`).
  useEffect(() => {
    if (!loaded) return;
    cancelCommit();
    const opened = loaded.restored !== null && loaded.restored !== 'mismatch';
    const lost = shapeOutdated(followedRef.current, loaded.restored, staleRef.current);
    ownShapeRef.current = opened || lost || keptWithoutPositions(followedRef.current);
    setHandMoved(false);
    hold(opened && savedShapeOf(followedRef.current.shape)?.settled === false);
    markOutdated(lost);
  }, [loaded, hold, markOutdated, cancelCommit]);

  /**
   * A light given while the model was on its way — as long as the finished
   * fold takes to read, for a step drawn in its order — and its giver told
   * once the save in it is over.
   */
  const givenLightRef = useRef<{ light: PaperLight | null; over: () => void } | null>(null);
  const loading = status === 'loading';
  // Refresh from beside the open step: save what it shows now — or, with a
  // hand commit waiting, let that save it once the paper rests, rather than
  // store the paper moving as an undo step of its own. A light given saves in
  // it, now or once the model is up.
  useEffect(
    () =>
      registerSimulatedSaveNow(stepId, (light) => {
        if (light === undefined) {
          if (!waitRef.current) void save(false);
          return undefined;
        }
        if (!loading) return save(false, { light });
        givenLightRef.current?.over();
        return new Promise<void>((over) => (givenLightRef.current = { light, over }));
      }),
    [stepId, save, loading]
  );
  useEffect(() => {
    const given = givenLightRef.current;
    if (loading || !given) return;
    givenLightRef.current = null;
    void Promise.resolve(save(false, { light: given.light })).finally(given.over);
  }, [loading, save]);
  // Left before the model was up, there is nothing to draw in it; and an undo
  // that takes the step back takes it too, as any save asked before one.
  useEffect(() => {
    const letGo = () => {
      givenLightRef.current?.over();
      givenLightRef.current = null;
    };
    const unregister = registerCanvasSessionEnder((reason) => {
      if (reason === 'history') afterHistoryMoves(stepId, letGo);
    });
    return () => {
      unregister();
      letGo();
    };
  }, [stepId]);
  const orderSwitch = foldedOrder.control;
  useEffect(
    () => (status === 'ready' ? publishSimulatedOrderSwitch(stepId, orderSwitch) : undefined),
    [status, stepId, orderSwitch]
  );

  // The step's pose changed from outside — an undo, Reset — so the view goes
  // to it: its positions, pins and pose put back, or for a render with none,
  // folded freely from flat to its fold %. A save it sent landing is where
  // the view is, or a pose it has moved on from: not followed. Nor is a layer
  // order applied, or its undo, which leaves the pose as it was: the view
  // stays where it is, and is drawn in that order.
  useEffect(() => {
    const followed = followedRef.current;
    const reordered = followedFoldRef.current !== foldKey;
    followedFoldRef.current = foldKey;
    if (followed === render) return;
    const sent = sentRef.current;
    const key = shapeKey(render.shape);
    const inOrder = render.foldedOrder === true;
    let match = -1;
    for (let index = sent.length - 1; index >= 0; index -= 1) {
      const entry = sent[index]!;
      if (entry.shape === key && entry.foldedOrder === inOrder && samePose(entry, render)) {
        match = index;
        break;
      }
    }
    followedRef.current = render;
    if (match >= 0) {
      const entry = sent[match]!;
      sent.splice(0, match + 1);
      // Its own save landed with nothing changed since: the view is the step's again.
      if (entry.edits === editsRef.current && entry.still) {
        ownShapeRef.current = true;
        setHandMoved(false);
      }
      return;
    }
    if (
      reordered &&
      shapeKey(followed.shape) === key &&
      (followed.foldedOrder === true) === inOrder &&
      samePose(followed, render)
    )
      return;
    sentRef.current = [];
    // Whatever the hands were doing is of the pose being replaced.
    cancelCommit();
    followOrder(inOrder);
    viewportRef.current?.cancelToolGesture();
    setHandMoved(false);
    const shown = viewRef.current;
    if (!shown || !sameCamera(shown, render.view)) viewportRef.current?.setView(render.view);
    const moved = Math.abs(playheadRef.current.value - render.foldPercent) >= 0.05;
    playingRef.current = false;
    setPlaying(false);
    playheadRef.current.set(render.foldPercent);
    setFoldPercentShown(render.foldPercent);
    const shape = simulatorShapeOf(render.shape);
    ownShapeRef.current = shape !== null || keptWithoutPositions(render);
    hold(shape !== null && savedShapeOf(render.shape)?.settled === false);
    // Pins or a pose on the paper are no part of a render with no positions.
    const tools = handRef.current?.tools;
    const handHeld = tools !== undefined && (tools.pinned.length > 0 || tools.view.posed);
    void (async () => {
      if (shape) {
        const restored = await restoreShape(render.foldPercent, shape);
        if (followedRef.current !== render) return;
        // No model up, or another came up: nothing changed, and nothing to adopt.
        if (restored === null) return;
        if (restored !== 'mismatch') {
          markOutdated(false);
          adoptRestored(restored);
          return;
        }
        hold(false);
        if (shapeOutdated(render, restored, staleRef.current)) {
          // Another build's mesh: its picture stays, as it would have opened.
          ownShapeRef.current = true;
          markOutdated(true);
          return;
        }
        // Another sheet's: folded freely from flat, as a render with none is.
        ownShapeRef.current = keptWithoutPositions(render);
      } else if (!moved && !handHeld) {
        // None, and already at its fold % with nothing held: the paper stays as it is.
        markOutdated(false);
        return;
      }
      markOutdated(false);
      const refolded = await restoreShape(render.foldPercent, null);
      if (followedRef.current !== render || refolded === null || refolded === 'mismatch') return;
      adoptRestored(refolded);
    })();
  }, [render, foldKey, restoreShape, hold, markOutdated, cancelCommit, adoptRestored, followOrder]);

  const pushCamera = useCallback(
    (orbit: SimulatorOrbitView, width: number, height: number) => {
      // The floor and the rings first, so the frame this camera paints finds them asked.
      askRoom(orbit);
      setCamera(orbit, width, height);
      // As the step stores it: its roll kept in the orientation.
      const shown = foldedFigureCameraOf(orbit);
      viewRef.current = shown;
      setView(shown);
      setSize((was) => (was?.width === width && was.height === height ? was : { width, height }));
    },
    [askRoom, setCamera]
  );

  const scrub = useCallback(
    (percent: number) => {
      playingRef.current = false;
      setPlaying(false);
      playheadRef.current.set(percent);
      const next = playheadRef.current.value;
      setFoldPercentShown(next);
      setFoldPercent(next);
      changed();
    },
    [setFoldPercent, changed]
  );

  const rewind = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    playheadRef.current.set(0);
    setFoldPercentShown(0);
    reset();
    changed();
  }, [reset, changed]);

  const step = useCallback(() => {
    scrub(
      Math.min(
        100,
        Math.floor(playheadRef.current.value / FOLD_STEP_PERCENT + 1) * FOLD_STEP_PERCENT
      )
    );
  }, [scrub]);

  const togglePlay = useCallback(() => {
    const next = !playingRef.current;
    playingRef.current = next;
    setPlaying(next);
    changed();
  }, [changed]);

  const resume = useCallback(() => {
    if (!heldRef.current) return;
    changed();
    // The same fold target again, which sets the solver going from where it is held.
    setFoldPercent(playheadRef.current.value);
    trackDiagramSimulationResumed();
  }, [changed, setFoldPercent]);

  const foldAgain = useCallback(() => {
    if (!outdatedRef.current) return;
    markOutdated(false);
    changed();
    cancelCommit();
    const asked = followedRef.current;
    void restoreShape(playheadRef.current.value, null).then((refolded) => {
      // Folded afresh from flat: no pins, no pose (`{ pins: [], posed: false }`).
      if (followedRef.current === asked && refolded !== null && refolded !== 'mismatch') {
        adoptRestored(refolded);
      }
    });
    trackDiagramSimulationFoldedAgain();
  }, [markOutdated, changed, cancelCommit, restoreShape, adoptRestored]);

  // Play advances the fold target over time; the worker does the solving.
  const percentPerSecond = DEFAULT_SIMULATOR_SETTINGS.foldPlayPercentPerSecond;
  useEffect(() => {
    if (!playing || runtimeStatus !== 'ready') return undefined;
    const playhead = playheadRef.current;
    if (playhead.begin().rewound) reset();
    let previous: number | null = null;
    let raf = 0;
    const tick = (time: number) => {
      if (previous === null) previous = time;
      const elapsedSeconds = Math.min(0.08, (time - previous) / 1000);
      previous = time;
      const next = playhead.advance(elapsedSeconds, percentPerSecond);
      setFoldPercent(next);
      // The readout follows the playhead, which is this loop's: a solver's
      // frames come as fast as its device draws, which can be seldom.
      if (time - lastPublishedRef.current > READOUT_INTERVAL_MS || next >= 100) {
        lastPublishedRef.current = time;
        setFoldPercentShown(next);
      }
      if (next >= 100) {
        playingRef.current = false;
        setPlaying(false);
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      playhead.end();
      setFoldPercentShown(playhead.value);
    };
  }, [playing, runtimeStatus, setFoldPercent, reset, percentPerSecond]);

  // The simulator's keys while it is shown, as in Simulate: its scope sits
  // ahead of the Diagram's, so Space, the arrows, Home, R, the view keys and
  // the tools' O, P, U are its, and `[` / `]` and Undo are still Pose's.
  // Escape puts back a ring of Turn Model's in the hand, or cancels a gesture,
  // then puts Orbit in the hand; at Orbit it declines, and the Diagram's
  // Escape turns Turn Model off, then leaves Pose. The context menu's rows
  // run the same handlers (`runVerb`).
  const shortcuts: SimulatorShortcutHandlers = {
    playPause: togglePlay,
    nudgeFold: (delta) => scrub(playheadRef.current.value + delta),
    setFoldPercent: scrub,
    rewind,
    restart: () => {
      rewind();
      viewportRef.current?.resetView();
    },
    resetView: () => viewportRef.current?.resetView(),
    zoomBy: (factor) => viewportRef.current?.zoomBy(factor),
    tools: {
      ...hand.tools.shortcuts,
      exitTool: () => room.turn.source.cancelDrag() || hand.tools.shortcuts.exitTool(),
    },
  };
  useSimulatorShortcuts({
    active: status === 'ready',
    foldStepPercent: FOLD_STEP_PERCENT,
    handlers: shortcuts,
  });
  const runVerb = (id: SimulatorShortcutId, source: SimulatorVerbSource) =>
    void runSimulatorShortcut(id, shortcuts, FOLD_STEP_PERCENT, source);

  /** Where the paper is in the model shown now: {@link OpenSimulator.readPaper}. */
  const readPaper = useCallback(async (): Promise<SimulatedPaperMap | null> => {
    // Held for the answer: Pose may be left while it is on its way.
    retainSimulatorClient();
    try {
      const positions = await samplePaper(SIMULATED_SAMPLES);
      return fold && positions && simulatedPaperOf(fold, positions);
    } finally {
      releaseSimulatorClient();
    }
  }, [fold, samplePaper]);

  // Told to the Step pane beside it, whose Copy view from turns it and saves it.
  const turned = view !== null && !sameSpatialView(view, render.view);
  const open = useMemo(
    (): OpenSimulator | null => state && { state, turned, readPaper, applyView },
    [state, turned, readPaper, applyView]
  );
  useEffect(() => (open ? publishOpenSimulator(stepId, open) : undefined), [stepId, open]);

  const atStored =
    (settled || held) &&
    view !== null &&
    !playing &&
    !handMoved &&
    samePose({ foldPercent, view }, render);

  return {
    status,
    error: runtime.error,
    viewportRef,
    runtime: { gpuActive: runtime.gpuActive, setRenderSettings: runtime.setRenderSettings },
    pushCamera,
    view,
    size,
    atStored,
    held: held && status === 'ready',
    resume,
    foldAgain,
    playing,
    foldPercent,
    togglePlay,
    step,
    scrub,
    rewind,
    runVerb,
    hand,
    floor: room.floor,
    turn: room.turn,
  };
}
