/**
 * What Copy view from's list starts on for the steps selected
 * (`implementation-plans/diagram-batch-copy-view.md`, "What the list starts
 * on"). The main use is to turn one step, select the run and press Apply, so
 * it starts on the step just turned, however the run was selected:
 *
 * 1. the step whose view the last edit changed, and no other step's;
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
 * `before` is the diagram as the last edit found it, null for none.
 */
export function* batchCopyViewStart(
  before: DiagramDocument | null,
  now: DiagramDocument,
  selected: readonly DiagramStep[],
  { previous, listed }: CopyViewSources
): StepViewWalk<DiagramCopyViewChoice> {
  const offered = new Set(listed.map(({ id }) => id));
  const giving = selected.filter((step) => offered.has(step.id));
  const turned = before && theStepTurned(before, now);
  if (turned && giving.includes(turned)) return { kind: 'step', stepId: turned.id };
  const first = giving[0];
  if (!first) return PREVIOUS;
  const others = selected.filter((step) => step !== first);
  return previous?.gives.kind === 'view' && (yield* othersShowIt(now, first, others))
    ? PREVIOUS
    : { kind: 'step', stepId: first.id };
}

/** The one step shown another way, or from another side or angle, than `before` the last edit; null for none or several. */
function theStepTurned(before: DiagramDocument, now: DiagramDocument): DiagramStep | null {
  const were = new Map(before.steps.map((entry) => [entry.id, entry]));
  const turned = now.steps.filter((entry): entry is DiagramStep => {
    const was = were.get(entry.id);
    return (
      isStep(entry) &&
      was !== undefined &&
      isStep(was) &&
      was.source !== entry.source &&
      !sameJson(posedRenderOf(was.source), posedRenderOf(entry.source))
    );
  });
  return turned.length === 1 ? turned[0]! : null;
}

/** Whether each of `others` shown the way `first` is shows its view already, asked no further than the first that does not. */
function* othersShowIt(
  document: DiagramDocument,
  first: DiagramStep,
  others: readonly DiagramStep[]
): StepViewWalk<boolean> {
  const render = posedRenderOf(first.source);
  if (render?.mode === 'folded-3d') {
    // By their cameras alone: to read a 3D model is to fold or replay it, too much to say where a list starts.
    return others.every((step) => {
      const own = posedRenderOf(step.source);
      return own?.mode !== 'folded-3d' || sameSpatialView(own.camera, render.camera);
    });
  }
  const changes = (view: PassedStepView) => view.kind === 'view' && !view.same;
  const asked = new Set(others.map((step) => step.id));
  const passed = yield* passedStepViews(document, first.id, asked, changes);
  return passed.status === 'passed' && ![...passed.views.values()].some(changes);
}
