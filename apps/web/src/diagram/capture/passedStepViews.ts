/**
 * One step's view passed along its diagram (`implementation-plans/
 * diagram-batch-copy-view.md`, "How the view reaches each step"): from the
 * step it is copied from through the steps after it in order, then through
 * the steps before it, each taking it from the last step that had it by the
 * paper the two share (`carriedStepView`), the cards between them applied.
 * Straight from the first step to each, two neighbours that share most of
 * their paper could be shown two different ways, or a step far along share
 * too little of it to say.
 *
 * - A step not asked for passes the view along too, and is not changed: what
 *   a step gets does not depend on which others are asked for.
 * - A step shown another way, one whose paper cannot be read and one that
 *   shares too little of it are passed over: the next step takes the view
 *   from the last one that had it.
 * - A crease pattern is the paper itself, which carries a view exactly: each
 *   takes it straight from the source.
 *
 * A walk asks for each step's end as it comes to it (`StepViewWalk`), so how
 * they are read — at once, a few between frames, or by a replay or a fold —
 * is up to what walks it.
 *
 * Pure: no React, no store, no engine.
 */
import { identityOf } from '../../lib/objectIdentity';
import type { PaperLight } from '../../lib/paper/paperStyle';
import {
  isStep,
  stepById,
  stepIndex,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
} from '../document/diagramDocument';
import { appliedLightOf, lightAlike } from './applyView';
import { pageShownAt } from './poseCarry';
import { cardsBetween } from './stepCards';
import { carriedStepView, isStepViewMode, stepViewModeOf, type StepViewEnd } from './stepViewCarry';
import type { StepViewNow } from './stepViewModels';

/** Work that asks for one step's end after another, is given each as far as it can be had, and comes to a `T`. */
export type StepViewWalk<T> = Generator<DiagramStep, T, StepViewNow>;

/** Why a step is left as it is. */
export type StepLeftWhy =
  /** It is not shown the way the source is: flat, in 3D or as a crease pattern. */
  | 'shown-another-way'
  /** Its picture keeps no faces on the paper, which a Refresh keeps. */
  | 'needs-refresh'
  /** Its paper could not be read. */
  | 'unread'
  /** Its paper is another size than the last step's that had the view. */
  | 'paper-size'
  /** Too little of its paper lines up with the last step's that had the view. */
  | 'too-little-kept'
  /** A newer build's card lies on the way to it, which this build cannot turn by. */
  | 'past-newer-card';

/** What one step asked for gets. */
export type PassedStepView =
  | {
      kind: 'view';
      /** The step's render with the source's view and layer spread (`carriedStepView`). */
      render: DiagramCpRender;
      /** The light it takes with the view (`appliedLightOf`): undefined leaves the step's own. */
      light: PaperLight | null | undefined;
      /** It shows all of that already. */
      same: boolean;
    }
  | { kind: 'left'; why: StepLeftWhy }
  /** Not told by this walk: its paper is read by a fold, which a press runs. */
  | { kind: 'on-press' };

/** What passing a view along came to. */
export type PassedStepViews =
  | { status: 'passed'; views: ReadonlyMap<string, PassedStepView> }
  /** The source's own paper is read by a fold: a press tells all of it. */
  | { status: 'on-press' }
  /** The source has no view to give, or its paper could not be read. */
  | { status: 'unread' };

/**
 * What each step of `asked` gets when the view of the step `sourceId` is
 * passed along `document`, by step id; the source itself is never one of
 * them. Over early once a step's view is `enough`, holding what it has found.
 */
export function* passedStepViews(
  document: DiagramDocument,
  sourceId: string,
  asked: ReadonlySet<string>,
  enough: (view: PassedStepView) => boolean = () => false
): StepViewWalk<PassedStepViews> {
  const source = stepById(document, sourceId);
  const mode = source && stepViewModeOf(source);
  if (!source || !mode || !isStepViewMode(mode)) return { status: 'unread' };
  const first = yield source;
  if (first.status === 'on-press' || first.status === 'replay') return { status: 'on-press' };
  if (first.status !== 'read') return { status: 'unread' };

  const views = new Map<string, PassedStepView>();
  const at = stepIndex(document, sourceId);
  const ways = [document.steps.slice(at + 1), document.steps.slice(0, at).reverse()];
  for (const way of ways) {
    // The last step that had the view, as it shows it.
    let had = { stepId: sourceId, end: first.end };
    for (const step of stepsToLastAsked(way, asked)) {
      const wanted = asked.has(step.id);
      if (!wanted && (mode === 'crease-pattern' || stepViewModeOf(step) !== mode)) continue;
      const { view, end } = yield* passedOnto(document, had, step, source.light ?? null);
      if (end && mode !== 'crease-pattern') had = { stepId: step.id, end };
      if (!wanted) continue;
      views.set(step.id, view);
      if (enough(view)) return { status: 'passed', views };
    }
  }
  return { status: 'passed', views };
}

/** The steps of `way`, in its order, as far as the last one asked for. */
function stepsToLastAsked(
  way: readonly DiagramEntry[],
  asked: ReadonlySet<string>
): readonly DiagramStep[] {
  const steps = way.filter(isStep);
  let last = steps.length;
  while (last > 0 && !asked.has(steps[last - 1].id)) last -= 1;
  return steps.slice(0, last);
}

/** The view `had` shows, given to `step`: what it gets, and its end once it shows it; no end where it gets none. */
function* passedOnto(
  document: DiagramDocument,
  had: { stepId: string; end: StepViewEnd },
  step: DiagramStep,
  light: PaperLight | null
): StepViewWalk<{ view: PassedStepView; end?: StepViewEnd }> {
  const left = (why: StepLeftWhy) => ({ view: { kind: 'left', why } as const });
  if (stepViewModeOf(step) !== had.end.model.mode) return left('shown-another-way');
  const cards = cardsBetween(document, had.stepId, step.id);
  if (typeof cards === 'string') return left('past-newer-card');
  const now = yield step;
  if (now.status === 'on-press' || now.status === 'replay') return { view: { kind: 'on-press' } };
  if (now.status !== 'read') return left(now.status);
  const carry = carriedStepView(had.end, now.end, cards);
  if (carry.status === 'not-carried')
    return left(carry.why === 'different-mode' ? 'shown-another-way' : carry.why);
  const given = appliedLightOf(carry.render, light);
  const same = carry.same && lightAlike(step.light ?? null, given);
  return {
    view: { kind: 'view', render: carry.render, light: given, same },
    end: endShowing(now.end, carry.render),
  };
}

/**
 * A step's end once it shows `render`, a view it was given: a flat fold's
 * page posed anew; a 3D model and a crease pattern are the same paper from
 * any view.
 */
function endShowing(end: StepViewEnd, render: DiagramCpRender): StepViewEnd {
  if (
    end.model.mode !== 'folded-flat' ||
    end.render.mode !== 'folded-flat' ||
    render.mode !== 'folded-flat'
  )
    return { ...end, render };
  return {
    render,
    model: { mode: 'folded-flat', page: pageShownAt(end.model.page, end.render, render) },
  };
}

/** What a walk comes to, walked at once: each end as `read` has it now. */
export function walkedAtOnce<T>(
  walk: StepViewWalk<T>,
  read: (step: DiagramStep) => StepViewNow
): T {
  let at = walk.next();
  while (!at.done) at = walk.next(read(at.value));
  return at.value;
}

/** What a walk comes to for a press: each end read whatever it takes, one after another. */
export async function walkedByReading<T>(
  walk: StepViewWalk<T>,
  read: (step: DiagramStep) => Promise<StepViewNow>
): Promise<T> {
  let at = walk.next();
  while (!at.done) at = walk.next(await read(at.value));
  return at.value;
}

/**
 * What passing the view of the step `sourceId` along to `asked` is worked out
 * from, as one string: the same while each step on the way keeps its source,
 * picture and light, and each card between them stays as it is. An edit of
 * anything else — a step's words, its marks, a step further off — leaves it.
 */
export function passedViewsKey(
  document: DiagramDocument,
  sourceId: string,
  asked: ReadonlySet<string>
): string {
  const { steps } = document;
  const reached = steps.flatMap(({ id }, index) =>
    id === sourceId || asked.has(id) ? [index] : []
  );
  const way = steps.slice(reached[0] ?? 0, (reached.at(-1) ?? -1) + 1);
  const part = (value: object | null | undefined) => (value ? identityOf(value) : 0);
  return [
    sourceId,
    ...way.map((entry) =>
      isStep(entry)
        ? [
            asked.has(entry.id) ? 'to' : 'by',
            entry.id,
            ...[entry.source, entry.picture, entry.light, entry.unknown].map(part),
          ].join(' ')
        : JSON.stringify(entry)
    ),
  ].join('\n');
}
