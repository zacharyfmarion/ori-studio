/**
 * An insert in the Fold tool window (`implementation-plans/fold-insert-step.md`,
 * "Interaction" 2–5, D7, D8): what the window's dock says where no step can
 * be made from the step on screen, and while an insert runs.
 *
 * - **Blocked.** Anything under a newer build's step, or in a read-only
 *   sequence, cannot be made there: the commit is disabled and the refusal
 *   slot says why, a warning. Being part way along the path is no reason:
 *   any one step tries the insert there (D8).
 * - **Running.** The commit counts the later steps as they fold again, a
 *   spinner beside it, Cancel going back to the preview; then what the
 *   insert asks (`foldInsertAsk`), a warning: the review's sentences over
 *   Cancel and Insert anyway (D3), or, once it failed, "Insertion failed"
 *   over Cancel and Replace, Insert anyway beside the sentences where the
 *   refold ran (D8). An insert that asks in its own dialog instead — a step
 *   with no window of its own, made while one is open — leaves the window
 *   busy until it is answered there.
 *
 * The controls that make the crease — its kind, its moving side, its layers,
 * its extent and its line mode — are held still while an insert runs,
 * because the insert writes the crease it took when it began, and the window
 * must never show another. The answers are the footer's, not the notice's,
 * so the dock never shows two Cancels — but for a failed insert's Insert
 * anyway, the one way on that is not its commit. Neither the busy commit nor
 * an answer names a key: Enter does nothing while an insert runs, and each
 * answer takes a click (D3).
 *
 * Pure: words in, the window's model out.
 */
import type { TFunction } from 'i18next';
import type { FoldInsertProgress } from '../session/foldSessionInsert';
import type { FoldToolWindowModel, FoldWindowButton } from '../tools/foldToolWindow';
import type { FoldInsertAsk } from './foldInsertAsk';
import type { FoldInsertAsker } from './foldInsertAsker';
import type { FoldBlockedReason } from './foldInsertPlacement';
import { foldBlockedNotice, foldRefoldingLabel, foldRefoldingShortLabel } from './foldInsertWords';

/** Insert anyway beside a failed insert's sentences, by its id. */
export const FOLD_INSERT_ANYWAY = 'insert_anyway';

/** A blocked step's notice, by its code and reason (`insert_blocked_locked`, …). */
export const foldBlockedCode = (reason: FoldBlockedReason): string => `insert_blocked_${reason}`;

/** Why the step in hand cannot be made from the step on screen, as the window says it. */
export interface FoldInsertBlocked {
  readonly reason: FoldBlockedReason;
}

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
  /** What the insert asks, once it asks (`foldInsertAsk`); null while it asks nothing. */
  ask: FoldInsertAsk | null;
  /** Where it asks (`foldInsertAsker`): anywhere but its own dialog, the window. */
  asker: FoldInsertAsker | null;
  /** Why the step in hand cannot be made here; null where it can, or the tool makes no step. */
  blocked: FoldInsertBlocked | null;
  /** Insert anyway: write the insert in review, or the failed one whose refold ran. */
  confirm: () => void;
  /** Replace: write the failed insert's step in place of the later steps (D8). */
  replace: () => void;
  /** Stop the insert and go back to the preview; false when none runs. */
  cancel: () => boolean;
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
 * `model` for a step that cannot be made here: the refusal slot says why, a
 * warning in place of anything the engine said — the step could not be made
 * here whatever it answered; the commit is disabled, its label kept, so
 * nothing moves.
 */
function blockedWindow(
  t: TFunction,
  model: FoldToolWindowModel,
  blocked: FoldInsertBlocked
): FoldToolWindowModel {
  const { title, text } = foldBlockedNotice(t, blocked.reason);
  return {
    ...model,
    refusal: {
      code: foldBlockedCode(blocked.reason),
      tone: 'warning',
      title,
      text,
      actions: [],
    },
    held: false,
    // The commit keeps its label, so nothing moves, and takes no click.
    footer: model.footer && {
      ...model.footer,
      commit: { ...model.footer.commit, disabled: true, busy: false, run: () => undefined },
    },
  };
}

/**
 * The tool window as Insert leaves it: `model` as the tool in hand words it,
 * with no insert under way and nothing in the way. A step that cannot be
 * made here disables the commit and says why ({@link blockedWindow}). While
 * an insert runs, the dock is taken over. Refolding — and while the insert
 * waits to start, at 0 of every step it will fold — the commit reads
 * "Refolding…", busy and taking no click, its face filling as the later
 * steps fold again and its title counting them ("Refolding 3 of 19"). Once
 * it asks, the refusal slot holds what it asks, a warning: the review's
 * words, titled "Later steps change", over Insert anyway, or a failure's,
 * titled "Insertion failed", over Replace, with Insert anyway beside its
 * words where the refold ran. Cancel stops the insert whatever it is doing.
 * An insert asking in its own dialog leaves the commit busy, at its last
 * count. The controls that make the crease are held still. With no window,
 * none.
 */
export function foldInsertWindow(
  t: TFunction,
  shown: FoldToolWindowModel | null,
  view: FoldInsertWindowView
): FoldToolWindowModel | null {
  if (!shown) return null;
  if (!view.busy) return view.blocked ? blockedWindow(t, shown, view.blocked) : shown;
  const model = heldStill(shown);
  const { insert, ask } = view;
  const cancel: FoldWindowButton = {
    label: t('tools:fold.window.cancel', 'Cancel'),
    shortcut: 'viewport.cancel',
    disabled: false,
    run: () => void view.cancel(),
  };
  const footer = (commit: FoldWindowButton): FoldToolWindowModel['footer'] => ({
    ...(model.footer?.aside ? { aside: model.footer.aside } : {}),
    cancel,
    commit,
  });
  if (ask && view.asker !== 'dialog') {
    return {
      ...model,
      refusal: {
        code: ask.code,
        tone: 'warning',
        title: ask.title,
        text: ask.text,
        actions: ask.anyway
          ? [{ id: FOLD_INSERT_ANYWAY, label: ask.anyway, run: view.confirm }]
          : [],
      },
      held: false,
      footer: footer({
        label: ask.commit.label,
        disabled: false,
        run: ask.commit.answer === 'replace' ? view.replace : view.confirm,
      }),
    };
  }
  const started = insert.status !== 'idle';
  const done = started ? insert.done : 0;
  const total = started ? insert.total : view.total;
  return {
    ...model,
    footer: footer({
      label: foldRefoldingShortLabel(t),
      disabled: true,
      busy: true,
      progress: { done, total, said: foldRefoldingLabel(t, done, total) },
      run: NOTHING,
    }),
  };
}
