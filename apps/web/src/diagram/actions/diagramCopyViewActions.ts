import type { TFunction } from 'i18next';
import { formatStepCount, formatStepRanges } from '../../lib/steps/stepRanges';
import type { DiagramStepsRun } from '../../store/workspaceStore/diagramCapture';
import type { CopyViewSource, CopyViewSources } from '../capture/copyViewSources';
import type { SourceUnread, StepLeftWhy } from '../capture/passedStepViews';
import { countOf, stepsLeft, type StepsGivenView } from '../capture/stepsGivenView';
import type { StepViewMode } from '../capture/stepViewCarry';

/**
 * The Step pane's Copy view from row (`implementation-plans/diagram-copy-step-view.md`):
 * a dropdown of the steps the step open in Pose can take a view from —
 * Previous step first, then each step that can give one, in diagram order —
 * and Apply, which gives the step the chosen step's view once, and a folded
 * step its layer spread with it (`implementation-plans/diagram-copy-view-spread.md`).
 * Out of Pose, the same row for the steps selected, one or several
 * (`implementation-plans/diagram-batch-copy-view.md`).
 *
 * The row is always there for a step shown in 3D, flat, as a crease pattern
 * or Simulated, held with its reason when nothing can be copied, so the rows
 * under it never move; the reason sits in a place kept for it under the controls.
 * Text says only what blocks: a view the press is still working out, or one
 * being read, says nothing.
 *
 * React-free and store-free; `useDiagramCopyView` and
 * `useDiagramBatchCopyView` bind it.
 */

/** How the step open in Pose shows its paper: a way a view is carried, or a flat fold in Perspective. */
export type DiagramCopyViewTarget = StepViewMode | 'perspective';

/** The entry chosen in the dropdown: Previous step, or a step by its id. */
export type DiagramCopyViewChoice = { kind: 'previous' } | { kind: 'step'; stepId: string };

/**
 * What Apply would come to for the entry chosen: worked out before the press
 * where reading both steps' models is cheap, found by the press otherwise.
 */
export type DiagramCopyViewApply =
  /** Apply gives the step the view, or the press works out whether it can. */
  | { kind: 'ready' }
  /** A model is still being read: a Fold state replayed. */
  | { kind: 'reading' }
  /** The step shows the chosen step's view already. */
  | { kind: 'same' }
  /**
   * The view does not carry: the chosen step is shown another way now, its
   * paper is another size, or too little of the paper lines up to say which
   * way the model went.
   */
  | { kind: 'not-carried'; why: 'different-mode' | 'paper-size' | 'too-little-kept' }
  /** One step's model could not be read, or the step open in Pose cannot be posed: its link is gone. */
  | { kind: 'unread'; whose: 'source' | 'target' }
  /** The chosen step, Simulated and folded part way, keeps no model to carry its view by, which only Pose has. */
  | { kind: 'pose-source' }
  /**
   * The step open in Pose needs a Refresh first: its link is out of date, so
   * its picture is not of what Apply would pose; its creases fold another way
   * than when it was posed, so it refused the view; or it is a Fold step's
   * flat picture keeping no faces on the paper, which a Refresh keeps.
   */
  | { kind: 'refresh-target' }
  /** The step selected, Simulated and folded part way, keeps no model to draw again, which only Pose has. */
  | { kind: 'pose-target' }
  /** The step open in Pose shows its picture until Fold Again: its model is an earlier version's. */
  | { kind: 'fold-again' };

export interface DiagramCopyViewState {
  target: DiagramCopyViewTarget;
  sources: CopyViewSources;
  chosen: DiagramCopyViewChoice;
  apply: DiagramCopyViewApply;
  readOnly: boolean;
  /** A capture of the step is running: Apply waits for it. */
  busy: boolean;
  /** This row's Apply is running. */
  applying: boolean;
}

/** One entry of the dropdown, as `SelectItem` draws it. */
export interface DiagramCopyViewEntry {
  /** `previous`, or `step:<id>`. */
  value: string;
  label: string;
  /** The step it copies from, whose thumbnail it shows; null for Previous step on the first step. */
  stepId: string | null;
  /** Previous step, held: it cannot give its view, and says why. */
  disabled: boolean;
  description?: string;
}

/** Apply, as its button draws it (`DiagramZoomVerb`'s shape). */
export interface DiagramCopyViewAction {
  label: string;
  /** What it says at another time, whose room it keeps, so nothing beside it moves. */
  otherLabel?: string;
  /** It is the Stop Apply turned into, which the rest of a double-click on Apply is not meant for. */
  stops?: boolean;
  /** What its tooltip says: what it does, or why it cannot. */
  hint: string;
  disabled: boolean;
  /** A capture or a read is running: it does nothing until that lands, but keeps the focus a press gave it. */
  waiting: boolean;
  run: () => void;
}

export interface DiagramCopyViewRow {
  entries: readonly DiagramCopyViewEntry[];
  /** The chosen entry's value; null for none, which shows the placeholder. */
  value: string | null;
  placeholder: string;
  /** The dropdown takes no choice: a read-only diagram, Perspective, or no step to copy from. */
  locked: boolean;
  /**
   * The dropdown takes no choice for now: locked, or this row's Apply
   * running, whose choice what it finds is said for.
   */
  choiceHeld: boolean;
  /** Why nothing can be copied, or why Apply is held: one line under the controls; null for none. */
  reason: string | null;
  /** All of it, for its tooltip, where the line only counts the steps: each reason on its own line. */
  reasonInFull?: string;
  apply: DiagramCopyViewAction;
  /** The step the chosen entry copies from, and which entry it is; null when none is chosen. */
  chosen: { stepId: string; from: 'previous' | 'step' } | null;
  choose: (value: string) => void;
}

export interface DiagramCopyViewDeps {
  t: TFunction;
  choose: (choice: DiagramCopyViewChoice) => void;
  apply: () => void;
}

const PREVIOUS = 'previous';
const STEP = 'step:';

/** A step's way, as a held entry's reason names it. */
function shownAs(t: TFunction, mode: StepViewMode, number: number): string {
  switch (mode) {
    case 'folded-3d':
      return t('panels:diagram.pose.copyViewShownIn3d', 'Step {{number}} is in 3D', { number });
    case 'folded-flat':
      return t('panels:diagram.pose.copyViewShownFlat', 'Step {{number}} is flat', { number });
    case 'crease-pattern':
      return t(
        'panels:diagram.pose.copyViewShownCreasePattern',
        'Step {{number}} is a crease pattern',
        { number }
      );
    case 'simulated':
      return t('panels:diagram.pose.copyViewShownSimulated', 'Step {{number}} is Simulated', {
        number,
      });
  }
}

/** That step `number`, Simulated, has no model to copy its view by until Pose folds it again. */
function sourceNeedsPoseReason(t: TFunction, number: number): string {
  return t(
    'panels:diagram.pose.copyViewPoseSource',
    'Open step {{number}} in Pose to copy its view',
    {
      number,
    }
  );
}

/** Why the step before the open one, or before the `several` selected, cannot give its view; null when it can. */
function previousHeldReason(
  t: TFunction,
  previous: CopyViewSource | null,
  several = false
): string | null {
  if (!previous)
    return several
      ? t('panels:diagram.pose.copyViewNoneBefore', 'No step comes before these')
      : t('panels:diagram.pose.copyViewFirstStep', 'This is the first step');
  const { gives, number } = previous;
  switch (gives.kind) {
    case 'view':
      return null;
    case 'shown-as':
      return shownAs(t, gives.mode, number);
    case 'no-view':
    case 'picture-only':
      return t('panels:diagram.pose.copyViewNoView', 'Step {{number}} has no view to copy', {
        number,
      });
    case 'no-faces':
      return t('panels:diagram.pose.copyViewNoFaces', 'Refresh step {{number}} to copy its view', {
        number,
      });
    case 'needs-pose':
      return sourceNeedsPoseReason(t, number);
    case 'past-newer-card':
      return t(
        'panels:diagram.pose.copyViewNewerTurn',
        'Step {{number}} is past a turn from a newer Ori Studio',
        { number }
      );
  }
}

/**
 * Why no step of `sources` shown the way a view is wanted can give it: the
 * step before's own reason, or that another has to be opened in Pose first.
 * Null when none is shown that way.
 */
function onlyHeldReason(
  t: TFunction,
  { previous, toPose }: CopyViewSources,
  previousReason: string | null
): string | null {
  if (isOnlyHeld(previous)) return previousReason;
  return toPose ? sourceNeedsPoseReason(t, toPose.number) : null;
}

/** Why no step can be chosen at all: Perspective, or none shown this way. */
function rowHeldReason(t: TFunction, target: DiagramCopyViewTarget): string {
  switch (target) {
    case 'perspective':
      return t('panels:diagram.pose.copyViewPerspective', 'Not for Perspective 3D yet');
    case 'folded-3d':
      return t('panels:diagram.pose.copyViewNone3d', 'No other step is shown in 3D');
    case 'folded-flat':
      return t('panels:diagram.pose.copyViewNoneFlat', 'No other step is shown flat');
    case 'crease-pattern':
      return t(
        'panels:diagram.pose.copyViewNoneCreasePattern',
        'No other step is shown as a crease pattern'
      );
    case 'simulated':
      return t('panels:diagram.pose.copyViewNoneSimulated', 'No other step is Simulated');
  }
}

/** Why the view of step `number` does not carry onto the step open in Pose. */
function notCarriedReason(
  t: TFunction,
  why: Extract<DiagramCopyViewApply, { kind: 'not-carried' }>['why'],
  number: number
): string {
  switch (why) {
    case 'too-little-kept':
      return t(
        'panels:diagram.pose.copyViewTooLittle',
        'Too little of the paper lines up with step {{number}}',
        { number }
      );
    case 'paper-size':
      return t('panels:diagram.pose.copyViewPaperSize', 'Step {{number}}’s paper is another size', {
        number,
      });
    case 'different-mode':
      return t(
        'panels:diagram.pose.copyViewShownAnotherWay',
        'Step {{number}} is shown another way',
        { number }
      );
  }
}

/** That the view of step `number` is shown already. */
function sameReason(t: TFunction, number: number): string {
  return t('panels:diagram.pose.copyViewSame', 'Same view as step {{number}}', { number });
}

/** Why the view of step `number` is not to be had: it could not be read, or Pose has to fold its model again. */
function sourceUnreadReason(t: TFunction, why: SourceUnread, number: number): string {
  return why === 'needs-pose'
    ? sourceNeedsPoseReason(t, number)
    : t('panels:diagram.pose.copyViewSourceUnread', 'Step {{number}}’s view couldn’t be read', {
        number,
      });
}

/** Why Apply is held for the chosen step, numbered `number`; null when it is not. */
function applyHeldReason(t: TFunction, apply: DiagramCopyViewApply, number: number): string | null {
  switch (apply.kind) {
    case 'ready':
    case 'reading':
      return null;
    case 'same':
      return sameReason(t, number);
    case 'not-carried':
      return notCarriedReason(t, apply.why, number);
    case 'unread':
      return apply.whose === 'source'
        ? sourceUnreadReason(t, 'unread', number)
        : t('panels:diagram.pose.copyViewTargetUnread', 'This step’s view couldn’t be read');
    case 'pose-source':
      return sourceUnreadReason(t, 'needs-pose', number);
    case 'refresh-target':
      return t(
        'panels:diagram.pose.copyViewRefreshTarget',
        'Refresh this step to copy a view onto it'
      );
    case 'pose-target':
      return t(
        'panels:diagram.pose.copyViewPoseTarget',
        'Open this step in Pose to copy a view onto it'
      );
    case 'fold-again':
      return t(
        'panels:diagram.pose.copyViewFoldAgain',
        'Fold this step again to copy a view onto it'
      );
  }
}

/** Why a source's view is not to be had, as {@link applyHeldReason} says it. */
export function unreadApply(why: SourceUnread): DiagramCopyViewApply {
  return why === 'needs-pose' ? { kind: 'pose-source' } : { kind: 'unread', whose: 'source' };
}

/** Why the one step a view was given to is left as it is, as {@link applyHeldReason} says it. */
export function leftApply(why: StepLeftWhy): DiagramCopyViewApply {
  switch (why) {
    case 'shown-another-way':
      return { kind: 'not-carried', why: 'different-mode' };
    case 'paper-size':
    case 'too-little-kept':
      return { kind: 'not-carried', why };
    case 'needs-refresh':
      return { kind: 'refresh-target' };
    case 'needs-pose':
      return { kind: 'pose-target' };
    case 'unread':
      return { kind: 'unread', whose: 'target' };
    // The list holds no step past a newer build's card, so only an edit since the choice.
    case 'past-newer-card':
      return { kind: 'unread', whose: 'source' };
  }
}

/**
 * Why `count` of the steps a view shown `mode` was given to are left as they
 * are, `steps` naming them, as the subject the sentence begins with, so any
 * way of naming them fits every language's.
 */
function leftReason(
  t: TFunction,
  mode: StepViewMode,
  why: StepLeftWhy,
  steps: string,
  count: number
): string {
  switch (why) {
    case 'shown-another-way':
      return notShownReason(t, mode, steps, count);
    case 'needs-refresh':
      return needRefreshReason(t, steps, count);
    case 'needs-pose':
      return t('panels:diagram.pose.copyViewLeftPose', {
        count,
        steps,
        defaultValue_one: '{{steps}} must be opened in Pose first',
        defaultValue_other: '{{steps}} must be opened in Pose first',
      });
    case 'unread':
      return t('panels:diagram.pose.copyViewLeftUnread', {
        count,
        steps,
        defaultValue_one: '{{steps}} couldn’t be read',
        defaultValue_other: '{{steps}} couldn’t be read',
      });
    case 'paper-size':
      return t('panels:diagram.pose.copyViewLeftPaperSize', {
        count,
        steps,
        defaultValue_one: '{{steps}} has paper of another size',
        defaultValue_other: '{{steps}} have paper of another size',
      });
    case 'too-little-kept':
      return t('panels:diagram.pose.copyViewLeftTooLittle', {
        count,
        steps,
        defaultValue_one: '{{steps}} shares too little of the paper',
        defaultValue_other: '{{steps}} share too little of the paper',
      });
    case 'past-newer-card':
      return t('panels:diagram.pose.copyViewLeftNewerTurn', {
        count,
        steps,
        defaultValue_one: '{{steps}} is past a turn from a newer Ori Studio',
        defaultValue_other: '{{steps}} are past a turn from a newer Ori Studio',
      });
  }
}

/** Why steps whose picture is too old for what is asked of them are left: {@link leftReason}. */
export function needRefreshReason(t: TFunction, steps: string, count: number): string {
  return t('panels:diagram.pose.copyViewLeftRefresh', {
    count,
    steps,
    defaultValue_one: '{{steps}} needs a Refresh first',
    defaultValue_other: '{{steps}} need a Refresh first',
  });
}

/** Why steps not shown the way the view is are left: {@link leftReason}. */
function notShownReason(t: TFunction, mode: StepViewMode, steps: string, count: number): string {
  switch (mode) {
    case 'folded-flat':
      return t('panels:diagram.pose.copyViewLeftNotFlat', {
        count,
        steps,
        defaultValue_one: '{{steps}} isn’t shown flat',
        defaultValue_other: '{{steps}} aren’t shown flat',
      });
    case 'folded-3d':
      return t('panels:diagram.pose.copyViewLeftNot3d', {
        count,
        steps,
        defaultValue_one: '{{steps}} isn’t shown in 3D',
        defaultValue_other: '{{steps}} aren’t shown in 3D',
      });
    case 'crease-pattern':
      return t('panels:diagram.pose.copyViewLeftNotCreasePattern', {
        count,
        steps,
        defaultValue_one: '{{steps}} isn’t shown as a crease pattern',
        defaultValue_other: '{{steps}} aren’t shown as a crease pattern',
      });
    case 'simulated':
      return t('panels:diagram.pose.copyViewLeftNotSimulated', {
        count,
        steps,
        defaultValue_one: '{{steps}} isn’t Simulated',
        defaultValue_other: '{{steps}} aren’t Simulated',
      });
  }
}

/** The steps a view shown `mode` left as they are, by their numbers, in a line for each reason: "Steps 35–42 aren’t shown flat". */
export function stepsLeftLines(
  t: TFunction,
  mode: StepViewMode,
  left: ReadonlyMap<StepLeftWhy, readonly number[]>
): string[] {
  return [...left].map(([why, numbers]) =>
    leftReason(t, mode, why, formatStepRanges(numbers, 0, t), numbers.length)
  );
}

/**
 * The steps a view shown `mode` left as they are, counted in one line: by why,
 * or, for more than one reason, only that they are. Null for none.
 */
function stepsLeftLine(
  t: TFunction,
  mode: StepViewMode,
  left: ReadonlyMap<StepLeftWhy, readonly number[]>
): string | null {
  const [first, ...others] = left;
  if (!first) return null;
  const [why, numbers] = first;
  const count = others.reduce((total, [, more]) => total + more.length, numbers.length);
  const steps = formatStepCount(count, t);
  return others.length === 0
    ? leftReason(t, mode, why, steps, count)
    : t('panels:diagram.pose.copyViewLeftSeveral', {
        count,
        steps,
        defaultValue_one: '{{steps}} can’t take it',
        defaultValue_other: '{{steps}} can’t take it',
      });
}

/**
 * What Apply does, as its tooltip says it: a folded step takes the layer
 * spread with the view (`implementation-plans/diagram-copy-view-spread.md`),
 * and in 3D or Simulated the light, which is fixed to the view
 * (`implementation-plans/diagram-step-light.md`, D9); a crease pattern and a
 * simulated step have no layers to spread.
 */
function applyHint(t: TFunction, target: DiagramCopyViewTarget, number: number): string {
  switch (target) {
    case 'crease-pattern':
      return t(
        'panels:diagram.pose.copyViewApplyHint',
        'Give this step the view of step {{number}}',
        { number }
      );
    case 'folded-3d':
      return t(
        'panels:diagram.pose.copyViewApply3dHint',
        'Give this step the view, layer spread and light of step {{number}}',
        { number }
      );
    case 'simulated':
      return t(
        'panels:diagram.pose.copyViewApplySimulatedHint',
        'Give this step the view and light of step {{number}}',
        { number }
      );
    default:
      return t(
        'panels:diagram.pose.copyViewApplySpreadHint',
        'Give this step the view and layer spread of step {{number}}',
        { number }
      );
  }
}

/** What Apply gives `count` steps, as {@link applyHint} says it for one. */
function applyStepsHint(t: TFunction, mode: StepViewMode, count: number, number: number): string {
  switch (mode) {
    case 'crease-pattern':
      return t('panels:diagram.pose.copyViewApplyStepsHint', {
        count,
        number,
        defaultValue_one: 'Give {{count}} step the view of step {{number}}',
        defaultValue_other: 'Give {{count}} steps the view of step {{number}}',
      });
    case 'folded-3d':
      return t('panels:diagram.pose.copyViewApplySteps3dHint', {
        count,
        number,
        defaultValue_one: 'Give {{count}} step the view, layer spread and light of step {{number}}',
        defaultValue_other:
          'Give {{count}} steps the view, layer spread and light of step {{number}}',
      });
    case 'simulated':
      return t('panels:diagram.pose.copyViewApplyStepsSimulatedHint', {
        count,
        number,
        defaultValue_one: 'Give {{count}} step the view and light of step {{number}}',
        defaultValue_other: 'Give {{count}} steps the view and light of step {{number}}',
      });
    case 'folded-flat':
      return t('panels:diagram.pose.copyViewApplyStepsSpreadHint', {
        count,
        number,
        defaultValue_one: 'Give {{count}} step the view and layer spread of step {{number}}',
        defaultValue_other: 'Give {{count}} steps the view and layer spread of step {{number}}',
      });
  }
}

const applyLabel = (t: TFunction) => t('panels:diagram.pose.copyViewApply', 'Apply');
const chooseLabel = (t: TFunction) => t('panels:diagram.pose.copyViewChoose', 'Choose a step');
const readOnlyHint = (t: TFunction) =>
  t(
    'panels:diagram.actions.readOnlyHint',
    'This diagram was made with a newer Ori Studio and opens read-only'
  );

/** The dropdown's entries: Previous step, held with why where it cannot give its view, then each step that can. */
function entriesOf(
  t: TFunction,
  { previous, listed }: CopyViewSources,
  previousReason: string | null
): readonly DiagramCopyViewEntry[] {
  return [
    {
      value: PREVIOUS,
      label: previous
        ? t('panels:diagram.pose.copyViewPrevious', 'Previous step ({{number}})', {
            number: previous.number,
          })
        : t('panels:diagram.pose.copyViewPreviousNone', 'Previous step'),
      stepId: previous?.id ?? null,
      disabled: previousReason !== null,
      ...(previousReason !== null ? { description: previousReason } : {}),
    },
    ...listed.map((source): DiagramCopyViewEntry => ({
      value: STEP + source.id,
      label: t('panels:diagram.pose.copyViewStep', 'Step {{number}}', { number: source.number }),
      stepId: source.id,
      disabled: false,
    })),
  ];
}

/** The row around what differs between one step and several: the list, what is chosen in it, and choosing. */
function rowAround(
  { sources, readOnly }: Pick<DiagramCopyViewState, 'sources' | 'readOnly'>,
  { t, choose }: DiagramCopyViewDeps,
  own: Pick<DiagramCopyViewRow, 'reason' | 'reasonInFull' | 'apply' | 'placeholder'> & {
    /** No step can be chosen at all. */
    nothing: boolean;
    /** Why Previous step cannot be chosen; null when it can. */
    previousReason: string | null;
    chosen: ReturnType<typeof chosenCopyViewSource>;
    /** Apply is running, for the choice made. */
    applying: boolean;
  }
): DiagramCopyViewRow {
  const { nothing, previousReason, chosen, applying, ...drawn } = own;
  const locked = readOnly || nothing;
  return {
    ...drawn,
    entries: nothing ? [] : entriesOf(t, sources, previousReason),
    value: chosen ? (chosen.from === 'previous' ? PREVIOUS : STEP + chosen.source.id) : null,
    locked,
    choiceHeld: locked || applying,
    chosen: chosen ? { stepId: chosen.source.id, from: chosen.from } : null,
    choose: (value) => {
      if (value === PREVIOUS) choose({ kind: 'previous' });
      else if (value.startsWith(STEP)) choose({ kind: 'step', stepId: value.slice(STEP.length) });
    },
  };
}

/**
 * The Copy view from row for a step shown in 3D, flat, as a crease pattern
 * or Simulated. Previous step is chosen until another entry is, and is held —
 * the dropdown empty — when the step before cannot give its view; an entry
 * chosen that is no longer listed is no choice.
 */
export function buildDiagramCopyViewRow(
  state: DiagramCopyViewState,
  deps: DiagramCopyViewDeps
): DiagramCopyViewRow {
  const { t } = deps;
  const { previous, listed } = state.sources;
  const previousReason = previousHeldReason(t, previous);

  // Nothing to choose: Perspective, or no step shown this way.
  const nothing = state.target === 'perspective' || listed.length === 0;
  const chosen = nothing ? null : chosenCopyViewSource(state.chosen, state.sources);
  const applyReason = chosen ? applyHeldReason(t, state.apply, chosen.source.number) : null;
  // One reason, the first that holds: the row's — the step before's own where it is shown this
  // way but cannot give its view — then the step before's while it stays chosen, then Apply's.
  const reason = nothing
    ? ((state.target !== 'perspective' ? onlyHeldReason(t, state.sources, previousReason) : null) ??
      rowHeldReason(t, state.target))
    : chosen
      ? applyReason
      : state.chosen.kind === 'previous'
        ? previousReason
        : null;

  const held = state.readOnly || chosen === null || applyReason !== null;
  const waiting = !held && (state.busy || state.applying || state.apply.kind === 'reading');
  return rowAround(state, deps, {
    nothing,
    previousReason,
    chosen,
    applying: state.applying,
    placeholder: chooseLabel(t),
    reason,
    apply: {
      label: applyLabel(t),
      hint: state.readOnly
        ? readOnlyHint(t)
        : chosen === null
          ? (reason ?? chooseLabel(t))
          : (applyReason ??
            (state.busy
              ? t('panels:diagram.actions.capturingHint', 'Its picture is being captured')
              : applyHint(t, state.target, chosen.source.number))),
      disabled: held,
      waiting,
      run: () => {
        if (!held && !waiting) deps.apply();
      },
    },
  });
}

/** Whether the step before is shown as a view is wanted from, and only held from giving its own. */
function isOnlyHeld(previous: CopyViewSource | null): boolean {
  switch (previous?.gives.kind) {
    case 'no-faces':
    case 'needs-pose':
    case 'picture-only':
    case 'past-newer-card':
      return true;
    default:
      return false;
  }
}

/** What the row for the steps selected, one or several, is built from. */
export interface DiagramBatchCopyViewState {
  /** How the one step selected shows its paper, whose row says of it what Pose's does; null for several, which it counts. */
  alone: StepViewMode | null;
  sources: CopyViewSources;
  /** The entry chosen; null while the one the list starts on is still worked out (`batchCopyViewStart`). */
  chosen: DiagramCopyViewChoice | null;
  /** How the chosen step shows its paper; null with none chosen. */
  mode: StepViewMode | null;
  /** What each step but the chosen one comes to; null while that is worked out, or why the chosen step's own view cannot be read. */
  came: StepsGivenView | SourceUnread | null;
  /** Every step's number, by its id. */
  numbers: ReadonlyMap<string, number>;
  /** How many of them could give a view, and take one, after a Refresh: asked only when no step can now. */
  needRefresh: number;
  /** The run going over several steps' pictures: Apply's, pressed here or on another selection, or a Refresh's. */
  run: DiagramStepsRun | null;
  readOnly: boolean;
  /** A capture of one of them, or of the chosen step, is running: Apply waits for it. */
  busy: boolean;
}

export interface DiagramBatchCopyViewDeps extends DiagramCopyViewDeps {
  /** End the run going. */
  stop: () => void;
}

/** What Apply comes to over several steps, as the row says it. */
interface CameTo {
  /** How many take the view, or may: told only by the press. */
  given: number;
  /** What holds the rest, or Apply itself, counted in one line and in full; null for nothing. */
  reason: string | null;
  inFull: string | null;
}

function cameTo(
  t: TFunction,
  came: StepsGivenView | SourceUnread,
  numbers: ReadonlyMap<string, number>,
  mode: StepViewMode,
  number: number
): CameTo {
  if (typeof came === 'string') {
    const reason = sourceUnreadReason(t, came, number);
    return { given: 0, reason, inFull: reason };
  }
  const given = countOf(came, 'given');
  const left = stepsLeft(came, numbers);
  // Shown already by all that could take it: why Apply has nothing to give, beside those that cannot.
  const same = given === 0 && countOf(came, 'same') > 0 ? [sameReason(t, number)] : [];
  return {
    given,
    reason: stepsLeftLine(t, mode, left) ?? same[0] ?? null,
    inFull: [...same, ...stepsLeftLines(t, mode, left)].join('\n') || null,
  };
}

/**
 * The Copy view from row for the steps selected
 * (`implementation-plans/diagram-batch-copy-view.md`): for one, Pose's own;
 * for several, its list, and an Apply that gives the chosen step's view to
 * each that can take it. While their pictures are captured again, Apply is
 * Stop, and the line how far that is.
 */
export function buildDiagramBatchCopyViewRow(
  state: DiagramBatchCopyViewState,
  deps: DiagramBatchCopyViewDeps
): DiagramCopyViewRow {
  const row = state.alone ? rowOfOne(state.alone, state, deps) : rowOfSeveral(state, deps);
  return duringStepsRun(row, state, deps);
}

/** The row for the one step selected, shown `target`: Pose's. */
function rowOfOne(
  target: StepViewMode,
  { sources, chosen, came, readOnly, busy }: DiagramBatchCopyViewState,
  deps: DiagramCopyViewDeps
): DiagramCopyViewRow {
  return buildDiagramCopyViewRow(
    {
      target,
      sources,
      chosen: chosen ?? { kind: 'previous' },
      apply: applyToOne(came),
      readOnly,
      busy,
      applying: false,
    },
    deps
  );
}

/** What Apply comes to for the one step `came` tells of, as Pose's row takes it. */
function applyToOne(came: DiagramBatchCopyViewState['came']): DiagramCopyViewApply {
  if (came === null) return { kind: 'reading' };
  if (typeof came === 'string') return unreadApply(came);
  const [given = 'given'] = came.values();
  if (given === 'given') return { kind: 'ready' };
  return given === 'same' ? { kind: 'same' } : leftApply(given);
}

/**
 * The row for several steps selected. One that cannot take the view never
 * holds it for the others: the line counts those, its tooltip naming each and
 * why.
 */
function rowOfSeveral(
  state: DiagramBatchCopyViewState,
  deps: DiagramCopyViewDeps
): DiagramCopyViewRow {
  const { t } = deps;
  const { sources, mode } = state;
  const previousReason = previousHeldReason(t, sources.previous, true);
  const nothing = sources.listed.length === 0;
  const chosen =
    nothing || state.chosen === null ? null : chosenCopyViewSource(state.chosen, sources);
  const came =
    chosen && mode && state.came !== null
      ? cameTo(t, state.came, state.numbers, mode, chosen.source.number)
      : null;

  const reason = nothing
    ? nothingToChooseReason(t, state, previousReason)
    : chosen
      ? (came?.reason ?? null)
      : state.chosen?.kind === 'previous'
        ? previousReason
        : null;
  const unchosen = nothing || (state.chosen !== null && chosen === null);
  const held = state.readOnly || unchosen || came?.given === 0;
  const waiting = !held && (state.busy || came === null);
  /** Why Apply cannot be pressed, or what it does; nothing while that is worked out. */
  const applySays = (): string => {
    if (state.readOnly) return readOnlyHint(t);
    if (unchosen) return reason ?? chooseLabel(t);
    if (came?.given === 0) return came.inFull ?? '';
    if (state.busy)
      return t('panels:diagram.pose.copyViewWaitForPicture', 'A picture is being captured');
    return came && mode && chosen ? applyStepsHint(t, mode, came.given, chosen.source.number) : '';
  };

  return rowAround(state, deps, {
    nothing,
    previousReason,
    chosen,
    applying: false,
    // Nothing yet, rather than a step it might not start on.
    placeholder: state.chosen === null && !nothing ? '' : chooseLabel(t),
    reason,
    ...(came?.inFull ? { reasonInFull: came.inFull } : {}),
    apply: {
      label: applyLabel(t),
      hint: applySays(),
      disabled: held,
      waiting,
      run: () => {
        if (!held && !waiting) deps.apply();
      },
    },
  });
}

/**
 * `row`, whose Apply is a run over the steps selected (`stepsRun.ts`), one at
 * a time: Stop while one gives a view, pressed here or on another selection,
 * and held while a Refresh goes.
 */
function duringStepsRun(
  row: DiagramCopyViewRow,
  { alone, run }: DiagramBatchCopyViewState,
  { t, stop }: DiagramBatchCopyViewDeps
): DiagramCopyViewRow {
  const stopLabel = t('panels:diagram.pose.copyViewStop', 'Stop');
  const own = { ...row.apply, otherLabel: stopLabel };
  if (!run) return { ...row, apply: own };
  const apply = { ...own, run: () => undefined };
  if (run.kind === 'refresh') {
    const hint = t(
      'panels:diagram.pose.copyViewWaitForRefresh',
      'Steps are being refreshed. Wait for that to finish, or stop it.'
    );
    return { ...row, apply: { ...apply, hint, disabled: true, waiting: false } };
  }
  // While the view is worked out and pictures only turned, a moment, there is nothing to stop yet.
  if (run.total === 0)
    return { ...row, choiceHeld: true, apply: { ...apply, waiting: !own.disabled } };
  const { reasonInFull: _own, ...rest } = row;
  // "0 of 1" says no more of the one step selected than its card does, being captured.
  const progress =
    alone && run.total === 1
      ? null
      : t('panels:diagram.pose.copyViewProgress', '{{done}} of {{total}}', {
          done: run.done,
          total: run.total,
        });
  return {
    ...rest,
    choiceHeld: true,
    reason: progress,
    apply: {
      label: stopLabel,
      otherLabel: own.label,
      stops: true,
      hint: t('panels:diagram.pose.copyViewStopHint', 'Stop applying the view'),
      disabled: false,
      waiting: false,
      run: stop,
    },
  };
}

/** Why no step can be chosen for several: they need a Refresh, what holds the ones shown as they are, or no other is. */
function nothingToChooseReason(
  t: TFunction,
  { sources, needRefresh }: Pick<DiagramBatchCopyViewState, 'sources' | 'needRefresh'>,
  previousReason: string | null
): string | null {
  if (needRefresh > 0) return needRefreshReason(t, formatStepCount(needRefresh, t), needRefresh);
  return (
    onlyHeldReason(t, sources, previousReason) ??
    t('panels:diagram.pose.copyViewNoneSameWay', 'No other step is shown the same way')
  );
}

/**
 * The step the entry chosen copies from, while it can: Previous step while
 * the step before gives its view, a step while it is listed. Null for none.
 */
export function chosenCopyViewSource(
  choice: DiagramCopyViewChoice,
  { previous, listed }: CopyViewSources
): { source: CopyViewSource; from: 'previous' | 'step' } | null {
  switch (choice.kind) {
    case 'previous':
      return previous?.gives.kind === 'view' ? { source: previous, from: 'previous' } : null;
    case 'step': {
      const source = listed.find((each) => each.id === choice.stepId);
      return source ? { source, from: 'step' } : null;
    }
  }
}
