/**
 * The Layer order dialog on a Diagram step
 * (`implementation-plans/layer-order-dialog.md`, row H7): the Step pane's
 * Edit… and the Picture section's Review… (D14) open it on the step's flat
 * fold — Review… on the one a step shown another way would show — and an
 * Apply commits the order it hands back, as one undo step.
 *
 * - **Opening is a user action**, so it may fold (approach 5): the step's
 *   creases are folded as a capture folds them, as a visible, stoppable run,
 *   for what the dialog analyses — the source the kernel folded, and the
 *   paper scene it draws — and the figure is freed. Nothing is folded on
 *   render or selection; what the pane shows at rest is the record's.
 * - **The request** is the step's: its source, its sheet (the pattern the
 *   crease-pattern pane shows alone), its record in the crease
 *   pattern's coordinates (through the step's paper frame), and the
 *   Diagram's look — the diagram's style as its steps are painted, the step's
 *   turn and side, no spread, and Edit's view's line style and width for the
 *   crease pattern (D18), or the app's own for a pattern the step owns. With
 *   no record, the scene it shows, at the kernel's layer order the step
 *   shows, so the dialog opens on the order the step draws.
 * - **Only `applied` writes an order** (D16): the order is folded as the
 *   dialog analysed it (`fold_with_order`) and committed with its record, as
 *   a capture is, one undo step, in the turn the dialog's Rotate left it at.
 *   An `unchanged` that turned it captures the step's flat fold again at that
 *   turn, its record carried, one undo step of its own; `cancelled`, `busy`
 *   and `unavailable` write nothing.
 * - **The Hold still pin** (`implementation-plans/hold-still-face.md`, P3–P7)
 *   is offered on every step's request, where its fold is held now; an Apply
 *   after it moved holds the face picked for that step alone
 *   ({@link applyHeldToStep}): the sheet's spot, Edit's figures and the
 *   sheet's other steps never change.
 */
import { toast } from 'sonner';
import { trackHeldFaceChanged } from '../../analytics';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import { layerOrderRegionOf } from '../../cp-workspace/regions/layerOrderRegion';
import i18n from '../../i18n';
import {
  openLayerOrderDialog,
  type LayerOrderDialogOutcome,
} from '../../layer-order/dialog/layerOrderDialogGateway';
import { heldStartingFace } from '../../lib/cpFoldRuntime';
import { lineContentFingerprint } from '../../lib/creaseFingerprint';
import type { Point } from '../../lib/geometry';
import {
  DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  DEFAULT_ORISTUDIO_CP_LINE_STYLE,
  DEFAULT_ORISTUDIO_CP_LINE_WIDTH,
} from '../../lib/creasePatternViewport';
import type {
  LayerOrderApplied,
  LayerOrderHeld,
  LayerOrderHeldAnswer,
  LayerOrderLook,
  LayerOrderRegion,
  LayerOrderRequest,
  LayerOrderRequestSurface,
} from '../../lib/layerOrder/layerOrderRequest';
import { layerOrderRecordToSource, type PaperFrame } from '../../lib/layerOrder/paperFrame';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  beginStepCapture,
  captureFailure,
  endStepCapture,
  runStepFold,
  type DiagramCaptureOutcome,
  type StepCaptureStart,
} from '../../store/workspaceStore/diagramCapture';
import { editPattern } from '../../store/workspaceStore/diagramPatternSources';
import {
  isLockedStep,
  ownsPattern,
  renderToShowAs,
  spreadStartsFor,
  stepById,
  stepNumber,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramStyle,
} from '../document/diagramDocument';
import { DIAGRAM_STYLE_POLICY, diagramScenePaintStyle } from '../pictures/diagramPaperStyle';
import { chooseStepCreases, knownCreasesOf } from './captureCreases';
import { captureModel } from './captureFolded';
import {
  stepFoldSource,
  stepLayerOrderOf,
  type StepFoldSource,
  type StepLayerOrder,
} from './captureLayerOrder';
import type { StepLayerOrderView } from './patternSource';
import { layerOrderOf, patternOf, sayCaptureOutcome } from './stepCaptureActions';
import { heldSpotOf, keepStepHold, sheetOrigin, stepOwnHold } from './stepHold';

const store = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };

/** The undo step an Apply makes, from the Step pane or from Pose (H8). */
export const APPLY_LAYER_ORDER_LABEL = 'Change layer order';

/** The undo step an Apply that only turned the step makes: a pose's, as Rotate in Pose makes it. */
const TURN_STEP_LABEL = 'Adjust pose';

/**
 * The Diagram's look for a step (approach 3, D18): its paper as a folded
 * step is painted, read through the Diagram's policy, the step's turn and
 * side (the request's model's too), no X-ray; and the crease pattern's lines
 * in `view`'s pens, whatever the host. Its spread is the dialog's to leave
 * out.
 */
export function diagramStepLayerOrderLook(
  style: DiagramStyle,
  render: FlatRender,
  view: StepLayerOrderView
): LayerOrderLook {
  return {
    style: diagramScenePaintStyle(style, false),
    policy: DIAGRAM_STYLE_POLICY,
    turnDeg: render.rotationDeg,
    side: render.side,
    xray: false,
    lineStyle: view.lineStyle ?? DEFAULT_ORISTUDIO_CP_LINE_STYLE,
    lineWidth: view.lineWidth ?? DEFAULT_ORISTUDIO_CP_LINE_WIDTH,
    foldAngleDisplay: view.foldAngleDisplay ?? DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  };
}

/** A flat fold's pose, as a step keeps it. */
export type FlatRender = Extract<DiagramCpRender, { mode: 'folded-flat' }>;

/** Where the dialog was asked from: the Step pane's Layer order row, or its flag's Review… (D14). */
export type DiagramStepLayerOrderVia = 'edit' | 'review';

/**
 * The flat fold the dialog opens on for a step: the one it shows; for one
 * shown as its crease pattern or simulated — a flagged step's Review…, or
 * Edit… beside Folded layer order — the pose its folded way last had (D19), or
 * a new flat pose, as Show as Folded would draw it. None for one shown in 3D, whose creases fold in 3D, or a
 * saved Defox view.
 */
export function flatPoseOf(stepId: string, linked: DiagramCpSource): FlatRender | null {
  if (linked.render.mode === 'folded-flat') return linked.render;
  if (linked.render.mode === 'folded-3d' || linked.render.mode === 'defox') return null;
  const { diagram } = store.get();
  const target = renderToShowAs(
    linked,
    'folded',
    diagram ? spreadStartsFor(diagram, stepId).any : undefined
  );
  return target.mode === 'folded-flat'
    ? target
    : {
        mode: 'folded-flat',
        side: target.mode === 'folded-3d' ? target.side : 'front',
        rotationDeg: 0,
        foldCase: 1,
      };
}

/** The step and pattern a request was made from: an Apply onto anything else commits nothing. */
export interface StepLayerOrderGuard {
  loadId: number;
  revision: number;
  /** Edit's pattern by its lines, fingerprinted; a step's own by its asset, since a changed one is a new asset. */
  pattern: string;
}

/** A request made for a step: what the dialog opens on, and what its Apply is checked against. */
export interface StepLayerOrderOpening {
  request: LayerOrderRequest;
  frame: PaperFrame;
  /** The flat pose the dialog was opened on, which an Apply captures the step in. */
  render: FlatRender;
  guard: StepLayerOrderGuard;
}

/** The guard for a request made in this capture: the step and pattern as they are as it runs. */
export function stepLayerOrderGuard(start: StepCaptureStart): StepLayerOrderGuard {
  return {
    loadId: start.guard.loadId,
    revision: start.guard.revision,
    pattern: start.pattern.id ?? lineContentFingerprint(start.pattern.document),
  };
}

/** Whether the step and its pattern are as they were when `guard` was taken. */
export function stillOpenedOn(stepId: string, guard: StepLayerOrderGuard): boolean {
  const now = store.get();
  const step = now.diagram ? stepById(now.diagram, stepId) : null;
  if (
    step?.source?.kind !== 'cp' ||
    now.diagramLoadId !== guard.loadId ||
    step.revision !== guard.revision
  )
    return false;
  if (ownsPattern(step.source)) return step.source.pattern === guard.pattern;
  const document = editPattern(store)?.document;
  return document !== undefined && lineContentFingerprint(document) === guard.pattern;
}

/**
 * Where a step's fold is held now, for the dialog's Hold still pin
 * (`implementation-plans/hold-still-face.md`, P5), and whether the pin opens
 * pressed.
 */
export interface StepLayerOrderHold {
  /** The spot its fold is held by, its own or its sheet's (`heldSpotOf`); null for the middle, or face 1. */
  readonly spot: Point | null;
  /** Opened by the Held face row's Pick: the pin starts pressed, so the next face picked is held (P2). */
  readonly armed?: boolean;
}

/** Where a step's fold is held now, its sheet's least corner at `origin` (`sheetOrigin` of its creases). */
export function stepLayerOrderHold(
  linked: Pick<DiagramCpSource, 'held'>,
  origin: Point,
  armed = false
): StepLayerOrderHold {
  return { spot: heldSpotOf(linked.held, origin), ...(armed ? { armed: true } : {}) };
}

/**
 * The pin a step's request offers: where it is held now, and the turn a fold
 * held by a new face rests at — 0, since a step's turn is its own Rotation
 * (`look.turnDeg`), which a pick starts over (D5), from the front.
 */
function stepHeldPin(hold: StepLayerOrderHold): LayerOrderHeld {
  return { spot: hold.spot, restTurnDeg: 0, ...(hold.armed ? { armed: true } : {}) };
}

/**
 * The request for a step's flat fold in `render`, as `folded` was read from
 * it: which host asked (`surface`: the Step pane's `diagram_step`, or
 * `pose`), its source, its record in the crease pattern's coordinates
 * (through the step's paper frame), the Diagram's look with `view`'s crease
 * lines (the pattern's pens), and its name. With no record, the
 * scene it shows, so the dialog opens on the order the step draws; with one,
 * the dialog restores it. `region` is the step's sheet, out of every pattern
 * the document holds (`layerOrderRegionOf`): the crease-pattern pane shows it
 * alone, as the step's crease-pattern picture does. `hold` is where `folded`
 * was held, which the Hold still pin starts from; null for a step that stays
 * Simulated, which stores neither a held face nor a flat fold's turn.
 */
export function stepLayerOrderRequest(
  stepId: string,
  surface: Extract<LayerOrderRequestSurface, 'diagram_step' | 'pose'>,
  style: DiagramStyle,
  view: StepLayerOrderView,
  render: FlatRender,
  folded: StepFoldSource,
  saved: StepLayerOrder | null,
  region: LayerOrderRegion,
  hold: StepLayerOrderHold | null
): LayerOrderRequest {
  const diagram = store.get().diagram;
  const number = diagram ? stepNumber(diagram, stepId) : null;
  return {
    surface,
    source: folded.source,
    region,
    record: saved ? layerOrderRecordToSource(saved.record, folded.frame) : null,
    look: diagramStepLayerOrderLook(style, render, view),
    ...(saved || !folded.scene ? {} : { shown: folded.scene }),
    ...(number !== null
      ? { name: i18n.t('panels:diagram.layerOrder.stepName', 'Step {{number}}', { number }) }
      : {}),
    ...(hold ? { held: stepHeldPin(hold) } : { rotate: false }),
  };
}

/** A step whose creases fold in 3D now, asked for its layer order: said, and nothing opens. */
export function sayStepFoldsIn3d(): void {
  toast.message(
    i18n.t(
      'toasts:diagram.layerOrder.folds3d',
      'This step’s creases fold in 3D now, and layer order works on flat folds. Refresh the step to see it.'
    )
  );
}

/** Fold the step's creases for the dialog, as a stoppable run, and build its request; or why it cannot open. */
async function openingFor(
  stepId: string,
  linked: DiagramCpSource,
  render: FlatRender,
  armHold: boolean
): Promise<StepLayerOrderOpening | DiagramCaptureOutcome | 'spatial'> {
  const start = beginStepCapture(store, stepId, false, undefined, patternOf(linked));
  if ('status' in start) return start;
  try {
    const { pattern } = start;
    const { document } = pattern;
    const sheets = await pattern.whileAlive(pattern.sheets());
    const choice = chooseStepCreases(document, linked.scope, sheets, knownCreasesOf(linked));
    if (choice.status !== 'found') return choice;
    const route = resolveFoldRoute(document, choice.creases.foldLineIds);
    if (route.kind === 'none') return { status: 'missing' };
    if (route.kind === 'spatial') return 'spatial';
    const saved = stepLayerOrderOf(linked.layerOrder);
    const origin = sheetOrigin(choice.creases);
    // With no record the dialog opens on the order the step draws: the kernel's, at the step's case, from
    // the face its picture holds (`stepOwnHold`), which its Apply keeps.
    const folded = await runStepFold(store, start, 'diagram-capture', async (runtime) =>
      stepFoldSource(runtime, route.lineIds, captureModel(document, render.side), {
        startingFace: await heldStartingFace(
          runtime,
          route.lineIds,
          stepOwnHold(linked.held, { origin })
        ),
        foldCase: saved ? 1 : render.foldCase,
      })
    );
    return {
      request: stepLayerOrderRequest(
        stepId,
        'diagram_step',
        start.style,
        pattern.layerOrderViewport(),
        render,
        folded,
        saved,
        layerOrderRegionOf(document, choice.creases),
        stepLayerOrderHold(linked, origin, armHold)
      ),
      frame: folded.frame,
      render,
      guard: stepLayerOrderGuard(start),
    };
  } catch (error) {
    return captureFailure(error);
  } finally {
    endStepCapture(store, stepId);
    // An engine of its own is not kept while the dialog is up: an Apply folds on another.
    await start.pattern.close();
  }
}

/**
 * Commit an order the dialog applied: folded as it was analysed, into the
 * step's picture in the flat pose the dialog was opened on — a step shown
 * another way comes back folded, which is what was being shown — with its
 * record, as one undo step; onto the step and pattern it was opened on, or
 * not at all. An order the kernel cannot draw writes nothing (D3).
 */
async function applyToStep(
  stepId: string,
  opening: StepLayerOrderOpening,
  applied: LayerOrderApplied,
  turnDeg?: number
): Promise<boolean> {
  if (!stillOpenedOn(stepId, opening.guard)) return false;
  const now = store.get();
  const step = now.diagram ? stepById(now.diagram, stepId) : null;
  if (step?.source?.kind !== 'cp') return false;
  const outcome = await now.captureDiagramStep(stepId, {
    scope: step.source.scope,
    known: knownCreasesOf(step.source),
    ...patternOf(step.source),
    // Turned as the dialog's Rotate left it, in the same undo step.
    render: turnedFlatRender(opening.render, turnDeg),
    kind: 'diagram-capture',
    label: APPLY_LAYER_ORDER_LABEL,
    // Held by the face the dialog's source was folded from: the step's own.
    hold: keepStepHold(step.source),
    layerOrderApplied: { applied, frame: opening.frame },
  });
  sayCaptureOutcome(outcome);
  return outcome.status === 'captured';
}

/** An Apply after the dialog's Hold still pin moved the step's hold: its turn is then always set, in the new fold's terms. */
export type HeldApply = Extract<LayerOrderDialogOutcome, { readonly held: LayerOrderHeldAnswer }>;

/**
 * Commit an Apply after the dialog's Hold still pin moved the step's hold
 * (`implementation-plans/hold-still-face.md`, P5): the face picked is held
 * for this step alone, as its own hold (`pick`) — its sheet's spot, Edit's
 * figures and the sheet's other steps never change. One capture, one undo
 * step ("Change layer order"): the dialog's source held by the face under
 * the spot — the face the dialog held, or nothing is written — its order
 * kept as it was on screen and its record saved, the picture drawn from the
 * front at the dialog's turn (its pose started over, D5). From the Step
 * pane, or from Pose, which ends its preview first and refolds on the new
 * hold once it lands: either way a capture outside Pose, as Refresh is, so
 * a step already capturing answers as a Refresh does. Onto the step and
 * pattern the dialog opened on, or not at all. Counted once it lands (P7).
 * Whether it captured.
 */
export async function applyHeldToStep(
  stepId: string,
  opening: Pick<StepLayerOrderOpening, 'frame' | 'render' | 'guard'>,
  { applied, turnDeg, held }: HeldApply
): Promise<boolean> {
  if (!stillOpenedOn(stepId, opening.guard)) return false;
  const now = store.get();
  const step = now.diagram ? stepById(now.diagram, stepId) : null;
  if (step?.source?.kind !== 'cp') return false;
  const outcome = await now.captureDiagramStep(stepId, {
    scope: step.source.scope,
    known: knownCreasesOf(step.source),
    ...patternOf(step.source),
    // Started over from the front (D5), turned as the dialog left it.
    render: turnedFlatRender({ ...opening.render, side: 'front' }, turnDeg),
    kind: 'diagram-capture',
    label: APPLY_LAYER_ORDER_LABEL,
    hold: { follow: 'pick', spot: held.spot },
    // Folded from the face the dialog held, and only that face: never a neighbour the kernel resolves the spot to.
    layerOrderApplied: {
      applied,
      frame: opening.frame,
      held: { spot: held.spot, startingFaceId: held.startingFaceId },
    },
  });
  sayCaptureOutcome(outcome);
  if (outcome.status === 'captured' && outcome.changed) {
    trackHeldFaceChanged({ via: 'dialog_diagram_step', side_changed: held.sideChanged });
  }
  return outcome.status === 'captured';
}

/** A flat pose turned to the dialog's `turnDeg`, clockwise as a step's `rotationDeg` is; as it was with none. */
export function turnedFlatRender(render: FlatRender, turnDeg: number | undefined): FlatRender {
  return turnDeg === undefined ? render : { ...render, rotationDeg: ((turnDeg % 360) + 360) % 360 };
}

/**
 * The flat pose a step shows, turned to `turnDeg`: what an Apply that only
 * turned it (`unchanged` with a turn) captures it in. Null for a step that
 * shows no flat fold — a Review… on a step shown another way — whose picture
 * the dialog's turn is not of, so it is left as it is.
 */
export function stepTurnedRender(stepId: string, turnDeg: number): FlatRender | null {
  const { diagram } = store.get();
  const step = diagram ? stepById(diagram, stepId) : null;
  const render = step?.source?.kind === 'cp' ? step.source.render : null;
  return render?.mode === 'folded-flat' ? turnedFlatRender(render, turnDeg) : null;
}

/**
 * An Apply that only turned the step's flat fold: captured again in its pose
 * turned so, its record carried (as a Refresh carries it), as one undo step
 * labelled as a pose; onto the step and pattern it was opened on, or not at
 * all.
 */
async function turnStep(
  stepId: string,
  opening: StepLayerOrderOpening,
  turnDeg: number
): Promise<boolean> {
  if (!stillOpenedOn(stepId, opening.guard)) return false;
  const render = stepTurnedRender(stepId, turnDeg);
  const now = store.get();
  const step = now.diagram ? stepById(now.diagram, stepId) : null;
  if (!render || step?.source?.kind !== 'cp') return false;
  const outcome = await now.captureDiagramStep(stepId, {
    scope: step.source.scope,
    known: knownCreasesOf(step.source),
    ...patternOf(step.source),
    render,
    kind: 'diagram-capture',
    label: TURN_STEP_LABEL,
    // The turn is of the picture the dialog showed: from the step's own face.
    hold: keepStepHold(step.source),
    ...layerOrderOf(step.source),
  });
  sayCaptureOutcome(outcome);
  return outcome.status === 'captured';
}

/** How a host opens the step's dialog: `armHold`, from the Held face row's Pick, with the Hold still pin pressed (P2). */
export interface StepLayerOrderOptions {
  readonly armHold?: boolean;
}

/**
 * Open the Layer order dialog on a step that shows a crease pattern, Edit's
 * or its own, and commit an Apply: from the
 * Step pane's Edit…, on the flat fold the step shows; or from its flag's
 * Review… (D14), whatever it is shown as while its creases fold flat, on the
 * flat fold it would show. An Apply after the Hold still pin moved holds the
 * face picked for this step alone ({@link applyHeldToStep}). Whether it
 * applied an order.
 */
export async function openDiagramStepLayerOrder(
  stepId: string,
  via: DiagramStepLayerOrderVia = 'edit',
  { armHold = false }: StepLayerOrderOptions = {}
): Promise<boolean> {
  const state = store.get();
  const step = state.diagram ? stepById(state.diagram, stepId) : null;
  if (!step || isLockedStep(step) || state.diagramReadOnly || step.source?.kind !== 'cp')
    return false;
  const linked = step.source;
  // Edit… is the Layer order row's, which only a flat fold has.
  if (via === 'edit' && linked.render.mode !== 'folded-flat') return false;
  const render = flatPoseOf(stepId, linked);
  if (!render) return false;
  const opening = await openingFor(stepId, linked, render, armHold);
  if (opening === 'spatial') {
    sayStepFoldsIn3d();
    return false;
  }
  if (!('request' in opening)) {
    sayCaptureOutcome(opening);
    return false;
  }
  // From the flag's Review…: the dialog opens on the rows that need attention (D14).
  const outcome = await openLayerOrderDialog(
    via === 'review' ? { ...opening.request, review: true } : opening.request
  );
  if (outcome.kind === 'unchanged' && outcome.turnDeg !== undefined)
    await turnStep(stepId, opening, outcome.turnDeg);
  if (outcome.kind !== 'applied') return false;
  if (outcome.held) return applyHeldToStep(stepId, opening, outcome);
  return applyToStep(stepId, opening, outcome.applied, outcome.turnDeg);
}
