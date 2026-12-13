/**
 * The words of an insert (`implementation-plans/fold-insert-step.md`,
 * "Interaction", D7, D8, D9): why nothing can be made from the step on
 * screen, the commit button's while the later steps fold again, the review's
 * sentences when one of them does not fold as it did, or could not be
 * checked, and the button that inserts anyway; and, once an insert fails,
 * its title, why it failed, and what Insert anyway deletes, which Undo
 * brings back. The sentences name what goes in as the folder knows it
 * (`foldInsertSubject`): this crease, these creases, this fold, this step.
 * Those about the steps it could not check, or about what it deletes, do
 * not: what went in is no part of it.
 *
 * Step numbers are the steps' as they will be once the insert is written.
 * One step or several is said by how many there are, not by the plural form
 * of a count (Russian's "one" is 21 too), as the Diagram's step lists are.
 *
 * Pure: words in, words out. Literal `t()` calls, so the extractor sees each key.
 */
import type { TFunction } from 'i18next';
import { formatStepRuns } from '../../lib/stepNumberList';
import type { FoldRebaseReport } from '../document/foldRebase';
import { foldReadOnlyReason } from '../tools/foldToolCatalog';
import type { FoldBlockedReason } from './foldInsertPlacement';
import type { FoldInsertSubject } from './foldInsertSubject';

/**
 * The commit button's face while an insert folds the later steps again:
 * "Refolding…". The face fills as they do, and {@link foldRefoldingLabel}
 * counts them.
 */
export function foldRefoldingShortLabel(t: TFunction): string {
  return t('tools:fold.window.refoldingShort', 'Refolding…');
}

/**
 * How far the refold has come, in words: "Refolding 3 of 19", the busy
 * commit's title and its name to assistive tech.
 */
export function foldRefoldingLabel(t: TFunction, done: number, total: number): string {
  return t('tools:fold.window.refolding', 'Refolding {{done}} of {{total}}', { done, total });
}

/**
 * The commit button of an insert that asks: the insert written all the same,
 * the later steps as they now fold, any that no longer folds deleted (D9).
 */
export function foldInsertAnywayLabel(t: TFunction): string {
  return t('tools:fold.window.insertAnyway', 'Insert anyway');
}

/** What a failed insert is titled, wherever it asks: Insert anyway deletes steps (D9). */
export function foldInsertFailedTitle(t: TFunction): string {
  return t('tools:fold.insert.failedTitle', 'Insertion failed');
}

/** The review's title, wherever it asks: the tool window's notice and the dialog alike. */
export function foldInsertReviewTitle(t: TFunction): string {
  return t('tools:fold.insert.reviewTitle', 'Later steps change');
}

/**
 * Why an insert failed where the refold could not keep the later steps at
 * all (D8): no step to name, only the later steps.
 */
export function foldInsertRefusedSentence(t: TFunction, subject: FoldInsertSubject): string {
  switch (subject) {
    case 'crease':
      return t(
        'tools:fold.insert.refused',
        'The later steps can’t be kept with this crease in place.'
      );
    case 'creases':
      return t(
        'tools:fold.insert.refusedRepeat',
        'The later steps can’t be kept with these creases in place.'
      );
    case 'fold':
      return t(
        'tools:fold.insert.refusedFold',
        'The later steps can’t be kept with this fold in place.'
      );
    case 'step':
      return t(
        'tools:fold.insert.refusedOther',
        'The later steps can’t be kept with this step in place.'
      );
  }
}

export interface FoldInsertDeletesInput {
  /**
   * The numbers of the path's steps Insert anyway deletes, as the review
   * numbers them; a turn has none, and is not named.
   */
  numbers: readonly number[];
  /** Whether it deletes any of the path's steps, named or not. */
  onPath: boolean;
  /**
   * How many branches off the path it deletes steps of. Where it deletes
   * none of the path's, each holds a step that no longer folds.
   */
  branches: number;
  /** How many steps it deletes in all, every branch's included. */
  count: number;
  /** Whether it makes what goes in the last step: the refold could not keep the steps after it. */
  last: boolean;
  /** The language step runs are listed in (`formatStepRuns`). */
  language: string;
  /** What goes in, as the sentences name it. */
  subject: FoldInsertSubject;
}

/**
 * What Insert anyway deletes (D9), after a failed insert says what broke on
 * the path: the path's steps — and, where it makes what goes in the last
 * step, that too —, then the branches, and that Undo brings them back: "it"
 * for one step, "them" for more.
 *
 * Where only steps on other branches go, nothing said before names them, so
 * it says first that a step there no longer folds, and then what Insert
 * anyway deletes as "it" or "them": that step, or one on each branch, and
 * the steps after them where more go.
 */
export function foldInsertDeletesSentences(
  t: TFunction,
  { numbers, onPath, branches, count, last, language, subject }: FoldInsertDeletesInput
): string[] {
  const sentences: string[] = [];
  if (last) sentences.push(lastSentence(t, numbers, language, subject));
  else if (onPath) sentences.push(deletesSentence(t, numbers, language));
  if (branches > 0) {
    if (last || onPath) {
      sentences.push(
        t(
          'tools:fold.insert.deletedBranches',
          'Steps on {{count}} other branches are deleted too.',
          {
            count: branches,
            defaultValue_one: 'Steps on another branch are deleted too.',
          }
        )
      );
    } else {
      sentences.push(
        brokenBranchesSentence(t, subject, branches),
        branchDeletesSentence(t, branches, count)
      );
    }
  }
  sentences.push(
    count === 1
      ? t('tools:fold.insert.undoOne', 'Undo brings it back.')
      : t('tools:fold.insert.undo', 'Undo brings them back.')
  );
  return sentences;
}

/**
 * A step on another branch that no longer folds — one on each of several
 * branches —, where only steps on other branches go. One branch or several
 * is said by how many there are, as the step numbers are.
 */
function brokenBranchesSentence(
  t: TFunction,
  subject: FoldInsertSubject,
  branches: number
): string {
  if (branches === 1) {
    switch (subject) {
      case 'crease':
        return t(
          'tools:fold.insert.brokenBranch',
          'A step on another branch no longer folds with this crease.'
        );
      case 'creases':
        return t(
          'tools:fold.insert.brokenBranchRepeat',
          'A step on another branch no longer folds with these creases.'
        );
      case 'fold':
        return t(
          'tools:fold.insert.brokenBranchFold',
          'A step on another branch no longer folds with this fold.'
        );
      case 'step':
        return t(
          'tools:fold.insert.brokenBranchOther',
          'A step on another branch no longer folds with this step in place.'
        );
    }
  }
  const count = branches;
  switch (subject) {
    case 'crease':
      return t(
        'tools:fold.insert.brokenBranches',
        'Steps on {{count}} other branches no longer fold with this crease.',
        { count }
      );
    case 'creases':
      return t(
        'tools:fold.insert.brokenBranchesRepeat',
        'Steps on {{count}} other branches no longer fold with these creases.',
        { count }
      );
    case 'fold':
      return t(
        'tools:fold.insert.brokenBranchesFold',
        'Steps on {{count}} other branches no longer fold with this fold.',
        { count }
      );
    case 'step':
      return t(
        'tools:fold.insert.brokenBranchesOther',
        'Steps on {{count}} other branches no longer fold with this step in place.',
        { count }
      );
  }
}

/**
 * What Insert anyway deletes where only steps on other branches go, after
 * {@link brokenBranchesSentence}: the step that no longer folds on each, and
 * the steps after them where more go than one a branch.
 */
function branchDeletesSentence(t: TFunction, branches: number, count: number): string {
  if (branches === 1) {
    return count === 1
      ? t('tools:fold.insert.deletesBrokenBranch', 'Insert anyway deletes it.')
      : t(
          'tools:fold.insert.deletesBrokenBranchLater',
          'Insert anyway deletes it and the steps after it.'
        );
  }
  return count === branches
    ? t('tools:fold.insert.deletesBrokenBranches', 'Insert anyway deletes them.')
    : t(
        'tools:fold.insert.deletesBrokenBranchesLater',
        'Insert anyway deletes them and the steps after them.'
      );
}

/** The path's steps Insert anyway deletes: one by its number, several as runs, or none to name. */
function deletesSentence(t: TFunction, numbers: readonly number[], language: string): string {
  if (numbers.length === 0)
    return t('tools:fold.insert.deletesLater', 'Insert anyway deletes the later steps.');
  if (numbers.length === 1) {
    return t('tools:fold.insert.deletesStep', 'Insert anyway deletes step {{step}}.', {
      step: numbers[0],
    });
  }
  return t('tools:fold.insert.deletes', 'Insert anyway deletes steps {{steps}}.', {
    steps: formatStepRuns(numbers, language),
  });
}

/**
 * The steps after the step on screen, which Insert anyway deletes where the
 * refold could not keep them, and what is last after it: the steps by their
 * numbers — one, several as runs, or none to name.
 */
function lastSentence(
  t: TFunction,
  numbers: readonly number[],
  language: string,
  subject: FoldInsertSubject
): string {
  if (numbers.length === 0) {
    switch (subject) {
      case 'crease':
        return t(
          'tools:fold.insert.lastLater',
          'Insert anyway deletes the later steps and makes this crease the last step.'
        );
      case 'creases':
        return t(
          'tools:fold.insert.lastLaterRepeat',
          'Insert anyway deletes the later steps and makes these creases the last step.'
        );
      case 'fold':
        return t(
          'tools:fold.insert.lastLaterFold',
          'Insert anyway deletes the later steps and makes this fold the last step.'
        );
      case 'step':
        return t(
          'tools:fold.insert.lastLaterOther',
          'Insert anyway deletes the later steps and makes this step the last one.'
        );
    }
  }
  if (numbers.length === 1) {
    const step = numbers[0];
    switch (subject) {
      case 'crease':
        return t(
          'tools:fold.insert.lastStep',
          'Insert anyway deletes step {{step}} and makes this crease the last step.',
          { step }
        );
      case 'creases':
        return t(
          'tools:fold.insert.lastStepRepeat',
          'Insert anyway deletes step {{step}} and makes these creases the last step.',
          { step }
        );
      case 'fold':
        return t(
          'tools:fold.insert.lastStepFold',
          'Insert anyway deletes step {{step}} and makes this fold the last step.',
          { step }
        );
      case 'step':
        return t(
          'tools:fold.insert.lastStepOther',
          'Insert anyway deletes step {{step}} and makes this step the last one.',
          { step }
        );
    }
  }
  const steps = formatStepRuns(numbers, language);
  switch (subject) {
    case 'crease':
      return t(
        'tools:fold.insert.last',
        'Insert anyway deletes steps {{steps}} and makes this crease the last step.',
        { steps }
      );
    case 'creases':
      return t(
        'tools:fold.insert.lastRepeat',
        'Insert anyway deletes steps {{steps}} and makes these creases the last step.',
        { steps }
      );
    case 'fold':
      return t(
        'tools:fold.insert.lastFold',
        'Insert anyway deletes steps {{steps}} and makes this fold the last step.',
        { steps }
      );
    case 'step':
      return t(
        'tools:fold.insert.lastOther',
        'Insert anyway deletes steps {{steps}} and makes this step the last one.',
        { steps }
      );
  }
}

/**
 * Why nothing can be made from the step on screen, as the tool window's
 * notice says it (`foldInsertWindow`): a title and a sentence. The Step
 * pane's warning is the sentence alone.
 */
export function foldBlockedNotice(
  t: TFunction,
  reason: FoldBlockedReason
): { title: string; text: string } {
  return reason === 'locked'
    ? {
        title: t('tools:fold.blocked.lockedTitle', 'Nothing can go in here'),
        text: foldBlockedSentence(t, 'locked'),
      }
    : {
        title: t('tools:fold.blocked.readOnlyTitle', 'Read-only'),
        text: foldBlockedSentence(t, 'read_only'),
      };
}

/**
 * Why nothing can go in at the step on screen, in one sentence: what the
 * Step pane warns there, part way along the path (`foldBlockedHere`), and
 * the window's notice under its title — both through {@link foldBlockedNotice}.
 */
export function foldBlockedSentence(t: TFunction, reason: FoldBlockedReason): string {
  return reason === 'locked'
    ? t(
        'tools:fold.blocked.locked',
        'A later step is from a newer Ori Studio, so nothing can go in before it.'
      )
    : foldReadOnlyReason(t, 'newer');
}

export interface FoldInsertReviewInput {
  report: FoldRebaseReport;
  /**
   * The number a step is shown with once the insert is written; null for a
   * turn, which has none and is left out of what is said.
   */
  numberOf: (id: string) => number | null;
  /** The language step runs are listed in (`formatStepRuns`). */
  language: string;
  /** What goes in, as the sentences name it. */
  subject: FoldInsertSubject;
}

/**
 * What the review says — and a failed insert, before what Insert anyway
 * deletes (D9) —, a sentence for each thing that changed, in this order: the
 * step on the path that no longer folds, those that fold differently, those
 * the refold could not check (D8), the Import CP what goes in stops at, and
 * the other branches — those with a step that folds differently, then those
 * with a step it could not check. A branch with a step that no longer folds
 * is said with what Insert anyway deletes of it
 * ({@link foldInsertDeletesSentences}); only a failed insert has one.
 */
export function foldInsertReviewSentences(
  t: TFunction,
  { report, numberOf, language, subject }: FoldInsertReviewInput
): string[] {
  const { path, offPath } = report;
  const sentences: string[] = [];
  const broken = path.broken ? numberOf(path.broken.id) : null;
  if (broken !== null) sentences.push(brokenSentence(t, subject, broken));
  const differs = path.differs.flatMap((id) => numberOf(id) ?? []);
  if (differs.length > 0) sentences.push(differsSentence(t, subject, differs, language));
  const unchecked = path.unchecked.flatMap((id) => numberOf(id) ?? []);
  if (unchecked.length > 0) sentences.push(uncheckedSentence(t, unchecked, language));
  const stops = path.stopsAt ? numberOf(path.stopsAt) : null;
  if (stops !== null) sentences.push(stopsSentence(t, subject, stops));
  if (offPath.differsBranches > 0) {
    sentences.push(
      t('tools:fold.insert.offPath', 'Steps on {{count}} other branches change too.', {
        count: offPath.differsBranches,
        defaultValue_one: 'Steps on another branch change too.',
      })
    );
  }
  if (offPath.uncheckedBranches > 0) {
    sentences.push(
      t(
        'tools:fold.insert.offPathUnchecked',
        'Steps on {{count}} other branches couldn’t be checked: they have too many creases.',
        {
          count: offPath.uncheckedBranches,
          defaultValue_one:
            'Steps on another branch couldn’t be checked: they have too many creases.',
        }
      )
    );
  }
  return sentences;
}

/**
 * Sentences set side by side as the language sets two sentences — with a
 * space between, or none: how a notice says several.
 */
export function foldInsertSentencesText(t: TFunction, sentences: readonly string[]): string {
  const [first = '', ...rest] = sentences;
  return rest.reduce(
    (said, next) => t('tools:fold.insert.then', '{{said}} {{next}}', { said, next }),
    first
  );
}

/**
 * The step that no longer folds. What follows it is not said here: Insert
 * anyway deletes it with that step (D9), and says so after.
 */
function brokenSentence(t: TFunction, subject: FoldInsertSubject, step: number): string {
  switch (subject) {
    case 'crease':
      return t('tools:fold.insert.brokenStep', 'Step {{step}} no longer folds with this crease.', {
        step,
      });
    case 'creases':
      return t(
        'tools:fold.insert.brokenStepRepeat',
        'Step {{step}} no longer folds with these creases.',
        { step }
      );
    case 'fold':
      return t(
        'tools:fold.insert.brokenStepFold',
        'Step {{step}} no longer folds with this fold.',
        {
          step,
        }
      );
    case 'step':
      return t(
        'tools:fold.insert.brokenStepOther',
        'Step {{step}} no longer folds with this step in place.',
        { step }
      );
  }
}

/** The steps that fold differently: one by its number, several as runs. */
function differsSentence(
  t: TFunction,
  subject: FoldInsertSubject,
  numbers: readonly number[],
  language: string
): string {
  if (numbers.length === 1) {
    const step = numbers[0];
    switch (subject) {
      case 'crease':
        return t(
          'tools:fold.insert.differsStep',
          'Step {{step}} folds differently with this crease.',
          {
            step,
          }
        );
      case 'creases':
        return t(
          'tools:fold.insert.differsStepRepeat',
          'Step {{step}} folds differently with these creases.',
          { step }
        );
      case 'fold':
        return t(
          'tools:fold.insert.differsStepFold',
          'Step {{step}} folds differently with this fold.',
          {
            step,
          }
        );
      case 'step':
        return t(
          'tools:fold.insert.differsStepOther',
          'Step {{step}} folds differently with this step in place.',
          { step }
        );
    }
  }
  const steps = formatStepRuns(numbers, language);
  switch (subject) {
    case 'crease':
      return t('tools:fold.insert.differs', 'Steps {{steps}} fold differently with this crease.', {
        steps,
      });
    case 'creases':
      return t(
        'tools:fold.insert.differsRepeat',
        'Steps {{steps}} fold differently with these creases.',
        { steps }
      );
    case 'fold':
      return t(
        'tools:fold.insert.differsFold',
        'Steps {{steps}} fold differently with this fold.',
        {
          steps,
        }
      );
    case 'step':
      return t(
        'tools:fold.insert.differsOther',
        'Steps {{steps}} fold differently with this step in place.',
        { steps }
      );
  }
}

/**
 * The steps the refold could not check, too many creases to compare (D8):
 * one by its number, several as runs. What was put in is no part of why, so
 * the sentence does not name it.
 */
function uncheckedSentence(t: TFunction, numbers: readonly number[], language: string): string {
  if (numbers.length === 1) {
    return t(
      'tools:fold.insert.uncheckedStep',
      'Step {{step}} couldn’t be checked: it has too many creases.',
      { step: numbers[0] }
    );
  }
  return t(
    'tools:fold.insert.unchecked',
    'Steps {{steps}} couldn’t be checked: they have too many creases.',
    { steps: formatStepRuns(numbers, language) }
  );
}

/** The Import CP what goes in stops at: the pattern it imports replaces it. */
function stopsSentence(t: TFunction, subject: FoldInsertSubject, step: number): string {
  switch (subject) {
    case 'crease':
      return t(
        'tools:fold.insert.stops',
        'The crease stops at step {{step}}, which imports a crease pattern.',
        { step }
      );
    case 'creases':
      return t(
        'tools:fold.insert.stopsRepeat',
        'The creases stop at step {{step}}, which imports a crease pattern.',
        { step }
      );
    case 'fold':
      return t(
        'tools:fold.insert.stopsFold',
        'The fold stops at step {{step}}, which imports a crease pattern.',
        { step }
      );
    case 'step':
      return t(
        'tools:fold.insert.stopsOther',
        'What this step changes stops at step {{step}}, which imports a crease pattern.',
        { step }
      );
  }
}
