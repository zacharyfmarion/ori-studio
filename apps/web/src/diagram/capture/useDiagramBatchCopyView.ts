import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  buildDiagramBatchCopyViewRow,
  chosenCopyViewSource,
  type DiagramCopyViewChoice,
  type DiagramCopyViewRow,
} from '../actions/diagramCopyViewActions';
import { stepById, stepNumbers, stepsOf, type DiagramStep } from '../document/diagramDocument';
import { applyViewToSteps } from './applyViewToSteps';
import { batchCopyViewStart, stepTurnedLast } from './batchCopyViewStart';
import { copyViewSourcesOf, type CopyViewSources } from './copyViewSources';
import { passedViewsKey, type SourceUnread } from './passedStepViews';
import { stepsGivenViewAhead, type StepsGivenView } from './stepsGivenView';
import { stopStepsRun } from './stepsRun';
import { isStepViewMode, stepViewModeOf, type StepViewMode } from './stepViewCarry';
import { readStepView, stepViewNow } from './stepViewModels';
import type { StepViewReads, StepViewWalk } from './stepViewWalk';
import { useDiagramLinkStatuses } from './useLinkStatus';
import { usePassing, useStepViewWalk } from './useStepViewWalk';

/** What a press came to, for as long as what it was worked out from stays as it left it (`Passing.key`). */
interface Found {
  key: string;
  came: StepsGivenView | SourceUnread;
}

/** Each step's paper as far as it can be had with no fold and no simulator, a Fold state replayed: a selection runs neither. */
const READS: StepViewReads = {
  now: (step) => stepViewNow(step, 'source'),
  replay: (step) => readStepView(step, 'source'),
};

const PREVIOUS: DiagramCopyViewChoice = { kind: 'previous' };
const NO_STEPS: readonly DiagramStep[] = [];
const NO_SOURCES: CopyViewSources = { previous: null, listed: [], toPose: null };
const NO_NUMBERS: ReadonlyMap<string, number> = new Map();

/**
 * The Step pane's Copy view from row for the steps selected, one or several,
 * `stepIds`, bound (`implementation-plans/diagram-batch-copy-view.md`): the
 * entry chosen, what Apply would come to for each step, worked out before the
 * press as it is for the step open in Pose (`useDiagramCopyView`), and Apply
 * (`applyViewToSteps`), its progress and its Stop the run's.
 *
 * Keyed by its selection (`DiagramCopyViewSection`): what the list starts on
 * ({@link useStart}) is told once for each, and a choice made by hand stays
 * until another run of steps is selected.
 */
export function useDiagramBatchCopyView(stepIds: readonly string[]): DiagramCopyViewRow {
  const { t } = useTranslation();
  const document = useWorkspaceStore((state) => state.diagram);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const run = useWorkspaceStore((state) => state.diagramStepsRun);

  const asked = useMemo((): ReadonlySet<string> => new Set(stepIds), [stepIds]);
  const steps = useMemo(
    () => (document ? stepsOf(document).filter((step) => asked.has(step.id)) : NO_STEPS),
    [document, asked]
  );
  const sources = useMemo(
    () => (document ? copyViewSourcesOf(document, asked) : NO_SOURCES),
    [document, asked]
  );
  const numbers = useMemo(() => (document ? stepNumbers(document) : NO_NUMBERS), [document]);
  const several = steps.length > 1;
  const alone = several ? null : viewModeOf(steps[0]);

  const [picked, setPicked] = useState<DiagramCopyViewChoice | null>(null);
  const start = useStart(steps, sources);
  const choice = picked ?? start;
  const chosen = useMemo(
    () => (choice ? chosenCopyViewSource(choice, sources) : null),
    [choice, sources]
  );
  const sourceId = chosen?.source.id ?? null;

  const passing = usePassing(document, sourceId, asked);
  // Not again for each picture landing while Apply captures them: the row says how far that is.
  const giving = run?.kind === 'view' && run.total > 0;
  const passed = useStepViewWalk(giving ? null : (passing?.walk ?? null), READS);
  // One step's at once, as the pane tells it; many would block the pane.
  const links = useDiagramLinkStatuses(steps, several);
  const [pressed, setPressed] = useState<Found | null>(null);
  const found = pressed && pressed.key === passing?.key ? pressed.came : null;
  const came = useMemo(
    () => stepsGivenViewAhead(steps, passed, links, found),
    [steps, passed, links, found]
  );

  const busy = useWorkspaceStore(
    ({ diagramCaptures }) =>
      (sourceId !== null && Object.hasOwn(diagramCaptures, sourceId)) ||
      isAnyCaptured(diagramCaptures, asked)
  );
  const mode = useMemo(
    () => viewModeOf(document && sourceId !== null ? stepById(document, sourceId) : null),
    [document, sourceId]
  );
  // Only where no step can be chosen: the steps selected, captured before their faces were kept, may be why.
  const nothing = sources.listed.length === 0;
  const needRefresh = useMemo(
    () =>
      nothing && several
        ? steps.filter((step) => READS.now(step).status === 'needs-refresh').length
        : 0,
    [nothing, several, steps]
  );

  const apply = useCallback(async () => {
    if (!chosen) return;
    const { source, from } = chosen;
    const came = await applyViewToSteps(
      source.id,
      stepIds,
      asked.has(source.id) ? 'selected' : from
    );
    const { diagram } = useWorkspaceStore.getState();
    if (came && diagram) setPressed({ key: passedViewsKey(diagram, source.id, asked), came });
  }, [chosen, stepIds, asked]);

  return useMemo(
    () =>
      buildDiagramBatchCopyViewRow(
        {
          alone,
          sources,
          chosen: choice,
          mode,
          came,
          numbers,
          needRefresh,
          run,
          readOnly,
          busy,
        },
        {
          t,
          choose: setPicked,
          apply: () => void apply(),
          stop: stopStepsRun,
        }
      ),
    [alone, sources, choice, mode, came, numbers, needRefresh, run, readOnly, busy, t, apply]
  );
}

/** How a step shows its paper, for a view to be given or taken; null for one that has none, or no step. */
function viewModeOf(step: DiagramStep | null | undefined): StepViewMode | null {
  const shown = step ? stepViewModeOf(step) : null;
  return shown && isStepViewMode(shown) ? shown : null;
}

function isAnyCaptured(
  captures: Readonly<Record<string, unknown>>,
  steps: ReadonlySet<string>
): boolean {
  for (const stepId in captures) if (steps.has(stepId)) return true;
  return false;
}

/**
 * The entry the list starts on for the steps selected: Previous step for one,
 * as in Pose; for several, `batchCopyViewStart`'s, null while that is worked
 * out. Told from the diagram and its edits as they are once no picture of
 * these steps is still landing, so the step just turned is found however soon
 * the run is selected after; and told once, so no edit after, an Apply among
 * them, moves it.
 */
function useStart(
  steps: readonly DiagramStep[],
  sources: CopyViewSources
): DiagramCopyViewChoice | null {
  const document = useWorkspaceStore((state) => state.diagram);
  const landing = useWorkspaceStore(({ diagramCaptures }) =>
    steps.some((step) => Object.hasOwn(diagramCaptures, step.id))
  );
  const [begin, setBegin] = useState<{ walk: () => StepViewWalk<DiagramCopyViewChoice> } | null>(
    null
  );
  const several = steps.length > 1;
  if (several && !begin && document && !landing) {
    const { past } = useWorkspaceStore.getState().diagramHistory;
    const turned = stepTurnedLast(
      past.map(({ snapshot }) => snapshot),
      document
    );
    setBegin({ walk: () => batchCopyViewStart(turned, document, steps, sources) });
  }
  const start = useStepViewWalk(begin?.walk ?? null, READS);
  return several ? start : PREVIOUS;
}
