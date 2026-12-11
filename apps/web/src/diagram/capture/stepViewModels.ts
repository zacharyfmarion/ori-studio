/**
 * Copy view from's two ends (`implementation-plans/diagram-copy-step-view.md`,
 * "Reading the two models"): each step's paper as a view is carried by it
 * (`StepViewEnd`), read the cheapest way there is.
 *
 * - A flat fold, from its stored picture's faces on the paper (`flatPageOf`);
 *   a linked pattern open in Pose whose picture keeps none, from the fold its
 *   pose controller holds — on a press, since holding it is a capture.
 * - A crease pattern is its render.
 * - A Fold step in 3D, from Fold's state (`readFoldStep3dView`), the Fold
 *   session retained while it is read, as Pose's own view of it is.
 * - A linked pattern in 3D open in Pose, from the fold its pose controller
 *   holds; any other, folded beside the capture session on a press, holding
 *   its own face as its picture does, freed at once and kept per step.
 *
 * Store-bound, React-free.
 */
import { ensureCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import i18n from '../../i18n';
import { heldStartingFace } from '../../lib/cpFoldRuntime';
import { FOLD_RUN_NONE } from '../../lib/foldCancellation';
import { reportError } from '../../monitoring';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { createCpCaptureRuntime } from '../../store/workspaceStore/cpFoldRuntimeBindings';
import { loadFold } from '../../workspaces/foldGateway';
import {
  isLockedStep,
  type DiagramCpSource,
  type DiagramFoldStepSource,
  type DiagramStep,
} from '../document/diagramDocument';
import { chooseStepCreases, knownCreasesOf } from './captureCreases';
import { capture3dFold, captureModel } from './captureFolded';
import { figuresGivenOrder } from './captureGivenOrder';
import { abandonOnEngineLoss, CaptureEngineLostError } from './engineLoss';
import { openLinkedPoseOf } from './openLinkedPose';
import type { DiagramPoseSpatialView } from './poseController';
import { flatPageOf, type PaperMap, type PoseCarryAbsence } from './poseCarry';
import { spatialPaperMapOf, type SpatialPaperMap } from './spatialPoseCarry';
import { sheetOrigin, stepOwnHold } from './stepHold';
import type { StepViewEnd } from './stepViewCarry';

/** Which end of a carry a step is: the step a view is copied from, or the step open in Pose it is copied onto. */
export type StepViewRole = 'source' | 'target';

/** A step's end of a carry, or how far off it is. */
export type StepViewRead =
  | { status: 'read'; end: StepViewEnd }
  /** Read on a press: it is a fold of a linked pattern, which nothing runs for a row merely shown. */
  | { status: 'on-press' }
  /** Not yet: Pose still folding the step it has open. */
  | { status: 'reading' }
  /** A Fold step's flat picture keeping no faces on the paper: a Refresh keeps them. */
  | { status: 'needs-refresh' }
  /** Its paper could not be read. */
  | { status: 'unread' };

/** What can be had without a fold: a read, or a Fold state to replay (`readStepView`). */
export type StepViewNow = StepViewRead | { status: 'replay' };

const pages = new WeakMap<DiagramStep, PaperMap | PoseCarryAbsence>();

/** A step's flat page (`flatPageOf`), parsed once per step as saved. */
function pageOf(step: DiagramStep): PaperMap | PoseCarryAbsence {
  let page = pages.get(step);
  if (page === undefined) {
    page = flatPageOf(step);
    pages.set(step, page);
  }
  return page;
}

type Mat2 = NonNullable<PaperMap['faces'][number]['map']>;

/**
 * A fold's page at a turn of `rotationDeg` clockwise (y down): each face's map
 * turned, as the turn turns its picture. A stand-in for the core's
 * `pageOfFold` (`poseCarry.ts`) until that lands, here so this compiles.
 */
export function pageAtTurn(fold: PaperMap, rotationDeg: number): PaperMap {
  const radians = (rotationDeg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  const turned = (m: Mat2): Mat2 => [
    [cos * m[0][0] - sin * m[1][0], cos * m[0][1] - sin * m[1][1]],
    [sin * m[0][0] + cos * m[1][0], sin * m[0][1] + cos * m[1][1]],
  ];
  return {
    ...fold,
    faces: fold.faces.map((face) => ({ ring: face.ring, map: face.map && turned(face.map) })),
  };
}

const read = (render: StepViewEnd['render'], model: StepViewEnd['model'] | null): StepViewRead =>
  model ? { status: 'read', end: { render, model } } : { status: 'unread' };

/**
 * A step's end of a carry as far as it can be had now, with no fold: `open`
 * is the live 3D fold of the step open in Pose, when it is the target and a
 * linked pattern (`DiagramLinkedPose.spatial`).
 */
export function stepViewNow(
  step: DiagramStep,
  role: StepViewRole,
  open: DiagramPoseSpatialView | null = null
): StepViewNow {
  const source = step.source;
  if (isLockedStep(step) || (source?.kind !== 'cp' && source?.kind !== 'fold-step'))
    return { status: 'unread' };
  const { render } = source;
  switch (render.mode) {
    case 'crease-pattern':
      return read(render, { mode: 'crease-pattern' });
    case 'folded-flat': {
      const page = pageOf(step);
      if (typeof page !== 'string') return read(render, { mode: 'folded-flat', page });
      if (page !== 'no-faces' || role === 'source') return { status: 'unread' };
      // No faces kept: a Fold step's come with a Refresh; a linked pattern's held fold is read on a press.
      return source.kind === 'fold-step' ? { status: 'needs-refresh' } : { status: 'on-press' };
    }
    case 'folded-3d': {
      if (source.kind === 'fold-step') return { status: 'replay' };
      if (role === 'source') return { status: 'on-press' };
      if (!open) return { status: 'reading' };
      const spatial = spatialPaperMapOf(open.model);
      return read(render, spatial && { mode: 'folded-3d', spatial });
    }
    default:
      return { status: 'unread' };
  }
}

/**
 * A step's end of a carry, read whatever it takes: a Fold state replayed, a
 * linked pattern folded. For a press, or a Fold step's 3D state ahead of one.
 * Never rejects: a read that failed is `unread`.
 */
export async function readStepView(step: DiagramStep, role: StepViewRole): Promise<StepViewRead> {
  try {
    const now = stepViewNow(step, role, role === 'target' ? openSpatialOf(step) : null);
    if (now.status !== 'replay' && now.status !== 'on-press') return now;
    const source = step.source;
    if (source?.kind === 'fold-step' && source.render.mode === 'folded-3d') {
      const spatial = await foldStepSpatial(source);
      return read(source.render, spatial && { mode: 'folded-3d', spatial });
    }
    if (source?.kind === 'cp' && source.render.mode === 'folded-3d') {
      const spatial = await linkedSpatial(step, source);
      return read(source.render, spatial && { mode: 'folded-3d', spatial });
    }
    if (source?.kind === 'cp' && source.render.mode === 'folded-flat') {
      // The step's fold as Pose holds it, before any turn: its page is that fold at its turn.
      const fold = (await openLinkedPoseOf(step.id)?.flatFold?.()) ?? null;
      const page = fold && pageAtTurn(fold, source.render.rotationDeg);
      return read(source.render, page && { mode: 'folded-flat', page });
    }
  } catch (error) {
    // Nothing to carry by. An engine lost is said where it is lost; anything else is ours to see.
    if (!(error instanceof CaptureEngineLostError))
      reportError(error, { surface: 'diagram-copy-view', handled: true });
  }
  return { status: 'unread' };
}

function openSpatialOf(step: DiagramStep): DiagramPoseSpatialView | null {
  return openLinkedPoseOf(step.id)?.spatial ?? null;
}

/** A Fold step's 3D state, read from Fold's session as Pose's live view reads it (`useFoldStep3dPose`). */
async function foldStepSpatial(source: DiagramFoldStepSource): Promise<SpatialPaperMap | null> {
  const fold = await loadFold();
  const session = fold.foldSession();
  const release = session.retain();
  try {
    const view = await fold.readFoldStep3dView(session, source, i18n.t.bind(i18n));
    return view ? spatialPaperMapOf(view.view.model) : null;
  } finally {
    release();
  }
}

/** Linked 3D sources already folded, by the step as saved and the pattern they were folded from. */
const folded = new WeakMap<
  DiagramStep,
  { document: OristudioCpDocumentSnapshot; spatial: SpatialPaperMap | null }
>();

/**
 * A linked pattern's 3D fold, beside the capture session: of the creases its
 * scope chooses in the pattern open, holding its own face as its picture does
 * (`stepOwnHold`), in the order Fold sent with them where it sent one, then
 * freed. Not a fold run: nothing shows it in the Folding toast, and no Stop
 * reaches it.
 */
async function linkedSpatial(
  step: DiagramStep,
  source: DiagramCpSource
): Promise<SpatialPaperMap | null> {
  const state = useWorkspaceStore.getState();
  const document = state.oristudioCpDocument?.document;
  if (!document) return null;
  const kept = folded.get(step);
  if (kept?.document === document) return kept.spatial;
  const sheets = await abandonOnEngineLoss(ensureCpSheetIndex(document));
  const choice = chooseStepCreases(document, source.scope, sheets, knownCreasesOf(source));
  if (choice.status !== 'found') return null;
  const { foldLineIds } = choice.creases;
  // Creases that fold flat now show another model than the one its camera was set on.
  if (resolveFoldRoute(document, foldLineIds).kind !== 'spatial') return null;
  const runtime = createCpCaptureRuntime(FOLD_RUN_NONE, null);
  const face = await abandonOnEngineLoss(
    heldStartingFace(
      runtime,
      foldLineIds,
      stepOwnHold(source.held, { origin: sheetOrigin(choice.creases) })
    )
  );
  const order = figuresGivenOrder(document, state.oristudioCpFoldedFigures)(foldLineIds);
  const result = await abandonOnEngineLoss(
    capture3dFold(runtime, [...foldLineIds], captureModel(document, 'front'), face, order)
  );
  if (result.status === 'refused') return null;
  try {
    const spatial = spatialPaperMapOf(result.render);
    folded.set(step, { document, spatial });
    return spatial;
  } finally {
    await runtime.free(result.handle);
  }
}
