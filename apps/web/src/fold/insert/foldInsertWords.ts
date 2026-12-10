/**
 * The words of an insert in the tool window
 * (`implementation-plans/fold-insert-step.md`, "Interaction", D7): why a
 * step cannot be made from the step on screen, the commit button's while
 * the later steps fold again, the review's sentences when one of them does
 * not fold as it did, and the button that inserts anyway.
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
import { foldReadOnlyReason, type FoldToolId } from '../tools/foldToolCatalog';
import { foldToolOnlyAtTip, type FoldBlockedReason } from './foldInsertPlacement';

/** The commit button while an insert folds the later steps again: "Refolding 3 of 19". */
export function foldRefoldingLabel(t: TFunction, done: number, total: number): string {
  return t('tools:fold.window.refolding', 'Refolding {{done}} of {{total}}', { done, total });
}

/** The review's commit button: the insert written as it is, its later steps left to fix. */
export function foldInsertAnywayLabel(t: TFunction): string {
  return t('tools:fold.window.insertAnyway', 'Insert anyway');
}

/**
 * Why a step cannot be made from the step on screen (D7), as the tool
 * window's notice says it (`foldInsertWindow`): a title and a sentence. A
 * Repeat says what it repeats.
 */
export function foldBlockedNotice(
  t: TFunction,
  reason: FoldBlockedReason,
  repeat: boolean
): { title: string; text: string } {
  switch (reason) {
    case 'not_insertable':
      return {
        title: t('tools:fold.blocked.notInsertableTitle', 'Not at the last step'),
        text: repeat
          ? t(
              'tools:fold.blocked.notInsertableRepeat',
              'Only a repeat of precreases can go in part way through. Go to the last step to repeat these steps.'
            )
          : t(
              'tools:fold.blocked.notInsertable',
              'Only a precrease can go in part way through. Go to the last step to make this fold.'
            ),
      };
    case 'locked':
      return {
        title: t('tools:fold.blocked.lockedTitle', 'Nothing can go in here'),
        text: foldBlockedSentence(t, 'locked'),
      };
    case 'read_only':
      return {
        title: t('tools:fold.blocked.readOnlyTitle', 'Read-only'),
        text: foldBlockedSentence(t, 'read_only'),
      };
  }
}

/**
 * Why a verb whose step can never go in part way — Turn over, Rotate,
 * Unfold to step, Adjust order, Collapse, Import CP — is not offered at a
 * step that is not the path's tip (D7): the hint a disabled menu row or rail
 * tool shows, and what a key or a menu says when it is pressed anyway.
 */
export function foldNotAtTipHint(t: TFunction): string {
  return t(
    'tools:fold.blocked.notAtTip',
    'Only a precrease can go in part way through. Go to the last step to add this step.'
  );
}

/**
 * Why Repeat is not offered at a step that is not the path's tip, where no
 * precrease comes at or before it (`selectFoldRepeatOffered`, D7): only a
 * repeat of precreases goes in part way.
 */
export function foldRepeatNotAtTipHint(t: TFunction): string {
  return t(
    'tools:fold.blocked.repeatNotAtTip',
    'Only a repeat of precreases can go in part way through, and no precrease comes before this step. Go to the last step to repeat steps.'
  );
}

/**
 * Why `tool` is not offered at a step that is not the path's tip (D7), or
 * null where it is: a tool held for one step that never goes in part way
 * (`foldToolOnlyAtTip`), and Repeat where there is no precrease to repeat
 * (`repeatOffered`, `selectFoldRepeatOffered`). The rail's hint, and what
 * its key says.
 */
export function foldToolNotAtTipHint(
  t: TFunction,
  tool: FoldToolId,
  repeatOffered: boolean
): string | null {
  if (foldToolOnlyAtTip(tool)) return foldNotAtTipHint(t);
  return tool === 'repeat' && !repeatOffered ? foldRepeatNotAtTipHint(t) : null;
}

/**
 * Why nothing can go in at the step on screen, in one sentence: what the
 * Step pane says there, and the window's notice under its title.
 */
export function foldBlockedSentence(t: TFunction, reason: 'locked' | 'read_only'): string {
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
  /** What goes in is a Repeat of precreases: the sentences name its creases, not one crease. */
  repeat?: boolean;
}

/**
 * What the review says, a sentence for each thing that changed, in this
 * order: the step on the path that no longer folds, those that fold
 * differently, the Import CP the crease stops at, and the other branches.
 */
export function foldInsertReviewSentences(
  t: TFunction,
  { report, numberOf, language, repeat = false }: FoldInsertReviewInput
): string[] {
  const { path, offPath } = report;
  const sentences: string[] = [];
  const broken = path.broken ? numberOf(path.broken.id) : null;
  if (path.broken && broken !== null)
    sentences.push(
      repeat
        ? brokenRepeatSentence(t, broken, path.broken.after)
        : brokenSentence(t, broken, path.broken.after)
    );
  const differs = path.differs.flatMap((id) => numberOf(id) ?? []);
  if (differs.length > 0)
    sentences.push(
      repeat ? differsRepeatSentence(t, differs, language) : differsSentence(t, differs, language)
    );
  const stops = path.stopsAt ? numberOf(path.stopsAt) : null;
  if (stops !== null) {
    sentences.push(
      repeat
        ? t(
            'tools:fold.insert.stopsRepeat',
            'The creases stop at step {{step}}, which imports a crease pattern.',
            { step: stops }
          )
        : t(
            'tools:fold.insert.stops',
            'The crease stops at step {{step}}, which imports a crease pattern.',
            { step: stops }
          )
    );
  }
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
  return sentences;
}

/**
 * The review's words as the window's notice says them: its sentences
 * ({@link foldInsertReviewSentences}) one after another, set side by side as
 * the language sets two sentences — with a space between, or none.
 */
export function foldInsertReviewText(t: TFunction, input: FoldInsertReviewInput): string {
  const [first = '', ...rest] = foldInsertReviewSentences(t, input);
  return rest.reduce(
    (said, next) => t('tools:fold.insert.then', '{{said}} {{next}}', { said, next }),
    first
  );
}

/** The step that no longer folds, and how many after it cannot be shown; with none after it, the first sentence alone. */
function brokenSentence(t: TFunction, step: number, after: number): string {
  if (after === 0) {
    return t('tools:fold.insert.brokenLast', 'Step {{step}} no longer folds with this crease.', {
      step,
    });
  }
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
}

function differsSentence(t: TFunction, numbers: readonly number[], language: string): string {
  return numbers.length === 1
    ? t('tools:fold.insert.differsStep', 'Step {{step}} folds differently with this crease.', {
        step: numbers[0],
      })
    : t('tools:fold.insert.differs', 'Steps {{steps}} fold differently with this crease.', {
        steps: formatStepRuns(numbers, language),
      });
}

/** {@link brokenSentence} for a Repeat of precreases: its creases. */
function brokenRepeatSentence(t: TFunction, step: number, after: number): string {
  if (after === 0) {
    return t(
      'tools:fold.insert.brokenLastRepeat',
      'Step {{step}} no longer folds with these creases.',
      { step }
    );
  }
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
}

/** {@link differsSentence} for a Repeat of precreases: its creases. */
function differsRepeatSentence(t: TFunction, numbers: readonly number[], language: string): string {
  return numbers.length === 1
    ? t(
        'tools:fold.insert.differsStepRepeat',
        'Step {{step}} folds differently with these creases.',
        { step: numbers[0] }
      )
    : t('tools:fold.insert.differsRepeat', 'Steps {{steps}} fold differently with these creases.', {
        steps: formatStepRuns(numbers, language),
      });
}
