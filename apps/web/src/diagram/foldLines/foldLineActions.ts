/**
 * Fold lines switched on or off by hand
 * (`implementation-plans/diagram-fold-lines-between-steps.md`): one step's, by
 * the Step pane's switch or its card's menu, and several's at once. Each is
 * one undo step.
 *
 * Store-bound, React-free.
 */
import { toast } from 'sonner';
import { trackDiagramFoldLinesSwitched, type DiagramFoldLinesSwitchedVia } from '../../analytics';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { inSlices } from '../capture/stepViewWalk';
import { stepById, stepNumber, stepsOf, type DiagramDocument } from '../document/diagramDocument';
import { countFoldLinesDrawn } from './countFoldLinesDrawn';
import { hasFoldLines } from './foldLineCounts';
import { foldLinesOf } from './foldLinesBetween';
import { takesFoldLines } from './foldLineSwitches';
import { foldLineNote } from './foldLineWords';

/** Switch one step's fold lines. A card's menu, unlike the pane, has nowhere to say why none was drawn: a toast does. */
export function switchStepFoldLines(
  stepId: string,
  on: boolean,
  via: DiagramFoldLinesSwitchedVia
): void {
  const { diagram: before, setDiagramFoldLines } = useWorkspaceStore.getState();
  if (!setDiagramFoldLines([stepId], on)) return;
  trackDiagramFoldLinesSwitched(on ? 'on' : 'off', via);
  if (!on) return;
  const { diagram } = useWorkspaceStore.getState();
  countFoldLinesDrawn('switch', before, diagram);
  if (via === 'card' && diagram) sayWhyNone(diagram, stepId);
}

function sayWhyNone(document: DiagramDocument, stepId: string): void {
  const step = stepById(document, stepId);
  if (!step || hasFoldLines(step)) return;
  const t = i18n.t;
  toast.message(
    t('toasts:diagram.foldLines.noneOnStep', 'No fold lines to draw on step {{number}}', {
      number: stepNumber(document, stepId),
    }),
    { description: foldLineNote(document, step, t).text }
  );
}

/**
 * Switch the fold lines of several steps; whether that changed anything.
 * Switched on, their lines are worked out a slice at a time first, so the page
 * answers meanwhile, and land together, a toast saying on how many steps.
 */
export async function switchStepsFoldLines(
  stepIds: readonly string[],
  on: boolean
): Promise<boolean> {
  const { diagram: pressedOn, diagramLoadId: loadId } = useWorkspaceStore.getState();
  if (!pressedOn) return false;
  const asked = new Set(stepIds);
  if (on) {
    const steps = stepsOf(pressedOn).filter((step) => asked.has(step.id) && takesFoldLines(step));
    await inSlices(steps, new AbortController().signal, (step) => foldLinesOf(pressedOn, step));
  }
  const { diagram: before, diagramLoadId, setDiagramFoldLines } = useWorkspaceStore.getState();
  if (diagramLoadId !== loadId || !setDiagramFoldLines(stepIds, on)) return false;
  if (!on) return true;
  const { diagram } = useWorkspaceStore.getState();
  countFoldLinesDrawn('switch', before, diagram);
  const steps = diagram ? stepsOf(diagram).filter((step) => asked.has(step.id)) : [];
  sayStepsDrawn(steps.filter(hasFoldLines).length);
  return true;
}

function sayStepsDrawn(count: number): void {
  const t = i18n.t;
  if (count === 0) {
    toast.message(t('toasts:diagram.foldLines.none', 'No fold lines to draw on these steps'));
    return;
  }
  toast.success(
    t('toasts:diagram.foldLines.drawn', {
      count,
      defaultValue_one: 'Fold lines drawn on {{count}} step',
      defaultValue_other: 'Fold lines drawn on {{count}} steps',
    })
  );
}
