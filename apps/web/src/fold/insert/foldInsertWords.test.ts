import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { FoldRebaseReport } from '../document/foldRebase';
import {
  foldBlockedNotice,
  foldBlockedSentence,
  foldInsertAnywayLabel,
  foldInsertFailedTitle,
  foldInsertRefusedSentence,
  foldInsertReplaceLabel,
  foldInsertReplaceSentences,
  foldInsertReviewSentences,
  foldInsertReviewTitle,
  foldInsertSentencesText,
  foldRefoldingLabel,
  foldRefoldingShortLabel,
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

  it('says which step no longer folds, and how many after it cannot be shown', () => {
    const broken = (after: number) => said({ broken: { id: 's14', code: 'no_side', after } });
    expect(broken(8)).toEqual([
      'Step 14 no longer folds with this crease. The 8 steps after it can’t be shown.',
    ]);
    expect(broken(1)).toEqual([
      'Step 14 no longer folds with this crease. The step after it can’t be shown.',
    ]);
    // None after it: the second sentence goes.
    expect(broken(0)).toEqual(['Step 14 no longer folds with this crease.']);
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

  it('counts the other branches that change, never more than do', () => {
    expect(said({}, { brokenBranches: 2 })).toEqual(['Steps on 2 other branches change too.']);
    expect(said({}, { differsBranches: 1 })).toEqual(['Steps on another branch change too.']);
    // One branch can hold a step that breaks and one that differs.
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
          broken: { id: 's14', code: 'no_side', after: 2 },
          differs: ['s9'],
          unchecked: ['s12'],
          stopsAt: 's30',
        },
        { differsBranches: 3, uncheckedBranches: 1 }
      )
    ).toEqual([
      'Step 14 no longer folds with this crease. The 2 steps after it can’t be shown.',
      'Step 9 folds differently with this crease.',
      'Step 12 couldn’t be checked: it has too many creases.',
      'The crease stops at step 30, which imports a crease pattern.',
      'Steps on 3 other branches change too.',
      'Steps on another branch couldn’t be checked: they have too many creases.',
    ]);
  });

  it('names what goes in as the folder knows it, in each sentence that names it (D8)', () => {
    const path = {
      broken: { id: 's14', code: 'repeat_unsupported', after: 2 },
      differs: ['s9', 's10'],
      stopsAt: 's30',
    };
    expect(said(path, {}, 'creases')).toEqual([
      'Step 14 no longer folds with these creases. The 2 steps after it can’t be shown.',
      'Steps 9–10 fold differently with these creases.',
      'The creases stop at step 30, which imports a crease pattern.',
    ]);
    expect(said(path, {}, 'fold')).toEqual([
      'Step 14 no longer folds with this fold. The 2 steps after it can’t be shown.',
      'Steps 9–10 fold differently with this fold.',
      'The fold stops at step 30, which imports a crease pattern.',
    ]);
    expect(said(path, {}, 'step')).toEqual([
      'Step 14 no longer folds with this step in place. The 2 steps after it can’t be shown.',
      'Steps 9–10 fold differently with this step in place.',
      'What this step changes stops at step 30, which imports a crease pattern.',
    ]);
    const one = (subject: FoldInsertSubject, path: Partial<FoldRebaseReport['path']>) =>
      said(path, {}, subject);
    expect(one('creases', { broken: { id: 's14', code: 'no_side', after: 1 } })).toEqual([
      'Step 14 no longer folds with these creases. The step after it can’t be shown.',
    ]);
    expect(one('fold', { broken: { id: 's14', code: 'no_side', after: 0 } })).toEqual([
      'Step 14 no longer folds with this fold.',
    ]);
    expect(one('step', { broken: { id: 's14', code: 'no_side', after: 0 } })).toEqual([
      'Step 14 no longer folds with this step in place.',
    ]);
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

describe('the words of a failed insert (D8)', () => {
  it('titles it, and labels Replace', () => {
    expect(foldInsertFailedTitle(t)).toBe('Insertion failed');
    expect(foldInsertReplaceLabel(t)).toBe('Replace');
    expect(foldInsertReviewTitle(t)).toBe('Later steps change');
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

  it('says which steps Replace deletes — as runs, one by its number, or none to name — and what is last after it', () => {
    const replace = (
      numbers: readonly number[],
      subject: FoldInsertSubject = 'fold',
      branches = 0
    ) => foldInsertReplaceSentences(t, { numbers, branches, language: 'en', subject });
    expect(replace([4, 5, 6, 7])).toEqual([
      'Replace deletes steps 4–7 and makes this fold the last step.',
    ]);
    expect(replace([4])).toEqual(['Replace deletes step 4 and makes this fold the last step.']);
    // Only turns after it: none has a number to name.
    expect(replace([])).toEqual([
      'Replace deletes the later steps and makes this fold the last step.',
    ]);
    expect(replace([4, 5], 'crease')).toEqual([
      'Replace deletes steps 4–5 and makes this crease the last step.',
    ]);
    expect(replace([4, 5], 'creases')).toEqual([
      'Replace deletes steps 4–5 and makes these creases the last step.',
    ]);
    expect(replace([4], 'step')).toEqual([
      'Replace deletes step 4 and makes this step the last one.',
    ]);
  });

  it('says the branches that leave the deleted steps go too', () => {
    const replace = (branches: number) =>
      foldInsertReplaceSentences(t, { numbers: [4, 5], branches, language: 'en', subject: 'fold' });
    expect(replace(1)).toEqual([
      'Replace deletes steps 4–5 and makes this fold the last step.',
      'Steps on another branch are deleted too.',
    ]);
    expect(replace(3)[1]).toBe('Steps on 3 other branches are deleted too.');
  });
});
