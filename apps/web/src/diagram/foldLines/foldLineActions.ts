/**
 * Fold lines switched on or off by hand
 * (`implementation-plans/diagram-fold-lines-between-steps.md`): one step's, by
 * the Step pane's switch or its card's menu, several's at once, and every
 * step's, by the diagram's own switch; and what its author answers, asked
 * whether to draw them at all. Each is one undo step.
 *
 * Store-bound, React-free.
 */
import { toast } from 'sonner';
import {
  trackDiagramFoldLinesAsked,
  trackDiagramFoldLinesSwitched,
  type DiagramFoldLinesAnswer,
  type DiagramFoldLinesDrawnVia,
  type DiagramFoldLinesSwitchedVia,
} from '../../analytics';
import i18n from '../../i18n';
import { formatStepCount } from '../../lib/steps/stepRanges';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { WorkspaceState } from '../../store/workspaceStore/types';
import { needRefreshReason } from '../actions/diagramCopyViewActions';
import { inSlices } from '../capture/stepViewWalk';
import {
  stepById,
  stepNumber,
  stepsOf,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { countFoldLinesDrawn } from './countFoldLinesDrawn';
import { hasFoldLines } from './foldLineCounts';
import { foldLinesOf, type NoFoldLines } from './foldLinesBetween';
import { takesFoldLines, waitsForFoldLines } from './foldLineSwitches';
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
 * Draw the fold lines of the steps `which` picks, by `commit`; whether that
 * changed anything. They are worked out a slice at a time first, so the page
 * answers meanwhile, and land together.
 */
async function drawFoldLines(
  via: DiagramFoldLinesDrawnVia,
  which: (step: DiagramStep, document: DiagramDocument) => boolean,
  commit: (store: WorkspaceState) => boolean
): Promise<boolean> {
  const { diagram: asked, diagramLoadId: loadId } = useWorkspaceStore.getState();
  if (asked) {
    const steps = stepsOf(asked).filter((step) => takesFoldLines(step) && which(step, asked));
    await inSlices(steps, new AbortController().signal, (step) => foldLinesOf(asked, step));
  }
  const store = useWorkspaceStore.getState();
  if (store.diagramLoadId !== loadId || !commit(store)) return false;
  countFoldLinesDrawn(via, store.diagram, useWorkspaceStore.getState().diagram);
  return true;
}

/** Switch the fold lines of several steps; whether that changed anything. A toast says on how many they were drawn. */
export async function switchStepsFoldLines(
  stepIds: readonly string[],
  on: boolean
): Promise<boolean> {
  if (!on) return useWorkspaceStore.getState().setDiagramFoldLines(stepIds, false);
  const asked = new Set(stepIds);
  const isAsked = ({ id }: DiagramStep) => asked.has(id);
  const drawn = await drawFoldLines('switch', isAsked, (store) =>
    store.setDiagramFoldLines(stepIds, true)
  );
  if (drawn) sayStepsDrawn(isAsked);
  return drawn;
}

/** The diagram's own switch: every step's fold lines, and those of the steps to come. Whether that changed anything. */
export async function switchAllFoldLines(on: boolean): Promise<boolean> {
  const switched = on
    ? await drawFoldLines('switch', takesFoldLines, (store) => store.setDiagramAllFoldLines(true))
    : useWorkspaceStore.getState().setDiagramAllFoldLines(false);
  if (!switched) return false;
  trackDiagramFoldLinesSwitched(on ? 'on' : 'off', 'diagram');
  if (on) sayStepsDrawn(takesFoldLines);
  return true;
}

/**
 * Say on how many of the steps `which` picks there are fold lines, and how
 * many need a Refresh first; nothing where it picks none.
 */
function sayStepsDrawn(which: (step: DiagramStep) => boolean): void {
  const { diagram } = useWorkspaceStore.getState();
  if (!diagram) return;
  const steps = stepsOf(diagram).filter(which);
  if (steps.length === 0) return;
  const t = i18n.t;
  const count = steps.filter(hasFoldLines).length;
  const old = steps.filter((step) => whyNoneOn(diagram, step) === 'needs-refresh').length;
  const description = old > 0 ? needRefreshReason(t, formatStepCount(old, t), old) : undefined;
  if (count === 0) {
    toast.message(t('toasts:diagram.foldLines.none', 'No fold lines to draw on these steps'), {
      description,
    });
    return;
  }
  toast.success(
    t('toasts:diagram.foldLines.drawn', {
      count,
      defaultValue_one: 'Fold lines drawn on {{count}} step',
      defaultValue_other: 'Fold lines drawn on {{count}} steps',
    }),
    { description }
  );
}

function whyNoneOn(document: DiagramDocument, step: DiagramStep): NoFoldLines | null {
  const lines = foldLinesOf(document, step);
  return 'none' in lines ? lines.none : null;
}

/**
 * What the author answers, asked whether to draw fold lines at all: yes or no
 * is their setting from now on, and yes draws them on the steps that waited to
 * hear it. Closed, they are asked again once the app is next opened.
 */
export async function answerFoldLineQuestion(answer: DiagramFoldLinesAnswer): Promise<void> {
  const { putOffDiagramAutoFoldLines, setDiagramAutoFoldLines } = useSettingsStore.getState();
  if (answer === 'closed') putOffDiagramAutoFoldLines();
  else setDiagramAutoFoldLines(answer === 'yes');
  useWorkspaceStore.getState().closeDiagramFoldLineQuestion();
  trackDiagramFoldLinesAsked(answer);
  if (answer !== 'yes') return;
  await drawFoldLines(
    'question',
    (step, document) => waitsForFoldLines(document, step),
    (store) => store.drawWaitingDiagramFoldLines()
  );
}
