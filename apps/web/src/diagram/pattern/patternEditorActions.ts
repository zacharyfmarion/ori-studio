/**
 * The Diagram's ways into the crease pattern editor: what it opens on, and
 * where what is drawn lands (`commitPattern.ts`).
 */
import { dialogOpener } from '../../components/ui/useModalDialog';
import { openCpEditor } from '../../cp-editor/cpEditorGateway';
import type { CpGatePolicy } from '../../cp-workspace/diagnostics/checkGate';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  diagramPatternTarget,
  placePatternStep,
  type DiagramPatternPlace,
} from '../../store/workspaceStore/diagramPatternStep';
import { createStep, stepNumber, type DiagramDocument } from '../document/diagramDocument';
import { newDiagram } from '../document/newDiagram';
import { stepCard } from '../stepCard';
import { commitPattern, patternSheetsRefusal } from './commitPattern';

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

/** Draw pattern…: a new step's pattern, or the selected empty step's, by Add step's rule. */
export async function drawPattern(): Promise<void> {
  const t = i18n.t;
  const store = useWorkspaceStore.getState();
  if (store.diagramReadOnly) return;
  // The view a point is being picked in stays behind the window.
  store.setDiagramAnchorPick(null);
  const target = diagramPatternTarget(store);
  const { place } = target;
  const number = numberIn(store.diagram ?? newDiagram(), place);
  const fills = place.kind === 'fill';
  const opener = dialogOpener();
  let landed = false;
  await openCpEditor({
    surface: 'diagram',
    title: t('dialogs:drawPattern.title', 'Draw pattern'),
    subject:
      number === null ? undefined : t('panels:diagram.card.number', 'Step {{number}}', { number }),
    start: { kind: 'empty' },
    commitLabel: fills
      ? t('dialogs:drawPattern.apply', 'Apply')
      : t('panels:diagram.header.addStep', 'Add step'),
    discardMessage: t(
      'dialogs:drawPattern.discard',
      'Your changes to this pattern aren’t in the diagram yet. Close and discard them?'
    ),
    gate: {
      checks: STEP_CHECKS,
      blockedReason: fills
        ? t('dialogs:drawPattern.fixToApply', 'Fix the foldability errors to apply this pattern')
        : t('dialogs:drawPattern.fixToAdd', 'Fix the foldability errors to add this step'),
      condition: ({ sheetCount }) => patternSheetsRefusal(sheetCount, t),
    },
    commit: async (draft, signal) => {
      const ending = await commitPattern(draft, signal, target);
      landed = ending.status === 'committed';
      return ending;
    },
    returnFocus: () => {
      const { diagramSelectedStepId: selected } = useWorkspaceStore.getState();
      const card = landed && selected !== null ? stepCard(selected) : null;
      if (card) return card;
      if (opener?.isConnected) return opener;
      return 'stepId' in place ? stepCard(place.stepId) : null;
    },
  });
}

/** The number of the step a pattern at `place` is drawn for. */
function numberIn(diagram: DiagramDocument, place: DiagramPatternPlace): number | null {
  const placed = placePatternStep(diagram, place, createStep());
  return placed && stepNumber(placed.document, placed.stepId);
}
