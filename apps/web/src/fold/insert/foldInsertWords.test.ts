import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { FoldRebaseReport } from '../document/foldRebase';
import {
  foldBlockedNotice,
  foldBlockedSentence,
  foldInsertAnywayLabel,
  foldInsertDeletesSentences,
  foldInsertFailedTitle,
  foldInsertRefusedSentence,
  foldInsertReviewSentences,
  foldInsertReviewTitle,
  foldInsertSentencesText,
  foldRefoldingLabel,
  foldRefoldingShortLabel,
  type FoldInsertDeletesInput,
} from './foldInsertWords';
import type { FoldInsertSubject } from './foldInsertSubject';

const t = i18n.t.bind(i18n);

// The steps as they are numbered once the insert is written; `turn` has no number.
const NUMBERS: Readonly<Record<string, number>> = { s9: 9, s10: 10, s12: 12, s14: 14, s30: 30 };
const numberOf = (id: string): number | null => NUMBERS[id] ?? null;

const CLEAN: FoldRebaseReport = {
  path: { broken: null, differs: [], unchecked: [], stopsAt: null },
  offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
  total: 19,
};

function said(
  path: Partial<FoldRebaseReport['path']> = {},
  offPath: Partial<FoldRebaseReport['offPath']> = {},
  subject: FoldInsertSubject = 'crease'
): string[] {
  return foldInsertReviewSentences(t, {
    report: {
      ...CLEAN,
      path: { ...CLEAN.path, ...path },
      offPath: { ...CLEAN.offPath, ...offPath },
    },
    numberOf,
    language: 'en',
    subject,
  });
}

describe('the words of an insert', () => {
  it('labels the commit button while the later steps fold again, and in review', () => {
    expect(foldRefoldingShortLabel(t)).toBe('Refolding…');
    expect(foldRefoldingLabel(t, 3, 19)).toBe('Refolding 3 of 19');
    expect(foldRefoldingLabel(t, 120, 480)).toBe('Refolding 120 of 480');
    expect(foldInsertAnywayLabel(t)).toBe('Insert anyway');
  });

  it('says nothing when every later step folds as it did', () => {
    expect(said()).toEqual([]);
  });

  it('says which step no longer folds, and nothing of the steps after it: what Insert anyway deletes says that (D9)', () => {
    expect(said({ broken: { id: 's14', code: 'no_side' } })).toEqual([
      'Step 14 no longer folds with this crease.',
    ]);
  });

  it('lists the steps that fold differently, as runs, or names the one', () => {
    expect(said({ differs: ['s9', 's10'] })).toEqual([
      'Steps 9–10 fold differently with this crease.',
    ]);
    expect(said({ differs: ['s12', 's9'] })).toEqual([
      'Steps 9 and 12 fold differently with this crease.',
    ]);
    expect(said({ differs: ['s9'] })).toEqual(['Step 9 folds differently with this crease.']);
    // A turn has no number to name.
    expect(said({ differs: ['turn', 's9'] })).toEqual([
      'Step 9 folds differently with this crease.',
    ]);
    expect(said({ differs: ['turn'] })).toEqual([]);
  });

  it('names the steps it could not check, one by its number or several as runs, whatever goes in (D8)', () => {
    expect(said({ unchecked: ['s9'] })).toEqual([
      'Step 9 couldn’t be checked: it has too many creases.',
    ]);
    expect(said({ unchecked: ['s9', 's10'] })).toEqual([
      'Steps 9–10 couldn’t be checked: they have too many creases.',
    ]);
    expect(said({ unchecked: ['s12', 's9'] }, {}, 'fold')).toEqual([
      'Steps 9 and 12 couldn’t be checked: they have too many creases.',
    ]);
    // A turn has no number to name.
    expect(said({ unchecked: ['turn'] })).toEqual([]);
  });

  it('says where the crease stops, at an Import CP', () => {
    expect(said({ stopsAt: 's30' })).toEqual([
      'The crease stops at step 30, which imports a crease pattern.',
    ]);
  });

  it('counts the other branches with a step that folds differently; one with a step that no longer folds is said with what Insert anyway deletes (D9)', () => {
    expect(said({}, { differsBranches: 1 })).toEqual(['Steps on another branch change too.']);
    expect(said({}, { differsBranches: 2 })).toEqual(['Steps on 2 other branches change too.']);
    expect(said({}, { brokenBranches: 2 })).toEqual([]);
    expect(said({}, { brokenBranches: 1, differsBranches: 2 })).toEqual([
      'Steps on 2 other branches change too.',
    ]);
  });

  it('counts the other branches with a step it could not check apart from those that change (D8)', () => {
    expect(said({}, { uncheckedBranches: 1 })).toEqual([
      'Steps on another branch couldn’t be checked: they have too many creases.',
    ]);
    expect(said({}, { differsBranches: 1, uncheckedBranches: 2 })).toEqual([
      'Steps on another branch change too.',
      'Steps on 2 other branches couldn’t be checked: they have too many creases.',
    ]);
  });

  it('says each in order: the break, the differences, the steps it could not check, the stop, the other branches', () => {
    expect(
      said(
        {
          broken: { id: 's14', code: 'no_side' },
          differs: ['s9'],
          unchecked: ['s12'],
          stopsAt: 's30',
        },
        { differsBranches: 3, uncheckedBranches: 1 }
      )
    ).toEqual([
      'Step 14 no longer folds with this crease.',
      'Step 9 folds differently with this crease.',
      'Step 12 couldn’t be checked: it has too many creases.',
      'The crease stops at step 30, which imports a crease pattern.',
      'Steps on 3 other branches change too.',
      'Steps on another branch couldn’t be checked: they have too many creases.',
    ]);
  });

  it('names what goes in as the folder knows it, in each sentence that names it (D8)', () => {
    const path = {
      broken: { id: 's14', code: 'repeat_unsupported' },
      differs: ['s9', 's10'],
      stopsAt: 's30',
    };
    expect(said(path, {}, 'creases')).toEqual([
      'Step 14 no longer folds with these creases.',
      'Steps 9–10 fold differently with these creases.',
      'The creases stop at step 30, which imports a crease pattern.',
    ]);
    expect(said(path, {}, 'fold')).toEqual([
      'Step 14 no longer folds with this fold.',
      'Steps 9–10 fold differently with this fold.',
      'The fold stops at step 30, which imports a crease pattern.',
    ]);
    expect(said(path, {}, 'step')).toEqual([
      'Step 14 no longer folds with this step in place.',
      'Steps 9–10 fold differently with this step in place.',
      'What this step changes stops at step 30, which imports a crease pattern.',
    ]);
    const one = (subject: FoldInsertSubject, path: Partial<FoldRebaseReport['path']>) =>
      said(path, {}, subject);
    expect(one('creases', { differs: ['s9'] })).toEqual([
      'Step 9 folds differently with these creases.',
    ]);
    expect(one('fold', { differs: ['s9'] })).toEqual(['Step 9 folds differently with this fold.']);
    expect(one('step', { differs: ['s9'] })).toEqual([
      'Step 9 folds differently with this step in place.',
    ]);
  });

  it('says why nothing can go in: under a newer build’s step, or in a read-only sequence', () => {
    expect(foldBlockedNotice(t, 'locked')).toEqual({
      title: 'Nothing can go in here',
      text: 'A later step is from a newer Ori Studio, so nothing can go in before it.',
    });
    expect(foldBlockedNotice(t, 'read_only').title).toBe('Read-only');
    expect(foldBlockedNotice(t, 'read_only').text).toBe(foldBlockedSentence(t, 'read_only'));
  });

  it('says why nothing can be made here, as the Step pane warns it, in the tool window’s words, and never a branch', () => {
    const warning = (reason: 'locked' | 'read_only') => foldBlockedNotice(t, reason).text;
    expect(warning('locked')).toBe(
      'A later step is from a newer Ori Studio, so nothing can go in before it.'
    );
    expect(warning('read_only')).toContain('newer Ori Studio');
    for (const reason of ['locked', 'read_only'] as const)
      expect(warning(reason)).not.toContain('branch');
  });

  it('sets the sentences side by side for the window’s notice, as the language sets two sentences', () => {
    const report: FoldRebaseReport = {
      ...CLEAN,
      path: { ...CLEAN.path, differs: ['s9'], stopsAt: 's30' },
    };
    const input = { report, numberOf, language: 'en', subject: 'crease' as const };
    const text = (tr: TFunction, given: typeof input) =>
      foldInsertSentencesText(tr, foldInsertReviewSentences(tr, given));
    expect(text(t, input)).toBe(
      'Step 9 folds differently with this crease. The crease stops at step 30, which imports a crease pattern.'
    );
    // One sentence is said alone; none is nothing.
    expect(
      text(t, {
        ...input,
        report: { ...CLEAN, path: { ...CLEAN.path, differs: ['s9'] } },
      })
    ).toBe('Step 9 folds differently with this crease.');
    expect(text(t, { ...input, report: CLEAN })).toBe('');
    // A language that sets no space between sentences says so in its catalog: the join is a key of its own.
    i18n.addResourceBundle('ja', 'tools', { fold: { insert: { then: '{{said}}{{next}}' } } }, true);
    const ja = i18n.getFixedT('ja');
    const [first, second] = foldInsertReviewSentences(ja, { ...input, language: 'ja' });
    expect(text(ja, { ...input, language: 'ja' })).toBe(`${first}${second}`);
  });
});

describe('the words of a failed insert (D8, D9)', () => {
  it('titles it, and the review, and labels Insert anyway, the one answer besides Cancel', () => {
    expect(foldInsertFailedTitle(t)).toBe('Insertion failed');
    expect(foldInsertReviewTitle(t)).toBe('Later steps change');
    expect(foldInsertAnywayLabel(t)).toBe('Insert anyway');
  });

  it('says the later steps cannot be kept where the refold refused what goes in, worded for it', () => {
    const subjects: readonly FoldInsertSubject[] = ['crease', 'creases', 'fold', 'step'];
    expect(subjects.map((subject) => foldInsertRefusedSentence(t, subject))).toEqual([
      'The later steps can’t be kept with this crease in place.',
      'The later steps can’t be kept with these creases in place.',
      'The later steps can’t be kept with this fold in place.',
      'The later steps can’t be kept with this step in place.',
    ]);
  });

  /** What Insert anyway deletes, a fold going in: the path's steps by default, nothing else. */
  const deletes = (given: Partial<FoldInsertDeletesInput> = {}) =>
    foldInsertDeletesSentences(t, {
      numbers: [7, 8],
      onPath: true,
      branches: 0,
      count: 2,
      last: false,
      language: 'en',
      subject: 'fold',
      ...given,
    });

  it('says which steps Insert anyway deletes — as runs, one by its number, or none to name — and that Undo brings them back (D9)', () => {
    expect(deletes()).toEqual(['Insert anyway deletes steps 7–8.', 'Undo brings them back.']);
    expect(deletes({ numbers: [7], count: 1 })).toEqual([
      'Insert anyway deletes step 7.',
      'Undo brings it back.',
    ]);
    // A turn after it goes too, with no number to name: it brings back more than the one named.
    expect(deletes({ numbers: [7], count: 2 })).toEqual([
      'Insert anyway deletes step 7.',
      'Undo brings them back.',
    ]);
    // Only turns, two of them: none has a number to name.
    expect(deletes({ numbers: [], count: 2 })).toEqual([
      'Insert anyway deletes the later steps.',
      'Undo brings them back.',
    ]);
    // What goes in is not named: the steps it deletes are the same whatever it is.
    expect(deletes({ subject: 'crease' })).toEqual(deletes({ subject: 'step' }));
  });

  it('says the branches it deletes steps of beside the path’s, and Undo by how many steps go (D9)', () => {
    expect(deletes({ branches: 1, count: 3 })).toEqual([
      'Insert anyway deletes steps 7–8.',
      'Steps on another branch are deleted too.',
      'Undo brings them back.',
    ]);
    expect(deletes({ branches: 3, count: 5 })[1]).toBe(
      'Steps on 3 other branches are deleted too.'
    );
  });

  it('says, where only steps on other branches go, that a step there no longer folds, then deletes it or them (D9)', () => {
    const offPath = (branches: number, count: number) =>
      deletes({ numbers: [], onPath: false, branches, count });
    // One branch: its step alone, or with the steps after it.
    expect(offPath(1, 1)).toEqual([
      'A step on another branch no longer folds with this fold.',
      'Insert anyway deletes it.',
      'Undo brings it back.',
    ]);
    expect(offPath(1, 3)).toEqual([
      'A step on another branch no longer folds with this fold.',
      'Insert anyway deletes it and the steps after it.',
      'Undo brings them back.',
    ]);
    // Several: a step on each alone, or with the steps after them.
    expect(offPath(2, 2)).toEqual([
      'Steps on 2 other branches no longer fold with this fold.',
      'Insert anyway deletes them.',
      'Undo brings them back.',
    ]);
    expect(offPath(2, 5)).toEqual([
      'Steps on 2 other branches no longer fold with this fold.',
      'Insert anyway deletes them and the steps after them.',
      'Undo brings them back.',
    ]);
  });

  it('names what goes in, in the sentence of a step on another branch that no longer folds, as the path’s break does (D9)', () => {
    const subjects: readonly FoldInsertSubject[] = ['crease', 'creases', 'fold', 'step'];
    const broke = (branches: number) =>
      subjects.map(
        (subject) => deletes({ numbers: [], onPath: false, branches, count: branches, subject })[0]
      );
    expect(broke(1)).toEqual([
      'A step on another branch no longer folds with this crease.',
      'A step on another branch no longer folds with these creases.',
      'A step on another branch no longer folds with this fold.',
      'A step on another branch no longer folds with this step in place.',
    ]);
    expect(broke(3)).toEqual([
      'Steps on 3 other branches no longer fold with this crease.',
      'Steps on 3 other branches no longer fold with these creases.',
      'Steps on 3 other branches no longer fold with this fold.',
      'Steps on 3 other branches no longer fold with this step in place.',
    ]);
  });

  it('says what is last once Insert anyway deletes every step after the one on screen, worded for what goes in (D9)', () => {
    const last = (numbers: readonly number[], subject: FoldInsertSubject = 'fold') =>
      deletes({ numbers, count: Math.max(numbers.length, 1), last: true, subject })[0];
    expect(last([6, 7, 8])).toBe(
      'Insert anyway deletes steps 6–8 and makes this fold the last step.'
    );
    expect(last([4])).toBe('Insert anyway deletes step 4 and makes this fold the last step.');
    expect(last([])).toBe(
      'Insert anyway deletes the later steps and makes this fold the last step.'
    );
    expect(last([4, 5], 'crease')).toBe(
      'Insert anyway deletes steps 4–5 and makes this crease the last step.'
    );
    expect(last([4, 5], 'creases')).toBe(
      'Insert anyway deletes steps 4–5 and makes these creases the last step.'
    );
    expect(last([4], 'step')).toBe(
      'Insert anyway deletes step 4 and makes this step the last one.'
    );
    expect(last([], 'crease')).toBe(
      'Insert anyway deletes the later steps and makes this crease the last step.'
    );
    expect(deletes({ numbers: [4], count: 1, last: true })).toEqual([
      'Insert anyway deletes step 4 and makes this fold the last step.',
      'Undo brings it back.',
    ]);
  });

  it('says what broke, then what Insert anyway deletes, side by side', () => {
    const broke = foldInsertReviewSentences(t, {
      report: { ...CLEAN, path: { ...CLEAN.path, broken: { id: 's14', code: 'no_side' } } },
      numberOf,
      language: 'en',
      subject: 'fold',
    });
    expect(foldInsertSentencesText(t, [...broke, ...deletes({ numbers: [14, 15] })])).toBe(
      'Step 14 no longer folds with this fold. Insert anyway deletes steps 14–15. Undo brings them back.'
    );
  });
});
