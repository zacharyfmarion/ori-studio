/**
 * What an insert asks, wherever it asks it (`implementation-plans/fold-insert-step.md`,
 * D3, D8): in the tool window of the verb that made the step, or in the
 * insert's own dialog for a verb with none (`foldInsertAsker`). One model,
 * so both say the same words over the same buttons.
 *
 * - **Review** (D3): the later steps fold, but not all as they did. Its
 *   sentences, a warning, over Cancel and Insert anyway.
 * - **Failed** (D8): a step on the path no longer folds, or the refold could
 *   not keep what goes in there. Titled "Insertion failed": what broke, as
 *   the review says it, then what Replace deletes; over Cancel and Replace.
 *   Where the refold ran, Insert anyway is still offered, beside the
 *   sentences: it writes the insert as the review's does, the steps before
 *   the break kept.
 *
 * Neither Replace nor Insert anyway names a key: each takes a click (D3).
 *
 * Pure: words in, the ask out.
 */
import type { TFunction } from 'i18next';
import type { FoldInsertProgress } from '../session/foldSessionInsert';
import { foldInsertSubject } from './foldInsertSubject';
import {
  foldInsertAnywayLabel,
  foldInsertFailedTitle,
  foldInsertRefusedSentence,
  foldInsertReplaceLabel,
  foldInsertReplaceSentences,
  foldInsertReviewSentences,
  foldInsertReviewTitle,
  foldInsertSentencesText,
} from './foldInsertWords';

/** The review's notice, by its code: what the window, the dialog and their tests find it by. */
export const FOLD_INSERT_REVIEW = 'insert_review';

/** A failed insert's notice, by its code (D8). */
export const FOLD_INSERT_FAILED = 'insert_failed';

/** An insert that asks: in review, or failed. */
export type FoldInsertAsking = Extract<FoldInsertProgress, { status: 'review' | 'failed' }>;

export interface FoldInsertAsk {
  /** The review's or the failure's. */
  readonly code: typeof FOLD_INSERT_REVIEW | typeof FOLD_INSERT_FAILED;
  /** The notice's title: none for the review, which the window says untitled. */
  readonly title: string;
  /** The dialog's title: the notice's, or the review's own where the notice has none. */
  readonly heading: string;
  /** Its sentences, as the language sets them side by side. */
  readonly text: string;
  /** Insert anyway's label, offered beside the sentences: a failed insert whose refold ran. Null where it is not. */
  readonly anyway: string | null;
  /** The commit: Insert anyway in review (`confirm`), Replace once failed (`replace`). */
  readonly commit: { readonly answer: 'confirm' | 'replace'; readonly label: string };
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
  if (insert.status === 'review') {
    return {
      code: FOLD_INSERT_REVIEW,
      title: '',
      heading: foldInsertReviewTitle(t),
      text: foldInsertSentencesText(t, said),
      anyway: null,
      commit: { answer: 'confirm', label: foldInsertAnywayLabel(t) },
    };
  }
  const { cause, deletes } = insert.failure;
  // Refused, nothing was folded again to name: only that the later steps cannot stay.
  const broke = cause === 'refused' ? [foldInsertRefusedSentence(t, subject)] : said;
  const replace = foldInsertReplaceSentences(t, {
    numbers: deletes.path.flatMap((id) => numberOf(id) ?? []),
    branches: deletes.branches,
    language,
    subject,
  });
  const title = foldInsertFailedTitle(t);
  return {
    code: FOLD_INSERT_FAILED,
    title,
    heading: title,
    text: foldInsertSentencesText(t, [...broke, ...replace]),
    anyway: cause === 'broken' ? foldInsertAnywayLabel(t) : null,
    commit: { answer: 'replace', label: foldInsertReplaceLabel(t) },
  };
}
