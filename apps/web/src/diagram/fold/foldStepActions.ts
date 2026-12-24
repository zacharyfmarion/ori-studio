import {
  antipodalCamera,
  DEFAULT_FOLDED_3D_CAMERA,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import { clampSpatialSpreadAmount } from '../../paper3d/spatialSpreadAmount';
import { DEFAULT_SPATIAL_SPREAD } from '../../cp-workspace/folded/spatialSpreadSettings';
import type { FoldStateView } from './foldStep3dCamera';
import { queueStepPoseEdit } from '../capture/stepPoseQueue';
import type { PaperLight } from '../../lib/paper/paperStyle';
import type { SpreadPresentation } from '../../layer-spread/presentation';
import { entersPerspective, spreadInPerspective } from '../../layer-spread/equalOpening';
/**
 * The verbs of a Diagram step linked to a Fold step (plan D17), bound to the
 * store: Refresh, Show as, its pose — turned, turned over, to an angle, its
 * layers spread (Phase 13) — its crease pattern's paper side, and the way
 * back to its step in Fold. Each capture goes through the store's
 * `captureDiagramFoldStep`, one undo step, and says what the user needs told;
 * a pose that changed the picture is counted as a linked pattern's is
 * (`trackPose`). A pose is not an upstream edit: the link's status is
 * unchanged by one.
 *
 * Store-bound, React-free.
 */
import { toast } from 'sonner';
import {
  trackDiagramSourceOpened,
  type DiagramTurnedBy,
  type DiagramTurnModelInput,
} from '../../analytics';
import type { LayerSpreadOptions, SpreadKind } from '../../cp-workspace/folded/foldedLayerSpread';
import {
  SHARED_SPREAD_STARTS as DEFAULT_SPREAD_STARTS,
  startedSpread,
  spreadOutOfPerspective,
  withSpreadField,
  type LayerSpreadEdit,
  type LayerSpreadStarts,
} from '../../cp-workspace/folded/layerSpreadSettings';
import { foldStateSpread } from '../../fold/document/foldStepSpread';
import { foldStepTree } from '../../fold/document/foldStepTree';
import i18n from '../../i18n';
import { humanizeError } from '../../lib/toastMessages';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramFoldCaptureOutcome } from '../../store/workspaceStore/diagramFoldCapture';
import { sameJson } from '../../lib/documentFile/values';
import {
  APPLY_VIEW_LABEL,
  appliedViewOf,
  lightAlike,
  withAppliedView,
  type AppliedStepView,
} from '../capture/applyView';
import { turnedOverFrom } from '../capture/linkedPose';
import { storedTurnOf } from '../capture/stepTurn';
import {
  CHANGE_LIGHT_LABEL,
  poseCaptureBlocksViewport,
  trackPose,
  type TrackedPoseVerb,
} from '../capture/poseController';
import { saySpreadFailed } from '../capture/stepCaptureActions';
import {
  creasePatternSide,
  isLockedStep,
  lastFoldStepOf,
  renderToShowAs,
  showAsOf,
  spreadStartsFor,
  stepById,
  withCreasePatternSide,
  withCreasesFlipped,
  type DiagramCpRender,
  type DiagramFoldStepSource,
  type DiagramShowAs,
} from '../document/diagramDocument';
import { replacedEdited, undoNewest } from '../references/cardMarksToast';
import { linkedFoldSequence } from './foldStepLink';

/** The Fold step a step is linked to, while it is one this build may change; null otherwise. */
function foldSourceOf(stepId: string): DiagramFoldStepSource | null {
  const { diagram, diagramReadOnly } = useWorkspaceStore.getState();
  const step = diagram ? stepById(diagram, stepId) : null;
  if (!step || isLockedStep(step) || diagramReadOnly || step.source?.kind !== 'fold-step')
    return null;
  return step.source;
}

/**
 * Capture the step again from its Fold step in `render`, and say what came of it. Whether it was captured.
 * `signal` stops it, with nothing to say: a press on the view it was captured from (`orbitDiagramFoldStep`).
 */
async function captureAs(
  stepId: string,
  source: DiagramFoldStepSource,
  render: DiagramCpRender,
  label: string,
  joinEntry?: object,
  current?: () => boolean,
  blocksPose = true,
  view?: FoldStateView,
  signal?: AbortSignal,
  light?: PaperLight | null,
  requireSpread = false
): Promise<DiagramFoldCaptureOutcome> {
  const { sequence, step, through, moment } = source;
  const outcome = await useWorkspaceStore.getState().captureDiagramFoldStep(stepId, {
    sequence,
    step,
    // A run of steps drawn as one is captured again as one.
    ...(through !== undefined ? { through } : {}),
    moment,
    render,
    // A 3D state turned to a view it names (`foldStateDiagramCamera`), which only its scene says.
    ...(view ? { view } : {}),
    label,
    current,
    blocksPose,
    ...(requireSpread ? { requireSpread } : {}),
    ...(joinEntry ? { joinEntry } : {}),
    ...(signal ? { signal } : {}),
    ...(light !== undefined ? { light } : {}),
  });
  sayFoldCaptureOutcome(outcome);
  return outcome;
}

/**
 * Capture a Fold step's picture again from its step as it is now, in its
 * pose — after the sequence changed upstream, or to anchor its faces.
 * `joinEntry` folds it into the one undo entry of a run over several steps,
 * and `current` says whether that run still wants it (`capture/stepsRun.ts`).
 */
export function refreshDiagramFoldStep(
  stepId: string,
  {
    label = 'Refresh picture',
    joinEntry,
    current,
  }: { label?: string; joinEntry?: object; current?: () => boolean } = {}
): Promise<DiagramFoldCaptureOutcome> | null {
  const source = foldSourceOf(stepId);
  return source ? captureAs(stepId, source, source.render, label, joinEntry, current) : null;
}

/**
 * The spread Fold shows the state a step's picture is of, as it is now
 * (`foldStateSpread`); undefined when Fold shows it unspread, or the
 * sequence is gone.
 */
function foldSpreadOf(source: DiagramFoldStepSource): LayerSpreadOptions | undefined {
  const document = linkedFoldSequence(
    { sequence: source.sequence },
    useWorkspaceStore.getState().foldSequences
  );
  return (document && foldStateSpread(document, source.step, source.moment)) ?? undefined;
}

/** Show a Fold step's step another way (D19): its crease pattern, or folded, in the pose that way last had. */
export async function showFoldStepAs(stepId: string, way: DiagramShowAs): Promise<boolean> {
  const source = foldSourceOf(stepId);
  if (!source || way === 'simulated') return false;
  if (showAsOf(source.render) === way) return true;
  // A Fold step's fold starts as Fold shows it: spread as Fold spreads it, its layer order the sequence's.
  const outcome = await captureAs(
    stepId,
    source,
    renderToShowAs(source, way, foldSpreadOf(source)),
    showAsLabel(way)
  );
  return outcome.status === 'captured';
}

/**
 * A copy of a Fold step's step after it, shown the other way (D19): its
 * crease pattern, then its folded form, in two presses. One undo step: the
 * capture folds into the duplicate's, and a capture that does not land takes
 * the copy with it. The copy's id, or null.
 */
export async function duplicateFoldStepAs(
  stepId: string,
  way: DiagramShowAs
): Promise<string | null> {
  const source = foldSourceOf(stepId);
  if (!source || way === 'simulated') return null;
  const copyId = useWorkspaceStore.getState().duplicateDiagramStep(stepId);
  if (copyId === null || showAsOf(source.render) === way) return copyId;
  const duplicated = useWorkspaceStore.getState().diagramHistory.past.at(-1);
  const outcome = await captureAs(
    copyId,
    source,
    renderToShowAs(source, way, foldSpreadOf(source)),
    'Duplicate step',
    duplicated
  );
  if (outcome.status !== 'captured') {
    const now = useWorkspaceStore.getState();
    if (duplicated !== undefined && now.diagramHistory.past.at(-1) === duplicated)
      now.undoDiagram();
    return null;
  }
  return copyId;
}

function showAsLabel(way: DiagramShowAs): string {
  return way === 'crease-pattern' ? 'Show as Crease Pattern' : 'Show as Folded';
}

/** The pose verbs a Fold step takes: the picture turned a quarter, turned over, or back as it was linked. */
export type FoldStepPoseVerb = 'rotate-left' | 'rotate-right' | 'turn-over' | 'reset';

/**
 * A render posed by `verb`: a quarter turn either way; a flat fold turned
 * over — its front at the opposite turn, mirrored (Turn Over, 12d) — or a
 * crease pattern's paper on its other side's colour; and reset upright, a
 * flat fold from the front. A crease pattern keeps the colour of the side its
 * paper is on, as a linked pattern's does: that is the Step pane's Front | Back.
 */
export function posedFoldRender(render: DiagramCpRender, verb: FoldStepPoseVerb): DiagramCpRender {
  const quarter = (degrees: number) =>
    (((degrees + (verb === 'rotate-left' ? -90 : 90)) % 360) + 360) % 360;
  switch (render.mode) {
    case 'crease-pattern':
      if (verb === 'reset') return { ...render, rotationDeg: 0 };
      if (verb === 'turn-over') {
        return turnedOverFrom(
          render,
          withCreasePatternSide(render, creasePatternSide(render) === 'back' ? 'front' : 'back')
        );
      }
      return { ...render, rotationDeg: quarter(render.rotationDeg) };
    case 'folded-flat':
      if (verb === 'reset') {
        // With no presentation left, a Default spread goes back to version 1, which draws alike here.
        const { spread } = render;
        return {
          mode: 'folded-flat',
          side: 'front',
          rotationDeg: 0,
          foldCase: 1,
          ...(spread ? { spread: spreadOutOfPerspective(spread) } : {}),
        };
      }
      if (verb === 'turn-over') {
        return {
          ...render,
          side: render.side === 'back' ? 'front' : 'back',
          rotationDeg: (360 - render.rotationDeg) % 360,
        };
      }
      return { ...render, rotationDeg: quarter(render.rotationDeg) };
    default:
      return render;
  }
}

/** A crease pattern or a flat fold turned to an angle, in degrees clockwise (D5's angle field); any other as it is. */
export function rotatedFoldRender(render: DiagramCpRender, degrees: number): DiagramCpRender {
  if (render.mode !== 'crease-pattern' && render.mode !== 'folded-flat') return render;
  return { ...render, rotationDeg: storedTurnOf(degrees) };
}

/**
 * A flat fold's spread changed (Phase 13, on a Fold step): Spread Layers on
 * or off, a kind, or one of its values. On — and a kind — start from the
 * diagram's own rule (`spreadStartsFor`): the nearest earlier step's spread,
 * else the default, as a linked pattern's do. A value is a no-op on a fold
 * with none, or of the other kind; a crease pattern has no layers to spread.
 */
export type FoldStepSpreadRequest =
  { verb: 'spread-layers' } | { verb: 'spread-kind'; kind: SpreadKind } | LayerSpreadEdit;

export function spreadFoldRender(
  render: DiagramCpRender,
  request: FoldStepSpreadRequest,
  starts: LayerSpreadStarts = DEFAULT_SPREAD_STARTS
): DiagramCpRender {
  if (render.mode !== 'folded-flat') return render;
  const { spread, ...unspread } = render;
  switch (request.verb) {
    case 'spread-layers':
      return spread ? unspread : { ...unspread, spread: startedSpread(starts.any) };
    case 'spread-kind':
      return !spread || spread.kind === request.kind
        ? render
        : { ...render, spread: startedSpread(starts[request.kind]) };
    default:
      return spread ? { ...render, spread: withSpreadField(spread, request) } : render;
  }
}

/**
 * Capture a Fold step again in `render`, as one undo step labelled as a pose
 * ("Adjust pose" unless `label` says), and count it as `verb` when it changed
 * the picture — a turn set on the Rotation slider saying how (`turnedBy`), an
 * orbit's camera that Turn Model turned the model into saying what turned it
 * (`turned`, `trackPose`); a null `verb` for a pose its own surface counts,
 * which is not counted again. `signal` stops it, with nothing to say
 * (`captureAs`). Whether it now shows that pose.
 */
async function poseAs(
  stepId: string,
  source: DiagramFoldStepSource,
  render: DiagramCpRender,
  verb: TrackedPoseVerb | null,
  current?: () => boolean,
  blocksPose = verb === null || poseCaptureBlocksViewport(verb),
  view?: FoldStateView,
  {
    turnedBy,
    turned,
    signal,
    label = 'Adjust pose',
  }: {
    turnedBy?: DiagramTurnedBy;
    turned?: DiagramTurnModelInput;
    signal?: AbortSignal;
    label?: string;
  } = {}
): Promise<boolean> {
  // A view the state names is its camera's to say: the capture alone knows whether it moves.
  if (!view && JSON.stringify(render) === JSON.stringify(source.render)) return true;
  const outcome = await captureAs(
    stepId,
    source,
    render,
    label,
    undefined,
    current,
    blocksPose,
    view,
    signal,
    undefined,
    verb === 'spread-equal-opening'
  );
  if (verb !== null && outcome.status === 'captured' && outcome.changed)
    trackPose(verb, outcome.render, {
      ...(turnedBy ? { turnedBy } : {}),
      ...(turned ? { turned } : {}),
    });
  return outcome.status === 'captured';
}

/**
 * Give a Fold step another step's view and layer spread (Copy view from's
 * Apply): `view` is the step's render with that view and spread
 * (`carriedStepView`), of which only those are taken, onto the step as it is
 * now (`withAppliedView`), and in 3D that step's `light` (`appliedLightOf`;
 * undefined leaves the step's own) — one undo step "Apply view", never counted as a
 * pose; the view not yet on screen, so Pose waits for its picture. A spread
 * its 3D state cannot solve is drawn at rest and not kept, and a Default one
 * its layers cannot take is kept and said, as one set by hand is
 * (`captureFoldStep`). What its capture came to (`appliedViewOf`):
 * `same`, with nothing recorded, when the step shows it already, or its
 * capture changed nothing; `not-applied` when it is shown another way now,
 * or its capture did not land, each said as a pose's is. `joinEntry` folds it
 * into the one undo entry of a view given to several steps.
 */
export async function applyDiagramFoldStepView(
  stepId: string,
  view: DiagramCpRender,
  current?: () => boolean,
  light?: PaperLight | null,
  joinEntry?: object
): Promise<AppliedStepView> {
  const source = foldSourceOf(stepId);
  const render = source ? withAppliedView(source.render, view) : null;
  if (!source || !render) return 'not-applied';
  if (sameJson(render, source.render) && lightAlike(stepLightOf(stepId), light)) return 'same';
  // Captured as a pose is (`poseAs`), never counted as one: `diagram view copied` is Copy view from's.
  return appliedViewOf(
    await captureAs(
      stepId,
      source,
      render,
      APPLY_VIEW_LABEL,
      joinEntry,
      current,
      true,
      undefined,
      undefined,
      light
    )
  );
}

/** The light `stepId` keeps of its own; null when it follows the diagram's, or is gone. */
function stepLightOf(stepId: string): PaperLight | null {
  const { diagram } = useWorkspaceStore.getState();
  return (diagram ? stepById(diagram, stepId)?.light : undefined) ?? null;
}

/** The verbs that pose a Fold step shown in 3D, as a linked pattern's 3D picture has them (D5). */
export type FoldStep3dPoseVerb = 'turn-over' | 'reset' | 'spread-layers';

/**
 * A Fold step's 3D render posed by `verb`, and the view its state names to
 * turn it to, when the verb is one: seen from the other side — the eye
 * opposite, the side named the other — or back to the state's default view
 * from the front (Reset Pose, which keeps its spread, as a linked pattern's
 * does); its layers spread at the spatial default, or not.
 */
export function posedFold3dRender(
  render: Extract<DiagramCpRender, { mode: 'folded-3d' }>,
  verb: FoldStep3dPoseVerb
): { render: Extract<DiagramCpRender, { mode: 'folded-3d' }>; view?: FoldStateView } {
  switch (verb) {
    case 'turn-over':
      return {
        render: {
          ...render,
          camera: antipodalCamera(render.camera),
          side: render.side === 'back' ? 'front' : 'back',
        },
      };
    case 'reset':
      return { render: { ...render, side: 'front' }, view: 'default' };
    case 'spread-layers': {
      // A new spread, at the version a linked pattern's 3D picture starts one at.
      const { spread, ...unspread } = render;
      return { render: spread ? unspread : { ...unspread, spread: DEFAULT_SPATIAL_SPREAD } };
    }
  }
}

/** The Fold step's 3D render, while it is one this build may change; null otherwise. */
function fold3dSourceOf(
  stepId: string
): (DiagramFoldStepSource & { render: Extract<DiagramCpRender, { mode: 'folded-3d' }> }) | null {
  const source = foldSourceOf(stepId);
  return source?.render.mode === 'folded-3d'
    ? (source as DiagramFoldStepSource & {
        render: Extract<DiagramCpRender, { mode: 'folded-3d' }>;
      })
    : null;
}

/** Pose a Fold step's 3D picture by `verb` (`posedFold3dRender`), as one undo step. Whether it now shows that pose. */
export async function poseDiagramFoldStep3d(
  stepId: string,
  verb: FoldStep3dPoseVerb
): Promise<boolean> {
  const source = fold3dSourceOf(stepId);
  if (!source) return false;
  const { render, view } = posedFold3dRender(source.render, verb);
  return poseAs(stepId, source, render, verb, undefined, undefined, view);
}

/**
 * A Fold step's 3D picture at the camera Pose's view rested at (an orbit, a
 * turn of Turn Model's, or Set Upright), as one undo step, unless a newer one
 * came (`current`) or a press stopped it (`signal`). The view already shows
 * it, so nothing waits on the capture. `turned` says what turned the model
 * into it, for its count.
 */
export async function orbitDiagramFoldStep(
  stepId: string,
  camera: FoldedFigureCamera,
  current?: () => boolean,
  signal?: AbortSignal,
  turned?: DiagramTurnModelInput
): Promise<boolean> {
  const source = fold3dSourceOf(stepId);
  return source
    ? poseAs(stepId, source, { ...source.render, camera }, 'orbit', current, false, undefined, {
        signal,
        ...(turned ? { turned } : {}),
      })
    : false;
}

/**
 * A Fold step's 3D picture captured again as it is, in `light` — null for
 * the diagram's — given to the step with it as one undo step "Change light"
 * (`implementation-plans/diagram-step-light.md`, D7). Its live view already
 * shows the light, so nothing waits on the capture. What it came to; null for
 * a step not shown in 3D.
 */
export async function relightDiagramFoldStep(
  stepId: string,
  light: PaperLight | null
): Promise<DiagramFoldCaptureOutcome | null> {
  const source = fold3dSourceOf(stepId);
  if (!source) return null;
  return captureAs(
    stepId,
    source,
    source.render,
    CHANGE_LIGHT_LABEL,
    undefined,
    undefined,
    false,
    undefined,
    undefined,
    light
  );
}

/** A Fold step's 3D layers spread by `amount` (Pose's Amount slider, let go), as one undo step. */
export async function spreadDiagramFoldStep3d(stepId: string, amount: number): Promise<boolean> {
  const source = fold3dSourceOf(stepId);
  if (!source?.render.spread) return false;
  const spread = { ...source.render.spread, amount: clampSpatialSpreadAmount(amount) };
  return poseAs(stepId, source, { ...source.render, spread }, 'spread-amount');
}

/** Pose a Fold step's picture by `verb`, as one undo step. Whether it now shows that pose. */
export async function poseDiagramFoldStep(
  stepId: string,
  verb: FoldStepPoseVerb
): Promise<boolean> {
  const source = foldSourceOf(stepId);
  if (!source) return false;
  // A 3D picture turns over and resets by its camera; a quarter turn is no pose of it (none is offered).
  if (source.render.mode === 'folded-3d') {
    return verb === 'turn-over' || verb === 'reset' ? poseDiagramFoldStep3d(stepId, verb) : false;
  }
  return poseAs(stepId, source, posedFoldRender(source.render, verb), verb);
}

/**
 * Turn a Fold step's crease pattern or flat fold to an angle, in degrees
 * clockwise, as one undo step — the Rotation slider's commit: queued behind a
 * capture still running, a newer turn in place of one still waiting, as a
 * spread's slider is. `turnedBy` says how it was set, for its event. Whether
 * it now shows that turn.
 */
export async function turnDiagramFoldStepTo(
  stepId: string,
  degrees: number,
  turnedBy?: DiagramTurnedBy
): Promise<boolean> {
  let captured = false;
  await queueStepPoseEdit(stepId, 'rotate-to', async (current) => {
    const source = foldSourceOf(stepId);
    captured = source
      ? await poseAs(
          stepId,
          source,
          rotatedFoldRender(source.render, degrees),
          'rotate-to',
          current,
          undefined,
          undefined,
          { turnedBy }
        )
      : false;
  });
  return captured;
}

/** Spread a Fold step's flat fold, or change its spread (`spreadFoldRender`), as one undo step. */
async function captureSpreadEdit(
  stepId: string,
  request: FoldStepSpreadRequest,
  current: () => boolean
): Promise<boolean> {
  const source = foldSourceOf(stepId);
  if (!source) return false;
  const { diagram } = useWorkspaceStore.getState();
  const starts = diagram ? spreadStartsFor(diagram, stepId) : DEFAULT_SPREAD_STARTS;
  return poseAs(
    stepId,
    source,
    spreadFoldRender(source.render, request, starts),
    request.verb,
    current
  );
}

/** A new gesture may arrive while the previous capture is still running. */
export async function spreadDiagramFoldStep(
  stepId: string,
  request: FoldStepSpreadRequest
): Promise<boolean> {
  const measuredSource = request.verb === 'spread-equal-opening' ? foldSourceOf(stepId) : null;
  let captured = false;
  await queueStepPoseEdit(
    stepId,
    request.verb === 'spread-layers' ? null : request.verb,
    async (current) => {
      if (measuredSource && foldSourceOf(stepId) !== measuredSource) return;
      captured = await captureSpreadEdit(stepId, request, current);
    }
  );
  return captured;
}

/**
 * A Fold step shown as its crease pattern, drawn on the colour of `side`: its
 * paper, nothing else — but for Flip creases, which draws only on the back,
 * so a side change turns a flipped paper over or back, its turn with it, as a
 * linked pattern's does (`turnedOverFrom`).
 */
export async function showFoldStepPaperSide(
  stepId: string,
  side: 'front' | 'back'
): Promise<boolean> {
  const source = foldSourceOf(stepId);
  if (!source || source.render.mode !== 'crease-pattern') return false;
  if (creasePatternSide(source.render) === side) return true;
  return poseAs(
    stepId,
    source,
    turnedOverFrom(source.render, withCreasePatternSide(source.render, side)),
    'paper-side'
  );
}

/**
 * Turn Flip creases on or off for a Fold step shown as its crease pattern on
 * its back, as a linked pattern's is (`flipCreasePatternCreases`): the paper
 * turned over side to side, its turn run the other way (`turnedOverFrom`),
 * captured again from its state as one undo step; nothing on its front,
 * where it draws nothing. Whether it is on or off as asked now.
 */
export async function flipFoldStepCreases(stepId: string, on: boolean): Promise<boolean> {
  const source = foldSourceOf(stepId);
  if (
    !source ||
    source.render.mode !== 'crease-pattern' ||
    creasePatternSide(source.render) !== 'back'
  )
    return false;
  return poseAs(
    stepId,
    source,
    turnedOverFrom(source.render, withCreasesFlipped(source.render, on)),
    'flip-creases'
  );
}

/**
 * Open a step's Fold step in Fold: the sequence's cursor on it — the active
 * path through it — and Fold on screen; for a run of steps drawn as one, its
 * last, the state the instruction leaves. Says why not when the sequence is
 * not the one Fold shows, or the step is gone.
 */
export function openDiagramStepInFold(stepId: string): void {
  const store = useWorkspaceStore.getState();
  const step = store.diagram ? stepById(store.diagram, stepId) : null;
  if (!step || isLockedStep(step) || step.source?.kind !== 'fold-step') return;
  const { sequence } = step.source;
  const foldStepId = lastFoldStepOf(step.source);
  const t = i18n.t.bind(i18n);
  const document = linkedFoldSequence({ sequence }, store.foldSequences);
  // One sequence is shown (plan D7): the first.
  if (!document || store.foldSequences[0]?.document.id !== sequence) {
    toast.error(
      t('toasts:diagram.fold.sequenceGone', 'That Fold sequence isn’t in this project any more.')
    );
    return;
  }
  if (!foldStepTree(document.steps).byId.has(foldStepId)) {
    toast.error(
      t('toasts:diagram.fold.stepGone', 'That step isn’t in the Fold sequence any more.')
    );
    return;
  }
  store.moveFoldCursor(foldStepId);
  useLayoutStore.getState().activateWorkspace('fold');
  trackDiagramSourceOpened('fold');
}

/**
 * Tell the user what a Fold step's capture came to, when there is something
 * to tell: marks the author had edited that the fold's own replaced (with
 * Undo), layers that newly could not be spread, a picture kept as a bitmap,
 * or a capture that could not be made and why. One the user moved on from
 * says nothing.
 */
export function sayFoldCaptureOutcome(outcome: DiagramFoldCaptureOutcome): void {
  const t = i18n.t.bind(i18n);
  switch (outcome.status) {
    case 'captured':
      if (outcome.replaced > 0)
        toast.message(replacedEdited(outcome.replaced), { action: undoNewest() });
      else if (outcome.spreadFailed === 'new') saySpreadFailed();
      else if (outcome.tooDetailed) {
        toast.message(
          t(
            'toasts:diagram.capture.tooDetailed',
            'Too detailed to keep as a drawing, so the step keeps it as an image.'
          )
        );
      }
      return;
    case 'missing':
      toast.error(
        t(
          'toasts:diagram.fold.missing',
          'That step isn’t in the Fold sequence any more, or no longer folds.'
        )
      );
      return;
    case 'unknown':
      toast.error(
        outcome.why === 'not-shown'
          ? t(
              'toasts:diagram.fold.notShown',
              'Fold shows another sequence, so this step can’t be captured now.'
            )
          : outcome.why === 'locked'
            ? t('toasts:diagram.fold.locked', 'That step was made with a newer Ori Studio.')
            : outcome.why === 'placed'
              ? t(
                  'toasts:diagram.fold.placed',
                  'That step’s paper stands up out of flat, which a diagram can’t picture yet.'
                )
              : t(
                  'toasts:foldIo.unavailable',
                  'The fold engine stopped before it finished. Try again.'
                )
      );
      return;
    case 'failed':
      toast.error(t('toasts:diagram.capture.failed', 'The picture couldn’t be captured'), {
        description: humanizeError(outcome, t),
      });
      return;
    case 'read-only':
      toast.error(
        t(
          'toasts:diagram.capture.readOnly',
          'This diagram was made with a newer Ori Studio and opens read-only.'
        )
      );
      return;
    case 'discarded':
    case 'busy':
      return;
  }
}

/** View-only change: the Fold source remains a flat folded state.
 * `background` is for a live camera already showing the new pose; discrete controls wait for capture. */
export async function presentDiagramFoldStep(
  stepId: string,
  presentation: SpreadPresentation,
  current?: () => boolean,
  background = false
): Promise<boolean> {
  const source = foldSourceOf(stepId);
  if (!source || source.render.mode !== 'folded-flat' || source.render.spread?.kind !== 'connected')
    return false;
  // Older v1 poses adopt v2 on their first visit to Perspective. A shared-scale pose keeps v3.
  const { spread } = source.render;
  const shown = entersPerspective(source.render.presentation, presentation.kind)
    ? spreadInPerspective(spread)
    : spread;
  return poseAs(
    stepId,
    source,
    { ...source.render, spread: shown, presentation },
    'spread-presentation',
    current,
    !background
  );
}

/** Presentation changes remain available while a picture is being captured. */
export function setDiagramFoldPresentation(
  stepId: string,
  kind: SpreadPresentation['kind']
): Promise<void> {
  return queueStepPoseEdit(stepId, 'presentation', async (current) => {
    const source = foldSourceOf(stepId);
    if (source?.render.mode !== 'folded-flat' || source.render.spread?.kind !== 'connected') return;
    const previous = source.render.presentation;
    // A presentation says the step has been in Perspective 3D: Diagram asked of one never there writes none.
    if (kind === 'diagram' && !previous) return;
    await presentDiagramFoldStep(
      stepId,
      {
        kind,
        camera: previous?.camera ?? DEFAULT_FOLDED_3D_CAMERA,
        orderSide: previous?.orderSide ?? 'front',
      },
      current
    );
  });
}
