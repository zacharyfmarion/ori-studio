/**
 * What an insert asks, wherever it asks it (`implementation-plans/fold-insert-step.md`,
 * D3, D8, D9): in the tool window of the verb that made the step, or in the
 * insert's own dialog for a verb with none (`foldInsertAsker`). One model,
 * so both say the same words over the same buttons: Cancel, and Insert
 * anyway, the commit.
 *
 * - **Review** (D3): the later steps fold, but not all as they did, and
 *   Insert anyway deletes nothing. Titled "Later steps change": its
 *   sentences, a warning.
 * - **Failed** (D9): Insert anyway deletes steps — a step that folded no
 *   longer folds, and goes with every step after it; or the refold could not
 *   keep the steps after what goes in, and every one of them goes. Titled
 *   "Insertion failed": what broke on the path, as the review says it, then
 *   what Insert anyway deletes — a step on another branch that no longer
 *   folds said with it —, and that Undo brings it back.
 *
 * Insert anyway names no key: it takes a click (D3).
 *
 * Pure: words in, the ask out.
 */
import type { TFunction } from 'i18next';
import type { FoldInsertProgress } from '../session/foldSessionInsert';
import { foldInsertSubject } from './foldInsertSubject';
import {
  foldInsertAnywayLabel,
  foldInsertDeletesSentences,
  foldInsertFailedTitle,
  foldInsertRefusedSentence,
  foldInsertReviewSentences,
  foldInsertReviewTitle,
  foldInsertSentencesText,
} from './foldInsertWords';

/** The review's notice, by its code: what the window, the dialog and their tests find it by. */
export const FOLD_INSERT_REVIEW = 'insert_review';

/** A failed insert's notice, by its code (D9). */
export const FOLD_INSERT_FAILED = 'insert_failed';

/** An insert that asks: in review, or failed. */
export type FoldInsertAsking = Extract<FoldInsertProgress, { status: 'review' | 'failed' }>;

export interface FoldInsertAsk {
  /** The review's or the failure's. */
  readonly code: typeof FOLD_INSERT_REVIEW | typeof FOLD_INSERT_FAILED;
  /** Its title, the window's notice and the dialog alike: "Later steps change" or "Insertion failed". */
  readonly title: string;
  /** Its sentences, as the language sets them side by side. */
  readonly text: string;
  /** The commit's label: Insert anyway, the one answer besides Cancel. */
  readonly commit: string;
}

export interface FoldInsertAskInput {
  readonly insert: FoldInsertAsking;
  /**
   * The number a step is shown with once the insert is written
   * (`foldInsertNumberOf`); null for a turn, which has none and is left out.
   */
  readonly numberOf: (id: string) => number | null;
  /** The language step runs are listed in (`formatStepRuns`). */
  readonly language: string;
}

/** The ask of an insert in review or failed. */
export function foldInsertAsk(
  t: TFunction,
  { insert, numberOf, language }: FoldInsertAskInput
): FoldInsertAsk {
  const subject = foldInsertSubject(insert.op);
  const said = insert.report
    ? foldInsertReviewSentences(t, { report: insert.report, numberOf, language, subject })
    : [];
  const commit = foldInsertAnywayLabel(t);
  if (insert.status === 'review') {
    return {
      code: FOLD_INSERT_REVIEW,
      title: foldInsertReviewTitle(t),
      text: foldInsertSentencesText(t, said),
      commit,
    };
  }
  const { cause, deletes } = insert.failure;
  // Refused, nothing was folded again to name: only that the later steps cannot stay.
  const broke = cause === 'refused' ? [foldInsertRefusedSentence(t, subject)] : said;
  const deleted = foldInsertDeletesSentences(t, {
    numbers: deletes.path.flatMap((id) => numberOf(id) ?? []),
    onPath: deletes.path.length > 0,
    branches: deletes.branches,
    count: deletes.count,
    last: cause === 'refused',
    language,
    subject,
  });
  return {
    code: FOLD_INSERT_FAILED,
    title: foldInsertFailedTitle(t),
    text: foldInsertSentencesText(t, [...broke, ...deleted]),
    commit,
  };
}
