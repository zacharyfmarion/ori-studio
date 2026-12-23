import type { TFunction } from 'i18next';
import { formatStepRanges } from '../../lib/steps/stepRanges';
import type { CopyViewSource, CopyViewSources } from '../capture/copyViewSources';
import type { StepLeftWhy } from '../capture/passedStepViews';
import type { StepViewMode } from '../capture/stepViewCarry';

/**
 * The Step pane's Copy view from row (`implementation-plans/diagram-copy-step-view.md`):
 * a dropdown of the steps the step open in Pose can take a view from —
 * Previous step first, then each step that can give one, in diagram order —
 * and Apply, which gives the step the chosen step's view once, and a folded
 * step its layer spread with it (`implementation-plans/diagram-copy-view-spread.md`).
 *
 * The row is always there for a step shown in 3D, flat or as a crease
 * pattern, held with its reason when nothing can be copied, so the rows under
 * it never move; the reason sits in a place kept for it under the controls.
 * Text says only what blocks: a view the press is still working out, or one
 * being read, says nothing.
 *
 * React-free and store-free; `useDiagramCopyView` binds it.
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
  /**
   * The step open in Pose needs a Refresh first: its link is out of date, so
   * its picture is not of what Apply would pose; its creases fold another way
   * than when it was posed, so it refused the view; or it is a Fold step's
   * flat picture keeping no faces on the paper, which a Refresh keeps.
   */
  | { kind: 'refresh-target' };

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
  }
}

/** Why the step before the open one cannot give its view; null when it can. */
function previousHeldReason(t: TFunction, previous: CopyViewSource | null): string | null {
  if (!previous) return t('panels:diagram.pose.copyViewFirstStep', 'This is the first step');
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
    case 'past-newer-card':
      return t(
        'panels:diagram.pose.copyViewNewerTurn',
        'Step {{number}} is past a turn from a newer Ori Studio',
        { number }
      );
  }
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

/** Why Apply is held for the chosen step, numbered `number`; null when it is not. */
function applyHeldReason(t: TFunction, apply: DiagramCopyViewApply, number: number): string | null {
  switch (apply.kind) {
    case 'ready':
    case 'reading':
      return null;
    case 'same':
      return t('panels:diagram.pose.copyViewSame', 'Same view as step {{number}}', { number });
    case 'not-carried':
      return notCarriedReason(t, apply.why, number);
    case 'unread':
      return apply.whose === 'source'
        ? t('panels:diagram.pose.copyViewSourceUnread', 'Step {{number}}’s view couldn’t be read', {
            number,
          })
        : t('panels:diagram.pose.copyViewTargetUnread', 'This step’s view couldn’t be read');
    case 'refresh-target':
      return t(
        'panels:diagram.pose.copyViewRefreshTarget',
        'Refresh this step to copy a view onto it'
      );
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
      return t('panels:diagram.pose.copyViewLeftRefresh', {
        count,
        steps,
        defaultValue_one: '{{steps}} needs a Refresh first',
        defaultValue_other: '{{steps}} need a Refresh first',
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
 * What Apply does, as its tooltip says it: a folded step takes the layer
 * spread with the view (`implementation-plans/diagram-copy-view-spread.md`),
 * and in 3D the light, which is fixed to the view
 * (`implementation-plans/diagram-step-light.md`, D9); a crease pattern has
 * no layers.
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
    default:
      return t(
        'panels:diagram.pose.copyViewApplySpreadHint',
        'Give this step the view and layer spread of step {{number}}',
        { number }
      );
  }
}

/**
 * The Copy view from row for a step shown in 3D, flat or as a crease
 * pattern. Previous step is chosen until another entry is, and is held — the
 * dropdown empty — when the step before cannot give its view; an entry
 * chosen that is no longer listed is no choice.
 */
export function buildDiagramCopyViewRow(
  state: DiagramCopyViewState,
  deps: DiagramCopyViewDeps
): DiagramCopyViewRow {
  const { t } = deps;
  const { previous, listed } = state.sources;
  const previousReason = previousHeldReason(t, previous);
  const entries: DiagramCopyViewEntry[] = [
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

  // Nothing to choose: Perspective, or no step shown this way.
  const nothing = state.target === 'perspective' || listed.length === 0;
  const chosen = nothing ? null : chosenCopyViewSource(state.chosen, state.sources);
  const choose = (value: string) => {
    if (value === PREVIOUS) deps.choose({ kind: 'previous' });
    else if (value.startsWith(STEP))
      deps.choose({ kind: 'step', stepId: value.slice(STEP.length) });
  };

  const applyReason = chosen ? applyHeldReason(t, state.apply, chosen.source.number) : null;
  // One reason, the first that holds: the row's — the step before's own where it is shown this
  // way but cannot give its view — then the step before's while it stays chosen, then Apply's.
  const reason = nothing
    ? state.target !== 'perspective' &&
      (previous?.gives.kind === 'no-faces' ||
        previous?.gives.kind === 'picture-only' ||
        previous?.gives.kind === 'past-newer-card')
      ? previousReason
      : rowHeldReason(t, state.target)
    : chosen
      ? applyReason
      : state.chosen.kind === 'previous'
        ? previousReason
        : null;

  const held = state.readOnly || chosen === null || applyReason !== null;
  const waiting = !held && (state.busy || state.applying || state.apply.kind === 'reading');
  const apply: DiagramCopyViewAction = {
    label: t('panels:diagram.pose.copyViewApply', 'Apply'),
    hint: state.readOnly
      ? t(
          'panels:diagram.actions.readOnlyHint',
          'This diagram was made with a newer Ori Studio and opens read-only'
        )
      : chosen === null
        ? (reason ?? t('panels:diagram.pose.copyViewChoose', 'Choose a step'))
        : (applyReason ??
          (state.busy
            ? t('panels:diagram.actions.capturingHint', 'Its picture is being captured')
            : applyHint(t, state.target, chosen.source.number))),
    disabled: held,
    waiting,
    run: () => {
      if (!held && !waiting) deps.apply();
    },
  };

  return {
    entries: nothing ? [] : entries,
    value: chosen ? (chosen.from === 'previous' ? PREVIOUS : STEP + chosen.source.id) : null,
    placeholder: t('panels:diagram.pose.copyViewChoose', 'Choose a step'),
    locked: state.readOnly || nothing,
    choiceHeld: state.readOnly || nothing || state.applying,
    reason,
    apply,
    chosen: chosen ? { stepId: chosen.source.id, from: chosen.from } : null,
    choose,
  };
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
