/**
 * Copy view from's two ends (`implementation-plans/diagram-copy-step-view.md`,
 * "Reading the two models"): each step's paper as a view is carried by it
 * (`StepViewEnd`), read the cheapest way there is.
 *
 * - A flat fold, from its stored picture's faces on the paper (`flatPageOf`);
 *   a crease pattern's open in Pose whose picture keeps none — a drawing from
 *   before they were kept, or a picture alone, an image or a fixed drawing —
 *   from the fold its pose controller holds: on a press, since holding it is
 *   a capture.
 * - A crease pattern is its render, and so is a simulated step
 *   (`carriedExactly`).
 * - A Fold step in 3D, from Fold's state (`readFoldStep3dView`), the Fold
 *   session retained while it is read, as Pose's own view of it is.
 * - A crease pattern in 3D, Edit's or the step's own, open in Pose, from the
 *   fold its live view draws; with none there yet, or as a source, folded
 *   beside the capture session on a press, holding its own face as its
 *   picture does, freed at once and kept per step.
 *
 * The step a view is copied onto is held first when Apply cannot pose what
 * its picture shows (`viewHeldBy`).
 *
 * Store-bound, React-free.
 */
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import i18n from '../../i18n';
import { heldStartingFace } from '../../lib/cpFoldRuntime';
import { reportError } from '../../monitoring';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { editPattern, stepPattern } from '../../store/workspaceStore/diagramPatternSources';
import { loadFold } from '../../workspaces/foldGateway';
import {
  isLockedStep,
  ownsPattern,
  type DiagramCpSource,
  type DiagramFoldStepSource,
  type DiagramStep,
} from '../document/diagramDocument';
import { viewHeldBy } from './applyView';
import { chooseStepCreases, knownCreasesOf } from './captureCreases';
import { capture3dFold, captureModel } from './captureFolded';
import { CaptureEngineLostError } from './engineLoss';
import type { DiagramLinkStatus } from './linkStatus';
import { openLinkedPoseOf, openSimulatorOf } from './openLinkedPose';
import type { DiagramPattern } from './patternSource';
import type { DiagramPoseSpatialView } from './poseController';
import { flatPageOf, pageOfFold } from './poseCarry';
import { spatialPaperMapOf, type SpatialPaperMap } from './spatialPoseCarry';
import { sheetOrigin, stepOwnHold } from './stepHold';
import type { StepViewEnd } from './stepViewCarry';
import { linkStatusNow } from './useLinkStatus';

const store = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };

/** Which end of a carry a step is: the step a view is copied from, or the step open in Pose it is copied onto. */
export type StepViewRole = 'source' | 'target';

/** A step's end of a carry, or how far off it is. */
export type StepViewRead =
  | { status: 'read'; end: StepViewEnd }
  /** Read on a press: it is a fold of a crease pattern, which nothing runs for a row merely shown. */
  | { status: 'on-press' }
  /**
   * A Refresh first: a flat picture keeping no faces on the paper, which a
   * Refresh keeps, that no pose controller holds the fold of; or the step a
   * view is copied onto, its link out of date, so its picture is not of what
   * Apply would pose.
   */
  | { status: 'needs-refresh' }
  /** The step a view is copied onto is Simulated, folded part way, and only Pose has its model (`viewHeldBy`). */
  | { status: 'needs-pose' }
  /** Its paper could not be read, or the step it is cannot be posed. */
  | { status: 'unread' };

/** What can be had without a fold: a read, or a Fold state to replay (`readStepView`). */
export type StepViewNow = StepViewRead | { status: 'replay' };

/** What the step a view is copied onto has live beside its saved self. */
export interface StepViewLive {
  /** The live 3D fold Pose draws of its crease pattern (`DiagramLinkedPose.spatial`); null for none yet. */
  open: DiagramPoseSpatialView | null;
  /** How its link stands now (`linkStatusNow`); null for a step that is not linked. */
  link: DiagramLinkStatus | null;
  /** Pose's simulator is up on it, shown as Simulated (`openSimulatorOf`): it has the model, whatever the step keeps. */
  simulating?: boolean;
}

const NOTHING_LIVE: StepViewLive = { open: null, link: null };

const read = (render: StepViewEnd['render'], model: StepViewEnd['model'] | null): StepViewRead =>
  model ? { status: 'read', end: { render, model } } : { status: 'unread' };

/**
 * A step's end of a carry as far as it can be had now, with no fold. `live`
 * is what the step a view is copied onto has live: its fold in Pose, and how
 * its link stands, which holds it first (see the module's comment).
 */
export function stepViewNow(
  step: DiagramStep,
  role: StepViewRole,
  live: StepViewLive = NOTHING_LIVE
): StepViewNow {
  const source = step.source;
  if (isLockedStep(step) || (source?.kind !== 'cp' && source?.kind !== 'fold-step'))
    return { status: 'unread' };
  const { render } = source;
  const held = role === 'target' ? viewHeldBy(render, live.link, live.simulating) : null;
  if (held) return { status: held };
  switch (render.mode) {
    case 'crease-pattern':
    case 'simulated':
      return read(render, { mode: render.mode });
    case 'folded-flat': {
      // A picture alone keeps no faces, nor would a Refresh: a crease pattern open in Pose holds its fold.
      if (step.picture?.kind !== 'scene') {
        return role === 'target' && source.kind === 'cp'
          ? { status: 'on-press' }
          : { status: 'unread' };
      }
      const page = flatPageOf(step);
      if (typeof page !== 'string') return read(render, { mode: 'folded-flat', page });
      if (page !== 'no-faces') return { status: 'unread' };
      // No faces kept: they come with a Refresh; the held fold of a crease pattern open in Pose is read on a press.
      return { status: role === 'target' && source.kind === 'cp' ? 'on-press' : 'needs-refresh' };
    }
    case 'folded-3d': {
      if (source.kind === 'fold-step') return { status: 'replay' };
      // No live view to read, as a source or before Pose draws one: folded beside it on a press.
      if (role === 'source' || !live.open) return { status: 'on-press' };
      const spatial = spatialPaperMapOf(live.open.model);
      return read(render, spatial && { mode: 'folded-3d', spatial });
    }
    default:
      return { status: 'unread' };
  }
}

/**
 * A step's end of a carry, read whatever it takes: a Fold state replayed, a
 * crease pattern folded. For a press, or a Fold step's 3D state ahead of one.
 * Never rejects: a read that failed is `unread`.
 */
export async function readStepView(step: DiagramStep, role: StepViewRole): Promise<StepViewRead> {
  try {
    const live: StepViewLive =
      role === 'target'
        ? {
            open: openLinkedPoseOf(step.id)?.spatial ?? null,
            link: linkStatusNow(step),
            simulating: openSimulatorOf(step.id) !== null,
          }
        : NOTHING_LIVE;
    const now = stepViewNow(step, role, live);
    if (now.status !== 'replay' && now.status !== 'on-press') return now;
    const source = step.source;
    if (source?.kind === 'fold-step' && source.render.mode === 'folded-3d') {
      const spatial = await foldStepSpatial(source);
      return read(source.render, spatial && { mode: 'folded-3d', spatial });
    }
    if (source?.kind === 'cp' && source.render.mode === 'folded-3d') {
      const spatial = await patternSpatial(step, source);
      return read(source.render, spatial && { mode: 'folded-3d', spatial });
    }
    if (source?.kind === 'cp' && source.render.mode === 'folded-flat') {
      // The step's fold as Pose holds it, before any turn: its page is that fold at its turn.
      const fold = (await openLinkedPoseOf(step.id)?.flatFold?.()) ?? null;
      const page = fold && pageOfFold(fold, source.render.rotationDeg);
      return read(source.render, page && { mode: 'folded-flat', page });
    }
  } catch (error) {
    // Nothing to carry by. An engine lost is said where it is lost; anything else is ours to see.
    if (!(error instanceof CaptureEngineLostError))
      reportError(error, { surface: 'diagram-copy-view', handled: true });
  }
  return { status: 'unread' };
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

/** Crease patterns already folded in 3D, by the step as saved and the pattern they were folded from. */
const folded = new WeakMap<
  DiagramStep,
  { document: OristudioCpDocumentSnapshot; spatial: SpatialPaperMap | null }
>();

/**
 * A crease pattern's 3D fold, beside the capture session: of Edit's pattern as
 * it is open, or of the step's own, on the engine Pose keeps for it while the
 * step is open there, and otherwise on one for this read alone.
 */
async function patternSpatial(
  step: DiagramStep,
  source: DiagramCpSource
): Promise<SpatialPaperMap | null> {
  const posed = openLinkedPoseOf(step.id)?.simulatorPattern;
  if (posed) return posed.on((pattern) => spatialFrom(pattern, step, source));
  const pattern = ownsPattern(source) ? stepPattern(store, source.pattern) : editPattern(store);
  if (!pattern) return null;
  try {
    return await spatialFrom(pattern, step, source);
  } finally {
    await pattern.close();
  }
}

/**
 * The fold itself: of the creases the step's scope chooses in `pattern`,
 * holding its own face as its picture does (`stepOwnHold`), in the order Fold
 * sent with them where it sent one, then freed. Not a fold run: nothing shows
 * it in the Folding toast, and no Stop reaches it.
 */
async function spatialFrom(
  pattern: DiagramPattern,
  step: DiagramStep,
  source: DiagramCpSource
): Promise<SpatialPaperMap | null> {
  const { document } = pattern;
  const kept = folded.get(step);
  if (kept?.document === document) return kept.spatial;
  const givenOrder = pattern.givenOrder();
  const sheets = await pattern.whileAlive(pattern.sheets());
  const choice = chooseStepCreases(document, source.scope, sheets, knownCreasesOf(source));
  if (choice.status !== 'found') return null;
  const { foldLineIds } = choice.creases;
  // Creases that fold flat now show another model than the one its camera was set on.
  if (resolveFoldRoute(document, foldLineIds).kind !== 'spatial') return null;
  const runtime = pattern.runtime();
  const face = await pattern.whileAlive(
    heldStartingFace(
      runtime,
      foldLineIds,
      stepOwnHold(source.held, { origin: sheetOrigin(choice.creases) })
    )
  );
  const order = givenOrder?.(foldLineIds) ?? null;
  const result = await pattern.whileAlive(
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
