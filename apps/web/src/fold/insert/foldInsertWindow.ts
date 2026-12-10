/**
 * An insert in the Fold tool window (`implementation-plans/fold-insert-step.md`,
 * "Interaction" 2–5): the Precrease tool's Insert | New branch row, and what
 * the window's dock says while an insert runs — the commit counting the later
 * steps as they fold again, a spinner beside it, Cancel going back to the
 * preview; then the review's sentences, a warning, over Cancel and Insert
 * anyway.
 *
 * The row stays where it is while an insert runs, held still, so nothing in
 * the window moves under the folder; so do the controls that make the crease
 * — its kind, its moving side, its layers, its extent and its line mode —
 * because the insert writes the crease it took when it began, and the window
 * must never show another. The review's buttons are the footer's,
 * not the notice's, so the dock never shows two Cancels; and neither the
 * busy commit nor Insert anyway names a key: Enter does nothing while an
 * insert runs, and Insert anyway takes a click (D3).
 *
 * Pure: words in, the window's model out.
 */
import type { TFunction } from 'i18next';
import type { FoldInsertProgress } from '../session/foldSessionInsert';
import type { FoldToolWindowModel, FoldWindowButton } from '../tools/foldToolWindow';
import type { FoldKindChoice } from '../tools/reverse/reverseToolWindow';
import type { FoldInsertChoice } from './foldInsertPlacement';
import { foldInsertAnywayLabel, foldRefoldingLabel } from './foldInsertWords';

/** The review's notice, by its code: what the dock and its tests find it by. */
export const FOLD_INSERT_REVIEW = 'insert_review';

/** What the tool window shows of an insert (`useFoldInsert`'s binding, as far as the window reads it). */
export interface FoldInsertWindowView {
  /** An insert is under way: from the moment it starts until it is written or stopped. */
  busy: boolean;
  /** Its phase and counts: idle while it waits for the replay and lands its step. */
  insert: FoldInsertProgress;
  /**
   * How many steps an insert after the step on screen folds again, counted
   * over the shown document (`foldInsertRefoldCount`): what the commit counts
   * to while the insert waits to start, before the refold says.
   */
  total: number;
  /** The review's words, once the refold asks; null while no review waits. */
  review: string | null;
  /** Insert anyway: write the insert the review asks about. */
  confirm: () => void;
  /** Stop the insert and go back to the preview; false when none runs. */
  cancel: () => boolean;
}

/**
 * Where a precrease goes, in a row above Cancel and the commit: in before the
 * next step, or on a branch of its own, `value` chosen. Its name is the
 * row's, with no heading over it; the window holds it still while an insert
 * runs ({@link foldInsertWindow}).
 */
export function foldInsertChoice(
  t: TFunction,
  value: FoldInsertChoice,
  set: (choice: FoldInsertChoice) => void
): FoldKindChoice<FoldInsertChoice> {
  return {
    label: t('tools:fold.window.placementLabel', 'Where the crease goes'),
    value,
    options: [
      {
        value: 'insert',
        short: t('tools:fold.window.placementInsert', 'Insert'),
        label: t(
          'tools:fold.window.placementInsertTip',
          'The crease goes in before the next step, and the steps after it fold again on top of it.'
        ),
        disabled: false,
        reason: null,
      },
      {
        value: 'branch',
        short: t('tools:fold.window.placementBranch', 'New branch'),
        label: t(
          'tools:fold.window.placementBranchTip',
          'The crease starts a new branch here. The steps after it stay on the branch they are on.'
        ),
        disabled: false,
        reason: null,
      },
    ],
    disabled: false,
    note: null,
    set,
  };
}

const NOTHING = () => undefined;

/**
 * `model` with the controls that make the crease held still: what an insert
 * writes is the crease it folded the later steps again on top of.
 */
function heldStill(model: FoldToolWindowModel): FoldToolWindowModel {
  return {
    ...model,
    lineMode: model.lineMode && { ...model.lineMode, disabled: true },
    kind: model.kind && { ...model.kind, disabled: true },
    movingSide: model.movingSide && { ...model.movingSide, disabled: true },
    layers: model.layers && { ...model.layers, disabled: true },
    ...(model.extent ? { extent: { ...model.extent, disabled: true } } : {}),
  };
}

/**
 * The tool window while an insert runs: `model` as the tool in hand words
 * it, its dock taken over. Refolding — and while the insert waits to start,
 * at 0 of every step it will fold — the commit reads "Refolding 3 of 19",
 * busy and taking no click; in review, the refusal slot holds the review's
 * words, a warning with no title and no buttons of its own, and the commit
 * reads Insert anyway. Cancel stops the insert either way. The row, where
 * the window has one, stays, held still, as do the controls that make the
 * crease. With no insert under way, or no window, `model` as it is.
 */
export function foldInsertWindow(
  t: TFunction,
  shown: FoldToolWindowModel | null,
  view: FoldInsertWindowView
): FoldToolWindowModel | null {
  if (!view.busy || !shown) return shown;
  const model = heldStill(shown);
  const { insert } = view;
  const placement = model.footer?.placement;
  const cancel: FoldWindowButton = {
    label: t('tools:fold.window.cancel', 'Cancel'),
    shortcut: 'viewport.cancel',
    disabled: false,
    run: () => void view.cancel(),
  };
  const footer = (commit: FoldWindowButton): FoldToolWindowModel['footer'] => ({
    ...(model.footer?.aside ? { aside: model.footer.aside } : {}),
    ...(placement ? { placement: { ...placement, disabled: true } } : {}),
    cancel,
    commit,
  });
  if (insert.status === 'review') {
    return {
      ...model,
      refusal: {
        code: FOLD_INSERT_REVIEW,
        tone: 'warning',
        title: '',
        text: view.review ?? '',
        actions: [],
      },
      held: false,
      footer: footer({ label: foldInsertAnywayLabel(t), disabled: false, run: view.confirm }),
    };
  }
  const refolding = insert.status === 'refolding';
  return {
    ...model,
    footer: footer({
      label: foldRefoldingLabel(
        t,
        refolding ? insert.done : 0,
        refolding ? insert.total : view.total
      ),
      disabled: true,
      busy: true,
      run: NOTHING,
    }),
  };
}
