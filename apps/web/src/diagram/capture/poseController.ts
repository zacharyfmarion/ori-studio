import type { ConnectedSpreadView } from '../../layer-spread/view';
import {
  spreadTracking,
  trackDiagramPicturePosed,
  type DiagramPictureHand,
  type DiagramPoseAction as TrackedPoseAction,
  type DiagramTurnedBy,
  type DiagramTurnModelInput,
} from '../../analytics';
import type { LayerOrderAttention } from '../../lib/layerOrder/layerOrderRecord';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import type { LayerSpreadOptions, SpreadKind } from '../../cp-workspace/folded/foldedLayerSpread';
import type { SpreadSlider } from '../../cp-workspace/folded/layerSpreadControls';
import { withSpreadField } from '../../cp-workspace/folded/layerSpreadSettings';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFolded3dAuxLines,
  OristudioCpFolded3dRenderModel,
} from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  beginStepCapture,
  endStepCapture,
  layerOrderResolver,
  runStepFold,
  sameAttention,
  stepCaptureFailure,
  type DiagramCaptureOutcome,
  type StepCaptureStart,
} from '../../store/workspaceStore/diagramCapture';
import { editLinkContextNow } from '../../store/workspaceStore/diagramPatternSources';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import { layerOrderRegionOf } from '../../cp-workspace/regions/layerOrderRegion';
import { openLayerOrderDialog } from '../../layer-order/dialog/layerOrderDialogGateway';
import {
  solutionPressOf,
  solutionsHeldForReview,
  type LayerOrderSolutionPress,
} from '../../layer-order/host/solutionCursorTable';
import { heldStartingFace } from '../../lib/cpFoldRuntime';
import { foldCancellationAvailable } from '../../lib/foldCancellation';
import type { LayerOrderRequestSurface } from '../../lib/layerOrder/layerOrderRequest';
import { layerOrderRecordToSource } from '../../lib/layerOrder/paperFrame';
import { APPLY_VIEW_LABEL } from './applyView';
import { captureCreasePattern, captureModel, withSheetPaper } from './captureFolded';
import { storableScene } from './captureGeometry';
import {
  LayerOrderNotShownError,
  layerOrderDigestOf,
  layerOrderSummaryOf,
  routed3dLayerOrder,
  stepFoldSource,
  stepLayerOrderOf,
  type StepFoldSource,
} from './captureLayerOrder';
import {
  creasePatternSide,
  creasesFlipped,
  ownsPattern,
  spreadStartsFor,
  stepById,
  withRememberedPoses,
  withStepLight,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramScenePicture,
  type DiagramSavedShape,
  type DiagramSimulatedView,
} from '../document/diagramDocument';
import type { PaperScene } from '../../lib/paper/paperScene';
import type { PaperLight } from '../../lib/paper/paperStyle';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import { storedCpSource } from '../document/diagramFile';
import { fingerprintRule } from '../../cp-workspace/regions/regionIdentity';
import {
  chooseStepCreases,
  creasesFingerprint,
  creasesMatch,
  drawnLinesFingerprint,
  followedScope,
  knownCreasesOf,
  type StepCreases,
} from './captureCreases';
import {
  CaptureSessionClosedError,
  createCaptureSession,
  type FlatFoldState,
  type HeldLayerOrder,
} from './captureSession';
import { creasesThumbnail } from './captureThumbnail';
import { linkStatus, ownedPatternStatus, type DiagramLinkStatus } from './linkStatus';
import { lightingChanged } from '../pictures/lighting';
import { showsScene } from '../pictures/storedScene';
import { poseLinkedStep, type FlatSolutions, type LinkedPoseRequest } from './linkedPose';
import { foldOfScene, poseCarryFor, type PaperMap, type PoseCarryLookup } from './poseCarry';
import { finishedFoldCase, readFinishedFold, type StepFoldedOrder } from './stepFoldedOrder';
import { createPosePatterns } from './posePatterns';
import type { DiagramPattern } from './patternSource';
import { CaptureEngineLostError } from './engineLoss';
import type { TurnMeasure } from './rotationStops';
import { trackPoseCarry } from './poseCarryTracking';
import {
  captureKind,
  sayCaptureOutcome,
  sayStepSolutionPress,
  trackStepLayerOrderAttention,
} from './stepCaptureActions';
import { beginStepSolutionStep, dropStepSolutionCursor } from './stepSolutionCursor';
import { shapeHandOf, shownInFoldedOrder } from './simulatedShape';
import { sheetOrigin, stepOwnHold } from './stepHold';
import {
  APPLY_LAYER_ORDER_LABEL,
  applyHeldToStep,
  flatPoseOf,
  sayStepFoldsIn3d,
  stepLayerOrderGuard,
  stepLayerOrderHold,
  stepLayerOrderRequest,
  stepTurnedRender,
  stillOpenedOn,
  turnedFlatRender,
  type DiagramStepLayerOrderVia,
  type FlatRender,
  type StepLayerOrderGuard,
  type StepLayerOrderOpening,
  type StepLayerOrderOptions,
} from './stepLayerOrderActions';

/** The undo step a pose makes. */
const POSE_LABEL = 'Adjust pose';

/** The undo step a light given in Pose makes, with the picture drawn in it (D7). */
export const CHANGE_LIGHT_LABEL = 'Change light';

/**
 * The undo step a constrained step's ‹ or › makes (H9): the words a
 * constrained figure's step has in Edit (`foldedFigureVerbs.ts`), so both
 * hosts' histories read the same.
 */
const SOLUTION_STEP_LABELS = {
  next: 'Show another solution',
  previous: 'Show previous solution',
} as const;

/** How a pose is committed: whether it is counted as one, its undo step's label, and who hears what it committed. */
interface PoseOptions {
  current?: () => boolean;
  tracked?: boolean;
  label?: string;
  landed?: (source: DiagramCpSource) => void;
  /** How a turn was set on the Rotation slider, for its `rotate_to`. */
  turnedBy?: DiagramTurnedBy;
  /** What turned the model into the camera the pose has: an orbit's, or a simulated save's (`trackPose`). */
  turned?: DiagramTurnModelInput;
  /** Stops a 3D picture between its stages, as `discarded` with nothing said: an orbit a press let go of. */
  signal?: AbortSignal;
  /**
   * A light the pose gives the step, drawn in and committed with its picture
   * as one undo step (`implementation-plans/diagram-step-light.md`, D7): null
   * to follow the diagram's again. Absent, the step's own as it is.
   */
  light?: PaperLight | null;
}

/** Who asked Pose for the Layer order dialog: its own Edit order…, or the Step pane beside it. */
export type PoseLayerOrderSurface = Extract<LayerOrderRequestSurface, 'pose' | 'diagram_step'>;

/** How long the 3D view must rest before its camera is captured: one orbit, one undo step. */
export const ORBIT_SETTLE_MS = 450;

/** A camera of the 3D view waiting to rest, the file it was shown in, and what turned the model into it. */
interface WaitingOrbit {
  camera: FoldedFigureCamera;
  loadId: number;
  turned?: DiagramTurnModelInput;
}

/**
 * The verbs counted as `diagram picture posed`: every pose but an order the
 * Layer order dialog applied, which the dialog counts as its own (H8),
 * another step's view applied, which Copy view from counts as its own
 * (`diagram view copied`), and a step relit, which its Light row counts.
 */
export type TrackedPoseVerb = Exclude<
  LinkedPoseRequest['verb'],
  'layer-order' | 'apply-view' | 'relight'
>;

const TRACKED: Record<TrackedPoseVerb, TrackedPoseAction> = {
  'show-crease-pattern': 'show_crease_pattern',
  'show-folded': 'show_folded',
  'show-simulated': 'show_simulated',
  'rotate-left': 'rotate_left',
  'rotate-right': 'rotate_right',
  'turn-over': 'turn_over',
  'next-solution': 'next_solution',
  'previous-solution': 'previous_solution',
  reset: 'reset',
  orbit: 'orbit',
  'spread-presentation': 'spread_presentation',
  'rotate-to': 'rotate_to',
  upright: 'upright',
  simulate: 'simulate',
  // On, or off when the verb left none (`trackPose`).
  'spread-layers': 'spread_on',
  'spread-kind': 'spread_kind',
  'spread-amount': 'spread_amount',
  'spread-direction': 'spread_direction',
  'spread-keep': 'spread_keep',
  'spread-skew': 'spread_skew',
  'spread-axis': 'spread_axis',
  'spread-reveal': 'spread_reveal',
  'spread-reveal-axis': 'spread_reveal',
  // A crease pattern's paper on the colour of one side: not a turn-over (Zach, 2026-10-06).
  'paper-side': 'paper_side',
  // On, or off when the verb left them unflipped (`trackPose`).
  'flip-creases': 'flip_creases_on',
};

/** The verbs that spread a flat fold's layers: they say how it is spread after them. */
const SPREAD_VERBS: ReadonlySet<LinkedPoseRequest['verb']> = new Set([
  'spread-layers',
  'spread-kind',
  'spread-amount',
  'spread-direction',
  'spread-keep',
  'spread-skew',
  'spread-axis',
  'spread-reveal',
  'spread-reveal-axis',
]);

/**
 * A pose that changed the step's picture, counted: by its verb — Spread
 * Layers as on or off by what it left — and for a spread verb that left the
 * layers spread, how: its kind, the amount bucketed, and a depth spread's
 * direction or an affine one's layer held still, skew and axis (bucketed). A
 * turn-over says the side it left showing, and a crease pattern's paper side
 * the side whose colour it chose. Flip creases is counted as on or off by
 * what it left, as Spread Layers is. A Fold step's pose is counted the same
 * way (`foldStepActions.ts`), by the render it was captured in. A step through
 * the solutions that fit a step's layer constraints, rather than the kernel's
 * orders, says so (`constrained`, H9). A turn set on the Rotation slider says
 * how (`turnedBy`). An orbit's camera that a turn of Turn Model's fed — its
 * rings, the Step pane's angles, or both (`turned`) — is that turn's,
 * `turn_model`, saying which (`implementation-plans/pose-floor-rotation.md`,
 * L14); one none fed is an `orbit`. A save of Pose's simulator is `simulate`
 * whatever is in it, its fold and its hands among the rest, and says the same
 * of the camera it has. A Simulated picture says what the hands left on the
 * shape it saved (`hand`), whichever verb saved it.
 */
export function trackPose(
  verb: TrackedPoseVerb,
  render: DiagramCpRender,
  {
    constrained = false,
    turnedBy,
    turned,
  }: { constrained?: boolean; turnedBy?: DiagramTurnedBy; turned?: DiagramTurnModelInput } = {}
): void {
  const spread = render.mode === 'folded-flat' ? render.spread : undefined;
  const turnInput = verb === 'orbit' || verb === 'simulate' ? turned : undefined;
  const action =
    turnInput && verb === 'orbit'
      ? 'turn_model'
      : verb === 'spread-layers' && !spread
        ? 'spread_off'
        : verb === 'flip-creases' && !(render.mode === 'crease-pattern' && creasesFlipped(render))
          ? 'flip_creases_off'
          : TRACKED[verb];
  const how = SPREAD_VERBS.has(verb) && spread ? spreadTracking(spread) : undefined;
  const side = verb === 'turn-over' || verb === 'paper-side' ? renderSide(render) : undefined;
  const hand = renderHand(render);
  trackDiagramPicturePosed(action, captureKind(render), {
    ...(how ? { spread: how } : {}),
    ...(side ? { side } : {}),
    ...(constrained ? { constrained: true } : {}),
    ...(turnedBy && verb === 'rotate-to' ? { turnedBy } : {}),
    ...(turnInput ? { turnInput } : {}),
    ...(hand ? { hand } : {}),
  });
}

/** The side of the paper a render shows; none for a simulation, which has no side. */
function renderSide(render: DiagramCpRender): 'front' | 'back' | undefined {
  if (render.mode === 'crease-pattern') return creasePatternSide(render);
  return render.mode === 'simulated' || render.mode === 'defox' ? undefined : render.side;
}

/** What the hands left on a simulation's saved shape, a pose over pins; none for any other render. */
function renderHand(render: DiagramCpRender): DiagramPictureHand | undefined {
  if (render.mode !== 'simulated') return undefined;
  const { pins, posed } = shapeHandOf(render.shape);
  return posed ? 'posed' : pins > 0 ? 'pinned' : 'none';
}

/** The sliders a spread is dragged by: its amount, and an affine one's skew and axis (`layerSpreadControls.ts`). */
export type { SpreadSlider };

/**
 * A slider at a value: what a drag shows before it is committed. An amount
 * says which kind of spread it was dragged on — a share of the model by
 * depth, τ for an affine one — so it is dropped on a spread switched to the
 * other kind while it waits; a skew and an axis are an affine spread's alone.
 */
export type SpreadSlide =
  | { slider: 'reveal'; value: [number, number] }
  | { slider: 'amount'; kind: SpreadKind; value: number }
  | { slider: 'skew' | 'axis' | 'reveal-x' | 'reveal-y'; value: number };

/** Whether a slider is one of `spread`'s: an amount of its kind, a skew or an axis of an affine one. */
function slideFits(spread: LayerSpreadOptions, slide: SpreadSlide): boolean {
  return slide.slider === 'amount'
    ? slide.kind === spread.kind
    : slide.slider.startsWith('reveal')
      ? spread.kind === 'connected'
      : spread.kind === 'affine';
}

/** The verb that commits a slide. */
function slideRequest(slide: SpreadSlide) {
  switch (slide.slider) {
    case 'reveal':
      return { verb: 'spread-reveal', reveal: slide.value } as const;
    case 'reveal-x':
      return { verb: 'spread-reveal-axis', axis: 0, value: slide.value } as const;
    case 'reveal-y':
      return { verb: 'spread-reveal-axis', axis: 1, value: slide.value } as const;
    case 'amount':
      return { verb: 'spread-amount', amount: slide.value, kind: slide.kind } as const;
    case 'skew':
      return { verb: 'spread-skew', skew: slide.value } as const;
    case 'axis':
      return { verb: 'spread-axis', axisDeg: slide.value } as const;
  }
}

/** A spread with a slide applied, as the picture previews it: one of the other kind is left as it is. */
export function withSlide(spread: LayerSpreadOptions, slide: SpreadSlide): LayerSpreadOptions {
  return withSpreadField(spread, slideRequest(slide));
}

/** The verbs a slide commits as: a preview stays up under them until the newest lands. */
const SLIDE_VERBS: ReadonlySet<LinkedPoseRequest['verb']> = new Set([
  'spread-amount',
  'spread-skew',
  'spread-axis',
  'spread-reveal',
  'spread-reveal-axis',
]);

/** Discrete changes need a replacement picture; live gestures already show their new pose while capturing. */
export function poseCaptureBlocksViewport(verb: LinkedPoseRequest['verb']): boolean {
  // A light shows in the live view as it is set (D6): its capture waits behind it, as an orbit's does.
  return !SLIDE_VERBS.has(verb) && verb !== 'orbit' && verb !== 'simulate' && verb !== 'relight';
}

/**
 * What Pose's simulator saves (D19): the fold % and camera shown, and the
 * worker's capture of the model there, asked for the moment it was saved, so
 * a save is of its own moment however long it waits behind another.
 */
export interface SimulatedSave {
  foldPercent: number;
  view: DiagramSimulatedView;
  capture: Promise<SimulatedCapture | null>;
  /**
   * Whether the view draws the paper in its finished fold's layer order, which
   * the step then keeps (`implementation-plans/simulated-folded-order.md`).
   * Absent, as the step has it.
   */
  foldedOrder?: boolean;
  /**
   * A light the save was drawn in, given to the step with its picture as one
   * undo step "Change light" (D7): null for the diagram's. Absent, the
   * step's own as it is.
   */
  light?: PaperLight | null;
  /** Counted by the switch that asked for it, not as a pose too. */
  counted?: boolean;
  /** The layer order the picture is drawn in, where it is in one: the step may have another once it lands. */
  drawnIn?: SheetFoldedOrder;
  /**
   * The step's picture, for a view nobody touched, drawn again in case an
   * earlier build drew it: saved only where the step still has it and it
   * comes out otherwise.
   */
  replaces?: DiagramScenePicture;
  /**
   * The view is another step's, given by Copy view from's Apply, whose undo
   * step the save is, "Apply view", with any light given.
   */
  viewApplied?: true;
  /** What turned the model into the camera shown, since it was the step's own; absent if Turn Model did not. */
  turned?: DiagramTurnModelInput;
}

/** A save waiting its turn, and who asked for it, told what it came to, or what it threw. */
interface WaitingSave {
  save: SimulatedSave;
  landed: (outcome: Promise<DiagramCaptureOutcome | null> | null) => void;
}

/**
 * How a save is committed: Pose's own "Adjust pose", counted with what turned
 * the model, or the light or the view it gives the step, an undo step named
 * for it and counted by the row that gives it (D11).
 */
function savedAs(
  stepId: string,
  { light, viewApplied, turned, counted }: SimulatedSave
): PoseOptions {
  // A light the step has by now came with the save before this one.
  const lit = light !== undefined && changesLight(stepId, light) ? { light } : {};
  if (viewApplied) return { label: APPLY_VIEW_LABEL, tracked: false, ...lit };
  if ('light' in lit) return { label: CHANGE_LIGHT_LABEL, tracked: false, ...lit };
  return { tracked: !counted, ...(turned ? { turned } : {}) };
}

/** The model as the simulator held it: its picture, and the positions it was drawn from. */
export interface SimulatedCapture {
  scene: PaperScene | null;
  /** None when the simulator could not read them: the step is saved without, and Pose folds it from flat. */
  shape?: DiagramSavedShape;
}

/**
 * A spread shown before it is committed — under a drag of one of its
 * sliders — and the step's picture with it, drawn from the fold the session
 * holds; null while no fold is held to draw it from.
 */
export interface SpreadPreview {
  /** The slider dragged, and where to. */
  slide: SpreadSlide;
  /**
   * Every slide the step's spread does not hold yet, oldest first: the one
   * being committed, those waiting for it, and the newest, `slide`. The
   * spread shown is the step's own with each applied in turn, so a slider let
   * go keeps its value while another is dragged.
   */
  slides: SpreadSlide[];
  spread: LayerSpreadOptions;
  picture: DiagramScenePicture | null;
}

/**
 * A turn shown before it is committed — under a drag of the Rotation slider —
 * and the step's picture at it: a flat fold's drawn from the fold the session
 * holds, a crease pattern's from its creases. No picture while there is none
 * to draw it from yet, or for a Default spread, whose live view turns itself.
 */
export interface TurnPreview {
  /** Degrees clockwise, as the slider shows them: (−180°, 180°]. */
  turn: number;
  picture: DiagramScenePicture | null;
}

/** The 3D fold the live view draws, held by the session. */
export interface DiagramPoseSpatialView {
  model: OristudioCpFolded3dRenderModel;
  aux: OristudioCpFolded3dAuxLines | null;
}

/**
 * What a controller tells its view as it learns it. Each fact comes with the
 * {@link linkedFoldKey} of the creases it was learnt from, so a view shows it
 * only while the step still links to them: a Relink or an undo moves the step
 * to other creases, and the fold held for the old ones is not theirs.
 */
export interface PoseControllerListener {
  connected?: (view: ConnectedSpreadView | null, key: string | null) => void;
  /** The live 3D fold, once held; null when let go. */
  spatial: (view: DiagramPoseSpatialView | null, key: string | null) => void;
  /** The held flat fold's layer orders as the search knows them; null when unknown. */
  solutions: (solutions: FlatSolutions | null, key: string) => void;
  /**
   * The held flat fold's mirror axes, unturned — empty for a fold with no
   * symmetry, which Upright cannot stand; null for a picture not folded flat.
   */
  mirrorAxes: (axes: readonly number[] | null, key: string) => void;
  /** A spread previewed before it is committed; null when the preview ends. */
  preview: (preview: SpreadPreview | null, key: string | null) => void;
  /** A turn previewed before it is committed; null when the preview ends. */
  turn?: (preview: TurnPreview | null, key: string | null) => void;
  /** What the held flat fold's Rotation stops are read from, before any turn, once it is held (`foldTurnMeasure`). */
  turnMeasure?: (measure: TurnMeasure | null, key: string | null) => void;
}

/**
 * Which fold a step's facts are of: its creases — their scope and
 * fingerprint — and the layer order it is drawn in (H7), the record's or
 * none, so what was learnt of a fold in a record's order (its one solution)
 * is not shown for the kernel's enumeration once an undo takes the record
 * back, nor the other way round. The record goes in as a digest of its text
 * (`layerOrderDigestOf`), so the key stays short however large the record,
 * and is built as often as a spread's sliders move. So does the face it
 * holds still (`DiagramCpSource.held`), once it records one: a Refresh that
 * moves it to another is another fold. And the pattern, for a step's own.
 */
export function linkedFoldKey(
  stepId: string,
  source: Pick<DiagramCpSource, 'pattern' | 'scope' | 'fingerprint' | 'layerOrder' | 'held'>
): string {
  const layerOrder = source.layerOrder === undefined ? null : layerOrderDigestOf(source.layerOrder);
  const key: unknown[] = [stepId, source.scope, source.fingerprint, layerOrder];
  if (source.held !== undefined) key.push(source.held);
  if (source.pattern !== undefined) key.push({ pattern: source.pattern });
  return JSON.stringify(key);
}

/**
 * Which finished flat fold a step has: its creases and its own layer order
 * ({@link linkedFoldKey}), or with none of its own, which of the kernel's.
 */
export function finishedFoldKey(stepId: string, source: DiagramCpSource): string {
  return `${linkedFoldKey(stepId, source)}:${finishedFoldCase(source)}`;
}

/** A finished fold's layers as read, and the fold they were read for ({@link finishedFoldKey}). */
interface OrderRead {
  key: string;
  document: OristudioCpDocumentSnapshot;
  answer: StepFoldedOrder;
}

/** How many of them Pose keeps: the step's, and those an undo or two goes back to. */
const ORDERS_KEPT = 4;

/**
 * Pose for one step that shows a crease pattern, Edit's or its own (D4, D5),
 * bound to the store: each verb captured and committed as one undo step, as an
 * upload's pose verbs are, so there is never a pose waiting to be captured and
 * every way out of the detail is the same. Between verbs the fold is held open
 * by a capture session, and a step's own pattern with it (`posePatterns.ts`).
 *
 * React-free: `useDiagramLinkedPose` makes one per open step and disposes it.
 */
export interface PoseController {
  /**
   * Run a pose as one capture, and say what it came to: null when none ran —
   * the controller let go of, or a constrained step's ‹ or ›, which says its
   * own outcome. `tracked: false` for a verb counted by its own surface — Show
   * as from the Step pane or a card, which `diagram step shown as` counts — so
   * it is not also counted as a pose; `label`, its undo step's ("Adjust pose"
   * unless said); `current`, whether the edit that asked for it still stands
   * (`queueStepPoseEdit`).
   */
  run: (
    request: LinkedPoseRequest,
    options?: {
      tracked?: boolean;
      current?: () => boolean;
      label?: string;
      light?: PaperLight | null;
    }
  ) => Promise<DiagramCaptureOutcome | null>;
  /**
   * The 3D view moved: capture it once it rests, if it is not where the step
   * already is. `turned` says what turned the model since the step's camera
   * was stored (Turn Model's rings or fields), which counts the capture as
   * `turn_model` rather than an `orbit`.
   */
  orbit: (
    camera: FoldedFigureCamera,
    stored: FoldedFigureCamera | null,
    turned?: DiagramTurnModelInput
  ) => void;
  /**
   * A drag of the 3D view began (`true`) or let go (`false`). While one is
   * held no orbit is captured, however long the view rests, so a drag that
   * pauses is one undo step; letting go starts the rest. A press stops a
   * capture running, between its stages (`capture3dPicture`'s signal), and
   * commits nothing of it: its camera, which the view still shows, waits for
   * the release, unless the drag moves the view.
   */
  pressOrbit: (active: boolean) => void;
  /**
   * Pose's simulator saved (D19) — Done, Pose left another way, or Refresh on
   * the step open in Pose: commit the model as it was then, its picture and
   * its positions, as one undo step, unless it is the very picture and
   * positions the step already has. One at a time, the newest waiting. Nothing
   * for a step no longer shown Simulated: the save was of a view it has left.
   * What it came to; null where there was nothing of its to commit: a newer
   * save or an undo took its place, a capture it waited for changed the step,
   * or a picture drawn again came out the same.
   */
  simulate: (save: SimulatedSave) => Promise<DiagramCaptureOutcome | null>;
  /**
   * Whether a save now would commit anything: the step is shown Simulated,
   * and, for a view `untouched` since it opened on the step's own positions —
   * the step as it is — its picture is out of date (its pattern changed, or
   * another light). Asked before the simulator is asked for a picture, so
   * leaving Pose with nothing to save costs the worker nothing, unless an
   * earlier build may have drawn the step's (`SimulatedSave.replaces`).
   */
  wantsSave: (untouched: boolean) => boolean;
  /** Fold a step shown in 3D for its live view. */
  prepareSpatial: () => Promise<void>;
  /**
   * Read the step's own pattern beside its captures (its simulator's model),
   * on the engine Pose keeps for it: after a capture that is running, and once
   * more when the engine goes under it, as a Stop of a fold ends it. Null for
   * a step with none, or once the controller is let go of.
   */
  onOwnPattern: <T>(work: (pattern: DiagramPattern) => Promise<T>) => Promise<T | null>;
  prepareConnected: () => Promise<void>;
  /**
   * Show the step's flat fold with one slider of its spread at this value,
   * the rest its own, before it is committed — a drag: drawn from the fold
   * the session holds, with no call to the kernel, or once one is held (the
   * first preview folds it).
   */
  previewSpread: (slide: SpreadSlide) => void;
  /**
   * Commit the slide previewed — the end of a drag, or a key — as one undo
   * step. The newest of each slider wins: one waits while another is
   * captured, and a newer one of the same slider takes its place. The
   * preview ends once it lands, unless a newer one was asked for meanwhile.
   */
  commitSpread: () => Promise<void>;
  /**
   * Show the step's crease pattern or flat fold turned to `degrees` before
   * it is committed — a drag of the Rotation slider: a flat fold drawn from
   * the fold the session holds, with no call to the kernel, or once one is
   * held (the first preview folds it); a crease pattern from its creases,
   * read once.
   */
  previewTurn: (degrees: number) => void;
  /**
   * Commit a turn — the slider let go, a key, an angle typed — as one undo
   * step (`rotate-to`): after this controller's own capture still running,
   * rather than refused as busy, and the newest turn asked meanwhile in place
   * of one waiting. The preview ends once it lands, unless a newer one was
   * asked for meanwhile. `turnedBy` says how it was set, for its event.
   */
  commitTurn: (degrees: number, turnedBy?: DiagramTurnedBy) => Promise<void>;
  /** End a turn's preview with nothing committed: a drag let go where it began. */
  cancelTurn: () => void;
  /**
   * Hold the step's flat fold, if nothing holds it yet, so the Rotation
   * slider's stops can be read on it (`turnMeasure`): for a capture whose
   * picture cannot say, spread with no faces on the paper, once the slider is
   * about to be used. A capture with nothing to commit, as a preview's fold is.
   */
  prepareTurnStops: () => Promise<void>;
  /**
   * The step's flat fold as the session holds it, each face's map before any
   * turn (`foldOfScene`), held first if nothing holds it — a capture with
   * nothing to commit, after any capture of the step still running: Copy
   * view from's model of a step whose picture keeps no faces on the paper.
   * Null for a step not folded flat, or one whose fold cannot be held or read.
   */
  heldFlatFold: () => Promise<PaperMap | null>;
  /**
   * The layers of the finished flat fold of a step shown Simulated, in the
   * order it would be shown Folded in, or why there are none
   * (`implementation-plans/simulated-folded-order.md`): a capture with nothing
   * to commit, after any capture of the step still running, and folded once
   * for the same creases and order. `signal` lets go of it, and stops its fold:
   * null then, and for a step no longer shown Simulated.
   */
  foldedOrder: (signal: AbortSignal) => Promise<StepFoldedOrder | null>;
  /**
   * Open the Layer order dialog on the step's flat fold, as Pose holds it
   * (H8), and commit an Apply: Edit order… and the Step pane's Edit… on the
   * flat fold the step shows; `review`, its flag's Review… (D14), on the flat
   * fold it would show. The fold held is what the dialog analyses, read with
   * no fold of its own (`sourceToEdit`). An Apply replaces it with a new one
   * in the applied order (`fold_with_order`), and writes the record on the
   * step's source in the flat pose it was opened on, one undo step ("Change
   * layer order", as the Step pane's), turned as the dialog's Rotate left
   * it. An `unchanged` that turned the step's flat fold turns it by Rotate's
   * own verb (`rotate-to`); `cancelled`, `busy` and `unavailable` write
   * nothing, and so does an Apply onto a step or pattern
   * that changed while it was open. `surface` is who asked, for the dialog's
   * events: `pose`, Pose's own Edit order…; `diagram_step`, the Step pane's
   * Edit… or Review… on the step open here. The request offers the Hold
   * still pin, pressed with `armHold` (the Held face row's Pick); an Apply
   * after it moved ends the preview and holds the face picked for this step
   * alone, as a capture outside Pose (`applyHeldToStep`), on whose new hold
   * Pose folds from then on. On a step shown Simulated in its folded order it
   * has no pin, and an Apply leaves the step Simulated, only its layers
   * changed. Whether it applied an order.
   */
  editLayerOrder: (
    via?: DiagramStepLayerOrderVia,
    surface?: PoseLayerOrderSurface,
    options?: StepLayerOrderOptions
  ) => Promise<boolean>;
  /**
   * An undo or redo: stop what this is still folding for a source the step no
   * longer has, and let go of a held fold in a layer order the step's record
   * no longer has (H8). A capture begun outside Pose is its own guard's: a
   * stop would end the run it may be part of, whatever was undone.
   */
  historyMoved: () => void;
  /** Edit's crease pattern replaced: its handle went with it. Nothing to a step that owns its pattern. */
  documentReplaced: () => void;
  /**
   * Edit's engine is gone: forget the fold without freeing it, since its slots
   * are reused. Nothing to a step that owns its pattern, whose own engine
   * starts again at its next capture.
   */
  engineLost: () => void;
  dispose: (options?: { flushOrbit?: boolean }) => void;
}

const store = {
  get: useWorkspaceStore.getState,
  set: useWorkspaceStore.setState,
  subscribe: useWorkspaceStore.subscribe,
};

/**
 * Resolves once no capture of step `stepId` is running, whoever runs it: a
 * capture made outside Pose while it is open (a Refresh, the Held face row's
 * Reset, an Apply that moved the Hold still pin) lands the step's new source
 * while it still holds the step busy, so a live view prepared for that
 * source at once would be refused as busy, and Pose would be left on the
 * step's picture, with nothing to drag or zoom.
 */
export function stepCaptureOver(stepId: string): Promise<void> {
  if (!Object.hasOwn(store.get().diagramCaptures, stepId)) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = useWorkspaceStore.subscribe((state) => {
      if (Object.hasOwn(state.diagramCaptures, stepId)) return;
      unsubscribe();
      resolve();
    });
  });
}

/**
 * The simulator's saves still landing, by step: the one a step is left with
 * lands after its controller has gone, when the step may be open again.
 */
const landingSaves = new Map<string, Promise<void>>();

export function createPoseController(
  stepId: string,
  listener: PoseControllerListener
): PoseController {
  let start: StepCaptureStart | null = null;
  let orbitTimer: ReturnType<typeof setTimeout> | null = null;
  let nextOrbit: WaitingOrbit | null = null;
  let orbiting: Promise<void> | null = null;
  let orbitGeneration = 0;
  /** A drag of the 3D view is held: no orbit is captured until it lets go (`pressOrbit`). */
  let orbitHeld = false;
  /** The orbit being captured, and its stop: a press, a newer camera or a cancel stops it. */
  let orbitRun: { orbit: WaitingOrbit; stop: AbortController } | null = null;
  /** The simulator's saves: the one being committed, and the newest waiting for it. */
  let simulating: Promise<void> | null = null;
  /** An order being applied to the simulation, which lands though Pose is left, as its saves do. */
  let applying: Promise<unknown> | null = null;
  let nextSave: WaitingSave | null = null;
  /**
   * Commit a save on the step as it is now, its picture and positions once the
   * simulator has read them. Null where there is nothing of its to commit: a
   * picture drawn again that came out the same, or a view the step has moved on from.
   */
  const commitSave = async (save: SimulatedSave): Promise<DiagramCaptureOutcome | null> => {
    const moves = historyMoves;
    const taken = stepRevision(stepId);
    const captured = await save.capture;
    const scene = captured?.scene ?? null;
    const shape = captured?.shape;
    if (save.replaces && !replacesPicture(stepId, save.replaces, scene)) return null;
    const revision = stepRevision(stepId);
    while (busy()) await captureOver();
    const now = stepRevision(stepId);
    // Of the view before an undo took the step back, or before a capture it waited for changed it: but for
    // an order applied, which leaves the pose as it was.
    if ((historyMoves !== moves && now !== taken) || (now !== revision && now !== reorderedAt))
      return null;
    return run(
      {
        verb: 'simulate',
        foldPercent: save.foldPercent,
        view: save.view,
        still: async () => scene,
        ...(shape ? { shape } : {}),
        ...(save.foldedOrder !== undefined ? { foldedOrder: save.foldedOrder } : {}),
        ...(save.drawnIn ? { drawnIn: save.drawnIn } : {}),
      },
      savedAs(stepId, save)
    );
  };
  /** Have `save` wait next, or none: the one that was waiting comes to nothing. */
  const waitToSave = (save: WaitingSave | null) => {
    nextSave?.landed(null);
    nextSave = save;
  };
  /**
   * The creases, of which crease pattern, held by which face, the session's
   * flat fold was last posed for: what a preview may be drawn from. The
   * session checks its side, layer order and the pattern; this, that the step
   * still links to them.
   */
  let heldFor: { key: string; document: OristudioCpDocumentSnapshot; face: number } | null = null;
  /** The face the step's folds hold still, as last asked of the kernel: a pose asks once per pattern and hold. */
  let faceAsked: { document: OristudioCpDocumentSnapshot; key: string; face: number } | null = null;
  /**
   * The newest slide previewed, and how many have been: a commit ends the
   * preview only if none came after. Only the slider dragged: the rest of the
   * spread is the step's own, whatever a verb made it since the drag began.
   */
  let previewing: SpreadSlide | null = null;
  let previews = 0;
  /** Gone with its detail: nothing folds or commits for it again. */
  let disposed = false;
  /** Pose is left, though it is not disposed until what is on its way has landed. */
  let leaving = false;
  /** A fold held for a preview, while it folds. */
  let holding: Promise<unknown> | null = null;
  /** This controller's own capture in flight: a spread commit waits for it rather than being refused as busy. */
  let own: Promise<unknown> | null = null;
  /** The spread commits: the one being captured, and the newest of each slider waiting for it. */
  let spreading: Promise<void> | null = null;
  let committing: { slide: SpreadSlide; revision: number | undefined } | null = null;
  const waiting = new Map<SpreadSlider | 'reveal', SpreadSlide>();
  /**
   * The turn previewed under a drag of the Rotation slider, and how many have
   * been: a commit ends the preview only if none came after.
   */
  let turning: number | null = null;
  let turnPreviews = 0;
  /** The turn commits: the one being captured, and the newest waiting for it. */
  let turnCommits: Promise<void> | null = null;
  let nextTurn: { degrees: number; turnedBy?: DiagramTurnedBy } | null = null;
  /** A crease pattern's creases on its sheet's paper, read for its turn's preview, and while they are read. */
  let turnCreases: {
    key: string;
    document: OristudioCpDocumentSnapshot;
    creases: StepCreases;
  } | null = null;
  let readingTurnCreases: Promise<unknown> | null = null;
  /**
   * The finished fold's layers as read, and what they were read for ({@link readFoldedOrder}), the
   * newest first: a few, so an Apply undone or redone shows the order it goes back to at once.
   */
  let ordersRead: OrderRead[] = [];
  /**
   * The step's revision as an order applied to its simulation left it, until
   * another pose lands: a save that waited for the Apply is of its pose still.
   */
  let reorderedAt: number | undefined;
  /**
   * The revision an order from the open dialog goes on: the one the dialog was
   * opened on, or the one a simulation's saves have left since, which go on
   * under it — a pin, once the paper rests.
   */
  let appliesOnto: number | undefined;
  /** The undos and redos heard, each of which stops a fold that is running. */
  let historyMoves = 0;
  const patterns = createPosePatterns(
    store,
    () => currentLinkedSource(stepId),
    (handles) =>
      createCaptureSession({
        search: (work) => {
          if (!start) throw new Error('A pose fold ran outside a capture');
          return runStepFold(store, start, 'diagram-capture', work);
        },
        runtime: () => {
          if (!start) throw new Error('A pose read ran outside a capture');
          return start.pattern.runtime();
        },
        ...handles,
        // Creases a 3D Send to Edit landed fold in the order Fold sent, as the one-shot capture's do.
        givenOrder: () => start?.pattern.givenOrder(),
      })
  );

  /** The step is being captured, here or outside Pose: what begins now is refused as busy. */
  const busy = () => own !== null || Object.hasOwn(store.get().diagramCaptures, stepId);
  /** What it is captured for now is over. Another can begin as that ends: waited for `while (busy())`. */
  const captureOver = async () => {
    await own;
    await stepCaptureOver(stepId);
  };

  /**
   * Run kernel work as this step's capture: marked capturing, its fold
   * stoppable. Only a capture that began is this controller's own — one
   * refused as busy leaves `own` to the capture that is running. `label`
   * names the undo step a fold not drawn in the step's layer order leaves
   * (`keepLayerOrder`): the verb's own, "Adjust pose" unless said. `reads`
   * is work that commits nothing, which a read-only diagram's step can do.
   */
  const capturing = <T>(
    work: (begun: StepCaptureStart, linked: DiagramCpSource) => Promise<T>,
    {
      blocksPose = false,
      label = POSE_LABEL,
      light,
      reads = false,
    }: { blocksPose?: boolean; label?: string; light?: PaperLight | null; reads?: boolean } = {}
  ): Promise<T | DiagramCaptureOutcome | null> => {
    if (disposed) return Promise.resolve(null);
    const linked = currentLinkedSource(stepId);
    if (!linked) return Promise.resolve(null);
    const from = patterns.captureFrom(linked);
    const begun = beginStepCapture(store, stepId, blocksPose, light, from, reads);
    if ('status' in begun) return Promise.resolve(begun);
    const task = (async (): Promise<T | DiagramCaptureOutcome | null> => {
      start = begun;
      try {
        return await work(begun, linked);
      } catch (error) {
        // The detail closed, or a newer verb took over, while this folded.
        if (error instanceof CaptureSessionClosedError) return { status: 'discarded' };
        // The step's layer order could not be drawn: it keeps its picture, its record flagged (D10).
        if (error instanceof LayerOrderNotShownError) return keepLayerOrder(begun, error, label);
        return stepCaptureFailure(store, begun, error);
      } finally {
        start = null;
        endStepCapture(store, stepId);
        // Closed while this ran: a fold it began after the session was let
        // go is held as current, so let go of it too.
        if (disposed) patterns.close();
        else followPattern();
      }
    })();
    own = task;
    const settled = () => {
      if (own === task) own = null;
    };
    task.then(settled, settled);
    return task;
  };

  /** Forget whatever waits, is shown or was read of a pattern that is gone. */
  const dropPending = () => {
    cancelOrbit();
    waitToSave(null);
    waiting.clear();
    heldFor = null;
    endPreview();
    nextTurn = null;
    turnCreases = null;
    ordersRead = [];
    endTurn();
  };

  /** The live views of a fold that is gone. */
  const dropLiveViews = () => {
    listener.spatial(null, null);
    listener.connected?.(null, null);
  };

  /**
   * The step has another pattern than it was last folded from — an undo, Link
   * Pattern…, its own drawn again — or is gone: let go of the one it had. A
   * capture still running asks again as it ends.
   */
  const followPattern = () => {
    if (start || !patterns.follow()) return;
    dropPending();
    dropLiveViews();
  };
  const unfollow = useWorkspaceStore.subscribe((now, was) => {
    if (now.diagram !== was.diagram) followPattern();
  });

  const creasesFor = async (begun: StepCaptureStart, linked: DiagramCpSource) => {
    const { pattern } = begun;
    const { document } = pattern;
    const sheets = await pattern.whileAlive(pattern.sheets());
    const choice = chooseStepCreases(document, linked.scope, sheets, knownCreasesOf(linked));
    if (choice.status !== 'found') return { document, choice };
    // A crease-pattern pose fills the sheet's paper: its faces' rim, holes and all.
    const creases = await pattern.whileAlive(withSheetPaper(choice.creases, pattern.sheetPaper));
    return { document, choice: { ...choice, creases } };
  };

  /**
   * The face the step's folds hold still in Pose, from 1: its own, as its
   * picture shows it (`stepOwnHold`) — face 1 for a step captured before held
   * faces — never its sheet's newer spot, which a Refresh moves it to.
   */
  const faceFor = async (
    begun: StepCaptureStart,
    linked: DiagramCpSource,
    creases: StepCreases
  ): Promise<number> => {
    const hold = stepOwnHold(linked.held, { origin: sheetOrigin(creases) });
    if (hold.kind === 'face') return hold.face;
    const { pattern } = begun;
    const { document } = pattern;
    const key = JSON.stringify([creases.foldLineIds.join(','), hold.spot]);
    if (faceAsked?.document === document && faceAsked.key === key) return faceAsked.face;
    const face = await pattern.whileAlive(
      heldStartingFace(pattern.runtime(), creases.foldLineIds, hold)
    );
    faceAsked = { document, key, face };
    return face;
  };

  /**
   * Whether the step was left while its own pattern was still loading, for a view of it or for the
   * Layer order dialog: nothing is folded then, since nobody is there to see it. Edit's is loaded
   * before a step can be opened.
   */
  const leftUnseen = (begun: StepCaptureStart) => disposed && begun.pattern.id !== null;

  /** The finished fold's layers, if they were read for the step as it is. */
  const orderReadFor = (linked: DiagramCpSource, document: OristudioCpDocumentSnapshot) => {
    const key = finishedFoldKey(stepId, linked);
    const read = ordersRead.find((entry) => entry.key === key && entry.document === document);
    return read?.answer ?? null;
  };
  const keepOrderRead = (
    linked: DiagramCpSource,
    document: OristudioCpDocumentSnapshot,
    answer: StepFoldedOrder
  ) => {
    const key = finishedFoldKey(stepId, linked);
    const others = ordersRead.filter((entry) => entry.key !== key);
    ordersRead = [{ key, document, answer }, ...others].slice(0, ORDERS_KEPT);
  };

  /** What the finished fold of a step shown Simulated stacks, inside a capture: folded once for each fold it has. */
  const readFoldedOrder = async (
    begun: StepCaptureStart,
    linked: DiagramCpSource,
    signal: AbortSignal
  ): Promise<StepFoldedOrder | null> => {
    if (linked.render.mode !== 'simulated') return null;
    const { document, choice } = await creasesFor(begun, linked);
    if (choice.status !== 'found') return { kind: 'no-order', why: 'unread' };
    const { creases } = choice;
    const known = orderReadFor(linked, document);
    if (known) return known;
    const startingFace = await faceFor(begun, linked, creases);
    if (signal.aborted || leftUnseen(begun)) return null;
    try {
      const answer = await begun.pattern.whileAlive(
        readFinishedFold(patterns.session, {
          document,
          lineIds: creases.foldLineIds,
          startingFace,
          foldCase: finishedFoldCase(linked),
          layerOrder: heldLayerOrderOf(linked),
        })
      );
      keepOrderRead(linked, document, answer);
      return answer;
    } catch (error) {
      // Not to be shown in its own order: the step keeps its picture and its record as they are.
      // Stopped, which an undo does too, it is no answer: `foldedOrder` asks again after an undo.
      if (error instanceof LayerOrderNotShownError && error.why)
        return { kind: 'no-order', why: 'unread' };
      throw error;
    }
  };

  /**
   * Pose the step from these creases of this pattern, inside a capture, and
   * commit what it draws as one undo step: what every pose comes to once its
   * creases are chosen. `label` is its undo step's ("Adjust pose" unless
   * said); `landed`, told the source just committed, before anything else
   * hears of it.
   */
  const posed = async (
    begun: StepCaptureStart,
    linked: DiagramCpSource,
    document: OristudioCpDocumentSnapshot,
    creases: StepCreases,
    request: LinkedPoseRequest,
    options: PoseOptions
  ): Promise<DiagramCaptureOutcome> => {
    const face = await faceFor(begun, linked, creases);
    const result = await begun.pattern.whileAlive(
      poseLinkedStep(
        patterns.session,
        {
          document,
          creases,
          startingFace: face,
          render: linked.render,
          remembered: linked.remembered,
          style: begun.style,
          simulateFlat: begun.pattern.simulateFlat,
          simulateShape: begun.pattern.simulateShape,
          spreadStart: spreadStartsOf(stepId),
          layerOrder: heldLayerOrderOf(linked),
          foldedOrder: orderReadFor(linked, document),
          carry: () => poseCarryOf(stepId),
          ...(options.signal ? { signal: options.signal } : {}),
        },
        request
      )
    );
    if (
      result.status === 'refused' ||
      result.status === 'unavailable' ||
      result.status === 'order-refused'
    ) {
      return result;
    }
    // A view the step cannot take as it is shown now: nothing written, and Copy view from says why.
    if (result.status === 'view-refused') return result;
    const source = linkedSource(linked, creases, document, result.render, result.layerOrder);
    const committed = await useWorkspaceStore
      .getState()
      .commitDiagramCapture(
        begun,
        { source, picture: result.picture },
        options.label ?? POSE_LABEL
      );
    if (!committed) return { status: 'discarded' };
    options.landed?.(source);
    const revision = stepRevision(stepId);
    reorderedAt = result.foldedOrder ? revision : undefined;
    if (request.verb === 'simulate' && appliesOnto === begun.guard.revision) appliesOnto = revision;
    // What the finished fold stacks, under the record the step has now: one applied, or its own, which a
    // save can leave needing a look.
    const stacks =
      result.foldedOrder ??
      (result.render.mode === 'simulated' ? orderReadFor(linked, document) : null);
    if (stacks) keepOrderRead(withRememberedPoses(linked, source), document, stacks);
    if (
      committed.changed &&
      options.tracked !== false &&
      request.verb !== 'layer-order' &&
      request.verb !== 'apply-view' &&
      request.verb !== 'relight'
    ) {
      trackPose(request.verb, result.render, {
        ...(options.turnedBy ? { turnedBy: options.turnedBy } : {}),
        ...(options.turned ? { turned: options.turned } : {}),
      });
    }
    if (committed.changed && result.carry)
      trackPoseCarry('pose', result.carry.lookup, result.carry.carried);
    // Said once, as the step comes to need a look or its reason changes; a turn of a flagged step says nothing new.
    const attention = newAttention(linked, source);
    if (attention) trackStepLayerOrderAttention(attention);
    const key = linkedFoldKey(stepId, source);
    // What a preview may draw from: the flat fold just posed, of these creases.
    heldFor = result.render.mode === 'folded-flat' ? { key, document, face } : null;
    listener.solutions(result.solutions ?? null, key);
    listener.mirrorAxes(result.mirrorAxes ?? null, key);
    reportTurnMeasure();
    if (result.spatial)
      listener.spatial({ model: result.spatial.fold.render, aux: result.spatial.aux }, key);
    return {
      status: 'captured',
      changed: committed.changed,
      render: result.render,
      noLayerOrder: result.noLayerOrder,
      ...(committed.spreadFailed ? { spreadFailed: committed.spreadFailed } : {}),
      tooDetailed: committed.tooDetailed,
      flagged: attention,
    };
  };

  /**
   * Run a pose as one capture, and say how it went: `opened`, for an order
   * the Layer order dialog applied, is the step and pattern it was opened on,
   * and an Apply onto anything else commits nothing; `label`, its undo step's
   * ("Adjust pose" unless said).
   */
  const pose = async (
    request: LinkedPoseRequest,
    options: PoseOptions & { opened?: StepLayerOrderGuard } = {}
  ): Promise<DiagramCaptureOutcome | null> => {
    // Any other verb makes a picture the preview was not drawn over — a drag
    // that ended where it began commits nothing and would leave one up.
    if (!SLIDE_VERBS.has(request.verb)) endPreview();
    // A turn's own commit takes its preview down once it lands (`commitTurn`).
    if (request.verb !== 'rotate-to') endTurn();
    const outcome = await capturing(
      async (begun, linked): Promise<DiagramCaptureOutcome> => {
        begun.guard.current = options?.current;
        // Shown another way since the simulator came to rest: an undo, or a verb.
        if (request.verb === 'simulate' && linked.render.mode !== 'simulated')
          return { status: 'discarded' };
        if (options.opened && !stillOpenedOn(stepId, options.opened))
          return { status: 'discarded' };
        const { document, choice } = await creasesFor(begun, linked);
        if (choice.status !== 'found') return choice;
        try {
          return await posed(begun, linked, document, choice.creases, request, options);
        } catch (error) {
          // Stopped by its signal (a press on the view), not failed: nothing to say, nothing committed.
          if (
            options.signal?.aborted &&
            error instanceof DOMException &&
            error.name === 'AbortError'
          ) {
            return { status: 'discarded' };
          }
          throw error;
        }
      },
      {
        blocksPose:
          poseCaptureBlocksViewport(request.verb) &&
          // A simulation given another order stays up, and is drawn in it once the step has it.
          !(request.verb === 'layer-order' && !request.render),
        label: options.label,
        light: options.light,
      }
    );
    // A drag begun while this verb captured was drawn over the spread before
    // it: drawn again over the one it left, or taken down if that has none.
    if (!SLIDE_VERBS.has(request.verb)) showPreview(false);
    if (!outcome || !('status' in outcome)) return null;
    // Only what is news: a see-through fold says so as it is first folded.
    const repeated =
      outcome.status === 'captured' && outcome.noLayerOrder && request.verb !== 'show-folded';
    if (!repeated) sayCaptureOutcome(outcome);
    return outcome;
  };

  /**
   * ‹ or › on a constrained flat step (H9, D9): on through the solutions
   * that fit its record, in the stepper's fixed order, on the host engine's
   * cursor (`stepSolutionCursor.ts`), never through the kernel's enumeration,
   * which knows nothing of the constraints. One capture, as every pose is,
   * whichever surface pressed (the Step pane, Pose's toolbar): the step's
   * creases chosen; the cursor made on the first press, from the fold held in
   * the record's order — or, holding none, the creases folded and freed, as
   * Edit order… reads them — or kept from the press before; stepped, its
   * Stop the capture's; and an order it moved to folded as an Apply's is
   * (`fold_with_order`, a new held fold), committed with its record as one
   * undo step under the label a constrained figure's step has in Edit. A
   * press that moves nothing writes nothing and says why when that is news.
   * A step no longer constrained, or whose creases fold in 3D now, takes the
   * verb as any pose does.
   */
  const stepSolution = async (
    verb: 'next-solution' | 'previous-solution',
    tries = 0
  ): Promise<void> => {
    const direction = verb === 'next-solution' ? 'next' : 'previous';
    endPreview();
    endTurn();
    const outcome = await capturing(
      async (
        begun,
        linked
      ): Promise<DiagramCaptureOutcome | { press: LayerOrderSolutionPress }> => {
        const { document, choice } = await creasesFor(begun, linked);
        if (choice.status !== 'found') return choice;
        const lineIds = choice.creases.foldLineIds;
        const route = resolveFoldRoute(document, lineIds);
        const saved = stepLayerOrderOf(linked.layerOrder);
        if (!saved || linked.render.mode !== 'folded-flat' || route.kind === 'spatial') {
          return posed(begun, linked, document, choice.creases, { verb }, {});
        }
        if (route.kind === 'none') return { status: 'missing' };
        // As Edit's figures wait (`foldedFigureActions.ts`), and the pager says why: its record needs a look
        // since an edit (D14), or its pattern changed since it was captured, so the solutions of the fold it
        // shows are not its creases' until a Refresh.
        if (solutionsHeldForReview(saved.record.attention)) return { press: { status: 'blocked' } };
        // `linkStatus`'s rule for `stale`: a step that kept no fingerprint has nothing to say it changed from.
        const known = knownCreasesOf(linked);
        if (known.fingerprint !== null && !creasesMatch(choice.creases, known))
          return { press: { status: 'blocked' } };
        const render = linked.render;
        const face = await faceFor(begun, linked, choice.creases);
        const turn = beginStepSolutionStep(stepId, linked, {
          loadId: begun.guard.loadId,
          document,
          lineIds,
        });
        try {
          // The engine's half can always be stopped, since stopping it terminates its worker; a fold of
          // the creases to open the cursor on, only where the kernel's cancel transport reaches.
          const answer = await runStepFold(
            store,
            begun,
            'diagram-capture',
            (runtime, stop, controls) =>
              turn.step({
                direction,
                signal: stop,
                tries,
                open: async () => {
                  if (patterns.session.holdsFlat(document, lineIds, face, saved.json)) {
                    const held = await patterns.session.heldFlatSource();
                    return {
                      source: held.source,
                      record: layerOrderRecordToSource(saved.record, held.frame),
                      frame: held.frame,
                    };
                  }
                  controls.stoppable(foldCancellationAvailable());
                  const folded = await stepFoldSource(
                    runtime,
                    lineIds,
                    captureModel(document, render.side),
                    {
                      startingFace: face,
                    }
                  );
                  controls.stoppable(true);
                  return {
                    source: folded.source,
                    record: layerOrderRecordToSource(saved.record, folded.frame),
                    frame: folded.frame,
                  };
                },
              }),
            { stoppable: true }
          );
          const frame = turn.frame();
          if (answer.outcome !== 'moved' || !frame) {
            // Undone, redone, relinked or deleted while it ran: nothing to say about a step that has moved on.
            if (currentLinkedSource(stepId) !== linked) return { press: { status: 'stopped' } };
            // As every host's press says it (`solutionCursorTable.ts`): an end is proved (E9), and Keep
            // trying after a timeout goes on from what it proved.
            return {
              press: answer.outcome === 'moved' ? { status: 'stopped' } : solutionPressOf(answer),
            };
          }
          const landed = await posed(
            begun,
            linked,
            document,
            choice.creases,
            { verb: 'layer-order', render, applied: answer.applied, frame },
            {
              tracked: false,
              label: SOLUTION_STEP_LABELS[direction],
              landed: (source) => turn.landed(source.layerOrder ?? ''),
            }
          );
          if (landed.status === 'captured' && landed.changed)
            trackPose(verb, landed.render, { constrained: true });
          return landed;
        } finally {
          turn.end(store.get());
        }
      }
    );
    showPreview(false);
    if (!outcome) return;
    // Keep trying asks again with the same direction, on the same worker, with longer limits.
    if ('press' in outcome)
      sayStepSolutionPress(outcome.press, () => void stepSolution(verb, tries + 1), tries);
    // As `pose` says it: a see-through fold says so only as it is first folded.
    else if (!(outcome.status === 'captured' && outcome.noLayerOrder)) sayCaptureOutcome(outcome);
  };

  const run = async (
    request: LinkedPoseRequest,
    options?: PoseOptions
  ): Promise<DiagramCaptureOutcome | null> => {
    if (request.verb !== 'orbit') cancelOrbit();
    // A constrained flat step's ‹ › step through the solutions that fit its record (H9).
    if (
      (request.verb === 'next-solution' || request.verb === 'previous-solution') &&
      isConstrainedFlat(stepId)
    ) {
      await stepSolution(request.verb);
      return null;
    }
    return pose(request, options);
  };

  /**
   * What the Layer order dialog opens on (H8). With no record: the flat fold
   * the session holds, held first if it holds none — the kernel's at the
   * step's case — read with no fold of its own. With a record: the fold held
   * in its order, when the session holds one now; otherwise the creases folded
   * at the first case and freed, as the Step pane reads them (H7), for the
   * dialog restores a record itself — restoring it here too would ask the host
   * engine twice before the dialog opened, and fold a third time on a clash.
   */
  const sourceToEdit = async (
    begun: StepCaptureStart,
    document: OristudioCpDocumentSnapshot,
    lineIds: readonly number[],
    face: number,
    render: FlatRender,
    linked: DiagramCpSource
  ): Promise<StepFoldSource> => {
    const layerOrder = heldLayerOrderOf(linked);
    if (layerOrder && !patterns.session.holdsFlat(document, lineIds, face, layerOrder.order.json)) {
      return runStepFold(store, begun, 'diagram-capture', (runtime) =>
        stepFoldSource(runtime, lineIds, captureModel(document, render.side), {
          startingFace: face,
        })
      );
    }
    // Held already for a record (no restore, at most a turn of its model), or the kernel's fold of the case.
    await patterns.session.flat(
      document,
      lineIds,
      face,
      render.side,
      render.foldCase,
      undefined,
      layerOrder
    );
    return patterns.session.heldFlatSource();
  };

  const editLayerOrder = async (
    via: DiagramStepLayerOrderVia = 'edit',
    surface: PoseLayerOrderSurface = 'pose',
    { armHold = false }: StepLayerOrderOptions = {}
  ): Promise<boolean> => {
    endPreview();
    endTurn();
    /** Opened on a simulation in its folded order, which stays one whatever its switch does meanwhile. */
    let ofSimulation = false;
    const opening = await capturing(
      async (begun, linked): Promise<StepLayerOrderOpening | DiagramCaptureOutcome | 'spatial'> => {
        // Edit… is a flat fold's (D13), or a simulation's drawn in one's order; Review… opens on the
        // flat fold the step would show (D14).
        ofSimulation = shownInFoldedOrder(linked.render);
        if (via === 'edit' && linked.render.mode !== 'folded-flat' && !ofSimulation)
          return { status: 'discarded' };
        const render = flatPoseOf(stepId, linked);
        if (!render) return { status: 'discarded' };
        const { document, choice } = await creasesFor(begun, linked);
        if (choice.status !== 'found') return choice;
        const lineIds = choice.creases.foldLineIds;
        const route = resolveFoldRoute(document, lineIds);
        if (route.kind === 'none') return { status: 'missing' };
        if (route.kind === 'spatial') return 'spatial';
        const face = await faceFor(begun, linked, choice.creases);
        if (leftUnseen(begun)) return { status: 'discarded' };
        const folded = await begun.pattern.whileAlive(
          sourceToEdit(begun, document, lineIds, face, render, linked)
        );
        return {
          request: stepLayerOrderRequest(
            stepId,
            surface,
            begun.style,
            begun.pattern.layerOrderViewport(),
            render,
            folded,
            stepLayerOrderOf(linked.layerOrder),
            layerOrderRegionOf(document, choice.creases),
            // No face holds a simulation.
            ofSimulation ? null : stepLayerOrderHold(linked, sheetOrigin(choice.creases), armHold)
          ),
          frame: folded.frame,
          render,
          guard: stepLayerOrderGuard(begun),
        };
      }
    );
    if (opening === 'spatial') {
      sayStepFoldsIn3d();
      return false;
    }
    if (!opening) return false;
    if ('status' in opening) {
      sayCaptureOutcome(opening);
      return false;
    }
    // An undo or a capture moved the step while it was read: the dialog would open on what it no longer is.
    if (leaving || !stillOpenedOn(stepId, opening.guard)) return false;
    appliesOnto = opening.guard.revision;
    // The capture is over before the dialog opens: nothing is held busy while it is up.
    const outcome = await openLayerOrderDialog(opening.request);
    // Only turned: Rotate's own verb, on the flat fold the step shows; counted by the dialog, not as a pose.
    if (
      outcome.kind === 'unchanged' &&
      outcome.turnDeg !== undefined &&
      stepTurnedRender(stepId, outcome.turnDeg)
    ) {
      await pose(
        { verb: 'rotate-to', degrees: outcome.turnDeg },
        { tracked: false, opened: opening.guard }
      );
    }
    if (outcome.kind !== 'applied') return false;
    // The pin moved: a capture outside Pose, as Refresh is, whose new hold Pose then folds from (P5).
    if (outcome.held) {
      endPreview();
      return applyHeldToStep(stepId, opening, outcome);
    }
    // One undo step, named as the Step pane's Apply names it, turned as the dialog left it; counted by the
    // dialog, not as a pose.
    const render = ofSimulation ? null : turnedFlatRender(opening.render, outcome.turnDeg);
    const landing = (async () => {
      while (busy()) await captureOver();
      return pose(
        { verb: 'layer-order', applied: outcome.applied, frame: opening.frame, render },
        {
          tracked: false,
          opened: { ...opening.guard, revision: appliesOnto },
          label: APPLY_LAYER_ORDER_LABEL,
        }
      );
    })();
    if (ofSimulation) applying = landing;
    const applied = await landing;
    applying = null;
    return applied?.status === 'captured';
  };

  /**
   * Let go of a fold held in an order the step's record no longer has — an
   * Apply undone, or redone — rather than keep it until the next verb folds
   * again (H8). Never under this controller's own capture, which may be
   * reading that fold as the undo lands (a turn's picture, Edit order…'s
   * source): its kernel calls would meet a freed handle. Once it is over, the
   * record the step has then decides.
   */
  const releaseStaleHold = () => {
    if (disposed) return;
    // After this capture, and any that began as it ended.
    if (own) {
      void own.then(releaseStaleHold, releaseStaleHold);
      return;
    }
    if (patterns.session.releaseUnlessIn(currentLinkedSource(stepId)?.layerOrder ?? null))
      heldFor = null;
  };

  const wantsSave = (untouched: boolean): boolean => {
    const linked = currentLinkedSource(stepId);
    if (linked?.render.mode !== 'simulated') return false;
    return !untouched || needsRecapture(stepId, linked);
  };

  const cancelOrbit = () => {
    orbitGeneration++;
    if (orbitTimer) clearTimeout(orbitTimer);
    orbitTimer = null;
    nextOrbit = null;
    orbitRun?.stop.abort();
  };

  /** Capture the orbit waiting once the view has rested from now, unless a drag is held. */
  const restOrbit = () => {
    if (orbitTimer) clearTimeout(orbitTimer);
    orbitTimer = null;
    if (!nextOrbit || orbitHeld || disposed) return;
    orbitTimer = setTimeout(() => {
      orbitTimer = null;
      void drainOrbit();
    }, ORBIT_SETTLE_MS);
  };

  /**
   * The step's flat fold with a spread, or none, from the fold the session
   * holds, at its own turn or `turn`: the picture, or null when it cannot be
   * drawn cheaply (past the budget, or a fold with no layer order) — the
   * commit draws it — or undefined when no fold of these creases is held.
   */
  const drawPreview = (
    spread: LayerSpreadOptions | undefined,
    turn?: number
  ): DiagramScenePicture | null | undefined => {
    const linked = currentLinkedSource(stepId);
    const document = linked && patterns.document(linked);
    if (linked?.render.mode !== 'folded-flat' || !document) return null;
    if (heldFor?.key !== linkedFoldKey(stepId, linked) || heldFor.document !== document)
      return undefined;
    const { side, foldCase, rotationDeg } = linked.render;
    const layerOrder = linked.layerOrder ?? null;
    const startingFace = heldFor.face;
    const drawn = patterns.session.heldFlatPicture(
      { document, startingFace, side, foldCase, layerOrder },
      turn ?? rotationDeg,
      spread
    );
    if (!drawn) return undefined;
    return drawn.kind === 'picture' && drawn.picture.kind === 'scene' ? drawn.picture : null;
  };

  /**
   * The step's crease pattern turned to `turn`, from its creases read for the
   * drag: the picture, or undefined until they are read for these creases of
   * this pattern.
   */
  const drawCreasePattern = (
    linked: DiagramCpSource,
    key: string,
    turn: number
  ): DiagramScenePicture | null | undefined => {
    if (linked.render.mode !== 'crease-pattern') return null;
    const document = patterns.document(linked);
    if (!document || turnCreases?.key !== key || turnCreases.document !== document)
      return undefined;
    const drawn = captureCreasePattern(document, turnCreases.creases, {
      ...linked.render,
      rotationDeg: turn,
    });
    return drawn.kind === 'picture' && drawn.picture.kind === 'scene' ? drawn.picture : null;
  };

  /**
   * Tell the view the turn previewed, with the step's picture at it when it
   * can be drawn now; and once, when nothing is held or read to draw it from,
   * fold the flat fold or read the crease pattern's creases. A Default
   * spread's live view turns itself, and a step drawn any other way has no
   * turn to preview.
   */
  const showTurn = (hold: boolean) => {
    const linked = currentLinkedSource(stepId);
    if (turning === null || !linked) return;
    const key = linkedFoldKey(stepId, linked);
    const { render } = linked;
    if (render.mode === 'folded-flat' && render.presentation?.kind !== 'perspective') {
      const picture =
        render.spread?.kind === 'connected' ? null : drawPreview(render.spread, turning);
      listener.turn?.({ turn: turning, picture: picture ?? null }, key);
      if (picture === undefined && hold) holdForPreview();
      return;
    }
    if (render.mode === 'crease-pattern') {
      const picture = drawCreasePattern(linked, key, turning);
      listener.turn?.({ turn: turning, picture: picture ?? null }, key);
      if (picture === undefined && hold) readTurnCreases();
      return;
    }
    endTurn();
  };

  /** Read the crease pattern's creases on its sheet's paper, for its turn to be drawn from: a capture with nothing to commit. */
  const readTurnCreases = () => {
    readingTurnCreases ??= capturing(async (begun, linked) => {
      if (linked.render.mode !== 'crease-pattern') return null;
      const { document, choice } = await creasesFor(begun, linked);
      if (choice.status === 'found')
        turnCreases = { key: linkedFoldKey(stepId, linked), document, creases: choice.creases };
      return null;
    }).then(() => {
      readingTurnCreases = null;
      // Drawn now, if it can be; never read for again this drag.
      showTurn(false);
    });
  };

  const endTurn = () => {
    if (turning === null) return;
    turning = null;
    listener.turn?.(null, null);
  };

  /** Tell the view what the Rotation stops are read from, when the session holds this step's flat fold. */
  const reportTurnMeasure = () => {
    const linked = currentLinkedSource(stepId);
    if (linked?.render.mode !== 'folded-flat') return;
    const key = linkedFoldKey(stepId, linked);
    if (heldFor?.key !== key) return;
    const measure = patterns.session.heldTurnMeasure();
    if (measure) listener.turnMeasure?.(measure, key);
  };

  /**
   * Tell the view the newest preview — the slider dragged to, the rest of the
   * step's own spread as it is — and fold for it, once, when nothing is held
   * to draw it from. A step whose spread went off meanwhile, or became one the
   * slider is not of — a skew on a depth spread, an amount of the other kind —
   * has nothing to preview.
   */
  const showPreview = (hold: boolean) => {
    const linked = currentLinkedSource(stepId);
    if (previewing === null || !linked) return;
    const stored = linked.render.mode === 'folded-flat' ? linked.render.spread : undefined;
    if (!stored || !slideFits(stored, previewing)) {
      endPreview();
      return;
    }
    const slide = previewing;
    // The slide being committed while it can still land: begun at the step's
    // revision as it is (`commitStepCapture`), not one an undo took back.
    const landing =
      committing && committing.revision === stepRevision(stepId) ? [committing.slide] : [];
    const slides = [...landing, ...waiting.values(), slide];
    const spread = slides.reduce(withSlide, stored);
    const picture = spread.kind === 'connected' ? null : drawPreview(spread);
    listener.preview(
      { slide, slides, spread, picture: picture ?? null },
      linkedFoldKey(stepId, linked)
    );
    if (picture === undefined && hold) holdForPreview();
  };

  /** Fold the step's flat fold and read it, for previews to draw from: a capture with nothing to commit. */
  const holdForPreview = () => {
    holding ??= capturing(async (begun, linked) => {
      if (linked.render.mode !== 'folded-flat') return null;
      const { document, choice } = await creasesFor(begun, linked);
      if (choice.status !== 'found') return null;
      const { side, foldCase, rotationDeg } = linked.render;
      const layerOrder = heldLayerOrderOf(linked);
      const face = await faceFor(begun, linked, choice.creases);
      if (leftUnseen(begun)) return null;
      try {
        await begun.pattern.whileAlive(
          patterns.session.flat(
            document,
            choice.creases.foldLineIds,
            face,
            side,
            foldCase,
            undefined,
            layerOrder
          )
        );
      } catch (error) {
        // Not drawn in its order: no preview, and nothing kept for a drag; the verb it ends in keeps it.
        if (error instanceof LayerOrderNotShownError) return null;
        throw error;
      }
      await begun.pattern.whileAlive(patterns.session.flatPicture(rotationDeg));
      heldFor = { key: linkedFoldKey(stepId, linked), document, face };
      return null;
    }).then(() => {
      holding = null;
      // Drawn now, if it can be; never folded for again.
      showPreview(false);
      showTurn(false);
      reportTurnMeasure();
    });
  };

  const endPreview = () => {
    if (previewing === null) return;
    previewing = null;
    listener.preview(null, null);
  };

  const drainOrbit = (): Promise<void> => {
    orbiting ??= (async () => {
      await null;
      try {
        while (nextOrbit && !orbitTimer && !orbitHeld) {
          while (own) await own;
          if (orbitTimer || orbitHeld) break;
          const next = nextOrbit;
          nextOrbit = null;
          if (!next || disposed) break;
          if (next.loadId !== useWorkspaceStore.getState().diagramLoadId) continue;
          const generation = orbitGeneration;
          const stop = new AbortController();
          orbitRun = { orbit: next, stop };
          try {
            await run(
              { verb: 'orbit', camera: next.camera },
              {
                current: () => generation === orbitGeneration && !disposed,
                signal: stop.signal,
                ...(next.turned ? { turned: next.turned } : {}),
              }
            );
          } finally {
            orbitRun = null;
          }
        }
      } finally {
        orbiting = null;
      }
    })();
    return orbiting;
  };
  const dispose = () => {
    disposed = true;
    cancelOrbit();
    waiting.clear();
    heldFor = null;
    endPreview();
    nextTurn = null;
    endTurn();
    dropStepSolutionCursor(stepId);
    unfollow();
    if (start) {
      useWorkspaceStore.getState().stopDiagramCapture(stepId);
      // The rest goes once this capture has settled.
      patterns.session.dispose();
    } else patterns.close();
  };

  return {
    run,

    editLayerOrder,

    orbit(camera, stored, turned) {
      cancelOrbit();
      if (!stored || sameCamera(camera, stored) || disposed) return;
      nextOrbit = {
        camera,
        loadId: useWorkspaceStore.getState().diagramLoadId,
        ...(turned ? { turned } : {}),
      };
      restOrbit();
    },

    pressOrbit(active) {
      orbitHeld = active;
      if (!active) {
        restOrbit();
        return;
      }
      if (orbitTimer) clearTimeout(orbitTimer);
      orbitTimer = null;
      if (!orbitRun) return;
      // The capture running is stopped, and nothing it finishes is committed; its camera, which the
      // view still shows, waits for the release, unless a newer one came.
      orbitGeneration++;
      nextOrbit ??= orbitRun.orbit;
      orbitRun.stop.abort();
    },

    wantsSave,

    simulate(save) {
      // One save at a time, the newest waiting: a save that came after the
      // one being committed is what the view shows, so it must not be refused
      // as busy and lose to it.
      const landing = new Promise<DiagramCaptureOutcome | null>((landed) =>
        waitToSave({ save, landed })
      );
      simulating ??= (async () => {
        // Held before the first save is looked at, so one whose capture is
        // already in cannot finish — and let `simulating` go — before it is set.
        await null;
        while (nextSave) {
          const { save: taken, landed } = nextSave;
          nextSave = null;
          const committing = commitSave(taken);
          landed(committing);
          // One that threw is its asker's to hear of; the newest waiting is committed all the same.
          await committing.catch(() => undefined);
        }
        if (landingSaves.get(stepId) === simulating) landingSaves.delete(stepId);
        simulating = null;
      })();
      landingSaves.set(stepId, simulating);
      return landing;
    },

    previewSpread(slide) {
      if (disposed) return;
      previewing = slide;
      previews += 1;
      showPreview(true);
    },

    commitSpread() {
      if (previewing === null || disposed) return Promise.resolve();
      waiting.set(previewing.slider, previewing);
      const asked = previews;
      spreading ??= (async () => {
        await null;
        try {
          for (;;) {
            // Its own capture first — a fold a preview asked for, a verb — rather than refused as busy.
            while (own) await own;
            // Read after the wait: an undo, a new document, a lost engine or
            // the detail closing takes back the values that were waiting.
            const next = waiting.entries().next();
            if (next.done || disposed) break;
            const [slider, slide] = next.value;
            waiting.delete(slider);
            committing = { slide, revision: stepRevision(stepId) };
            try {
              await run(slideRequest(slide));
            } finally {
              committing = null;
            }
            // Redrawn on the spread it landed in, under a slider still held.
            if (previewing !== null) showPreview(false);
          }
        } finally {
          spreading = null;
        }
      })();
      return spreading.then(() => {
        if (previews === asked) endPreview();
      });
    },

    previewTurn(degrees) {
      if (disposed) return;
      turning = degrees;
      turnPreviews += 1;
      showTurn(true);
    },

    commitTurn(degrees, turnedBy) {
      if (disposed) return Promise.resolve();
      nextTurn = { degrees, ...(turnedBy ? { turnedBy } : {}) };
      const asked = turnPreviews;
      turnCommits ??= (async () => {
        await null;
        try {
          for (;;) {
            // Its own capture first — a fold a preview asked for, a verb — rather than refused as busy.
            while (own) await own;
            // Read after the wait: an undo, a new document, a lost engine or the detail closing drops it.
            const next = nextTurn;
            if (!next || disposed) break;
            nextTurn = null;
            await run(
              { verb: 'rotate-to', degrees: next.degrees },
              next.turnedBy ? { turnedBy: next.turnedBy } : undefined
            );
            // Redrawn from the turn it landed on, under a slider still held.
            if (turning !== null) showTurn(false);
          }
        } finally {
          turnCommits = null;
        }
      })();
      return turnCommits.then(() => {
        if (turnPreviews === asked) endTurn();
      });
    },

    cancelTurn() {
      endTurn();
    },

    async prepareTurnStops() {
      const linked = currentLinkedSource(stepId);
      if (disposed || linked?.render.mode !== 'folded-flat') return;
      if (heldFor?.key === linkedFoldKey(stepId, linked) && patterns.session.heldTurnMeasure()) {
        reportTurnMeasure();
        return;
      }
      holdForPreview();
      await holding;
    },

    async heldFlatFold() {
      // After a capture still landing, rather than refused as busy.
      while (own) await own;
      await stepCaptureOver(stepId);
      const read = await capturing(async (begun, linked): Promise<PaperMap | null> => {
        if (linked.render.mode !== 'folded-flat') return null;
        const { document, choice } = await creasesFor(begun, linked);
        if (choice.status !== 'found') return null;
        const face = await faceFor(begun, linked, choice.creases);
        if (leftUnseen(begun)) return null;
        try {
          await begun.pattern.whileAlive(
            patterns.session.flat(
              document,
              choice.creases.foldLineIds,
              face,
              linked.render.side,
              linked.render.foldCase,
              undefined,
              heldLayerOrderOf(linked)
            )
          );
        } catch (error) {
          // Not held in its order: nothing to read, and the step keeps its picture.
          if (error instanceof LayerOrderNotShownError) return null;
          throw error;
        }
        const scene = await begun.pattern.whileAlive(patterns.session.flatPaperScene());
        heldFor = { key: linkedFoldKey(stepId, linked), document, face };
        reportTurnMeasure();
        return scene ? foldOfScene(scene) : null;
      });
      return read && 'faces' in read ? read : null;
    },

    async foldedOrder(signal) {
      const letGo = () => useWorkspaceStore.getState().stopDiagramCapture(stepId);
      for (;;) {
        // A save the step was just left with first, which a fold would hold up until its view is open again.
        await landingSaves.get(stepId);
        while (busy()) await captureOver();
        if (signal.aborted) return null;
        const moves = historyMoves;
        const revision = stepRevision(stepId);
        signal.addEventListener('abort', letGo);
        const read = await capturing((begun, linked) => readFoldedOrder(begun, linked, signal), {
          reads: true,
        });
        signal.removeEventListener('abort', letGo);
        if (signal.aborted || read === null) return null;
        if ('kind' in read) return read;
        // Asked again where nobody stopped it: an undo ended the fold, or a change of the step did,
        // which ends the fold of a pattern of its own.
        const again =
          (read.status === 'stopped' && historyMoves !== moves) ||
          (read.status === 'discarded' && stepRevision(stepId) !== revision);
        if (!again) return { kind: 'no-order', why: 'unread' };
      }
    },

    async prepareConnected() {
      // Switching from a legacy spread can still be committing its picture, and a capture outside Pose
      // can still be landing the source this view is for. Prepare it after both, instead of losing it as busy.
      while (own) await own;
      await stepCaptureOver(stepId);
      await capturing(async (begun, linked) => {
        if (linked.render.mode !== 'folded-flat') return null;
        const { document, choice } = await creasesFor(begun, linked);
        if (choice.status !== 'found') return null;
        const face = await faceFor(begun, linked, choice.creases);
        if (leftUnseen(begun)) return null;
        try {
          await begun.pattern.whileAlive(
            patterns.session.flat(
              document,
              choice.creases.foldLineIds,
              face,
              linked.render.side,
              linked.render.foldCase,
              undefined,
              heldLayerOrderOf(linked)
            )
          );
        } catch (error) {
          // Keep the saved picture when its order cannot be restored, just as a legacy preview does.
          if (error instanceof LayerOrderNotShownError) return null;
          throw error;
        }
        const view = await begun.pattern.whileAlive(patterns.session.connectedView());
        listener.connected?.(
          view,
          linkedFoldKey(stepId, linked) + ':' + linked.render.side + ':' + linked.render.foldCase
        );
        heldFor = { key: linkedFoldKey(stepId, linked), document, face };
        reportTurnMeasure();
        return null;
      });
    },

    async prepareSpatial() {
      // A capture outside Pose (a Refresh) can still be landing the source this view is for: after it, not as busy.
      if (!own) await stepCaptureOver(stepId);
      await capturing(async (begun, linked) => {
        const { document, choice } = await creasesFor(begun, linked);
        if (choice.status !== 'found') return null;
        const face = await faceFor(begun, linked, choice.creases);
        if (leftUnseen(begun)) return null;
        const held = await begun.pattern.whileAlive(
          patterns.session.spatial(document, choice.creases.foldLineIds, face)
        );
        // A refusal leaves the captured picture to look at; a verb will say why.
        if (held.kind !== 'refused') {
          listener.spatial(
            { model: held.fold.render, aux: held.aux },
            linkedFoldKey(stepId, {
              pattern: linked.pattern,
              scope: linked.scope,
              // The step's own fingerprint while its creases match it (one by
              // an older rule included): the key the live view is looked for by.
              fingerprint: creasesMatch(choice.creases, knownCreasesOf(linked))
                ? linked.fingerprint
                : creasesFingerprint(choice.creases, linked.render),
              layerOrder: linked.layerOrder,
              held: linked.held,
            })
          );
        }
        return null;
      });
    },

    async onOwnPattern(work) {
      for (let retry = true; ; retry = false) {
        while (own) await own;
        const linked = disposed ? null : currentLinkedSource(stepId);
        const from = linked ? patterns.captureFrom(linked) : {};
        const pattern = 'lent' in from ? from.lent() : null;
        if (!pattern) return null;
        try {
          return await work(pattern);
        } catch (error) {
          if (!retry || !(error instanceof CaptureEngineLostError)) throw error;
        }
      }
    },

    historyMoved() {
      historyMoves += 1;
      cancelOrbit();
      // A save still waiting is of the view before the undo.
      waitToSave(null);
      if (start) useWorkspaceStore.getState().stopDiagramCapture(stepId);
      // The slides waiting and the drag shown are of a pose it takes back only
      // if it moves this step, as the slide being committed is (`committing`).
      afterHistoryMoves(stepId, () => {
        if (disposed) return;
        waiting.clear();
        endPreview();
        nextTurn = null;
        endTurn();
        releaseStaleHold();
      });
    },

    documentReplaced() {
      if (ownsPattern(currentLinkedSource(stepId))) return;
      dropPending();
      useWorkspaceStore.getState().stopDiagramCapture(stepId);
      patterns.session.dispose();
      dropLiveViews();
    },

    engineLost() {
      if (ownsPattern(currentLinkedSource(stepId))) return;
      dropPending();
      patterns.session.forget();
      dropLiveViews();
    },

    dispose(options) {
      // Its view is going: a drag held on it lets go, so an orbit waiting can land.
      orbitHeld = false;
      const orbitWaits = options?.flushOrbit === true && (nextOrbit !== null || orbiting !== null);
      if (orbitWaits) {
        if (orbitTimer) clearTimeout(orbitTimer);
        orbitTimer = null;
      }
      leaving = true;
      // Pose left: its simulator's save, asked for as it closed — which is as
      // the open step changes, when this controller goes — still lands.
      if (orbitWaits || simulating || applying) {
        void Promise.all([orbitWaits ? drainOrbit() : null, simulating, applying]).finally(dispose);
      } else dispose();
    },
  };
}

/** The spreads this step's flat fold starts from: the nearest earlier steps', else the defaults (13g). */
function spreadStartsOf(stepId: string) {
  const { diagram } = useWorkspaceStore.getState();
  return diagram ? spreadStartsFor(diagram, stepId) : undefined;
}

/** What this step's fresh flat pose is carried from: the step before it, as the diagram stands. */
function poseCarryOf(stepId: string): PoseCarryLookup {
  const { diagram } = useWorkspaceStore.getState();
  return diagram ? poseCarryFor(diagram, stepId) : { status: 'none', why: 'first' };
}

/** The step's revision: what a capture begun now is guarded by. */
function stepRevision(stepId: string): number | undefined {
  const { diagram } = useWorkspaceStore.getState();
  return diagram ? stepById(diagram, stepId)?.revision : undefined;
}

/**
 * Call `moved` if the undo or redo about to run moves `stepId`, once it has:
 * an open session hears of one before it runs (`endOpenCanvasSessions`), and
 * it may be of another step.
 */
export function afterHistoryMoves(stepId: string, moved: () => void): void {
  const revision = stepRevision(stepId);
  queueMicrotask(() => {
    if (stepRevision(stepId) !== revision) moved();
  });
}

/** Whether a scene drawn in place of this picture ({@link SimulatedSave}) is one to save. */
function replacesPicture(
  stepId: string,
  picture: DiagramScenePicture,
  scene: PaperScene | null
): boolean {
  const { diagram } = useWorkspaceStore.getState();
  if (!scene || !diagram || stepById(diagram, stepId)?.picture !== picture) return false;
  return !showsScene(picture, storableScene(scene));
}

/** Whether a light given the step — null, the diagram's — is another than it has. */
function changesLight(stepId: string, light: PaperLight | null): boolean {
  const { diagram } = useWorkspaceStore.getState();
  const step = diagram ? stepById(diagram, stepId) : null;
  return step !== null && withStepLight(step, light) !== step;
}

/** The step's source, if it is still in the diagram and shows a crease pattern, which this folds. */
function currentLinkedSource(stepId: string): DiagramCpSource | null {
  const { diagram } = useWorkspaceStore.getState();
  const step = diagram ? stepById(diagram, stepId) : null;
  return step && !step.unknown && step.source?.kind === 'cp' ? step.source : null;
}

/** Whether the step is shown folded flat in a layer order its record keeps, as this build reads it (H9). */
function isConstrainedFlat(stepId: string): boolean {
  const linked = currentLinkedSource(stepId);
  return linked?.render.mode === 'folded-flat' && stepLayerOrderOf(linked.layerOrder) !== null;
}

/**
 * Whether a step's picture is not of its pattern as it is now, or not in the
 * diagram's light: what Pose again is for (D19). Unknown — the sheet index
 * not ready — is not out of date: a capture would find out no more.
 */
function needsRecapture(stepId: string, linked: DiagramCpSource): boolean {
  const { diagram } = useWorkspaceStore.getState();
  const step = diagram ? stepById(diagram, stepId) : null;
  if (!diagram || !step) return false;
  const status = patternStatusNow(linked, diagram);
  return status === 'stale' || (status === 'current' && lightingChanged(step, diagram.style));
}

/** How a step's picture stands against its pattern: its own, or Edit's as it is now. */
function patternStatusNow(linked: DiagramCpSource, diagram: DiagramDocument): DiagramLinkStatus {
  if (ownsPattern(linked)) return ownedPatternStatus(linked, diagram.assets);
  const { document, sheets, heldSpots } = editLinkContextNow(store);
  return linkStatus(linked, document, sheets, heldSpots);
}

/**
 * The step's source after a pose: the same scope — or its sheet where it moved
 * to — its creases fingerprinted as the new render shows them. A pose of a
 * step that keeps a fingerprint by an older rule (`rc1:` or `cs1:`) keeps it
 * while its creases still match it and the render takes it over the same
 * lines: a turn is not a new picture, and its annotations carry. Show as,
 * Refresh and Relink write the drawing's (`rc2:`). Its held face is the one it had: a pose
 * folds from it (`stepOwnHold`), and only a capture moves it.
 */
function linkedSource(
  previous: DiagramCpSource,
  creases: StepCreases,
  document: OristudioCpDocumentSnapshot,
  render: DiagramCpSource['render'],
  shown?: FlatFoldState['layerOrder']
): DiagramCpSource {
  const sameLines =
    (previous.render.mode === 'crease-pattern') === (render.mode === 'crease-pattern');
  const keep =
    fingerprintRule(previous.fingerprint) !== 'drawing' &&
    sameLines &&
    creasesMatch(creases, knownCreasesOf(previous));
  const layerOrder = layerOrderAfterPose(previous, render, shown);
  // The pose is drawn from the sheet as it is now, its aux lines included.
  const drawnFingerprint = drawnLinesFingerprint(creases, render);
  const stored = storedCpSource({
    kind: 'cp',
    ...(previous.pattern !== undefined ? { pattern: previous.pattern } : {}),
    scope: followedScope(previous.scope, creases),
    fingerprint: keep ? previous.fingerprint : creasesFingerprint(creases, render),
    ...(drawnFingerprint ? { drawnFingerprint } : {}),
    thumbnail: creasesThumbnail(document, creases),
    render,
    ...(layerOrder !== undefined ? { layerOrder } : {}),
    ...(previous.held !== undefined ? { held: previous.held } : {}),
  });
  if (!stored) throw new Error('The pose made a link the file cannot read');
  return stored;
}

/**
 * The step's layer order record after a pose (H7): the record of the order
 * a flat pose drew; for a pose in 3D, kept, waiting for its creases to fold
 * flat again (D13); for any other way of showing it, as it was. A pose never
 * drops it — Reset Pose included.
 */
function layerOrderAfterPose(
  previous: DiagramCpSource,
  render: DiagramCpSource['render'],
  shown: FlatFoldState['layerOrder'] | undefined
): string | undefined {
  if (shown) return shown.order.json;
  const kept = stepLayerOrderOf(previous.layerOrder);
  if (!kept) return previous.layerOrder;
  return render.mode === 'folded-3d' ? routed3dLayerOrder(kept).json : kept.json;
}

/** The step's layer order, for its held flat fold to be drawn in: its record and the host engine; null for none. */
function heldLayerOrderOf(linked: DiagramCpSource): HeldLayerOrder | null {
  const order = stepLayerOrderOf(linked.layerOrder);
  return order ? { order, resolve: layerOrderResolver() } : null;
}

/** What a pose left the step's record needing, when that is new: it came to need a look, or for another reason. */
function newAttention(before: DiagramCpSource, after: DiagramCpSource): LayerOrderAttention | null {
  const was = layerOrderSummaryOf(before)?.attention ?? null;
  const is = layerOrderSummaryOf(after)?.attention ?? null;
  return is && !sameAttention(was, is) ? is : null;
}

/**
 * A pose whose fold was not drawn in the step's layer order: kept back
 * (D10), the step keeps its picture and its record is flagged, one undo step
 * named `label`, the verb's own; the host engine not there, or a Stop, keeps
 * nothing at all.
 */
function keepLayerOrder(
  begun: StepCaptureStart,
  error: LayerOrderNotShownError,
  label: string
): DiagramCaptureOutcome {
  const { why } = error;
  if (!why) return { status: 'stopped' };
  if (why.kind === 'lost') return { status: 'layer-order-lost', offline: why.cause === 'load' };
  const committed = useWorkspaceStore
    .getState()
    .commitDiagramLayerOrder(begun, why.layerOrder.json, label);
  if (!committed) return { status: 'discarded' };
  if (committed.changed) trackStepLayerOrderAttention(why.attention);
  return { status: 'needs-attention', attention: why.attention, changed: committed.changed };
}

export function sameCamera(a: FoldedFigureCamera, b: FoldedFigureCamera): boolean {
  const close = (x: number, y: number) => Math.abs(x - y) < 1e-6;
  if (!close(a.yaw, b.yaw) || !close(a.pitch, b.pitch) || !close(a.zoom, b.zoom)) return false;
  if (!a.orient || !b.orient) return !a.orient && !b.orient;
  return a.orient.every((value, index) => close(value, b.orient![index]!));
}
