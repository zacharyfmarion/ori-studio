/**
 * What Copy view from's list starts on for the steps selected
 * (`implementation-plans/diagram-batch-copy-view.md`, "What the list starts
 * on"). The main use is to turn one step, select the run and press Apply, so
 * it starts on the step just turned, however the run was selected:
 *
 * 1. the step whose view was changed last, and no other step's with it
 *    ({@link stepTurnedLast});
 * 2. else the first selected step with a view to give;
 * 3. or Previous step, when the others show that step's view already: the
 *    step turned was the one before the run.
 *
 * Pure: no React, no store, no engine.
 */
import { sameJson } from '../../lib/documentFile/values';
import type { DiagramCopyViewChoice } from '../actions/diagramCopyViewActions';
import {
  isStep,
  posedRenderOf,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import type { CopyViewSources } from './copyViewSources';
import { passedStepViews, type PassedStepView } from './passedStepViews';
import { sameSpatialView } from './spatialPoseCarry';
import type { StepViewWalk } from './stepViewWalk';

const PREVIOUS: DiagramCopyViewChoice = { kind: 'previous' };

/**
 * The entry the list starts on, for the steps `selected` of `now`, in its
 * order, and the steps a view can be taken from (`copyViewSourcesOf`).
 * `turnedLast` is the step just turned, by its id ({@link stepTurnedLast}).
 */
export function* batchCopyViewStart(
  turnedLast: string | null,
  now: DiagramDocument,
  selected: readonly DiagramStep[],
  { previous, listed }: CopyViewSources
): StepViewWalk<DiagramCopyViewChoice> {
  const offered = new Set(listed.map(({ id }) => id));
  const giving = selected.filter((step) => offered.has(step.id));
  const turned = giving.find((step) => step.id === turnedLast);
  if (turned) return { kind: 'step', stepId: turned.id };
  const first = giving[0];
  if (!first) return PREVIOUS;
  const others = selected.filter((step) => step !== first);
  return previous?.gives.kind === 'view' && (yield* othersShowIt(now, first, others))
    ? PREVIOUS
    : { kind: 'step', stepId: first.id };
}

/**
 * The step whose view was changed last, by its id: what was done since that
 * changed no view — its instruction written, a mark moved — does not hide it.
 * `edits` is the diagram as each edit found it, oldest first, null for none.
 * Null when that change was of several steps, or there was none.
 */
export function stepTurnedLast(
  edits: readonly (DiagramDocument | null)[],
  now: DiagramDocument
): string | null {
  let after = now;
  for (const before of [...edits].reverse()) {
    if (!before) return null;
    const turned = stepsTurned(before, after);
    if (turned.length > 0) return turned.length === 1 ? turned[0]!.id : null;
    after = before;
  }
  return null;
}

/** The steps given another view between `before` and `after`: shown another way, turned, or spread or lit otherwise. */
function stepsTurned(before: DiagramDocument, after: DiagramDocument): DiagramStep[] {
  if (before.steps === after.steps) return [];
  const were = new Map(before.steps.map((entry) => [entry.id, entry]));
  return after.steps.filter((entry): entry is DiagramStep => {
    const was = were.get(entry.id);
    return (
      was !== undefined &&
      was !== entry &&
      isStep(was) &&
      isStep(entry) &&
      !sameJson(viewOf(was), viewOf(entry))
    );
  });
}

/** What an Apply gives of `step`: its render, and in 3D its light; of one shown as Simulated, its camera and light. */
function viewOf(step: DiagramStep) {
  const render = posedRenderOf(step.source);
  switch (render?.mode) {
    case 'folded-3d':
      return { render, light: step.light };
    case 'simulated':
      return { mode: render.mode, view: render.view, light: step.light };
    default:
      return { render };
  }
}

/** The camera a step in 3D or Simulated is seen from. */
function cameraOf(render: Extract<DiagramCpRender, { mode: 'folded-3d' | 'simulated' }>) {
  return render.mode === 'folded-3d' ? render.camera : render.view;
}

/** Whether each of `others` shown the way `first` is shows its view already, asked no further than the first that does not. */
function* othersShowIt(
  document: DiagramDocument,
  first: DiagramStep,
  others: readonly DiagramStep[]
): StepViewWalk<boolean> {
  const render = posedRenderOf(first.source);
  if (render?.mode === 'folded-3d' || render?.mode === 'simulated') {
    // By their cameras alone: to read a 3D or simulated model is to fold it, replay it or put it back,
    // too much to say where a list starts.
    return others.every((step) => {
      const own = posedRenderOf(step.source);
      return own?.mode !== render.mode || sameSpatialView(cameraOf(own), cameraOf(render));
    });
  }
  const changes = (view: PassedStepView) => view.kind === 'view' && !view.same;
  const asked = new Set(others.map((step) => step.id));
  const passed = yield* passedStepViews(document, first.id, asked, changes);
  return passed.status === 'passed' && ![...passed.views.values()].some(changes);
}
