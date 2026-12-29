/**
 * Copy view from's Apply on the steps selected, one or several, with none open
 * in Pose (`implementation-plans/diagram-batch-copy-view.md`): one step's view
 * passed along to each of them (`passedStepViews.ts`), as one undo step.
 *
 * - What each gets is worked out first, every step on the way read whatever
 *   it takes: one given the view in 3D is replayed, or folded, to be read, and
 *   a simulated one its model put back.
 * - A step that only needs turning has its picture turned as it is
 *   (`turnedFlatPicture.ts`), all of them in one edit. The others are
 *   captured again one at a time, as a Refresh captures them
 *   (`captureSteps`).
 * - A step that cannot take the view is left as it is, and said; one the
 *   user has changed meanwhile is left as they made it.
 *
 * It is a run, as a Refresh is (`stepsRun.ts`): one at a time, and its Stop
 * keeps what is done.
 *
 * Store-bound, React-free.
 */
import { toast } from 'sonner';
import { trackDiagramViewCopied, type DiagramViewCopiedFrom } from '../../analytics';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { stepsLeftLines } from '../actions/diagramCopyViewActions';
import {
  posedRenderOf,
  stepById,
  stepNumbers,
  stepsOf,
  type CapturedLink,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { applyDiagramFoldStepView } from '../fold/foldStepActions';
import { foldLinesOf } from '../foldLines/foldLinesBetween';
import { drawsFoldLines } from '../foldLines/foldLineSwitches';
import {
  APPLY_VIEW_LABEL,
  lightAlike,
  spreadAlike,
  viewHeldBy,
  withAppliedView,
} from './applyView';
import {
  captureSteps,
  editSheetsFor,
  keptForLayerOrder,
  ownPatternsFirst,
  sayLayerOrderLostSteps,
  type StepCaptures,
  type StepsCaptured,
} from './captureQueue';
import {
  passedStepViews,
  type PassedStepView,
  type PassedStepViews,
  type SourceUnread,
} from './passedStepViews';
import { cardsBetween } from './stepCards';
import { keepStepHold } from './stepHold';
import { dropStepSolutionCursor } from './stepSolutionCursor';
import {
  countOf,
  stepGivenView,
  stepsLeft,
  type StepGivenView,
  type StepsGivenView,
} from './stepsGivenView';
import { beginStepsRun, type StepsRun } from './stepsRun';
import { isStepViewMode, stepViewModeOf } from './stepViewCarry';
import { readStepView, stepViewNow } from './stepViewModels';
import { inSlices, startedWalk } from './stepViewWalk';
import { turnedInPlace } from './turnedFlatPicture';
import { linkStatusNow } from './useLinkStatus';
import { viewCopiedRender } from './viewCopied';

/** The view a step is to be given, as it was passed along to it. */
type ViewToGive = Extract<PassedStepView, { kind: 'view' }>;

/** A view given to several steps: what it was worked out from, and what came of it. */
interface ViewGiven {
  /** The diagram as it was worked out from. */
  readonly document: DiagramDocument;
  readonly views: ReadonlyMap<string, PassedStepView>;
  readonly came: StepsGivenView;
  readonly captured: Pick<StepsCaptured, 'kept' | 'lost'>;
}

/**
 * Give the view of the step `sourceId`, chosen as `from`, to the steps of
 * `stepIds`, the selection, but itself, and say in one toast what came of it:
 * of one step selected, only what kept it from the view. What each step
 * came to, for the row it was pressed on: why, when the source's own view
 * could not be read (`SourceUnread`), and null when there is nothing to say —
 * another run is going, the diagram opens read-only, or it was stopped or
 * taken back before it had done anything.
 */
export async function applyViewToSteps(
  sourceId: string,
  stepIds: Iterable<string>,
  from: DiagramViewCopiedFrom
): Promise<StepsGivenView | SourceUnread | null> {
  const { diagram, diagramReadOnly } = useWorkspaceStore.getState();
  if (!diagram || diagramReadOnly) return null;
  const selected = [...stepIds];
  const asked = new Set(selected.filter((stepId) => stepId !== sourceId));
  const run = beginStepsRun('view', APPLY_VIEW_LABEL, stepsToRead(diagram, sourceId, asked));
  if (!run) return null;
  let given: ViewGiven | SourceUnread | null;
  try {
    given = await giveView(run, sourceId, asked);
  } finally {
    run.end();
  }
  if (!given || typeof given === 'string') return given;
  if (!run.stands()) return null;
  sayViewGiven(sourceId, given, { stopped: run.signal.aborted, alone: selected.length === 1 });
  trackViewGiven(sourceId, from, given);
  return given.came;
}

/**
 * How many steps it says it has to do from the start: with a source in 3D or
 * Simulated, those asked for shown so that their links let take a view, each
 * model read before any is given it. None else: what only turns is done at
 * once, and what has to be captured is counted once that is told.
 */
function stepsToRead(
  document: DiagramDocument,
  sourceId: string,
  asked: ReadonlySet<string>
): number {
  const source = stepById(document, sourceId);
  const mode = source && stepViewModeOf(source);
  if (mode !== 'folded-3d' && mode !== 'simulated') return 0;
  return stepsOf(document).filter((step) => {
    const taking = asked.has(step.id) && stepViewModeOf(step) === mode;
    const render = taking ? posedRenderOf(step.source) : null;
    return render && !viewHeldBy(render, linkStatusNow(step));
  }).length;
}

async function giveView(
  run: StepsRun,
  sourceId: string,
  asked: ReadonlySet<string>
): Promise<ViewGiven | SourceUnread | null> {
  const askedOf = (document: DiagramDocument) =>
    stepsOf(document).filter((step) => asked.has(step.id));
  // Whether a step can take the view is its link's to say, told against Edit's sheets.
  const pressedOn = useWorkspaceStore.getState().diagram;
  await editSheetsFor(pressedOn ? askedOf(pressedOn) : []);
  const document = useWorkspaceStore.getState().diagram;
  if (!document || run.signal.aborted) return null;
  const passed = await passedAlong(document, sourceId, asked, run.signal);
  if (!passed) return null;
  if (passed.status !== 'passed') return passed.status;
  const { views } = passed;

  const steps = new Map(askedOf(document).map((step) => [step.id, step]));
  const came = new Map<string, StepGivenView>();
  /** Whether a step is still as its view was worked out from: one that is not is the user's, and left. */
  const unchanged = (now: DiagramStep): boolean => {
    const was = steps.get(now.id);
    return was?.source === now.source && was?.picture === now.picture;
  };
  /** The view a step takes, its link standing as it does now; null for one that takes none, which is noted. */
  const viewFor = (step: DiagramStep): ViewToGive | null => {
    const view = views.get(step.id);
    if (!view) return null;
    const becomes = stepGivenView(step, view, linkStatusNow(step));
    if (becomes === 'given' && view.kind === 'view') return view;
    came.set(step.id, becomes);
    return null;
  };

  const turned = new Map<string, CapturedLink>();
  const others: string[] = [];
  const workedOut = await inSlices([...steps.values()], run.signal, (step) => {
    const view = viewFor(step);
    const turn = view && turnedTo(step, view.render);
    if (turn) {
      turned.set(step.id, turn);
      // Worked out here, a slice at a time, for the one edit that lands them all.
      if (drawsFoldLines(document, step.id))
        foldLinesOf(document, { ...step, source: turn.source, picture: turn.picture });
    } else if (view) others.push(step.id);
  });
  if (!workedOut) return null;

  for (const stepId of landTurned(run, turned, unchanged)) came.set(stepId, 'given');
  const captured =
    others.length > 0
      ? await captureSteps(
          run,
          ownPatternsFirst(document, others),
          capturesOf(
            (step) => (unchanged(step) ? viewFor(step) : null),
            (stepId, becomes) => came.set(stepId, becomes)
          )
        )
      : NOTHING_CAPTURED;
  for (const stepId of captured.changed) came.set(stepId, 'given');
  return { document, views, came, captured };
}

const NOTHING_CAPTURED: StepsCaptured = {
  changed: [],
  kept: { constraints: 0, chosen: 0 },
  lost: { load: 0, other: 0 },
};

/** The view passed along to the steps asked for, each step's paper read whatever it takes; null once `signal` stops it. */
async function passedAlong(
  document: DiagramDocument,
  sourceId: string,
  asked: ReadonlySet<string>,
  signal: AbortSignal
): Promise<PassedStepViews | null> {
  const walk = startedWalk(passedStepViews(document, sourceId, asked), {
    now: (step) => {
      const now = stepViewNow(step, 'source');
      // Folded, or put back, to be read, the press being for it; a step it is only passed along by is passed over.
      return now.status === 'on-press' && (step.id === sourceId || asked.has(step.id))
        ? { status: 'replay' }
        : now;
    },
    replay: (step) => readStepView(step, 'source'),
  });
  return (await walk.goOn(signal))?.value ?? null;
}

/**
 * `step` shown the view `view` by turning its picture as it is
 * (`turnedInPlace`), while that is the one a capture would draw; null where it
 * has to be captured.
 */
function turnedTo(step: DiagramStep, view: DiagramCpRender): CapturedLink | null {
  const own = posedRenderOf(step.source);
  const render = own && withAppliedView(own, view);
  return render && linkStatusNow(step) === 'current' ? turnedInPlace(step, render) : null;
}

/** Land the pictures turned in place, in one edit, of the steps they are still of (`unchanged`). The steps it changed. */
function landTurned(
  run: StepsRun,
  turned: ReadonlyMap<string, CapturedLink>,
  unchanged: (step: DiagramStep) => boolean
): string[] {
  const { diagram, setDiagramStepPictures } = useWorkspaceStore.getState();
  const links = new Map(
    [...turned].filter(([stepId]) => {
      const step = diagram && stepById(diagram, stepId);
      return step && unchanged(step);
    })
  );
  if (links.size === 0 || !setDiagramStepPictures(links, APPLY_VIEW_LABEL)) return [];
  run.recorded();
  // A solutions cursor stepping one is of the picture it had, as after any capture from outside Pose.
  for (const stepId of links.keys()) dropStepSolutionCursor(stepId);
  return [...links.keys()];
}

/** How the steps not turned in place are captured: each in the view `viewFor` it, `came` told of one left as it was. */
function capturesOf(
  viewFor: (step: DiagramStep) => ViewToGive | null,
  came: (stepId: string, becomes: StepGivenView) => void
): StepCaptures {
  return {
    ask: (step, source) => {
      const view = viewFor(step);
      const render = view && withAppliedView(source.render, view.render);
      return (
        render && {
          render,
          kind: 'diagram-capture',
          hold: keepStepHold(source),
          light: view.light,
          viewApplied: true,
          remembered: source.remembered,
        }
      );
    },
    askFold: async (step, { joinEntry, current }) => {
      const view = viewFor(step);
      if (!view) return false;
      const { render, light } = view;
      const applied = await applyDiagramFoldStepView(step.id, render, current, light, joinEntry);
      if (applied === 'same') came(step.id, 'same');
      return applied === 'applied';
    },
    captured: (outcome, _asked, stepId) => {
      // Its creases fold another way than when it was posed: a Refresh first. Or its model is not kept.
      if (outcome.status === 'view-refused')
        came(stepId, outcome.needsPose ? 'needs-pose' : 'needs-refresh');
      if (outcome.status === 'captured' && !outcome.changed) came(stepId, 'same');
    },
  };
}

/**
 * One toast for the whole Apply: how many steps show the view now, and under
 * it those left as they were and why, a line for each reason; a `stopped` one
 * says only what it did. One step selected `alone` shows the view on its
 * card, as it shows what its other verbs do, and is said nothing of for that.
 */
function sayViewGiven(
  sourceId: string,
  { document, came, captured }: ViewGiven,
  { stopped, alone }: { stopped: boolean; alone: boolean }
): void {
  const t = i18n.t;
  const source = stepById(document, sourceId);
  const mode = source && stepViewModeOf(source);
  if (!mode || !isStepViewMode(mode)) return;
  // By their numbers as they are now, or were, for one deleted since.
  const { diagram } = useWorkspaceStore.getState();
  const numbers = new Map([...stepNumbers(document), ...(diagram ? stepNumbers(diagram) : [])]);
  const given = countOf(came, 'given');
  const kept = keptForLayerOrder(captured.kept);
  const lines = stopped
    ? []
    : [...stepsLeftLines(t, mode, stepsLeft(came, numbers)), ...(kept ? [kept] : [])];
  if (given > 0) {
    if (!alone)
      toast.success(
        t('toasts:diagram.viewGiven', {
          count: given,
          number: numbers.get(sourceId),
          defaultValue_one: '1 step now shows step {{number}}’s view',
          defaultValue_other: '{{count}} steps now show step {{number}}’s view',
        }),
        lines.length > 0 ? { description: lines.join('\n') } : undefined
      );
  } else if (lines.length > 0) {
    const [first, ...others] = lines;
    toast.message(first, others.length > 0 ? { description: others.join('\n') } : undefined);
  }
  sayLayerOrderLostSteps(captured.lost);
}

/** Count an Apply that gave the view to any step: once, however many took it. */
function trackViewGiven(
  sourceId: string,
  from: DiagramViewCopiedFrom,
  { document, views, came }: ViewGiven
): void {
  const source = stepById(document, sourceId);
  const render = source && posedRenderOf(source.source);
  const shown = render && viewCopiedRender(render);
  const given = stepsOf(document).flatMap((step) => {
    const view = came.get(step.id) === 'given' ? views.get(step.id) : undefined;
    return view?.kind === 'view' ? [{ step, view }] : [];
  });
  if (!shown || given.length === 0) return;
  trackDiagramViewCopied({
    from,
    render: shown,
    acrossTurn: given.some(({ step }) => cardsBetween(document, sourceId, step.id).length > 0),
    spreadChanged: given.some(({ step, view }) => {
      const own = posedRenderOf(step.source);
      return own !== null && !spreadAlike(view.render, own);
    }),
    lightChanged: given.some(({ step, view }) => !lightAlike(step.light ?? null, view.light)),
    count: given.length,
  });
}
