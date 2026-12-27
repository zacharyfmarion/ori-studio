/**
 * What giving one step's view to several comes to, step by step
 * (`implementation-plans/diagram-batch-copy-view.md`): ahead of a press as far
 * as it can be told, and what a press came to. What each step gets is the
 * walk's to say (`passedStepViews.ts`); whether it can take it, its link
 * standing as it does, is counted in here.
 *
 * Pure: no React, no store.
 */
import { posedRenderOf, type DiagramStep } from '../document/diagramDocument';
import { viewHeldBy } from './applyView';
import type { DiagramLinkStatus } from './linkStatus';
import type { PassedStepView, PassedStepViews, SourceUnread, StepLeftWhy } from './passedStepViews';

/** What one step comes to: it takes the view, or may, told only by a press; it shows it already; or why it is left as it is. */
export type StepGivenView = 'given' | 'same' | StepLeftWhy;

/** What each step comes to, by its id. */
export type StepsGivenView = ReadonlyMap<string, StepGivenView>;

/** What `step`, its link standing at `link`, comes to when it is given `view`. */
export function stepGivenView(
  step: DiagramStep,
  view: PassedStepView,
  link: DiagramLinkStatus | null
): StepGivenView {
  const left = view.kind === 'left' ? view.why : null;
  // Told whatever its link says: a Refresh would give it the view no more than it has it now.
  if (left === 'shown-another-way' || left === 'past-newer-card') return left;
  const same = view.kind === 'view' && view.same;
  // Its pattern as it was, a step that shows the view already has nothing to be drawn from again.
  if (same && link !== 'stale' && link !== 'missing') return 'same';
  const render = posedRenderOf(step.source);
  const held = render && viewHeldBy(render, link);
  if (held) return held;
  return left ?? (same ? 'same' : 'given');
}

/**
 * What each of `steps` comes to ahead of a press: the view passed along to it
 * as far as it can be told, its link standing as `links` has it. One only a
 * press can tell came to what the last press `found`, if that is still so.
 * Null while the view is passed along; why, where it cannot be read.
 */
export function stepsGivenViewAhead(
  steps: readonly DiagramStep[],
  passed: PassedStepViews | null,
  links: ReadonlyMap<string, DiagramLinkStatus>,
  found: StepsGivenView | SourceUnread | null
): StepsGivenView | SourceUnread | null {
  if (!passed) return null;
  if (passed.status !== 'passed') return passed.status;
  if (typeof found === 'string') return found;
  const came = new Map<string, StepGivenView>();
  for (const step of steps) {
    const view = passed.views.get(step.id);
    if (!view) continue;
    const ahead = stepGivenView(step, view, links.get(step.id) ?? null);
    const pressed = view.kind === 'on-press' ? found?.get(step.id) : undefined;
    // One the press gave the view shows it.
    came.set(
      step.id,
      ahead === 'given' && pressed ? (pressed === 'given' ? 'same' : pressed) : ahead
    );
  }
  return came;
}

/** The steps left as they are, by why, each by its number in `numbers`. */
export function stepsLeft(
  came: StepsGivenView,
  numbers: ReadonlyMap<string, number>
): ReadonlyMap<StepLeftWhy, readonly number[]> {
  const left = new Map<StepLeftWhy, number[]>();
  for (const [stepId, given] of came) {
    const number = numbers.get(stepId);
    if (given === 'given' || given === 'same' || number === undefined) continue;
    left.set(given, [...(left.get(given) ?? []), number]);
  }
  return left;
}

/** How many of the steps came to `given`. */
export function countOf(came: StepsGivenView, given: StepGivenView): number {
  return [...came.values()].filter((each) => each === given).length;
}
