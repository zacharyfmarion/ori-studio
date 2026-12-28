import { hasConnectedDrawing } from '../../layer-spread/connectedScene';
import { rasterSpreadScene } from '../../layer-spread/settledSpreadPicture';
/**
 * A linked Diagram step's capture, run against the store (D4): choose the
 * step's creases from the crease pattern as it stands, fold them if its
 * render folds — a visible, stoppable run in the fold-run registry, so the
 * global "Folding…" toast and Stop reach it from any workspace — and commit
 * the picture to the step by id, as one undo step.
 *
 * A capture outlives nothing it was not meant for: its result is dropped when
 * the diagram was replaced while it ran, the step is gone, or the step's
 * source changed under it (its `revision`). Opening a diagram never captures.
 */
import {
  captureStep,
  type CaptureLayerOrder,
  type CapturedPicture,
  type CaptureStepRequest,
  type CpCaptureRuntime,
  type ViewRefused,
} from '../../diagram/capture/captureFolded';
import type { KnownCreases } from '../../diagram/capture/captureCreases';
import type { CarriedFlatPose, PoseCarrySource } from '../../diagram/capture/poseCarry';
import {
  layerOrderSummaryOf,
  type CaptureLayerOrderResolve,
} from '../../diagram/capture/captureLayerOrder';
import type { PatternEngine } from '../../diagram/capture/ownedPatternSession';
import type { DiagramPattern } from '../../diagram/capture/patternSource';
import { redrawnInFoldedOrder } from '../../diagram/capture/simulatedShape';
import type { StepHoldRequest } from '../../diagram/capture/stepHold';
import { dropStepSolutionCursor } from '../../diagram/capture/stepSolutionCursor';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_LAYER_SPREAD,
  isLockedStep,
  ownsPattern,
  setFoldStepPicture,
  setLinkedLayerOrder,
  setLinkedPicture,
  setStepLight,
  spreadFailedOf,
  spreadStartsFor,
  type DiagramCpRender,
  type DiagramCpScope,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramLayerSpread,
  type DiagramPicture,
  type DiagramPosedSource,
  type DiagramStep,
  type DiagramStyle,
  type KnownDiagramAnnotation,
  type DiagramPictureAsset,
  stepById,
} from '../../diagram/document/diagramDocument';
import { diagramScenePaintStyle, diagramStyleKey } from '../../diagram/pictures/diagramPaperStyle';
import { sceneMeasure } from '../../diagram/pictures/paintDiagramStep';
import { digest } from '../../diagram/pictures/pictureKey';
import { stepDiagramStyle } from '../../diagram/pictures/stepDiagramStyle';
import type { PaperLight } from '../../lib/paper/paperStyle';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpFold3dRefusal } from '../../engine/oristudioCpTypes';
import type { FoldDocument } from '../../engine/types';
import {
  resolveLayerOrder,
  type LayerOrderResolveBatch,
} from '../../layer-order/host/hostEngineGateway';
import { sameLayerOrderAttention } from '../../layer-order/host/layerOrderResolution';
import type { AppliedHold } from '../../lib/layerOrder/layerOrderFold';
import type { LayerOrderAttention } from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderApplied } from '../../lib/layerOrder/layerOrderRequest';
import type { PaperFrame } from '../../lib/layerOrder/paperFrame';
import { paperPngSize, paperSvgToPng } from '../../lib/paper/paperPng';
import type { PaperPage } from '../../lib/paper/paperPage';
import { pageMarginPt, pagePtPerPx, paperSceneToSvg } from '../../lib/paper/paperSvg';
import type { ProjectDocumentCommit } from './projectDocumentHistory';
import { landSeededFrame, type LandedFirstFrame } from '../../diagram/zoom/zoomFrames';
import { editPattern, stepPattern } from './diagramPatternSources';
import { trackSeeded } from './diagramZoom';
import { stopFoldRun, type FoldRunControls, type FoldRunOptions } from './foldRuns';
import { isFoldCancellation, oristudioCpError } from './oristudioCpRuntime';
import type { WorkspaceState } from './types';
import { bytesToBase64 } from '../../lib/base64';

/** Which pattern a capture is taken from. */
export interface DiagramCapturePattern {
  /**
   * The step's own, the diagram's asset by this name; absent, the one open in
   * Edit. So that nothing draws Edit's pattern over a step's own by leaving
   * this out, a step that owns its pattern is then refused (`own-pattern`).
   */
  pattern?: string;
  /** Link Pattern…: the step is given Edit's pattern, whatever it had. */
  linksEdit?: true;
  /** The engine a step's own pattern is folded on, Refresh all's for its whole run; absent, one of the capture's own. */
  engine?: PatternEngine;
}

/** A step's own pattern as whoever asks keeps it open (Pose, between its verbs): theirs to close. */
export interface LentCapturePattern {
  pattern: string;
  linksEdit?: undefined;
  /** Asked for only once the capture can begin; null when the file has no such pattern. */
  lent: () => DiagramPattern | null;
}

export interface DiagramCaptureRequest extends DiagramCapturePattern {
  scope: DiagramCpScope;
  /**
   * What the step remembers of its creases (`knownCreasesOf` its source), so a
   * sheet that moved is still found; absent for a link made now.
   */
  known?: KnownCreases | null;
  render: DiagramCpRender;
  /** Which run it is in the fold-run registry: a Pose or a link, or a Refresh. */
  kind: 'diagram-capture' | 'diagram-refresh';
  /** The undo step's name. */
  label: string;
  /**
   * An undo entry to fold this capture into, when it is still the newest:
   * the one entry of a run over several steps (`diagram/capture/stepsRun.ts`).
   * Anything recorded since starts an entry of its own rather than being
   * merged into.
   */
  joinEntry?: object;
  /** Whether what it captures is still wanted as it lands, or is dropped: a run's, ended while it was part way. */
  current?: () => boolean;
  /**
   * A light the capture gives the step, drawn in and committed with its
   * picture as one undo step ({@link StepCaptureStart.light}): null for the
   * diagram's. Absent, the step's own as it is.
   */
  light?: PaperLight | null;
  /**
   * Its render has another step's view and layer spread: a view given to
   * several steps (`diagram/capture/applyViewToSteps.ts`), taken only on a step
   * that folds as it did, and without a spread its 3D fold has no layers for.
   */
  viewApplied?: true;
  /**
   * With `viewApplied`, the poses the step remembers for its other ways of
   * showing: its flat one's layer order finishes a simulation drawn in the
   * order of the finished fold (`stepFoldedOrder.ts`).
   */
  remembered?: DiagramCpSource['remembered'];
  /**
   * The step's layer order record (`DiagramCpSource.layerOrder`), carried on
   * the source the capture makes and drawn when it folds flat (layer order
   * H7). Absent for a link, which starts without one.
   */
  layerOrder?: string;
  /**
   * The host engine's batch a Refresh all restores every step's record on,
   * so the run spawns one worker; absent, a capture spawns its own.
   */
  layerOrders?: LayerOrderResolveBatch;
  /**
   * An order the Layer order dialog applied to the step, folded as it is,
   * with the paper frame its record was made in; it takes `layerOrder`'s
   * place (`stepLayerOrderActions.ts`). `held`: where the dialog's Hold still
   * pin moved the step's hold, a spot in the crease pattern's coordinates,
   * and the face the dialog held there — the order is folded from that face
   * under the spot, kept as it was on screen, or not at all.
   */
  layerOrderApplied?: { applied: LayerOrderApplied; frame: PaperFrame; held?: AppliedHold };
  /**
   * For a step starting its flat pose afresh, the step before's page
   * (`poseCarryFor`): folded flat, it takes the pose that keeps the paper
   * where that step showed it (`captureStep`).
   */
  carry?: PoseCarrySource | null;
  /**
   * The face its fold holds still (`diagram/capture/stepHold.ts`): a link
   * made now records its sheet's, a Refresh brings the step to it, the
   * dialog's Apply keeps the step's own — or, after its pin moved, records
   * the face picked for the step alone. Told against the sheets' spots as
   * the store holds them when it runs.
   */
  hold: StepHoldRequest;
}

/**
 * A capture asked spread by Default whose layers could not be spread, so the
 * fold is drawn unspread, its spread kept to say so: `new` where the step's
 * picture before was spread or of something else — said, once — and `again`
 * where its layers could not be spread before either, which says nothing new.
 */
export type SpreadFailure = 'new' | 'again';

export type DiagramCaptureOutcome =
  | {
      status: 'captured';
      /** False when the capture changed nothing, and no undo step was recorded. */
      changed: boolean;
      /** The render as captured: the folder the creases need may not be the one asked for. */
      render: DiagramCpRender;
      /** How the carry went, when one was asked and the step folded flat. */
      carried?: CarriedFlatPose;
      /** The fold found no layer order; the picture is its transparent development. */
      noLayerOrder: boolean;
      /** Asked spread by Default, its layers could not be spread ({@link SpreadFailure}); absent when they were, or not asked. */
      spreadFailed?: SpreadFailure;
      /** Too detailed to keep as vector; kept as a bitmap. */
      tooDetailed: boolean;
      /**
       * The summary this capture stored on the step's layer order record,
       * when it changed it to one that needs a look — some constraints left
       * out, or creases that now fold in 3D (D10, D13); absent or null when
       * the stored summary is as it was, or needs nothing.
       */
      flagged?: LayerOrderAttention | null;
    }
  /**
   * The step's layer order could not be drawn (D10): it keeps its picture,
   * and its record is flagged with `attention`; `changed` is false when it
   * was flagged so already.
   */
  | { status: 'needs-attention'; attention: LayerOrderAttention; changed: boolean }
  /**
   * The Layer order dialog's order, which the kernel cannot draw (D3):
   * nothing was written. `unheld`: the face its pin picked, which the kernel
   * could not hold the step's creases by.
   */
  | { status: 'order-refused'; unheld?: true }
  /**
   * A Refresh that would move the step to the face its sheet holds now, and
   * could keep the order it shows there only with no record of it
   * (`captureHold.ts`): nothing was written, and the step stays out of date.
   */
  | { status: 'order-not-kept' }
  /**
   * The host engine was not there to restore the step's record: nothing was
   * checked and nothing written. `offline` when the browser did not load it.
   */
  | { status: 'layer-order-lost'; offline: boolean }
  | { status: 'no-pattern' }
  | { status: 'missing' }
  | { status: 'unknown' }
  | { status: 'refused'; refusal: OristudioCpFold3dRefusal }
  /** Shown as Simulated above 0%: captured only in Pose (D19). */
  | { status: 'needs-pose' }
  /** Shown as Simulated, and the region has no model to simulate. */
  | { status: 'unavailable' }
  | { status: 'stopped' }
  | { status: 'discarded' }
  /** Another step's view, which the step cannot take as it is shown now (Copy view from's Apply). */
  | ViewRefused
  | { status: 'busy' }
  | { status: 'read-only' }
  /** The step owns its pattern, and the capture asked for Edit's: nothing was written. */
  | { status: 'own-pattern' }
  /**
   * The engine's envelope, kept whole: its `code` is what `humanizeError`
   * words for the reader, and its `message` is often a Rust value.
   */
  | { status: 'failed'; code: string; message: string };

/** One capture in flight, by step: what a card shows progress and a Stop for. */
export interface DiagramCaptureRun {
  /** The fold run a Stop names; null while the creases are being chosen, or for a picture with no fold. */
  runId: number | null;
  /** A discrete pose change is preparing its replacement picture. Live gesture captures do not block Pose. */
  blocksPose?: true;
}

/** A run over several steps' pictures (`diagram/capture/stepsRun.ts`): what its progress and its Stop are shown from. */
export interface DiagramStepsRun {
  /** A Refresh, of all the out-of-date steps or the selected ones; or a view given to the selected steps (Copy view from). */
  kind: 'refresh' | 'view';
  /** How many steps it captures again; 0 while it has none to: a view worked out, or given by turning pictures as they are. */
  total: number;
  /** How many of those it is done with. */
  done: number;
}

/** The store as a capture uses it. */
export interface DiagramCaptureStore {
  get: () => WorkspaceState;
  set: (partial: Partial<WorkspaceState>) => void;
  /** For a fold of a step's own pattern to end with its step ({@link runStepFold}); without it, it runs to its end. */
  subscribe?: (listener: () => void) => () => void;
}

/**
 * The box a picture too detailed to keep as vector is drawn in, and how
 * finely (D2): a bitmap, at 300 dpi, of an 80 mm picture.
 */
export const CAPTURE_RASTER_BOX_MM = 80;
const CAPTURE_RASTER_DPI = 300;

/** What a step's capture was started against: the diagram, and the step's source. */
export interface StepCaptureGuard {
  stepId: string;
  loadId: number;
  revision: number;
  /** Transient view edits can be superseded before they reach the document. */
  current?: () => boolean;
}

/** A step's capture, begun: what it captures from, and the guard its commit checks. */
export interface StepCaptureStart {
  guard: StepCaptureGuard;
  /** The pattern it is drawn from, as it was when the capture began. */
  pattern: DiagramPattern;
  /** The style it is drawn in: the diagram's, in the step's own light, or in {@link light}. */
  style: DiagramStyle;
  /**
   * A light the capture gives the step, committed with its picture as one
   * undo step (`implementation-plans/diagram-step-light.md`, D7): null to
   * follow the diagram's again. Absent, the step's light stays as it is.
   */
  light?: PaperLight | null;
}

/**
 * Begin a capture of a step from the pattern `from` names, Edit's unless it
 * says otherwise: mark it capturing (the card's progress row), or say why it
 * cannot be — a read-only diagram, Edit's pattern asked for a step that owns
 * its own, no pattern open or none by that name, a step that is not there or
 * not this build's, or one already capturing. End it with
 * {@link endStepCapture}, whatever happens, and close its pattern, unless it
 * was lent. `reads` is for a capture that commits nothing, which a read-only
 * diagram does not refuse.
 */
export function beginStepCapture(
  store: DiagramCaptureStore,
  stepId: string,
  blocksPose = false,
  light?: PaperLight | null,
  from: DiagramCapturePattern | LentCapturePattern = {},
  reads = false
):
  | StepCaptureStart
  | Extract<
      DiagramCaptureOutcome,
      { status: 'read-only' | 'own-pattern' | 'no-pattern' | 'missing' | 'discarded' | 'busy' }
    > {
  const state = store.get();
  if (state.diagramReadOnly && !reads) return { status: 'read-only' };
  if (Object.hasOwn(state.diagramCaptures, stepId)) return { status: 'busy' };
  const step = state.diagram ? stepById(state.diagram, stepId) : null;
  if (from.pattern === undefined && !from.linksEdit && ownsPattern(step?.source))
    return { status: 'own-pattern' };
  const pattern =
    from.pattern === undefined
      ? editPattern(store)
      : 'lent' in from
        ? from.lent()
        : stepPattern(store, from.pattern, from.engine);
  if (!pattern) return { status: from.pattern === undefined ? 'no-pattern' : 'missing' };
  const run = beginCaptureRun(store, stepId, blocksPose, light, reads);
  if ('status' in run) return run;
  return { ...run, pattern };
}

/** A capture begun from any source: the guard its commit checks, the style it is drawn in, and a light it gives the step. */
export type CaptureRunStart = Pick<StepCaptureStart, 'guard' | 'style' | 'light'>;

/**
 * Begin a capture of a step from whatever it shows — a crease pattern
 * ({@link beginStepCapture}) or a Fold step — marking it capturing, or say
 * why it cannot be: a read-only diagram, a step not there or not this
 * build's, or one already capturing. End it with {@link endStepCapture}.
 */
export function beginCaptureRun(
  store: DiagramCaptureStore,
  stepId: string,
  blocksPose = false,
  light?: PaperLight | null,
  reads = false
):
  CaptureRunStart | Extract<DiagramCaptureOutcome, { status: 'read-only' | 'discarded' | 'busy' }> {
  const state = store.get();
  if (state.diagramReadOnly && !reads) return { status: 'read-only' };
  if (Object.hasOwn(state.diagramCaptures, stepId)) return { status: 'busy' };
  const step = state.diagram ? stepById(state.diagram, stepId) : null;
  if (!step || isLockedStep(step)) return { status: 'discarded' };
  setRun(store, stepId, { runId: null, ...(blocksPose ? { blocksPose: true } : {}) });
  const diagramStyle = state.diagram?.style ?? DEFAULT_DIAGRAM_STYLE;
  return {
    guard: { stepId, loadId: state.diagramLoadId, revision: step.revision },
    // In the step's own light when it has one (D5), or in the one it is being given (D7):
    // what its picture's key is compared with.
    style:
      light === undefined
        ? stepDiagramStyle(diagramStyle, step)
        : stepDiagramStyle(diagramStyle, light === null ? {} : { light }),
    ...(light !== undefined ? { light } : {}),
  };
}

export function endStepCapture(store: DiagramCaptureStore, stepId: string): void {
  clearRun(store, stepId);
}

/** The step a capture was begun for; null once it is gone, its source changed, or the diagram was replaced. */
function capturedStep(store: DiagramCaptureStore, guard: StepCaptureGuard): DiagramStep | null {
  const now = store.get();
  const step = now.diagram ? stepById(now.diagram, guard.stepId) : null;
  return now.diagramLoadId === guard.loadId && step?.revision === guard.revision ? step : null;
}

/** Stop a fold once the step it is for is gone ({@link capturedStep}), until the call this returns. */
function stopWithStep(
  store: DiagramCaptureStore,
  guard: StepCaptureGuard,
  runId: number
): () => void {
  const check = () => {
    if (capturedStep(store, guard)) return;
    unsubscribe();
    stopFoldRun(store, runId);
  };
  const unsubscribe = store.subscribe?.(check) ?? (() => undefined);
  check();
  return unsubscribe;
}

/**
 * Run kernel work for a step's capture as a fold run: visible in the global
 * "Folding…" toast, stoppable there and from the step's card, and abandoned if
 * the engine is lost, since a call on a dead worker never settles (D4). The
 * run's stop signal reaches `work` too, for what it runs outside the kernel
 * (a Layer order resolve or step), and its `controls` say when a Stop can
 * reach it (`foldRuns.ts`; `options.stoppable` for work that starts outside
 * the kernel, which a Stop always reaches by terminating its worker). A fold
 * of a step's own pattern, which has an engine and no time limit, stops when
 * the step it is for is gone.
 */
export function runStepFold<T>(
  store: DiagramCaptureStore,
  start: StepCaptureStart,
  kind: DiagramCaptureRequest['kind'],
  work: (runtime: CpCaptureRuntime, stop: AbortSignal, controls: FoldRunControls) => Promise<T>,
  options?: FoldRunOptions
): Promise<T> {
  const { stepId } = start.guard;
  return start.pattern.runFold(
    kind,
    (runtime, stop, controls, runId) => {
      const capture = store.get().diagramCaptures[stepId];
      if (capture) setRun(store, stepId, { ...capture, runId });
      const folding = work(runtime, stop, controls);
      if (start.pattern.id === null) return folding;
      return folding.finally(stopWithStep(store, start.guard, runId));
    },
    options
  );
}

/**
 * Commit a captured picture to its step as one undo step — unless the diagram
 * was replaced, or the step is gone or its source changed, since the capture
 * began. Null when it was dropped; otherwise whether anything changed,
 * whether the picture is kept as a bitmap, and whether its layers could not
 * be spread ({@link SpreadFailure}), against the picture it had.
 */
export async function commitStepCapture(
  store: DiagramCaptureStore,
  commit: DiagramCommit,
  start: CaptureRunStart,
  captured: StepCaptured,
  label: string,
  joinEntry?: object
): Promise<{
  changed: boolean;
  tooDetailed: boolean;
  spreadFailed?: SpreadFailure;
  replaced?: number;
} | null> {
  if (start.guard.current?.() === false) return null;
  const kept = await keptPicture(captured.picture, captured.source.render, start.style);
  const now = store.get();
  const { stepId } = start.guard;
  const current = capturedStep(store, start.guard);
  if (start.guard.current?.() === false || !current) return null;
  const join = joinEntry !== undefined && now.diagramHistory.past.at(-1) === joinEntry;
  // A step enlarged before it had a picture lands its frame on its first, or starts whole if that shows another
  // picture type than its run, in the same undo step (Revision 2; review fix 3).
  let landed = null as LandedFirstFrame | null;
  let replaced = 0;
  const next = commit(
    label,
    (diagram) => {
      // A light the capture was drawn in lands with its picture (D7).
      const lit = start.light === undefined ? diagram : setStepLight(diagram, stepId, start.light);
      let pictured: DiagramDocument;
      if (captured.source.kind === 'fold-step') {
        // A Fold step's marks follow its source (plan D17), as a References card's do.
        const set = setFoldStepPicture(lit, stepId, {
          source: captured.source,
          marks: captured.marks ?? [],
          ...kept,
        });
        pictured = set.document;
        replaced = set.replaced;
      } else {
        pictured = setLinkedPicture(lit, stepId, { source: captured.source, ...kept });
      }
      landed = landSeededFrame(diagram, pictured, stepId);
      return landed.document;
    },
    join
  );
  if (next && landed) trackSeeded(next, stepId, landed);
  const spreadFailed = spreadFailure(kept.picture, current.picture);
  // How many edited marks a Fold step's own replaced, said only when any were; layers not spread, likewise.
  return {
    changed: next !== null,
    tooDetailed: kept.asset !== undefined,
    ...(spreadFailed ? { spreadFailed } : {}),
    ...(next && replaced > 0 ? { replaced } : {}),
  };
}

/** Whether `now` is unspread because its layers could not be spread, and `was`, the picture it replaces, was not. */
export function spreadFailure(
  now: DiagramPicture,
  was: DiagramPicture | null
): SpreadFailure | null {
  if (!spreadFailedOf(now)) return null;
  return spreadFailedOf(was) ? 'again' : 'new';
}

/**
 * Commit a step's layer order record, flagged, as one undo step, its picture
 * kept (layer order D10): what a capture that could not draw the record's
 * order leaves. Under the capture's guard, as {@link commitStepCapture} is;
 * null when it was dropped.
 */
export function commitStepLayerOrder(
  store: DiagramCaptureStore,
  commit: DiagramCommit,
  start: CaptureRunStart,
  layerOrder: string,
  label: string,
  joinEntry?: object
): { changed: boolean } | null {
  const now = store.get();
  const { stepId } = start.guard;
  if (start.guard.current?.() === false || !capturedStep(store, start.guard)) return null;
  const join = joinEntry !== undefined && now.diagramHistory.past.at(-1) === joinEntry;
  const next = commit(label, (diagram) => setLinkedLayerOrder(diagram, stepId, layerOrder), join);
  return { changed: next !== null };
}

/** The summary a step's layer order record stores now; null for none, or a record that needs nothing. */
function storedAttentionOf(store: DiagramCaptureStore, stepId: string): LayerOrderAttention | null {
  const { diagram } = store.get();
  const source = diagram ? stepById(diagram, stepId)?.source : null;
  return source?.kind === 'cp' ? (layerOrderSummaryOf(source)?.attention ?? null) : null;
}

/** Whether two summaries say the same: the same reason, for as many constraints (shared with Edit's figures). */
export const sameAttention = sameLayerOrderAttention;

/** The style a step's picture is drawn in, and the spread a flat fold that starts with it takes. */
export interface PictureLook {
  readonly style: DiagramStyle;
  readonly spreadStart: DiagramLayerSpread;
}

/** What a capture reads of the pattern it is taken from. */
export type CapturedPattern = Pick<
  DiagramPattern,
  'id' | 'document' | 'sheetPaper' | 'simulateFlat' | 'simulateShape' | 'heldSpots' | 'givenOrder'
>;

/**
 * What a capture is asked of a step's pattern: the one place it is put
 * together, so that a step linked, refreshed and drawn cannot differ in it.
 */
export function captureStepRequest(
  pattern: CapturedPattern,
  sheets: CpSheetIndex | null,
  { style, spreadStart }: PictureLook,
  request: Omit<DiagramCaptureRequest, 'kind' | 'label'>,
  stop?: AbortSignal
): CaptureStepRequest {
  return {
    document: pattern.document,
    ...(pattern.id === null ? {} : { pattern: pattern.id }),
    sheets,
    scope: request.scope,
    known: request.known ?? null,
    render: request.render,
    ...(request.viewApplied ? { viewApplied: true, remembered: request.remembered } : {}),
    style,
    simulateFlat: pattern.simulateFlat,
    simulateShape: pattern.simulateShape,
    sheetPaper: pattern.sheetPaper,
    spreadStart,
    hold: request.hold,
    // Asked for here, once the sheets are in: a spot picked meanwhile is the one held.
    heldSpots: pattern.heldSpots(),
    // A flat fold moved to another face keeps its order with a record the engine makes of it.
    reheld: { resolve: layerOrderResolver(request.layerOrders), ...(stop ? { stop } : {}) },
    ...captureLayerOrderOf(request, stop),
    ...(request.carry ? { carry: request.carry } : {}),
    // Creases a 3D Send to Edit landed fold in the order Fold sent, as Edit's figure of them does.
    givenOrder: pattern.givenOrder(),
  };
}

/** The layer order a capture asks `captureStep` to draw: one the dialog applied, the step's record, or none. */
function captureLayerOrderOf(
  request: Pick<DiagramCaptureRequest, 'layerOrder' | 'layerOrders' | 'layerOrderApplied'>,
  stop: AbortSignal | undefined
): { layerOrder?: CaptureLayerOrder } {
  if (request.layerOrderApplied)
    return { layerOrder: { kind: 'applied', ...request.layerOrderApplied } };
  if (request.layerOrder === undefined) return {};
  return {
    layerOrder: {
      kind: 'record',
      json: request.layerOrder,
      resolve: layerOrderResolver(request.layerOrders),
      ...(stop ? { stop } : {}),
    },
  };
}

/**
 * The host engine as a capture asks it (`captureLayerOrder.ts`): a resolve on
 * Refresh all's batch, which keeps one worker across its steps, or on a
 * worker of its own, spawned for it and ended when it answers. Neither loads
 * a line of the engine until a step's record is resolved.
 */
export function layerOrderResolver(batch?: LayerOrderResolveBatch): CaptureLayerOrderResolve {
  return (source, record, stop) =>
    batch
      ? batch.resolve(source, record, undefined, stop ? { signal: stop } : {})
      : resolveLayerOrder(source, record, undefined, stop ? { signal: stop } : {});
}

/** What a capture commits: the step's new source and picture, and for a Fold step the marks its fold brings. */
export interface StepCaptured {
  source: DiagramPosedSource;
  picture: CapturedPicture;
  /** A Fold step's line and arrow, tagged as its source's (`setFoldStepPicture`). */
  marks?: readonly KnownDiagramAnnotation[];
}

/** A capture that threw: stopped by the user, or failed. */
export function captureFailure(
  error: unknown
): Extract<DiagramCaptureOutcome, { status: 'stopped' | 'failed' }> {
  if (isFoldCancellation(error)) return { status: 'stopped' };
  const { code, message } = oristudioCpError(error);
  return { status: 'failed', code, message };
}

/**
 * A step's capture that threw ({@link captureFailure}), or was dropped: the
 * fold of a step's own pattern ends with its step, where nobody pressed Stop.
 */
export function stepCaptureFailure(
  store: DiagramCaptureStore,
  start: StepCaptureStart,
  error: unknown
): Extract<DiagramCaptureOutcome, { status: 'stopped' | 'failed' | 'discarded' }> {
  const failure = captureFailure(error);
  return failure.status === 'stopped' &&
    start.pattern.id !== null &&
    !capturedStep(store, start.guard)
    ? { status: 'discarded' }
    : failure;
}

/** The slice's commit: one undo step, the project dirty, nothing for an edit that changes nothing. */
export type DiagramCommit = ProjectDocumentCommit<WorkspaceState, DiagramDocument>;

/**
 * Whether a capture folds the step's creases: all but one of the crease
 * pattern, or of a simulation, which folds them only to be drawn in the order
 * of the finished fold. One that folds nothing never asks for the step's layer
 * order either.
 */
export function foldsCreases({
  render,
  viewApplied,
}: Pick<DiagramCaptureRequest, 'render' | 'viewApplied'>): boolean {
  if (render.mode === 'simulated') return viewApplied === true && redrawnInFoldedOrder(render);
  return render.mode !== 'crease-pattern';
}

/** Capture a step's picture from its pattern as it stands, and commit it. */
export async function runDiagramCapture(
  store: DiagramCaptureStore,
  commit: DiagramCommit,
  stepId: string,
  request: DiagramCaptureRequest
): Promise<DiagramCaptureOutcome> {
  const start = beginStepCapture(store, stepId, false, request.light, request);
  if ('status' in start) return start;
  start.guard.current = request.current;
  // A capture from outside Pose — Refresh, Refresh All, Show as, a Relink, an
  // Apply — restores the step's record afresh: a solutions cursor stepping it
  // goes (layer order H9), and the next press makes one from what it lands.
  dropStepSolutionCursor(stepId);
  try {
    const { pattern } = start;
    const sheets = await pattern.whileAlive(pattern.sheets());
    const { diagram } = store.get();
    const look: PictureLook = {
      style: start.style,
      spreadStart: diagram ? spreadStartsFor(diagram, stepId).any : DEFAULT_LAYER_SPREAD,
    };
    const capture = async (runtime: CpCaptureRuntime, stop?: AbortSignal) => {
      const asked = captureStepRequest(pattern, sheets, look, request, stop);
      const captured = await captureStep(runtime, asked);
      // The run is shown, its Stop with it, until the picture is drawn: one pressed once the kernel had
      // folded stops it as one before does.
      return stop?.aborted ? { status: 'stopped' as const } : captured;
    };
    const result = foldsCreases(request)
      ? await runStepFold(store, start, request.kind, capture)
      : // The kernel folds nothing: there is no run to show or stop.
        await capture(pattern.runtime());
    if (result.status === 'needs-attention') {
      const flagged = commitStepLayerOrder(
        store,
        commit,
        start,
        result.layerOrder,
        request.label,
        request.joinEntry
      );
      return flagged
        ? { status: 'needs-attention', attention: result.attention, changed: flagged.changed }
        : { status: 'discarded' };
    }
    // Nothing checked, nothing written: no undo step, nothing to save.
    if (result.status === 'layer-order-lost')
      return { status: 'layer-order-lost', offline: result.cause === 'load' };
    if (result.status !== 'captured') return result;
    // What the step's record said before, to tell a summary this capture stored from one it kept.
    const before = storedAttentionOf(store, stepId);
    const committed = await commitStepCapture(
      store,
      commit,
      start,
      { source: result.source, picture: result.captured },
      request.label,
      request.joinEntry
    );
    if (!committed) return { status: 'discarded' };
    return {
      status: 'captured',
      changed: committed.changed,
      render: result.source.render,
      ...(result.carried ? { carried: result.carried } : {}),
      noLayerOrder: result.noLayerOrder,
      ...(committed.spreadFailed ? { spreadFailed: committed.spreadFailed } : {}),
      tooDetailed: committed.tooDetailed,
      flagged:
        result.attention && !sameAttention(before, result.attention) ? result.attention : null,
    };
  } catch (error) {
    return stepCaptureFailure(store, start, error);
  } finally {
    endStepCapture(store, stepId);
    await start.pattern.close();
  }
}

/** The model Pose's live simulator loads for a sheet of the pattern open now; null with none, or for a sheet with none. */
export async function storeSimulationFold(
  store: DiagramCaptureStore,
  sheet: CpSheetRegion
): Promise<FoldDocument | null> {
  return (await editPattern(store)?.simulationFold(sheet)) ?? null;
}

/** Stop a step's capture, if it is folding. */
export function stopDiagramCapture(store: DiagramCaptureStore, stepId: string): boolean {
  const run = store.get().diagramCaptures[stepId];
  return run?.runId != null && stopFoldRun(store, run.runId);
}

function setRun(store: DiagramCaptureStore, stepId: string, run: DiagramCaptureRun): void {
  store.set({ diagramCaptures: { ...store.get().diagramCaptures, [stepId]: run } });
}

function clearRun(store: DiagramCaptureStore, stepId: string): void {
  const runs = store.get().diagramCaptures;
  if (!Object.hasOwn(runs, stepId)) return;
  const { [stepId]: _finished, ...rest } = runs;
  store.set({ diagramCaptures: rest });
}

/**
 * The picture a step keeps: the capture's own, or — for a scene past the
 * budget — a bitmap of it in the diagram's pens, kept as an asset. A spread
 * the capture could not clip is drawn by the shared bitmap stage
 * (`rasterSpreadScene`), through the policy every bitmap was drawn in before
 * a surface could name its own.
 */
export async function keptPicture(
  captured: CapturedPicture,
  render: DiagramCpRender,
  style: DiagramStyle
): Promise<{ picture: DiagramPicture; asset?: DiagramPictureAsset }> {
  if (captured.kind === 'picture') return { picture: captured.picture };
  if (hasConnectedDrawing(captured.scene)) {
    const { raster } = await rasterSpreadScene(captured.scene, {
      style: diagramScenePaintStyle(style, false),
      policy: 'fold',
      mm: CAPTURE_RASTER_BOX_MM,
    });
    const src = `data:image/png;base64,${bytesToBase64(new Uint8Array(raster.png))}`;
    const id = `asset-raster-${digest(src)}`;
    return {
      picture: {
        kind: 'asset',
        assetId: id,
        paperScale: captured.paperScale === null ? null : captured.paperScale * raster.scale,
        styleKey: diagramStyleKey(style),
        key: `raster-${id}`,
        sceneFrame: raster.sceneFrame,
      },
      asset: {
        id,
        kind: 'raster',
        src,
        widthPx: raster.width,
        heightPx: raster.height,
        bytes: src.length,
      },
    };
  }
  const pagePaper: PaperPage = {
    sheet: { mm: CAPTURE_RASTER_BOX_MM },
    paddingMm: 1,
    background: null,
    keepHiddenFaces: false,
  };
  const pattern = render.mode === 'crease-pattern';
  const measure = sceneMeasure(pattern);
  const page = paperSceneToSvg(
    captured.scene,
    diagramScenePaintStyle(style, pattern),
    pagePaper,
    measure
  );
  const png = await paperSvgToPng(page, CAPTURE_RASTER_DPI);
  const { width, height } = paperPngSize(page, CAPTURE_RASTER_DPI);
  const src = `data:image/png;base64,${bytesToBase64(png)}`;
  // Named by what it draws, as a scene picture is by its JSON: the same
  // capture again is the same picture, and records nothing.
  const id = `asset-raster-${digest(`${CAPTURE_RASTER_DPI}|${CAPTURE_RASTER_BOX_MM}|${page.svg}`)}`;
  // The bitmap's own px per pattern unit: the scene's, through the page's scale.
  const pxPerScenePx = (pagePtPerPx(captured.scene, pagePaper, measure) * CAPTURE_RASTER_DPI) / 72;
  const paperScale = captured.paperScale === null ? null : captured.paperScale * pxPerScenePx;
  const margin =
    (pageMarginPt(diagramScenePaintStyle(style, pattern), pagePaper) * CAPTURE_RASTER_DPI) /
    72 /
    pxPerScenePx;
  const sceneFrame: [number, number, number, number] = [
    captured.scene.bounds.minX - margin,
    captured.scene.bounds.minY - margin,
    width / pxPerScenePx,
    height / pxPerScenePx,
  ];
  // A fold whose layers could not be spread is drawn unspread, with no spread's frame to keep.
  const spreadFailed = captured.spreadFailed === true;
  return {
    picture: {
      kind: 'asset',
      assetId: id,
      paperScale,
      styleKey: diagramStyleKey(style),
      key: `raster-${id}`,
      ...(!spreadFailed &&
      ((render.mode === 'folded-flat' && render.spread?.kind === 'connected') ||
        (render.mode === 'folded-3d' && render.spread))
        ? { sceneFrame }
        : {}),
      ...(spreadFailed ? { spreadFailed: true as const } : {}),
    },
    asset: { id, kind: 'raster', src, widthPx: width, heightPx: height, bytes: src.length },
  };
}
