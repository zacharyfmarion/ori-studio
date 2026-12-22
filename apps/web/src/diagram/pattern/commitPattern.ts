/**
 * A drawn pattern on its way into the diagram: the draft becomes an asset,
 * then a picture, then a step (`diagramPatternStep.ts`), or the reason it does
 * not. Everything is made before anything lands, so a refusal, a failure or a
 * Stop changes nothing.
 */
import type { TFunction } from 'i18next';
import { trackDiagramStepAdded } from '../../analytics';
import type { CpEditorCommit, CpEditorDraft } from '../../cp-editor/cpEditorGateway';
import { NO_HELD_SPOTS } from '../../cp-workspace/held/heldSpots';
import i18n from '../../i18n';
import { humanizeError } from '../../lib/toastMessages';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  captureFailure,
  keptPicture,
  type DiagramCaptureOutcome,
} from '../../store/workspaceStore/diagramCapture';
import {
  patternLandingRefusal,
  placePatternStep,
  type DiagramPatternTarget,
  type PatternLandingRefusal,
} from '../../store/workspaceStore/diagramPatternStep';
import { captureStep, type CaptureStepRequest } from '../capture/captureFolded';
import { loadCpDocument } from '../capture/loadedCpDocument';
import { ownedPattern, type OwnedPattern } from '../capture/ownedPattern';
import {
  sayCaptureOutcome,
  sayLayerOrderLeftBehind,
  trackCapture,
} from '../capture/stepCaptureActions';
import { followSheetHold, NEW_LINK_HOLD } from '../capture/stepHold';
import {
  createStep,
  ownsPattern,
  renderToShowAs,
  spreadStartsFor,
  stepById,
  type DiagramCpRender,
} from '../document/diagramDocument';
import { newDiagram } from '../document/newDiagram';
import { stepDiagramStyle } from '../pictures/stepDiagramStyle';
import { firstLinkPose } from '../zoom/zoomCapture';

const SHOWN_AS = 'crease-pattern';
const UNTURNED: DiagramCpRender = { mode: SHOWN_AS, rotationDeg: 0 };

/** Land `draft` where `target` says, shown as its crease pattern. */
export async function commitPattern(
  draft: CpEditorDraft,
  signal: AbortSignal,
  target: DiagramPatternTarget
): Promise<CpEditorCommit> {
  const t = i18n.t;
  const editing = target.place.kind === 'step';
  const refused = (detail: string): CpEditorCommit => ({
    status: 'refused',
    title: notLanded(editing, t),
    detail,
  });
  const ended = (outcome: DiagramCaptureOutcome): void =>
    trackCapture(outcome, UNTURNED, 'pattern_editor');
  const stopped = (): CpEditorCommit => {
    ended({ status: 'stopped' });
    return { status: 'stopped' };
  };

  const store = useWorkspaceStore.getState();
  const refusal = patternLandingRefusal(store, target);
  if (refusal) return refused(landingRefusal(refusal, t));
  // Asked about a copy with the step in it: a new one takes its turn, its spread and its frame from the steps before it.
  const made = createStep();
  const placed = placePatternStep(store.diagram ?? newDiagram(), target.place, made);
  const step = placed && stepById(placed.document, placed.stepId);
  if (!placed || !step) return refused(landingRefusal('gone', t));
  const { document: diagram, stepId } = placed;
  const was = editing && ownsPattern(step.source) ? step.source : null;
  try {
    const owned = ownedPattern(draft, diagram.assets);
    if (owned.status !== 'ready') return refused(patternRefusal(owned, t));
    // The very pattern the step has: its picture and its layer order are still its own.
    if (was?.pattern === owned.asset.id) return { status: 'unchanged' };
    const spreadStart = spreadStartsFor(diagram, stepId).any;
    const first = was ? null : firstLinkPose(diagram, stepId, SHOWN_AS, spreadStart);
    const style = stepDiagramStyle(diagram.style, step);
    const result = await capturePattern(draft, {
      document: owned.document,
      pattern: owned.asset.id,
      sheets: draft.sheets,
      scope: owned.scope,
      render: renderToShowAs(was ?? { render: first?.render ?? UNTURNED }, SHOWN_AS, spreadStart),
      style,
      spreadStart,
      hold: was ? followSheetHold(was) : NEW_LINK_HOLD,
      heldSpots: NO_HELD_SPOTS,
    });
    if (result.status !== 'captured' || !ownsPattern(result.source))
      throw new Error(`The pattern gave no picture (${result.status})`);
    const { source } = result;
    const kept = await keptPicture(result.captured, source.render, style);
    if (signal.aborted) return stopped();
    const landed = useWorkspaceStore
      .getState()
      .landDiagramPattern(target, { step: made, source, pattern: owned.asset, ...kept });
    if (landed.status === 'unchanged') return { status: 'unchanged' };
    if (landed.status !== 'landed') return refused(landingRefusal(landed.status, t));
    if (landed.added) trackDiagramStepAdded('pattern', 'pattern_editor');
    const outcome: DiagramCaptureOutcome = {
      status: 'captured',
      changed: true,
      render: source.render,
      noLayerOrder: result.noLayerOrder,
      tooDetailed: kept.asset !== undefined,
    };
    ended(outcome);
    sayCaptureOutcome(outcome);
    if (was?.layerOrder !== undefined) sayLayerOrderLeftBehind(was);
    return { status: 'committed' };
  } catch (error) {
    const failure = captureFailure(error);
    if (signal.aborted || failure.status === 'stopped') return stopped();
    ended(failure);
    return { status: 'failed', title: notLanded(editing, t), detail: humanizeError(failure, t) };
  }
}

/** Captured on the editor's engine, from a document of the capture's own there. */
function capturePattern(draft: CpEditorDraft, request: CaptureStepRequest) {
  return draft.withKernel(async (client) => {
    const loaded = await loadCpDocument(client, request.document);
    try {
      return await captureStep(loaded.runtime, { ...request, sheetPaper: loaded.sheetPaper });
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

function notLanded(editing: boolean, t: TFunction): string {
  return editing
    ? t('panels:diagram.pattern.notApplied', 'Couldn’t apply this pattern')
    : t('panels:diagram.pattern.notAdded', 'Couldn’t add this step');
}

function patternRefusal(owned: Exclude<OwnedPattern, { status: 'ready' }>, t: TFunction): string {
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
    case 'busy':
      return t(
        'panels:diagram.pattern.busy',
        'Steps are being imported into the diagram: try again in a moment'
      );
    case 'gone':
      return t(
        'panels:diagram.pattern.gone',
        'The step this pattern came from is gone, or shows something else now'
      );
  }
}
