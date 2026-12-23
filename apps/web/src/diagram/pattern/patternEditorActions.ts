/**
 * The Diagram's ways into the crease pattern editor: what it opens on, and
 * where what is drawn lands (`commitPattern.ts`).
 */
import { dialogOpener } from '../../components/ui/useModalDialog';
import {
  openCpEditor,
  type CpEditorPattern,
  type CpEditorRequest,
} from '../../cp-editor/cpEditorGateway';
import type { CpGatePolicy } from '../../cp-workspace/diagnostics/checkGate';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { editPattern } from '../../store/workspaceStore/diagramPatternSources';
import { diagramFillAnchor } from '../../store/workspaceStore/diagramState';
import {
  diagramPatternTarget,
  placePatternStep,
  type DiagramPatternPlace,
  type DiagramPatternTarget,
} from '../../store/workspaceStore/diagramPatternStep';
import { simulatedSaveNow } from '../capture/openLinkedPose';
import {
  createStep,
  isLockedStep,
  ownsPattern,
  stepById,
  stepNumber,
  type DiagramDocument,
} from '../document/diagramDocument';
import { newDiagram } from '../document/newDiagram';
import { stepCard, stepDetail } from '../stepCard';
import { commitPattern, patternSheetsRefusal } from './commitPattern';
import {
  ownPattern,
  previousPattern,
  settledPreviousPattern,
  type PreviousPattern,
} from './previousPattern';

/** A step holds a pattern that folds flat. What the check cannot decide is let through. */
const STEP_CHECKS: CpGatePolicy = {
  numberOfFolds: 'block',
  maekawa: 'block',
  kawasaki: 'block',
  bigLittleBig: 'block',
  vertexClosure: 'block',
  interiorBorder: 'warn',
  checkFailed: 'warn',
  undecided: 'ignore',
  unexamined: 'ignore',
};

/**
 * Draw pattern…: an empty step's pattern (`stepId`) — the extra step's is a new
 * step's at the end — or by Add step's rule a new step's or the selected empty
 * step's. It goes on from the pattern of the step before, if one has any. Focus
 * goes back to `opener`.
 */
export async function drawPattern(
  stepId?: string,
  opener: HTMLElement | null = dialogOpener()
): Promise<void> {
  const store = useWorkspaceStore.getState();
  if (store.diagramReadOnly) return;
  const target = diagramPatternTarget(
    store,
    stepId === undefined ? undefined : diagramFillAnchor(store, stepId)
  );
  await openOn(target, startBefore(store.diagram, target.place), opener);
}

/**
 * Edit Pattern…: the pattern the step owns, which Apply puts back into it. The
 * step stays open in Pose or Annotate behind the window. Focus goes back to
 * `opener`.
 */
export async function editStepPattern(
  stepId: string,
  opener: HTMLElement | null = dialogOpener()
): Promise<void> {
  const store = useWorkspaceStore.getState();
  const { diagram, diagramReadOnly } = store;
  const step = diagram && stepById(diagram, stepId);
  if (!step || diagramReadOnly || isLockedStep(step) || !ownsPattern(step.source)) return;
  const document = ownPattern(step.source, diagram);
  if (!document) return;
  // Asked from a card that is not the selected one: the keys go on from it as the window closes.
  store.selectDiagramStep(stepId);
  // A fold set by hand in Pose and not saved yet: Apply goes on from the step as saved.
  simulatedSaveNow(stepId);
  const target = diagramPatternTarget(store, { kind: 'step', stepId });
  await openOn(target, { kind: 'step', document }, opener);
}

/** Open the editor on `start`, for what is drawn to land at `target`. */
async function openOn(
  target: DiagramPatternTarget,
  start: CpEditorRequest['start'],
  opener: HTMLElement | null
): Promise<void> {
  const t = i18n.t;
  const store = useWorkspaceStore.getState();
  // The view a point is being picked in stays behind the window.
  store.setDiagramAnchorPick(null);
  const { place } = target;
  const number = numberIn(store.diagram ?? newDiagram(), place);
  const edits = place.kind === 'step';
  const applies = edits || place.kind === 'fill';
  // The Step pane's list of picture verbs, opened from one of its rows: Draw
  // Pattern…'s goes once the step has a pattern, and the list stays.
  const verbs =
    !edits && opener?.matches('[data-action]')
      ? opener.closest<HTMLElement>('[role="group"]')
      : null;
  let landed = false;
  await openCpEditor({
    surface: 'diagram',
    title: edits
      ? t('dialogs:drawPattern.editTitle', 'Edit pattern')
      : t('dialogs:drawPattern.title', 'Draw pattern'),
    subject:
      number === null ? undefined : t('panels:diagram.card.number', 'Step {{number}}', { number }),
    start,
    commitLabel: applies
      ? t('dialogs:drawPattern.apply', 'Apply')
      : t('panels:diagram.header.addStep', 'Add step'),
    discardMessage: t(
      'dialogs:drawPattern.discard',
      'Your changes to this pattern aren’t in the diagram yet. Close and discard them?'
    ),
    gate: {
      checks: STEP_CHECKS,
      blockedReason: applies
        ? t('dialogs:drawPattern.fixToApply', 'Fix the foldability errors to apply this pattern')
        : t('dialogs:drawPattern.fixToAdd', 'Fix the foldability errors to add this step'),
      condition: ({ sheetCount }) => patternSheetsRefusal(sheetCount, t),
    },
    commit: async (draft, signal, instead) => {
      const as = instead ? 'crease-pattern' : undefined;
      const ending = await commitPattern(draft, signal, target, as);
      landed = ending.status === 'committed';
      return ending;
    },
    returnFocus: () => {
      if (landed && !edits) {
        const { diagramSelectedStepId: selected } = useWorkspaceStore.getState();
        const verb = verbs?.querySelector<HTMLElement>('[data-action]:not(:disabled)');
        const shown = verb ?? (selected !== null ? stepCard(selected) : null) ?? stepDetail();
        if (shown) return shown;
      }
      if (opener?.isConnected) return opener;
      return 'stepId' in place ? (stepCard(place.stepId) ?? stepDetail()) : null;
    },
  });
}

/** The pattern before `place` for a new one to go on from, or nothing. */
function startBefore(
  diagram: DiagramDocument | null,
  place: DiagramPatternPlace
): CpEditorRequest['start'] {
  const edit = editPattern({ get: useWorkspaceStore.getState, set: useWorkspaceStore.setState });
  const found = previousPattern(diagram, place, edit);
  if (found === null) return { kind: 'empty' };
  if (found !== 'unsettled') return { kind: 'previous', ...fromStep(found) };
  const find = async () => {
    const settled = await settledPreviousPattern(diagram, place, edit);
    return settled && fromStep(settled);
  };
  return { kind: 'previous', find };
}

function fromStep({ document, number, changed }: PreviousPattern): CpEditorPattern {
  const t = i18n.t;
  const byline = changed
    ? t('dialogs:drawPattern.fromStepChanged', 'from step {{number}}, changed in Edit since', {
        number,
      })
    : t('dialogs:drawPattern.fromStep', 'from step {{number}}', { number });
  return { document, byline };
}

/** The number of the step a pattern at `place` is drawn for. */
function numberIn(diagram: DiagramDocument, place: DiagramPatternPlace): number | null {
  const placed = placePatternStep(diagram, place, createStep());
  return placed && stepNumber(placed.document, placed.stepId);
}
