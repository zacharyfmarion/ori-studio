/**
 * A drawn pattern on its way into the diagram: the draft becomes an asset,
 * then a picture, then a step (`diagramPatternStep.ts`), or the reason it does
 * not. Everything is made before anything lands, so a refusal, a failure or a
 * Stop changes nothing.
 */
import type { TFunction } from 'i18next';
import { trackDiagramStepAdded, trackDiagramStepShownAs } from '../../analytics';
import type { CpEditorCommit, CpEditorDraft } from '../../cp-editor/cpEditorGateway';
import { insideEvenOdd } from '../../cp-workspace/picking/polygonContains';
import { boundariesMatch } from '../../cp-workspace/regions/regionReference';
import i18n from '../../i18n';
import { humanizeError } from '../../lib/toastMessages';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  captureFailure,
  captureStepRequest,
  keptPicture,
  spreadFailure,
  type CapturedPattern,
  type DiagramCaptureOutcome,
} from '../../store/workspaceStore/diagramCapture';
import {
  ownedDiagramPattern,
  type OwnedDiagramPattern,
} from '../../store/workspaceStore/diagramPatternSources';
import {
  patternLandingRefusal,
  placePatternStep,
  type DiagramPatternTarget,
  type PatternLanding,
  type PatternLandingRefusal,
} from '../../store/workspaceStore/diagramPatternStep';
import {
  captureStep,
  type CaptureStepResult,
  type CpCaptureRuntime,
} from '../capture/captureFolded';
import { captureWords } from '../capture/captureWords';
import { firstPicture, type FirstPicture } from '../capture/firstPicture';
import { needsPose, ownedPatternStatus } from '../capture/linkStatus';
import { loadCpDocument } from '../capture/loadedCpDocument';
import { ownedPattern, type OwnedPattern } from '../capture/ownedPattern';
import { trackPoseCarry } from '../capture/poseCarryTracking';
import { stepCaptureOver } from '../capture/poseController';
import {
  sayCaptureOutcome,
  sayLayerOrderLeftBehind,
  sayPoseAgain,
  trackCapture,
} from '../capture/stepCaptureActions';
import { followSheetHold, heldSpotOf } from '../capture/stepHold';
import {
  createStep,
  ownsPattern,
  renderToShowAs,
  spreadStartsFor,
  stepById,
  type DiagramCpRender,
  type DiagramCpScope,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramHeldFace,
  type DiagramOwnedCpSource,
  type DiagramStep,
} from '../document/diagramDocument';
import { newDiagram } from '../document/newDiagram';
import { countFoldLinesDrawn } from '../foldLines/countFoldLinesDrawn';
import { stepDiagramStyle } from '../pictures/stepDiagramStyle';

const store = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };

/**
 * Land `draft` where `target` says: folded, in the pose it goes on from, as a
 * step linked there would be; a step that has a pattern already, as it is shown
 * now, but for a picture only Pose can take, which stays, out of date. `as`
 * shows it as its crease pattern instead.
 */
export async function commitPattern(
  draft: CpEditorDraft,
  signal: AbortSignal,
  target: DiagramPatternTarget,
  as?: 'crease-pattern'
): Promise<CpEditorCommit> {
  const t = i18n.t;
  const editing = target.place.kind === 'step';
  // As the button that asks for it puts it.
  const applies = editing || target.place.kind === 'fill';
  const refused = (detail: string): CpEditorCommit => ({
    status: 'refused',
    title: notLanded(applies, t),
    detail,
  });
  let asked: DiagramCpRender = UNFOLDED;
  /**
   * Where its fold or its simulation did not come out, the pattern can still be
   * shown as it is drawn. A new one has a button for that already.
   */
  const unfolded = () =>
    editing && asked.mode !== 'crease-pattern' ? { instead: asCreasePattern(applies, t) } : {};
  const ended = (outcome: DiagramCaptureOutcome): void =>
    trackCapture(outcome, asked, 'pattern_editor');
  const stopped = (): CpEditorCommit => {
    ended({ status: 'stopped' });
    return { status: 'stopped' };
  };

  // A picture the step was being given as the window opened: Apply goes on from how that leaves it.
  if (target.place.kind === 'step') await captureOver(target.place.stepId, signal);
  if (signal.aborted) return { status: 'stopped' };
  const state = store.get();
  const refusal = patternLandingRefusal(state, target);
  if (refusal) return refused(landingRefusal(refusal, t));
  // Asked about a copy with the step in it: a new one takes its spread and its pose from the steps before it.
  const made = createStep();
  const placed = placePatternStep(state.diagram ?? newDiagram(), target.place, made);
  const step = placed && stepById(placed.document, placed.stepId);
  if (!placed || !step) return refused(landingRefusal('gone', t));
  const { document: diagram } = placed;
  const was = editing && ownsPattern(step.source) ? step.source : null;
  try {
    const owned = ownedPattern(draft, diagram.assets);
    if (owned.status !== 'ready') return refused(patternRefusal(owned, t));
    // The very pattern the step has: its picture and its layer order are still its own.
    if (was?.pattern === owned.asset.id) return { status: 'unchanged' };
    const land = (link: Pick<PatternLanding, 'source' | 'picture' | 'asset'>) => {
      const before = store.get().diagram;
      const landing = { step: made, pattern: owned.asset, ...link };
      const landed = store.get().landDiagramPattern(target, landing);
      countFoldLinesDrawn('pattern_editor', before, store.get().diagram);
      return landed;
    };
    const unlanded = (status: 'unchanged' | PatternLandingRefusal): CpEditorCommit =>
      status === 'unchanged' ? { status } : refused(landingRefusal(status, t));
    if (was && !as && needsPose(step)) {
      const source = unposed(was, owned);
      const landed = land({ source, picture: step.picture });
      if (landed.status !== 'landed') return unlanded(landed.status);
      const { asset } = owned;
      if (ownedPatternStatus(source, { [asset.id]: asset }) === 'stale')
        sayPoseAgain(landed.stepId);
      if (was.layerOrder !== undefined) sayLayerOrderLeftBehind(was);
      return { status: 'committed' };
    }
    const { render, hold, carry } = pictureOf(diagram, step, owned.scope, as);
    asked = render;
    const style = stepDiagramStyle(diagram.style, step);
    const look = { style, spreadStart: spreadStartsFor(diagram, step.id).any };
    const request = {
      scope: owned.scope,
      render,
      hold,
      ...(carry?.status === 'source' ? { carry: carry.source } : {}),
    };
    const pattern = ownedDiagramPattern(store, { id: owned.asset.id, document: owned.document });
    const result = await capturePattern(draft, pattern, render, signal, (runtime, from) =>
      captureStep(runtime, captureStepRequest(from, draft.sheets, look, request, signal))
    );
    switch (result.status) {
      case 'captured':
        break;
      case 'stopped':
        return stopped();
      case 'refused':
      case 'unavailable': {
        ended(result);
        const { title, detail } = captureWords(result, t)!;
        return { status: 'refused', title, detail, ...unfolded() };
      }
      default:
        throw new Error(`The pattern gave no picture (${result.status})`);
    }
    const { source } = result;
    if (!ownsPattern(source)) throw new Error('The picture is not of the step’s own pattern');
    const kept = await keptPicture(result.captured, source.render, style);
    if (signal.aborted) return stopped();
    const landed = land({ source, ...kept });
    if (landed.status !== 'landed') return unlanded(landed.status);
    if (landed.added) trackDiagramStepAdded('pattern', 'pattern_editor');
    if (as || !editing) trackDiagramStepShownAs(as ? 'crease_pattern' : 'folded', 'pattern_editor');
    const spreadFailed = spreadFailure(kept.picture, step.picture);
    const outcome: DiagramCaptureOutcome = {
      status: 'captured',
      changed: true,
      render: source.render,
      noLayerOrder: result.noLayerOrder,
      ...(spreadFailed ? { spreadFailed } : {}),
      tooDetailed: kept.asset !== undefined,
    };
    ended(outcome);
    if (carry) trackPoseCarry('pattern_editor', carry, result.carried);
    sayCaptureOutcome(outcome);
    if (was?.layerOrder !== undefined) sayLayerOrderLeftBehind(was);
    return { status: 'committed' };
  } catch (error) {
    const failure = captureFailure(error);
    if (signal.aborted || failure.status === 'stopped') return stopped();
    ended(failure);
    const title = DOES_NOT_FOLD.has(failure.code) ? doesNotFold(t) : notLanded(applies, t);
    return { status: 'failed', title, detail: humanizeError(failure, t), ...unfolded() };
  }
}

/** Once no capture of the step runs, or `signal` says to stop waiting for it. */
function captureOver(stepId: string, signal: AbortSignal): Promise<void> {
  const stop = new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });
  return Promise.race([stepCaptureOver(stepId), stop]);
}

const UNFOLDED: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };

/** What the kernel answers of creases that have no flat fold: a word on the pattern, not a failure. */
const DOES_NOT_FOLD: ReadonlySet<string> = new Set([
  'fold_contradiction',
  'fold_disconnected',
  'fold_faces_unresolved',
  'fold_interior_cut',
  'fold_layer_search',
  'fold_same_parity',
]);

/** How the step's picture is taken: its first (`firstPicture`), or the next one of a step that has a pattern, posed as it is. */
function pictureOf(
  diagram: DiagramDocument,
  step: DiagramStep,
  scope: DiagramCpScope,
  as: 'crease-pattern' | undefined
): FirstPicture {
  const { source } = step;
  if (ownsPattern(source)) {
    const render = as ? renderToShowAs(source, as) : source.render;
    return { render, hold: followSheetHold({ held: heldOn(scope, source.held) }), carry: null };
  }
  const onSheet = (from: DiagramCpSource) =>
    boundariesMatch(from.scope.region.boundary, scope.region.boundary);
  return firstPicture(diagram, step.id, as ?? 'folded', onSheet, 'step');
}

/** A step on its new pattern with the picture of its old one, which its fingerprints tell: out of date until it is posed again. */
function unposed(
  { layerOrder: _left, ...was }: DiagramOwnedCpSource,
  { asset, scope }: Extract<OwnedPattern, { status: 'ready' }>
): DiagramOwnedCpSource {
  return { ...was, pattern: asset.id, scope, held: heldOn(scope, was.held) };
}

/** What a step holds on its new paper: a face picked for it alone is under a spot, which may be off that paper. */
function heldOn(
  { region }: DiagramCpScope,
  held: DiagramHeldFace | undefined
): DiagramHeldFace | undefined {
  const spot = heldSpotOf(held, { x: region.bounds.minX, y: region.bounds.minY });
  return spot && !insideEvenOdd(region.boundary[0] ?? [], spot) ? 'middle' : held;
}

/**
 * Take a pattern's picture. A crease pattern's on the editor's engine, from a
 * document of the capture's own there. A fold's on an engine started for it
 * and ended with it: `stop` closes the engine it runs on, and the editor's has
 * the drawing.
 */
async function capturePattern(
  draft: CpEditorDraft,
  pattern: OwnedDiagramPattern,
  render: DiagramCpRender,
  stop: AbortSignal,
  capture: (runtime: CpCaptureRuntime, from: CapturedPattern) => Promise<CaptureStepResult>
): Promise<CaptureStepResult> {
  if (render.mode !== 'crease-pattern') {
    try {
      return await pattern.fold((runtime) => capture(runtime, pattern), stop);
    } finally {
      await pattern.close();
    }
  }
  return draft.withKernel(async (client) => {
    const loaded = await loadCpDocument(client, pattern.document);
    try {
      return await capture(loaded.runtime, { ...pattern, sheetPaper: loaded.sheetPaper });
    } finally {
      await client.freeDocument(loaded.handle);
    }
  });
}

/**
 * Why a pattern with `count` sheets cannot be a step's, or null for one: what
 * the button that lands it says while it cannot.
 */
export function patternSheetsRefusal(count: number, t: TFunction): string | null {
  if (count === 1) return null;
  return count === 0
    ? t(
        'panels:diagram.pattern.noSheet',
        'No sheet of paper was found: the pattern needs a closed border'
      )
    : t(
        'panels:diagram.pattern.severalSheets',
        'A step shows one sheet of paper: delete the others'
      );
}

function doesNotFold(t: TFunction): string {
  return t('toasts:diagram.capture.refused', 'This pattern doesn’t fold');
}

/** What a button says that lands a pattern as it is drawn: in a step made for it, or one that is there (`applies`). */
export function asCreasePattern(applies: boolean, t: TFunction): string {
  return applies
    ? t('panels:diagram.pattern.applyAsCreasePattern', 'Apply as crease pattern')
    : t('panels:diagram.pattern.addAsCreasePattern', 'Add as crease pattern');
}

function notLanded(applies: boolean, t: TFunction): string {
  return applies
    ? t('panels:diagram.pattern.notApplied', 'Couldn’t apply this pattern')
    : t('panels:diagram.pattern.notAdded', 'Couldn’t add this step');
}

/** Why a pattern cannot be one a step owns. */
export function patternRefusal(
  owned: Exclude<OwnedPattern, { status: 'ready' }>,
  t: TFunction
): string {
  switch (owned.status) {
    case 'no-sheet':
      return patternSheetsRefusal(0, t)!;
    case 'several-sheets':
      return patternSheetsRefusal(owned.count, t)!;
    case 'too-large': {
      const mb = 1024 * 1024;
      return t(
        'panels:diagram.pattern.tooLarge',
        'The pattern is too large to keep in the project: it takes {{size}} MB, and a step can take {{limit}} MB',
        // Rounded up, so one just over the limit never reads as the limit.
        { size: Math.ceil((owned.bytes / mb) * 10) / 10, limit: owned.limit / mb }
      );
    }
  }
}

function landingRefusal(refusal: PatternLandingRefusal, t: TFunction): string {
  switch (refusal) {
    case 'read-only':
      return t(
        'toasts:diagram.capture.readOnly',
        'This diagram was made with a newer Ori Studio and opens read-only.'
      );
    case 'replaced':
      return t(
        'panels:diagram.pattern.replaced',
        'Another project was opened, and this pattern belongs to the one before'
      );
    case 'gone':
      return t(
        'panels:diagram.pattern.gone',
        'The step this pattern came from is gone, or shows something else now'
      );
  }
}
