/**
 * The words of an insert (`implementation-plans/fold-insert-step.md`,
 * "Interaction", D7, D8): why nothing can be made from the step on screen,
 * the commit button's while the later steps fold again, the review's
 * sentences when one of them does not fold as it did, or could not be
 * checked, and the button that inserts anyway; and, once an insert fails,
 * its title, why it failed, what Replace deletes, and Replace's button. The
 * sentences name what goes in as the folder knows it (`foldInsertSubject`):
 * this crease, these creases, this fold, this step. Those about the steps it
 * could not check do not: what went in is no part of why.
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

/** The review's commit button: the insert written as it is, its later steps left to fix. */
export function foldInsertAnywayLabel(t: TFunction): string {
  return t('tools:fold.window.insertAnyway', 'Insert anyway');
}

/** A failed insert's commit button (D8): the step written in place of the later steps. */
export function foldInsertReplaceLabel(t: TFunction): string {
  return t('tools:fold.window.replace', 'Replace');
}

/** What a failed insert is titled, wherever it asks (D8). */
export function foldInsertFailedTitle(t: TFunction): string {
  return t('tools:fold.insert.failedTitle', 'Insertion failed');
}

/** The review's title, wherever it asks: the tool window's notice and the dialog alike. */
export function foldInsertReviewTitle(t: TFunction): string {
  return t('tools:fold.insert.reviewTitle', 'Later steps change');
}

/**
 * Why an insert failed where the refold could not keep what goes in there
 * at all (D8): no step to name, only the later steps.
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

export interface FoldInsertReplaceInput {
  /**
   * The numbers of the steps on the path that Replace deletes, as the
   * review numbers them; a turn has none, and is not named.
   */
  numbers: readonly number[];
  /** How many branches leave those steps: deleted with them. */
  branches: number;
  /** The language step runs are listed in (`formatStepRuns`). */
  language: string;
  /** What goes in, as the sentences name it. */
  subject: FoldInsertSubject;
}

/**
 * What Replace does (D8), after a failed insert says what broke: which
 * steps it deletes and what becomes the last step, then, where branches
 * leave those steps, that they go too.
 */
export function foldInsertReplaceSentences(
  t: TFunction,
  { numbers, branches, language, subject }: FoldInsertReplaceInput
): string[] {
  const sentences = [replaceSentence(t, numbers, language, subject)];
  if (branches > 0) {
    sentences.push(
      t('tools:fold.insert.replaceBranches', 'Steps on {{count}} other branches are deleted too.', {
        count: branches,
        defaultValue_one: 'Steps on another branch are deleted too.',
      })
    );
  }
  return sentences;
}

/** Replace's sentence: the steps by their numbers — one, several as runs, or none to name — and what is last after it. */
function replaceSentence(
  t: TFunction,
  numbers: readonly number[],
  language: string,
  subject: FoldInsertSubject
): string {
  if (numbers.length === 0) {
    switch (subject) {
      case 'crease':
        return t(
          'tools:fold.insert.replaceLater',
          'Replace deletes the later steps and makes this crease the last step.'
        );
      case 'creases':
        return t(
          'tools:fold.insert.replaceLaterRepeat',
          'Replace deletes the later steps and makes these creases the last step.'
        );
      case 'fold':
        return t(
          'tools:fold.insert.replaceLaterFold',
          'Replace deletes the later steps and makes this fold the last step.'
        );
      case 'step':
        return t(
          'tools:fold.insert.replaceLaterOther',
          'Replace deletes the later steps and makes this step the last one.'
        );
    }
  }
  if (numbers.length === 1) {
    const step = numbers[0];
    switch (subject) {
      case 'crease':
        return t(
          'tools:fold.insert.replaceStep',
          'Replace deletes step {{step}} and makes this crease the last step.',
          { step }
        );
      case 'creases':
        return t(
          'tools:fold.insert.replaceStepRepeat',
          'Replace deletes step {{step}} and makes these creases the last step.',
          { step }
        );
      case 'fold':
        return t(
          'tools:fold.insert.replaceStepFold',
          'Replace deletes step {{step}} and makes this fold the last step.',
          { step }
        );
      case 'step':
        return t(
          'tools:fold.insert.replaceStepOther',
          'Replace deletes step {{step}} and makes this step the last one.',
          { step }
        );
    }
  }
  const steps = formatStepRuns(numbers, language);
  switch (subject) {
    case 'crease':
      return t(
        'tools:fold.insert.replace',
        'Replace deletes steps {{steps}} and makes this crease the last step.',
        { steps }
      );
    case 'creases':
      return t(
        'tools:fold.insert.replaceRepeat',
        'Replace deletes steps {{steps}} and makes these creases the last step.',
        { steps }
      );
    case 'fold':
      return t(
        'tools:fold.insert.replaceFold',
        'Replace deletes steps {{steps}} and makes this fold the last step.',
        { steps }
      );
    case 'step':
      return t(
        'tools:fold.insert.replaceOther',
        'Replace deletes steps {{steps}} and makes this step the last one.',
        { steps }
      );
  }
}

/**
 * Why nothing can be made from the step on screen, as the tool window's
 * notice says it (`foldInsertWindow`): a title and a sentence.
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
 * Step pane says there, and the window's notice under its title.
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
 * What the review says, a sentence for each thing that changed, in this
 * order: the step on the path that no longer folds, those that fold
 * differently, those the refold could not check (D8), the Import CP what goes
 * in stops at, and the other branches — those that change, then those with
 * a step it could not check.
 */
export function foldInsertReviewSentences(
  t: TFunction,
  { report, numberOf, language, subject }: FoldInsertReviewInput
): string[] {
  const { path, offPath } = report;
  const sentences: string[] = [];
  const broken = path.broken ? numberOf(path.broken.id) : null;
  if (path.broken && broken !== null)
    sentences.push(brokenSentence(t, subject, broken, path.broken.after));
  const differs = path.differs.flatMap((id) => numberOf(id) ?? []);
  if (differs.length > 0) sentences.push(differsSentence(t, subject, differs, language));
  const unchecked = path.unchecked.flatMap((id) => numberOf(id) ?? []);
  if (unchecked.length > 0) sentences.push(uncheckedSentence(t, unchecked, language));
  const stops = path.stopsAt ? numberOf(path.stopsAt) : null;
  if (stops !== null) sentences.push(stopsSentence(t, subject, stops));
  // A branch with a step that breaks and one that differs is counted under
  // both: the larger count never says more branches change than do.
  const branches = Math.max(offPath.brokenBranches, offPath.differsBranches);
  if (branches > 0) {
    sentences.push(
      t('tools:fold.insert.offPath', 'Steps on {{count}} other branches change too.', {
        count: branches,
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

/** The step that no longer folds, and how many after it cannot be shown; with none after it, the first sentence alone. */
function brokenSentence(
  t: TFunction,
  subject: FoldInsertSubject,
  step: number,
  after: number
): string {
  if (after === 0) {
    switch (subject) {
      case 'crease':
        return t(
          'tools:fold.insert.brokenLast',
          'Step {{step}} no longer folds with this crease.',
          {
            step,
          }
        );
      case 'creases':
        return t(
          'tools:fold.insert.brokenLastRepeat',
          'Step {{step}} no longer folds with these creases.',
          { step }
        );
      case 'fold':
        return t(
          'tools:fold.insert.brokenLastFold',
          'Step {{step}} no longer folds with this fold.',
          {
            step,
          }
        );
      case 'step':
        return t(
          'tools:fold.insert.brokenLastOther',
          'Step {{step}} no longer folds with this step in place.',
          { step }
        );
    }
  }
  // `count` is written out in each call, so the extractor sees the plural forms.
  switch (subject) {
    case 'crease':
      return t(
        'tools:fold.insert.broken',
        'Step {{step}} no longer folds with this crease. The {{count}} steps after it can’t be shown.',
        {
          step,
          count: after,
          defaultValue_one:
            'Step {{step}} no longer folds with this crease. The step after it can’t be shown.',
        }
      );
    case 'creases':
      return t(
        'tools:fold.insert.brokenRepeat',
        'Step {{step}} no longer folds with these creases. The {{count}} steps after it can’t be shown.',
        {
          step,
          count: after,
          defaultValue_one:
            'Step {{step}} no longer folds with these creases. The step after it can’t be shown.',
        }
      );
    case 'fold':
      return t(
        'tools:fold.insert.brokenFold',
        'Step {{step}} no longer folds with this fold. The {{count}} steps after it can’t be shown.',
        {
          step,
          count: after,
          defaultValue_one:
            'Step {{step}} no longer folds with this fold. The step after it can’t be shown.',
        }
      );
    case 'step':
      return t(
        'tools:fold.insert.brokenOther',
        'Step {{step}} no longer folds with this step in place. The {{count}} steps after it can’t be shown.',
        {
          step,
          count: after,
          defaultValue_one:
            'Step {{step}} no longer folds with this step in place. The step after it can’t be shown.',
        }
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
